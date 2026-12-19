"""Automated tests for DynamoDB scale (50/100/200), transaction limits, failure recovery, concurrency, and GSI2 cleanup."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from db import ConflictError, SecretSantaRepository
from local_dynamo import InMemoryDynamoDB
from matcher import BlockRule
from models import DeliveryMode, GroupStatus, MemberStatus, RevealMode, gsi2_reminder_pk, gsi2_reminder_sk, pk_group, sk_assign, sk_meta


def _create_group_with_members(
    repo: SecretSantaRepository,
    group_id: str,
    count: int,
    *,
    allow_late_join: bool = False,
    previous_group_id: str | None = None,
    year: int = 2026,
) -> list[str]:
    repo.create_group(
        organizer_user_id="member-001",
        organizer_name="Member 001",
        organizer_email="member001@example.com",
        group_name=f"Group {group_id}",
        budget=500,
        currency="INR",
        delivery_mode=DeliveryMode.IN_PERSON,
        reveal_mode=RevealMode.TRADITIONAL,
        join_deadline="2099-12-20T00:00:00+00:00",
        leave_deadline="2099-12-21T00:00:00+00:00",
        send_by_date="2026-12-22T00:00:00+00:00",
        exchange_date="2026-12-25T00:00:00+00:00",
        allow_late_join=allow_late_join,
        previous_group_id=previous_group_id,
        year=year,
        group_id=group_id,
    )
    ids = ["member-001"]
    for idx in range(2, count + 1):
        uid = f"member-{idx:03d}"
        repo.join_group(
            group_id,
            uid,
            f"Member {idx:03d}",
            f"member{idx:03d}@example.com",
            now_iso="2026-12-18T10:00:00+00:00",
        )
        ids.append(uid)
    return ids


@pytest.mark.parametrize("participant_count", [50, 100, 200])
def test_large_groups_draw_pagination_and_dropout_within_tx_limits(participant_count: int):
    # Force DynamoDB query pagination every 25 items and track every transaction batch size.
    stub = InMemoryDynamoDB(page_size=25)
    tx_sizes: list[int] = []
    real_tx = stub.transact_write_items

    def tracked_tx(TransactItems):
        tx_sizes.append(len(TransactItems))
        assert len(TransactItems) <= 100
        return real_tx(TransactItems)

    stub.transact_write_items = tracked_tx
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)

    gid = f"g-{participant_count}"
    _create_group_with_members(repo, gid, participant_count)

    draw_res = repo.run_draw(gid, "member-001", seed=participant_count)
    assert draw_res["status"] == "DRAWN"
    assert draw_res["assignedCount"] == participant_count
    assert max(tx_sizes) <= 100

    bundle = repo.get_group_bundle(gid)
    assert bundle["meta"]["status"] == GroupStatus.DRAWN
    assert len(bundle["assignments"]) == participant_count
    givers = {a["giverUserId"] for a in bundle["assignments"]}
    receivers = {a["receiverUserId"] for a in bundle["assignments"]}
    assert len(givers) == participant_count
    assert len(receivers) == participant_count
    assert all(a["giverUserId"] != a["receiverUserId"] for a in bundle["assignments"])

    # Drop out a participant post-draw and verify invariants hold cleanly.
    drop_id = f"member-{participant_count // 2:03d}"
    rep = repo.leave_or_remove_member(gid, "member-001", drop_id, "Busy", now_iso="2026-12-18T12:00:00+00:00")
    assert rep["repaired"] is True

    after = repo.get_group_bundle(gid)
    assert len(after["assignments"]) == participant_count - 1
    rem_givers = {a["giverUserId"] for a in after["assignments"]}
    rem_receivers = {a["receiverUserId"] for a in after["assignments"]}
    assert drop_id not in rem_givers
    assert drop_id not in rem_receivers
    assert len(rem_givers) == participant_count - 1
    assert len(rem_receivers) == participant_count - 1


def test_previous_group_over_hundred_participants_avoids_repeat_matches():
    stub = InMemoryDynamoDB(page_size=40)
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)

    _create_group_with_members(repo, "g_2025", 120, year=2025)
    repo.run_draw("g_2025", "member-001", seed=11)
    pairs_2025 = {
        (a["giverUserId"], a["receiverUserId"])
        for a in repo.get_group_bundle("g_2025")["assignments"]
    }
    assert len(pairs_2025) == 120

    # Linking 120 LAST_YEAR blocks exceeds 100 tx ops and must chunk cleanly.
    _create_group_with_members(repo, "g_2026", 120, previous_group_id="g_2025", year=2026)
    bundle_2026 = repo.get_group_bundle("g_2026")
    last_year_blocks = [b for b in bundle_2026["blocks"] if b["blockType"] == "LAST_YEAR"]
    assert len(last_year_blocks) == 120

    repo.run_draw("g_2026", "member-001", seed=22)
    pairs_2026 = {
        (a["giverUserId"], a["receiverUserId"])
        for a in repo.get_group_bundle("g_2026")["assignments"]
    }
    assert len(pairs_2026) == 120
    assert pairs_2025.isdisjoint(pairs_2026)


def test_failed_large_draw_rolls_back_drawing_lock_and_allows_retry():
    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    _create_group_with_members(repo, "g_fail_draw", 60)

    real_tx = stub.transact_write_items
    call_count = 0

    def fail_on_second_chunk(TransactItems):
        nonlocal call_count
        call_count += 1
        # Chunk #1 writes 48 pairs (96 ops); fail chunk #2!
        if call_count == 2:
            raise RuntimeError("Simulated DynamoDB ProvisionedThroughputExceededException")
        return real_tx(TransactItems)

    stub.transact_write_items = fail_on_second_chunk
    with pytest.raises(RuntimeError, match="Simulated DynamoDB"):
        repo.run_draw("g_fail_draw", "member-001", seed=5)

    # Restore healthy DynamoDB client and inspect group state.
    stub.transact_write_items = real_tx
    after_fail = repo.get_group_bundle("g_fail_draw")
    assert after_fail["meta"]["status"] == GroupStatus.OPEN
    assert "drawingStartedAt" not in after_fail["meta"]
    assert after_fail["assignments"] == []
    assert all(m.get("seenReceiverIds", []) == [] for m in after_fail["members"])

    # Subsequent retry must succeed without being stuck in DRAWING.
    retry = repo.run_draw("g_fail_draw", "member-001", seed=6)
    assert retry["status"] == GroupStatus.DRAWN
    assert retry["assignedCount"] == 60


def test_stale_drawing_lock_recovers_while_fresh_drawing_lock_blocks_concurrency():
    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    _create_group_with_members(repo, "g_lock", 5)

    # 1. Fresh DRAWING timestamp (< 60s old) rejects concurrent draw attempts cleanly.
    fresh_now = datetime.now(timezone.utc).isoformat()
    stub.update_item(
        Key={"PK": pk_group("g_lock"), "SK": sk_meta()},
        UpdateExpression="SET #status = :d, drawingStartedAt = :ts, version = version + :one",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={":d": str(GroupStatus.DRAWING), ":ts": fresh_now, ":one": 1},
    )
    with pytest.raises(ConflictError, match="currently in progress"):
        repo.run_draw("g_lock", "member-001", seed=3)

    # 2. Stale DRAWING timestamp (> 60s old) + orphaned partial ASSIGN recovers and completes draw.
    stale_time = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    stub.update_item(
        Key={"PK": pk_group("g_lock"), "SK": sk_meta()},
        UpdateExpression="SET #status = :d, drawingStartedAt = :ts, version = version + :one",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={":d": str(GroupStatus.DRAWING), ":ts": stale_time, ":one": 1},
    )
    stub.put_item(
        {
            "PK": pk_group("g_lock"),
            "SK": sk_assign("member-002"),
            "entityType": "ASSIGNMENT",
            "groupId": "g_lock",
            "giverUserId": "member-002",
            "receiverUserId": "member-003",
        }
    )

    res = repo.run_draw("g_lock", "member-001", seed=3)
    assert res["status"] == GroupStatus.DRAWN
    assert res["assignedCount"] == 5


def test_failed_large_dropout_repair_rolls_back_and_unique_event_keys():
    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    ids = _create_group_with_members(repo, "g_rep_fail", 45)
    repo.run_draw("g_rep_fail", "member-001", seed=12)

    bundle = repo.get_group_bundle("g_rep_fail")
    prior_assign_map = {a["giverUserId"]: dict(a) for a in bundle["assignments"]}
    prior_seen_map = {m["userId"]: list(m.get("seenReceiverIds", [])) for m in bundle["members"]}

    # Force a 40-giver change (> 32 givers => triggers chunked commit_dropout_repair).
    remaining = [uid for uid in ids if uid != "member-045"]
    shifted = {remaining[i]: remaining[(i + 1) % len(remaining)] for i in range(len(remaining))}
    changed_givers = list(remaining)
    new_seen = {g: [shifted[g]] for g in changed_givers}

    real_tx = stub.transact_write_items
    calls = 0

    def fail_on_chunk_two(TransactItems):
        nonlocal calls
        calls += 1
        # call 1 = tx_items header, call 2 = batch of 30 givers (90 ops), call 3 = final 14 givers!
        if calls == 3:
            raise RuntimeError("Simulated mid-repair DynamoDB error")
        return real_tx(TransactItems)

    stub.transact_write_items = fail_on_chunk_two
    with pytest.raises(RuntimeError, match="Simulated mid-repair"):
        repo.commit_dropout_repair(
            group_id="g_rep_fail",
            dropped_user_id="member-045",
            leave_reason="Dropped",
            updated_assignments=shifted,
            changed_givers=changed_givers,
            seen_by_giver=new_seen,
            expected_version=int(bundle["meta"]["version"]),
            new_draw_round=2,
            prior_assignments=prior_assign_map,
            prior_seen_by_giver=prior_seen_map,
        )

    stub.transact_write_items = real_tx
    restored = repo.get_group_bundle("g_rep_fail")
    assert restored["meta"]["drawRound"] == 1
    assert len(restored["assignments"]) == 45
    assert {a["giverUserId"]: a["receiverUserId"] for a in restored["assignments"]} == {
        g: a["receiverUserId"] for g, a in prior_assign_map.items()
    }
    dropped_member = next(m for m in restored["members"] if m["userId"] == "member-045")
    assert dropped_member["status"] == MemberStatus.ACTIVE

    # Now let the full 44-giver chunked repair succeed to prove sequential IDs `member-001`..`044` have zero SK collisions!
    repo.commit_dropout_repair(
        group_id="g_rep_fail",
        dropped_user_id="member-045",
        leave_reason="Dropped cleanly",
        updated_assignments=shifted,
        changed_givers=changed_givers,
        seen_by_giver=new_seen,
        expected_version=int(restored["meta"]["version"]),
        new_draw_round=2,
        prior_assignments=prior_assign_map,
        prior_seen_by_giver=prior_seen_map,
    )
    final_bundle = repo.get_group_bundle("g_rep_fail")
    assert len(final_bundle["assignments"]) == 44


def test_optimistic_locking_rejects_concurrent_draw_and_gsi2_cleanup():
    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    _create_group_with_members(repo, "g_conc", 3, allow_late_join=True)

    # First draw at expected_version=1 succeeds.
    repo.commit_draw(
        "g_conc",
        {"member-001": "member-002", "member-002": "member-003", "member-003": "member-001"},
        expected_version=1,
        send_by_date="2026-12-22T00:00:00+00:00",
    )
    # Competing organizer trying to commit with stale expected_version=1 is rejected cleanly.
    with pytest.raises(ConflictError):
        repo.commit_draw(
            "g_conc",
            {"member-001": "member-003", "member-003": "member-002", "member-002": "member-001"},
            expected_version=1,
            send_by_date="2026-12-22T00:00:00+00:00",
        )

    # Overdue reminder exists right after draw when past sendByDate.
    assert len(repo.get_pending_reminders(now_iso="2026-12-23T00:00:00+00:00")) == 1

    # When all 3 givers mark giftSent=True, GSI2PK/GSI2SK are removed automatically.
    for uid in ("member-001", "member-002", "member-003"):
        repo.mark_gift_sent("g_conc", uid, True)
    meta_all_sent = repo.get_group_bundle("g_conc")["meta"]
    assert "GSI2PK" not in meta_all_sent
    assert repo.get_pending_reminders(now_iso="2026-12-23T00:00:00+00:00") == []

    # Unchecking giftSent restores GSI2PK cleanly.
    repo.mark_gift_sent("g_conc", "member-002", False)
    assert "GSI2PK" in repo.get_group_bundle("g_conc")["meta"]
    assert len(repo.get_pending_reminders(now_iso="2026-12-23T00:00:00+00:00")) == 1

    # Marking group COMPLETED removes GSI2PK/GSI2SK and suppresses reminders even if stale GSI2 row exists.
    completed = repo.complete_group("g_conc", "member-001")
    assert completed["status"] == GroupStatus.COMPLETED
    assert "GSI2PK" not in repo.get_group_bundle("g_conc")["meta"]

    # Simulate an orphaned/stale GSI2 key left on a COMPLETED group: reminders must ignore it.
    stub.update_item(
        Key={"PK": pk_group("g_conc"), "SK": sk_meta()},
        UpdateExpression="SET GSI2PK = :g2pk, GSI2SK = :g2sk",
        ExpressionAttributeValues={
            ":g2pk": gsi2_reminder_pk(),
            ":g2sk": gsi2_reminder_sk("2026-12-22T00:00:00+00:00", "g_conc"),
        },
    )
    assert repo.get_pending_reminders(now_iso="2026-12-23T00:00:00+00:00") == []
    assert repo.get_pending_reminders_for_organizer("member-001", now_iso="2026-12-23T00:00:00+00:00") == []
