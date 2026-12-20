/**
 * Computes human-friendly exchange date countdown values from an ISO date or YYYY-MM-DD string.
 */
export function getExchangeCountdown(exchangeDateStr, nowMs = Date.now(), groupStatus = "OPEN") {
  if (groupStatus === "COMPLETED") {
    return {
      isValid: true,
      completed: true,
      isToday: false,
      passed: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      liveLabel: "Exchange Completed",
      shortBadge: "Completed",
      prettyBadge: "Exchange complete",
    };
  }

  if (!exchangeDateStr) {
    return {
      isValid: false,
      completed: false,
      isToday: false,
      passed: false,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      liveLabel: "",
      shortBadge: "",
      prettyBadge: "",
    };
  }

  const normalized = String(exchangeDateStr).includes("T")
    ? String(exchangeDateStr)
    : `${exchangeDateStr}T00:00:00`;
  const targetMs = new Date(normalized).getTime();
  if (Number.isNaN(targetMs)) {
    return {
      isValid: false,
      completed: false,
      isToday: false,
      passed: false,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      liveLabel: "",
      shortBadge: "",
      prettyBadge: "",
    };
  }

  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    const isToday = Math.abs(diffMs) < 24 * 60 * 60 * 1000;
    return {
      isValid: true,
      completed: false,
      isToday,
      passed: !isToday,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      liveLabel: isToday ? "Gift Exchange Day!" : "Exchange Date Passed",
      shortBadge: isToday ? "Today!" : "Event Ended",
      prettyBadge: isToday ? "Gift day today!" : "Exchange ended",
    };
  }

  const days = Math.floor(diffMs / 86_400_000);
  const hours = Math.floor((diffMs % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diffMs % 3_600_000) / 60_000);
  const seconds = Math.floor((diffMs % 60_000) / 1_000);

  const pad = (n) => String(n).padStart(2, "0");
  const liveLabel =
    days > 0
      ? `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`
      : `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;

  const shortBadge =
    days > 1 ? `${days} days left` : days === 1 ? "1 day left" : `${hours}h left`;

  const prettyBadge =
    days > 1
      ? `${days} days · ${hours}h ${minutes}m left`
      : days === 1
      ? `1 day · ${hours}h ${minutes}m left`
      : hours > 0
      ? `${hours}h ${minutes}m ${seconds}s left`
      : `${minutes}m ${seconds}s left`;

  return {
    isValid: true,
    completed: false,
    isToday: false,
    passed: false,
    days,
    hours,
    minutes,
    seconds,
    liveLabel,
    shortBadge,
    prettyBadge,
  };
}
