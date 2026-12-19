"""Unit tests for the DynamoDB single-table repository using an in-memory DynamoDB stub."""

from __future__ import annotations

import pytest

from db import ConflictError, SecretSantaRepository
from local_dynamo import InMemoryDynamoDB
from models import DeliveryMode, RevealMode


@pytest.fixture()
def repo() -> SecretSantaRepository:
    stub = InMemoryDynamoDB()
    return SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)


def test_create_lookup_and_join_group(repo: SecretSantaRepository):
    meta = repo.create_group(
        organizer_user_id="u1",
        organizer_name="Rahul",
        organizer_email="rahul@example.com",
        group_name="Winter Hacks Crew",
        budget=1000,
        currency="INR",
        delivery_mode=DeliveryMode.IN_PERSON,
        reveal_mode=RevealMode.TRADITIONAL,
        join_deadline="2099-12-20T00:00:00+00:00",
        leave_deadline="2099-12-21T00:00:00+00:00",
        send_by_date="2099-12-22T00:00:00+00:00",
        exchange_date="2099-12-25T00:00:00+00:00",
        group_id="g1",
        invite_code="XMAS2026",
    )
    assert meta["inviteCode"] == "XMAS2026"

    found = repo.get_group_by_invite_code("xmas2026")
    assert found["groupId"] == "g1"

    repo.join_group("g1", "u2", "Ananya", "ananya@example.com", now_iso="2026-12-18T10:00:00+00:00")
    my_groups = repo.list_user_groups("u2")
    assert len(my_groups) == 1
    assert my_groups[0]["groupId"] == "g1"


def test_personal_block_limit_and_bidirectional_storage(repo: SecretSantaRepository):
    repo.create_group(
        organizer_user_id="u1",
        organizer_name="Rahul",
        organizer_email="rahul@example.com",
        group_name="Friends",
        budget=500,
        currency="INR",
        delivery_mode=DeliveryMode.IN_PERSON,
        reveal_mode=RevealMode.TRADITIONAL,
        join_deadline="2099-12-20T00:00:00+00:00",
        leave_deadline="2099-12-21T00:00:00+00:00",
        send_by_date="2099-12-22T00:00:00+00:00",
        exchange_date="2099-12-25T00:00:00+00:00",
        group_id="g1",
    )
    repo.join_group("g1", "u2", "Ananya", "ananya@example.com", now_iso="2026-12-18T10:00:00+00:00")
    repo.join_group("g1", "u3", "Vikram", "vikram@example.com", now_iso="2026-12-18T10:00:00+00:00")

    items = repo.add_personal_block("g1", "u2", "u3")
    assert len(items) == 2  # Mutual u2->u3 and u3->u2

    with pytest.raises(ConflictError, match="at most 1"):
        repo.add_personal_block("g1", "u2", "u1")


def test_privacy_filtering_for_traditional_vs_central_organizer_and_fully_unknown(repo: SecretSantaRepository):
    repo.create_group(
        organizer_user_id="u1",
        organizer_name="Rahul",
        organizer_email="rahul@example.com",
        group_name="Central Hub",
        budget=1500,
        currency="INR",
        delivery_mode=DeliveryMode.CENTRAL_ORGANIZER,
        reveal_mode=RevealMode.FULLY_UNKNOWN,
        join_deadline="2099-12-20T00:00:00+00:00",
        leave_deadline="2099-12-21T00:00:00+00:00",
        send_by_date="2099-12-22T00:00:00+00:00",
        exchange_date="2099-12-25T00:00:00+00:00",
        central_organizer_address={"city": "Hyderabad", "street": "Central Hall"},
        group_id="g_central",
    )
    repo.join_group("g_central", "u2", "Ananya", "ananya@example.com", now_iso="2026-12-18T10:00:00+00:00")
    repo.join_group("g_central", "u3", "Vikram", "vikram@example.com", now_iso="2026-12-18T10:00:00+00:00")
    repo.join_group("g_central", "u4", "Meera", "meera@example.com", now_iso="2026-12-18T10:00:00+00:00")

    repo.run_draw("g_central", "u1", seed=42)

    # Late join must be rejected after draw
    with pytest.raises(ConflictError, match="too late to join"):
        repo.join_group("g_central", "u5", "Late User", "late@example.com", now_iso="2026-12-18T10:00:00+00:00")

    # Non-organizer sees alias (FULLY_UNKNOWN), central address, and NO distributionManifest
    u2_view = repo.get_member_view("g_central", "u2")
    assert u2_view["distributionManifest"] is None
    assert u2_view["myMatch"]["recipientLabel"] not in ("Rahul", "Ananya", "Vikram", "Meera")
    assert u2_view["myMatch"]["centralOrganizerAddress"]["city"] == "Hyderabad"

    # Organizer in CENTRAL_ORGANIZER mode does NOT participate and gets 3-entry distributionManifest
    org_view = repo.get_member_view("g_central", "u1")
    assert org_view["group"]["myRole"] == "ORGANIZER"
    assert org_view["group"]["canParticipate"] is False
    assert org_view["group"]["canTransferHost"] is False
    assert org_view["myMatch"] is None
    assert len(org_view["distributionManifest"]) == 3
    assert all(
        "Rahul" not in (row["santaName"], row["receiverName"])
        for row in org_view["distributionManifest"]
    )
    assert all(row["sendByDate"] and row["exchangeDate"] for row in org_view["distributionManifest"])


