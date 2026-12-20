"""DynamoDB single-table data access layer for Secret Santa."""

from __future__ import annotations

import csv
import hashlib
import hmac
import io
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.types import TypeSerializer

from matcher import (
    BlockRule,
    ImpossibleDrawError,
    generate_draw,
    insert_late_joiner,
    repair_dropout,
)
from models import (
    DEFAULT_MAX_PERSONAL_BLOCKS,
    DEFAULT_MAX_WISHLIST_EXPOSURE,
    PREDEFINED_QUESTIONS,
    BlockType,
    DeliveryMode,
    GroupStatus,
    MemberRole,
    MemberStatus,
    RevealMode,
    gsi1_email,
    gsi1_invite,
    gsi2_reminder_pk,
    gsi2_reminder_sk,
    pk_group,
    pk_user,
    sk_assign,
    sk_block,
    sk_event,
    sk_member,
    sk_meta,
    sk_profile,
    sk_qa,
    sk_wishlist,
)

MAX_GROUP_SIZE = 250  # Supports 100+ participants via chunked TransactWriteItems <= 100 ops.
MAX_GROUP_SIZE_TX = MAX_GROUP_SIZE

_SERIALIZER = TypeSerializer()

_ADJECTIVES = (
    "Frosty", "Velvet", "Jolly", "Sparkling", "Cozy",
    "Golden", "Snowy", "Mirthful", "Silver", "Starry",
)
_NOUNS = (
    "Reindeer", "Penguin", "Robin", "Lantern", "Pinecone",
    "Snowflake", "Fox", "Comet", "Sleigh", "Cocoa",
)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_utc(iso_str: str | None) -> datetime:
    """Parses ISO-8601 timestamps (including 'Z' or numeric offsets) into timezone-aware UTC."""
    raw = str(iso_str or "").strip()
    if not raw:
        return datetime.min.replace(tzinfo=timezone.utc)
    if raw.endswith("Z"):
        raw = f"{raw[:-1]}+00:00"
    elif "T" not in raw and len(raw) == 10:
        raw = f"{raw}T00:00:00+00:00"
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _to_dynamo_value(value: Any) -> Any:
    """Recursively converts floats to Decimal for boto3 DynamoDB compatibility."""
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, list):
        return [_to_dynamo_value(v) for v in value]
    if isinstance(value, dict):
        return {k: _to_dynamo_value(v) for k, v in value.items() if v is not None}
    return value


def _from_dynamo_value(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, list):
        return [_from_dynamo_value(v) for v in value]
    if isinstance(value, dict):
        return {k: _from_dynamo_value(v) for k, v in value.items()}
    return value


def _serialize_item(item: dict[str, Any]) -> dict[str, Any]:
    """Converts a Python dict to low-level DynamoDB AttributeValue map for TransactWriteItems."""
    clean = _to_dynamo_value(item)
    return {k: _SERIALIZER.serialize(v) for k, v in clean.items()}


def _generate_invite_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(8))


def _generate_parcel_code() -> str:
    return f"PKG-{secrets.token_hex(2).upper()}"


def _short_id(value: str) -> str:
    return hashlib.sha1(value.encode("utf-8")).hexdigest()[:8]


def _csv_safe(value: Any) -> str:
    """Prevents CSV/Excel formula injection on user-supplied strings."""
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{text}"
    return text


def _generate_alias() -> str:
    return f"{secrets.choice(_ADJECTIVES)} {secrets.choice(_NOUNS)}"


class ConflictError(ValueError):
    """Raised on duplicate actions, expired deadlines, or optimistic lock conflicts."""


class NotFoundError(LookupError):
    """Raised when a requested group, user, or item does not exist."""


class ForbiddenError(PermissionError):
    """Raised when a caller attempts an action they are not authorized for."""


class UnauthorizedError(PermissionError):
    """Raised when authentication credentials are invalid."""


def _hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), 100_000).hex()
    return f"pbkdf2_sha256${salt}${digest}"


def _verify_password(password: str, stored_hash: str) -> bool:
    parts = (stored_hash or "").split("$")
    if len(parts) != 3 or parts[0] != "pbkdf2_sha256":
        return False
    _, salt_hex, expected_hex = parts
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 100_000).hex()
    return hmac.compare_digest(candidate, expected_hex)


def _sanitize_profile(item: dict[str, Any] | None) -> dict[str, Any] | None:
    if not item:
        return None
    cleaned = _from_dynamo_value(item)
    cleaned.pop("passwordHash", None)
    return cleaned


