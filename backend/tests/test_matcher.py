"""Unit tests for Secret Santa matching, impossibility diagnosis, and dropout repair."""

import pytest

from matcher import (
    BlockRule,
    ImpossibleDrawError,
    generate_draw,
    insert_late_joiner,
    repair_dropout,
)


def _assert_valid_matching(members: list[str], assignments: dict[str, str], blocks: list[BlockRule]) -> None:
    blocked = {(b.giver_id, b.receiver_id) for b in blocks}
    assert set(assignments.keys()) == set(members)
    assert set(assignments.values()) == set(members)
    for giver, receiver in assignments.items():
        assert giver != receiver
        assert (giver, receiver) not in blocked


def test_valid_draw_no_self_or_duplicate_assignments():
    members = ["u1", "u2", "u3", "u4", "u5"]
    for seed in range(25):
        result = generate_draw(members, blocks=[], seed=seed)
        _assert_valid_matching(members, result, [])


def test_two_person_draw_without_blocks():
    result = generate_draw(["alice", "bob"], blocks=[], seed=1)
    assert result == {"alice": "bob", "bob": "alice"}


def test_blocks_and_last_year_exclusions_respected():
    members = ["a", "b", "c", "d", "e"]
    blocks = [
        BlockRule("a", "b", "Personal mutual block"),
        BlockRule("b", "a", "Personal mutual block"),
        BlockRule("c", "d", "Matched last year"),
        BlockRule("e", "a", "Organizer exclusion"),
    ]
    for seed in range(50):
        result = generate_draw(members, blocks=blocks, seed=seed)
        _assert_valid_matching(members, result, blocks)


def test_impossible_two_person_mutual_block_explains_reason():
    names = {"a": "Alice", "b": "Bob"}
    blocks = [
        BlockRule("a", "b", "Personal block"),
        BlockRule("b", "a", "Personal block"),
    ]
    with pytest.raises(ImpossibleDrawError) as exc_info:
        generate_draw(["a", "b"], blocks=blocks, member_names=names, seed=1)
    msg = exc_info.value.reason
    assert "Alice" in msg and "Bob" in msg


def test_impossible_zero_out_degree_explains_reason():
    names = {"a": "Alice", "b": "Bob", "c": "Charlie"}
    blocks = [
        BlockRule("a", "b", "Personal block"),
        BlockRule("a", "c", "Last year match"),
    ]
    with pytest.raises(ImpossibleDrawError) as exc_info:
        generate_draw(["a", "b", "c"], blocks=blocks, member_names=names, seed=1)
    assert "Alice" in exc_info.value.reason
    assert "cannot be assigned to anyone" in exc_info.value.reason


def test_impossible_hall_subset_explains_reason():
    # A and B can ONLY give to C -> Hall's condition violated (2 givers, 1 recipient).
    names = {"a": "Alice", "b": "Bob", "c": "Charlie", "d": "Diya"}
    blocks = [
        BlockRule("a", "b", "Block"),
        BlockRule("a", "d", "Block"),
        BlockRule("b", "a", "Block"),
        BlockRule("b", "d", "Block"),
    ]
    with pytest.raises(ImpossibleDrawError) as exc_info:
        generate_draw(["a", "b", "c", "d"], blocks=blocks, member_names=names, seed=1)
    assert "Impossible assignment" in exc_info.value.reason


def test_dropout_repair_single_splice_minimizes_changes():
    current = {"a": "b", "b": "c", "c": "d", "d": "a"}
    seen = {g: {r} for g, r in current.items()}
    updated, changed = repair_dropout(
        dropped_id="d",
        current_assignments=current,
        active_member_ids=["a", "b", "c", "d"],
        blocks=[],
        seen_receivers_by_giver=seen,
        max_wishlist_exposure=2,
        seed=1,
    )
    assert updated == {"a": "b", "b": "c", "c": "a"}
    assert changed == ["c"]


def test_dropout_repair_double_splice_when_direct_blocked():
    # C -> D -> A, but C is blocked from giving to A, so another pair B -> E helps: C -> E, B -> A
    current = {"a": "b", "b": "e", "e": "c", "c": "d", "d": "a"}
    seen = {g: {r} for g, r in current.items()}
    blocks = [BlockRule("c", "a", "Personal block")]
    updated, changed = repair_dropout(
        dropped_id="d",
        current_assignments=current,
        active_member_ids=["a", "b", "c", "d", "e"],
        blocks=blocks,
        seen_receivers_by_giver=seen,
        max_wishlist_exposure=2,
        seed=1,
    )
    _assert_valid_matching(["a", "b", "c", "e"], updated, blocks)
    assert len(changed) == 2
    assert updated["c"] != "a"


def test_dropout_repair_enforces_max_two_wishlists_seen():
    # Suppose C already saw 2 wishlists (x_prev and d). When D drops, C CANNOT take a 3rd new receiver!
    current = {"a": "b", "b": "e", "e": "c", "c": "d", "d": "a"}
    seen = {
        "a": {"b"},
        "b": {"e"},
        "e": {"c"},
        "c": {"x_prev", "d"},  # Already saw 2 wishlists!
        "d": {"a"},
    }
    with pytest.raises(ImpossibleDrawError) as exc_info:
        repair_dropout(
            dropped_id="d",
            current_assignments=current,
            active_member_ids=["a", "b", "c", "d", "e"],
            blocks=[],
            seen_receivers_by_giver=seen,
            max_wishlist_exposure=2,
            seed=1,
        )
    assert "max 2 wishlists" in exc_info.value.reason


def test_late_joiner_inserts_into_unsent_pair():
    current = {"a": "b", "b": "c", "c": "a"}
    seen = {g: {r} for g, r in current.items()}
    updated, changed = insert_late_joiner(
        new_member_id="n",
        current_assignments=current,
        blocks=[],
        sent_giver_ids={"a", "b"},
        seen_receivers_by_giver=seen,
        seed=1,
    )
    assert updated["c"] == "n"
    assert updated["n"] == "a"
    assert updated["a"] == "b"
    assert updated["b"] == "c"
    assert set(changed) == {"c", "n"}


def test_late_joiner_rejected_when_all_gifts_already_sent():
    current = {"a": "b", "b": "c", "c": "a"}
    seen = {g: {r} for g, r in current.items()}
    with pytest.raises(ImpossibleDrawError):
        insert_late_joiner(
            new_member_id="n",
            current_assignments=current,
            blocks=[],
            sent_giver_ids={"a", "b", "c"},
            seen_receivers_by_giver=seen,
        )
