export function PageSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading content">
      <div className="h-44 rounded-3xl border border-[#E5DEC9] bg-white/80 p-8">
        <div className="h-4 w-32 rounded bg-[#EFE9DC]" />
        <div className="mt-4 h-8 w-2/3 rounded bg-[#E5DEC9]" />
        <div className="mt-3 h-4 w-1/2 rounded bg-[#EFE9DC]" />
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="h-48 rounded-3xl border border-[#E5DEC9] bg-white/80 p-6" />
        <div className="h-48 rounded-3xl border border-[#E5DEC9] bg-white/80 p-6" />
      </div>
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="rounded-3xl border border-[#E5DEC9] bg-white p-8 animate-pulse" aria-busy="true">
      <div className="h-4 w-28 rounded bg-[#EFE9DC]" />
      <div className="mt-3 h-7 w-1/2 rounded bg-[#E5DEC9]" />
      <div className="mt-6 grid gap-3 sm:grid-cols-4">
        <div className="h-16 rounded-2xl bg-[#F3EFE6]" />
        <div className="h-16 rounded-2xl bg-[#F3EFE6]" />
        <div className="h-16 rounded-2xl bg-[#F3EFE6]" />
        <div className="h-16 rounded-2xl bg-[#F3EFE6]" />
      </div>
    </div>
  );
}
