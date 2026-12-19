export const AVATAR_CHOICES = ["🎄", "🦌", "⛄", "🎁", "🦊", "🐧", "🌟", "🍪"];

export const DELIVERY_MODES = {
  IN_PERSON: {
    id: "IN_PERSON",
    title: "Exchange Gifts in Person",
    recommended: true,
    short: "Everyone meets and exchanges gifts together.",
    flow: [
      { label: "Bring your gift", icon: "gift" },
      { label: "Meet up", icon: "users" },
      { label: "Exchange", icon: "spark" },
    ],
    note: "No addresses needed",
    tooltip: "No addresses are shared. The host never sees anyone else's match.",
    description:
      "Everyone meets and exchanges gifts together. No addresses are shared, and the host cannot see anyone else's match.",
  },
  DIRECT_ADDRESS: {
    id: "DIRECT_ADDRESS",
    title: "Send Gifts Directly",
    recommended: false,
    short: "Each person ships their gift to their match.",
    flow: [
      { label: "Buy gift", icon: "gift" },
      { label: "Ship it", icon: "truck" },
      { label: "Delivered", icon: "home" },
    ],
    note: "Delivery addresses stay private",
    tooltip: "Only your Secret Santa sees your delivery address. The host never sees matches.",
    description:
      "Only your Secret Santa sees your delivery address so they can ship directly to you. The host cannot see anyone else's match.",
  },
  CENTRAL_ORGANIZER: {
    id: "CENTRAL_ORGANIZER",
    title: "One Person Handles Delivery",
    recommended: false,
    short: "Everyone sends gifts to one place. The host distributes them.",
    flow: [
      { label: "Everyone ships", icon: "truck" },
      { label: "One location", icon: "pin" },
      { label: "Host distributes", icon: "users" },
    ],
    note: "Host coordinates delivery",
    tooltip: "To sort and hand out gifts, the host sees a delivery list showing who gives to whom.",
    description:
      "Everyone sends labeled gifts to one collection point. To sort and distribute each gift, the host sees the delivery list.",
  },
};

export const REVEAL_MODES = {
  TRADITIONAL: {
    id: "TRADITIONAL",
    title: "Classic Secret Santa",
    description: "Your Santa knows who they're gifting. You don't know who picked you.",
    helper: "Real names and wishlists are visible to your Santa.",
  },
  FULLY_UNKNOWN: {
    id: "FULLY_UNKNOWN",
    title: "Mystery Mode",
    description: "Everyone gets a fun nickname instead of seeing real names.",
    helper: "Nicknames and wishlists only.",
  },
};

export function getDeliveryLabel(mode) {
  return DELIVERY_MODES[mode]?.title || "Exchange Gifts in Person";
}

export function getRevealLabel(mode) {
  return REVEAL_MODES[mode]?.title || "Classic Secret Santa";
}

export function getRoleLabel(role) {
  if (role === "HOST") return "Host";
  if (role === "ORGANIZER") return "Organizer";
  return "Member";
}

export function getRoleBadgeClass(role) {
  if (role === "HOST") return "bg-[#0F3D2E] text-white";
  if (role === "ORGANIZER") return "border border-[#FCD34D] bg-[#FFFBEB] text-[#92400E]";
  return "border border-[#E5DEC9] bg-white text-[#4A5D55]";
}
