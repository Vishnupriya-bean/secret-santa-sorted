"""Build and verify the minimal AWS Lambda deployment zip for `SecretSantaAPI`.

Only production runtime modules (`lambda_function.py`, `db.py`, `matcher.py`,
`models.py`) are placed at the root of the archive so `lambda_function.lambda_handler`
imports cleanly without local dev servers, in-memory stubs, tests, or secrets.

Usage:
    .venv\\Scripts\\python.exe scripts\\package_lambda.py
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT_DIR / "backend"
DEFAULT_OUTPUT_ZIP = BACKEND_DIR / "build" / "secret-santa-lambda.zip"

PRODUCTION_MODULES = (
    "lambda_function.py",
    "db.py",
    "matcher.py",
    "models.py",
)
ALLOWED_THIRD_PARTY_IMPORTS = frozenset({"boto3", "botocore"})
EXCLUDED_FILES = frozenset({"local_server.py", "local_dynamo.py", "requirements.txt"})
EXPECTED_HANDLER = "lambda_function.lambda_handler"

_FORBIDDEN_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("aws_access_key_id", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("aws_secret_literal", re.compile(r"(?i)aws_secret_access_key\s*=")),
    ("private_key_block", re.compile(r"-----BEGIN (?:RSA|EC|OPENSSH|PRIVATE) KEY-----")),
    ("windows_user_path", re.compile(r"[A-Za-z]:\\Users\\")),
    ("posix_home_path", re.compile(r"(?<![a-zA-Z0-9_])/(?:Users|home)/[a-zA-Z0-9._-]+/")),
)


def _extract_top_level_imports(source: str) -> set[str]:
    tree = ast.parse(source)
    imports: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imports.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom):
            if node.level > 0:
                imports.add("<relative>")
            elif node.module:
                imports.add(node.module.split(".")[0])
    return imports


def audit_production_modules(backend_dir: Path = BACKEND_DIR) -> dict[str, Any]:
    """Validates imports, handler presence, env usage, and absence of secrets/local paths."""
    internal_stems = {Path(name).stem for name in PRODUCTION_MODULES}
    stdlib_names = set(getattr(sys, "stdlib_module_names", set()))
    allowed_roots = internal_stems | stdlib_names | ALLOWED_THIRD_PARTY_IMPORTS

    report: dict[str, Any] = {
        "modules": list(PRODUCTION_MODULES),
        "handler": EXPECTED_HANDLER,
        "imports": {},
    }

    combined_source_parts: list[str] = []
    for filename in PRODUCTION_MODULES:
        file_path = backend_dir / filename
        if not file_path.is_file():
            raise FileNotFoundError(f"Required production module missing: {file_path}")

        source = file_path.read_text(encoding="utf-8")
        combined_source_parts.append(source)
        compile(source, str(file_path), "exec")

        imported = sorted(_extract_top_level_imports(source))
        unexpected = [name for name in imported if name not in allowed_roots]
        if unexpected:
            raise ValueError(
                f"{filename} imports disallowed/unbundled modules {unexpected}. "
                f"Only stdlib, {sorted(internal_stems)}, and {sorted(ALLOWED_THIRD_PARTY_IMPORTS)} are permitted."
            )
        report["imports"][filename] = imported

        for label, pattern in _FORBIDDEN_PATTERNS:
            if pattern.search(source):
                raise ValueError(f"Forbidden pattern '{label}' detected in {filename}")

        if filename == "lambda_function.py":
            tree = ast.parse(source)
            top_defs = {
                node.name
                for node in tree.body
                if isinstance(node, ast.FunctionDef)
            }
            if "lambda_handler" not in top_defs:
                raise ValueError("lambda_function.py must define top-level `lambda_handler(event, context)`")

    combined = "\n".join(combined_source_parts)
    for env_key in ("TABLE_NAME", "ALLOWED_ORIGIN", "AWS_LAMBDA_FUNCTION_NAME"):
        if env_key not in combined:
            raise ValueError(f"Expected environment variable reference `{env_key}` not found in production code.")

    return report


def verify_lambda_package(zip_path: Path = DEFAULT_OUTPUT_ZIP, run_isolated_import: bool = True) -> dict[str, Any]:
    """Verifies archive contents match PRODUCTION_MODULES and execute cleanly when unzipped alone."""
    if not zip_path.is_file():
        raise FileNotFoundError(f"Lambda zip package not found: {zip_path}")

    with zipfile.ZipFile(zip_path, "r") as zf:
        entries = zf.namelist()
        if sorted(entries) != sorted(PRODUCTION_MODULES):
            raise ValueError(
                f"Lambda zip entries {entries} do not match exact production allowlist {list(PRODUCTION_MODULES)}"
            )
        for entry in entries:
            if "/" in entry or "\\" in entry or entry in EXCLUDED_FILES or entry.endswith(".pyc"):
                raise ValueError(f"Unexpected path or excluded file in Lambda zip: {entry}")

    if run_isolated_import:
        with tempfile.TemporaryDirectory() as tmpdir:
            with zipfile.ZipFile(zip_path, "r") as zf:
                zf.extractall(tmpdir)
            smoke_code = "\n".join(
                [
                    "import json, os, sys",
                    f"tmp = os.path.realpath({tmpdir!r})",
                    f"repo = os.path.realpath({str(ROOT_DIR)!r})",
                    "sys.path = [tmp] + [p for p in sys.path if p and os.path.realpath(p) != repo and not os.path.realpath(p).startswith(repo + os.sep + 'backend')]",
                    "import lambda_function, db, matcher, models",
                    "for m in (lambda_function, db, matcher, models):",
                    "    assert os.path.dirname(os.path.realpath(m.__file__)) == tmp, m.__file__",
                    "res = lambda_function.lambda_handler({'version': '2.0', 'rawPath': '/health', 'requestContext': {'http': {'method': 'GET', 'path': '/health'}}})",
                    "assert res['statusCode'] == 200, res",
                    "assert json.loads(res['body'])['status'] == 'ok'",
                ]
            )
            clean_env = {k: v for k, v in dict(**__import__("os").environ).items() if k != "PYTHONPATH"}
            proc = subprocess.run(
                [sys.executable, "-c", smoke_code],
                cwd=tmpdir,
                env=clean_env,
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0:
                raise RuntimeError(
                    f"Isolated zip import check failed (exit {proc.returncode}): {proc.stderr or proc.stdout}"
                )

    return {
        "zipPath": str(zip_path),
        "sizeBytes": zip_path.stat().st_size,
        "entries": entries,
        "handler": EXPECTED_HANDLER,
    }


def build_lambda_package(
    output_path: Path = DEFAULT_OUTPUT_ZIP,
    backend_dir: Path = BACKEND_DIR,
    verify: bool = True,
) -> dict[str, Any]:
    """Audits production modules and builds a deterministic Lambda zip archive."""
    audit = audit_production_modules(backend_dir)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    fixed_date_time = (2026, 1, 1, 0, 0, 0)
    with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for filename in PRODUCTION_MODULES:
            src_path = backend_dir / filename
            info = zipfile.ZipInfo(filename=filename, date_time=fixed_date_time)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, src_path.read_bytes())

    verification = verify_lambda_package(output_path, run_isolated_import=verify) if verify else {}
    return {"audit": audit, "package": verification}


def main() -> None:
    parser = argparse.ArgumentParser(description="Build and verify SecretSantaAPI Lambda deployment zip.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_ZIP)
    parser.add_argument("--no-verify-import", action="store_true")
    args = parser.parse_args()

    result = build_lambda_package(output_path=args.output, verify=not args.no_verify_import)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
