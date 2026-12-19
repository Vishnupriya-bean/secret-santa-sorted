export default function ImpossibleDrawModal({ warningMessage, onClose }) {
  if (!warningMessage) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="impossible-draw-title"
        className="w-full max-w-md rounded-3xl border border-[#FECDD3] bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FFF1F2] text-[#9F1239]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-5 w-5" aria-hidden="true">
              <path d="M12 9v4m0 4h.01" strokeLinecap="round" />
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
            </svg>
          </div>
          <div>
            <h3 id="impossible-draw-title" className="text-xl font-bold text-[#9F1239]">
              Impossible Assignment
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#172621]">{warningMessage}</p>
            <p className="mt-2 text-xs font-medium text-[#4A5D55]">
              No names were picked. Adjust your keep-apart rules or add another person, then try again.
            </p>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#9F1239] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#881337]"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}
