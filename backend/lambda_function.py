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
from urllib.parse import unquote

from db import ConflictError, ForbiddenError, NotFoundError, SecretSantaRepository, UnauthorizedError
from matcher import ImpossibleDrawError
from models import BlockType

_REPO: SecretSantaRepository | None = None
_EPHEMERAL_DEV_SECRET = secrets.token_bytes(32)


def _get_session_secret() -> bytes:
    env_secret = os.environ.get("LOCAL_AUTH_SECRET", "").strip()
    return env_secret.encode("utf-8") if env_secret else _EPHEMERAL_DEV_SECRET


def _local_auth_enabled() -> bool:
    """Enables local /auth/session only outside AWS Lambda unless explicitly enabled."""
    return not os.environ.get("AWS_LAMBDA_FUNCTION_NAME") or os.environ.get("ENABLE_LOCAL_AUTH") == "1"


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


_DEFAULT_LOCAL_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
)
CORS_ALLOWED_METHODS = "GET,POST,PUT,PATCH,DELETE,OPTIONS"
CORS_ALLOWED_HEADERS = "Content-Type,Authorization"


def _cors_managed_by_apigw() -> bool:
    """In AWS Lambda, API Gateway HTTP API CorsConfiguration owns CORS headers by default."""
    if not os.environ.get("AWS_LAMBDA_FUNCTION_NAME"):
        return False
    return os.environ.get("CORS_MANAGED_BY_APIGW", "1") != "0"


def _allowed_origins() -> set[str]:
    """Returns explicit non-wildcard allowed origins for the active environment."""
    configured = os.environ.get("ALLOWED_ORIGINS") or os.environ.get("ALLOWED_ORIGIN")
    if configured:
        return {
            item.strip().rstrip("/")
            for item in configured.split(",")
            if item.strip() and item.strip() != "*"
        }
    if os.environ.get("AWS_LAMBDA_FUNCTION_NAME"):
        return set()
    local_override = os.environ.get("LOCAL_ALLOWED_ORIGINS")
    if local_override:
        return {
            item.strip().rstrip("/")
            for item in local_override.split(",")
            if item.strip() and item.strip() != "*"
        }
    return set(_DEFAULT_LOCAL_ORIGINS)


def _extract_request_origin(event: dict[str, Any] | None) -> str:
    headers = (event or {}).get("headers") or {}
    for key, value in headers.items():
        if str(key).lower() == "origin" and value:
            return str(value).strip().rstrip("/")
    return ""


def _cors_headers(origin: str) -> dict[str, str]:
    """Builds CORS headers without wildcards and without conflicting with API Gateway."""
    if _cors_managed_by_apigw() or not origin:
        return {}
    if origin in _allowed_origins():
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Headers": CORS_ALLOWED_HEADERS,
            "Access-Control-Allow-Methods": CORS_ALLOWED_METHODS,
            "Access-Control-Max-Age": "600",
            "Vary": "Origin",
        }
    return {"Vary": "Origin"}


def _response(status_code: int, body: dict[str, Any] | None = None, origin: str = "") -> dict[str, Any]:
    headers = {"Content-Type": "application/json", **_cors_headers(origin)}
    return {
        "statusCode": status_code,
        "headers": headers,
        "body": "" if status_code == 204 else json.dumps(body if body is not None else {}, default=str),
    }


