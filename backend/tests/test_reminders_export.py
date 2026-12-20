"""Automated tests for post-event exchange completion and results export."""

from __future__ import annotations

import json

import lambda_function
from db import SecretSantaRepository
from local_dynamo import InMemoryDynamoDB


def _call(method: str, path: str, uid: str, email: str, name: str, body: dict | None = None, query: dict | None = None):
    event = {
        "version": "2.0",
        "rawPath": path,
        "queryStringParameters": query,
        "requestContext": {
            "http": {"method": method, "path": path},
            "authorizer": {"jwt": {"claims": {"sub": uid, "email": email, "name": name}}},
        },
        "body": json.dumps(body) if body is not None else "",
    }
    res = lambda_function.lambda_handler(event)
    ct = res.get("headers", {}).get("Content-Type", "")
    parsed = json.loads(res["body"]) if ("application/json" in ct and res.get("body")) else res.get("body", "")
    return res["statusCode"], parsed, res.get("headers", {})


def test_post_event_export_authorization_csv_sanitization_and_mystery_aliases():
    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    lambda_function.set_repo(repo)
    try:
        # 1. Classic group: export blocked BEFORE exchangeDate until completed
        _, grp, _ = _call(
            "POST",
            "/groups",
            "host-1",
            "host@example.com",
            "Host",
            {
                "groupName": "Classic 2026",
                "budget": 1000,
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
        _call("POST", "/groups/join", "m-2", "m2@example.com", "=HYPERLINK(\"http://evil\")", {"inviteCode": code})
        _call("POST", f"/groups/{gid}/draw", "host-1", "host@example.com", "Host", {})
        _call("PUT", f"/groups/{gid}/tracking", "host-1", "host@example.com", "Host", {"giftSent": True})

        # Before event ends -> 400 conflict for host, 403 for regular member
        assert _call("GET", f"/groups/{gid}/export", "host-1", "host@example.com", "Host")[0] == 400
        assert _call("GET", f"/groups/{gid}/export", "m-2", "m2@example.com", "Ananya")[0] == 403

        # Mark exchange completed -> unlocks export & clears GSI2
        st_comp, comp_res, _ = _call("POST", f"/groups/{gid}/complete", "host-1", "host@example.com", "Host", {})
        assert st_comp == 200
        assert comp_res["group"]["status"] == "COMPLETED"
        assert "GSI2PK" not in repo.get_group_bundle(gid)["meta"]

        # Dashboard /me reflects groupStatus == COMPLETED alongside accurate UTC offset date checks
        st_me, me_res, _ = _call("GET", "/me", "m-2", "m2@example.com", "Ananya")
        assert st_me == 200
        assert me_res["groups"][0]["groupStatus"] == "COMPLETED"
        tz_view = repo.get_member_view(gid, "host-1", now_iso="2099-12-22T05:30:00+05:30")
        assert tz_view["group"]["status"] == "COMPLETED"
        assert tz_view["group"]["eventEnded"] is True

        # Regular member still forbidden from exporting all matches (403)
        assert _call("GET", f"/groups/{gid}/export", "m-2", "m2@example.com", "Ananya")[0] == 403

        # Host exports JSON & raw CSV (with formula injection escaped & no emails leaked)
        st_json, json_res, _ = _call("GET", f"/groups/{gid}/export", "host-1", "host@example.com", "Host")
        assert st_json == 200
        assert json_res["totalMatches"] == 2
        assert "m2@example.com" not in json.dumps(json_res)
        assert "host@example.com" not in json.dumps(json_res)

        st_csv, csv_body, csv_headers = _call(
            "GET",
            f"/groups/{gid}/export",
            "host-1",
            "host@example.com",
            "Host",
            query={"format": "csv"},
        )
        assert st_csv == 200
        assert "text/csv" in csv_headers["Content-Type"]
        assert "attachment" in csv_headers["Content-Disposition"]
        assert "'=HYPERLINK" in csv_body

        # 2. Mystery Mode past exchangeDate uses aliases instead of real names
        _, mys, _ = _call(
            "POST",
            "/groups",
            "host-1",
            "host@example.com",
            "Real Host Name",
            {
                "groupName": "Mystery After Event",
                "budget": 500,
                "deliveryMode": "IN_PERSON",
                "revealMode": "FULLY_UNKNOWN",
                "joinDeadline": "2099-12-20T00:00:00+00:00",
                "leaveDeadline": "2099-12-21T00:00:00+00:00",
                "sendByDate": "2020-12-22T00:00:00+00:00",
                "exchangeDate": "2020-12-25T00:00:00+00:00",
            },
        )
        mgid = mys["group"]["groupId"]
        _call("POST", "/groups/join", "m-9", "m9@example.com", "Secret Real Person", {"inviteCode": mys["group"]["inviteCode"]})
        _call("POST", f"/groups/{mgid}/draw", "host-1", "host@example.com", "Real Host Name", {})
        st_m, mys_exp, _ = _call("GET", f"/groups/{mgid}/export", "host-1", "host@example.com", "Real Host Name")
        assert st_m == 200
        assert "Real Host Name" not in json.dumps(mys_exp["results"])
        assert "Secret Real Person" not in json.dumps(mys_exp["results"])
    finally:
        lambda_function.set_repo(None)
