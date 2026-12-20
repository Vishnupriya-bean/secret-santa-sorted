import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client.js";
import ImpossibleDrawModal from "../components/ImpossibleDrawModal.jsx";
import InviteShareBar from "../components/InviteShareBar.jsx";
import { CardSkeleton } from "../components/LoadingSkeleton.jsx";
import MatchRevealCard from "../components/MatchRevealCard.jsx";
import { getExchangeCountdown } from "../utils/countdown.js";
import { getDeliveryLabel, getRevealLabel, getRoleBadgeClass, getRoleLabel } from "../utils/labels.js";

function formatShortDate(dateStr) {
  if (!dateStr) return "—";
  const parsed = new Date(dateStr.includes("T") ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function DeliveryManifestCard({ manifest, group }) {
  if (!manifest) return null;
  return (
    <div className="rounded-2xl border border-[#E5DEC9] bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-[#0F3D2E]">Gift Delivery List</h3>
          <p className="mt-1 text-sm text-[#4A5D55]">
            Visible only to you as the non-participating Organizer for central gift collection and distribution.
          </p>
        </div>
        <span className="rounded-full border border-[#FCD34D] bg-[#FFFBEB] px-3 py-1 text-xs font-semibold text-[#92400E]">
          {manifest.length} gift{manifest.length === 1 ? "" : "s"} to coordinate
        </span>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[#E5DEC9] text-[#4A5D55]">
              <th className="py-2.5 pr-4">Gift ID</th>
              <th className="py-2.5 pr-4">From (Santa)</th>
              <th className="py-2.5 pr-4">To (Recipient)</th>
              <th className="py-2.5 pr-4">Give By</th>
              <th className="py-2.5 pr-4">Receive / Distribute</th>
              <th className="py-2.5 pr-4">Sent</th>
              <th className="py-2.5">Received</th>
            </tr>
          </thead>
          <tbody>
            {manifest.map((row) => (
              <tr key={row.parcelCode} className="border-b border-[#F3EFE6]">
                <td className="py-2.5 pr-4 font-mono font-semibold text-[#9F1239]">{row.parcelCode}</td>
                <td className="py-2.5 pr-4 font-medium text-[#172621]">{row.santaName}</td>
                <td className="py-2.5 pr-4 font-medium text-[#172621]">{row.receiverName}</td>
                <td className="py-2.5 pr-4 text-xs text-[#4A5D55]">{formatShortDate(row.sendByDate || group.sendByDate)}</td>
                <td className="py-2.5 pr-4 text-xs text-[#4A5D55]">{formatShortDate(row.exchangeDate || group.exchangeDate)}</td>
                <td className="py-2.5 pr-4">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.giftSent ? "bg-[#ECFDF5] text-[#065F46]" : "bg-[#F3EFE6] text-[#6B7D75]"}`}>
                    {row.giftSent ? "Yes" : "No"}
                  </span>
                </td>
                <td className="py-2.5">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.giftReceived ? "bg-[#ECFDF5] text-[#065F46]" : "bg-[#F3EFE6] text-[#6B7D75]"}`}>
                    {row.giftReceived ? "Yes" : "No"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function GroupRoomPage({ user, groupId, onBack, onLeftGroup, onActivity }) {
  const [view, setView] = useState(null);
  const [savedWishlists, setSavedWishlists] = useState([]);
  const [tab, setTab] = useState("overview");

  // Wishlist editor state
  const [itemName, setItemName] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemNotes, setItemNotes] = useState("");
  const [deliveryStreet, setDeliveryStreet] = useState("");

  // Block & Organizer controls state
  const [blockTarget, setBlockTarget] = useState("");
  const [openMenuUserId, setOpenMenuUserId] = useState(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const [trackingBusy, setTrackingBusy] = useState(false);
  const menuContainerRef = useRef(null);

  // Q&A reply drafts & edit state
  const [qaDrafts, setQaDrafts] = useState({});
  const [editingQa, setEditingQa] = useState({});

  const [impossibleWarning, setImpossibleWarning] = useState("");
  const [leavingBusy, setLeavingBusy] = useState(false);
  const [drawBusy, setDrawBusy] = useState(false);
  const [completeBusy, setCompleteBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const timerId = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timerId);
  }, []);

  const loadRoom = async () => {
    try {
      const [roomData, wlData] = await Promise.all([
        apiRequest(`/groups/${groupId}`, { user }),
        apiRequest("/wishlists", { user }),
      ]);
      setView(roomData);
      setSavedWishlists(wlData.wishlists || []);
      setErrorMsg("");
      if (roomData.group.status === "DRAWN" || roomData.group.status === "COMPLETED") {
        setTab((prev) => (prev === "overview" ? "match" : prev));
      }
      if (onActivity) onActivity();
    } catch (err) {
      setView(null);
      setErrorMsg(err.message);
    }
  };

  useEffect(() => {
    loadRoom();
  }, [groupId, user.userId]);

  useEffect(() => {
    if (!openMenuUserId) return;
    const onPointerDown = (e) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setOpenMenuUserId(null);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpenMenuUserId(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuUserId]);

  // Keep participant count & status fresh while waiting for friends to join
  useEffect(() => {
    if (!view || view.group?.status !== "OPEN") return;
    let active = true;
    const refreshQuietly = async () => {
      try {
        const roomData = await apiRequest(`/groups/${groupId}`, { user });
        if (active) setView(roomData);
      } catch {
        // Preserve existing view on transient polling error
      }
    };
    const intervalId = setInterval(refreshQuietly, 4000);
    window.addEventListener("focus", refreshQuietly);
    return () => {
      active = false;
      clearInterval(intervalId);
      window.removeEventListener("focus", refreshQuietly);
    };
  }, [groupId, user.userId, view?.group?.status]);

  if (!view) {
    return errorMsg ? (
      <div className="rounded-2xl border border-[#E5DEC9] bg-white p-8 text-center">
        <p className="text-base font-semibold text-[#9F1239]">{errorMsg}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 rounded-xl bg-[#0F3D2E] px-5 py-2.5 text-sm font-semibold text-white"
        >
          ← Back to My Groups
        </button>
      </div>
    ) : (
      <CardSkeleton />
    );
  }

  const {
    group,
    members,
    myMatch,
    myIncomingGift,
    myWishlist,
    questionsForMe,
    predefinedQuestions,
    visibleBlocks,
    events,
    distributionManifest,
  } = view;
  const activeMembers = members.filter((m) => m.status === "ACTIVE");
  const participatingMembers = activeMembers.filter(
    (m) => m.canParticipate !== false && m.role !== "ORGANIZER"
  );
  const otherActive = activeMembers.filter((m) => m.userId !== user.userId);
  const otherParticipants = participatingMembers.filter((m) => m.userId !== user.userId);
  const canParticipate = group.canParticipate !== false && group.myRole !== "ORGANIZER";
  const allowPersonalBlocks = group.allowPersonalBlocks !== false;
  const leaderTitle = group.myRole === "ORGANIZER" ? "Organizer" : "Host";

  // Merges items from a saved wishlist onto existing group wishlist items without removing anything already added.
  const handleAttachSavedWishlist = async (wl) => {
    setErrorMsg("");
    const existing = myWishlist || [];
    const existingKeys = new Set(
      existing.map((it) => (it.name || "").trim().toLowerCase())
    );
    const additions = (wl.items || []).filter(
      (it) => !existingKeys.has((it.name || "").trim().toLowerCase())
    );
    const mergedItems = [...existing, ...additions];

    try {
      await apiRequest(`/groups/${groupId}/wishlist`, {
        method: "PUT",
        user,
        body: { wishlistId: wl.wishlistId, items: mergedItems },
      });
      setToast(
        additions.length > 0
          ? `Added ${additions.length} item(s) from "${wl.title}" (existing items kept).`
          : `All items from "${wl.title}" are already in your group wishlist.`
      );
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleAddGroupWishlistItem = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    const nextItems = [
      ...(myWishlist || []),
      {
        name: itemName,
        estimatedPrice: itemPrice ? Number(itemPrice) : undefined,
        priority: "HIGH",
        notes: itemNotes,
      },
    ];
    try {
      await apiRequest(`/groups/${groupId}/wishlist`, {
        method: "PUT",
        user,
        body: {
          items: nextItems,
          deliveryAddress: deliveryStreet.trim() ? { street: deliveryStreet.trim() } : undefined,
        },
      });
      setItemName("");
      setItemPrice("");
      setItemNotes("");
      setToast("Added to your private wishlist.");
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleRemoveGroupWishlistItem = async (indexToRemove) => {
    setErrorMsg("");
    const remainingItems = (myWishlist || []).filter((_, idx) => idx !== indexToRemove);
    try {
      await apiRequest(`/groups/${groupId}/wishlist`, {
        method: "PUT",
        user,
        body: { items: remainingItems },
      });
      setToast("Removed item from your group wishlist.");
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleClearGroupWishlist = async () => {
    setErrorMsg("");
    try {
      await apiRequest(`/groups/${groupId}/wishlist`, {
        method: "PUT",
        user,
        body: { items: [] },
      });
      setToast("Cleared your group wishlist.");
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handlePersonalBlock = async (e) => {
    e.preventDefault();
    if (!blockTarget) return;
    setErrorMsg("");
    try {
      await apiRequest(`/groups/${groupId}/blocks`, {
        method: "POST",
        user,
        body: { targetUserId: blockTarget, blockType: "PERSONAL" },
      });
      setBlockTarget("");
      setToast("Saved keep-apart rule—neither of you will be matched together.");
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleRemoveBlock = async (blk) => {
    setErrorMsg("");
    try {
      await apiRequest(`/groups/${groupId}/blocks`, {
        method: "DELETE",
        user,
        body: {
          blockType: blk.blockType,
          giverUserId: blk.giverUserId,
          receiverUserId: blk.receiverUserId,
        },
      });
      setToast("Rule removed.");
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleRunDraw = async () => {
    if (drawBusy) return;
    setDrawBusy(true);
    setErrorMsg("");
    try {
      await apiRequest(`/groups/${groupId}/draw`, { method: "POST", user, body: {} });
      setToast("Matches assigned! Everyone can now unwrap their Secret Santa gift.");
      setTab("match");
      await loadRoom();
    } catch (err) {
      if (err.message.toLowerCase().includes("impossible") || err.message.toLowerCase().includes("blocked") || err.message.toLowerCase().includes("cannot be assigned")) {
        setImpossibleWarning(err.message);
      } else {
        setErrorMsg(err.message);
      }
    } finally {
      setDrawBusy(false);
    }
  };

  const handleRemoveMember = async (targetUserId) => {
    setErrorMsg("");
    try {
      const res = await apiRequest(`/groups/${groupId}/members/${targetUserId}`, {
        method: "DELETE",
        user,
        body: { reason: "Removed by host" },
      });
      setToast(
        res.repaired
          ? `Person removed and ${res.changedCount} match(es) updated automatically.`
          : "Person removed from group."
      );
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleTransferHost = async (targetUserId) => {
    if (!targetUserId || transferBusy) return;
    setOpenMenuUserId(null);
    setTransferBusy(true);
    setErrorMsg("");
    try {
      const res = await apiRequest(`/groups/${groupId}/transfer-host`, {
        method: "POST",
        user,
        body: { targetUserId },
      });
      setToast(`Host role transferred to ${res.hostName}. You are now a regular participant.`);
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setTransferBusy(false);
    }
  };

  const handleTrackingUpdate = async (patch) => {
    if (trackingBusy) return;
    setErrorMsg("");
    setView((prev) =>
      prev
        ? {
            ...prev,
            myMatch:
              prev.myMatch && "giftSent" in patch
                ? { ...prev.myMatch, giftSent: Boolean(patch.giftSent) }
                : prev.myMatch,
            myIncomingGift:
              prev.myIncomingGift && "giftReceived" in patch
                ? { ...prev.myIncomingGift, giftReceived: Boolean(patch.giftReceived) }
                : prev.myIncomingGift,
          }
        : prev
    );
    setTrackingBusy(true);
    try {
      await apiRequest(`/groups/${groupId}/tracking`, {
        method: "PUT",
        user,
        body: patch,
      });
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
      await loadRoom();
    } finally {
      setTrackingBusy(false);
    }
  };

  const handleLeaveGroup = async () => {
    setLeavingBusy(true);
    setErrorMsg("");
    try {
      const res = await apiRequest(`/groups/${groupId}/leave`, {
        method: "POST",
        user,
        body: {},
      });
      if (onLeftGroup) {
        onLeftGroup({
          groupId,
          groupName: res.groupName || group.groupName,
          repaired: Boolean(res.repaired),
        });
      } else {
        onBack();
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLeavingBusy(false);
    }
  };

  const activeStep = group.status === "OPEN" ? 1 : group.status === "COMPLETED" || group.receivedCount > 0 ? 3 : 2;
  const countdown = getExchangeCountdown(group.exchangeDate, nowMs, group.status);

  const handleCompleteExchange = async () => {
    setCompleteBusy(true);
    setErrorMsg("");
    setToast("");
    try {
      await apiRequest(`/groups/${groupId}/complete`, {
        method: "POST",
        user,
        body: {},
      });
      setToast("Exchange marked as completed! You can now export the group results.");
      await loadRoom();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setCompleteBusy(false);
    }
  };

  const handleExportResults = async (format) => {
    setExportBusy(true);
    setErrorMsg("");
    try {
      const data = await apiRequest(`/groups/${groupId}/export`, { user });
      const slug = (group.groupName || groupId)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const content = format === "csv" ? data.csv : JSON.stringify(data, null, 2);
      const mimeType = format === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8";
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${slug || "secret-santa"}-results.${format}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setToast(`Exported group results (${format.toUpperCase()}).`);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setExportBusy(false);
    }
  };

  return (
    <div className="animate-page space-y-8">
      {/* Header Summary Card */}
      <div className="rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onBack}
              className="text-sm font-semibold text-[#0F3D2E] hover:underline"
            >
              ← Back to My Groups
            </button>
            <h2 className="mt-2 break-words text-2xl font-bold text-[#0F3D2E] [overflow-wrap:anywhere] sm:text-3xl">{group.groupName}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {countdown.isValid && (
              <div
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm shadow-2xs ${
                  countdown.completed
                    ? "border-[#D8CEB8] bg-[#F3EFE6] text-[#4A5D55]"
                    : countdown.isToday
                    ? "border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]"
                    : countdown.passed
                    ? "border-[#E5DEC9] bg-[#FBF8F2] text-[#6B7D75]"
                    : "border-[#FDE68A] bg-gradient-to-r from-[#FFFBEB] to-[#FEF3C7]/60 text-[#92400E]"
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4 shrink-0 opacity-85"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
                {!countdown.completed && !countdown.isToday && !countdown.passed && (
                  <span className="text-xs font-medium opacity-80">Exchange in</span>
                )}
                <span
                  data-testid="exchange-countdown"
                  className="font-semibold tabular-nums"
                >
                  {countdown.liveLabel}
                </span>
              </div>
            )}

            {!group.isOrganizer && (
              <button
                type="button"
                disabled={group.leaveDeadlinePassed || leavingBusy}
                onClick={handleLeaveGroup}
                className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2 text-sm font-semibold text-[#9F1239] hover:bg-[#FFE4E6] disabled:opacity-40"
              >
                {group.leaveDeadlinePassed
                  ? "Too late to leave"
                  : leavingBusy
                    ? "Leaving..."
                    : "Leave Group"}
              </button>
            )}
          </div>
        </div>

        <div className="mt-4">
          <InviteShareBar groupName={group.groupName} inviteCode={group.inviteCode} />
        </div>

        {/* Styled Christmas Context Summary Tiles */}
        <div className="mt-6 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-start gap-3.5 rounded-2xl border border-[#E5DEC9] bg-gradient-to-br from-white to-[#FBF8F2] p-4 shadow-2xs transition hover:border-[#D8CEB8] hover:shadow-xs">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                <circle cx="7" cy="7" r="1.5" fill="currentColor" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7D75]">Gift Budget</p>
              <p className="font-display mt-0.5 text-lg font-bold text-[#0F3D2E]">
                {group.currency} {group.budget}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 rounded-2xl border border-[#E5DEC9] bg-gradient-to-br from-white to-[#FBF8F2] p-4 shadow-2xs transition hover:border-[#D8CEB8] hover:shadow-xs">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] text-[#0F3D2E]">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                <rect x="3" y="8" width="18" height="4" rx="1" />
                <path d="M12 8v13" />
                <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
                <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7D75]">Delivery Method</p>
              <p className="mt-0.5 text-sm font-bold leading-snug text-[#0F3D2E]">
                {getDeliveryLabel(group.deliveryMode)}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 rounded-2xl border border-[#E5DEC9] bg-gradient-to-br from-white to-[#FBF8F2] p-4 shadow-2xs transition hover:border-[#D8CEB8] hover:shadow-xs">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7D75]">Privacy Style</p>
              <p className="mt-0.5 text-sm font-bold leading-snug text-[#0F3D2E]">
                {getRevealLabel(group.revealMode)}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 rounded-2xl border border-[#E5DEC9] bg-gradient-to-br from-white to-[#FBF8F2] p-4 shadow-2xs transition hover:border-[#D8CEB8] hover:shadow-xs">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] text-[#0F3D2E]">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7D75]">Key Dates &amp; Progress</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-bold text-[#0F3D2E]">
                  {formatShortDate(group.exchangeDate)}
                </span>
                <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#065F46]">
                  {group.receivedCount}/{participatingMembers.length} received
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EFE9DC]">
                <div
                  className="h-full rounded-full bg-[#0F3D2E] transition-all duration-300"
                  style={{
                    width: `${
                      participatingMembers.length > 0
                        ? Math.min(100, Math.round((group.receivedCount / participatingMembers.length) * 100))
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Simple 3-Step Progress */}
        <div className="mt-5 grid grid-cols-3 gap-2.5 text-center text-xs sm:text-sm">
          {[
            { num: 1, label: "1. Join & Wishlists" },
            { num: 2, label: "2. Assign Matches" },
            { num: 3, label: "3. Exchange Gifts" },
          ].map((step) => {
            const isCurrent = activeStep === step.num;
            const isDone = activeStep > step.num;
            return (
              <div
                key={step.num}
                className={`rounded-xl border py-2.5 font-semibold transition ${
                  isCurrent
                    ? "border-[#0F3D2E] bg-[#0F3D2E] text-white shadow-2xs"
                    : isDone
                    ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                    : "border-[#EFE9DC] bg-[#FBF8F2] text-[#6B7D75]"
                }`}
              >
                {step.label}
              </div>
            );
          })}
        </div>
      </div>

      {toast && (
        <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm font-semibold text-[#065F46]">
          {toast}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm font-semibold text-[#9F1239]">
          {errorMsg}
        </div>
      )}

      {/* Clean Combined Tab Switcher: Match/Organizer Overview in tab 1, People & Host/Organizer in tab 2 */}
      <div className="flex flex-wrap gap-2.5">
        {[
          {
            id: "match",
            label: !canParticipate
              ? group.status === "DRAWN" || group.status === "COMPLETED"
                ? "Gift Delivery Schedule"
                : "Organizer Overview"
              : group.status === "DRAWN" || group.status === "COMPLETED"
              ? "My Match & Wishlist"
              : "Match, Wishlist & Rules",
          },
          {
            id: "group",
            label: group.isOrganizer
              ? `People (${activeMembers.length}) & ${leaderTitle}`
              : `People (${activeMembers.length})`,
          },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
              tab !== "group" && t.id === "match"
                ? "bg-[#0F3D2E] text-white"
                : tab === t.id
                ? "bg-[#0F3D2E] text-white"
                : "border border-[#E5DEC9] bg-white text-[#172621] hover:bg-[#F3EFE6]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* SECTION 1: Combined Match/Organizer Overview */}
      {tab !== "group" && (
        <div className="space-y-5">
          {/* Prominent Host/Organizer Draw Banner at the Top Before Matches Are Assigned */}
          {group.status === "OPEN" && group.isOrganizer && (
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#D8CEB8] bg-[#FFFDF8] p-5 shadow-xs sm:flex-row sm:items-center sm:p-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#B45309]">{leaderTitle} Control</p>
                <h3 className="mt-0.5 text-xl font-bold text-[#0F3D2E]">Ready to Assign Secret Santas?</h3>
                <p className="mt-1 text-sm text-[#4A5D55]">
                  {participatingMembers.length < 2
                    ? "At least 2 exchanging participants must join before you can assign Secret Santas."
                    : `All ${participatingMembers.length} participants are ready—click Assign Secret Santas to match everyone fairly.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setTab("group")}
                  className="rounded-xl border border-[#0F3D2E]/30 bg-[#ECFDF5] px-4 py-2.5 text-sm font-semibold text-[#0F3D2E] hover:bg-[#D1FAE5]"
                >
                  Participants ({participatingMembers.length})
                </button>
                <button
                  type="button"
                  disabled={drawBusy || participatingMembers.length < 2}
                  onClick={handleRunDraw}
                  className="rounded-xl bg-[#9F1239] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#881337] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {drawBusy ? "Assigning..." : "Assign Secret Santas"}
                </button>
              </div>
            </div>
          )}

          {!canParticipate ? (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[#E5DEC9] bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex rounded-full border border-[#FCD34D] bg-[#FFFBEB] px-3 py-0.5 text-xs font-semibold text-[#92400E]">
                      Central Organizer Role (Non-Participating)
                    </span>
                    <h3 className="mt-2 text-xl font-bold text-[#0F3D2E]">Central Gift Collection &amp; Distribution</h3>
                    <p className="mt-1 text-sm text-[#4A5D55]">
                      Because this group uses <strong>One Person Handles Delivery</strong>, you do not participate in
                      the draw and cannot hand off the Organizer role. Once matches are assigned, every Gift ID, Santa,
                      Recipient, and give/receive date appears below so you can distribute parcels smoothly.
                    </p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-3.5 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#6B7D75]">Participants Should Send By</p>
                    <p className="mt-1 font-bold text-[#0F3D2E]">{formatShortDate(group.sendByDate)}</p>
                  </div>
                  <div className="rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-3.5 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#6B7D75]">Distribute / Exchange Date</p>
                    <p className="mt-1 font-bold text-[#0F3D2E]">{formatShortDate(group.exchangeDate)}</p>
                  </div>
                </div>
              </div>
              {distributionManifest && <DeliveryManifestCard manifest={distributionManifest} group={group} />}
            </div>
          ) : (
            <>
              <MatchRevealCard
                key={user.userId}
                userId={user.userId}
                group={group}
                myMatch={myMatch}
                predefinedQuestions={predefinedQuestions}
                readOnly={group.status === "COMPLETED"}
                onToggleSent={(sent) => handleTrackingUpdate({ giftSent: sent })}
                onAskQuestion={async (questionKey) => {
                  await apiRequest(`/groups/${groupId}/qa`, { method: "POST", user, body: { questionKey } });
                  setToast("Anonymous question sent to your match.");
                  await loadRoom();
                }}
              />

              {(group.status === "DRAWN" || group.status === "COMPLETED") && (
                <div className="grid gap-5 md:grid-cols-2">
                  <div className="rounded-2xl border border-[#E5DEC9] bg-white p-6">
                    <h3 className="text-lg font-bold text-[#0F3D2E]">Gift Delivery Checkboxes</h3>
                    <p className="mt-1 text-sm text-[#4A5D55]">
                      {group.status === "COMPLETED"
                        ? "This exchange is completed and delivery statuses are locked."
                        : "Tick each box when you send your match's gift and when your own gift arrives. Your Secret Santa stays hidden."}
                    </p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <label
                        className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                          myMatch?.giftSent
                            ? "border-[#0F3D2E] bg-[#ECFDF5] text-[#065F46]"
                            : "border-[#E5DEC9] bg-[#FBF8F2] text-[#172621] hover:border-[#0F3D2E]"
                        } ${trackingBusy || group.status === "COMPLETED" ? "cursor-not-allowed opacity-65" : "cursor-pointer"}`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(myMatch?.giftSent)}
                          disabled={trackingBusy || group.status === "COMPLETED"}
                          onChange={(e) => handleTrackingUpdate({ giftSent: e.target.checked })}
                          className="h-4 w-4 rounded accent-[#0F3D2E]"
                        />
                        <span>Gift Sent</span>
                      </label>

                      <label
                        className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                          myIncomingGift?.giftReceived
                            ? "border-[#0F3D2E] bg-[#ECFDF5] text-[#065F46]"
                            : "border-[#E5DEC9] bg-[#FBF8F2] text-[#172621] hover:border-[#0F3D2E]"
                        } ${trackingBusy || group.status === "COMPLETED" ? "cursor-not-allowed opacity-65" : "cursor-pointer"}`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(myIncomingGift?.giftReceived)}
                          disabled={trackingBusy || group.status === "COMPLETED"}
                          onChange={(e) => handleTrackingUpdate({ giftReceived: e.target.checked })}
                          className="h-4 w-4 rounded accent-[#0F3D2E]"
                        />
                        <span>Gift Received</span>
                      </label>
                    </div>
                  </div>

              <div className="rounded-2xl border border-[#E5DEC9] bg-white p-6">
                <h3 className="text-lg font-bold text-[#0F3D2E]">Questions From Your Secret Santa</h3>
                {questionsForMe.length === 0 ? (
                  <p className="mt-1.5 text-sm text-[#6B7D75]">No questions from your Secret Santa yet.</p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {questionsForMe.map((q) => {
                      const answerCount =
                        typeof q.answerCount === "number"
                          ? q.answerCount
                          : q.status === "EDITED"
                          ? 2
                          : q.answer
                          ? 1
                          : 0;
                      const isEditing = Boolean(editingQa[q.questionKey]);
                      const isLocked = answerCount >= 2 || q.status === "EDITED";

                      return (
                        <div key={q.questionKey} className="rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-4 text-sm">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="font-semibold text-[#172621]">{q.questionText}</p>
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                                isLocked
                                  ? "bg-[#FEF3C7] text-[#92400E]"
                                  : answerCount === 1
                                  ? "bg-[#ECFDF5] text-[#065F46]"
                                  : "bg-[#F3EFE6] text-[#6B7D75]"
                              }`}
                            >
                              {isLocked ? "Edited" : answerCount === 1 ? "Answered" : "Waiting"}
                            </span>
                          </div>

                          {q.answer && !isEditing && (
                            <p className="mt-2 break-words font-medium text-[#0F3D2E] [overflow-wrap:anywhere]">Your reply: {q.answer}</p>
                          )}

                          {/* 1st time send OR 2nd time edit input */}
                          {(answerCount === 0 || (answerCount === 1 && isEditing)) && (
                            <div className="mt-2.5 flex flex-wrap gap-2">
                              <input
                                type="text"
                                placeholder="Type your reply..."
                                value={qaDrafts[q.questionKey] ?? (isEditing ? q.answer || "" : "")}
                                onChange={(e) => setQaDrafts({ ...qaDrafts, [q.questionKey]: e.target.value })}
                                className="min-w-0 flex-1 rounded-lg border border-[#D8CEB8] bg-white px-3 py-2 text-sm"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const ans = (qaDrafts[q.questionKey] ?? (isEditing ? q.answer || "" : "")).trim();
                                  if (!ans) return;
                                  try {
                                    await apiRequest(`/groups/${groupId}/qa`, {
                                      method: "PUT",
                                      user,
                                      body: { questionKey: q.questionKey, answer: ans },
                                    });
                                    setEditingQa((prev) => ({ ...prev, [q.questionKey]: false }));
                                    setToast(
                                      isEditing
                                        ? "Reply updated. Editing is now locked."
                                        : "Reply sent! You may edit this reply once if needed."
                                    );
                                    await loadRoom();
                                  } catch (err) {
                                    setErrorMsg(err.message);
                                  }
                                }}
                                className="rounded-lg bg-[#0F3D2E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B2B20]"
                              >
                                {isEditing ? "Save Edit" : "Send Reply"}
                              </button>
                              {isEditing && (
                                <button
                                  type="button"
                                  onClick={() => setEditingQa((prev) => ({ ...prev, [q.questionKey]: false }))}
                                  className="rounded-lg border border-[#D8CEB8] bg-white px-3 py-2 text-xs font-semibold text-[#4A5D55]"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          )}

                          {/* After 1st reply: allow editing once (2nd submit) */}
                          {answerCount === 1 && !isEditing && (
                            <div className="mt-2.5 flex items-center justify-between gap-2">
                              <span className="text-xs text-[#6B7D75]">You can edit your reply once.</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setQaDrafts((prev) => ({ ...prev, [q.questionKey]: q.answer || "" }));
                                  setEditingQa((prev) => ({ ...prev, [q.questionKey]: true }));
                                }}
                                className="rounded-lg border border-[#0F3D2E] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F3D2E] hover:bg-[#ECFDF5]"
                              >
                                Edit Reply
                              </button>
                            </div>
                          )}

                          {/* After 2nd submit (EDITED): 3rd edit disabled */}
                          {isLocked && (
                            <div className="mt-2.5 flex items-center justify-between gap-2">
                              <span className="text-xs text-[#6B7D75]">Final reply saved.</span>
                              <button
                                type="button"
                                disabled
                                className="cursor-not-allowed rounded-lg border border-[#E5DEC9] bg-[#F3EFE6] px-3.5 py-1.5 text-xs font-semibold text-[#6B7D75] opacity-70"
                              >
                                Edit Locked
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Wishlist & Personal Exclusion merged cleanly inside the same main tab */}
          <div className={allowPersonalBlocks ? "grid gap-5 md:grid-cols-2" : "grid gap-5"}>
            <div className="min-w-0 rounded-2xl border border-[#E5DEC9] bg-white p-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xl font-bold text-[#0F3D2E]">Your Private Wishlist</h3>
                <p className="mt-1 text-sm text-[#4A5D55]">Only your Secret Santa can view these gift ideas.</p>
              </div>
              {myWishlist && myWishlist.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearGroupWishlist}
                  className="shrink-0 rounded-lg border border-[#FECDD3] px-3 py-1.5 text-xs font-semibold text-[#9F1239] hover:bg-[#FFF1F2]"
                >
                  Clear All
                </button>
              )}
            </div>

            {savedWishlists.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#6B7D75]">
                  Add items from your saved wishlists (keeps existing items):
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {savedWishlists.map((w) => (
                    <button
                      key={w.wishlistId}
                      type="button"
                      onClick={() => handleAttachSavedWishlist(w)}
                      className="rounded-lg border border-[#D8CEB8] bg-[#FBF8F2] px-3 py-1.5 text-sm font-medium text-[#0F3D2E] hover:border-[#0F3D2E] hover:bg-[#ECFDF5]"
                    >
                      + Use &quot;{w.title}&quot;
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleAddGroupWishlistItem} className="mt-4 space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Gift idea (e.g., Warm Scarf)"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  className="col-span-2 min-w-0 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3.5 py-2.5 text-sm"
                  required
                />
                <input
                  type="number"
                  placeholder="Approx. price"
                  value={itemPrice}
                  onChange={(e) => setItemPrice(e.target.value)}
                  className="min-w-0 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3.5 py-2.5 text-sm"
                />
              </div>
              <input
                type="text"
                placeholder="Notes (size, favorite color, link)"
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3.5 py-2.5 text-sm"
              />
              {group.deliveryMode === "DIRECT_ADDRESS" && (
                <input
                  type="text"
                  placeholder="Your delivery address (shown only to your Santa)"
                  value={deliveryStreet}
                  onChange={(e) => setDeliveryStreet(e.target.value)}
                  className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3.5 py-2.5 text-sm"
                />
              )}
              <button
                type="submit"
                className="rounded-xl bg-[#0F3D2E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0B2B20]"
              >
                + Add Gift Idea
              </button>
            </form>

            <ul className="mt-4 space-y-2.5">
              {(myWishlist || []).map((item, idx) => (
                <li
                  key={item.itemId || idx}
                  className="flex items-start justify-between gap-3 rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-3.5 text-sm"
                >
                  <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                    <strong className="text-[#172621]">{item.name}</strong>
                    {item.estimatedPrice ? ` · ${group.currency} ${item.estimatedPrice}` : ""}
                    {item.notes ? <p className="mt-0.5 text-xs text-[#4A5D55]">{item.notes}</p> : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveGroupWishlistItem(idx)}
                    aria-label={`Remove ${item.name}`}
                    className="shrink-0 text-xs font-semibold text-[#9F1239] hover:underline"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {allowPersonalBlocks && (
          <div className="min-w-0 rounded-2xl border border-[#E5DEC9] bg-white p-6">
            <h3 className="text-xl font-bold text-[#0F3D2E]">Avoid Matching With Someone (Optional)</h3>
            <p className="mt-1 text-sm text-[#4A5D55]">
              You can keep apart from up to 1 person in this group. Neither of you will be matched with each other.
            </p>

            {group.status === "OPEN" && (
              <form onSubmit={handlePersonalBlock} className="mt-4 flex flex-wrap gap-2">
                <select
                  value={blockTarget}
                  onChange={(e) => setBlockTarget(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3.5 py-2.5 text-sm"
                >
                  <option value="">Choose someone...</option>
                  {otherParticipants.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="rounded-xl bg-[#9F1239] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#881337]"
                >
                  Keep Apart
                </button>
              </form>
            )}

            <div className="mt-4 space-y-2">
              {visibleBlocks
                .filter((b) => b.blockType === "PERSONAL")
                .map((b) => (
                  <div
                    key={`${b.giverUserId}-${b.receiverUserId}`}
                    className="flex items-center justify-between rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-sm"
                  >
                    <span>Won&apos;t match with: <strong>{b.targetName}</strong></span>
                    {group.status === "OPEN" && (
                      <button
                        type="button"
                        onClick={() => handleRemoveBlock(b)}
                        className="text-xs font-semibold text-[#9F1239] underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </div>
          )}
          </div>
            </>
          )}
        </div>
      )}

      {/* SECTION 3: People & Host */}
      {tab === "group" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#E5DEC9] bg-white p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold text-[#0F3D2E]">People in This Group</h3>
              {!group.isOrganizer && (
                <button
                  type="button"
                  disabled={group.leaveDeadlinePassed || leavingBusy}
                  onClick={handleLeaveGroup}
                  className="rounded-lg border border-[#FECDD3] px-3.5 py-2 text-xs font-semibold text-[#9F1239] hover:bg-[#FFF1F2] disabled:opacity-40"
                >
                  {group.leaveDeadlinePassed ? "Too late to leave" : "Leave Group"}
                </button>
              )}
            </div>

            <ul ref={menuContainerRef} className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {members.map((m) => {
                const canShowMenu = group.isOrganizer && m.status === "ACTIVE" && m.userId !== user.userId;
                const menuOpen = openMenuUserId === m.userId;
                return (
                  <li
                    key={m.userId}
                    className="relative flex items-center justify-between gap-3 rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] px-4 py-3 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="break-words font-bold text-[#172621] [overflow-wrap:anywhere]">{m.displayName}</span>
                      <span className={`ml-2 rounded-full px-2.5 py-0.5 text-xs font-semibold ${getRoleBadgeClass(m.role)}`}>
                        {getRoleLabel(m.role)}
                      </span>
                      {m.role === "ORGANIZER" && (
                        <span className="ml-2 text-xs text-[#6B7D75]">(Does not draw)</span>
                      )}
                      {m.leaveReason && <p className="mt-0.5 break-words text-xs text-[#6B7D75] [overflow-wrap:anywhere]">Left reason: {m.leaveReason}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#4A5D55]">
                        {m.status === "ACTIVE" ? "Joined" : m.status}
                      </span>
                      {group.isOrganizer && m.giftSent !== undefined && (
                        <span className="text-xs font-semibold text-[#0F3D2E]">
                          {m.giftSent ? "Sent ✓" : "Not sent yet"}
                        </span>
                      )}
                      {canShowMenu && (
                        <div className="relative">
                          <button
                            type="button"
                            aria-label={`More actions for ${m.displayName}`}
                            aria-expanded={menuOpen}
                            onClick={() => setOpenMenuUserId(menuOpen ? null : m.userId)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#4A5D55] transition hover:border-[#D8CEB8] hover:bg-white hover:text-[#0F3D2E]"
                          >
                            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                              <circle cx="12" cy="5" r="2" />
                              <circle cx="12" cy="12" r="2" />
                              <circle cx="12" cy="19" r="2" />
                            </svg>
                          </button>

                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 top-full z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-[#D8CEB8] bg-white py-1 shadow-lg"
                            >
                              {group.canTransferHost && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={transferBusy}
                                  onClick={() => handleTransferHost(m.userId)}
                                  className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-semibold text-[#0F3D2E] transition hover:bg-[#ECFDF5] disabled:opacity-50"
                                >
                                  Make Host
                                </button>
                              )}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  handleRemoveMember(m.userId);
                                }}
                                className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-semibold text-[#9F1239] transition hover:bg-[#FFF1F2]"
                              >
                                Remove Person
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {group.isOrganizer && !group.canTransferHost && (
              <p className="mt-3 text-xs text-[#6B7D75]">
                Central Organizer role cannot be shared or transferred. Use the 3-dot menu (⋮) next to any participant to remove them if needed.
              </p>
            )}
          </div>

          <DeliveryManifestCard manifest={distributionManifest} group={group} />

          {group.isOrganizer && (group.status === "DRAWN" || group.status === "COMPLETED") && (
            <div className="rounded-2xl border border-[#E5DEC9] bg-white p-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#B45309]">After the Event</p>
              <h3 className="mt-1 text-lg font-bold text-[#0F3D2E]">Export Group Results</h3>
              <p className="mt-1 text-sm text-[#4A5D55]">
                {group.revealMode === "FULLY_UNKNOWN"
                  ? "Exports Mystery nicknames, gift tags, and delivery tracking after the event ends."
                  : "Downloads the full gift summary (Secret Santas, recipients, tags, and dates) after the event ends."}
              </p>

              <div className="mt-4 flex flex-wrap gap-2.5">
                {group.canComplete && (
                  <button
                    type="button"
                    disabled={completeBusy}
                    onClick={handleCompleteExchange}
                    className="rounded-xl border border-[#0F3D2E] bg-white px-4 py-2 text-sm font-semibold text-[#0F3D2E] hover:bg-[#ECFDF5] disabled:opacity-50"
                  >
                    {completeBusy ? "Completing..." : "Mark Exchange Completed"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={exportBusy || !group.canExportResults}
                  onClick={() => handleExportResults("csv")}
                  className="rounded-xl bg-[#9F1239] px-4 py-2 text-sm font-semibold text-white hover:bg-[#881337] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  disabled={exportBusy || !group.canExportResults}
                  onClick={() => handleExportResults("json")}
                  className="rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-2 text-sm font-semibold text-[#172621] hover:bg-[#F3EFE6] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Export JSON
                </button>
              </div>

              {!group.canExportResults && (
                <p className="mt-2 text-xs text-[#6B7D75]">
                  Unlocks on {formatShortDate(group.exchangeDate)} or when you mark the exchange completed.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <ImpossibleDrawModal warningMessage={impossibleWarning} onClose={() => setImpossibleWarning("")} />
    </div>
  );
}