def _file_response(
    status_code: int,
    body_text: str,
    content_type: str,
    filename: str,
    origin: str = "",
) -> dict[str, Any]:
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "-", filename).strip("-") or "export.csv"
    headers = {
        "Content-Type": content_type,
        "Content-Disposition": f'attachment; filename="{safe_name}"',
        **_cors_headers(origin),
    }
    return {
        "statusCode": status_code,
        "headers": headers,
        "body": body_text,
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
    query_params: dict[str, str] | None = None,
    origin: str = "",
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
            origin=origin,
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
        return _response(200, {"profile": profile}, origin=origin)

    if method == "GET" and path == "/wishlists":
        return _response(200, {"wishlists": repo.list_user_wishlists(uid)}, origin=origin)

    if method == "POST" and path == "/wishlists":
        wl = repo.save_wishlist(uid, body["title"], body.get("items", []))
        return _response(201, {"wishlist": wl}, origin=origin)

    m_wl = re.fullmatch(r"/wishlists/([^/]+)", path)
    if method == "PUT" and m_wl:
        wl = repo.save_wishlist(uid, body["title"], body.get("items", []), wishlist_id=unquote(m_wl.group(1)))
        return _response(200, {"wishlist": wl}, origin=origin)
    if method == "DELETE" and m_wl:
        repo.delete_wishlist(uid, unquote(m_wl.group(1)))
        return _response(200, {"deleted": True}, origin=origin)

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
        return _response(201, {"group": meta}, origin=origin)

    if method == "GET" and path == "/groups":
        return _response(200, {"groups": repo.list_user_groups(uid)}, origin=origin)

    if method == "POST" and path == "/groups/join":
        meta = repo.get_group_by_invite_code(body["inviteCode"])
        member = repo.join_group(
            group_id=meta["groupId"],
            user_id=uid,
            display_name=body.get("displayName") or claims["name"] or "Participant",
            email=claims["email"],
            delivery_address=body.get("deliveryAddress"),
        )
        return _response(201, {"group": meta, "member": member}, origin=origin)

    if method == "GET" and path == "/reminders/pending":
        requested_group_id = (query_params or {}).get("groupId")
        return _response(
            200,
            {"reminders": repo.get_pending_reminders_for_organizer(uid, group_id=requested_group_id)},
            origin=origin,
        )

    m_rem = re.fullmatch(r"/groups/([^/]+)/reminders/pending", path)
    if method == "GET" and m_rem:
        return _response(
            200,
            {"reminders": repo.get_pending_reminders_for_organizer(uid, group_id=unquote(m_rem.group(1)))},
            origin=origin,
        )

    # Group-scoped routes
    m_group = re.fullmatch(r"/groups/([^/]+)", path)
    if method == "GET" and m_group:
        return _response(200, repo.get_member_view(unquote(m_group.group(1)), uid), origin=origin)

    m_gw = re.fullmatch(r"/groups/([^/]+)/wishlist", path)
    if method == "PUT" and m_gw:
        updated = repo.attach_member_wishlist(
            group_id=unquote(m_gw.group(1)),
            user_id=uid,
            items=body.get("items", []),
            wishlist_id=body.get("wishlistId"),
            delivery_address=body.get("deliveryAddress"),
        )
        return _response(200, {"member": updated}, origin=origin)

    m_blk = re.fullmatch(r"/groups/([^/]+)/blocks", path)
    if m_blk and method == "POST":
        gid = unquote(m_blk.group(1))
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
        return _response(201, {"blocks": created}, origin=origin)

    if m_blk and method == "DELETE":
        repo.remove_block(
            group_id=unquote(m_blk.group(1)),
            caller_user_id=uid,
            giver_user_id=body.get("giverUserId", uid),
            receiver_user_id=body["receiverUserId"],
            block_type=body.get("blockType", BlockType.PERSONAL),
        )
        return _response(200, {"removed": True}, origin=origin)

    m_chk = re.fullmatch(r"/groups/([^/]+)/draw/check", path)
    if method == "POST" and m_chk:
        return _response(200, repo.check_draw_feasibility(unquote(m_chk.group(1)), uid), origin=origin)

    m_drw = re.fullmatch(r"/groups/([^/]+)/draw", path)
    if method == "POST" and m_drw:
        return _response(200, repo.run_draw(unquote(m_drw.group(1)), uid), origin=origin)

    m_lv = re.fullmatch(r"/groups/([^/]+)/leave", path)
    if method == "POST" and m_lv:
        res = repo.leave_or_remove_member(
            group_id=unquote(m_lv.group(1)),
            caller_user_id=uid,
            target_user_id=uid,
            leave_reason=body.get("reason", ""),
        )
        return _response(200, res, origin=origin)

    m_lfb = re.fullmatch(r"/groups/([^/]+)/leave-feedback", path)
    if method == "PUT" and m_lfb:
        updated = repo.save_leave_feedback(
            group_id=unquote(m_lfb.group(1)),
            user_id=uid,
            reason=body.get("reason", ""),
            website_feedback=body.get("websiteFeedback", ""),
        )
        return _response(200, {"feedbackSaved": True, "member": updated}, origin=origin)

    m_rm = re.fullmatch(r"/groups/([^/]+)/members/([^/]+)", path)
    if method == "DELETE" and m_rm:
        res = repo.leave_or_remove_member(
            group_id=unquote(m_rm.group(1)),
            caller_user_id=uid,
            target_user_id=unquote(m_rm.group(2)),
            leave_reason=body.get("reason", "Removed by organizer"),
        )
        return _response(200, res, origin=origin)

    m_tr = re.fullmatch(r"/groups/([^/]+)/transfer-host", path)
    if method == "POST" and m_tr:
        res = repo.transfer_host_role(
            group_id=unquote(m_tr.group(1)),
            caller_user_id=uid,
            target_user_id=body["targetUserId"],
        )
        return _response(200, res, origin=origin)

    m_qa = re.fullmatch(r"/groups/([^/]+)/qa", path)
    if m_qa and method == "POST":
        qa = repo.ask_question_for_my_match(unquote(m_qa.group(1)), uid, body["questionKey"])
        return _response(201, {"qa": qa}, origin=origin)
    if m_qa and method == "PUT":
        qa = repo.answer_predefined_question(unquote(m_qa.group(1)), uid, body["questionKey"], body["answer"])
        return _response(200, {"qa": qa}, origin=origin)

    m_trk = re.fullmatch(r"/groups/([^/]+)/tracking", path)
    if m_trk and method == "PUT":
        gid = unquote(m_trk.group(1))
        result: dict[str, Any] = {}
        if "giftSent" in body:
            result["sent"] = repo.mark_gift_sent(gid, uid, bool(body["giftSent"]))
        if "giftReceived" in body:
            result["received"] = repo.mark_gift_received(gid, uid, bool(body["giftReceived"]))
        if not result:
            raise ValueError("Provide giftSent or giftReceived.")
        return _response(200, result, origin=origin)

    m_cmp = re.fullmatch(r"/groups/([^/]+)/complete", path)
    if m_cmp and method == "POST":
        group = repo.complete_group(unquote(m_cmp.group(1)), uid)
        return _response(200, {"group": group}, origin=origin)

    m_exp = re.fullmatch(r"/groups/([^/]+)/export", path)
    if m_exp and method == "GET":
        gid = unquote(m_exp.group(1))
        export = repo.export_group_results(gid, uid)
        fmt = str((query_params or {}).get("format", "json")).strip().lower()
        if fmt == "csv":
            slug = re.sub(r"[^a-z0-9]+", "-", str(export.get("groupName", gid)).lower()).strip("-") or gid
            return _file_response(
                200,
                export["csv"],
                "text/csv; charset=utf-8",
                f"{slug}-results.csv",
                origin=origin,
            )
        return _response(200, export, origin=origin)

    return _response(404, {"error": "That action is not available right now."}, origin=origin)


def lambda_handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    """Main router for SecretSantaAPI (HTTP API v2 + scheduled EventBridge reminders)."""
    if event.get("source") == "aws.events" or event.get("detail-type") == "Scheduled Event":
        repo = get_repo()
        reminders = repo.get_pending_reminders()
        return {"status": "ok", "overdueGroups": len(reminders), "reminders": reminders}

    method = event.get("requestContext", {}).get("http", {}).get("method", event.get("httpMethod", "GET"))
    path = event.get("rawPath", event.get("path", "/"))
    origin = _extract_request_origin(event)

    if method == "OPTIONS":
        if not _cors_managed_by_apigw() and origin and origin not in _allowed_origins():
            return _response(403, {"error": "Origin not allowed."}, origin=origin)
        return _response(204, None, origin=origin)

    if path == "/health":
        return _response(200, {"status": "ok", "service": "SecretSantaAPI"}, origin=origin)

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return _response(400, {"error": "Unable to read that request. Please try again."}, origin=origin)
    if not isinstance(body, dict):
        return _response(400, {"error": "Request body must be a JSON object."}, origin=origin)

    if path == "/auth/session" and method == "POST":
        if not _local_auth_enabled():
            return _response(404, {"error": "That action is not available right now."}, origin=origin)
        repo = get_repo()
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
                origin=origin,
            )
        except UnauthorizedError as exc:
            return _response(401, {"error": str(exc)}, origin=origin)
        except ValueError as exc:
            return _response(400, {"error": str(exc)}, origin=origin)

    claims = _extract_user_claims(event)
    if not claims["userId"]:
        return _response(401, {"error": "Please sign in to continue."}, origin=origin)

    repo = get_repo()
    query_params = event.get("queryStringParameters") or {}
    try:
        return _route_request(repo, method, path, claims, body, query_params=query_params, origin=origin)
    except ImpossibleDrawError as exc:
        return _response(
            409,
            {"error": exc.reason, "blockingMembers": exc.blocking_members},
            origin=origin,
        )
    except (ConflictError, KeyError, ValueError) as exc:
        return _response(400, {"error": str(exc)}, origin=origin)
    except UnauthorizedError as exc:
        return _response(401, {"error": str(exc)}, origin=origin)
    except ForbiddenError as exc:
        return _response(403, {"error": str(exc)}, origin=origin)
    except NotFoundError as exc:
        return _response(404, {"error": str(exc)}, origin=origin)
    except Exception:
        return _response(500, {"error": "Something went wrong. Please try again."}, origin=origin)
