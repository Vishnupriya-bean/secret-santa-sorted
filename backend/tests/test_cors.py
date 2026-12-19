"""Automated CORS, OPTIONS preflight, origin validation, and SAM config tests."""

from __future__ import annotations

import json
from pathlib import Path
import re

import lambda_function
from db import SecretSantaRepository
from local_dynamo import InMemoryDynamoDB


ROOT_DIR = Path(__file__).resolve().parents[2]
TEMPLATE_PATH = ROOT_DIR / "infra" / "template.yaml"


def _make_event(method: str, path: str, origin: str | None = None, claims: dict | None = None, body: str = ""):
    headers = {"content-type": "application/json"}
    if origin is not None:
        headers["origin"] = origin
    event = {
        "version": "2.0",
        "rawPath": path,
        "headers": headers,
        "requestContext": {"http": {"method": method, "path": path}},
        "body": body,
    }
    if claims:
        event["requestContext"]["authorizer"] = {"jwt": {"claims": claims}}
    return event


def test_local_options_preflight_allows_local_origin_without_auth():
    res = lambda_function.lambda_handler(_make_event("OPTIONS", "/groups", origin="http://localhost:5173"))
    assert res["statusCode"] == 204
    assert res["body"] == ""
    assert res["headers"]["Access-Control-Allow-Origin"] == "http://localhost:5173"
    assert res["headers"]["Access-Control-Allow-Headers"] == "Content-Type,Authorization"
    assert res["headers"]["Access-Control-Allow-Methods"] == "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    assert res["headers"]["Vary"] == "Origin"
    assert res["headers"]["Access-Control-Allow-Origin"] != "*"


def test_local_options_preflight_rejects_untrusted_origin():
    res = lambda_function.lambda_handler(_make_event("OPTIONS", "/groups", origin="https://evil.example.com"))
    assert res["statusCode"] == 403
    assert "Access-Control-Allow-Origin" not in res["headers"]
    assert res["headers"]["Vary"] == "Origin"


def test_local_error_responses_include_consistent_cors_for_allowed_and_omit_for_rejected_origin(monkeypatch):
    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    lambda_function.set_repo(repo)
    allowed = "http://127.0.0.1:5173"
    rejected = "https://attacker.example.com"
    try:
        # 401 unauthorized error
        r401 = lambda_function.lambda_handler(_make_event("GET", "/me", origin=allowed))
        assert r401["statusCode"] == 401
        assert r401["headers"]["Access-Control-Allow-Origin"] == allowed

        r401_bad = lambda_function.lambda_handler(_make_event("GET", "/me", origin=rejected))
        assert r401_bad["statusCode"] == 401
        assert "Access-Control-Allow-Origin" not in r401_bad["headers"]

        # 400 malformed JSON error
        r400 = lambda_function.lambda_handler(_make_event("POST", "/groups", origin=allowed, body="{bad"))
        assert r400["statusCode"] == 400
        assert r400["headers"]["Access-Control-Allow-Origin"] == allowed

        # 404 unknown route error
        r404 = lambda_function.lambda_handler(
            _make_event("GET", "/does-not-exist", origin=allowed, claims={"sub": "u1", "email": "u1@example.com"})
        )
        assert r404["statusCode"] == 404
        assert r404["headers"]["Access-Control-Allow-Origin"] == allowed

        # 500 unexpected server exception
        def _boom(*_args, **_kwargs):
            raise RuntimeError("boom")

        monkeypatch.setattr(repo, "list_user_groups", _boom)
        r500 = lambda_function.lambda_handler(
            _make_event("GET", "/groups", origin=allowed, claims={"sub": "u1", "email": "u1@example.com"})
        )
        assert r500["statusCode"] == 500
        assert r500["headers"]["Access-Control-Allow-Origin"] == allowed
    finally:
        lambda_function.set_repo(None)


def test_production_lambda_avoids_duplicate_cors_headers_when_apigw_manages_cors(monkeypatch):
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "SecretSantaAPI")
    res = lambda_function.lambda_handler(_make_event("GET", "/health", origin="https://main.d123.amplifyapp.com"))
    assert res["statusCode"] == 200
    assert "Access-Control-Allow-Origin" not in res["headers"]
    assert "Access-Control-Allow-Headers" not in res["headers"]


def test_production_lambda_strict_origin_when_explicitly_enabled_never_allows_wildcard_or_localhost(monkeypatch):
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "SecretSantaAPI")
    monkeypatch.setenv("CORS_MANAGED_BY_APIGW", "0")
    monkeypatch.setenv("ALLOWED_ORIGIN", "*,https://main.d123456.amplifyapp.com")

    ok = lambda_function.lambda_handler(_make_event("GET", "/health", origin="https://main.d123456.amplifyapp.com"))
    assert ok["statusCode"] == 200
    assert ok["headers"]["Access-Control-Allow-Origin"] == "https://main.d123456.amplifyapp.com"

    local_blocked = lambda_function.lambda_handler(_make_event("OPTIONS", "/groups", origin="http://localhost:5173"))
    assert local_blocked["statusCode"] == 403
    assert "Access-Control-Allow-Origin" not in local_blocked["headers"]

    evil_blocked = lambda_function.lambda_handler(_make_event("GET", "/me", origin="https://evil.com"))
    assert evil_blocked["statusCode"] == 401
    assert "Access-Control-Allow-Origin" not in evil_blocked["headers"]


def test_sam_template_configures_strict_cors_and_unauthenticated_preflight():
    template = TEMPLATE_PATH.read_text(encoding="utf-8")

    # No wildcard Default: '*' anywhere in AllowedOrigin
    assert "Default: '*'" not in template
    assert 'Default: "*"' not in template
    assert re.search(r"AllowedOrigin:\s*\n\s*Type:\s*String\s*\n\s*AllowedPattern:\s*'\^https://", template)

    # CorsConfiguration specifies exact origin parameter, methods (incl. PATCH & OPTIONS), and headers
    assert "!Ref AllowedOrigin" in template
    for method in ("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"):
        assert f"- {method}" in template
    assert "- Content-Type" in template
    assert "- Authorization" in template

    # Explicit method routes prevent `ANY /{proxy+}` from forcing JWT auth onto OPTIONS preflight
    assert "RouteKey: ANY /{proxy+}" not in template
    for method in ("GET", "POST", "PUT", "PATCH", "DELETE"):
        assert f"RouteKey: {method} /{{proxy+}}" in template
