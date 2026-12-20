import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client.js";
import CountdownPill from "../components/CountdownPill.jsx";
import CreateExchangeWizard from "../components/CreateExchangeWizard.jsx";
import { getRoleBadgeClass, getRoleLabel } from "../utils/labels.js";

export default function MyGroupsPage({ user, groups, onOpenGroup, onRefresh }) {
  const [creating, setCreating] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inviteInputRef = useRef(null);

  useEffect(() => {
    if (!groups?.some((g) => g.exchangeDate)) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [groups]);

  const handleJoin = async (e) => {
    e.preventDefault();
    const cleaned = inviteCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setErrorMsg("Please enter the full invite code shared by your host (for example, XMAS2026).");
      inviteInputRef.current?.focus();
      return;
    }
    if (joining) return;

    setJoining(true);
    setErrorMsg("");
    try {
      const res = await apiRequest("/groups/join", {
        method: "POST",
        user,
        body: { inviteCode: cleaned },
      });
      setInviteCode("");
      await onRefresh();
      onOpenGroup(res.group.groupId);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setJoining(false);
    }
  };

  const focusInviteInput = () => {
    inviteInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    inviteInputRef.current?.focus();
  };

  if (creating) {
    return (
      <CreateExchangeWizard
        user={user}
        onCancel={() => setCreating(false)}
        onCreatedGroup={async (gid) => {
          setCreating(false);
          await onRefresh();
          onOpenGroup(gid);
        }}
      />
    );
  }

  return (
    <div className="animate-page space-y-8">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5DEC9] pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#9F1239]">
            Holiday Gift Circles
          </p>
          <h1 className="mt-1.5 text-3xl font-bold text-[#0F3D2E] sm:text-4xl">
            Your Christmas Exchanges
          </h1>
          <p className="mt-2 text-base leading-relaxed text-[#4A5D55]">
            Open a group to share your private wishlist, pick 1 person to avoid if needed, and unwrap your Secret Santa
            match when everyone is ready.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreating(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#9F1239] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#881337]"
        >
          <span>+ New Exchange</span>
        </button>
      </div>

      {/* Connected Invitation Code Bar */}
      <section
        aria-label="Join with an invite code"
        className="rounded-3xl border border-[#E5DEC9] bg-white p-5 shadow-xs sm:p-6"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] text-[#9F1239]">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-6 w-6"
                aria-hidden="true"
              >
                <rect x="3" y="8" width="18" height="4" rx="1" />
                <path d="M12 8v13" />
                <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
                <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
              </svg>
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#0F3D2E] sm:text-[1.35rem]">
                Invited to a Christmas exchange?
              </h2>
              <p className="mt-0.5 text-sm text-[#4A5D55]">
                Enter the 8-letter code shared by your host to join their group right away.
              </p>
            </div>
          </div>

          <form onSubmit={handleJoin} noValidate className="w-full lg:w-auto lg:min-w-[400px]">
            <div className="flex items-stretch overflow-hidden rounded-2xl border border-[#D8CEB8] bg-[#FBF8F2] transition focus-within:border-[#0F3D2E] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0F3D2E]/20">
              <input
                ref={inviteInputRef}
                type="text"
                aria-label="Invitation code"
                placeholder="Enter invite code (e.g., XMAS2026)"
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(e.target.value.toUpperCase());
                  if (errorMsg) setErrorMsg("");
                }}
                className="min-w-0 flex-1 bg-transparent px-4 py-3 text-sm font-semibold uppercase tracking-widest text-[#172621] placeholder:font-normal placeholder:tracking-normal placeholder:text-[#6B7D75] focus:outline-none"
              />
              <button
                type="submit"
                disabled={joining}
                className="shrink-0 bg-[#0F3D2E] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0B2B20] disabled:opacity-55"
              >
                {joining ? "Joining..." : "Join Group"}
              </button>
            </div>
          </form>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-3.5 flex items-center gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-sm font-medium text-[#9F1239]"
          >
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Groups Grid or Elevated Empty State */}
      {groups.length === 0 ? (
        <section className="rounded-3xl border border-[#E5DEC9] bg-[#FBF8F2] px-6 py-12 text-center shadow-sm sm:px-10 sm:py-14">
          <div className="mx-auto max-w-lg">
            <img
              src="/images/empty-parcel.jpg"
              alt="Cozy wrapped Christmas parcel with pine sprig and golden tag"
              className="mx-auto h-32 w-32 rounded-3xl border border-[#E5DEC9] object-cover shadow-md sm:h-36 sm:w-36"
            />
            <p className="mt-5 text-xs font-semibold uppercase tracking-widest text-[#B45309]">
              Ready to Celebrate
            </p>
            <h2 className="mt-1.5 text-2xl font-bold text-[#0F3D2E] sm:text-3xl">
              Your holiday gift table is waiting
            </h2>
            <p className="mt-2.5 text-base leading-relaxed text-[#4A5D55]">
              You haven&apos;t joined an exchange yet. Host your own Secret Santa in a few guided steps, or enter a
              friend&apos;s invite code above.
            </p>

            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="rounded-xl bg-[#9F1239] px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#881337]"
              >
                Create Your First Exchange
              </button>
              <button
                type="button"
                onClick={focusInviteInput}
                className="rounded-xl border border-[#0F3D2E] bg-white px-6 py-3 text-sm font-semibold text-[#0F3D2E] hover:bg-[#ECFDF5]"
              >
                Join an Existing Exchange
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <button
              key={g.groupId}
              type="button"
              onClick={() => onOpenGroup(g.groupId)}
              className="group rounded-3xl border border-[#E5DEC9] bg-white p-6 text-left shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-[#0F3D2E] hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <h2 className="min-w-0 break-words text-xl font-bold text-[#0F3D2E] [overflow-wrap:anywhere] group-hover:text-[#9F1239]">
                    {g.groupName || g.groupId}
                  </h2>
                  <CountdownPill exchangeDate={g.exchangeDate} status={g.groupStatus || g.status} nowMs={nowMs} />
                </div>
                <span className={`shrink-0 rounded-full px-3 py-0.5 text-xs font-semibold ${getRoleBadgeClass(g.role)}`}>
                  {getRoleLabel(g.role)}
                </span>
              </div>
              <div className="mt-3 space-y-1 text-sm text-[#4A5D55]">
                <p>
                  Invite Code: <code className="font-bold text-[#9F1239]">{g.inviteCode}</code>
                </p>
                <p>
                  Budget: <span className="font-semibold text-[#172621]">{g.currency || "INR"} {g.budget}</span>
                </p>
              </div>
              <p className="mt-5 text-sm font-semibold text-[#0F3D2E]">Open Exchange →</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
