import { useEffect, useRef, useState } from "react";
import { getDeliveryLabel, getRevealLabel } from "../utils/labels.js";
import ConfettiBurst from "./ConfettiBurst.jsx";

export default function MatchRevealCard({
  userId,
  group,
  myMatch,
  predefinedQuestions,
  onToggleSent,
  onAskQuestion,
  readOnly = false,
}) {
  const seenAnimKey =
    myMatch && userId && group?.groupId
      ? `ss_gift_opened:${userId}:${group.groupId}:r${group.drawRound ?? 0}`
      : null;

  const hasPreviouslyOpened = () => {
    if (!seenAnimKey) return false;
    try {
      return localStorage.getItem(seenAnimKey) === "1";
    } catch {
      return false;
    }
  };

  const [stage, setStage] = useState(() => (hasPreviouslyOpened() ? "revealed" : "sealed")); // "sealed" | "opening" | "revealed"
  const [celebrating, setCelebrating] = useState(false);
  const [selectedQ, setSelectedQ] = useState(predefinedQuestions?.[0]?.key || "CLOTHING_SIZE");
  const [busy, setBusy] = useState(false);
  const timersRef = useRef([]);

  useEffect(() => {
    if (seenAnimKey && hasPreviouslyOpened()) {
      setStage("revealed");
    }
  }, [seenAnimKey]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  if (!myMatch) {
    return (
      <div className="rounded-3xl border border-dashed border-[#D8CEB8] bg-white/90 p-8 text-center">
        <img
          src="/images/empty-parcel.jpg"
          alt="Wrapped Christmas parcel"
          className="mx-auto h-24 w-24 rounded-2xl border border-[#E5DEC9] object-cover shadow-xs"
        />
        <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-[#B45309]">Waiting for Matches</p>
        <h3 className="mt-2 text-2xl font-bold text-[#0F3D2E]">Your Secret Match Isn&apos;t Drawn Yet</h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4A5D55]">
          Once everyone has joined and added their wishlist, the host will pick names and your sealed envelope will
          appear right here.
        </p>
      </div>
    );
  }

  const handleUnwrap = () => {
    if (stage !== "sealed") return;

    if (hasPreviouslyOpened()) {
      setStage("revealed");
      return;
    }

    if (seenAnimKey) {
      try {
        localStorage.setItem(seenAnimKey, "1");
      } catch {
        // Ignore storage errors.
      }
    }

    setStage("opening");
    const openTimer = setTimeout(() => {
      setStage("revealed");
      setCelebrating(true);
      const calmTimer = setTimeout(() => setCelebrating(false), 2800);
      timersRef.current.push(calmTimer);
    }, 2050);
    timersRef.current.push(openTimer);
  };

  const handleHideMatch = () => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
    setCelebrating(false);
    setStage("sealed");
  };

  if (stage !== "revealed") {
    const isOpening = stage === "opening";
    return (
      <div
        className={`relative overflow-hidden rounded-3xl border border-[#E5DEC9] bg-[#0F3D2E] px-6 py-10 text-center text-[#FBF8F2] shadow-xl sm:px-10 sm:py-12 ${
          isOpening ? "animate-stage-fade" : ""
        }`}
      >
        {/* Seamless 60fps Gift Box Hinge & Card Bloom Stage (zero static slideshows) */}
        <div className={`relative mx-auto max-w-[270px] pt-6 ${!isOpening ? "animate-parcel-float" : ""}`}>
          {/* Open Box Warm Candlelight Halo (fades in smoothly as lid hinges open) */}
          {isOpening && (
            <div
              aria-hidden="true"
              className="animate-warm-glow pointer-events-none absolute inset-x-4 top-8 h-40 rounded-full bg-[#FEF3C7]/25 blur-2xl"
            />
          )}

          {/* Sculpted Satin Bow & Tails Centered Above Box Lid */}
          <svg
            viewBox="0 0 160 88"
            aria-hidden="true"
            className="pointer-events-none relative z-30 mx-auto -mb-5 h-20 w-40 drop-shadow-md"
          >
            <defs>
              <linearGradient id="crimsonSilk" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#BE185D" />
                <stop offset="50%" stopColor="#9F1239" />
                <stop offset="100%" stopColor="#7F1D1D" />
              </linearGradient>
              <pattern id="goldDotsSatin" width="10" height="10" patternUnits="userSpaceOnUse">
                <rect width="10" height="10" fill="url(#crimsonSilk)" />
                <circle cx="3" cy="3" r="1.15" fill="#FDE68A" opacity="0.85" />
                <circle cx="8" cy="8" r="1.15" fill="#FCD34D" opacity="0.8" />
              </pattern>
            </defs>

            {/* Curved V-Notched Hanging Tails */}
            <path
              d="M75 56 L42 84 L55 78 L62 87 L82 59 Z"
              fill="url(#goldDotsSatin)"
              stroke="#6B0F26"
              strokeWidth="0.9"
              className={isOpening ? "animate-bow-tail-left" : ""}
            />
            <path
              d="M85 56 L118 84 L105 78 L98 87 L78 59 Z"
              fill="url(#goldDotsSatin)"
              stroke="#6B0F26"
              strokeWidth="0.9"
              className={isOpening ? "animate-bow-tail-right" : ""}
            />

            {/* Left & Right Bow Loops */}
            <g className={isOpening ? "animate-bow-loop-left" : ""}>
              <path
                d="M74 53 C46 58 20 50 18 32 C16 14 44 12 75 46 Z"
                fill="url(#goldDotsSatin)"
                stroke="#6B0F26"
                strokeWidth="1"
              />
              <path d="M70 50 C48 49 33 41 33 32 C33 25 48 27 72 47 Z" fill="#5B0A1F" opacity="0.4" />
            </g>
            <g className={isOpening ? "animate-bow-loop-right" : ""}>
              <path
                d="M86 53 C114 58 140 50 142 32 C144 14 116 12 85 46 Z"
                fill="url(#goldDotsSatin)"
                stroke="#6B0F26"
                strokeWidth="1"
              />
              <path d="M90 50 C112 49 127 41 127 32 C127 25 112 27 88 47 Z" fill="#5B0A1F" opacity="0.4" />
            </g>

            {/* Center Knot */}
            <rect
              x="71"
              y="42"
              width="18"
              height="18"
              rx="6"
              fill="url(#goldDotsSatin)"
              stroke="#FCD34D"
              strokeWidth="0.9"
              className={isOpening ? "animate-bow-knot" : ""}
            />
          </svg>

          {/* 3D Gift Box Body + Hinged Lid */}
          <div className="relative mx-auto w-full">
            {/* Overhanging Ivory Linen Lid (hinges smoothly back at 60fps) */}
            <div
              aria-hidden="true"
              className={`relative z-20 mx-[-10px] h-10 overflow-hidden rounded-xl border border-[#DFD5BE] bg-gradient-to-b from-[#FFFDF9] via-[#FAF3E3] to-[#EFE5CE] shadow-[0_8px_18px_-4px_rgba(0,0,0,0.35)] ${
                isOpening ? "animate-gift-lid-hinge" : ""
              }`}
            >
              <div
                className={`mx-auto h-full w-9 border-x border-[#D4A338]/70 ${
                  isOpening ? "animate-ribbon-peel-vertical" : ""
                }`}
                style={{
                  backgroundColor: "#9F1239",
                  backgroundImage: "radial-gradient(#FDE68A 1.1px, transparent 1.1px)",
                  backgroundSize: "10px 10px",
                }}
              />
              <div className="absolute inset-x-0 bottom-0 h-1 bg-[#D8CEB8]/70" />
            </div>

            {/* Box Base */}
            <div className="relative h-40 overflow-hidden rounded-b-2xl border-x border-b border-[#DFD5BE] bg-gradient-to-b from-[#EFE5CE] via-[#FAF4E8] to-[#EAE0CA] shadow-[0_22px_38px_-12px_rgba(0,0,0,0.5)] sm:h-44">
              {/* Lid Cast Shadow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 z-10 h-3 bg-gradient-to-b from-black/15 to-transparent"
              />

              {/* Crossed Ribbons Peeling Smoothly Outward */}
              <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
                <div
                  className={`absolute left-1/2 top-0 h-full w-9 border-x border-[#D4A338]/70 shadow-xs ${
                    isOpening ? "animate-ribbon-peel-vertical" : "-translate-x-1/2"
                  }`}
                  style={{
                    backgroundColor: "#9F1239",
                    backgroundImage: "radial-gradient(#FDE68A 1.1px, transparent 1.1px)",
                    backgroundSize: "10px 10px",
                  }}
                />
                <div
                  className={`absolute left-0 top-1/2 h-6 w-1/2 -translate-y-1/2 border-y border-[#D4A338]/70 shadow-xs ${
                    isOpening ? "animate-ribbon-peel-left" : ""
                  }`}
                  style={{
                    backgroundColor: "#9F1239",
                    backgroundImage: "radial-gradient(#FDE68A 1.1px, transparent 1.1px)",
                    backgroundSize: "10px 10px",
                  }}
                />
                <div
                  className={`absolute right-0 top-1/2 h-6 w-1/2 -translate-y-1/2 border-y border-[#D4A338]/70 shadow-xs ${
                    isOpening ? "animate-ribbon-peel-right" : ""
                  }`}
                  style={{
                    backgroundColor: "#9F1239",
                    backgroundImage: "radial-gradient(#FDE68A 1.1px, transparent 1.1px)",
                    backgroundSize: "10px 10px",
                  }}
                />

                {!isOpening && (
                  <div className="absolute bottom-3.5 right-3.5 rotate-[-3deg] rounded-lg border border-[#D8CEB8] bg-[#FFFDF8] px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-[#9F1239] shadow-xs">
                    For You ✦
                  </div>
                )}
              </div>

              {/* Rising Warm Cream Secret Card Blooming Smoothly Inside */}
              {isOpening && (
                <div className="animate-gift-card-bloom absolute inset-2.5 z-20 flex flex-col items-center justify-center rounded-xl border border-[#DFD5BE] bg-gradient-to-b from-[#FFFDF9] to-[#F7EFE0] px-4 py-3 text-center shadow-lg">
                  <span className="h-1 w-12 rounded-full bg-gradient-to-r from-[#0F3D2E] via-[#D4A338] to-[#9F1239]" />
                  <span className="mt-2.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#B45309]">
                    Gift Unwrapped
                  </span>
                  <span className="mt-1 font-display text-lg font-bold text-[#0F3D2E]">
                    Revealing Your Match...
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div
          className={`transition-all duration-500 ease-out ${
            isOpening ? "translate-y-1 opacity-60" : "opacity-100"
          }`}
        >
          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.22em] text-[#FCD34D]">
            {getRevealLabel(group.revealMode)} · Private Gift Box
          </p>
          <h3 className="mt-2 text-3xl font-bold">Your Secret Santa Match Is Ready</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#D1FAE5]/90">
            Keep it secret! Only you can see who is inside. Gift budget: {group.currency} {group.budget}.
          </p>

          <button
            type="button"
            disabled={isOpening}
            onClick={handleUnwrap}
            className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#9F1239] px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-[#881337] hover:shadow-md disabled:cursor-default disabled:opacity-80"
          >
            <span>{isOpening ? "Unwrapping Your Gift..." : "Tap to Unwrap Your Match"}</span>
          </button>
        </div>
      </div>
    );
  }

  const handleSentToggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onToggleSent(!myMatch.giftSent);
    } finally {
      setBusy(false);
    }
  };

  const handleAsk = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await onAskQuestion(selectedQ);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-unwrap relative overflow-hidden rounded-3xl border border-[#D8CEB8] bg-[#FBF8F2] shadow-xl">
      <ConfettiBurst active={celebrating} />

      {/* Deep Evergreen Christmas Hero Header with Gift & Pine Backdrop */}
      <div className="relative overflow-hidden bg-[#0F3D2E] text-[#FBF8F2]">
        <img
          src="/images/reveal-backdrop.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-left opacity-95"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0F3D2E]/75 via-[#0F3D2E]/85 to-[#0B2B20]/95 sm:bg-gradient-to-r sm:from-[#0F3D2E]/20 sm:via-[#0F3D2E]/88 sm:to-[#0B2B20]/95"
        />

        <div className="relative flex flex-wrap items-start justify-between gap-5 px-6 py-7 sm:py-8 sm:pl-52 sm:pr-8 md:pl-64">
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#FCD34D]/35 bg-[#0B2B20]/70 px-3.5 py-1 text-xs font-semibold uppercase tracking-widest text-[#FCD34D] backdrop-blur-xs">
              {group.revealMode === "FULLY_UNKNOWN"
                ? "Mystery Mode · Mystery Nickname"
                : "You Are Secret Santa For"}
            </span>

            <h3 className="font-display mt-3 break-words text-4xl font-bold tracking-tight text-white drop-shadow-xs [overflow-wrap:anywhere] sm:text-5xl">
              {myMatch.recipientLabel}
            </h3>

            <div className="mt-4 flex flex-wrap items-center gap-2.5 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-1.5 text-[#FBF8F2] backdrop-blur-xs">
                Budget: {group.currency} {group.budget}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#FCD34D]/35 bg-[#9F1239] px-3.5 py-1.5 text-white shadow-xs">
                Gift Tag: <code className="font-bold tracking-wider">{myMatch.parcelCode}</code>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleHideMatch}
              title="Hide your match from view"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <path d="M1 1l22 22" />
                <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
              </svg>
              <span>Hide Match</span>
            </button>

            <label
              className={`inline-flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-md transition ${
                readOnly ? "cursor-not-allowed opacity-70" : busy ? "cursor-wait opacity-60" : "cursor-pointer"
              } ${
                myMatch.giftSent
                  ? "border border-[#FCD34D]/60 bg-[#0B2B20] text-[#FCD34D] hover:bg-[#0F3D2E]"
                  : "bg-[#9F1239] text-white hover:bg-[#881337]"
              }`}
            >
              <input
                type="checkbox"
                checked={Boolean(myMatch.giftSent)}
                disabled={busy || readOnly}
                onChange={handleSentToggle}
                className="h-4 w-4 rounded border-white/40 accent-[#FCD34D]"
              />
              <span>{myMatch.giftSent ? "Gift Sent ✓" : "Gift Sent"}</span>
            </label>
          </div>
        </div>
      </div>

      {/* Warm Cream 2-Column Workspace Matching Website Identity */}
      <div className="relative grid gap-6 bg-[#FBF8F2] px-6 py-6 sm:px-8 sm:py-7 lg:grid-cols-5">
        <div className="min-w-0 space-y-5 lg:col-span-2">
          {/* Delivery Instructions */}
          <div className="rounded-2xl border border-[#E5DEC9] bg-white p-5 text-sm shadow-xs">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F3D2E] text-[#FCD34D] shadow-xs">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M1 3h15v13H1zM16 8h4l3 3v5h-7V8z" />
                  <circle cx="5.5" cy="18.5" r="2.5" />
                  <circle cx="18.5" cy="18.5" r="2.5" />
                </svg>
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B45309]">How to Deliver</p>
                <p className="font-display text-base font-bold text-[#0F3D2E]">
                  {getDeliveryLabel(group.deliveryMode)}
                </p>
              </div>
            </div>

            {group.deliveryMode === "DIRECT_ADDRESS" && (
              <p className="mt-3.5 break-words text-sm leading-relaxed text-[#4A5D55] [overflow-wrap:anywhere]">
                {myMatch.deliveryAddress
                  ? `${myMatch.deliveryAddress.street || ""}, ${myMatch.deliveryAddress.city || ""} ${myMatch.deliveryAddress.pincode || ""}`
                  : "Your recipient hasn't added a shipping address yet."}
              </p>
            )}
            {group.deliveryMode === "CENTRAL_ORGANIZER" && (
              <p className="mt-3.5 break-words text-sm leading-relaxed text-[#4A5D55] [overflow-wrap:anywhere]">
                Label your gift <strong className="text-[#9F1239]">{myMatch.parcelCode}</strong> and send it to:{" "}
                {myMatch.centralOrganizerAddress
                  ? `${myMatch.centralOrganizerAddress.name || "Host"}, ${myMatch.centralOrganizerAddress.street || ""}, ${myMatch.centralOrganizerAddress.city || ""}`
                  : "Check host drop-off details."}
              </p>
            )}
            {group.deliveryMode === "IN_PERSON" && (
              <p className="mt-3.5 text-sm leading-relaxed text-[#4A5D55]">
                Bring your wrapped gift labeled <strong className="text-[#9F1239]">{myMatch.parcelCode}</strong> when
                you meet on {new Date(group.exchangeDate).toLocaleDateString()}.
              </p>
            )}
          </div>

          {/* Anonymous Preset Questions */}
          <div className="rounded-2xl border border-[#E5DEC9] bg-white p-5 shadow-xs">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B45309] text-white shadow-xs">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </span>
              <div>
                <h4 className="font-display text-base font-bold text-[#0F3D2E]">Ask a Quick Question</h4>
                <p className="text-xs text-[#6B7D75]">Preset prompts keep your identity hidden.</p>
              </div>
            </div>

            <form onSubmit={handleAsk} className="mt-4 space-y-2.5">
              <select
                value={selectedQ}
                onChange={(e) => setSelectedQ(e.target.value)}
                className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3.5 py-2.5 text-sm text-[#172621] focus:border-[#0F3D2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/15"
              >
                {(predefinedQuestions || []).map((q) => (
                  <option key={q.key} value={q.key}>
                    {q.text}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#0F3D2E] px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-[#0B2B20] disabled:opacity-60"
              >
                {busy ? "Sending..." : "Send Question"}
              </button>
            </form>

            {myMatch.qa && myMatch.qa.length > 0 && (
              <div className="mt-4 space-y-2">
                {myMatch.qa.map((q) => (
                  <div key={q.questionKey} className="rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-3.5 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-[#172621]">{q.questionText}</p>
                      {q.status === "EDITED" && (
                        <span className="shrink-0 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#92400E]">
                          Edited
                        </span>
                      )}
                    </div>
                    <p className="mt-1 break-words font-medium text-[#0F3D2E] [overflow-wrap:anywhere]">
                      {q.answer ? `Reply: ${q.answer}` : "Waiting for their reply..."}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: About Your Match & Their Private Wishlist */}
        <div className="min-w-0 space-y-5 lg:col-span-3">
          <div className="rounded-2xl border border-[#E5DEC9] bg-white p-5 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B45309]">
              About Your Match · Hobbies &amp; Interests
            </p>
            {myMatch.aboutMe ? (
              <p className="mt-1.5 break-words text-sm leading-relaxed text-[#172621] [overflow-wrap:anywhere]">
                {myMatch.aboutMe}
              </p>
            ) : (
              <p className="mt-1.5 text-sm text-[#6B7D75]">
                They haven&apos;t added hobbies or interests in their profile yet.
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-[#E5DEC9] bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center gap-3 border-b border-[#EFE9DC] pb-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#9F1239] text-white shadow-xs">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                <rect x="3" y="8" width="18" height="4" rx="1" />
                <path d="M12 8v13" />
                <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
                <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
              </svg>
            </span>
            <div>
              <h4 className="font-display text-lg font-bold text-[#0F3D2E]">Their Private Wishlist</h4>
              <p className="text-xs text-[#6B7D75]">Shared only with you as their Secret Santa.</p>
            </div>
          </div>

          {!myMatch.wishlist || myMatch.wishlist.length === 0 ? (
            <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-[#D8CEB8] bg-[#FBF8F2] px-6 py-8 text-center">
              <img
                src="/images/empty-parcel.jpg"
                alt="Christmas gift parcel"
                className="h-20 w-20 rounded-2xl border border-[#E5DEC9] object-cover shadow-sm"
              />
              <p className="font-display mt-3.5 text-base font-bold text-[#0F3D2E]">No wishlist items yet</p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#5B6B63]">
                Use the quick question prompts on the left to ask about their favorite colors, sizes, or treats!
              </p>
            </div>
          ) : (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {myMatch.wishlist.map((item, idx) => (
                <li
                  key={item.itemId || idx}
                  className="rounded-2xl border border-[#E5DEC9] bg-[#FBF8F2] p-4 text-sm transition hover:border-[#0F3D2E]/40 hover:bg-white"
                >
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <span className="min-w-0 break-words font-semibold text-[#172621] [overflow-wrap:anywhere]">{item.name}</span>
                    {item.priority && (
                      <span className="shrink-0 rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-bold text-[#92400E]">
                        {item.priority}
                      </span>
                    )}
                  </div>
                  {item.estimatedPrice && (
                    <p className="mt-1.5 text-xs font-medium text-[#4A5D55]">
                      Approx. {group.currency} {item.estimatedPrice}
                    </p>
                  )}
                  {item.notes && <p className="mt-1 break-words text-xs text-[#6B7D75] [overflow-wrap:anywhere]">{item.notes}</p>}
                </li>
              ))}
            </ul>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
