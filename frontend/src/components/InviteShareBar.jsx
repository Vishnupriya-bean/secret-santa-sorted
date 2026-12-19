import { useEffect, useState } from "react";
import QRCode from "qrcode";

const TILE_BASE =
  "inline-flex h-12 w-12 items-center justify-center rounded-2xl shadow-sm transition duration-150 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D2E]/30";

export default function InviteShareBar({
  groupName,
  inviteCode,
  showCodeBadge = true,
  centered = false,
}) {
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");

  const inviteUrl = `${window.location.origin}/?join=${encodeURIComponent(inviteCode)}`;
  const shareMessage = `Join our "${groupName}" Secret Santa gift exchange! Use invite code ${inviteCode} or open: ${inviteUrl}`;

  useEffect(() => {
    if (!qrOpen || !inviteCode) return;
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 220,
      margin: 2,
      color: { dark: "#0F3D2E", light: "#FBF8F2" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [qrOpen, inviteUrl, inviteCode]);

  const copyLink = async () => {
    await navigator.clipboard?.writeText(inviteUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
  const emailHref = `mailto:?subject=${encodeURIComponent(`Join "${groupName}" Secret Santa!`)}&body=${encodeURIComponent(shareMessage)}`;

  return (
    <div className={`space-y-4 ${centered ? "flex flex-col items-center" : ""}`}>
      <div className={`flex flex-wrap items-center gap-3.5 ${centered ? "justify-center" : ""}`}>
        {showCodeBadge && (
          <span className="rounded-2xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-2.5 text-sm font-bold text-[#9F1239]">
            Invite Code: {inviteCode}
          </span>
        )}

        {/* Copy Link App Icon */}
        <button
          type="button"
          onClick={copyLink}
          aria-label="Copy Invite Link"
          title={copied ? "Link copied!" : "Copy invite link"}
          className={`${TILE_BASE} ${
            copied ? "bg-[#059669] text-white" : "bg-[#0F3D2E] text-white hover:bg-[#0B2B20]"
          }`}
        >
          {copied ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-6 w-6" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
          )}
        </button>

        {/* Official WhatsApp App Icon */}
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="WhatsApp"
          title="Share on WhatsApp"
          className={`${TILE_BASE} bg-[#25D366] text-white hover:bg-[#20BD5A]`}
        >
          <svg viewBox="0 0 32 32" fill="currentColor" className="h-7 w-7" aria-hidden="true">
            <path d="M16.01 4C9.38 4 4 9.37 4 16c0 2.11.55 4.17 1.6 5.99L4 28l6.18-1.62A11.96 11.96 0 0 0 16.01 28C22.63 28 28 22.63 28 16S22.63 4 16.01 4Zm0 21.82c-1.85 0-3.66-.5-5.24-1.44l-.38-.22-3.67.96.98-3.58-.25-.37A9.8 9.8 0 0 1 6.18 16c0-5.41 4.41-9.82 9.83-9.82 5.41 0 9.82 4.41 9.82 9.82 0 5.41-4.41 9.82-9.82 9.82Zm5.39-7.36c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.76.96-.93 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.78-1.47-1.75-1.64-2.05-.17-.3-.02-.46.13-.61.13-.13.3-.35.44-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.61-.91-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.03 1.01-1.03 2.46 0 1.45 1.06 2.86 1.21 3.06.15.2 2.08 3.18 5.04 4.46.7.3 1.25.49 1.68.62.71.23 1.35.2 1.86.12.57-.08 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z" />
          </svg>
        </a>

        {/* Gmail / Mail App Icon */}
        <a
          href={emailHref}
          aria-label="Email"
          title="Share via Email"
          className={`${TILE_BASE} border border-[#E5DEC9] bg-white hover:bg-[#FBF8F2]`}
        >
          <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M2.5 6.8v10.9c0 .97.78 1.75 1.75 1.75h2.25v-7.5L2.5 8.85V6.8Z"
            />
            <path
              fill="#34A853"
              d="M21.5 6.8v10.9c0 .97-.78 1.75-1.75 1.75H17.5v-7.5l4-3.1V6.8Z"
            />
            <path
              fill="#FBBC05"
              d="M17.5 11.95V5.72l2.14-1.6c1.08-.81 2.61-.04 2.61 1.31 0 .56-.26 1.09-.71 1.43l-4.04 3.09Z"
            />
            <path
              fill="#EA4335"
              d="M6.5 11.95V5.72L12 9.85l5.5-4.13v6.23L12 16.08l-5.5-4.13Z"
            />
            <path
              fill="#C5221F"
              d="M2.46 6.86c-.45-.34-.71-.87-.71-1.43 0-1.35 1.53-2.12 2.61-1.31l2.14 1.6v6.23L2.46 8.86v-2Z"
            />
          </svg>
        </a>

        {/* QR Code App Icon */}
        <button
          type="button"
          onClick={() => setQrOpen((prev) => !prev)}
          aria-label="QR Code"
          aria-expanded={qrOpen}
          title={qrOpen ? "Hide QR Code" : "Show QR Code"}
          className={`${TILE_BASE} ${
            qrOpen
              ? "bg-[#881337] text-white ring-4 ring-[#9F1239]/25"
              : "bg-[#9F1239] text-white hover:bg-[#881337]"
          }`}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6" aria-hidden="true">
            <path d="M3 3h7v7H3V3Zm2 2v3h3V5H5Zm9-2h7v7h-7V3Zm2 2v3h3V5h-3ZM3 14h7v7H3v-7Zm2 2v3h3v-3H5Zm9-2h3v3h-3v-3Zm4 0h3v3h-3v-3Zm-4 4h3v3h-3v-3Zm4 2h3v1h-3v-1Zm2-2h1v3h-1v-3Z" />
          </svg>
        </button>
      </div>

      {copied && (
        <p className="text-xs font-semibold text-[#0F3D2E]" role="status">
          Invite link copied to clipboard!
        </p>
      )}

      {qrOpen && (
        <div className="inline-flex flex-col items-center rounded-2xl border border-[#E5DEC9] bg-white p-4 shadow-xs">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code to join ${groupName}`}
              className="h-44 w-44 rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-1"
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center rounded-xl bg-[#FBF8F2] text-xs text-[#6B7D75]">
              Generating QR...
            </div>
          )}
          <p className="mt-2.5 text-xs font-medium text-[#4A5D55]">
            Scan with any phone camera to join with code <strong className="text-[#9F1239]">{inviteCode}</strong>
          </p>
        </div>
      )}
    </div>
  );
}
