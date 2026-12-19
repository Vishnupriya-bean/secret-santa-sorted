"""AWS Lambda entrypoint for SecretSantaAPI (preserves existing handler `lambda_function.lambda_handler`)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
from typing import Any

from db import ConflictError, ForbiddenError, NotFoundError, SecretSantaRepository, UnauthorizedError
from matcher import ImpossibleDrawError
from models import BlockType

_REPO: SecretSantaRepository | None = None
_EPHEMERAL_DEV_SECRET = secrets.token_bytes(32)


def _get_session_secret() -> bytes:
    env_secret = os.environ.get("LOCAL_AUTH_SECRET", "").strip()
    return env_secret.encode("utf-8") if env_secret else _EPHEMERAL_DEV_SECRET


def issue_session_token(user_id: str, email: str, name: str) -> str:
    payload = base64.urlsafe_b64encode(
        json.dumps({"sub": user_id, "email": email, "name": name}, separators=(",", ":")).encode("utf-8")
    ).decode("ascii")
    sig = hmac.new(_get_session_secret(), payload.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def verify_session_token(token: str) -> dict[str, str] | None:
    parts = (token or "").split(".")
    if len(parts) != 2:
        return None
    payload, sig = parts
    expected = hmac.new(_get_session_secret(), payload.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        claims = json.loads(base64.urlsafe_b64decode(payload.encode("ascii")).decode("utf-8"))
        if not claims.get("sub"):
            return None
        return {
            "sub": str(claims["sub"]),
            "email": str(claims.get("email", "")),
            "name": str(claims.get("name", "")),
        }
    except Exception:
        return None


def set_repo(repo: SecretSantaRepository | None) -> None:
    """Allows local adapters and tests to inject a repository without touching AWS."""
    global _REPO
    _REPO = repo


def get_repo() -> SecretSantaRepository:
    global _REPO
    if _REPO is None:
        _REPO = SecretSantaRepository()
    return _REPO


def _response(status_code: int, body: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": os.environ.get("ALLOWED_ORIGIN", "*"),
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
            "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
        },
        "body": json.dumps(body, default=str),
    }


def _extract_user_claims(event: dict[str, Any]) -> dict[str, str]:
    """Reads Cognito JWT claims from API Gateway HTTP API v2 authorizer context."""
    claims = (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
    )
    return {
        "userId": claims.get("sub", ""),
        "email": claims.get("email", ""),
        "name": claims.get("name", ""),
    }


def _route_request(
    repo: SecretSantaRepository,
    method: str,
    path: str,
    claims: dict[str, str],
    body: dict[str, Any],
) -> dict[str, Any]:
    uid = claims["userId"]

    # Profile & Wishlists
    if method == "GET" and path == "/me":
        profile = repo.get_user_by_id(uid)
        if profile is None:
            profile = repo.upsert_user_profile(
                user_id=uid,
                name=claims["name"] or "Santa Participant",
                email=claims["email"],
            )
        return _response(
            200,
            {
                "profile": profile,
                "claims": claims,
                "groups": repo.list_user_groups(uid),
                "wishlists": repo.list_user_wishlists(uid),
                "notifications": repo.list_user_notifications(uid),
            },
        )

    if method == "PUT" and path == "/me/profile":
        profile = repo.upsert_user_profile(
            user_id=uid,
            name=body.get("name") or claims["name"] or "Santa Participant",
            email=claims["email"] or body.get("email") or "",
            default_address=body.get("defaultAddress"),
            avatar=body.get("avatar"),
            about_me=body.get("aboutMe"),
        )
        return _response(200, {"profile": profile})

    if method == "GET" and path == "/wishlists":
        return _response(200, {"wishlists": repo.list_user_wishlists(uid)})

    if method == "POST" and path == "/wishlists":
        wl = repo.save_wishlist(uid, body["title"], body.get("items", []))
        return _response(201, {"wishlist": wl})

    m_wl = re.fullmatch(r"/wishlists/([^/]+)", path)
    if method == "PUT" and m_wl:
        wl = repo.save_wishlist(uid, body["title"], body.get("items", []), wishlist_id=m_wl.group(1))
        return _response(200, {"wishlist": wl})
    if method == "DELETE" and m_wl:
        repo.delete_wishlist(uid, m_wl.group(1))
        return _response(200, {"deleted": True})

    # Groups & Invites
    if method == "POST" and path == "/groups":
        meta = repo.create_group(
            organizer_user_id=uid,
            organizer_name=body.get("organizerName") or claims["name"] or "Organizer",
            organizer_email=claims["email"],
            group_name=body["groupName"],
            budget=body["budget"],
            currency=body.get("currency", "INR"),
            delivery_mode=body["deliveryMode"],
            reveal_mode=body["revealMode"],
            join_deadline=body["joinDeadline"],
            leave_deadline=body["leaveDeadline"],
            send_by_date=body["sendByDate"],
            exchange_date=body["exchangeDate"],
            central_organizer_address=body.get("centralOrganizerAddress"),
            previous_group_id=body.get("previousGroupId"),
            allow_late_join=bool(body.get("allowLateJoin", False)),
            allow_personal_blocks=bool(body.get("allowPersonalBlocks", True)),
        )
        return _response(201, {"group": meta})

    if method == "GET" and path == "/groups":
        return _response(200, {"groups": repo.list_user_groups(uid)})

    if method == "POST" and path == "/groups/join":
        meta = repo.get_group_by_invite_code(body["inviteCode"])
        member = repo.join_group(
            group_id=meta["groupId"],
            user_id=uid,
            display_name=body.get("displayName") or claims["name"] or "Participant",
            email=claims["email"],
            delivery_address=body.get("deliveryAddress"),
        )
        return _response(201, {"group": meta, "member": member})

    if method == "GET" and path == "/reminders/pending":
        return _response(200, {"reminders": repo.get_pending_reminders()})

    # Group-scoped routes
    m_group = re.fullmatch(r"/groups/([^/]+)", path)
    if method == "GET" and m_group:
        return _response(200, repo.get_member_view(m_group.group(1), uid))

    m_gw = re.fullmatch(r"/groups/([^/]+)/wishlist", path)
    if method == "PUT" and m_gw:
        updated = repo.attach_member_wishlist(
            group_id=m_gw.group(1),
            user_id=uid,
            items=body.get("items", []),
            wishlist_id=body.get("wishlistId"),
            delivery_address=body.get("deliveryAddress"),
        )
        return _response(200, {"member": updated})

    m_blk = re.fullmatch(r"/groups/([^/]+)/blocks", path)
    if m_blk and method == "POST":
        gid = m_blk.group(1)
        btype = body.get("blockType", BlockType.PERSONAL)
        if btype == BlockType.ORGANIZER:
            created = repo.add_organizer_block(
                group_id=gid,
                organizer_user_id=uid,
                giver_user_id=body["giverUserId"],
                receiver_user_id=body["receiverUserId"],
                mutual=bool(body.get("mutual", True)),
                reason=body.get("reason", "Organizer exclusion"),
            )
        else:
            created = repo.add_personal_block(
                group_id=gid,
                blocker_user_id=uid,
                target_user_id=body["targetUserId"],
                reason=body.get("reason", "Personal exclusion"),
            )
        return _response(201, {"blocks": created})

    if m_blk and method == "DELETE":
        repo.remove_block(
            group_id=m_blk.group(1),
            caller_user_id=uid,
            giver_user_id=body.get("giverUserId", uid),
            receiver_user_id=body["receiverUserId"],
            block_type=body.get("blockType", BlockType.PERSONAL),
        )
        return _response(200, {"removed": True})

    m_chk = re.fullmatch(r"/groups/([^/]+)/draw/check", path)
    if method == "POST" and m_chk:
        return _response(200, repo.check_draw_feasibility(m_chk.group(1), uid))

    m_drw = re.fullmatch(r"/groups/([^/]+)/draw", path)
    if method == "POST" and m_drw:
        return _response(200, repo.run_draw(m_drw.group(1), uid))

    m_lv = re.fullmatch(r"/groups/([^/]+)/leave", path)
    if method == "POST" and m_lv:
        res = repo.leave_or_remove_member(
            group_id=m_lv.group(1),
            caller_user_id=uid,
            target_user_id=uid,
            leave_reason=body.get("reason", ""),
        )
        return _response(200, res)

    m_lfb = re.fullmatch(r"/groups/([^/]+)/leave-feedback", path)
    if method == "PUT" and m_lfb:
        updated = repo.save_leave_feedback(
            group_id=m_lfb.group(1),
            user_id=uid,
            reason=body.get("reason", ""),
            website_feedback=body.get("websiteFeedback", ""),
        )
        return _response(200, {"feedbackSaved": True, "member": updated})

    m_rm = re.fullmatch(r"/groups/([^/]+)/members/([^/]+)", path)
    if method == "DELETE" and m_rm:
        res = repo.leave_or_remove_member(
            group_id=m_rm.group(1),
            caller_user_id=uid,
            target_user_id=m_rm.group(2),
            leave_reason=body.get("reason", "Removed by organizer"),
        )
        return _response(200, res)

    m_tr = re.fullmatch(r"/groups/([^/]+)/transfer-host", path)
    if method == "POST" and m_tr:
        res = repo.transfer_host_role(
            group_id=m_tr.group(1),
            caller_user_id=uid,
            target_user_id=body["targetUserId"],
        )
        return _response(200, res)

    m_qa = re.fullmatch(r"/groups/([^/]+)/qa", path)
    if m_qa and method == "POST":
        qa = repo.ask_question_for_my_match(m_qa.group(1), uid, body["questionKey"])
        return _response(201, {"qa": qa})
    if m_qa and method == "PUT":
        qa = repo.answer_predefined_question(m_qa.group(1), uid, body["questionKey"], body["answer"])
        return _response(200, {"qa": qa})

    m_trk = re.fullmatch(r"/groups/([^/]+)/tracking", path)
    if m_trk and method == "PUT":
        gid = m_trk.group(1)
        result: dict[str, Any] = {}
        if "giftSent" in body:
            result["sent"] = repo.mark_gift_sent(gid, uid, bool(body["giftSent"]))
        if "giftReceived" in body:
            result["received"] = repo.mark_gift_received(gid, uid, bool(body["giftReceived"]))
        if not result:
            raise ValueError("Provide giftSent or giftReceived.")
        return _response(200, result)

    return _response(404, {"error": "That action is not available right now."})


def lambda_handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    """Main router for SecretSantaAPI."""
    method = event.get("requestContext", {}).get("http", {}).get("method", event.get("httpMethod", "GET"))
    path = event.get("rawPath", event.get("path", "/"))

    if method == "OPTIONS":
        return _response(204, {})

    if path == "/health":
        return _response(200, {"status": "ok", "service": "SecretSantaAPI"})

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return _response(400, {"error": "Unable to read that request. Please try again."})

    repo = get_repo()
    if path == "/auth/session" and method == "POST":
        try:
            profile = repo.authenticate_user(
                name=body.get("name", ""),
                email=body.get("email", ""),
                password=body.get("password", ""),
            )
            token = issue_session_token(profile["userId"], profile["email"], profile["name"])
            return _response(
                200,
                {
                    "userId": profile["userId"],
                    "name": profile["name"],
                    "email": profile["email"],
                    "idToken": token,
                    "profile": profile,
                },
            )
        except UnauthorizedError as exc:
            return _response(401, {"error": str(exc)})
        except ValueError as exc:
            return _response(400, {"error": str(exc)})

    claims = _extract_user_claims(event)
    if not claims["userId"]:
        return _response(401, {"error": "Please sign in to continue."})

    try:
        return _route_request(repo, method, path, claims, body)
    except ImpossibleDrawError as exc:
        return _response(
            409,
            {"error": exc.reason, "blockingMembers": exc.blocking_members},
        )
    except (ConflictError, KeyError, ValueError) as exc:
        return _response(400, {"error": str(exc)})
    except UnauthorizedError as exc:
        return _response(401, {"error": str(exc)})
    except ForbiddenError as exc:
        return _response(403, {"error": str(exc)})
    except NotFoundError as exc:
        return _response(404, {"error": str(exc)})
