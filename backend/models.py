"""Domain models, constants, and DynamoDB key builders for Secret Santa."""

from __future__ import annotations

from enum import StrEnum


class DeliveryMode(StrEnum):
    CENTRAL_ORGANIZER = "CENTRAL_ORGANIZER"
    DIRECT_ADDRESS = "DIRECT_ADDRESS"
    IN_PERSON = "IN_PERSON"


class RevealMode(StrEnum):
    TRADITIONAL = "TRADITIONAL"
    FULLY_UNKNOWN = "FULLY_UNKNOWN"


class GroupStatus(StrEnum):
    OPEN = "OPEN"
    DRAWING = "DRAWING"
    DRAWN = "DRAWN"
    COMPLETED = "COMPLETED"


class MemberStatus(StrEnum):
    ACTIVE = "ACTIVE"
    LEFT = "LEFT"
    REMOVED = "REMOVED"


class MemberRole(StrEnum):
    HOST = "HOST"
    ORGANIZER = "ORGANIZER"
    MEMBER = "MEMBER"


class BlockType(StrEnum):
    PERSONAL = "PERSONAL"
    ORGANIZER = "ORGANIZER"
    LAST_YEAR = "LAST_YEAR"


# Strict allowlist of predefined anonymous questions (prevents free-text chat).
PREDEFINED_QUESTIONS: dict[str, str] = {
    "CLOTHING_SIZE": "What is your clothing or shoe size (if applicable)?",
    "FAVORITE_COLOR": "What are your favorite colors or aesthetics?",
    "ALLERGIES": "Do you have any allergies or dietary restrictions?",
    "GIFT_STYLE": "Do you prefer practical everyday items or fun/surprise gifts?",
    "HOBBIES": "What hobbies or interests have you been enjoying lately?",
    "DELIVERY_PREF": "Any preferred delivery window or drop-off instructions?",
}

DEFAULT_MAX_PERSONAL_BLOCKS = 1
DEFAULT_MAX_WISHLIST_EXPOSURE = 2


def pk_user(user_id: str) -> str:
    return f"USER#{user_id}"


def sk_profile() -> str:
    return "PROFILE"


def sk_wishlist(wishlist_id: str) -> str:
    return f"WISHLIST#{wishlist_id}"


def pk_group(group_id: str) -> str:
    return f"GROUP#{group_id}"


def sk_meta() -> str:
    return "META"


def sk_member(user_id: str) -> str:
    return f"MEMBER#{user_id}"


def sk_assign(giver_user_id: str) -> str:
    return f"ASSIGN#{giver_user_id}"


def sk_block(giver_user_id: str, receiver_user_id: str, block_type: BlockType | str) -> str:
    return f"BLOCK#{giver_user_id}#{receiver_user_id}#{str(block_type)}"


def sk_qa(receiver_user_id: str, question_key: str) -> str:
    return f"QA#{receiver_user_id}#{question_key}"


def sk_event(timestamp_iso: str, event_id: str) -> str:
    return f"EVENT#{timestamp_iso}#{event_id}"


def gsi1_email(email: str) -> str:
    return f"EMAIL#{email.strip().lower()}"


def gsi1_invite(invite_code: str) -> str:
    return f"INVITE#{invite_code.strip().upper()}"


def gsi2_reminder_pk() -> str:
    return "REMINDER#PENDING"


def gsi2_reminder_sk(send_by_date: str, group_id: str) -> str:
    return f"{send_by_date}#{group_id}"
