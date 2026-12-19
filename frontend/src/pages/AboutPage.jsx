export default function AboutPage() {
  const sections = [
    {
      q: "What is Secret Santa?",
      a: "Secret Santa is a festive group gift exchange where each participating member is randomly matched to buy one thoughtful gift for one other person—without knowing who is gifting them.",
    },
    {
      q: "How does it work?",
      a: "One person creates a group with a gift budget and dates, shares the invite link, QR code, or 8-letter code, participants add private wishlists, and the Host or Organizer clicks Assign Secret Santas when ready.",
    },
    {
      q: "How do I join?",
      a: "Open a friend's invite link to join right after signing in, or enter their 8-letter code on the Home or My Groups page. Once matches are assigned, joining closes unless the group allows late joiners before gifts are sent.",
    },
    {
      q: "How are matches assigned?",
      a: "Every participant gives one gift and receives one gift, never draws themselves, respects keep-apart rules (plus linked last-year matches), and gets a clear warning if rules make a draw impossible.",
    },
    {
      q: "Who can see my match?",
      a: "In Classic Secret Santa, your Santa sees your name and wishlist (plus your shipping address in Send Gifts Directly). In Mystery Mode, your Santa sees a fun mystery nickname instead of your real name. In 'One Person Handles Delivery', a non-participating Organizer sees the Gift Delivery List (Gift IDs, names, and dates) to distribute gifts.",
    },
    {
      q: "How is privacy protected?",
      a: "Your password protects your account, and your email, wishlist, and address are never shared with the whole group. In In-Person and Direct Delivery exchanges, not even the Host can see anyone else's match; only a Central Organizer sees the delivery list to forward gifts.",
    },
  ];

  return (
    <div className="animate-page mx-auto max-w-4xl space-y-6">
      <div className="rounded-3xl border border-[#E5DEC9] bg-white p-8 shadow-xs">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#9F1239]">Simple Guide</p>
        <h1 className="mt-2 text-3xl font-bold text-[#0F3D2E] sm:text-4xl">About Secret Santa</h1>
        <p className="mt-2 text-base leading-relaxed text-[#4A5D55]">
          Everything you need to know to host or join a stress-free, surprise-safe gift exchange across cities.
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {sections.map((item) => (
            <div key={item.q} className="rounded-2xl border border-[#E5DEC9] bg-[#FBF8F2] p-5">
              <h2 className="text-lg font-bold text-[#0F3D2E]">{item.q}</h2>
              <p className="mt-2 text-sm leading-relaxed text-[#4A5D55]">{item.a}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
