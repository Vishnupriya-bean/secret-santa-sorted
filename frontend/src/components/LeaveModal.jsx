import { useState } from "react";

const QUICK_REASONS = [
  "Plans changed",
  "Joined by mistake",
  "Gift dates didn't work",
  "Just trying out the app",
];

export default function LeaveFeedbackModal({ pendingLeave, onClose, onSubmitFeedback }) {
  const [reason, setReason] = useState("");
  const [websiteFeedback, setWebsiteFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  if (!pendingLeave) return null;

  const submit = async (e) => {
    e.preventDefault();
    if (!reason.trim() && !websiteFeedback.trim()) {
      setErrorMsg("Pick a reason or write a quick note before sending.");
      return;
    }
    setBusy(true);
    setErrorMsg("");
    try {
      await onSubmitFeedback({
        groupId: pendingLeave.groupId,
        reason: reason.trim(),
        websiteFeedback: websiteFeedback.trim(),
      });
      setReason("");
      setWebsiteFeedback("");
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-feedback-title"
        className="w-full max-w-md rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-2xl"
      >
        <h3 id="leave-feedback-title" className="text-xl font-bold text-[#0F3D2E]">
          You left &quot;{pendingLeave.groupName}&quot;
        </h3>
        <p className="mt-1.5 text-sm text-[#4A5D55]">
          Mind sharing why you left, or any quick feedback on our website?
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_REASONS.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setReason(opt)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                reason === opt
                  ? "border-[#0F3D2E] bg-[#ECFDF5] text-[#0F3D2E]"
                  : "border-[#D8CEB8] bg-[#FBF8F2] text-[#4A5D55] hover:border-[#0F3D2E]"
              }`}
            >
              {opt}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-4 space-y-3">
          <input
            type="text"
            placeholder="Reason for leaving (optional)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-3.5 py-2.5 text-sm"
          />
          <textarea
            rows={2}
            placeholder="Any feedback about the website? (optional)"
            value={websiteFeedback}
            onChange={(e) => setWebsiteFeedback(e.target.value)}
            className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] p-3 text-sm"
          />

          {errorMsg && <p className="text-xs font-semibold text-[#9F1239]">{errorMsg}</p>}

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setReason("");
                setWebsiteFeedback("");
                setErrorMsg("");
                onClose();
              }}
              className="rounded-xl border border-[#D8CEB8] px-4 py-2 text-sm font-medium text-[#4A5D55] hover:bg-[#F3EFE6]"
            >
              Skip
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#0F3D2E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B2B20] disabled:opacity-50"
            >
              {busy ? "Sending..." : "Send Feedback"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
