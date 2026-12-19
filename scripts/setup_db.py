"""
Idempotent DynamoDB index setup script for the existing `SecretSanta` table.
LOCAL FILE ONLY — do not run until AWS changes are approved.

Usage (after approval):
    python scripts/setup_db.py --profile secret-santa --region ap-south-2
"""

from __future__ import annotations

import argparse
import time
import boto3


GSIS_TO_ENSURE = [
    {
        "IndexName": "GSI1",
        "AttributeDefinitions": [
            {"AttributeName": "GSI1PK", "AttributeType": "S"},
            {"AttributeName": "GSI1SK", "AttributeType": "S"},
        ],
        "KeySchema": [
            {"AttributeName": "GSI1PK", "KeyType": "HASH"},
            {"AttributeName": "GSI1SK", "KeyType": "RANGE"},
        ],
        "Projection": {"ProjectionType": "ALL"},
    },
    {
        "IndexName": "GSI2",
        "AttributeDefinitions": [
            {"AttributeName": "GSI2PK", "AttributeType": "S"},
            {"AttributeName": "GSI2SK", "AttributeType": "S"},
        ],
        "KeySchema": [
            {"AttributeName": "GSI2PK", "KeyType": "HASH"},
            {"AttributeName": "GSI2SK", "KeyType": "RANGE"},
        ],
        "Projection": {"ProjectionType": "ALL"},
    },
]


def wait_for_active(client, table_name: str, index_name: str) -> None:
    while True:
        desc = client.describe_table(TableName=table_name)["Table"]
        gsis = {g["IndexName"]: g["IndexStatus"] for g in desc.get("GlobalSecondaryIndexes", [])}
        status = gsis.get(index_name)
        print(f"  [{index_name}] status = {status}")
        if status == "ACTIVE":
            return
        time.sleep(5)


def ensure_gsis(profile: str, region: str, table_name: str, dry_run: bool = False) -> None:
    session = boto3.Session(profile_name=profile, region_name=region)
    client = session.client("dynamodb")

    desc = client.describe_table(TableName=table_name)["Table"]
    existing_gsis = {g["IndexName"]: g["IndexStatus"] for g in desc.get("GlobalSecondaryIndexes", [])}
    existing_attrs = {a["AttributeName"]: a["AttributeType"] for a in desc.get("AttributeDefinitions", [])}

    print(f"Table '{table_name}' status: {desc['TableStatus']}, existing GSIs: {existing_gsis}")

    for spec in GSIS_TO_ENSURE:
        idx_name = spec["IndexName"]
        if idx_name in existing_gsis:
            print(f"Skipping {idx_name}: already exists ({existing_gsis[idx_name]}).")
            continue

        new_attrs = [
            attr for attr in spec["AttributeDefinitions"]
            if attr["AttributeName"] not in existing_attrs
        ]
        all_attrs = [
            {"AttributeName": k, "AttributeType": v}
            for k, v in {**existing_attrs, **{a["AttributeName"]: a["AttributeType"] for a in new_attrs}}.items()
        ]

        if dry_run:
            print(f"[DRY RUN] Would create {idx_name} on '{table_name}' with key schema {spec['KeySchema']}")
            continue

        print(f"Creating {idx_name} on '{table_name}'...")
        client.update_table(
            TableName=table_name,
            AttributeDefinitions=all_attrs,
            GlobalSecondaryIndexUpdates=[
                {
                    "Create": {
                        "IndexName": idx_name,
                        "KeySchema": spec["KeySchema"],
                        "Projection": spec["Projection"],
                    }
                }
            ],
        )
        existing_attrs.update({a["AttributeName"]: a["AttributeType"] for a in new_attrs})
        wait_for_active(client, table_name, idx_name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Ensure GSI1 & GSI2 exist on SecretSanta table.")
    parser.add_argument("--profile", default="secret-santa")
    parser.add_argument("--region", default="ap-south-2")
    parser.add_argument("--table", default="SecretSanta")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    ensure_gsis(args.profile, args.region, args.table, dry_run=args.dry_run)
