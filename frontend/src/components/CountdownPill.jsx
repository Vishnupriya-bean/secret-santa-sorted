import { getExchangeCountdown } from "../utils/countdown.js";

/** Renders a warm, festive countdown badge beside a group card title. */
export default function CountdownPill({ exchangeDate, status, nowMs }) {
  const cd = getExchangeCountdown(exchangeDate, nowMs, status);
  if (!cd.isValid) return null;

  const toneClass = cd.completed
    ? "border-[#D8CEB8] bg-[#F3EFE6] text-[#4A5D55]"
    : cd.isToday
    ? "border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]"
    : cd.passed
    ? "border-[#E5DEC9] bg-[#FBF8F2] text-[#6B7D75]"
    : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]";

  return (
    <span
      data-testid="card-countdown"
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums shadow-2xs ${toneClass}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-3.5 w-3.5 shrink-0 opacity-85"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
      <span>{cd.prettyBadge}</span>
    </span>
  );
}
