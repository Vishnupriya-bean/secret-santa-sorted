"""End-to-end HTTP API integration & privacy boundary tests through local_server -> lambda_handler."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request

import pytest

from local_server import create_local_server


@pytest.fixture()
def api_url():
    server = create_local_server(host="127.0.0.1", port=0)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.shutdown()
        server.server_close()


def _user_headers(uid: str, name: str, email: str) -> dict[str, str]:
    return {
        "X-Dev-User-Id": uid,
        "X-Dev-Name": name,
        "X-Dev-Email": email,
    }


def _call(url: str, method: str = "GET", payload: dict | None = None, headers: dict | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Content-Type": "application/json", **(headers or {})},
    )
    try:
        with urllib.request.urlopen(req) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        return err.code, json.loads(raw) if raw else {}


def test_full_user_journey_and_privacy_boundaries(api_url: str):
    rahul = _user_headers("u-rahul", "Rahul", "rahul@example.com")
    ananya = _user_headers("u-ananya", "Ananya", "ananya@example.com")
    vikram = _user_headers("u-vikram", "Vikram", "vikram@example.com")
    meera = _user_headers("u-meera", "Meera", "meera@example.com")
    kabir = _user_headers("u-kabir", "Kabir", "kabir@example.com")
    stranger = _user_headers("u-stranger", "Stranger", "stranger@example.com")

    # 1. Wishlists & profile
    st, wl = _call(
        f"{api_url}/wishlists",
        "POST",
        {"title": "Cozy Reads", "items": [{"name": "Dune Hardcover", "estimatedPrice": 700, "priority": "HIGH"}]},
        ananya,
    )
    assert st == 201
    assert wl["wishlist"]["title"] == "Cozy Reads"

    # 2. Organizer creates group
    st, created = _call(
        f"{api_url}/groups",
        "POST",
        {
            "groupName": "Winter Hacks Friends",
            "budget": 1000,
            "currency": "INR",
            "deliveryMode": "IN_PERSON",
            "revealMode": "TRADITIONAL",
            "joinDeadline": "2099-12-20T18:00:00+05:30",
            "leaveDeadline": "2099-12-21T18:00:00+05:30",
            "sendByDate": "2020-01-01T00:00:00+00:00",  # Past date to verify reminder query too
            "exchangeDate": "2099-12-26T18:00:00+05:30",
        },
        rahul,
    )
    assert st == 201
    gid = created["group"]["groupId"]
    invite_code = created["group"]["inviteCode"]

    # 3. Friends join via invite code & attach wishlist
    for hdr in (ananya, vikram, meera, kabir):
        st, joined = _call(f"{api_url}/groups/join", "POST", {"inviteCode": invite_code}, hdr)
        assert st == 201
        assert joined["group"]["groupId"] == gid

    st, _ = _call(
        f"{api_url}/groups/{gid}/wishlist",
        "PUT",
        {"wishlistId": wl["wishlist"]["wishlistId"], "items": wl["wishlist"]["items"]},
        ananya,
    )
    assert st == 200

    # 4. Privacy: non-member cannot view group
    st, err = _call(f"{api_url}/groups/{gid}", "GET", headers=stranger)
    assert st == 403

    # 5. Exclusions & Impossible Draw Detection
    # Host cannot add organizer keep-apart rules between other players (403 Forbidden)
    st_org_blk, _ = _call(
        f"{api_url}/groups/{gid}/blocks",
        "POST",
        {"blockType": "ORGANIZER", "giverUserId": "u-ananya", "receiverUserId": "u-meera", "mutual": True},
        rahul,
    )
    assert st_org_blk == 403

    # Each player themselves can add up to 1 personal exclusion
    st, _ = _call(f"{api_url}/groups/{gid}/blocks", "POST", {"targetUserId": "u-vikram"}, ananya)
    assert st == 201
    st_second, _ = _call(f"{api_url}/groups/{gid}/blocks", "POST", {"targetUserId": "u-meera"}, ananya)
    assert st_second == 400

    # Impossible draw check via personal mutual block in a 2-person group
    _, two_grp = _call(
        f"{api_url}/groups",
        "POST",
        {
            "groupName": "Tiny 2P Pair",
            "budget": 500,
            "currency": "INR",
            "deliveryMode": "IN_PERSON",
            "revealMode": "TRADITIONAL",
            "joinDeadline": "2099-12-20T18:00:00+05:30",
            "leaveDeadline": "2099-12-21T18:00:00+05:30",
            "sendByDate": "2099-12-23T18:00:00+05:30",
            "exchangeDate": "2099-12-26T18:00:00+05:30",
        },
        rahul,
    )
    two_gid = two_grp["group"]["groupId"]
    _call(f"{api_url}/groups/join", "POST", {"inviteCode": two_grp["group"]["inviteCode"]}, ananya)
    assert _call(f"{api_url}/groups/{two_gid}/blocks", "POST", {"targetUserId": "u-rahul"}, ananya)[0] == 201

    st, chk_fail = _call(f"{api_url}/groups/{two_gid}/draw/check", "POST", {}, rahul)
    assert st == 200
    assert chk_fail["feasible"] is False

    st, draw_fail = _call(f"{api_url}/groups/{two_gid}/draw", "POST", {}, rahul)
    assert st == 409

    # Main 5-person group draw check passes & non-organizer cannot run draw
    st, chk_ok = _call(f"{api_url}/groups/{gid}/draw/check", "POST", {}, rahul)
    assert st == 200
    assert chk_ok["feasible"] is True

    # Non-organizer cannot run draw
    st, _ = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, ananya)
    assert st == 403

    # 6. Run draw & reject duplicate draw
    st, drawn = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, rahul)
    assert st == 200
    assert drawn["assignedCount"] == 5

    st, dup_draw = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, rahul)
    assert st == 400

    # 7. Privacy boundaries: each participant sees ONLY 1 unique receiver, organizer has NO manifest in IN_PERSON
    seen_recipients = set()
    for hdr, my_name in (
        (rahul, "Rahul"), (ananya, "Ananya"), (vikram, "Vikram"), (meera, "Meera"), (kabir, "Kabir")
    ):
        st, view = _call(f"{api_url}/groups/{gid}", "GET", headers=hdr)
        assert st == 200
        assert view["distributionManifest"] is None
        rec = view["myMatch"]["recipientLabel"]
        assert rec != my_name
        seen_recipients.add(rec)
    assert len(seen_recipients) == 5  # Every participant assigned uniquely (no duplicate receiver)

    # 8. Predefined Q&A (free text blocked) & Gift Sent / Received tracking
    st, _ = _call(f"{api_url}/groups/{gid}/qa", "POST", {"questionKey": "FREE_CHAT"}, vikram)
    assert st == 400

    st, _ = _call(f"{api_url}/groups/{gid}/qa", "POST", {"questionKey": "FAVORITE_COLOR"}, vikram)
    assert st == 201

    st, trk_sent = _call(f"{api_url}/groups/{gid}/tracking", "PUT", {"giftSent": True}, rahul)
    assert st == 200
    assert trk_sent["sent"]["giftSent"] is True

    st, trk_rec = _call(f"{api_url}/groups/{gid}/tracking", "PUT", {"giftReceived": True}, ananya)
    assert st == 200
    assert trk_rec["received"]["giftReceived"] is True
    assert "giverUserId" not in trk_rec["received"]  # Never leaks Santa identity!

    # 9. Sparse GSI2 reminder check catches unsent Santas for the organizer without leaking emails
    st, rem = _call(f"{api_url}/reminders/pending", "GET", headers=rahul)
    assert st == 200
    assert len(rem["reminders"]) == 1
    assert len(rem["reminders"][0]["unsentMembers"]) == 4
    assert all("email" not in m for m in rem["reminders"][0]["unsentMembers"])

    # Non-organizer member and stranger cannot access /reminders/pending
    st, _ = _call(f"{api_url}/reminders/pending", "GET", headers=ananya)
    assert st == 403
    st, _ = _call(f"{api_url}/groups/{gid}/reminders/pending", "GET", headers=ananya)
    assert st == 403

    # 10. Dropout repair + optional post-leave feedback form
    st, repaired = _call(f"{api_url}/groups/{gid}/leave", "POST", {}, meera)
    assert st == 200
    assert repaired["repaired"] is True
    assert repaired["changedCount"] >= 1

    st, empty_fb = _call(
        f"{api_url}/groups/{gid}/leave-feedback",
        "PUT",
        {"reason": "", "websiteFeedback": ""},
        meera,
    )
    assert st == 400

    st, saved_fb = _call(
        f"{api_url}/groups/{gid}/leave-feedback",
        "PUT",
        {"reason": "Traveling for holidays", "websiteFeedback": "Super easy to use!"},
        meera,
    )
    assert st == 200
    assert saved_fb["feedbackSaved"] is True
    assert saved_fb["member"]["feedbackSubmitted"] is True

    # 11. /me notifications list strips internal DB keys & keeps private member details out
    st, rahul_me = _call(f"{api_url}/me", "GET", headers=rahul)
    assert st == 200
    assert len(rahul_me["notifications"]) >= 2
    assert any("Ananya joined Winter Hacks Friends." in n["message"] for n in rahul_me["notifications"])
    assert all("PK" not in n and "SK" not in n and "targetUserId" not in n for n in rahul_me["notifications"])
    assert all("traveling" not in n["message"].lower() for n in rahul_me["notifications"])
    st, kabir_me = _call(f"{api_url}/me", "GET", headers=kabir)
    assert st == 200
    assert all(n["eventType"] != "JOINED" for n in kabir_me["notifications"])

    # Remaining 4 active members still form a valid permutation
    remaining_recs = set()
    for hdr, my_name in ((rahul, "Rahul"), (ananya, "Ananya"), (vikram, "Vikram"), (kabir, "Kabir")):
        st, view = _call(f"{api_url}/groups/{gid}", "GET", headers=hdr)
        assert st == 200
        rec = view["myMatch"]["recipientLabel"]
        assert rec != my_name and rec != "Meera"
        remaining_recs.add(rec)
    assert remaining_recs == {"Rahul", "Ananya", "Vikram", "Kabir"}


def test_central_organizer_manifest_and_fully_unknown_mode(api_url: str):
    org = _user_headers("u-org", "Org Lead", "org@example.com")
    p1 = _user_headers("u-p1", "Priya", "priya@example.com")
    p2 = _user_headers("u-p2", "Arjun", "arjun@example.com")

    st, created = _call(
        f"{api_url}/groups",
        "POST",
        {
            "groupName": "Mystery Central Hub",
            "budget": 1500,
            "currency": "INR",
            "deliveryMode": "CENTRAL_ORGANIZER",
            "revealMode": "FULLY_UNKNOWN",
            "centralOrganizerAddress": {"name": "Org Lead", "street": "Central Hall", "city": "Hyderabad"},
            "joinDeadline": "2099-12-20T18:00:00+05:30",
            "leaveDeadline": "2099-12-21T18:00:00+05:30",
            "sendByDate": "2099-12-23T18:00:00+05:30",
            "exchangeDate": "2099-12-26T18:00:00+05:30",
        },
        org,
    )
    assert st == 201
    gid = created["group"]["groupId"]
    code = created["group"]["inviteCode"]

    for hdr in (p1, p2):
        st, _ = _call(f"{api_url}/groups/join", "POST", {"inviteCode": code}, hdr)
        assert st == 201

    st, _ = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, org)
    assert st == 200

    st, org_view = _call(f"{api_url}/groups/{gid}", "GET", headers=org)
    assert st == 200
    assert org_view["group"]["myRole"] == "ORGANIZER"
    assert org_view["group"]["canParticipate"] is False
    assert org_view["group"]["canTransferHost"] is False
    assert org_view["myMatch"] is None
    assert len(org_view["distributionManifest"]) == 2
    assert all(
        "Org Lead" not in (row["santaName"], row["receiverName"])
        and row["parcelCode"].startswith("PKG-")
        and row["sendByDate"]
        and row["exchangeDate"]
        for row in org_view["distributionManifest"]
    )

    # Organizer cannot share/transfer their role
    st, err = _call(
        f"{api_url}/groups/{gid}/transfer-host",
        "POST",
        {"targetUserId": "u-p1"},
        org,
    )
    assert st == 403

    st, p1_view = _call(f"{api_url}/groups/{gid}", "GET", headers=p1)
    assert st == 200
    assert p1_view["group"]["myRole"] == "MEMBER"
    assert p1_view["group"]["canParticipate"] is True
    assert p1_view["distributionManifest"] is None
    assert p1_view["myMatch"]["recipientLabel"] not in ("Org Lead", "Priya", "Arjun")
    assert p1_view["myMatch"]["centralOrganizerAddress"]["street"] == "Central Hall"

    # Mystery mode (FULLY_UNKNOWN) must not emit or expose group notifications
    st, p1_me = _call(f"{api_url}/me", "GET", headers=p1)
    assert st == 200
    assert p1_me["notifications"] == []
    st, org_me = _call(f"{api_url}/me", "GET", headers=org)
    assert st == 200
    assert org_me["notifications"] == []


def test_leave_deadline_locks_self_leave_but_allows_organizer_remove(api_url: str):
    org = _user_headers("u-org2", "Organizer", "org2@example.com")
    m1 = _user_headers("u-m1", "Maya", "maya@example.com")
    m2 = _user_headers("u-m2", "Rohan", "rohan@example.com")
    m3 = _user_headers("u-m3", "Zoya", "zoya@example.com")

    st, created = _call(
        f"{api_url}/groups",
        "POST",
        {
            "groupName": "Locked Leave Group",
            "budget": 500,
            "currency": "INR",
            "deliveryMode": "IN_PERSON",
            "revealMode": "TRADITIONAL",
            "joinDeadline": "2099-12-20T18:00:00+05:30",
            "leaveDeadline": "2020-01-01T00:00:00+00:00",  # Already expired!
            "sendByDate": "2099-12-23T18:00:00+05:30",
            "exchangeDate": "2099-12-26T18:00:00+05:30",
        },
        org,
    )
    assert st == 201
    gid = created["group"]["groupId"]
    code = created["group"]["inviteCode"]

    for hdr in (m1, m2, m3):
        st, _ = _call(f"{api_url}/groups/join", "POST", {"inviteCode": code}, hdr)
        assert st == 201

    st, _ = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, org)
    assert st == 200

    # Self-leave blocked by expired leaveDeadline
    st, err = _call(f"{api_url}/groups/{gid}/leave", "POST", {"reason": "Busy"}, m1)
    assert st == 400
    assert "leave timer has expired" in err["error"]

    # Organizer can still remove and repair
    st, rem = _call(f"{api_url}/groups/{gid}/members/u-m1", "DELETE", {"reason": "Emergency"}, org)
    assert st == 200
    assert rem["repaired"] is True


def test_profile_editing_wishlist_delete_and_private_email_isolation(api_url: str):
    alice = _user_headers("u-alice", "Alice", "alice.secret@example.com")
    bob = _user_headers("u-bob", "Bob", "bob.secret@example.com")

    # 1. Profile create & edit (name, avatar, aboutMe)
    st, me = _call(f"{api_url}/me", "GET", headers=alice)
    assert st == 200
    assert me["profile"]["email"] == "alice.secret@example.com"

    st, updated = _call(
        f"{api_url}/me/profile",
        "PUT",
        {"name": "Alice W.", "avatar": "🦌", "aboutMe": "Love sci-fi books and hot cocoa."},
        alice,
    )
    assert st == 200
    assert updated["profile"]["name"] == "Alice W."
    assert updated["profile"]["avatar"] == "🦌"
    assert updated["profile"]["aboutMe"] == "Love sci-fi books and hot cocoa."
    assert updated["profile"]["email"] == "alice.secret@example.com"

    # 2. Wishlist create & delete
    st, wl = _call(f"{api_url}/wishlists", "POST", {"title": "Temp List", "items": [{"name": "Mug"}]}, alice)
    assert st == 201
    wid = wl["wishlist"]["wishlistId"]
    st, deleted = _call(f"{api_url}/wishlists/{wid}", "DELETE", headers=alice)
    assert st == 200 and deleted["deleted"] is True

    # 3. Private email/aboutMe never leaked in group member list to other participants
    st, grp = _call(
        f"{api_url}/groups",
        "POST",
        {
            "groupName": "Privacy Check",
            "budget": 500,
            "currency": "INR",
            "deliveryMode": "IN_PERSON",
            "revealMode": "TRADITIONAL",
            "joinDeadline": "2099-12-20T18:00:00+05:30",
            "leaveDeadline": "2099-12-21T18:00:00+05:30",
            "sendByDate": "2099-12-23T18:00:00+05:30",
            "exchangeDate": "2099-12-26T18:00:00+05:30",
        },
        alice,
    )
    assert st == 201
    gid = grp["group"]["groupId"]
    _call(f"{api_url}/groups/join", "POST", {"inviteCode": grp["group"]["inviteCode"]}, bob)

    st, bob_view = _call(f"{api_url}/groups/{gid}", "GET", headers=bob)
    assert st == 200
    for member in bob_view["members"]:
        assert "email" not in member
        assert "deliveryAddress" not in member
        assert "aboutMe" not in member

    # 4. After draw, only Alice's assigned Secret Santa (Bob) sees Alice's About Me inside myMatch
    st, drawn = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, alice)
    assert st == 200
    st, bob_drawn_view = _call(f"{api_url}/groups/{gid}", "GET", headers=bob)
    assert st == 200
    assert bob_drawn_view["myMatch"]["aboutMe"] == "Love sci-fi books and hot cocoa."
    for member in bob_drawn_view["members"]:
        assert "aboutMe" not in member


def test_host_role_transfer_and_participant_tracking(api_url: str):
    host = _user_headers("u-host1", "Neha", "neha@example.com")
    guest = _user_headers("u-guest1", "Kabir", "kabir@example.com")

    st, created = _call(
        f"{api_url}/groups",
        "POST",
        {
            "groupName": "Host Handoff Party",
            "budget": 800,
            "currency": "INR",
            "deliveryMode": "IN_PERSON",
            "revealMode": "TRADITIONAL",
            "joinDeadline": "2099-12-20T18:00:00+05:30",
            "leaveDeadline": "2099-12-21T18:00:00+05:30",
            "sendByDate": "2099-12-23T18:00:00+05:30",
            "exchangeDate": "2099-12-26T18:00:00+05:30",
        },
        host,
    )
    assert st == 201
    gid = created["group"]["groupId"]
    _call(f"{api_url}/groups/join", "POST", {"inviteCode": created["group"]["inviteCode"]}, guest)

    st, initial_host_view = _call(f"{api_url}/groups/{gid}", "GET", headers=host)
    assert st == 200
    assert initial_host_view["group"]["myRole"] == "HOST"
    assert initial_host_view["group"]["canParticipate"] is True
    assert initial_host_view["group"]["canTransferHost"] is True
    assert initial_host_view["distributionManifest"] is None

    # Transfer Host role to Kabir; Neha becomes a regular MEMBER
    st, transferred = _call(
        f"{api_url}/groups/{gid}/transfer-host",
        "POST",
        {"targetUserId": "u-guest1"},
        host,
    )
    assert st == 200
    assert transferred["hostUserId"] == "u-guest1"

    st, old_host_view = _call(f"{api_url}/groups/{gid}", "GET", headers=host)
    assert st == 200
    assert old_host_view["group"]["myRole"] == "MEMBER"
    assert old_host_view["group"]["isOrganizer"] is False
    assert old_host_view["group"]["canTransferHost"] is False

    # Old host can no longer run the draw; new host can
    st, _ = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, host)
    assert st == 403
    st, _ = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, guest)
    assert st == 200

    # Both Host (Kabir) and Member (Neha) participate and can tick giftSent & giftReceived
    for hdr in (host, guest):
        st, view = _call(f"{api_url}/groups/{gid}", "GET", headers=hdr)
        assert st == 200
        assert view["myMatch"] is not None
        assert view["distributionManifest"] is None  # Host cannot see other pairings or Gift IDs
        st, _ = _call(f"{api_url}/groups/{gid}/tracking", "PUT", {"giftSent": True, "giftReceived": True}, hdr)
        assert st == 200

    st, verified_guest = _call(f"{api_url}/groups/{gid}", "GET", headers=guest)
    assert verified_guest["myMatch"]["giftSent"] is True
    assert verified_guest["myIncomingGift"]["giftReceived"] is True


def test_disabling_personal_blocks_hides_and_blocks_personal_keep_apart(api_url: str):
    host = _user_headers("u-nopb1", "Tara", "tara@example.com")
    guest = _user_headers("u-nopb2", "Dev", "dev@example.com")

    st, created = _call(
        f"{api_url}/groups",
        "POST",
        {
            "groupName": "No Keep Apart Group",
            "budget": 500,
            "currency": "INR",
            "deliveryMode": "IN_PERSON",
            "revealMode": "TRADITIONAL",
            "allowPersonalBlocks": False,
            "joinDeadline": "2099-12-20T18:00:00+05:30",
            "leaveDeadline": "2099-12-21T18:00:00+05:30",
            "sendByDate": "2099-12-23T18:00:00+05:30",
            "exchangeDate": "2099-12-26T18:00:00+05:30",
        },
        host,
    )
    assert st == 201
    gid = created["group"]["groupId"]
    _call(f"{api_url}/groups/join", "POST", {"inviteCode": created["group"]["inviteCode"]}, guest)

    st, view = _call(f"{api_url}/groups/{gid}", "GET", headers=guest)
    assert st == 200
    assert view["group"]["allowPersonalBlocks"] is False
    assert view["group"]["maxPersonalBlocks"] == 0

    st, err = _call(
        f"{api_url}/groups/{gid}/blocks",
        "POST",
        {"blockType": "PERSONAL", "targetUserId": "u-nopb1"},
        guest,
    )
    assert st == 400
    assert "disabled" in err["error"].lower()


def test_password_authentication_min_six_chars_no_complexity_restrictions(api_url: str):
    # <6 chars rejected
    st, err = _call(
        f"{api_url}/auth/session",
        "POST",
        {"name": "Riya", "email": "riya@example.com", "password": "abc"},
        {"X-Dev-Anonymous": "1"},
    )
    assert st == 400
    assert "at least 6 characters" in err["error"]

    # Simple 6-letter lowercase password accepted (no uppercase/number required)
    st, reg = _call(
        f"{api_url}/auth/session",
        "POST",
        {"name": "Riya", "email": "riya@example.com", "password": "simple"},
        {"X-Dev-Anonymous": "1"},
    )
    assert st == 200
    assert reg["idToken"]
    assert "passwordHash" not in reg["profile"]

    # Someone else knowing Riya's email with wrong password is rejected (401)
    st, bad = _call(
        f"{api_url}/auth/session",
        "POST",
        {"name": "Impostor", "email": "riya@example.com", "password": "wrongpw"},
        {"X-Dev-Anonymous": "1"},
    )
    assert st == 401

    # Bearer token authenticates /me cleanly without exposing passwordHash
    st, me = _call(
        f"{api_url}/me",
        "GET",
        headers={"Authorization": f"Bearer {reg['idToken']}", "X-Dev-Anonymous": "1"},
    )
    assert st == 200
    assert me["profile"]["email"] == "riya@example.com"
    assert "passwordHash" not in me["profile"]


def test_reminders_authorization_cross_group_isolation_and_eventbridge_worker(api_url: str):
    import lambda_function

    host_a = _user_headers("u-ra-host", "HostA", "hosta@example.com")
    member_a = _user_headers("u-ra-mem", "MemberA", "membera.secret@example.com")
    host_b = _user_headers("u-rb-host", "HostB", "hostb@example.com")
    member_b = _user_headers("u-rb-mem", "MemberB", "memberb.secret@example.com")
    stranger = _user_headers("u-r-stranger", "Stranger", "stranger@example.com")

    def make_overdue_group(owner_hdr, peer_hdr, title: str) -> str:
        st, grp = _call(
            f"{api_url}/groups",
            "POST",
            {
                "groupName": title,
                "budget": 500,
                "currency": "INR",
                "deliveryMode": "IN_PERSON",
                "revealMode": "TRADITIONAL",
                "joinDeadline": "2099-12-20T18:00:00+05:30",
                "leaveDeadline": "2099-12-21T18:00:00+05:30",
                "sendByDate": "2020-01-01T00:00:00+00:00",
                "exchangeDate": "2099-12-26T18:00:00+05:30",
            },
            owner_hdr,
        )
        assert st == 201
        gid = grp["group"]["groupId"]
        _call(f"{api_url}/groups/join", "POST", {"inviteCode": grp["group"]["inviteCode"]}, peer_hdr)
        st, _ = _call(f"{api_url}/groups/{gid}/draw", "POST", {}, owner_hdr)
        assert st == 200
        return gid

    gid_a = make_overdue_group(host_a, member_a, "Group Alpha")
    gid_b = make_overdue_group(host_b, member_b, "Group Beta")

    # 1. Ordinary members & strangers cannot access reminders (403)
    for caller in (member_a, member_b, stranger):
        st, _ = _call(f"{api_url}/reminders/pending", "GET", headers=caller)
        assert st == 403
        st, _ = _call(f"{api_url}/groups/{gid_a}/reminders/pending", "GET", headers=caller)
        assert st == 403

    # 2. Cross-group isolation: Host A cannot request Group B reminders directly (403)
    st, _ = _call(f"{api_url}/reminders/pending?groupId={gid_b}", "GET", headers=host_a)
    assert st == 403
    st, _ = _call(f"{api_url}/groups/{gid_b}/reminders/pending", "GET", headers=host_a)
    assert st == 403

    # 3. Host A's /reminders/pending returns ONLY Group A and strips all emails
    st, res_a = _call(f"{api_url}/reminders/pending", "GET", headers=host_a)
    assert st == 200
    assert [r["groupId"] for r in res_a["reminders"]] == [gid_a]
    assert all("email" not in m for m in res_a["reminders"][0]["unsentMembers"])

    # 4. Authorized group-scoped endpoint returns Group B only for Host B without emails
    st, res_b = _call(f"{api_url}/groups/{gid_b}/reminders/pending", "GET", headers=host_b)
    assert st == 200
    assert len(res_b["reminders"]) == 1
    assert res_b["reminders"][0]["groupId"] == gid_b
    assert all("email" not in m for m in res_b["reminders"][0]["unsentMembers"])

    # 5. Internal scheduled EventBridge invocation processes all overdue groups internally
    scheduled_res = lambda_function.lambda_handler(
        {"source": "aws.events", "detail-type": "Scheduled Event"},
        context=None,
    )
    assert scheduled_res["status"] == "ok"
    assert scheduled_res["overdueGroups"] == 2
    all_emails = {
        m["email"]
        for r in scheduled_res["reminders"]
        for m in r["unsentMembers"]
    }
    assert "membera.secret@example.com" in all_emails and "memberb.secret@example.com" in all_emails


def test_cognito_jwt_authorizer_claims_and_production_local_auth_disabled(monkeypatch):
    import json
    import lambda_function
    from db import SecretSantaRepository
    from local_dynamo import InMemoryDynamoDB

    stub = InMemoryDynamoDB()
    repo = SecretSantaRepository(table_name="SecretSanta", dynamodb_resource=stub, dynamodb_client=stub)
    lambda_function.set_repo(repo)
    try:
        # Simulate AWS Lambda runtime environment
        monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "SecretSantaAPI")

        # 1. Local /auth/session must be disabled when running inside AWS Lambda
        disabled_res = lambda_function.lambda_handler(
            {
                "version": "2.0",
                "rawPath": "/auth/session",
                "requestContext": {"http": {"method": "POST", "path": "/auth/session"}},
                "body": json.dumps({"name": "Riya", "email": "riya@example.com", "password": "simple"}),
            }
        )
        assert disabled_res["statusCode"] == 404

        # 2. Unauthenticated request without Cognito authorizer claims is rejected (401)
        unauth_res = lambda_function.lambda_handler(
            {
                "version": "2.0",
                "rawPath": "/me",
                "requestContext": {"http": {"method": "GET", "path": "/me"}},
            }
        )
        assert unauth_res["statusCode"] == 401

        # 3. Request carrying API Gateway Cognito JWT authorizer claims succeeds cleanly
        cognito_res = lambda_function.lambda_handler(
            {
                "version": "2.0",
                "rawPath": "/me",
                "requestContext": {
                    "http": {"method": "GET", "path": "/me"},
                    "authorizer": {
                        "jwt": {
                            "claims": {
                                "sub": "9123a4b5-cognito-uuid-0001",
                                "email": "cognito.user@example.com",
                                "name": "Cognito User",
                            }
                        }
                    },
                },
            }
        )
        assert cognito_res["statusCode"] == 200
        payload = json.loads(cognito_res["body"])
        assert payload["profile"]["userId"] == "9123a4b5-cognito-uuid-0001"
        assert payload["profile"]["email"] == "cognito.user@example.com"
        assert "passwordHash" not in payload["profile"]
    finally:
        lambda_function.set_repo(None)