def test_predefined_questions_block_free_text_chat(repo: SecretSantaRepository):
    repo.create_group(
        organizer_user_id="u1",
        organizer_name="Rahul",
        organizer_email="rahul@example.com",
        group_name="QA Group",
        budget=500,
        currency="INR",
        delivery_mode=DeliveryMode.IN_PERSON,
        reveal_mode=RevealMode.TRADITIONAL,
        join_deadline="2099-12-20T00:00:00+00:00",
        leave_deadline="2099-12-21T00:00:00+00:00",
        send_by_date="2099-12-22T00:00:00+00:00",
        exchange_date="2099-12-25T00:00:00+00:00",
        group_id="g_qa",
    )
    with pytest.raises(ConflictError, match="free-text chat is disabled"):
        repo.ask_predefined_question("g_qa", "u1", "u2", "FREE_TEXT_CHAT")

    asked = repo.ask_predefined_question("g_qa", "u1", "u2", "FAVORITE_COLOR")
    assert asked["status"] == "ASKED"
    answered = repo.answer_predefined_question("g_qa", "u2", "FAVORITE_COLOR", "Forest green")
    assert answered["status"] == "ANSWERED"
    assert answered["answer"] == "Forest green"
    assert answered["answerCount"] == 1

    edited = repo.answer_predefined_question("g_qa", "u2", "FAVORITE_COLOR", "Deep evergreen")
    assert edited["status"] == "EDITED"
    assert edited["answer"] == "Deep evergreen"
    assert edited["answerCount"] == 2

    with pytest.raises(ConflictError, match="edit your reply once"):
        repo.answer_predefined_question("g_qa", "u2", "FAVORITE_COLOR", "Crimson red")


def test_previous_group_auto_creates_last_year_blocks(repo: SecretSantaRepository):
    repo.create_group(
        organizer_user_id="u1",
        organizer_name="Rahul",
        organizer_email="rahul@example.com",
        group_name="2025 Exchange",
        budget=500,
        currency="INR",
        delivery_mode=DeliveryMode.IN_PERSON,
        reveal_mode=RevealMode.TRADITIONAL,
        join_deadline="2099-12-20T00:00:00+00:00",
        leave_deadline="2099-12-21T00:00:00+00:00",
        send_by_date="2099-12-22T00:00:00+00:00",
        exchange_date="2099-12-25T00:00:00+00:00",
        year=2025,
        group_id="g_2025",
    )
    repo.join_group("g_2025", "u2", "Ananya", "ananya@example.com", now_iso="2025-12-10T10:00:00+00:00")
    repo.commit_draw("g_2025", {"u1": "u2", "u2": "u1"}, expected_version=1, send_by_date="2025-12-22")

    repo.create_group(
        organizer_user_id="u1",
        organizer_name="Rahul",
        organizer_email="rahul@example.com",
        group_name="2026 Exchange",
        budget=800,
        currency="INR",
        delivery_mode=DeliveryMode.IN_PERSON,
        reveal_mode=RevealMode.TRADITIONAL,
        join_deadline="2099-12-20T00:00:00+00:00",
        leave_deadline="2099-12-21T00:00:00+00:00",
        send_by_date="2099-12-22T00:00:00+00:00",
        exchange_date="2099-12-25T00:00:00+00:00",
        year=2026,
        previous_group_id="g_2025",
        group_id="g_2026",
    )
    bundle_2026 = repo.get_group_bundle("g_2026")
    assert len(bundle_2026["blocks"]) == 2
    assert all(b["blockType"] == "LAST_YEAR" for b in bundle_2026["blocks"])


def test_hundred_plus_joins_draw_dropout_and_profile_name_sync(repo: SecretSantaRepository):
    repo.upsert_user_profile("u1", "Host Initial", "host@example.com")
    repo.create_group(
        organizer_user_id="u1",
        organizer_name="Host Initial",
        organizer_email="host@example.com",
        group_name="Mega Office Party",
        budget=500,
        currency="INR",
        delivery_mode=DeliveryMode.IN_PERSON,
        reveal_mode=RevealMode.TRADITIONAL,
        join_deadline="2099-12-20T00:00:00+00:00",
        leave_deadline="2099-12-21T00:00:00+00:00",
        send_by_date="2099-12-22T00:00:00+00:00",
        exchange_date="2099-12-25T00:00:00+00:00",
        group_id="g_mega",
    )

    # Profile rename propagates to existing active group memberships
    repo.upsert_user_profile("u1", "Host Renamed", "host@example.com")
    host_view_before = repo.get_member_view("g_mega", "u1")
    assert any(m["userId"] == "u1" and m["displayName"] == "Host Renamed" for m in host_view_before["members"])

    # 119 more joins => 120 total participants in one group
    for idx in range(2, 121):
        repo.join_group(
            "g_mega",
            f"u{idx}",
            f"Member {idx}",
            f"member{idx}@example.com",
            now_iso="2026-12-18T10:00:00+00:00",
        )

    draw_res = repo.run_draw("g_mega", "u1", seed=7)
    assert draw_res["status"] == "DRAWN"
    assert draw_res["assignedCount"] == 120

    bundle = repo.get_group_bundle("g_mega")
    assert len(bundle["assignments"]) == 120
    givers = {a["giverUserId"] for a in bundle["assignments"]}
    receivers = {a["receiverUserId"] for a in bundle["assignments"]}
    assert len(givers) == 120 and len(receivers) == 120
    assert all(a["giverUserId"] != a["receiverUserId"] for a in bundle["assignments"])

    # Dropout repair on a 120-person group still works cleanly
    repair_res = repo.leave_or_remove_member("g_mega", "u50", "u50", "Busy", now_iso="2026-12-18T12:00:00+00:00")
    assert repair_res["repaired"] is True
    assert repair_res["changedCount"] >= 1
