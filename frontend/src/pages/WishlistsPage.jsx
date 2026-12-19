import { useState } from "react";
import { apiRequest } from "../api/client.js";

const STARTER_CHIPS = [
  { label: "Books", item: { name: "Hardcover or Cozy Fiction Book", notes: "Surprise me with a great read!" } },
  { label: "Coffee / Tea", item: { name: "Specialty Coffee or Loose-Leaf Tea", notes: "Love warm winter blends" } },
  { label: "Desk Setup", item: { name: "Cozy Desk Accessory or Lamp", notes: "Minimal warm aesthetic" } },
  { label: "Cozy Wear", item: { name: "Warm Wool Socks or Scarf", notes: "Deep green, cream, or neutral tones" } },
];

export default function WishlistsPage({ user, wishlists, onRefresh }) {
  const [title, setTitle] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemNotes, setItemNotes] = useState("");
  const [draftItems, setDraftItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const addDraftItem = () => {
    if (!itemName.trim()) return;
    setDraftItems((prev) => [
      ...prev,
      {
        name: itemName.trim(),
        estimatedPrice: itemPrice ? Number(itemPrice) : undefined,
        priority: "HIGH",
        notes: itemNotes.trim(),
      },
    ]);
    setItemName("");
    setItemPrice("");
    setItemNotes("");
  };

  const handleStarterChip = (chip) => {
    setDraftItems((prev) => {
      const exists = prev.some((it) => it.name.toLowerCase() === chip.item.name.toLowerCase());
      if (exists) return prev;
      return [...prev, { ...chip.item, priority: "MEDIUM" }];
    });
    if (!title.trim()) {
      setTitle(`${chip.label} Ideas`);
    }
  };

  const removeDraftItem = (indexToRemove) => {
    setDraftItems((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleSaveWishlist = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    const itemsToSave = itemName.trim()
      ? [
          ...draftItems,
          {
            name: itemName.trim(),
            estimatedPrice: itemPrice ? Number(itemPrice) : undefined,
            priority: "HIGH",
            notes: itemNotes.trim(),
          },
        ]
      : draftItems;

    try {
      await apiRequest("/wishlists", {
        method: "POST",
        user,
        body: { title: title.trim(), items: itemsToSave },
      });
      setTitle("");
      setItemName("");
      setItemPrice("");
      setItemNotes("");
      setDraftItems([]);
      setStatusMsg("Wishlist saved! You can add it inside any Secret Santa group.");
      await onRefresh();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteWishlist = async (wishlistId) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await apiRequest(`/wishlists/${wishlistId}`, { method: "DELETE", user });
      setStatusMsg("Wishlist removed.");
      await onRefresh();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteWishlistItem = async (wishlist, indexToRemove) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    const remainingItems = (wishlist.items || []).filter((_, idx) => idx !== indexToRemove);
    try {
      await apiRequest(`/wishlists/${wishlist.wishlistId}`, {
        method: "PUT",
        user,
        body: { title: wishlist.title, items: remainingItems },
      });
      setStatusMsg("Item removed from wishlist.");
      await onRefresh();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-page space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-[#0F3D2E] sm:text-4xl">My Wishlists</h1>
        <p className="mt-2 text-base text-[#4A5D55]">
          Create separate wishlists for friends, family, or office groups. Only your Secret Santa ever sees the items
          you share with a group.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm font-semibold text-[#065F46]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm font-semibold text-[#9F1239]">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Create Wishlist Form */}
        <form
          onSubmit={handleSaveWishlist}
          className="min-w-0 space-y-4 rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-xs lg:col-span-2"
        >
          <h2 className="text-xl font-bold text-[#0F3D2E]">Create a Wishlist</h2>
          <input
            type="text"
            placeholder="List Name (e.g., Cozy Reads & Coffee)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-2.5 text-sm"
            required
          />

          {/* Optional Starter Category Chips */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#6B7D75]">
              Quick starter ideas (optional):
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {STARTER_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => handleStarterChip(chip)}
                  className="rounded-full border border-[#D8CEB8] bg-[#FBF8F2] px-3 py-1.5 text-xs font-semibold text-[#0F3D2E] hover:border-[#0F3D2E] hover:bg-[#ECFDF5]"
                >
                  + {chip.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-[#EFE9DC] bg-[#FBF8F2] p-4">
            <p className="text-sm font-semibold text-[#0F3D2E]">Add Gift Ideas</p>
            <input
              type="text"
              placeholder="Gift idea (e.g., Ceramic Pour-Over)"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              className="w-full rounded-lg border border-[#D8CEB8] bg-white px-3.5 py-2.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                placeholder="Approx. price"
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                className="min-w-0 w-full rounded-lg border border-[#D8CEB8] bg-white px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                placeholder="Size / color / link"
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                className="min-w-0 w-full rounded-lg border border-[#D8CEB8] bg-white px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={addDraftItem}
              className="rounded-lg border border-[#0F3D2E] px-3.5 py-2 text-sm font-semibold text-[#0F3D2E] hover:bg-[#ECFDF5]"
            >
              + Add Another Item
            </button>

            {draftItems.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {draftItems.map((it, idx) => (
                  <li
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E5DEC9] bg-white px-3 py-2 text-sm text-[#172621]"
                  >
                    <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                      {it.name} {it.estimatedPrice ? `(${it.estimatedPrice})` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeDraftItem(idx)}
                      className="shrink-0 text-xs font-semibold text-[#9F1239] hover:underline"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#0F3D2E] py-3 text-sm font-semibold text-white hover:bg-[#0B2B20] disabled:opacity-60"
          >
            {busy ? "Saving..." : "Save Wishlist"}
          </button>
        </form>

        {/* Saved Wishlists */}
        <div className="min-w-0 space-y-4 lg:col-span-3">
          {wishlists.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#D8CEB8] bg-white p-10 text-center">
              <img
                src="/images/empty-parcel.jpg"
                alt="Cozy Christmas gift parcel"
                className="mx-auto h-24 w-24 rounded-2xl border border-[#E5DEC9] object-cover shadow-xs"
              />
              <p className="mt-4 text-lg font-semibold text-[#0F3D2E]">No saved wishlists yet</p>
              <p className="mt-1 text-sm text-[#4A5D55]">
                Add one on the left—or tap a quick starter chip—so you can reuse it across groups.
              </p>
            </div>
          ) : (
            wishlists.map((w) => (
              <div key={w.wishlistId} className="rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-xs">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="min-w-0 flex-1 break-words text-xl font-bold text-[#0F3D2E] [overflow-wrap:anywhere]">{w.title}</h3>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteWishlist(w.wishlistId)}
                    className="shrink-0 rounded-lg border border-[#FECDD3] px-3 py-1.5 text-xs font-semibold text-[#9F1239] hover:bg-[#FFF1F2] disabled:opacity-50"
                  >
                    Delete List
                  </button>
                </div>
                {!w.items || w.items.length === 0 ? (
                  <p className="mt-3 text-sm text-[#6B7D75]">No items listed yet.</p>
                ) : (
                  <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                    {w.items.map((item, idx) => (
                      <li
                        key={item.itemId || idx}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] p-3.5 text-sm"
                      >
                        <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                          <p className="font-semibold text-[#172621]">{item.name}</p>
                          {item.estimatedPrice && (
                            <p className="mt-0.5 text-xs text-[#4A5D55]">Approx. {item.estimatedPrice}</p>
                          )}
                          {item.notes && <p className="mt-0.5 text-xs text-[#6B7D75]">{item.notes}</p>}
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteWishlistItem(w, idx)}
                          aria-label={`Remove ${item.name}`}
                          className="shrink-0 text-xs font-semibold text-[#9F1239] hover:underline disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
