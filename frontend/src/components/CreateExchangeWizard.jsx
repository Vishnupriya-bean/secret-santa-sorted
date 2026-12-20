import { useState } from "react";
import { apiRequest } from "../api/client.js";
import { DELIVERY_MODES, REVEAL_MODES } from "../utils/labels.js";
import InviteShareBar from "./InviteShareBar.jsx";

const BUDGET_PRESETS = [500, 1000, 1500, 2000];

const formatLocalDateTimeInput = (ms) => {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const buildDefaultDates = () => {
  const day = 86400000;
  const now = Date.now();
  return {
    joinDeadline: formatLocalDateTimeInput(now + 2 * day),
    leaveDeadline: formatLocalDateTimeInput(now + 3 * day),
    sendByDate: formatLocalDateTimeInput(now + 5 * day),
    exchangeDate: formatLocalDateTimeInput(now + 7 * day),
  };
};

const STEP_TITLES = [
  "Name & Budget",
  "Gift Dates",
  "Gift Exchange",
  "Identity & Privacy",
  "Invite Friends",
];

function DeliveryModeIcon({ modeId, selected }) {
  const iconClass = `h-6 w-6 ${selected ? "text-[#0F3D2E]" : "text-[#9F1239]"}`;

  if (modeId === "DIRECT_ADDRESS") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={iconClass}
        aria-hidden="true"
      >
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
        <rect x="9" y="13" width="6" height="5" rx="1" />
        <path d="M12 13v5" />
      </svg>
    );
  }

  if (modeId === "CENTRAL_ORGANIZER") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={iconClass}
        aria-hidden="true"
      >
        <path d="M3 9 12 4l9 5" />
        <path d="M4 10h16" />
        <path d="M6 10v8M12 10v8M18 10v8" />
        <path d="M3 20h18" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={iconClass}
      aria-hidden="true"
    >
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13" />
      <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
    </svg>
  );
}

function FlowStepIcon({ icon }) {
  const cls = "h-3.5 w-3.5 shrink-0 text-[#9F1239]";
  switch (icon) {
    case "users":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls} aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "spark":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls} aria-hidden="true">
          <path d="M12 3l2.2 4.8L19 10l-4.8 2.2L12 17l-2.2-4.8L5 10l4.8-2.2L12 3Z" />
        </svg>
      );
    case "truck":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls} aria-hidden="true">
          <path d="M1 3h15v13H1z" />
          <path d="M16 8h4l3 3v5h-7V8z" />
          <circle cx="5.5" cy="18.5" r="2.5" />
          <circle cx="18.5" cy="18.5" r="2.5" />
        </svg>
      );
    case "home":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls} aria-hidden="true">
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 10v10h14V10" />
        </svg>
      );
    case "pin":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls} aria-hidden="true">
          <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls} aria-hidden="true">
          <rect x="3" y="8" width="18" height="4" rx="1" />
          <path d="M12 8v13" />
          <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
        </svg>
      );
  }
}

function RevealModeIcon({ modeId, selected }) {
  const iconClass = `h-6 w-6 ${selected ? "text-[#0F3D2E]" : "text-[#9F1239]"}`;

  if (modeId === "FULLY_UNKNOWN") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={iconClass}
        aria-hidden="true"
      >
        <path d="M12 3l2.2 4.8L19 10l-4.8 2.2L12 17l-2.2-4.8L5 10l4.8-2.2L12 3Z" />
        <path d="M5 19h14" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={iconClass}
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20a8 8 0 0 1 16 0" />
    </svg>
  );
}

