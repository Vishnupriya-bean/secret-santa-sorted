"""Constraint-aware Secret Santa matching, impossibility diagnosis, and dropout repair."""

from __future__ import annotations

import random
from dataclasses import dataclass


class ImpossibleDrawError(ValueError):
    """Raised when no valid Secret Santa assignment exists, with a human-readable reason."""

    def __init__(self, reason: str, blocking_members: list[str] | None = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.blocking_members = blocking_members or []


@dataclass(frozen=True)
class BlockRule:
    """Directed exclusion from giver -> receiver with an explanation."""

    giver_id: str
    receiver_id: str
    reason: str = "Exclusion rule"


def _build_allowed_graph(
    member_ids: list[str],
    blocks: list[BlockRule],
    rng: random.Random,
) -> tuple[dict[str, list[str]], dict[tuple[str, str], list[str]]]:
    """Builds shuffled adjacency lists for allowed giver -> receiver edges."""
    reasons_by_edge: dict[tuple[str, str], list[str]] = {}
    blocked_edges: set[tuple[str, str]] = set()
    for b in blocks:
        edge = (b.giver_id, b.receiver_id)
        blocked_edges.add(edge)
        reasons_by_edge.setdefault(edge, []).append(b.reason)

    adj: dict[str, list[str]] = {}
    for g in member_ids:
        candidates = [
            r for r in member_ids
            if r != g and (g, r) not in blocked_edges
        ]
        rng.shuffle(candidates)
        adj[g] = candidates

    return adj, reasons_by_edge


def _explain_impossibility(
    member_ids: list[str],
    adj: dict[str, list[str]],
    reasons_by_edge: dict[tuple[str, str], list[str]],
    name_map: dict[str, str],
    failed_giver: str | None = None,
    reachable_givers: set[str] | None = None,
    reachable_receivers: set[str] | None = None,
) -> ImpossibleDrawError:
    """Produces a clear human-readable explanation of why no valid draw exists."""
    def label(uid: str) -> str:
        return name_map.get(uid, uid)

    if len(member_ids) < 2:
        return ImpossibleDrawError("At least 2 active participants are required for a Secret Santa draw.")

    # 1. Special case: 2-person group with a one-way or mutual block.
    if len(member_ids) == 2:
        a, b = member_ids[0], member_ids[1]
        reasons = reasons_by_edge.get((a, b), []) + reasons_by_edge.get((b, a), [])
        reason_note = f" ({'; '.join(dict.fromkeys(reasons))})" if reasons else ""
        return ImpossibleDrawError(
            f"Impossible assignment: with only 2 people ({label(a)} and {label(b)}), they must be matched with each other, which conflicts with a keep-apart rule{reason_note}. Remove the rule or invite another person.",
            blocking_members=[a, b],
        )

    # 2. Check any participant with 0 valid recipients.
    for g in member_ids:
        if not adj[g]:
            blocked_names = [label(r) for r in member_ids if r != g]
            return ImpossibleDrawError(
                f"{label(g)} cannot be assigned to anyone because every other participant ({', '.join(blocked_names)}) is blocked.",
                blocking_members=[g],
            )

    # 3. Check any participant with 0 valid Santas.
    in_degree = {r: 0 for r in member_ids}
    for g, targets in adj.items():
        for r in targets:
            in_degree[r] += 1

    for r, deg in in_degree.items():
        if deg == 0:
            blocked_by = [label(g) for g in member_ids if g != r]
            return ImpossibleDrawError(
                f"No one can be Secret Santa for {label(r)} because all other participants ({', '.join(blocked_by)}) are blocked from giving to them.",
                blocking_members=[r],
            )

    # 4. General Hall's condition witness from failed augmenting-path search.
    givers = sorted(reachable_givers or ([failed_giver] if failed_giver else member_ids))
    receivers = sorted(reachable_receivers or [])
    giver_labels = ", ".join(label(g) for g in givers)
    receiver_labels = ", ".join(label(r) for r in receivers) if receivers else "no available recipients"
    return ImpossibleDrawError(
        f"Impossible assignment: {len(givers)} participant(s) ({giver_labels}) can only give to {len(receivers)} allowed recipient(s) ({receiver_labels}) due to active exclusions.",
        blocking_members=givers,
    )


def _find_perfect_matching(
    givers: list[str],
    adj: dict[str, list[str]],
) -> tuple[dict[str, str] | None, str | None, set[str], set[str]]:
    """
    Iterative BFS augmenting-path bipartite matching (handles 100+ participants without
    hitting Python recursion limits). Returns (giver->receiver map, None, set(), set())
    on success, or (None, failed_giver, reachable_givers, reachable_receivers) on failure.
    """
    from collections import deque

    match_receiver_to_giver: dict[str, str] = {}
    ordered_givers = sorted(givers, key=lambda g: len(adj[g]))

    for start_g in ordered_givers:
        queue: deque[str] = deque([start_g])
        visited_g: set[str] = {start_g}
        visited_r: set[str] = set()
        parent_r: dict[str, str] = {}
        found_r: str | None = None

        while queue and found_r is None:
            g = queue.popleft()
            for r in adj[g]:
                if r in visited_r:
                    continue
                visited_r.add(r)
                parent_r[r] = g
                matched_g = match_receiver_to_giver.get(r)
                if matched_g is None:
                    found_r = r
                    break
                if matched_g not in visited_g:
                    visited_g.add(matched_g)
                    queue.append(matched_g)

        if found_r is None:
            return None, start_g, visited_g, visited_r

        # Flip edges along the augmenting path back to start_g
        cur_r: str | None = found_r
        while cur_r is not None:
            g = parent_r[cur_r]
            prev_r = next((rec for rec, gv in match_receiver_to_giver.items() if gv == g), None)
            match_receiver_to_giver[cur_r] = g
            if g == start_g:
                break
            cur_r = prev_r

    giver_to_receiver = {g: r for r, g in match_receiver_to_giver.items()}
    return giver_to_receiver, None, set(), set()


def generate_draw(
    member_ids: list[str],
    blocks: list[BlockRule],
    member_names: dict[str, str] | None = None,
    seed: int | None = None,
) -> dict[str, str]:
    """
    Generates a valid Secret Santa assignment (every member gives once and receives once,
    no self-assignment, no blocked pairs). Raises ImpossibleDrawError with a clear
    explanation if no valid draw exists.
    """
    unique_members = list(dict.fromkeys(member_ids))
    name_map = member_names or {}
    rng = random.Random(seed)

    if len(unique_members) < 2:
        raise ImpossibleDrawError("At least 2 active participants are required for a Secret Santa draw.")

    adj, reasons_by_edge = _build_allowed_graph(unique_members, blocks, rng)
    for g in unique_members:
        if not adj[g]:
            raise _explain_impossibility(unique_members, adj, reasons_by_edge, name_map)

    matching, failed_g, vis_g, vis_r = _find_perfect_matching(unique_members, adj)
    if matching is None:
        raise _explain_impossibility(
            unique_members,
            adj,
            reasons_by_edge,
            name_map,
            failed_giver=failed_g,
            reachable_givers=vis_g,
            reachable_receivers=vis_r,
        )

    return matching


def repair_dropout(
    dropped_id: str,
    current_assignments: dict[str, str],
    active_member_ids: list[str],
    blocks: list[BlockRule],
    seen_receivers_by_giver: dict[str, set[str]],
    max_wishlist_exposure: int = 2,
    member_names: dict[str, str] | None = None,
    seed: int | None = None,
) -> tuple[dict[str, str], list[str]]:
    """
    Repairs Secret Santa assignments when a participant drops out after the draw.

    Goals in strict priority order:
    1. Minimize the number of participants whose receiver changes (0 extra wishlist reveals).
    2. Never let any Santa see more than `max_wishlist_exposure` (default 2) wishlists.
    3. Respect all self/exclusion constraints; raise ImpossibleDrawError if impossible.

    Returns (updated_assignments, list_of_reassigned_giver_ids).
    """
    remaining = [m for m in dict.fromkeys(active_member_ids) if m != dropped_id]
    name_map = member_names or {}
    rng = random.Random(seed)

    if len(remaining) < 2:
        raise ImpossibleDrawError("Cannot repair draw: fewer than 2 active participants remain.")

    blocked_edges = {(b.giver_id, b.receiver_id) for b in blocks}

    def allowed(giver: str, receiver: str) -> bool:
        if giver == receiver or (giver, receiver) in blocked_edges:
            return False
        seen = seen_receivers_by_giver.get(giver, set())
        if receiver not in seen and len(seen) >= max_wishlist_exposure:
            return False
        return True

    # Find X -> dropped_id and dropped_id -> Y
    old_giver_of_dropped = next(
        (g for g, r in current_assignments.items() if r == dropped_id and g in remaining),
        None,
    )
    old_receiver_of_dropped = current_assignments.get(dropped_id)

    if old_giver_of_dropped is None or old_receiver_of_dropped is None or old_receiver_of_dropped not in remaining:
        # Fallback if state is partial: perform minimum-change constrained matching.
        return _minimum_change_repair(
            remaining, current_assignments, blocks, seen_receivers_by_giver,
            max_wishlist_exposure, name_map, rng
        )

    x = old_giver_of_dropped
    y = old_receiver_of_dropped

    base_remaining_map = {
        g: r for g, r in current_assignments.items()
        if g != dropped_id and r != dropped_id
    }

    # Priority 1: Single splice (X -> Y). Only 1 Santa sees a new wishlist.
    if allowed(x, y):
        updated = dict(base_remaining_map)
        updated[x] = y
        return updated, [x]

    # Priority 2: Double splice via another pair P -> Q: X -> Q and P -> Y.
    other_pairs = [(p, q) for p, q in base_remaining_map.items() if p != x]
    rng.shuffle(other_pairs)
    for p, q in other_pairs:
        if allowed(x, q) and allowed(p, y):
            updated = dict(base_remaining_map)
            updated[x] = q
            updated[p] = y
            return updated, [x, p]

    # Priority 3: Constrained matching preserving as many existing assignments as possible
    # while obeying the max_wishlist_exposure cap.
    return _minimum_change_repair(
        remaining, current_assignments, blocks, seen_receivers_by_giver,
        max_wishlist_exposure, name_map, rng
    )


def _minimum_change_repair(
    remaining: list[str],
    current_assignments: dict[str, str],
    blocks: list[BlockRule],
    seen_receivers_by_giver: dict[str, set[str]],
    max_wishlist_exposure: int,
    name_map: dict[str, str],
    rng: random.Random,
) -> tuple[dict[str, str], list[str]]:
    """Finds a valid matching on `remaining` respecting wishlist exposure limits."""
    blocked_edges = {(b.giver_id, b.receiver_id) for b in blocks}
    reasons_by_edge: dict[tuple[str, str], list[str]] = {}
    for b in blocks:
        reasons_by_edge.setdefault((b.giver_id, b.receiver_id), []).append(b.reason)

    adj: dict[str, list[str]] = {}
    for g in remaining:
        seen = seen_receivers_by_giver.get(g, set())
        current_r = current_assignments.get(g)
        candidates = []
        for r in remaining:
            if r == g or (g, r) in blocked_edges:
                continue
            if r not in seen and len(seen) >= max_wishlist_exposure:
                continue
            candidates.append(r)

        rng.shuffle(candidates)
        # Put existing receiver first so Kuhn's algorithm preserves existing pairs whenever possible.
        if current_r in candidates:
            candidates.remove(current_r)
            candidates.insert(0, current_r)
        adj[g] = candidates

    matching, failed_g, vis_g, vis_r = _find_perfect_matching(remaining, adj)
    if matching is None:
        base_err = _explain_impossibility(
            remaining, adj, reasons_by_edge, name_map,
            failed_giver=failed_g, reachable_givers=vis_g, reachable_receivers=vis_r,
        )
        raise ImpossibleDrawError(
            f"{base_err.reason} (Also enforces max {max_wishlist_exposure} wishlists seen per Santa.)",
            blocking_members=base_err.blocking_members,
        )

    changed = [g for g, r in matching.items() if current_assignments.get(g) != r]
    return matching, changed


def insert_late_joiner(
    new_member_id: str,
    current_assignments: dict[str, str],
    blocks: list[BlockRule],
    sent_giver_ids: set[str],
    seen_receivers_by_giver: dict[str, set[str]],
    max_wishlist_exposure: int = 2,
    seed: int | None = None,
) -> tuple[dict[str, str], list[str]]:
    """
    Inserts a late joiner N into an existing unsent pair A -> B so A -> N and N -> B,
    without disrupting anyone whose gift is already marked sent.
    """
    if new_member_id in current_assignments:
        raise ImpossibleDrawError("Participant is already assigned in this group.")

    blocked_edges = {(b.giver_id, b.receiver_id) for b in blocks}
    rng = random.Random(seed)
    candidates = list(current_assignments.items())
    rng.shuffle(candidates)

    for a, b in candidates:
        if a in sent_giver_ids:
            continue
        if (a, new_member_id) in blocked_edges or (new_member_id, b) in blocked_edges:
            continue
        seen_a = seen_receivers_by_giver.get(a, set())
        if new_member_id not in seen_a and len(seen_a) >= max_wishlist_exposure:
            continue

        updated = dict(current_assignments)
        updated[a] = new_member_id
        updated[new_member_id] = b
        return updated, [a, new_member_id]

    raise ImpossibleDrawError(
        "It is too late to join: no unsent compatible pair is available without breaking exclusions or wishlist limits."
    )
