"""
Local HTTP adapter that translates browser/curl requests into API Gateway HTTP API v2
events for `lambda_function.lambda_handler`, backed by `InMemoryDynamoDB`.

Never touches AWS resources. Run with:
    .venv\\Scripts\\python.exe backend\\local_server.py
"""

from __future__ import annotations

import argparse
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import lambda_function  # noqa: E402
from db import SecretSantaRepository  # noqa: E402
from local_dynamo import InMemoryDynamoDB  # noqa: E402


def build_apigw_v2_event(
    method: str,
    raw_url: str,
    headers: dict[str, str],
    body_text: str,
) -> dict[str, Any]:
    """Constructs an API Gateway HTTP API v2 payload compatible with lambda_handler."""
    parsed = urlparse(raw_url)
    query_params = {k: v[-1] for k, v in parse_qs(parsed.query).items()}
    lower_headers = {k.lower(): v for k, v in headers.items()}

    event: dict[str, Any] = {
        "version": "2.0",
        "routeKey": f"{method} {parsed.path}",
        "rawPath": parsed.path,
        "rawQueryString": parsed.query,
        "queryStringParameters": query_params or None,
        "headers": lower_headers,
        "requestContext": {
            "http": {
                "method": method,
                "path": parsed.path,
            }
        },
        "body": body_text,
        "isBase64Encoded": False,
    }

    auth_header = lower_headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        verified = lambda_function.verify_session_token(auth_header[7:].strip())
        if verified:
            event["requestContext"]["authorizer"] = {"jwt": {"claims": verified}}
    elif lower_headers.get("x-dev-anonymous") != "1":
        event["requestContext"]["authorizer"] = {
            "jwt": {
                "claims": {
                    "sub": lower_headers.get("x-dev-user-id", "dev-user-1"),
                    "email": lower_headers.get("x-dev-email", "rahul.local@example.com"),
                    "name": lower_headers.get("x-dev-name", "Rahul"),
                }
            }
        }

    return event


class LambdaLocalHandler(BaseHTTPRequestHandler):
    """Forwards HTTP requests to `lambda_function.lambda_handler`."""

    def _dispatch(self, method: str) -> None:
        length = int(self.headers.get("Content-Length", "0") or "0")
        body_text = self.rfile.read(length).decode("utf-8") if length > 0 else ""
        header_dict = {k: v for k, v in self.headers.items()}

        event = build_apigw_v2_event(method, self.path, header_dict, body_text)
        result = lambda_function.lambda_handler(event, context=None)

        status_code = int(result.get("statusCode", 200))
        resp_headers = dict(result.get("headers", {}))
        resp_headers["Access-Control-Allow-Headers"] = (
            "Content-Type,Authorization,X-Dev-User-Id,X-Dev-Email,X-Dev-Name,X-Dev-Anonymous"
        )

        self.send_response(status_code)
        for key, value in resp_headers.items():
            self.send_header(key, str(value))
        self.end_headers()

        resp_body = result.get("body", "")
        if isinstance(resp_body, dict):
            resp_body = json.dumps(resp_body)
        if status_code != 204 and resp_body:
            self.wfile.write(resp_body.encode("utf-8"))

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_PUT(self) -> None:
        self._dispatch("PUT")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")

    def do_OPTIONS(self) -> None:
        self._dispatch("OPTIONS")

    def log_message(self, format: str, *args: Any) -> None:
        print(f"[local_server] {self.address_string()} - {format % args}")


def create_local_server(host: str = "127.0.0.1", port: int = 8000) -> ThreadingHTTPServer:
    """Initializes the in-memory DynamoDB stub and returns a configured HTTP server."""
    stub = InMemoryDynamoDB()
    lambda_function.set_repo(
        SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    )
    return ThreadingHTTPServer((host, port), LambdaLocalHandler)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run SecretSantaAPI Lambda handler locally.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    server = create_local_server(host=args.host, port=args.port)
    print(f"SecretSantaAPI local adapter running on http://{args.host}:{args.port} (in-memory DynamoDB)")
    print("Ready: /health, /me, /wishlists, /groups, /groups/join, /groups/{id}/*, /reminders/pending")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down local server.")
        server.server_close()