class SecretSantaRepository:
    """Single-table DynamoDB repository for the `SecretSanta` table."""

    def __init__(
        self,
        table_name: str | None = None,
        dynamodb_resource: Any = None,
        dynamodb_client: Any = None,
    ) -> None:
        self.table_name = table_name or os.environ.get("TABLE_NAME", "SecretSanta")
        self._resource = dynamodb_resource or boto3.resource("dynamodb")
        self._table = self._resource.Table(self.table_name)
        self._client = dynamodb_client or self._resource.meta.client

    def _query_all(self, **kwargs: Any) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        query_kwargs = dict(kwargs)
        while True:
            resp = self._table.query(**query_kwargs)
            items.extend(resp.get("Items", []))
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            query_kwargs["ExclusiveStartKey"] = last_key
        return items

    def _transact_batches(self, ops: list[dict[str, Any]], batch_size: int = 100) -> None:
        for idx in range(0, len(ops), batch_size):
            self._client.transact_write_items(TransactItems=ops[idx : idx + batch_size])

    # ------------------------------------------------------------------
    # Users & Wishlists
    # ------------------------------------------------------------------

    def _get_raw_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        resp = self._table.get_item(Key={"PK": pk_user(user_id), "SK": sk_profile()})
        return resp.get("Item")

    def _get_raw_user_by_email(self, email: str) -> dict[str, Any] | None:
        resp = self._table.query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(gsi1_email(email)) & Key("GSI1SK").eq("USER"),
            Limit=1,
        )
        items = resp.get("Items", [])
        return items[0] if items else None

    def upsert_user_profile(
        self,
        user_id: str,
        name: str,
        email: str,
        default_address: dict[str, str] | None = None,
        avatar: str | None = None,
        about_me: str | None = None,
        password_hash: str | None = None,
    ) -> dict[str, Any]:
        if not name.strip():
            raise ValueError("Name cannot be empty.")
        now = utc_now_iso()
        existing = self._get_raw_user_by_id(user_id)

        item: dict[str, Any] = {
            "PK": pk_user(user_id),
            "SK": sk_profile(),
            "GSI1PK": gsi1_email(email),
            "GSI1SK": "USER",
            "entityType": "USER",
            "userId": user_id,
            "name": name.strip(),
            "email": email.strip().lower(),
            "avatar": (avatar if avatar is not None else (existing or {}).get("avatar", "🎄")),
            "aboutMe": (about_me.strip() if about_me is not None else (existing or {}).get("aboutMe", "")),
            "updatedAt": now,
            "createdAt": existing["createdAt"] if existing else now,
        }
        resolved_pw_hash = password_hash if password_hash is not None else (existing or {}).get("passwordHash")
        if resolved_pw_hash:
            item["passwordHash"] = resolved_pw_hash
        resolved_address = default_address if default_address is not None else (existing or {}).get("defaultAddress")
        if resolved_address:
            item["defaultAddress"] = resolved_address

        self._table.put_item(Item=_to_dynamo_value(item))
        if existing and existing.get("name") != item["name"]:
            for grp in self.list_user_groups(user_id):
                self._table.update_item(
                    Key={"PK": pk_group(grp["groupId"]), "SK": sk_member(user_id)},
                    UpdateExpression="SET displayName = :dn",
                    ExpressionAttributeValues={":dn": item["name"]},
                )
        return _sanitize_profile(item)

    def authenticate_user(self, name: str, email: str, password: str) -> dict[str, Any]:
        clean_email = email.strip().lower()
        clean_name = name.strip()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", clean_email):
            raise ValueError("Please enter a valid email address.")
        if not password or len(password) < 6:
            raise ValueError("Password must be at least 6 characters.")

        existing = self._get_raw_user_by_email(clean_email)
        if existing and existing.get("passwordHash"):
            if not _verify_password(password, existing["passwordHash"]):
                raise UnauthorizedError("Incorrect password for this email address.")
            return _sanitize_profile(existing)

        if not clean_name:
            raise ValueError("Please enter your name so your group knows who joined.")

        uid = existing["userId"] if existing else f"u-{re.sub(r'[^a-z0-9]', '-', clean_email)[:24]}"
        return self.upsert_user_profile(
            user_id=uid,
            name=clean_name,
            email=clean_email,
            password_hash=_hash_password(password),
        )

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        return _sanitize_profile(self._get_raw_user_by_id(user_id))

    def get_user_by_email(self, email: str) -> dict[str, Any] | None:
        return _sanitize_profile(self._get_raw_user_by_email(email))

    def save_wishlist(
        self,
        user_id: str,
        title: str,
        items: list[dict[str, Any]],
        wishlist_id: str | None = None,
    ) -> dict[str, Any]:
        if not title.strip():
            raise ValueError("Wishlist title cannot be empty.")
        wid = wishlist_id or str(uuid.uuid4())[:8]
        normalized_items = []
        for idx, raw in enumerate(items):
            name = str(raw.get("name", "")).strip()
            if not name:
                continue
            normalized_items.append(
                {
                    "itemId": raw.get("itemId") or f"item-{idx + 1}-{str(uuid.uuid4())[:4]}",
                    "name": name,
                    "link": str(raw.get("link", "")).strip(),
                    "estimatedPrice": raw.get("estimatedPrice"),
                    "priority": str(raw.get("priority", "MEDIUM")).upper(),
                    "notes": str(raw.get("notes", "")).strip(),
                }
            )
        record = {
            "PK": pk_user(user_id),
            "SK": sk_wishlist(wid),
            "entityType": "WISHLIST",
            "wishlistId": wid,
            "userId": user_id,
            "title": title.strip(),
            "items": normalized_items,
            "updatedAt": utc_now_iso(),
        }
        self._table.put_item(Item=_to_dynamo_value(record))
        return _from_dynamo_value(record)

    def list_user_wishlists(self, user_id: str) -> list[dict[str, Any]]:
        items = self._query_all(
            KeyConditionExpression=Key("PK").eq(pk_user(user_id)) & Key("SK").begins_with("WISHLIST#")
        )
        return _from_dynamo_value(items)

    def delete_wishlist(self, user_id: str, wishlist_id: str) -> None:
        self._table.delete_item(Key={"PK": pk_user(user_id), "SK": sk_wishlist(wishlist_id)})

    def list_user_groups(self, user_id: str) -> list[dict[str, Any]]:
        items = self._query_all(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(pk_user(user_id)) & Key("GSI1SK").begins_with("GROUP#"),
        )
        active = [_from_dynamo_value(item) for item in items if item.get("status") == MemberStatus.ACTIVE]
        for entry in active:
            gid = entry.get("groupId")
            if not gid:
                continue
            meta_resp = self._table.get_item(
                Key={"PK": pk_group(gid), "SK": sk_meta()},
            )
            meta = _from_dynamo_value(meta_resp.get("Item") or {})
            if meta:
                entry["groupStatus"] = meta.get("status", entry.get("groupStatus", GroupStatus.OPEN))
                entry["groupName"] = meta.get("groupName", entry.get("groupName"))
                entry["exchangeDate"] = meta.get("exchangeDate", entry.get("exchangeDate"))
                entry["sendByDate"] = meta.get("sendByDate", entry.get("sendByDate"))
        return active

    def list_user_notifications(self, user_id: str, limit: int = 25) -> list[dict[str, Any]]:
        """Collects privacy-filtered recent updates across all active groups for the nav bell."""
        groups = self.list_user_groups(user_id)
        notifications: list[dict[str, Any]] = []
        for grp in groups:
            try:
                bundle = self.get_group_bundle(grp["groupId"], consistent_read=False)
            except NotFoundError:
                continue
            meta = bundle["meta"]
            if meta.get("revealMode") == RevealMode.FULLY_UNKNOWN:
                continue
            group_name = meta.get("groupName", grp.get("groupName", "Secret Santa"))
            for ev in bundle["events"]:
                if ev.get("targetUserId") in ("ALL", user_id):
                    raw_ev = _from_dynamo_value(ev)
                    notifications.append(
                        {
                            "id": f"{meta['groupId']}#{raw_ev.get('SK', '')}",
                            "groupId": meta["groupId"],
                            "groupName": group_name,
                            "eventType": raw_ev.get("eventType", "UPDATE"),
                            "message": raw_ev.get("message", ""),
                            "createdAt": raw_ev.get("createdAt", ""),
                        }
                    )
        notifications.sort(key=lambda n: str(n.get("createdAt", "")), reverse=True)
        return notifications[:limit]

    # ------------------------------------------------------------------
    # Group Creation, Lookup & Joining
    # ------------------------------------------------------------------

    def create_group(
        self,
        organizer_user_id: str,
        organizer_name: str,
        organizer_email: str,
        group_name: str,
        budget: float | int,
        currency: str,
        delivery_mode: DeliveryMode | str,
        reveal_mode: RevealMode | str,
        join_deadline: str,
        leave_deadline: str,
        send_by_date: str,
        exchange_date: str,
        central_organizer_address: dict[str, str] | None = None,
        previous_group_id: str | None = None,
        allow_late_join: bool = False,
        allow_personal_blocks: bool = True,
        year: int | None = None,
        group_id: str | None = None,
        invite_code: str | None = None,
    ) -> dict[str, Any]:
        if not group_name.strip():
            raise ValueError("Group name cannot be empty.")
        if float(budget) <= 0:
            raise ValueError("Budget must be greater than zero.")

        gid = group_id or str(uuid.uuid4())[:12]
        code = (invite_code or _generate_invite_code()).upper()
        now = utc_now_iso()
        delivery_val = str(DeliveryMode(delivery_mode))
        reveal_val = str(RevealMode(reveal_mode))

        meta: dict[str, Any] = {
            "PK": pk_group(gid),
            "SK": sk_meta(),
            "GSI1PK": gsi1_invite(code),
            "GSI1SK": "META",
            "entityType": "GROUP",
            "groupId": gid,
            "groupName": group_name.strip(),
            "inviteCode": code,
            "organizerUserId": organizer_user_id,
            "year": year or datetime.now(timezone.utc).year,
            "budget": budget,
            "currency": currency.upper(),
            "deliveryMode": delivery_val,
            "revealMode": reveal_val,
            "status": str(GroupStatus.OPEN),
            "joinDeadline": join_deadline,
            "leaveDeadline": leave_deadline,
            "sendByDate": send_by_date,
            "exchangeDate": exchange_date,
            "allowLateJoin": allow_late_join,
            "maxPersonalBlocks": DEFAULT_MAX_PERSONAL_BLOCKS if allow_personal_blocks else 0,
            "maxWishlistExposure": DEFAULT_MAX_WISHLIST_EXPOSURE,
            "drawRound": 0,
            "version": 1,
            "createdAt": now,
        }
        if central_organizer_address:
            meta["centralOrganizerAddress"] = central_organizer_address
        if previous_group_id:
            meta["previousGroupId"] = previous_group_id

        d_mode = str(DeliveryMode(delivery_mode))
        leader_role = (
            MemberRole.ORGANIZER if d_mode == DeliveryMode.CENTRAL_ORGANIZER else MemberRole.HOST
        )
        organizer_member: dict[str, Any] = {
            "PK": pk_group(gid),
            "SK": sk_member(organizer_user_id),
            "GSI1PK": pk_user(organizer_user_id),
            "GSI1SK": pk_group(gid),
            "entityType": "MEMBER",
            "groupId": gid,
            "groupName": group_name.strip(),
            "inviteCode": code,
            "exchangeDate": exchange_date,
            "budget": budget,
            "currency": currency.upper(),
            "revealMode": reveal_val,
            "userId": organizer_user_id,
            "displayName": organizer_name.strip(),
            "email": organizer_email.strip().lower(),
            "alias": _generate_alias(),
            "role": str(leader_role),
            "status": str(MemberStatus.ACTIVE),
            "wishlistSnapshot": [],
            "seenReceiverIds": [],
            "joinedAt": now,
        }

        tx_items: list[dict[str, Any]] = [
            {
                "Put": {
                    "TableName": self.table_name,
                    "Item": _serialize_item(meta),
                    "ConditionExpression": "attribute_not_exists(PK)",
                }
            },
            {
                "Put": {
                    "TableName": self.table_name,
                    "Item": _serialize_item(organizer_member),
                    "ConditionExpression": "attribute_not_exists(PK)",
                }
            },
        ]

        # Carry over last year's pairings as LAST_YEAR blocks if previous_group_id is linked.
        block_ops: list[dict[str, Any]] = []
        written_block_keys: list[dict[str, str]] = []
        if previous_group_id:
            prev_bundle = self.get_group_bundle(previous_group_id, consistent_read=False)
            if prev_bundle["meta"]["organizerUserId"] != organizer_user_id:
                raise ForbiddenError("Only the organizer of the previous exchange can import last year's exclusions.")
            for assign in prev_bundle["assignments"]:
                giver_id = assign["giverUserId"]
                receiver_id = assign["receiverUserId"]
                sk_b = sk_block(giver_id, receiver_id, BlockType.LAST_YEAR)
                block_item = {
                    "PK": pk_group(gid),
                    "SK": sk_b,
                    "entityType": "BLOCK",
                    "groupId": gid,
                    "giverUserId": giver_id,
                    "receiverUserId": receiver_id,
                    "blockType": str(BlockType.LAST_YEAR),
                    "initiatedBy": "SYSTEM",
                    "reason": f"Matched in {prev_bundle['meta'].get('year', 'previous')} exchange",
                    "createdAt": now,
                }
                block_ops.append({"Put": {"TableName": self.table_name, "Item": _serialize_item(block_item)}})
                written_block_keys.append({"PK": pk_group(gid), "SK": sk_b})

        if len(tx_items) + len(block_ops) <= 100:
            self._client.transact_write_items(TransactItems=tx_items + block_ops)
            return _from_dynamo_value(meta)

        first_slice = 100 - len(tx_items)
        self._client.transact_write_items(TransactItems=tx_items + block_ops[:first_slice])
        committed_blocks = list(written_block_keys[:first_slice])
        try:
            for idx in range(first_slice, len(block_ops), 100):
                batch = block_ops[idx : idx + 100]
                self._client.transact_write_items(TransactItems=batch)
                committed_blocks.extend(written_block_keys[idx : idx + 100])
        except Exception:
            rollback_deletes = [
                {"Delete": {"TableName": self.table_name, "Key": _serialize_item(k)}}
                for k in ([{"PK": pk_group(gid), "SK": sk_meta()}, {"PK": pk_group(gid), "SK": sk_member(organizer_user_id)}] + committed_blocks)
            ]
            try:
                self._transact_batches(rollback_deletes, batch_size=100)
            except Exception:
                pass
            raise
        return _from_dynamo_value(meta)

    def get_group_by_invite_code(self, invite_code: str) -> dict[str, Any]:
        resp = self._table.query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(gsi1_invite(invite_code)) & Key("GSI1SK").eq("META"),
            Limit=1,
        )
        items = resp.get("Items", [])
        if not items:
            raise NotFoundError(f"No Secret Santa group found for invite code '{invite_code}'.")
        return _from_dynamo_value(items[0])

    def get_group_bundle(self, group_id: str, consistent_read: bool = True) -> dict[str, Any]:
        """Reads all items for a single exchange in one Query and partitions them by SK prefix."""
        items = self._query_all(
            KeyConditionExpression=Key("PK").eq(pk_group(group_id)),
            ConsistentRead=consistent_read,
        )

        bundle: dict[str, Any] = {
            "meta": None,
            "members": [],
            "assignments": [],
            "blocks": [],
            "qa": [],
            "events": [],
        }
        for item in items:
            sk = item["SK"]
            if sk == "META":
                bundle["meta"] = item
            elif sk.startswith("MEMBER#"):
                bundle["members"].append(item)
            elif sk.startswith("ASSIGN#"):
                bundle["assignments"].append(item)
            elif sk.startswith("BLOCK#"):
                bundle["blocks"].append(item)
            elif sk.startswith("QA#"):
                bundle["qa"].append(item)
            elif sk.startswith("EVENT#"):
                bundle["events"].append(item)

        if bundle["meta"] is None:
            raise NotFoundError(f"Group '{group_id}' was not found.")
        return bundle

    def join_group(
        self,
        group_id: str,
        user_id: str,
        display_name: str,
        email: str,
        delivery_address: dict[str, str] | None = None,
        now_iso: str | None = None,
    ) -> dict[str, Any]:
        now = now_iso or utc_now_iso()
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]

        active_members = [m for m in bundle["members"] if m["status"] == MemberStatus.ACTIVE]
        if len(active_members) >= MAX_GROUP_SIZE:
            raise ConflictError(f"Group has reached the maximum capacity of {MAX_GROUP_SIZE} participants.")

        if any(m["userId"] == user_id and m["status"] == MemberStatus.ACTIVE for m in bundle["members"]):
            raise ConflictError("You are already an active member of this group.")

        if _parse_utc(now) > _parse_utc(meta["joinDeadline"]) and meta["status"] == GroupStatus.OPEN:
            raise ConflictError("The join deadline for this Secret Santa group has passed.")

        if meta["status"] == GroupStatus.DRAWING:
            raise ConflictError("A draw is currently in progress. Please try again in a moment.")

        if meta["status"] == GroupStatus.COMPLETED:
            raise ConflictError("This exchange has already completed.")

        member_item: dict[str, Any] = {
            "PK": pk_group(group_id),
            "SK": sk_member(user_id),
            "GSI1PK": pk_user(user_id),
            "GSI1SK": pk_group(group_id),
            "entityType": "MEMBER",
            "groupId": group_id,
            "groupName": meta["groupName"],
            "inviteCode": meta["inviteCode"],
            "exchangeDate": meta["exchangeDate"],
            "budget": meta["budget"],
            "currency": meta["currency"],
            "revealMode": meta["revealMode"],
            "userId": user_id,
            "displayName": display_name.strip(),
            "email": email.strip().lower(),
            "alias": _generate_alias(),
            "role": str(MemberRole.MEMBER),
            "status": str(MemberStatus.ACTIVE),
            "wishlistSnapshot": [],
            "seenReceiverIds": [],
            "joinedAt": now,
        }
        if delivery_address:
            member_item["deliveryAddress"] = delivery_address

        if meta["status"] == GroupStatus.DRAWN:
            if not meta.get("allowLateJoin", False):
                raise ConflictError(
                    "Everyone in this group is already assigned to each other — it is too late to join."
                )
            return self._late_join_into_drawn_group(bundle, member_item, now)

        event_item = {
            "PK": pk_group(group_id),
            "SK": sk_event(now, str(uuid.uuid4())[:6]),
            "entityType": "EVENT",
            "groupId": group_id,
            "eventType": "JOINED",
            "targetUserId": meta["organizerUserId"],
            "message": f"{display_name.strip()} joined {meta['groupName']}.",
            "createdAt": now,
        }

        self._client.transact_write_items(
            TransactItems=[
                {"Put": {"TableName": self.table_name, "Item": _serialize_item(member_item)}},
                {"Put": {"TableName": self.table_name, "Item": _serialize_item(event_item)}},
            ]
        )
        return _from_dynamo_value(member_item)

    def _late_join_into_drawn_group(
        self,
        bundle: dict[str, Any],
        member_item: dict[str, Any],
        now: str,
    ) -> dict[str, Any]:
        meta = bundle["meta"]
        group_id = meta["groupId"]
        new_id = member_item["userId"]
        current_assignments = {a["giverUserId"]: a["receiverUserId"] for a in bundle["assignments"]}
        sent_givers = {a["giverUserId"] for a in bundle["assignments"] if a.get("giftSent")}
        seen_by_giver = {
            m["userId"]: set(m.get("seenReceiverIds", []))
            for m in bundle["members"]
            if self._is_participating_member(meta, m)
        }
        blocks = [
            BlockRule(b["giverUserId"], b["receiverUserId"], b.get("reason", "Exclusion"))
            for b in bundle["blocks"]
        ]

        updated_map, changed = insert_late_joiner(
            new_member_id=new_id,
            current_assignments=current_assignments,
            blocks=blocks,
            sent_giver_ids=sent_givers,
            seen_receivers_by_giver=seen_by_giver,
            max_wishlist_exposure=int(meta.get("maxWishlistExposure", DEFAULT_MAX_WISHLIST_EXPOSURE)),
        )

        existing_giver = next(g for g in changed if g != new_id)
        new_round = int(meta.get("drawRound", 1)) + 1
        member_item["seenReceiverIds"] = [updated_map[new_id]]

        seen_existing = list(seen_by_giver.get(existing_giver, set()))
        if updated_map[existing_giver] not in seen_existing:
            seen_existing.append(updated_map[existing_giver])

        new_assign = {
            "PK": pk_group(group_id),
            "SK": sk_assign(new_id),
            "entityType": "ASSIGNMENT",
            "groupId": group_id,
            "giverUserId": new_id,
            "receiverUserId": updated_map[new_id],
            "parcelCode": _generate_parcel_code(),
            "giftSent": False,
            "giftReceived": False,
            "drawRound": new_round,
            "updatedAt": now,
        }

        tx_items: list[dict[str, Any]] = [
            {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_meta()}),
                    "UpdateExpression": (
                        "SET drawRound = :round, version = version + :one, "
                        "GSI2PK = :g2pk, GSI2SK = :g2sk"
                    ),
                    "ConditionExpression": "version = :v AND #status = :drawn",
                    "ExpressionAttributeNames": {"#status": "status"},
                    "ExpressionAttributeValues": _serialize_item(
                        {
                            ":round": new_round,
                            ":one": 1,
                            ":v": int(meta["version"]),
                            ":drawn": str(GroupStatus.DRAWN),
                            ":g2pk": gsi2_reminder_pk(),
                            ":g2sk": gsi2_reminder_sk(meta["sendByDate"], group_id),
                        }
                    ),
                }
            },
            {"Put": {"TableName": self.table_name, "Item": _serialize_item(member_item)}},
            {"Put": {"TableName": self.table_name, "Item": _serialize_item(new_assign)}},
            {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_assign(existing_giver)}),
                    "UpdateExpression": "SET receiverUserId = :rec, drawRound = :round, updatedAt = :now",
                    "ExpressionAttributeValues": _serialize_item(
                        {":rec": updated_map[existing_giver], ":round": new_round, ":now": now}
                    ),
                }
            },
            {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(existing_giver)}),
                    "UpdateExpression": "SET seenReceiverIds = :seen",
                    "ExpressionAttributeValues": _serialize_item({":seen": seen_existing}),
                }
            },
            {
                "Put": {
                    "TableName": self.table_name,
                    "Item": _serialize_item(
                        {
                            "PK": pk_group(group_id),
                            "SK": sk_event(now, f"lj-{_short_id(new_id)}"),
                            "entityType": "EVENT",
                            "groupId": group_id,
                            "eventType": "REASSIGNED",
                            "targetUserId": existing_giver,
                            "message": f"A late participant joined {meta['groupName']}, so your Secret Santa match was updated.",
                            "createdAt": now,
                        }
                    ),
                }
            },
        ]

        self._client.transact_write_items(TransactItems=tx_items)
        return _from_dynamo_value(member_item)

    def attach_member_wishlist(
        self,
        group_id: str,
        user_id: str,
        items: list[dict[str, Any]],
        wishlist_id: str | None = None,
        delivery_address: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        member = next(
            (m for m in bundle["members"] if m["userId"] == user_id and m["status"] == MemberStatus.ACTIVE),
            None,
        )
        if not member:
            raise ForbiddenError("Only active group members can update their group wishlist.")

        clean_items = []
        for idx, raw in enumerate(items):
            name = str(raw.get("name", "")).strip()
            if not name:
                continue
            clean_items.append(
                {
                    "itemId": raw.get("itemId") or f"w-{idx + 1}",
                    "name": name,
                    "link": str(raw.get("link", "")).strip(),
                    "estimatedPrice": raw.get("estimatedPrice"),
                    "priority": str(raw.get("priority", "MEDIUM")).upper(),
                    "notes": str(raw.get("notes", "")).strip(),
                }
            )

        expr_parts = ["wishlistSnapshot = :snap"]
        vals: dict[str, Any] = {":snap": _to_dynamo_value(clean_items)}
        if wishlist_id is not None:
            expr_parts.append("activeWishlistId = :wid")
            vals[":wid"] = wishlist_id
        if delivery_address is not None:
            expr_parts.append("deliveryAddress = :addr")
            vals[":addr"] = _to_dynamo_value(delivery_address)

        resp = self._table.update_item(
            Key={"PK": pk_group(group_id), "SK": sk_member(user_id)},
            UpdateExpression="SET " + ", ".join(expr_parts),
            ExpressionAttributeValues=vals,
            ReturnValues="ALL_NEW",
        )
        return _from_dynamo_value(resp.get("Attributes", {}))

    # ------------------------------------------------------------------
    # Personal & Organizer Blocks
    # ------------------------------------------------------------------

    def add_personal_block(
        self,
        group_id: str,
        blocker_user_id: str,
        target_user_id: str,
        reason: str = "Personal exclusion",
    ) -> list[dict[str, Any]]:
        """Enforces max 1 personal block per user per group and blocks both directions."""
        if blocker_user_id == target_user_id:
            raise ConflictError("You cannot block yourself.")

        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]
        if meta["status"] != GroupStatus.OPEN:
            raise ConflictError("Blocks cannot be changed after the draw has run.")

        members_by_id = {m["userId"]: m for m in bundle["members"]}
        blocker = members_by_id.get(blocker_user_id)
        target = members_by_id.get(target_user_id)
        if (
            not blocker
            or not target
            or blocker["status"] != MemberStatus.ACTIVE
            or target["status"] != MemberStatus.ACTIVE
        ):
            raise NotFoundError("Both participants must be active members of the group.")
        if not self._is_participating_member(meta, blocker) or not self._is_participating_member(meta, target):
            raise ConflictError("A non-participating organizer cannot block or be blocked in the draw.")

        max_blocks = int(meta.get("maxPersonalBlocks", DEFAULT_MAX_PERSONAL_BLOCKS))
        if max_blocks <= 0:
            raise ConflictError("Avoiding matches with someone is disabled for this group.")
        existing_initiated = {
            b["receiverUserId"]
            for b in bundle["blocks"]
            if b["blockType"] == BlockType.PERSONAL
            and b.get("initiatedBy") == blocker_user_id
            and b["giverUserId"] == blocker_user_id
        }
        if len(existing_initiated) >= max_blocks and target_user_id not in existing_initiated:
            raise ConflictError(f"You can block at most {max_blocks} person in a group.")

        now = utc_now_iso()
        items = []
        for g, r in ((blocker_user_id, target_user_id), (target_user_id, blocker_user_id)):
            items.append(
                {
                    "PK": pk_group(group_id),
                    "SK": sk_block(g, r, BlockType.PERSONAL),
                    "entityType": "BLOCK",
                    "groupId": group_id,
                    "giverUserId": g,
                    "receiverUserId": r,
                    "blockType": str(BlockType.PERSONAL),
                    "initiatedBy": blocker_user_id,
                    "reason": reason,
                    "createdAt": now,
                }
            )

        self._client.transact_write_items(
            TransactItems=[
                {"Put": {"TableName": self.table_name, "Item": _serialize_item(item)}}
                for item in items
            ]
        )
        return items

    def add_organizer_block(
        self,
        group_id: str,
        organizer_user_id: str,
        giver_user_id: str,
        receiver_user_id: str,
        mutual: bool = True,
        reason: str = "Organizer exclusion",
    ) -> list[dict[str, Any]]:
        """Disallowed: hosts/organizers cannot keep pairs apart; only each player can avoid 1 person."""
        raise ForbiddenError(
            "Hosts and organizers cannot keep two players apart. Each participant can choose 1 person to avoid themselves."
        )

    def remove_block(
        self,
        group_id: str,
        caller_user_id: str,
        giver_user_id: str,
        receiver_user_id: str,
        block_type: BlockType | str = BlockType.PERSONAL,
    ) -> None:
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]
        if meta["status"] != GroupStatus.OPEN:
            raise ConflictError("Blocks cannot be removed after the draw has run.")

        btype = str(BlockType(block_type))
        if btype == BlockType.ORGANIZER and caller_user_id != meta["organizerUserId"]:
            raise ForbiddenError("Only the organizer can remove organizer exclusions.")
        if btype == BlockType.LAST_YEAR and caller_user_id != meta["organizerUserId"]:
            raise ForbiddenError("Only the organizer can remove last-year exclusions.")
        if btype == BlockType.PERSONAL:
            existing_block = next(
                (
                    b
                    for b in bundle["blocks"]
                    if b["blockType"] == BlockType.PERSONAL
                    and b["giverUserId"] == giver_user_id
                    and b["receiverUserId"] == receiver_user_id
                ),
                None,
            )
            initiator = (existing_block or {}).get("initiatedBy") or giver_user_id
            if caller_user_id != initiator:
                raise ForbiddenError("You can only remove your own personal block.")

        self._client.transact_write_items(
            TransactItems=[
                {
                    "Delete": {
                        "TableName": self.table_name,
                        "Key": _serialize_item(
                            {"PK": pk_group(group_id), "SK": sk_block(giver_user_id, receiver_user_id, btype)}
                        ),
                    }
                },
                {
                    "Delete": {
                        "TableName": self.table_name,
                        "Key": _serialize_item(
                            {"PK": pk_group(group_id), "SK": sk_block(receiver_user_id, giver_user_id, btype)}
                        ),
                    }
                },
            ]
        )

    # ------------------------------------------------------------------
    # Draw Feasibility, Execution, Dropouts & Tracking
    # ------------------------------------------------------------------

    def _effective_role(self, meta: dict[str, Any], member: dict[str, Any]) -> MemberRole:
        if member["userId"] == meta["organizerUserId"]:
            return (
                MemberRole.ORGANIZER
                if meta["deliveryMode"] == DeliveryMode.CENTRAL_ORGANIZER
                else MemberRole.HOST
            )
        return MemberRole.MEMBER

    def _is_participating_member(self, meta: dict[str, Any], member: dict[str, Any]) -> bool:
        return (
            member["status"] == MemberStatus.ACTIVE
            and self._effective_role(meta, member) != MemberRole.ORGANIZER
        )

    def _build_draw_inputs(self, bundle: dict[str, Any]) -> tuple[list[str], dict[str, str], list[BlockRule]]:
        meta = bundle["meta"]
        active_members = [m for m in bundle["members"] if self._is_participating_member(meta, m)]
        member_ids = [m["userId"] for m in active_members]
        member_names = {m["userId"]: m["displayName"] for m in active_members}
        blocks = [
            BlockRule(
                b["giverUserId"],
                b["receiverUserId"],
                b.get("reason", str(b.get("blockType", "Exclusion"))),
            )
            for b in bundle["blocks"]
        ]
        return member_ids, member_names, blocks

    def check_draw_feasibility(self, group_id: str, viewer_user_id: str) -> dict[str, Any]:
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        if not any(m["userId"] == viewer_user_id and m["status"] == MemberStatus.ACTIVE for m in bundle["members"]):
            raise ForbiddenError("Only active members can check draw feasibility.")

        member_ids, member_names, blocks = self._build_draw_inputs(bundle)
        try:
            generate_draw(member_ids, blocks, member_names=member_names, seed=1)
            return {"feasible": True, "activeCount": len(member_ids), "reason": None, "blockingMembers": []}
        except ImpossibleDrawError as exc:
            return {
                "feasible": False,
                "activeCount": len(member_ids),
                "reason": exc.reason,
                "blockingMembers": exc.blocking_members,
            }

    def _recover_stale_draw(
        self,
        group_id: str,
        meta: dict[str, Any],
        bundle: dict[str, Any],
        stale_after_seconds: int = 60,
    ) -> dict[str, Any]:
        """Unlocks a stale DRAWING group after an unexpected Lambda crash and cleans partial ASSIGN items."""
        started_raw = str(meta.get("drawingStartedAt") or "")
        is_stale = True
        if started_raw:
            try:
                started_dt = datetime.fromisoformat(started_raw)
                age = (datetime.now(timezone.utc) - started_dt).total_seconds()
                is_stale = age >= stale_after_seconds
            except ValueError:
                is_stale = True
        if not is_stale:
            raise ConflictError("A draw is currently in progress. Please wait a moment and try again.")

        delete_ops = [
            {
                "Delete": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": assign["SK"]}),
                }
            }
            for assign in bundle["assignments"]
        ]
        if delete_ops:
            self._transact_batches(delete_ops, batch_size=100)

        self._table.update_item(
            Key={"PK": pk_group(group_id), "SK": sk_meta()},
            UpdateExpression="SET #status = :open, version = version + :one REMOVE drawingStartedAt",
            ConditionExpression="version = :v AND #status = :drawing",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={
                ":open": str(GroupStatus.OPEN),
                ":drawing": str(GroupStatus.DRAWING),
                ":one": 1,
                ":v": int(meta["version"]),
            },
        )
        return self.get_group_bundle(group_id, consistent_read=True)

    def run_draw(self, group_id: str, organizer_user_id: str, seed: int | None = None) -> dict[str, Any]:
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]
        if organizer_user_id != meta["organizerUserId"]:
            raise ForbiddenError("Only the group organizer can start the Secret Santa draw.")
        if meta["status"] == GroupStatus.DRAWING:
            bundle = self._recover_stale_draw(group_id, meta, bundle)
            meta = bundle["meta"]
        if meta["status"] != GroupStatus.OPEN:
            raise ConflictError("The draw has already been completed for this group.")

        member_ids, member_names, blocks = self._build_draw_inputs(bundle)
        assignments_map = generate_draw(member_ids, blocks, member_names=member_names, seed=seed)
        prior_seen_by_giver = {
            m["userId"]: list(m.get("seenReceiverIds", []))
            for m in bundle["members"]
            if m["userId"] in assignments_map
        }
        self.commit_draw(
            group_id=group_id,
            assignments_map=assignments_map,
            expected_version=int(meta["version"]),
            send_by_date=meta["sendByDate"],
            group_name=meta["groupName"],
            prior_seen_by_giver=prior_seen_by_giver,
        )
        return {"status": str(GroupStatus.DRAWN), "assignedCount": len(assignments_map)}

    def commit_draw(
        self,
        group_id: str,
        assignments_map: dict[str, str],
        expected_version: int,
        send_by_date: str,
        group_name: str | None = None,
        prior_seen_by_giver: dict[str, list[str]] | None = None,
    ) -> None:
        now = utc_now_iso()
        member_op_pairs: list[tuple[str, dict[str, Any], dict[str, Any]]] = []
        for giver_id, receiver_id in assignments_map.items():
            assign_item = {
                "PK": pk_group(group_id),
                "SK": sk_assign(giver_id),
                "entityType": "ASSIGNMENT",
                "groupId": group_id,
                "giverUserId": giver_id,
                "receiverUserId": receiver_id,
                "parcelCode": _generate_parcel_code(),
                "giftSent": False,
                "giftReceived": False,
                "drawRound": 1,
                "updatedAt": now,
            }
            put_op = {"Put": {"TableName": self.table_name, "Item": _serialize_item(assign_item)}}
            upd_op = {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(giver_id)}),
                    "UpdateExpression": "SET seenReceiverIds = list_append(if_not_exists(seenReceiverIds, :empty), :rec)",
                    "ExpressionAttributeValues": _serialize_item({":empty": [], ":rec": [receiver_id]}),
                }
            }
            member_op_pairs.append((giver_id, put_op, upd_op))

        event_item = {
            "PK": pk_group(group_id),
            "SK": sk_event(now, str(uuid.uuid4())[:6]),
            "entityType": "EVENT",
            "groupId": group_id,
            "eventType": "DRAW_COMPLETED",
            "targetUserId": "ALL",
            "message": (
                f"Secret Santa draw completed for {group_name}! Check your match privately."
                if group_name
                else "Secret Santa draw completed! Check your match privately."
            ),
            "createdAt": now,
        }
        event_put = {"Put": {"TableName": self.table_name, "Item": _serialize_item(event_item)}}

        # Small/medium groups (<=49 participants): commit atomically in a single 100-item transaction.
        if 2 * len(member_op_pairs) + 2 <= 100:
            meta_update = {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_meta()}),
                    "UpdateExpression": (
                        "SET #status = :drawn, drawRound = drawRound + :one, "
                        "version = version + :one, GSI2PK = :g2pk, GSI2SK = :g2sk"
                    ),
                    "ConditionExpression": "version = :v AND #status = :open",
                    "ExpressionAttributeNames": {"#status": "status"},
                    "ExpressionAttributeValues": _serialize_item(
                        {
                            ":drawn": str(GroupStatus.DRAWN),
                            ":open": str(GroupStatus.OPEN),
                            ":one": 1,
                            ":v": expected_version,
                            ":g2pk": gsi2_reminder_pk(),
                            ":g2sk": gsi2_reminder_sk(send_by_date, group_id),
                        }
                    ),
                }
            }
            tx_items = [meta_update]
            for _gid, put_op, upd_op in member_op_pairs:
                tx_items.extend([put_op, upd_op])
            tx_items.append(event_put)
            self._client.transact_write_items(TransactItems=tx_items)
            return

        # Large groups (50+ participants): lock META to DRAWING, write <=96-item batches, then finalize DRAWN.
        self._table.update_item(
            Key={"PK": pk_group(group_id), "SK": sk_meta()},
            UpdateExpression="SET #status = :drawing, drawingStartedAt = :now, version = version + :one",
            ConditionExpression="version = :v AND #status = :open",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={
                ":drawing": str(GroupStatus.DRAWING),
                ":open": str(GroupStatus.OPEN),
                ":now": now,
                ":one": 1,
                ":v": expected_version,
            },
        )
        committed_givers: list[str] = []
        try:
            batch_size = 48  # 48 pairs = 96 transaction operations (< 100 DynamoDB hard limit)
            for idx in range(0, len(member_op_pairs), batch_size):
                batch_pairs = member_op_pairs[idx : idx + batch_size]
                chunk: list[dict[str, Any]] = []
                for _gid, put_op, upd_op in batch_pairs:
                    chunk.extend([put_op, upd_op])
                self._client.transact_write_items(TransactItems=chunk)
                committed_givers.extend(gid for gid, _p, _u in batch_pairs)

            finalize_meta = {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_meta()}),
                    "UpdateExpression": (
                        "SET #status = :drawn, drawRound = drawRound + :one, "
                        "version = version + :one, GSI2PK = :g2pk, GSI2SK = :g2sk "
                        "REMOVE drawingStartedAt"
                    ),
                    "ConditionExpression": "version = :vLock AND #status = :drawing",
                    "ExpressionAttributeNames": {"#status": "status"},
                    "ExpressionAttributeValues": _serialize_item(
                        {
                            ":drawn": str(GroupStatus.DRAWN),
                            ":drawing": str(GroupStatus.DRAWING),
                            ":one": 1,
                            ":vLock": expected_version + 1,
                            ":g2pk": gsi2_reminder_pk(),
                            ":g2sk": gsi2_reminder_sk(send_by_date, group_id),
                        }
                    ),
                }
            }
            self._client.transact_write_items(TransactItems=[finalize_meta, event_put])
        except Exception:
            rollback_ops: list[dict[str, Any]] = []
            for gid in committed_givers:
                rollback_ops.append(
                    {"Delete": {"TableName": self.table_name, "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_assign(gid)})}}
                )
                if prior_seen_by_giver is not None and gid in prior_seen_by_giver:
                    rollback_ops.append(
                        {
                            "Update": {
                                "TableName": self.table_name,
                                "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(gid)}),
                                "UpdateExpression": "SET seenReceiverIds = :seen",
                                "ExpressionAttributeValues": _serialize_item({":seen": prior_seen_by_giver[gid]}),
                            }
                        }
                    )
            if rollback_ops:
                try:
                    self._transact_batches(rollback_ops, batch_size=96)
                except Exception:
                    pass
            try:
                self._table.update_item(
                    Key={"PK": pk_group(group_id), "SK": sk_meta()},
                    UpdateExpression="SET #status = :open, version = version + :one REMOVE drawingStartedAt",
                    ConditionExpression="version = :vLock AND #status = :drawing",
                    ExpressionAttributeNames={"#status": "status"},
                    ExpressionAttributeValues={
                        ":open": str(GroupStatus.OPEN),
                        ":drawing": str(GroupStatus.DRAWING),
                        ":one": 1,
                        ":vLock": expected_version + 1,
                    },
                )
            except Exception:
                pass
            raise

    def leave_or_remove_member(
        self,
        group_id: str,
        caller_user_id: str,
        target_user_id: str,
        leave_reason: str,
        now_iso: str | None = None,
    ) -> dict[str, Any]:
        now = now_iso or utc_now_iso()
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]
        is_organizer = caller_user_id == meta["organizerUserId"]
        is_self = caller_user_id == target_user_id

        if not is_self and not is_organizer:
            raise ForbiddenError("Only the group organizer can remove another participant.")
        if target_user_id == meta["organizerUserId"]:
            raise ConflictError("The group organizer cannot leave their own exchange.")

        target_member = next(
            (m for m in bundle["members"] if m["userId"] == target_user_id and m["status"] == MemberStatus.ACTIVE),
            None,
        )
        if not target_member:
            raise NotFoundError("Active participant not found in this group.")

        if is_self and _parse_utc(now) > _parse_utc(meta["leaveDeadline"]):
            raise ConflictError("The leave timer has expired — you can no longer leave on your own.")

        resolved_reason = leave_reason.strip() or ("Removed by host" if not is_self else "Left group")

        removed_by_organizer = not is_self
        new_status = MemberStatus.REMOVED if removed_by_organizer else MemberStatus.LEFT

        if meta["status"] == GroupStatus.DRAWING:
            raise ConflictError("A draw is currently in progress. Please wait a moment and try again.")
        if meta["status"] == GroupStatus.COMPLETED:
            raise ConflictError("This exchange has already completed.")

        if meta["status"] == GroupStatus.OPEN:
            self._client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": self.table_name,
                            "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(target_user_id)}),
                            "UpdateExpression": "SET #status = :st, leaveReason = :reason, leftAt = :now",
                            "ExpressionAttributeNames": {"#status": "status"},
                            "ExpressionAttributeValues": _serialize_item(
                                {":st": str(new_status), ":reason": resolved_reason, ":now": now}
                            ),
                        }
                    },
                    {
                        "Put": {
                            "TableName": self.table_name,
                            "Item": _serialize_item(
                                {
                                    "PK": pk_group(group_id),
                                    "SK": sk_event(now, f"lv-{_short_id(target_user_id)}"),
                                    "entityType": "EVENT",
                                    "groupId": group_id,
                                    "eventType": "LEFT",
                                    "targetUserId": meta["organizerUserId"],
                                    "message": f"{target_member['displayName']} left {meta['groupName']} before the draw.",
                                    "createdAt": now,
                                }
                            ),
                        }
                    },
                ]
            )
            return {
                "status": str(new_status),
                "repaired": False,
                "changedCount": 0,
                "groupName": meta["groupName"],
                "feedbackSubmitted": bool(target_member.get("feedbackSubmitted", False)),
            }

        # Group is DRAWN -> minimal-disruption dropout repair.
        active_ids, member_names, blocks = self._build_draw_inputs(bundle)
        current_assignments = {a["giverUserId"]: a["receiverUserId"] for a in bundle["assignments"]}
        seen_sets = {
            m["userId"]: set(m.get("seenReceiverIds", []))
            for m in bundle["members"]
            if self._is_participating_member(meta, m)
        }
        updated_map, changed_givers = repair_dropout(
            dropped_id=target_user_id,
            current_assignments=current_assignments,
            active_member_ids=active_ids,
            blocks=blocks,
            seen_receivers_by_giver=seen_sets,
            max_wishlist_exposure=int(meta.get("maxWishlistExposure", DEFAULT_MAX_WISHLIST_EXPOSURE)),
            member_names=member_names,
        )

        seen_lists: dict[str, list[str]] = {}
        for g in changed_givers:
            base = list(
                next(m.get("seenReceiverIds", []) for m in bundle["members"] if m["userId"] == g)
            )
            if updated_map[g] not in base:
                base.append(updated_map[g])
            seen_lists[g] = base

        new_round = int(meta.get("drawRound", 1)) + 1
        prior_assignments = {a["giverUserId"]: a for a in bundle["assignments"]}
        prior_seen_by_giver = {
            m["userId"]: list(m.get("seenReceiverIds", []))
            for m in bundle["members"]
        }
        remaining_all_sent = bool(updated_map) and all(
            bool((prior_assignments.get(g) or {}).get("giftSent"))
            for g in updated_map
        )
        self.commit_dropout_repair(
            group_id=group_id,
            dropped_user_id=target_user_id,
            leave_reason=resolved_reason,
            updated_assignments=updated_map,
            changed_givers=changed_givers,
            seen_by_giver=seen_lists,
            expected_version=int(meta["version"]),
            new_draw_round=new_round,
            removed_by_organizer=removed_by_organizer,
            group_name=meta["groupName"],
            prior_assignments=prior_assignments,
            prior_seen_by_giver=prior_seen_by_giver,
            clear_reminder_index=remaining_all_sent,
        )
        return {
            "status": str(new_status),
            "repaired": True,
            "changedCount": len(changed_givers),
            "groupName": meta["groupName"],
            "feedbackSubmitted": bool(target_member.get("feedbackSubmitted", False)),
        }

    def save_leave_feedback(
        self,
        group_id: str,
        user_id: str,
        reason: str = "",
        website_feedback: str = "",
    ) -> dict[str, Any]:
        if not reason.strip() and not website_feedback.strip():
            raise ValueError("Please share a reason or short feedback before submitting.")
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        member = next((m for m in bundle["members"] if m["userId"] == user_id), None)
        if not member or member["status"] not in (MemberStatus.LEFT, MemberStatus.REMOVED):
            raise ForbiddenError("Feedback can only be submitted after leaving a group.")

        now = utc_now_iso()
        resp = self._table.update_item(
            Key={"PK": pk_group(group_id), "SK": sk_member(user_id)},
            UpdateExpression="SET leaveReason = :reason, websiteFeedback = :fb, feedbackSubmitted = :done, updatedAt = :now",
            ExpressionAttributeValues={
                ":reason": reason.strip() or member.get("leaveReason", "Left group"),
                ":fb": website_feedback.strip(),
                ":done": True,
                ":now": now,
            },
            ReturnValues="ALL_NEW",
        )
        return _from_dynamo_value(resp.get("Attributes", {}))

    def transfer_host_role(
        self,
        group_id: str,
        caller_user_id: str,
        target_user_id: str,
    ) -> dict[str, Any]:
        """Transfers Host leadership to an active participant (forbidden in CENTRAL_ORGANIZER mode)."""
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]
        if caller_user_id != meta["organizerUserId"]:
            raise ForbiddenError("Only the current Host can transfer the Host role.")
        if meta["deliveryMode"] == DeliveryMode.CENTRAL_ORGANIZER:
            raise ForbiddenError("An Organizer managing central delivery cannot transfer their role.")
        if target_user_id == caller_user_id:
            raise ConflictError("You are already the Host of this exchange.")

        caller_member = next(
            (m for m in bundle["members"] if m["userId"] == caller_user_id and m["status"] == MemberStatus.ACTIVE),
            None,
        )
        target_member = next(
            (m for m in bundle["members"] if m["userId"] == target_user_id and m["status"] == MemberStatus.ACTIVE),
            None,
        )
        if not caller_member or not target_member:
            raise NotFoundError("Both current Host and selected participant must be active members.")

        now = utc_now_iso()
        tx_items: list[dict[str, Any]] = [
            {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_meta()}),
                    "UpdateExpression": "SET organizerUserId = :newHost, version = version + :one, updatedAt = :now",
                    "ConditionExpression": "version = :v AND organizerUserId = :oldHost",
                    "ExpressionAttributeValues": _serialize_item(
                        {
                            ":newHost": target_user_id,
                            ":one": 1,
                            ":now": now,
                            ":v": int(meta["version"]),
                            ":oldHost": caller_user_id,
                        }
                    ),
                }
            },
            {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(caller_user_id)}),
                    "UpdateExpression": "SET #role = :memberRole",
                    "ExpressionAttributeNames": {"#role": "role"},
                    "ExpressionAttributeValues": _serialize_item({":memberRole": str(MemberRole.MEMBER)}),
                }
            },
            {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(target_user_id)}),
                    "UpdateExpression": "SET #role = :hostRole",
                    "ExpressionAttributeNames": {"#role": "role"},
                    "ExpressionAttributeValues": _serialize_item({":hostRole": str(MemberRole.HOST)}),
                }
            },
            {
                "Put": {
                    "TableName": self.table_name,
                    "Item": _serialize_item(
                        {
                            "PK": pk_group(group_id),
                            "SK": sk_event(now, f"ht-{_short_id(target_user_id)}"),
                            "entityType": "EVENT",
                            "groupId": group_id,
                            "eventType": "HOST_TRANSFERRED",
                            "targetUserId": target_user_id,
                            "message": f"You were made the Host of {meta['groupName']}.",
                            "createdAt": now,
                        }
                    ),
                }
            },
        ]
        self._client.transact_write_items(TransactItems=tx_items)
        return {
            "hostUserId": target_user_id,
            "hostName": target_member["displayName"],
            "previousHostUserId": caller_user_id,
        }

    def commit_dropout_repair(
        self,
        group_id: str,
        dropped_user_id: str,
        leave_reason: str,
        updated_assignments: dict[str, str],
        changed_givers: list[str],
        seen_by_giver: dict[str, list[str]],
        expected_version: int,
        new_draw_round: int,
        removed_by_organizer: bool = False,
        group_name: str | None = None,
        prior_assignments: dict[str, dict[str, Any]] | None = None,
        prior_seen_by_giver: dict[str, list[str]] | None = None,
        clear_reminder_index: bool = False,
    ) -> None:
        now = utc_now_iso()
        new_status = MemberStatus.REMOVED if removed_by_organizer else MemberStatus.LEFT
        meta_update_expr = (
            "SET drawRound = :round, version = version + :one REMOVE GSI2PK, GSI2SK"
            if clear_reminder_index
            else "SET drawRound = :round, version = version + :one"
        )

        tx_items: list[dict[str, Any]] = [
            {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_meta()}),
                    "UpdateExpression": meta_update_expr,
                    "ConditionExpression": "version = :v AND #status = :drawn",
                    "ExpressionAttributeNames": {"#status": "status"},
                    "ExpressionAttributeValues": _serialize_item(
                        {
                            ":round": new_draw_round,
                            ":one": 1,
                            ":v": expected_version,
                            ":drawn": str(GroupStatus.DRAWN),
                        }
                    ),
                }
            },
            {
                "Update": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(dropped_user_id)}),
                    "UpdateExpression": "SET #status = :st, leaveReason = :reason, leftAt = :now",
                    "ExpressionAttributeNames": {"#status": "status"},
                    "ExpressionAttributeValues": _serialize_item(
                        {
                            ":st": str(new_status),
                            ":reason": leave_reason.strip(),
                            ":now": now,
                        }
                    ),
                }
            },
            {
                "Delete": {
                    "TableName": self.table_name,
                    "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_assign(dropped_user_id)}),
                }
            },
        ]

        giver_chunks: list[tuple[str, list[dict[str, Any]]]] = []
        for giver_id in changed_givers:
            receiver_id = updated_assignments[giver_id]
            ops = [
                {
                    "Update": {
                        "TableName": self.table_name,
                        "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_assign(giver_id)}),
                        "UpdateExpression": "SET receiverUserId = :rec, drawRound = :round, updatedAt = :now",
                        "ExpressionAttributeValues": _serialize_item(
                            {":rec": receiver_id, ":round": new_draw_round, ":now": now}
                        ),
                    }
                },
                {
                    "Update": {
                        "TableName": self.table_name,
                        "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(giver_id)}),
                        "UpdateExpression": "SET seenReceiverIds = :seen",
                        "ExpressionAttributeValues": _serialize_item({":seen": seen_by_giver[giver_id]}),
                    }
                },
                {
                    "Put": {
                        "TableName": self.table_name,
                        "Item": _serialize_item(
                            {
                                "PK": pk_group(group_id),
                                "SK": sk_event(now, f"r-{_short_id(giver_id)}"),
                                "entityType": "EVENT",
                                "groupId": group_id,
                                "eventType": "REASSIGNED",
                                "targetUserId": giver_id,
                                "message": (
                                    f"Your Secret Santa match in {group_name} was updated."
                                    if group_name
                                    else "A participant dropped out, so your Secret Santa match was updated."
                                ),
                                "createdAt": now,
                            }
                        ),
                    }
                },
            ]
            giver_chunks.append((giver_id, ops))

        all_giver_ops = [op for _gid, ops in giver_chunks for op in ops]
        if len(tx_items) + len(all_giver_ops) <= 100:
            self._client.transact_write_items(TransactItems=tx_items + all_giver_ops)
            return

        # Commit header lock + dropped member/assignment first, then batches of 30 givers (90 ops <= 100).
        self._client.transact_write_items(TransactItems=tx_items)
        committed_givers: list[str] = []
        try:
            for idx in range(0, len(giver_chunks), 30):
                batch_entries = giver_chunks[idx : idx + 30]
                batch = [op for _gid, ops in batch_entries for op in ops]
                self._client.transact_write_items(TransactItems=batch)
                committed_givers.extend(gid for gid, _ops in batch_entries)
        except Exception:
            rollback_ops: list[dict[str, Any]] = [
                {
                    "Update": {
                        "TableName": self.table_name,
                        "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_meta()}),
                        "UpdateExpression": "SET drawRound = :oldRound, version = version + :one",
                        "ExpressionAttributeValues": _serialize_item(
                            {":oldRound": max(1, new_draw_round - 1), ":one": 1}
                        ),
                    }
                },
                {
                    "Update": {
                        "TableName": self.table_name,
                        "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(dropped_user_id)}),
                        "UpdateExpression": "SET #status = :active, leaveReason = :empty, leftAt = :empty",
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": _serialize_item(
                            {":active": str(MemberStatus.ACTIVE), ":empty": ""}
                        ),
                    }
                },
            ]
            if prior_assignments and dropped_user_id in prior_assignments:
                rollback_ops.append(
                    {"Put": {"TableName": self.table_name, "Item": _serialize_item(prior_assignments[dropped_user_id])}}
                )
            for gid in committed_givers:
                if prior_assignments and gid in prior_assignments:
                    rollback_ops.append(
                        {"Put": {"TableName": self.table_name, "Item": _serialize_item(prior_assignments[gid])}}
                    )
                if prior_seen_by_giver and gid in prior_seen_by_giver:
                    rollback_ops.append(
                        {
                            "Update": {
                                "TableName": self.table_name,
                                "Key": _serialize_item({"PK": pk_group(group_id), "SK": sk_member(gid)}),
                                "UpdateExpression": "SET seenReceiverIds = :seen",
                                "ExpressionAttributeValues": _serialize_item({":seen": prior_seen_by_giver[gid]}),
                            }
                        }
                    )
            try:
                self._transact_batches(rollback_ops, batch_size=90)
            except Exception:
                pass
            raise

    def mark_gift_sent(self, group_id: str, giver_user_id: str, sent: bool = True) -> dict[str, Any]:
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]
        if meta["status"] != GroupStatus.DRAWN:
            raise ConflictError("Gift tracking opens after the draw.")
        assign = next((a for a in bundle["assignments"] if a["giverUserId"] == giver_user_id), None)
        if not assign:
            raise ForbiddenError("No active assignment found for you in this group.")

        now = utc_now_iso()
        resp = self._table.update_item(
            Key={"PK": pk_group(group_id), "SK": sk_assign(giver_user_id)},
            UpdateExpression="SET giftSent = :sent, sentAt = :now, updatedAt = :now",
            ExpressionAttributeValues={":sent": sent, ":now": now if sent else ""},
            ReturnValues="ALL_NEW",
        )
        all_sent = bool(bundle["assignments"]) and all(
            sent if a["giverUserId"] == giver_user_id else bool(a.get("giftSent"))
            for a in bundle["assignments"]
        )
        if all_sent and meta.get("GSI2PK"):
            self._table.update_item(
                Key={"PK": pk_group(group_id), "SK": sk_meta()},
                UpdateExpression="REMOVE GSI2PK, GSI2SK",
                ConditionExpression="#status = :drawn",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={":drawn": str(GroupStatus.DRAWN)},
            )
        elif not all_sent and not meta.get("GSI2PK"):
            self._table.update_item(
                Key={"PK": pk_group(group_id), "SK": sk_meta()},
                UpdateExpression="SET GSI2PK = :g2pk, GSI2SK = :g2sk",
                ConditionExpression="#status = :drawn",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={
                    ":drawn": str(GroupStatus.DRAWN),
                    ":g2pk": gsi2_reminder_pk(),
                    ":g2sk": gsi2_reminder_sk(meta["sendByDate"], group_id),
                },
            )
        return _from_dynamo_value(resp.get("Attributes", {}))

    def complete_group(self, group_id: str, organizer_user_id: str) -> dict[str, Any]:
        """Marks a DRAWN group COMPLETED and removes it from the sparse GSI2 reminder index."""
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]
        if organizer_user_id != meta["organizerUserId"]:
            raise ForbiddenError("Only the group Host or Organizer can complete the exchange.")
        if meta["status"] != GroupStatus.DRAWN:
            raise ConflictError("Only a drawn exchange can be marked completed.")
        now = utc_now_iso()
        resp = self._table.update_item(
            Key={"PK": pk_group(group_id), "SK": sk_meta()},
            UpdateExpression="SET #status = :completed, version = version + :one, completedAt = :now REMOVE GSI2PK, GSI2SK",
            ConditionExpression="version = :v AND #status = :drawn",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={
                ":completed": str(GroupStatus.COMPLETED),
                ":drawn": str(GroupStatus.DRAWN),
                ":one": 1,
                ":now": now,
                ":v": int(meta["version"]),
            },
            ReturnValues="ALL_NEW",
        )
        return _from_dynamo_value(resp.get("Attributes", {}))

    def mark_gift_received(self, group_id: str, receiver_user_id: str, received: bool = True) -> dict[str, Any]:
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        if bundle["meta"]["status"] != GroupStatus.DRAWN:
            raise ConflictError("Gift tracking opens after the draw.")
        assign = next((a for a in bundle["assignments"] if a["receiverUserId"] == receiver_user_id), None)
        if not assign:
            raise ForbiddenError("No incoming gift assignment found for you in this group.")

        now = utc_now_iso()
        resp = self._table.update_item(
            Key={"PK": pk_group(group_id), "SK": sk_assign(assign["giverUserId"])},
            UpdateExpression="SET giftReceived = :rec, receivedAt = :now, updatedAt = :now",
            ExpressionAttributeValues={":rec": received, ":now": now if received else ""},
            ReturnValues="ALL_NEW",
        )
        attrs = _from_dynamo_value(resp.get("Attributes", {}))
        # Never leak giverUserId back to the receiver!
        return {
            "giftReceived": bool(attrs.get("giftReceived", False)),
            "receivedAt": attrs.get("receivedAt"),
        }

    def _build_group_reminder(
        self,
        meta: dict[str, Any],
        bundle: dict[str, Any],
        include_emails: bool = False,
    ) -> dict[str, Any] | None:
        members_by_id = {m["userId"]: m for m in bundle["members"]}
        unsent = []
        for a in bundle["assignments"]:
            if a.get("giftSent"):
                continue
            member = members_by_id.get(a["giverUserId"], {})
            entry: dict[str, Any] = {
                "userId": a["giverUserId"],
                "displayName": member.get("displayName", a["giverUserId"]),
            }
            if include_emails:
                entry["email"] = member.get("email", "")
            unsent.append(entry)
        if not unsent:
            return None
        return _from_dynamo_value(
            {
                "groupId": meta["groupId"],
                "groupName": meta["groupName"],
                "sendByDate": meta["sendByDate"],
                "unsentMembers": unsent,
            }
        )

    def get_pending_reminders(self, now_iso: str | None = None) -> list[dict[str, Any]]:
        """Internal EventBridge query against sparse GSI2 for DRAWN groups past sendByDate."""
        cutoff = now_iso or utc_now_iso()
        cutoff_dt = _parse_utc(cutoff)
        cutoff_key = cutoff_dt.isoformat()
        items = self._query_all(
            IndexName="GSI2",
            KeyConditionExpression=Key("GSI2PK").eq(gsi2_reminder_pk()) & Key("GSI2SK").lte(f"{cutoff_key}#~"),
        )
        overdue = []
        for meta in items:
            if meta.get("status") != GroupStatus.DRAWN or _parse_utc(meta.get("sendByDate")) > cutoff_dt:
                continue
            bundle = self.get_group_bundle(meta["groupId"], consistent_read=False)
            reminder = self._build_group_reminder(meta, bundle, include_emails=True)
            if reminder:
                overdue.append(reminder)
        return overdue

    def get_pending_reminders_for_organizer(
        self,
        caller_user_id: str,
        group_id: str | None = None,
        now_iso: str | None = None,
    ) -> list[dict[str, Any]]:
        """
        Organizer-scoped pending reminders for HTTP callers.
        Enforces Host/Organizer ownership and never exposes participant emails.
        """
        cutoff = now_iso or utc_now_iso()
        cutoff_dt = _parse_utc(cutoff)
        cutoff_key = cutoff_dt.isoformat()
        if group_id:
            bundle = self.get_group_bundle(group_id, consistent_read=False)
            meta = bundle["meta"]
            if caller_user_id != meta["organizerUserId"]:
                raise ForbiddenError("Only the group Host or Organizer can view pending gift reminders.")
            if meta["status"] != GroupStatus.DRAWN or _parse_utc(meta["sendByDate"]) > cutoff_dt:
                return []
            reminder = self._build_group_reminder(meta, bundle, include_emails=False)
            return [reminder] if reminder else []

        hosted_group_ids = {
            g["groupId"]
            for g in self.list_user_groups(caller_user_id)
            if g.get("role") in (str(MemberRole.HOST), str(MemberRole.ORGANIZER))
        }
        if not hosted_group_ids:
            raise ForbiddenError("Only group Hosts or Organizers can view pending gift reminders.")

        items = self._query_all(
            IndexName="GSI2",
            KeyConditionExpression=Key("GSI2PK").eq(gsi2_reminder_pk()) & Key("GSI2SK").lte(f"{cutoff_key}#~"),
        )
        overdue = []
        for meta in items:
            if meta["groupId"] not in hosted_group_ids or meta.get("organizerUserId") != caller_user_id:
                continue
            if meta.get("status") != GroupStatus.DRAWN or _parse_utc(meta.get("sendByDate")) > cutoff_dt:
                continue
            bundle = self.get_group_bundle(meta["groupId"], consistent_read=False)
            reminder = self._build_group_reminder(meta, bundle, include_emails=False)
            if reminder:
                overdue.append(reminder)
        return overdue

    def export_group_results(
        self,
        group_id: str,
        caller_user_id: str,
        now_iso: str | None = None,
    ) -> dict[str, Any]:
        """
        Exports sanitized post-event group results (JSON rows + RFC-4180 CSV) for the Host/Organizer.
        Requires the event to be COMPLETED or past exchangeDate, never exposes raw emails,
        and preserves Mystery aliases when revealMode == FULLY_UNKNOWN.
        """
        now = now_iso or utc_now_iso()
        bundle = self.get_group_bundle(group_id, consistent_read=True)
        meta = bundle["meta"]
        if caller_user_id != meta["organizerUserId"]:
            raise ForbiddenError("Only the group Host or Organizer can export group results.")
        if meta["status"] not in (GroupStatus.DRAWN, GroupStatus.COMPLETED):
            raise ConflictError("Results can only be exported after names have been matched.")
        if meta["status"] != GroupStatus.COMPLETED and _parse_utc(now) < _parse_utc(meta["exchangeDate"]):
            raise ConflictError("Group results export unlocks after the exchange date or when the exchange is marked completed.")

        members_by_id = {m["userId"]: m for m in bundle["members"]}
        mystery_mode = meta.get("revealMode") == RevealMode.FULLY_UNKNOWN

        rows: list[dict[str, Any]] = []
        for a in bundle["assignments"]:
            giver = members_by_id.get(a["giverUserId"], {})
            receiver = members_by_id.get(a["receiverUserId"], {})
            santa_label = giver.get("alias", "Secret Santa") if mystery_mode else giver.get("displayName", a["giverUserId"])
            recipient_label = receiver.get("alias", "Recipient") if mystery_mode else receiver.get("displayName", a["receiverUserId"])
            rows.append(
                {
                    "parcelCode": a.get("parcelCode", ""),
                    "santa": santa_label,
                    "recipient": recipient_label,
                    "giftSent": bool(a.get("giftSent", False)),
                    "sentAt": a.get("sentAt") or "",
                    "giftReceived": bool(a.get("giftReceived", False)),
                    "receivedAt": a.get("receivedAt") or "",
                }
            )
        rows.sort(key=lambda r: (r["santa"].lower(), r["parcelCode"]))

        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        writer.writerow(["Group", "Exchange Date", "Privacy Style", "Gift Tag", "Secret Santa", "Recipient", "Gift Sent", "Sent At", "Gift Received", "Received At"])
        for row in rows:
            writer.writerow(
                [
                    _csv_safe(meta["groupName"]),
                    _csv_safe(meta["exchangeDate"]),
                    _csv_safe("Mystery Mode (Aliases)" if mystery_mode else "Classic Secret Santa"),
                    _csv_safe(row["parcelCode"]),
                    _csv_safe(row["santa"]),
                    _csv_safe(row["recipient"]),
                    "Yes" if row["giftSent"] else "No",
                    _csv_safe(row["sentAt"]),
                    "Yes" if row["giftReceived"] else "No",
                    _csv_safe(row["receivedAt"]),
                ]
            )

        return _from_dynamo_value(
            {
                "groupId": meta["groupId"],
                "groupName": meta["groupName"],
                "exchangeDate": meta["exchangeDate"],
                "revealMode": meta["revealMode"],
                "status": meta["status"],
                "exportedAt": now,
                "totalMatches": len(rows),
                "sentCount": sum(1 for r in rows if r["giftSent"]),
                "receivedCount": sum(1 for r in rows if r["giftReceived"]),
                "results": rows,
                "csv": buf.getvalue(),
            }
        )

    def ask_predefined_question(
        self,
        group_id: str,
        giver_user_id: str,
        receiver_user_id: str,
        question_key: str,
    ) -> dict[str, Any]:
        if question_key not in PREDEFINED_QUESTIONS:
            raise ConflictError("Only predefined questions are allowed; free-text chat is disabled.")

        now = utc_now_iso()
        qa_item = {
            "PK": pk_group(group_id),
            "SK": sk_qa(receiver_user_id, question_key),
            "entityType": "PREDEFINED_QA",
            "groupId": group_id,
            "receiverUserId": receiver_user_id,
            "askedByGiverId": giver_user_id,
            "questionKey": question_key,
            "questionText": PREDEFINED_QUESTIONS[question_key],
            "status": "ASKED",
            "askedAt": now,
        }
        self._table.put_item(Item=_to_dynamo_value(qa_item))
        return _from_dynamo_value(qa_item)

    def ask_question_for_my_match(self, group_id: str, giver_user_id: str, question_key: str) -> dict[str, Any]:
        bundle = self.get_group_bundle(group_id, consistent_read=False)
        if bundle["meta"]["status"] != GroupStatus.DRAWN:
            raise ConflictError("Questions can be asked after the draw has run.")
        assign = next((a for a in bundle["assignments"] if a["giverUserId"] == giver_user_id), None)
        if not assign:
            raise ForbiddenError("You do not have an assigned recipient in this group.")
        return self.ask_predefined_question(group_id, giver_user_id, assign["receiverUserId"], question_key)

    def answer_predefined_question(
        self,
        group_id: str,
        receiver_user_id: str,
        question_key: str,
        answer: str,
    ) -> dict[str, Any]:
        if question_key not in PREDEFINED_QUESTIONS:
            raise ConflictError("Invalid predefined question key.")
        clean_answer = answer.strip()
        if not clean_answer:
            raise ValueError("Answer cannot be empty.")

        existing = self._table.get_item(
            Key={"PK": pk_group(group_id), "SK": sk_qa(receiver_user_id, question_key)}
        ).get("Item")
        if not existing:
            raise NotFoundError("Question not found.")

        existing_count = int(existing.get("answerCount", 1 if existing.get("status") in ("ANSWERED", "EDITED") else 0))
        if existing_count >= 2 or existing.get("status") == "EDITED":
            raise ConflictError("You can only edit your reply once after sending.")

        next_count = existing_count + 1
        next_status = "ANSWERED" if next_count == 1 else "EDITED"
        now = utc_now_iso()
        update_expr = "SET answer = :ans, #st = :statusVal, answerCount = :cnt, answeredAt = :now"
        expr_vals: dict[str, Any] = {
            ":ans": clean_answer,
            ":statusVal": next_status,
            ":cnt": next_count,
            ":now": now,
        }
        if next_status == "EDITED":
            update_expr += ", editedAt = :now"

        resp = self._table.update_item(
            Key={"PK": pk_group(group_id), "SK": sk_qa(receiver_user_id, question_key)},
            UpdateExpression=update_expr,
            ExpressionAttributeNames={"#st": "status"},
            ExpressionAttributeValues=_to_dynamo_value(expr_vals),
            ReturnValues="ALL_NEW",
        )
        return _from_dynamo_value(resp.get("Attributes", {}))

    # ------------------------------------------------------------------
    # Privacy-Filtered Read View
    # ------------------------------------------------------------------

    def get_member_view(self, group_id: str, viewer_user_id: str, now_iso: str | None = None) -> dict[str, Any]:
        """
        Builds a strictly privacy-filtered group payload for `viewer_user_id`.
        Never returns full assignment mappings unless deliveryMode == CENTRAL_ORGANIZER
        and the viewer is the group organizer.
        """
        now = now_iso or utc_now_iso()
        bundle = self.get_group_bundle(group_id, consistent_read=False)
        meta = bundle["meta"]
        members_by_id = {m["userId"]: m for m in bundle["members"]}
        viewer = members_by_id.get(viewer_user_id)
        if not viewer or viewer["status"] != MemberStatus.ACTIVE:
            raise ForbiddenError("You are not an active member of this group.")

        assign_by_giver = {a["giverUserId"]: a for a in bundle["assignments"]}
        is_organizer = viewer_user_id == meta["organizerUserId"]
        my_role = self._effective_role(meta, viewer)
        can_participate = my_role != MemberRole.ORGANIZER
        can_transfer_host = (
            is_organizer
            and my_role == MemberRole.HOST
            and meta["deliveryMode"] != DeliveryMode.CENTRAL_ORGANIZER
        )

        public_members = []
        for m in bundle["members"]:
            giver_assign = assign_by_giver.get(m["userId"])
            member_role = self._effective_role(meta, m)
            entry: dict[str, Any] = {
                "userId": m["userId"],
                "displayName": m["displayName"],
                "role": str(member_role),
                "canParticipate": member_role != MemberRole.ORGANIZER,
                "status": m["status"],
            }
            if is_organizer and giver_assign:
                entry["giftSent"] = bool(giver_assign.get("giftSent", False))
            if is_organizer and m.get("leaveReason"):
                entry["leaveReason"] = m["leaveReason"]
            public_members.append(entry)

        my_match = None
        my_assign = assign_by_giver.get(viewer_user_id) if can_participate else None
        if can_participate and meta["status"] in (GroupStatus.DRAWN, GroupStatus.COMPLETED) and my_assign:
            rec = members_by_id[my_assign["receiverUserId"]]
            rec_profile = self.get_user_by_id(rec["userId"])
            reveal_mode = meta["revealMode"]
            delivery_mode = meta["deliveryMode"]

            my_match = {
                "parcelCode": my_assign["parcelCode"],
                "giftSent": bool(my_assign.get("giftSent", False)),
                "sentAt": my_assign.get("sentAt"),
                "recipientLabel": (
                    rec["alias"] if reveal_mode == RevealMode.FULLY_UNKNOWN else rec["displayName"]
                ),
                "aboutMe": (rec_profile or {}).get("aboutMe", ""),
                "wishlist": _from_dynamo_value(rec.get("wishlistSnapshot", [])),
                "qa": [
                    {
                        "questionKey": q["questionKey"],
                        "questionText": q["questionText"],
                        "answer": q.get("answer"),
                        "status": q["status"],
                    }
                    for q in bundle["qa"]
                    if q["receiverUserId"] == rec["userId"]
                ],
            }
            if delivery_mode == DeliveryMode.DIRECT_ADDRESS:
                my_match["deliveryAddress"] = _from_dynamo_value(rec.get("deliveryAddress"))
            elif delivery_mode == DeliveryMode.CENTRAL_ORGANIZER:
                my_match["centralOrganizerAddress"] = _from_dynamo_value(meta.get("centralOrganizerAddress"))

        distribution_manifest = None
        if is_organizer and meta["deliveryMode"] == DeliveryMode.CENTRAL_ORGANIZER and bundle["assignments"]:
            distribution_manifest = [
                {
                    "parcelCode": a["parcelCode"],
                    "santaName": members_by_id[a["giverUserId"]]["displayName"],
                    "receiverName": members_by_id[a["receiverUserId"]]["displayName"],
                    "receiverAddress": _from_dynamo_value(members_by_id[a["receiverUserId"]].get("deliveryAddress")),
                    "giftSent": bool(a.get("giftSent", False)),
                    "giftReceived": bool(a.get("giftReceived", False)),
                    "sendByDate": meta["sendByDate"],
                    "exchangeDate": meta["exchangeDate"],
                }
                for a in bundle["assignments"]
            ]

        incoming_assign = (
            next(
                (a for a in bundle["assignments"] if a["receiverUserId"] == viewer_user_id),
                None,
            )
            if can_participate
            else None
        )
        my_incoming_gift = (
            {
                "giftReceived": bool(incoming_assign.get("giftReceived", False)),
                "receivedAt": incoming_assign.get("receivedAt"),
            }
            if incoming_assign
            else None
        )

        visible_blocks = [
            {
                "giverUserId": b["giverUserId"],
                "receiverUserId": b["receiverUserId"],
                "blockType": b["blockType"],
                "reason": b.get("reason", ""),
                "targetName": members_by_id.get(b["receiverUserId"], {}).get("displayName", b["receiverUserId"]),
            }
            for b in bundle["blocks"]
            if b["blockType"] == BlockType.PERSONAL and b.get("initiatedBy") == viewer_user_id and b["giverUserId"] == viewer_user_id
        ]

        visible_events = (
            []
            if meta.get("revealMode") == RevealMode.FULLY_UNKNOWN
            else [
                _from_dynamo_value(e)
                for e in bundle["events"]
                if e.get("targetUserId") in ("ALL", viewer_user_id)
            ]
        )

        questions_for_me = [
            {
                "questionKey": q["questionKey"],
                "questionText": q["questionText"],
                "answer": q.get("answer"),
                "status": q["status"],
                "answerCount": int(
                    q.get("answerCount", 1 if q.get("status") in ("ANSWERED", "EDITED") else 0)
                ),
            }
            for q in bundle["qa"]
            if q["receiverUserId"] == viewer_user_id
        ]

        now_dt = _parse_utc(now)
        exchange_dt = _parse_utc(meta["exchangeDate"])
        leave_dt = _parse_utc(meta["leaveDeadline"])

        received_count = sum(1 for a in bundle["assignments"] if a.get("giftReceived"))
        event_ended = (
            meta["status"] == GroupStatus.COMPLETED
            or (meta["status"] == GroupStatus.DRAWN and now_dt >= exchange_dt)
        )

        return {
            "group": {
                "groupId": meta["groupId"],
                "groupName": meta["groupName"],
                "inviteCode": meta["inviteCode"],
                "budget": _from_dynamo_value(meta["budget"]),
                "currency": meta["currency"],
                "deliveryMode": meta["deliveryMode"],
                "revealMode": meta["revealMode"],
                "status": meta["status"],
                "drawRound": int(meta.get("drawRound", 0)),
                "joinDeadline": meta["joinDeadline"],
                "leaveDeadline": meta["leaveDeadline"],
                "sendByDate": meta["sendByDate"],
                "exchangeDate": meta["exchangeDate"],
                "allowLateJoin": bool(meta.get("allowLateJoin", False)),
                "allowPersonalBlocks": int(meta.get("maxPersonalBlocks", DEFAULT_MAX_PERSONAL_BLOCKS)) > 0,
                "maxPersonalBlocks": int(meta.get("maxPersonalBlocks", DEFAULT_MAX_PERSONAL_BLOCKS)),
                "isOrganizer": is_organizer,
                "myRole": str(my_role),
                "canParticipate": can_participate,
                "canTransferHost": can_transfer_host,
                "receivedCount": received_count,
                "eventEnded": event_ended,
                "canComplete": is_organizer and meta["status"] == GroupStatus.DRAWN,
                "canExportResults": is_organizer and meta["status"] in (GroupStatus.DRAWN, GroupStatus.COMPLETED) and event_ended,
                "leaveDeadlinePassed": now_dt > leave_dt,
            },
            "myWishlist": _from_dynamo_value(viewer.get("wishlistSnapshot", [])),
            "myAlias": viewer.get("alias"),
            "members": public_members,
            "myMatch": my_match,
            "myIncomingGift": my_incoming_gift,
            "questionsForMe": questions_for_me,
            "predefinedQuestions": [
                {"key": k, "text": v} for k, v in PREDEFINED_QUESTIONS.items()
            ],
            "visibleBlocks": visible_blocks,
            "events": visible_events,
            "distributionManifest": distribution_manifest,
        }