export default function CreateExchangeWizard({ user, onCancel, onCreatedGroup }) {
  const defaults = buildDefaultDates();
  const [step, setStep] = useState(1);

  const [groupName, setGroupName] = useState("");
  const [budget, setBudget] = useState("1000");
  const [customBudgetMode, setCustomBudgetMode] = useState(false);
  const [currency, setCurrency] = useState("INR");

  const [joinDeadline, setJoinDeadline] = useState(defaults.joinDeadline);
  const [leaveDeadline, setLeaveDeadline] = useState(defaults.leaveDeadline);
  const [sendByDate, setSendByDate] = useState(defaults.sendByDate);
  const [exchangeDate, setExchangeDate] = useState(defaults.exchangeDate);

  const [deliveryMode, setDeliveryMode] = useState("IN_PERSON");
  const [centralStreet, setCentralStreet] = useState("");
  const [centralCity, setCentralCity] = useState("");

  const [revealMode, setRevealMode] = useState("TRADITIONAL");
  const [showOptional, setShowOptional] = useState(false);
  const [previousGroupId, setPreviousGroupId] = useState("");
  const [allowLateJoin, setAllowLateJoin] = useState(false);
  const [allowPersonalBlocks, setAllowPersonalBlocks] = useState(true);

  const [createdGroup, setCreatedGroup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const canGoNext = () => {
    if (step === 1) return groupName.trim().length > 0 && Number(budget) > 0;
    if (step === 3 && deliveryMode === "CENTRAL_ORGANIZER") {
      return centralStreet.trim().length > 0 && centralCity.trim().length > 0;
    }
    return true;
  };

  const selectPreset = (amount) => {
    setCustomBudgetMode(false);
    setBudget(String(amount));
  };

  const handleCreate = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const payload = {
        groupName: groupName.trim(),
        budget: Number(budget),
        currency,
        deliveryMode,
        revealMode,
        joinDeadline: new Date(joinDeadline).toISOString(),
        leaveDeadline: new Date(leaveDeadline).toISOString(),
        sendByDate: new Date(sendByDate).toISOString(),
        exchangeDate: new Date(exchangeDate).toISOString(),
        allowLateJoin,
        allowPersonalBlocks,
        previousGroupId: previousGroupId.trim() || undefined,
      };
      if (deliveryMode === "CENTRAL_ORGANIZER") {
        payload.centralOrganizerAddress = {
          name: user.name,
          street: centralStreet.trim(),
          city: centralCity.trim(),
        };
      }
      const res = await apiRequest("/groups", { method: "POST", body: payload, user });
      setCreatedGroup(res.group);
      setStep(5);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-page mx-auto max-w-3xl rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-sm sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#9F1239]">
            Step {step} of 5 · {STEP_TITLES[step - 1]}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-[#0F3D2E]">Create a Secret Santa Exchange</h2>
        </div>
        {onCancel && step < 5 && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-[#D8CEB8] px-3.5 py-2 text-xs font-semibold text-[#4A5D55] hover:bg-[#F3EFE6]"
          >
            Cancel
          </button>
        )}
      </div>

      {/* Progress Bar */}
      <div className="mt-5 grid grid-cols-5 gap-2">
        {STEP_TITLES.map((label, idx) => {
          const num = idx + 1;
          const active = num <= step;
          return (
            <div key={label} className="space-y-1">
              <div className={`h-2 rounded-full transition ${active ? "bg-[#0F3D2E]" : "bg-[#EFE9DC]"}`} />
              <p className={`hidden text-xs sm:block ${active ? "font-semibold text-[#0F3D2E]" : "text-[#6B7D75]"}`}>
                {label}
              </p>
            </div>
          );
        })}
      </div>

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm font-semibold text-[#9F1239]">
          {errorMsg}
        </div>
      )}

      {/* STEP 1: Name & Budget Presets */}
      {step === 1 && (
        <div className="mt-6 space-y-5">
          <p className="text-sm text-[#4A5D55]">
            Give your group a friendly name and pick a gift spending limit so everyone stays comfortable.
          </p>

          <div>
            <label className="text-sm font-semibold text-[#0F3D2E]">Group Name</label>
            <input
              type="text"
              placeholder="e.g., College Friends 2026"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-2.5 text-base"
              required
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-semibold text-[#0F3D2E]">Gift Budget</label>
              <select
                aria-label="Currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3 py-1.5 text-sm font-semibold text-[#0F3D2E]"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {BUDGET_PRESETS.map((amount) => {
                const isSelected = !customBudgetMode && Number(budget) === amount;
                return (
                  <button
                    key={amount}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectPreset(amount)}
                    className={`rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                      isSelected
                        ? "border-[#0F3D2E] bg-[#0F3D2E] text-white shadow-xs"
                        : "border-[#D8CEB8] bg-[#FBF8F2] text-[#172621] hover:border-[#0F3D2E] hover:bg-[#ECFDF5]"
                    }`}
                  >
                    {currency === "USD" ? `$${amount}` : `₹${amount.toLocaleString("en-IN")}`}
                  </button>
                );
              })}

              <button
                type="button"
                aria-pressed={customBudgetMode}
                onClick={() => setCustomBudgetMode(true)}
                className={`rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                  customBudgetMode
                    ? "border-[#9F1239] bg-[#9F1239] text-white shadow-xs"
                    : "border-[#D8CEB8] bg-[#FBF8F2] text-[#172621] hover:border-[#9F1239]"
                }`}
              >
                Custom amount
              </button>
            </div>

            {customBudgetMode && (
              <div className="pt-1">
                <input
                  type="number"
                  min="1"
                  aria-label="Custom budget amount"
                  placeholder="Enter custom budget"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-2.5 text-base"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 2: Dates */}
      {step === 2 && (
        <div className="mt-6 space-y-4">
          <p className="text-sm text-[#4A5D55]">
            We pre-filled sensible dates for a one-week exchange. Adjust them if you&apos;d like.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-[#0F3D2E]">
              Last day for friends to join
              <input
                type="datetime-local"
                value={joinDeadline}
                onChange={(e) => setJoinDeadline(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3 py-2.5 text-sm font-normal text-[#172621]"
              />
            </label>
            <label className="block text-sm font-semibold text-[#0F3D2E]">
              Last day to leave on your own
              <input
                type="datetime-local"
                value={leaveDeadline}
                onChange={(e) => setLeaveDeadline(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3 py-2.5 text-sm font-normal text-[#172621]"
              />
            </label>
            <label className="block text-sm font-semibold text-[#0F3D2E]">
              Send / ship gifts by
              <input
                type="datetime-local"
                value={sendByDate}
                onChange={(e) => setSendByDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3 py-2.5 text-sm font-normal text-[#172621]"
              />
            </label>
            <label className="block text-sm font-semibold text-[#0F3D2E]">
              Gift exchange day
              <input
                type="datetime-local"
                value={exchangeDate}
                onChange={(e) => setExchangeDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3 py-2.5 text-sm font-normal text-[#172621]"
              />
            </label>
          </div>
        </div>
      )}

      {/* STEP 3: How Gifts Will Be Exchanged */}
      {step === 3 && (
        <div className="mt-6 space-y-4">
          <div>
            <h3 className="text-lg font-bold text-[#0F3D2E]">How will everyone exchange gifts?</h3>
            <p className="mt-0.5 text-sm text-[#4A5D55]">Choose the option that works best for your group.</p>
          </div>

          <div className="grid auto-rows-fr gap-3.5">
            {Object.values(DELIVERY_MODES).map((mode) => {
              const selected = deliveryMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setDeliveryMode(mode.id)}
                  className={`flex h-full w-full flex-col justify-between rounded-2xl border p-4 text-left transition duration-150 sm:p-5 ${
                    selected
                      ? "border-[#0F3D2E] bg-[#ECFDF5]/85 ring-2 ring-[#0F3D2E]/20 shadow-xs"
                      : "border-[#E5DEC9] bg-[#FBF8F2] hover:border-[#D8CEB8] hover:bg-white"
                  }`}
                >
                  <div className="flex w-full items-start gap-3.5">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${
                        selected ? "border-[#A7F3D0] bg-white shadow-xs" : "border-[#FDE68A] bg-[#FFFBEB]"
                      }`}
                    >
                      <DeliveryModeIcon modeId={mode.id} selected={selected} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-[#0F3D2E]">{mode.title}</span>
                          {mode.recommended && (
                            <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-bold text-[#92400E]">
                              Recommended
                            </span>
                          )}
                        </div>

                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${
                            selected
                              ? "border-[#0F3D2E] bg-[#0F3D2E] text-white"
                              : "border-[#D8CEB8] bg-white text-transparent"
                          }`}
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                      </div>

                      <p className="mt-1 text-sm text-[#4A5D55]">{mode.short}</p>

                      {/* Three Small Visual Steps */}
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#172621]">
                        {mode.flow.map((item, idx) => (
                          <span key={item.label} className="inline-flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${
                                selected
                                  ? "border-[#A7F3D0] bg-white text-[#0F3D2E]"
                                  : "border-[#E5DEC9] bg-white text-[#4A5D55]"
                              }`}
                            >
                              <FlowStepIcon icon={item.icon} />
                              <span>{item.label}</span>
                            </span>
                            {idx < mode.flow.length - 1 && (
                              <span className="text-[#B45309]" aria-hidden="true">
                                →
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Single Short Privacy / Delivery Note + Tooltip */}
                  <div className="mt-3 flex items-center gap-1.5 pl-[58px] text-xs font-semibold text-[#065F46]">
                    <span>{mode.note}</span>
                    <span
                      className="group/tip relative inline-flex cursor-help items-center justify-center"
                      title={mode.tooltip}
                    >
                      <span className="flex h-4 w-4 items-center justify-center rounded-full border border-[#D8CEB8] bg-white text-[10px] font-bold text-[#6B7D75]">
                        i
                      </span>
                      <span className="pointer-events-none invisible absolute bottom-full left-1/2 z-20 mb-2 w-60 -translate-x-1/2 rounded-xl bg-[#0B2B20] px-3 py-2 text-[11px] font-medium leading-snug text-[#FBF8F2] opacity-0 shadow-lg transition group-hover/tip:visible group-hover/tip:opacity-100">
                        {mode.tooltip}
                      </span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {deliveryMode === "CENTRAL_ORGANIZER" && (
            <div className="rounded-2xl border border-[#D8CEB8] bg-[#FBF8F2] p-4 sm:p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#B45309]">
                Drop-off Address
              </p>
              <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Drop-off street or hall (e.g., Central Hall)"
                  value={centralStreet}
                  onChange={(e) => setCentralStreet(e.target.value)}
                  className="rounded-xl border border-[#D8CEB8] bg-white px-3.5 py-2.5 text-sm focus:border-[#0F3D2E] focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/20"
                />
                <input
                  type="text"
                  placeholder="City (e.g., Hyderabad)"
                  value={centralCity}
                  onChange={(e) => setCentralCity(e.target.value)}
                  className="rounded-xl border border-[#D8CEB8] bg-white px-3.5 py-2.5 text-sm focus:border-[#0F3D2E] focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/20"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 4: How Identities Are Revealed */}
      {step === 4 && (
        <div className="mt-6 space-y-5">
          <div>
            <h3 className="text-lg font-bold text-[#0F3D2E]">Choose Your Privacy Style</h3>
            <p className="mt-0.5 text-sm text-[#4A5D55]">Decide what names your Secret Santas can see.</p>
          </div>

          <div className="grid auto-rows-fr gap-3.5 sm:grid-cols-2">
            {Object.values(REVEAL_MODES).map((mode) => {
              const selected = revealMode === mode.id;
              let helperLine = mode.helper;
              if (mode.id === "FULLY_UNKNOWN" && deliveryMode === "DIRECT_ADDRESS") {
                helperLine = "Nicknames and wishlists only (Santa still sees your shipping address).";
              } else if (mode.id === "FULLY_UNKNOWN" && deliveryMode === "CENTRAL_ORGANIZER") {
                helperLine = "Nicknames and wishlists for Santas (host still sees delivery list).";
              } else if (mode.id === "TRADITIONAL" && deliveryMode === "DIRECT_ADDRESS") {
                helperLine = "Real names, wishlists, and shipping addresses are visible to your Santa.";
              } else if (mode.id === "TRADITIONAL" && deliveryMode === "CENTRAL_ORGANIZER") {
                helperLine = "Real names and wishlists are visible to your Santa (host sees delivery list).";
              }

              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setRevealMode(mode.id)}
                  className={`flex h-full w-full flex-col justify-between rounded-2xl border p-4 text-left transition duration-150 sm:p-5 ${
                    selected
                      ? "border-[#0F3D2E] bg-[#ECFDF5]/85 ring-2 ring-[#0F3D2E]/20 shadow-xs"
                      : "border-[#E5DEC9] bg-[#FBF8F2] hover:border-[#D8CEB8] hover:bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                        selected ? "border-[#A7F3D0] bg-white shadow-xs" : "border-[#FDE68A] bg-[#FFFBEB]"
                      }`}
                    >
                      <RevealModeIcon modeId={mode.id} selected={selected} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-base font-bold text-[#0F3D2E]">{mode.title}</span>
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${
                            selected
                              ? "border-[#0F3D2E] bg-[#0F3D2E] text-white"
                              : "border-[#D8CEB8] bg-white text-transparent"
                          }`}
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm leading-snug text-[#4A5D55]">{mode.description}</p>
                    </div>
                  </div>

                  <p className="mt-4 border-t border-[#E5DEC9]/70 pt-2.5 text-xs font-semibold text-[#065F46]">
                    {helperLine}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Compact Expandable Optional Settings */}
          <div className="overflow-hidden rounded-2xl border border-[#E5DEC9] bg-[#FBF8F2]">
            <button
              type="button"
              aria-expanded={showOptional}
              onClick={() => setShowOptional((prev) => !prev)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-white/60 sm:px-5"
            >
              <div>
                <p className="text-sm font-bold text-[#0F3D2E]">Optional settings</p>
                <p className="text-xs text-[#6B7D75]">
                  {previousGroupId.trim() || allowLateJoin || !allowPersonalBlocks
                    ? "Custom options enabled"
                    : "Avoid repeat matches, keep-apart rules, or late joiners"}
                </p>
              </div>
              <span
                className={`text-sm font-bold text-[#0F3D2E] transition-transform duration-150 ${
                  showOptional ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              >
                ▾
              </span>
            </button>

            {showOptional && (
              <div className="space-y-4 border-t border-[#E5DEC9] bg-white px-4 py-4 sm:px-5">
                <div>
                  <label htmlFor="previous-group-id" className="block text-sm font-semibold text-[#0F3D2E]">
                    Avoid last year&apos;s matches (Optional)
                  </label>
                  <input
                    id="previous-group-id"
                    type="text"
                    placeholder="Enter last year's Group ID"
                    value={previousGroupId}
                    onChange={(e) => setPreviousGroupId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3.5 py-2.5 text-sm focus:border-[#0F3D2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/20"
                  />
                  <p className="mt-1 text-xs text-[#6B7D75]">Helps prevent repeat matches.</p>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-3">
                  <input
                    type="checkbox"
                    checked={allowPersonalBlocks}
                    onChange={(e) => setAllowPersonalBlocks(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#0F3D2E]"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-[#0F3D2E]">
                      Avoid matching with someone (max 1 per person)
                    </span>
                    <span className="block text-xs text-[#6B7D75]">
                      Keep ticked so members can avoid 1 person. Unselect to hide this option in the group.
                    </span>
                  </span>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-3">
                  <input
                    type="checkbox"
                    checked={allowLateJoin}
                    onChange={(e) => setAllowLateJoin(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#0F3D2E]"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-[#0F3D2E]">Allow late joiners</span>
                    <span className="block text-xs text-[#6B7D75]">
                      Friends can join after the draw, as long as gifts haven&apos;t been sent.
                    </span>
                  </span>
                </label>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 5: Invite Participants */}
      {step === 5 && createdGroup && (
        <div className="mt-7">
          <div className="rounded-3xl border border-[#E5DEC9] bg-[#FBF8F2] px-6 py-8 text-center shadow-xs sm:px-10 sm:py-10">
            <span className="inline-flex items-center rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-1 text-xs font-semibold uppercase tracking-widest text-[#B45309]">
              Exchange Ready
            </span>

            <h3 className="mt-3.5 text-2xl font-bold text-[#0F3D2E] sm:text-3xl">{createdGroup.groupName}</h3>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#4A5D55]">
              Share this invite code or pick an option below to invite your friends:
            </p>

            <div className="mt-6 inline-block rounded-2xl border border-[#D8CEB8] bg-white px-7 py-4 text-2xl font-bold tracking-[0.2em] text-[#9F1239] shadow-xs sm:text-3xl">
              {createdGroup.inviteCode}
            </div>

            <div className="mt-6 flex justify-center">
              <InviteShareBar
                groupName={createdGroup.groupName}
                inviteCode={createdGroup.inviteCode}
                showCodeBadge={false}
                centered
              />
            </div>

            <div className="mt-8 border-t border-[#E5DEC9] pt-6">
              <button
                type="button"
                onClick={() => onCreatedGroup(createdGroup.groupId)}
                className="rounded-xl bg-[#9F1239] px-7 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#881337]"
              >
                Open Group Page →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wizard Footer Controls */}
      {step < 5 && (
        <div className="mt-8 flex items-center justify-between border-t border-[#EFE9DC] pt-5">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="rounded-xl border border-[#D8CEB8] px-4 py-2.5 text-sm font-semibold text-[#172621] disabled:opacity-40"
          >
            ← Back
          </button>

          {step < 4 ? (
            <button
              type="button"
              disabled={!canGoNext()}
              onClick={() => setStep((s) => s + 1)}
              className="rounded-xl bg-[#0F3D2E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0B2B20] disabled:opacity-40"
            >
              Continue →
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleCreate}
              className="rounded-xl bg-[#9F1239] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#881337] disabled:opacity-50"
            >
              {busy ? "Creating Group..." : "Create Group"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
