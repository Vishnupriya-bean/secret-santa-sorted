import { useEffect, useRef, useState } from "react";

function formatRelativeTime(iso) {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function NotificationBell({ userId, notifications = [], onOpen, onOpenGroup }) {
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(() => {
    try {
      return localStorage.getItem(`ss_notif_seen:${userId}`) || "";
    } catch {
      return "";
    }
  });
  const [clearedAt, setClearedAt] = useState(() => {
    try {
      return localStorage.getItem(`ss_notif_cleared:${userId}`) || "";
    } catch {
      return "";
    }
  });
  const [highlightBaseline, setHighlightBaseline] = useState(seenAt);
  const containerRef = useRef(null);

  useEffect(() => {
    try {
      const savedSeen = localStorage.getItem(`ss_notif_seen:${userId}`) || "";
      const savedCleared = localStorage.getItem(`ss_notif_cleared:${userId}`) || "";
      setSeenAt(savedSeen);
      setClearedAt(savedCleared);
      setHighlightBaseline(savedSeen);
    } catch {
      setSeenAt("");
      setClearedAt("");
      setHighlightBaseline("");
    }
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setHighlightBaseline(seenAt);
        setOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setHighlightBaseline(seenAt);
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, seenAt]);

  const visibleNotifications = notifications.filter(
    (n) => !clearedAt || String(n.createdAt || "") > clearedAt
  );

  const unreadCount = visibleNotifications.filter(
    (n) => !seenAt || String(n.createdAt || "") > seenAt
  ).length;

  const markAllRead = (items = visibleNotifications, clearPanel = false) => {
    const newest = items.reduce(
      (max, n) => (String(n.createdAt || "") > max ? String(n.createdAt || "") : max),
      seenAt
    );
    const resolved = newest || seenAt || new Date().toISOString();
    setSeenAt(resolved);
    try {
      localStorage.setItem(`ss_notif_seen:${userId}`, resolved);
    } catch {
      // Ignore storage failures
    }
    if (clearPanel) {
      const nextCleared = newest || clearedAt || new Date().toISOString();
      setClearedAt(nextCleared);
      setHighlightBaseline(resolved);
      try {
        localStorage.setItem(`ss_notif_cleared:${userId}`, nextCleared);
      } catch {
        // Ignore storage failures
      }
    }
  };

  useEffect(() => {
    if (!open || visibleNotifications.length === 0) return;
    const newest = visibleNotifications.reduce(
      (max, n) => (String(n.createdAt || "") > max ? String(n.createdAt || "") : max),
      seenAt
    );
    if (newest && newest !== seenAt) {
      setSeenAt(newest);
      try {
        localStorage.setItem(`ss_notif_seen:${userId}`, newest);
      } catch {
        // Ignore storage failures
      }
    }
  }, [open, visibleNotifications, seenAt, userId]);

  const handleToggle = () => {
    const nextOpen = !open;
    if (nextOpen) {
      setHighlightBaseline(seenAt);
      markAllRead(visibleNotifications, false);
      if (onOpen) {
        onOpen();
      }
    } else {
      setHighlightBaseline(seenAt);
    }
    setOpen(nextOpen);
  };

  const newInDropdownCount = visibleNotifications.filter(
    (n) => !highlightBaseline || String(n.createdAt || "") > highlightBaseline
  ).length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        title="Notifications"
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
        aria-expanded={open}
        className={`relative flex h-10 w-10 items-center justify-center rounded-full border transition ${
          open
            ? "border-[#0F3D2E] bg-[#0F3D2E] text-[#FCD34D] ring-4 ring-[#0F3D2E]/15"
            : "border-[#E5DEC9] bg-[#FBF8F2] text-[#0F3D2E] hover:border-[#0F3D2E] hover:bg-[#ECFDF5]"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>

        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border-2 border-white bg-[#9F1239] px-1 text-[10px] font-bold text-white shadow-xs">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-3 top-[4.25rem] z-40 overflow-hidden rounded-2xl border border-[#D8CEB8] bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2.5 sm:w-96 sm:max-w-[calc(100vw-2rem)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#EFE9DC] bg-[#FBF8F2] px-4 py-3">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#0F3D2E]">Notifications</h3>
              <p className="text-[11px] text-[#6B7D75]">
                {newInDropdownCount > 0
                  ? `${newInDropdownCount} new update${newInDropdownCount === 1 ? "" : "s"}`
                  : "Recent updates"}
              </p>
            </div>
            {visibleNotifications.length > 0 && (
              <button
                type="button"
                onClick={() => markAllRead(visibleNotifications, true)}
                className="shrink-0 text-xs font-semibold text-[#9F1239] hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[min(22rem,calc(100vh-7rem))] overflow-y-auto divide-y divide-[#F3EFE6]">
            {visibleNotifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-[#6B7D75]">
                No notifications yet. Activity from your Secret Santa groups will show up here.
              </div>
            ) : (
              visibleNotifications.map((n) => {
                const isUnread = !highlightBaseline || String(n.createdAt || "") > highlightBaseline;
                return (
                  <button
                    key={n.id || n.SK}
                    type="button"
                    onClick={() => {
                      markAllRead(visibleNotifications, false);
                      setHighlightBaseline(seenAt);
                      setOpen(false);
                      if (n.groupId && onOpenGroup) {
                        onOpenGroup(n.groupId);
                      }
                    }}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-[#FBF8F2] ${
                      isUnread ? "bg-[#FFFBEB]/60" : "bg-white"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        isUnread ? "bg-[#9F1239]" : "bg-[#D8CEB8]"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-bold uppercase tracking-wide text-[#0F3D2E]">
                          {n.groupName || "Group Update"}
                        </span>
                        <span className="shrink-0 text-[11px] text-[#6B7D75]">
                          {formatRelativeTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 break-words text-sm leading-snug text-[#172621] [overflow-wrap:anywhere]">
                        {n.message}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
