"""Task 7 security, IDOR, authorization, and API contract regression tests."""

from __future__ import annotations

import json

import lambda_function
from db import SecretSantaRepository
from local_dynamo import InMemoryDynamoDB


def _call(method: str, path: str, uid: str, email: str, name: str, body: object | None = None):
    event = {
        "version": "2.0",
        "rawPath": path,
        "requestContext": {
            "http": {"method": method, "path": path},
            "authorizer": {"jwt": {"claims": {"sub": uid, "email": email, "name": name}}},
        },
        "body": json.dumps(body) if body is not None else "",
    }
    res = lambda_function.lambda_handler(event)
    return res["statusCode"], json.loads(res["body"]) if res["body"] else {}


def test_previous_group_idor_and_last_year_match_hiding():
    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    lambda_function.set_repo(repo)
    try:
        st, grp = _call(
            "POST",
            "/groups",
            "host-1",
            "host@example.com",
            "Host One",
            {
                "groupName": "2025 Exchange",
                "budget": 500,
                "deliveryMode": "IN_PERSON",
                "revealMode": "TRADITIONAL",
                "joinDeadline": "2099-12-20T00:00:00+00:00",
                "leaveDeadline": "2099-12-21T00:00:00+00:00",
                "sendByDate": "2099-12-22T00:00:00+00:00",
                "exchangeDate": "2099-12-25T00:00:00+00:00",
            },
        )
        assert st == 201
        gid_2025 = grp["group"]["groupId"]
        code_2025 = grp["group"]["inviteCode"]

        assert _call("POST", "/groups/join", "m-2", "m2@example.com", "Member Two", {"inviteCode": code_2025})[0] == 201
        assert _call("POST", "/groups/join", "m-3", "m3@example.com", "Member Three", {"inviteCode": code_2025})[0] == 201
        assert _call("POST", f"/groups/{gid_2025}/draw", "host-1", "host@example.com", "Host One", {})[0] == 200

        # Non-organizer participant or outsider must NOT import 2025 assignments via previousGroupId!
        for rogue_id, rogue_email in (("m-2", "m2@example.com"), ("outsider-9", "out@example.com")):
            st_rogue, err_rogue = _call(
                "POST",
                "/groups",
                rogue_id,
                rogue_email,
                "Rogue",
                {
                    "groupName": "Leak Attempt",
                    "budget": 500,
                    "deliveryMode": "IN_PERSON",
                    "revealMode": "TRADITIONAL",
                    "joinDeadline": "2099-12-20T00:00:00+00:00",
                    "leaveDeadline": "2099-12-21T00:00:00+00:00",
                    "sendByDate": "2099-12-22T00:00:00+00:00",
                    "exchangeDate": "2099-12-25T00:00:00+00:00",
                    "previousGroupId": gid_2025,
                },
            )
            assert st_rogue == 403
            assert "organizer" in err_rogue["error"].lower()

        # Legitimate organizer can link previousGroupId, and visibleBlocks still hides LAST_YEAR giver->receiver pairs.
        st_26, grp_26 = _call(
            "POST",
            "/groups",
            "host-1",
            "host@example.com",
            "Host One",
            {
                "groupName": "2026 Exchange",
                "budget": 500,
                "deliveryMode": "IN_PERSON",
                "revealMode": "TRADITIONAL",
                "joinDeadline": "2099-12-20T00:00:00+00:00",
                "leaveDeadline": "2099-12-21T00:00:00+00:00",
                "sendByDate": "2099-12-22T00:00:00+00:00",
                "exchangeDate": "2099-12-25T00:00:00+00:00",
                "previousGroupId": gid_2025,
            },
        )
        assert st_26 == 201
        gid_2026 = grp_26["group"]["groupId"]
        st_view, view_26 = _call("GET", f"/groups/{gid_2026}", "host-1", "host@example.com", "Host One")
        assert st_view == 200
        assert all(b["blockType"] != "LAST_YEAR" for b in view_26["visibleBlocks"])
    finally:
        lambda_function.set_repo(None)


def test_block_removal_authorization_and_malformed_json_payloads():
    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    lambda_function.set_repo(repo)
    try:
        _, grp = _call(
            "POST",
            "/groups",
            "host-1",
            "host@example.com",
            "Host",
            {
                "groupName": "Security Room",
                "budget": 500,
                "deliveryMode": "IN_PERSON",
                "revealMode": "TRADITIONAL",
                "joinDeadline": "2099-12-20T00:00:00+00:00",
                "leaveDeadline": "2099-12-21T00:00:00+00:00",
                "sendByDate": "2099-12-22T00:00:00+00:00",
                "exchangeDate": "2099-12-25T00:00:00+00:00",
            },
        )
        gid = grp["group"]["groupId"]
        code = grp["group"]["inviteCode"]
        _call("POST", "/groups/join", "user-a", "a@example.com", "Alice", {"inviteCode": code})
        _call("POST", "/groups/join", "user-b", "b@example.com", "Bob", {"inviteCode": code})

        # Alice creates personal block against Bob.
        assert _call("POST", f"/groups/{gid}/blocks", "user-a", "a@example.com", "Alice", {"targetUserId": "user-b"})[0] == 201

        # Bob must NOT delete Alice's personal block even if passing giverUserId='user-b'.
        st_b, _ = _call(
            "DELETE",
            f"/groups/{gid}/blocks",
            "user-b",
            "b@example.com",
            "Bob",
            {"blockType": "PERSONAL", "giverUserId": "user-b", "receiverUserId": "user-a"},
        )
        assert st_b == 403

        # Regular user must NOT delete LAST_YEAR blocks either.
        st_ly, _ = _call(
            "DELETE",
            f"/groups/{gid}/blocks",
            "user-b",
            "b@example.com",
            "Bob",
            {"blockType": "LAST_YEAR", "giverUserId": "user-b", "receiverUserId": "user-a"},
        )
        assert st_ly == 403

        # Alice (initiator) CAN delete her own personal block.
        assert (
            _call(
                "DELETE",
                f"/groups/{gid}/blocks",
                "user-a",
                "a@example.com",
                "Alice",
                {"blockType": "PERSONAL", "giverUserId": "user-a", "receiverUserId": "user-b"},
            )[0]
            == 200
        )

        # Non-object JSON body returns 400 instead of 500 AttributeError.
        for bad_payload in (["not-an-object"], "just-a-string", 123):
            st_bad, err_bad = _call("POST", "/groups", "user-a", "a@example.com", "Alice", bad_payload)
            assert st_bad == 400
            assert "JSON object" in err_bad["error"]

        # URL-encoded group/member IDs decode properly on removal.
        _call("POST", "/groups/join", "user:special", "sp@example.com", "Special", {"inviteCode": code})
        st_rm, rm_res = _call(
            "DELETE",
            f"/groups/{gid}/members/user%3Aspecial",
            "host-1",
            "host@example.com",
            "Host",
            {},
        )
        assert st_rm == 200
        assert rm_res["status"] == "REMOVED"
    finally:
        lambda_function.set_repo(None)
