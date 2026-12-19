import { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import { AVATAR_CHOICES } from "../utils/labels.js";

export default function ProfilePage({
  user,
  profile,
  groups,
  wishlists,
  onProfileUpdated,
  onOpenGroup,
  onNavigate,
}) {
  const [name, setName] = useState(profile?.name || user.name || "");
  const [avatar, setAvatar] = useState(profile?.avatar || "🎄");
  const [aboutMe, setAboutMe] = useState(profile?.aboutMe || "");
  const [busy, setBusy] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setName(profile?.name || user.name || "");
    setAvatar(profile?.avatar || "🎄");
    setAboutMe(profile?.aboutMe || "");
  }, [profile, user]);

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSavedMsg("");
    setErrorMsg("");
    try {
      const res = await apiRequest("/me/profile", {
        method: "PUT",
        user,
        body: { name: name.trim(), avatar, aboutMe: aboutMe.trim() },
      });
      onProfileUpdated(res.profile);
      setSavedMsg("Profile updated!");
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-page space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-[#0F3D2E] sm:text-4xl">My Profile</h1>
        <p className="mt-1.5 text-base text-[#4A5D55]">
          Personalize how you appear in groups while keeping your email private.
        </p>
      </div>

      {savedMsg && (
        <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm font-semibold text-[#065F46]">
          {savedMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm font-semibold text-[#9F1239]">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Editable Profile Form */}
        <form
          onSubmit={handleSave}
          className="space-y-5 rounded-2xl border border-[#E5DEC9] bg-white p-6 shadow-xs lg:col-span-3"
        >
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#E5DEC9] bg-[#FBF8F2] text-3xl">
              {avatar}
            </div>
            <div>
              <p className="font-display text-2xl font-bold text-[#0F3D2E]">{name || user.name}</p>
              <p className="text-sm text-[#4A5D55]">Choose your festive avatar below</p>
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold text-[#0F3D2E]">Choose Your Avatar</p>
            <div className="mt-2 flex flex-wrap gap-2.5">
              {AVATAR_CHOICES.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  onClick={() => setAvatar(icon)}
                  className={`flex h-11 w-11 items-center justify-center rounded-xl border text-xl transition ${
                    avatar === icon
                      ? "border-[#0F3D2E] bg-[#ECFDF5] ring-2 ring-[#0F3D2E]/25 shadow-xs"
                      : "border-[#E5DEC9] bg-[#FBF8F2] hover:bg-white"
                  }`}
                >
                  {icon}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-sm font-semibold text-[#0F3D2E]">Display Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-2.5 text-base"
              required
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-sm font-semibold text-[#0F3D2E]">Email Address</label>
              <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-bold text-[#92400E]">
                Private to you
              </span>
            </div>
            <input
              type="email"
              value={profile?.email || user.email}
              readOnly
              className="mt-1.5 w-full cursor-not-allowed rounded-xl border border-[#E5DEC9] bg-[#F3EFE6] px-4 py-2.5 text-base text-[#4A5D55]"
            />
            <p className="mt-1.5 text-xs text-[#6B7D75]">
              Your email is never shown to other participants in group lists.
            </p>
          </div>

          <div>
            <label htmlFor="profile-about" className="text-sm font-semibold text-[#0F3D2E]">
              About
            </label>
            <textarea
              id="profile-about"
              rows={3}
              placeholder="Add hobbies and interests"
              value={aboutMe}
              onChange={(e) => setAboutMe(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] p-3 text-sm focus:border-[#0F3D2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/15"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-[#0F3D2E] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#0B2B20] disabled:opacity-50"
          >
            {busy ? "Saving..." : "Save Profile"}
          </button>
        </form>

        {/* Groups & Wishlists Overview */}
        <div className="space-y-6 lg:col-span-2">
          <div className="rounded-2xl border border-[#E5DEC9] bg-white p-6 shadow-xs">
            <h2 className="text-xl font-bold text-[#0F3D2E]">Joined Groups ({groups.length})</h2>
            {groups.length === 0 ? (
              <p className="mt-2 text-sm text-[#6B7D75]">You haven&apos;t joined any groups yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {groups.map((g) => (
                  <li key={g.groupId}>
                    <button
                      type="button"
                      onClick={() => onOpenGroup(g.groupId)}
                      className="flex w-full items-center justify-between rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] px-4 py-3 text-left text-sm hover:border-[#0F3D2E]"
                    >
                      <span className="min-w-0 flex-1 break-words font-semibold text-[#0F3D2E] [overflow-wrap:anywhere]">{g.groupName || g.groupId}</span>
                      <span className="ml-2 shrink-0 font-semibold text-[#9F1239]">Open →</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-[#E5DEC9] bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-[#0F3D2E]">My Wishlists ({wishlists.length})</h2>
              <button
                type="button"
                onClick={() => onNavigate("wishlists")}
                className="text-sm font-semibold text-[#9F1239] hover:underline"
              >
                Manage →
              </button>
            </div>
            {wishlists.length === 0 ? (
              <p className="mt-2 text-sm text-[#6B7D75]">No saved wishlists yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {wishlists.map((w) => (
                  <li
                    key={w.wishlistId}
                    className="rounded-xl border border-[#E5DEC9] bg-[#FBF8F2] px-4 py-3 text-sm"
                  >
                    <p className="break-words font-semibold text-[#172621] [overflow-wrap:anywhere]">{w.title}</p>
                    <p className="text-xs text-[#6B7D75]">{(w.items || []).length} item(s)</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
