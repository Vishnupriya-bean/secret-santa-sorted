import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client.js";
import CountdownPill from "../components/CountdownPill.jsx";
import CreateExchangeWizard from "../components/CreateExchangeWizard.jsx";
import { getRoleBadgeClass, getRoleLabel } from "../utils/labels.js";

function formatExchangeDate(dateStr) {
  if (!dateStr) return "";
  const parsed = new Date(String(dateStr).includes("T") ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function HomePage({
  user,
  groups,
  wishlists,
  initialInviteCode = "",
  onNavigate,
  onOpenGroup,
  onRefresh,
}) {
  const [showWizard, setShowWizard] = useState(false);
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inviteInputRef = useRef(null);

  useEffect(() => {
    if (!groups?.some((g) => g.exchangeDate)) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [groups]);

  const focusJoinInput = () => {
    inviteInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    inviteInputRef.current?.focus();
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    const cleaned = inviteCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setSuccessMsg("");
      setErrorMsg("Please enter the full invite code shared by your host (for example, XMAS2026).");
      inviteInputRef.current?.focus();
      return;
    }
    if (busy) return;

    setBusy(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await apiRequest("/groups/join", {
        method: "POST",
        user,
        body: { inviteCode: cleaned },
      });
      setInviteCode("");
      setSuccessMsg(`Joined ${res.group.groupName || cleaned}! Opening group...`);
      await onRefresh();
      onOpenGroup(res.group.groupId);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (showWizard) {
    return (
      <CreateExchangeWizard
        user={user}
        onCancel={() => setShowWizard(false)}
        onCreatedGroup={async (gid) => {
          setShowWizard(false);
          await onRefresh();
          onOpenGroup(gid);
        }}
      />
    );
  }

  return (
    <div className="animate-page space-y-8 lg:space-y-10">
      {/* Cozy Editorial Hero */}
      <section className="overflow-hidden rounded-3xl border border-[#E5DEC9] bg-[#0F3D2E] text-[#FBF8F2] shadow-lg">
        <div className="grid items-stretch lg:grid-cols-12">
          {/* Left Hero Copy */}
          <div className="animate-fade-up flex flex-col justify-between p-8 sm:p-10 lg:col-span-7 lg:p-12">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[#FCD34D]/30 bg-white/5 px-3.5 py-1 text-xs font-semibold uppercase tracking-widest text-[#FCD34D]">
                <span>Welcome back, {user.name}</span>
              </div>

              <h1 className="mt-4 text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-4xl lg:text-[2.75rem]">
                Organize your Secret Santa without spoiling the surprise.
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#D1FAE5]/95 sm:text-lg">
                Start a gift exchange in 5 quick steps, share wishlists privately, keep certain pairs apart, and let
                everyone unwrap their match when you&apos;re ready.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => setShowWizard(true)}
                  className="rounded-xl bg-[#9F1239] px-6 py-3.5 text-sm font-semibold text-white shadow-md hover:-translate-y-0.5 hover:bg-[#881337] hover:shadow-lg"
                >
                  + Create Group
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("wishlists")}
                  className="rounded-xl border border-white/25 bg-white/10 px-6 py-3.5 text-sm font-semibold text-white hover:bg-white/20"
                >
                  My Wishlists ({wishlists.length})
                </button>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/15 pt-5 text-xs font-medium text-[#D1FAE5]/85 sm:text-sm">
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#FCD34D]" aria-hidden="true" />
                Private wishlists
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#FCD34D]" aria-hidden="true" />
                Smart pair exclusions
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#FCD34D]" aria-hidden="true" />
                Zero-spoiler match reveal
              </span>
            </div>
          </div>

          {/* Right Illustration + 3-Step Panel */}
          <div
            className="animate-fade-up flex flex-col justify-between border-t border-white/10 bg-[#0B2B20] lg:col-span-5 lg:border-l lg:border-t-0"
            style={{ animationDelay: "90ms" }}
          >
            <div className="relative overflow-hidden">
              <img
                src="/images/hero-exchange.jpg"
                alt="Christmas gift exchange flat-lay"
                className="h-52 w-full object-cover transition-transform duration-500 hover:scale-[1.02] sm:h-60 lg:h-64"
              />
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0B2B20] to-transparent"
                aria-hidden="true"
              />
            </div>

            <div className="flex-1 px-6 pb-7 pt-4 sm:px-8 sm:pb-8">
              <div className="flex items-center gap-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#FCD34D]">3 Simple Steps</p>
                <span className="h-px flex-1 bg-[#D4A338]/25" aria-hidden="true" />
              </div>

              <ol className="mt-4 space-y-4">
                <li className="flex items-start gap-3.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FCD34D] text-xs font-bold text-[#0B2B20] ring-2 ring-[#FCD34D]/25">
                    1
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">Create or Join a Group</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-[#D1FAE5]/90">
                      Set a gift budget and share the invite link or QR code.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FCD34D] text-xs font-bold text-[#0B2B20] ring-2 ring-[#FCD34D]/25">
                    2
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">Add Wishlists &amp; Rules</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-[#D1FAE5]/90">
                      Share gift ideas privately and keep chosen pairs apart.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FCD34D] text-xs font-bold text-[#0B2B20] ring-2 ring-[#FCD34D]/25">
                    3
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">Unwrap &amp; Track Gifts</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-[#D1FAE5]/90">
                      Pick names fairly and reveal only your assigned match.
                    </p>
                  </div>
                </li>
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* Main Action Workspace */}
      <div className="grid items-start gap-7 lg:grid-cols-12 lg:gap-8">
        {/* Join by Invite Code Card */}
        <section
          aria-label="Join with an invite code"
          className="animate-fade-up rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-xs sm:p-7 lg:col-span-4"
          style={{ animationDelay: "140ms" }}
        >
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
              <p className="text-xs font-semibold uppercase tracking-wider text-[#9F1239]">Have a Code?</p>
              <h2 className="mt-0.5 text-xl font-bold text-[#0F3D2E]">Join with an Invite Code</h2>
            </div>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-[#4A5D55]">
            Got an 8-letter code from a friend? Enter it below to step right into their gift exchange.
          </p>

          <form onSubmit={handleJoin} noValidate className="mt-5 space-y-3.5">
            <div>
              <label htmlFor="home-invite-code" className="sr-only">
                Invitation code
              </label>
              <input
                id="home-invite-code"
                ref={inviteInputRef}
                type="text"
                placeholder="e.g., XMAS2026"
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(e.target.value.toUpperCase());
                  if (errorMsg) setErrorMsg("");
                  if (successMsg) setSuccessMsg("");
                }}
                className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-3 text-sm font-semibold uppercase tracking-widest text-[#172621] transition placeholder:font-normal placeholder:tracking-normal placeholder:text-[#6B7D75] focus:border-[#0F3D2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/20"
                required
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-sm font-medium text-[#9F1239]"
              >
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-sm font-medium text-[#065F46]"
              >
                {successMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F3D2E] py-3 text-sm font-semibold text-white shadow-xs hover:bg-[#0B2B20] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {busy ? (
                <>
                  <span
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                    aria-hidden="true"
                  />
                  <span>Joining...</span>
                </>
              ) : (
                "Join Exchange"
              )}
            </button>
          </form>
        </section>

        {/* Active Gift Exchanges Card */}
        <section
          aria-label="Active gift exchanges"
          className="animate-fade-up rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-xs sm:p-7 lg:col-span-8"
          style={{ animationDelay: "180ms" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#B45309]">Your Groups</p>
              <h2 className="mt-0.5 text-xl font-bold text-[#0F3D2E] sm:text-2xl">Active Gift Exchanges</h2>
            </div>

            <div className="flex items-center gap-4">
              {groups.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowWizard(true)}
                  className="rounded-xl bg-[#9F1239] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#881337]"
                >
                  + New Group
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate("groups")}
                className="text-sm font-semibold text-[#9F1239] hover:underline"
              >
                View all ({groups.length}) →
              </button>
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-[#E5DEC9] bg-[#FBF8F2] px-6 py-10 text-center shadow-xs sm:px-8">
              <img
                src="/images/empty-parcel.jpg"
                alt="Cozy wrapped Christmas gift parcel"
                className="mx-auto h-28 w-28 rounded-3xl border border-[#E5DEC9] object-cover shadow-md sm:h-32 sm:w-32"
              />
              <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-[#B45309]">
                Ready for Gift Season
              </p>
              <h3 className="mt-1 text-xl font-bold text-[#0F3D2E] sm:text-2xl">
                Your holiday gift table is waiting
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#4A5D55]">
                Start your own exchange in minutes, or enter a friend&apos;s invite code to join their celebration.
              </p>

              <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setShowWizard(true)}
                  className="rounded-xl bg-[#9F1239] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#881337]"
                >
                  Create Exchange
                </button>
                <button
                  type="button"
                  onClick={focusJoinInput}
                  className="rounded-xl border border-[#0F3D2E] bg-white px-6 py-2.5 text-sm font-semibold text-[#0F3D2E] hover:bg-[#ECFDF5]"
                >
                  Join an Exchange
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {groups.slice(0, 4).map((g) => (
                <button
                  key={g.groupId}
                  type="button"
                  onClick={() => onOpenGroup(g.groupId)}
                  className="group flex flex-col justify-between rounded-2xl border border-[#E5DEC9] bg-[#FBF8F2] p-5 text-left transition duration-200 hover:-translate-y-0.5 hover:border-[#0F3D2E] hover:bg-white hover:shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        <span className="font-display min-w-0 break-words text-lg font-bold text-[#0F3D2E] [overflow-wrap:anywhere] group-hover:text-[#9F1239]">
                          {g.groupName || g.groupId}
                        </span>
                        <CountdownPill exchangeDate={g.exchangeDate} status={g.groupStatus || g.status} nowMs={nowMs} />
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${getRoleBadgeClass(g.role)}`}>
                        {getRoleLabel(g.role)}
                      </span>
                    </div>

                    <div className="mt-3 space-y-1.5 text-sm text-[#4A5D55]">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>
                          Code: <code className="font-bold text-[#9F1239]">{g.inviteCode}</code>
                        </span>
                        <span>
                          Budget: <strong className="font-semibold text-[#172621]">{g.currency || "INR"} {g.budget}</strong>
                        </span>
                      </div>
                      {g.exchangeDate && (
                        <p className="pt-0.5 text-xs font-medium text-[#6B7D75]">
                          Exchange: {formatExchangeDate(g.exchangeDate)}
                        </p>
                      )}
                    </div>
                  </div>

                  <p className="mt-4 text-sm font-semibold text-[#0F3D2E] group-hover:translate-x-0.5 transition-transform">
                    Open Group →
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
