export default function WinterBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      {/* Top-left delicate evergreen pine silhouette */}
      <svg
        viewBox="0 0 220 220"
        fill="none"
        className="absolute -top-6 -left-6 h-52 w-52 text-[#0F3D2E] opacity-[0.055]"
      >
        <path
          d="M15 20C55 48 90 92 128 158M48 58C70 42 94 34 120 32M66 80C94 68 122 65 148 68M86 108C115 100 144 102 168 110M48 58C35 84 30 108 32 132M72 86C56 112 52 138 56 164"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>

      {/* Top-right delicate snowflake & star */}
      <svg
        viewBox="0 0 120 120"
        fill="none"
        className="absolute top-20 right-6 hidden h-28 w-28 text-[#B45309] opacity-[0.12] sm:block"
      >
        <path
          d="M60 14V106M14 60H106M27.5 27.5L92.5 92.5M92.5 27.5L27.5 92.5M52 24L60 32L68 24M52 96L60 88L68 96M24 52L32 60L24 68M96 52L88 60L96 68"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      {/* Bottom-left subtle snowflake */}
      <svg
        viewBox="0 0 100 100"
        fill="none"
        className="absolute bottom-24 left-8 hidden h-20 w-20 text-[#0F3D2E] opacity-[0.06] md:block"
      >
        <path
          d="M50 12V88M12 50H88M23 23L77 77M77 23L23 77"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      {/* Bottom-right delicate evergreen sprig */}
      <svg
        viewBox="0 0 200 200"
        fill="none"
        className="absolute -right-6 bottom-6 h-44 w-44 text-[#0F3D2E] opacity-[0.05]"
      >
        <path
          d="M185 180C145 150 110 110 72 52M152 146C128 160 102 166 76 164M130 122C102 132 76 134 52 128M152 146C166 122 170 96 166 72"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
