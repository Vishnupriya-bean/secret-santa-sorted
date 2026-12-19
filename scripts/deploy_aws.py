"""Controlled AWS deployment orchestrator for Secret Santa.

Defaults to DRY-RUN mode (prints exact commands without contacting or modifying AWS).
Only executes AWS updates when `--execute` is explicitly supplied after user approval.

Deployment sequence:
1. Verify/create DynamoDB GSIs (`scripts/setup_db.py`) without deleting SecretSanta table.
2. Package minimal Lambda zip (`scripts/package_lambda.py`).
3. Update existing `SecretSantaAPI` Lambda code + configuration (`TABLE_NAME`,
   `ALLOWED_ORIGIN`, `CORS_MANAGED_BY_APIGW`, timeout, memory).
4. Deploy `infra/template.yaml` (Cognito, HTTP API Gateway, least-privilege IAM,
   EventBridge daily reminder schedule).
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT_DIR / "scripts"))

from package_lambda import DEFAULT_OUTPUT_ZIP, EXPECTED_HANDLER, build_lambda_package  # noqa: E402

HTTPS_ORIGIN_RE = re.compile(r"^https://[a-zA-Z0-9.-]+(:[0-9]+)?$")


def validate_allowed_origin(origin: str) -> str:
    cleaned = (origin or "").strip().rstrip("/")
    if cleaned == "*" or not HTTPS_ORIGIN_RE.fullmatch(cleaned):
        raise ValueError(
            "AllowedOrigin must be a single HTTPS frontend origin without a trailing slash "
            "(e.g. https://main.d123456.amplifyapp.com). Wildcard '*' is rejected."
        )
    return cleaned


def build_deployment_plan(
    *,
    profile: str,
    region: str,
    stack_name: str,
    allowed_origin: str,
    table_name: str = "SecretSanta",
    function_name: str = "SecretSantaAPI",
    role_name: str = "SecretSantaAPI-role-cac2ei7r",
    timeout_seconds: int = 15,
    memory_mb: int = 256,
    zip_path: Path = DEFAULT_OUTPUT_ZIP,
) -> list[list[str]]:
    """Builds the ordered list of CLI commands to deploy DynamoDB GSIs, Lambda code, and SAM stack."""
    origin = validate_allowed_origin(allowed_origin)
    env_json = json.dumps(
        {
            "Variables": {
                "TABLE_NAME": table_name,
                "ALLOWED_ORIGIN": origin,
                "CORS_MANAGED_BY_APIGW": "1",
            }
        },
        separators=(",", ":"),
    )

    return [
        [
            sys.executable,
            str(ROOT_DIR / "scripts" / "setup_db.py"),
            "--profile",
            profile,
            "--region",
            region,
            "--table",
            table_name,
        ],
        [
            "aws",
            "lambda",
            "update-function-code",
            "--function-name",
            function_name,
            "--zip-file",
            f"fileb://{zip_path}",
            "--region",
            region,
            "--profile",
            profile,
        ],
        [
            "aws",
            "lambda",
            "wait",
            "function-updated-v2",
            "--function-name",
            function_name,
            "--region",
            region,
            "--profile",
            profile,
        ],
        [
            "aws",
            "lambda",
            "update-function-configuration",
            "--function-name",
            function_name,
            "--handler",
            EXPECTED_HANDLER,
            "--timeout",
            str(timeout_seconds),
            "--memory-size",
            str(memory_mb),
            "--environment",
            env_json,
            "--region",
            region,
            "--profile",
            profile,
        ],
        [
            "aws",
            "cloudformation",
            "deploy",
            "--template-file",
            str(ROOT_DIR / "infra" / "template.yaml"),
            "--stack-name",
            stack_name,
            "--capabilities",
            "CAPABILITY_NAMED_IAM",
            "--parameter-overrides",
            f"ExistingTableName={table_name}",
            f"ExistingLambdaName={function_name}",
            f"ExistingLambdaRoleName={role_name}",
            f"AllowedOrigin={origin}",
            "--region",
            region,
            "--profile",
            profile,
        ],
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="Package and deploy Secret Santa backend to AWS.")
    parser.add_argument("--allowed-origin", required=True, help="Exact Amplify HTTPS origin (no trailing slash).")
    parser.add_argument("--profile", default="secret-santa")
    parser.add_argument("--region", default="ap-south-2")
    parser.add_argument("--stack-name", default="secret-santa-backend")
    parser.add_argument("--table-name", default="SecretSanta")
    parser.add_argument("--function-name", default="SecretSantaAPI")
    parser.add_argument("--role-name", default="SecretSantaAPI-role-cac2ei7r")
    parser.add_argument("--timeout", type=int, default=15)
    parser.add_argument("--memory-size", type=int, default=256)
    parser.add_argument(
        "--execute",
        action="store_true",
        help="Actually run AWS mutations. Omit for safe local build + dry-run preview.",
    )
    args = parser.parse_args()

    pkg_result = build_lambda_package(output_path=DEFAULT_OUTPUT_ZIP, verify=True)
    commands = build_deployment_plan(
        profile=args.profile,
        region=args.region,
        stack_name=args.stack_name,
        allowed_origin=args.allowed_origin,
        table_name=args.table_name,
        function_name=args.function_name,
        role_name=args.role_name,
        timeout_seconds=args.timeout,
        memory_mb=args.memory_size,
        zip_path=DEFAULT_OUTPUT_ZIP,
    )

    if not args.execute:
        print(json.dumps({"mode": "DRY_RUN", "package": pkg_result["package"], "commands": commands}, indent=2))
        return

    for cmd in commands:
        print(f"Running: {' '.join(cmd)}")
        subprocess.run(cmd, check=True)


if __name__ == "__main__":
    main()
