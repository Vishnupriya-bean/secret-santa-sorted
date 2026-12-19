"""Automated checks for AWS Lambda packaging completeness, exclusion of local code, and runtime/deploy config."""

from __future__ import annotations

import json
from pathlib import Path
import sys
import zipfile

import pytest

ROOT_DIR = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = ROOT_DIR / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import deploy_aws  # noqa: E402
import package_lambda  # noqa: E402


def test_production_modules_audit_and_build_clean_zip(tmp_path: Path):
    zip_out = tmp_path / "secret-santa-lambda.zip"
    result = package_lambda.build_lambda_package(output_path=zip_out, verify=True)

    assert result["package"]["handler"] == "lambda_function.lambda_handler"
    with zipfile.ZipFile(zip_out, "r") as zf:
        entries = zf.namelist()
    assert sorted(entries) == sorted(["lambda_function.py", "db.py", "matcher.py", "models.py"])
    for forbidden in ("local_server.py", "local_dynamo.py", "requirements.txt"):
        assert forbidden not in entries
    assert not any(e.startswith("tests/") or "__pycache__" in e or e.endswith(".pyc") for e in entries)


def test_deployment_plan_updates_lambda_code_env_vars_and_stack():
    with pytest.raises(ValueError):
        deploy_aws.validate_allowed_origin("*")
    with pytest.raises(ValueError):
        deploy_aws.validate_allowed_origin("http://main.d123.amplifyapp.com")

    commands = deploy_aws.build_deployment_plan(
        profile="secret-santa",
        region="ap-south-2",
        stack_name="secret-santa-backend",
        allowed_origin="https://main.d123456.amplifyapp.com/",
    )

    flattened = [" ".join(cmd) for cmd in commands]
    assert any("setup_db.py" in line for line in flattened)
    assert any("lambda update-function-code" in line and "--function-name SecretSantaAPI" in line for line in flattened)

    cfg_cmd = next(cmd for cmd in commands if "update-function-configuration" in cmd)
    assert "--handler" in cfg_cmd and "lambda_function.lambda_handler" in cfg_cmd
    env_payload = json.loads(cfg_cmd[cfg_cmd.index("--environment") + 1])
    assert env_payload["Variables"] == {
        "TABLE_NAME": "SecretSanta",
        "ALLOWED_ORIGIN": "https://main.d123456.amplifyapp.com",
        "CORS_MANAGED_BY_APIGW": "1",
    }

    cfn_cmd = next(cmd for cmd in commands if "cloudformation" in cmd)
    assert "AllowedOrigin=https://main.d123456.amplifyapp.com" in cfn_cmd


def test_template_iam_least_privilege_and_eventbridge_permissions():
    template = (ROOT_DIR / "infra" / "template.yaml").read_text(encoding="utf-8")

    # DynamoDB IAM permissions match exact runtime methods in db.py
    for required_action in (
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:Query",
        "dynamodb:ConditionCheckItem",
    ):
        assert required_action in template
    assert "dynamodb:*" not in template
    assert "dynamodb:Scan" not in template
    assert "dynamodb:BatchGetItem" not in template

    # EventBridge reminder invocation is scoped with SourceArn
    assert "ScheduledReminderRule:" in template
    assert "Principal: events.amazonaws.com" in template
    assert "SourceArn: !GetAtt ScheduledReminderRule.Arn" in template
