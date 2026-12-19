"""Integration tests for the local HTTP adapter (`local_server.py`) wrapping `lambda_handler`."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request

import pytest

from local_server import create_local_server


@pytest.fixture()
def base_url():
    server = create_local_server(host="127.0.0.1", port=0)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.shutdown()
        server.server_close()


def _request(url: str, method: str = "GET", payload: dict | None = None, headers: dict | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req_headers = {"Content-Type": "application/json", **(headers or {})}
    req = urllib.request.Request(url, data=data, method=method, headers=req_headers)
    with urllib.request.urlopen(req) as resp:
        raw = resp.read().decode("utf-8")
        return resp.status, json.loads(raw) if raw else {}, dict(resp.headers)


def test_health_endpoint(base_url: str):
    status, body, _ = _request(f"{base_url}/health")
    assert status == 200
    assert body == {"status": "ok", "service": "SecretSantaAPI"}


def test_create_and_list_groups_via_http(base_url: str):
    dev_headers = {
        "X-Dev-User-Id": "local-u1",
        "X-Dev-Email": "rahul@example.com",
        "X-Dev-Name": "Rahul",
    }
    status, created, _ = _request(
        f"{base_url}/groups",
        method="POST",
        headers=dev_headers,
        payload={
            "groupName": "Winter Hacks Team",
            "budget": 1000,
            "currency": "INR",
            "deliveryMode": "IN_PERSON",
            "revealMode": "TRADITIONAL",
            "joinDeadline": "2026-12-20T18:00:00+05:30",
            "leaveDeadline": "2026-12-21T18:00:00+05:30",
            "sendByDate": "2026-12-23T18:00:00+05:30",
            "exchangeDate": "2026-12-26T18:00:00+05:30",
        },
    )
    assert status == 201
    assert created["group"]["groupName"] == "Winter Hacks Team"
    assert len(created["group"]["inviteCode"]) == 8

    status, listed, _ = _request(f"{base_url}/groups", headers=dev_headers)
    assert status == 200
    assert len(listed["groups"]) == 1
    assert listed["groups"][0]["groupId"] == created["group"]["groupId"]


def test_anonymous_request_returns_401(base_url: str):
    req = urllib.request.Request(
        f"{base_url}/groups",
        method="GET",
        headers={"X-Dev-Anonymous": "1"},
    )
    with pytest.raises(urllib.error.HTTPError) as exc_info:
        urllib.request.urlopen(req)
    assert exc_info.value.code == 401


def test_http_options_preflight_and_error_cors_headers(base_url: str):
    # Allowed local frontend origin passes preflight without auth headers
    status, body, headers = _request(
        f"{base_url}/groups",
        method="OPTIONS",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,authorization",
        },
    )
    assert status == 204
    assert body == {}
    assert headers.get("Access-Control-Allow-Origin") == "http://localhost:5173"
    assert headers.get("Access-Control-Allow-Headers") == "Content-Type,Authorization"
    assert "PATCH" in (headers.get("Access-Control-Allow-Methods") or "")

    # Untrusted origin is rejected cleanly without Access-Control-Allow-Origin
    bad_req = urllib.request.Request(
        f"{base_url}/groups",
        method="OPTIONS",
        headers={"Origin": "https://evil.example.com"},
    )
    with pytest.raises(urllib.error.HTTPError) as bad_preflight:
        urllib.request.urlopen(bad_req)
    assert bad_preflight.value.code == 403
    assert bad_preflight.value.headers.get("Access-Control-Allow-Origin") is None

    # Error response (401) for allowed origin retains CORS header so frontend can read error JSON
    unauth_req = urllib.request.Request(
        f"{base_url}/me",
        method="GET",
        headers={"Origin": "http://localhost:5173", "X-Dev-Anonymous": "1"},
    )
    with pytest.raises(urllib.error.HTTPError) as err_resp:
        urllib.request.urlopen(unauth_req)
    assert err_resp.value.code == 401
    assert err_resp.value.headers.get("Access-Control-Allow-Origin") == "http://localhost:5173"
