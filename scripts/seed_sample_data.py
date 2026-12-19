"""
Seeds non-destructive sample records under GROUP#DEMO2026 & USER#demo-* into `SecretSanta`.
Never overwrites or deletes existing items such as GROUP#TEST / MEMBER#TEST01.

Usage (after approval and after GSI1/GSI2 exist):
    python scripts/seed_sample_data.py --profile secret-santa --region ap-south-2
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import boto3

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from db import SecretSantaRepository  # noqa: E402
from matcher import BlockRule, generate_draw  # noqa: E402
from models import DeliveryMode, RevealMode  # noqa: E402


def seed(profile: str, region: str, table_name: str) -> None:
    session = boto3.Session(profile_name=profile, region_name=region)
    ddb = session.resource("dynamodb")
    repo = SecretSantaRepository(table_name=table_name, dynamodb_resource=ddb)

    users = [
        ("demo-u1", "Rahul Sharma", "rahul.demo@example.com"),
        ("demo-u2", "Ananya Rao", "ananya.demo@example.com"),
        ("demo-u3", "Vikram Patel", "vikram.demo@example.com"),
        ("demo-u4", "Meera Nair", "meera.demo@example.com"),
    ]
    for uid, name, email in users:
        repo.upsert_user_profile(uid, name, email, {"city": "Hyderabad", "pincode": "500081"})

    repo.save_wishlist(
        "demo-u2",
        "Cozy Winter Books",
        [{"itemId": "w1", "name": "Hardcover Sci-Fi Novel", "estimatedPrice": 650, "priority": "HIGH"}],
        wishlist_id="wl-books",
    )

    repo.create_group(
        organizer_user_id="demo-u1",
        organizer_name="Rahul Sharma",
        organizer_email="rahul.demo@example.com",
        group_name="Winter Hacks Demo Crew",
        budget=1000,
        currency="INR",
        delivery_mode=DeliveryMode.CENTRAL_ORGANIZER,
        reveal_mode=RevealMode.TRADITIONAL,
        join_deadline="2026-12-20T18:00:00+05:30",
        leave_deadline="2026-12-21T18:00:00+05:30",
        send_by_date="2026-12-23T18:00:00+05:30",
        exchange_date="2026-12-26T18:00:00+05:30",
        central_organizer_address={"name": "Rahul Sharma", "city": "Hyderabad", "street": "Central Hall"},
        group_id="DEMO2026",
        invite_code="DEMO2026",
    )

    for uid, name, email in users[1:]:
        repo.join_group("DEMO2026", uid, name, email)

    repo.add_personal_block("DEMO2026", "demo-u2", "demo-u3", reason="Roommates")
    assignments = generate_draw(
        [u[0] for u in users],
        blocks=[BlockRule("demo-u2", "demo-u3"), BlockRule("demo-u3", "demo-u2")],
        seed=42,
    )
    repo.commit_draw("DEMO2026", assignments, expected_version=1, send_by_date="2026-12-23T18:00:00+05:30")
    repo.ask_predefined_question("DEMO2026", "demo-u1", assignments["demo-u1"], "FAVORITE_COLOR")
    print("Seeded GROUP#DEMO2026 successfully without touching GROUP#TEST.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--profile", default="secret-santa")
    parser.add_argument("--region", default="ap-south-2")
    parser.add_argument("--table", default="SecretSanta")
    args = parser.parse_args()
    seed(args.profile, args.region, args.table)
