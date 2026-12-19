import { useEffect, useState } from "react";
import { apiRequest } from "./api/client.js";
import { AuthProvider, useAuth } from "./auth/AuthContext.jsx";
import LeaveFeedbackModal from "./components/LeaveModal.jsx";
import { PageSkeleton } from "./components/LoadingSkeleton.jsx";
import NotificationBell from "./components/NotificationBell.jsx";
import WinterBackdrop from "./components/WinterBackdrop.jsx";
import AboutPage from "./pages/AboutPage.jsx";
import GroupRoomPage from "./pages/GroupRoomPage.jsx";
import HomePage from "./pages/HomePage.jsx";
import MyGroupsPage from "./pages/MyGroupsPage.jsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import WishlistsPage from "./pages/WishlistsPage.jsx";

const NAV_ITEMS = [
  { id: "home", label: "Home" },
  { id: "groups", label: "My Groups" },
  { id: "wishlists", label: "My Wishlists" },
  { id: "about", label: "About" },
];

function parseRoute(pathname = window.location.pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/groups") return { page: "groups", groupId: null };
  if (clean.startsWith("/groups/")) {
    const gid = decodeURIComponent(clean.slice("/groups/".length));
    return gid ? { page: "groups", groupId: gid } : { page: "groups", groupId: null };
  }
  if (clean === "/wishlists") return { page: "wishlists", groupId: null };
  if (clean === "/profile") return { page: "profile", groupId: null };
  if (clean === "/about") return { page: "about", groupId: null };
  return { page: "home", groupId: null };
}

function buildPath(page, groupId = null) {
  if (groupId) return `/groups/${encodeURIComponent(groupId)}`;
  if (page === "groups") return "/groups";
  if (page === "wishlists") return "/wishlists";
  if (page === "profile") return "/profile";
  if (page === "about") return "/about";
  return "/";
}

function GiftIcon({ className = "h-5 w-5" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13" />
      <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
    </svg>
  );
}

function ProfileAvatarIcon({ avatar }) {
  if (avatar) {
    return <span className="text-xl leading-none">{avatar}</span>;
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className="h-5 w-5"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6v1H4v-1Z" />
    </svg>
  );
}

const inFlightAutoJoins = new Map();

async function resolveAutoJoin(currentUser, inviteCode) {
  const code = inviteCode.trim().toUpperCase();
  const key = `${currentUser.userId}:${code}`;
  if (inFlightAutoJoins.has(key)) {
    return inFlightAutoJoins.get(key);
  }
  const task = (async () => {
    const me = await apiRequest("/me", { user: currentUser });
    const existing = (me.groups || []).find(
      (g) => (g.inviteCode || "").toUpperCase() === code
    );
    if (existing) {
      return { me, group: existing, joinedNow: false };
    }
    const res = await apiRequest("/groups/join", {
      method: "POST",
      user: currentUser,
      body: { inviteCode: code },
    });
    const refreshedMe = await apiRequest("/me", { user: currentUser });
    return { me: refreshedMe, group: res.group, joinedNow: true };
  })();
  inFlightAutoJoins.set(key, task);
  try {
    return await task;
  } finally {
    inFlightAutoJoins.delete(key);
  }
}

function MainShell() {
  const {
    user,
    isCognitoMode,
    pendingVerification,
    sessionExpiredMsg,
    signIn,
    signUp,
    confirmVerification,
    resendVerificationCode,
    cancelVerification,
    signOut,
  } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [verificationNotice, setVerificationNotice] = useState("");
  const [canOfferSignUp, setCanOfferSignUp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authField, setAuthField] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const initialRoute = parseRoute(window.location.pathname);
  const [page, setPage] = useState(initialRoute.page);
  const [activeGroupId, setActiveGroupId] = useState(initialRoute.groupId);

  const [profile, setProfile] = useState(null);
  const [groups, setGroups] = useState([]);
  const [wishlists, setWishlists] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [accountLoading, setAccountLoading] = useState(false);
  const [pendingLeaveFeedback, setPendingLeaveFeedback] = useState(null);
  const [leaveNotice, setLeaveNotice] = useState("");
  const [inviteJoinError, setInviteJoinError] = useState("");
  const [pendingInvite, setPendingInvite] = useState(
    () => new URLSearchParams(window.location.search).get("join")?.trim().toUpperCase() || ""
  );

  useEffect(() => {
    const handlePopState = () => {
      const next = parseRoute(window.location.pathname);
      setPage(next.page);
      setActiveGroupId(next.groupId);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const loadAccountData = async (currentUser = user, showLoader = false) => {
    if (!currentUser) return;
    if (showLoader) setAccountLoading(true);
    try {
      const me = await apiRequest("/me", { user: currentUser });
      setProfile(me.profile);
      setGroups(me.groups || []);
      setWishlists(me.wishlists || []);
      setNotifications(me.notifications || []);
    } catch {
      // Keep UI responsive if request fails
    } finally {
      if (showLoader) setAccountLoading(false);
    }
  };

  useEffect(() => {
    if (!user) {
      setProfile(null);
      setGroups([]);
      setWishlists([]);
      setNotifications([]);
      setAccountLoading(false);
      return;
    }

    let cancelled = false;
    const initSignedInSession = async () => {
      setAccountLoading(true);
      setInviteJoinError("");
      const codeToJoin =
        pendingInvite || new URLSearchParams(window.location.search).get("join")?.trim().toUpperCase() || "";

      try {
        if (codeToJoin) {
          try {
            const { me, group } = await resolveAutoJoin(user, codeToJoin);
            if (cancelled) return;
            setProfile(me.profile);
            setGroups(me.groups || []);
            setWishlists(me.wishlists || []);
            setNotifications(me.notifications || []);
            setPage("groups");
            setActiveGroupId(group.groupId);
            setPendingInvite("");
            window.history.replaceState({}, "", buildPath("groups", group.groupId));
            return;
          } catch (err) {
            if (cancelled) return;
            setInviteJoinError(err.message || "Could not join with that invite link.");
            setPendingInvite("");
            window.history.replaceState({}, "", buildPath(page, activeGroupId));
          }
        }

        const me = await apiRequest("/me", { user });
        if (cancelled) return;
        setProfile(me.profile);
        setGroups(me.groups || []);
        setWishlists(me.wishlists || []);
        setNotifications(me.notifications || []);
      } catch {
        // Keep UI responsive if request fails
      } finally {
        if (!cancelled) setAccountLoading(false);
      }
    };

    initSignedInSession();
    const intervalId = setInterval(() => {
      if (!cancelled) loadAccountData(user);
    }, 8000);
    const onFocus = () => {
      if (!cancelled) loadAccountData(user);
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
    };
  }, [user?.userId]);

  const feedbackStorageKey = (uid) => `ss_leave_feedback_filled:${uid}`;

  const navigateTo = (targetPage, { replace = false } = {}) => {
    setActiveGroupId(null);
    setPage(targetPage);
    const nextPath = buildPath(targetPage, null);
    const nextUrl = !user && window.location.search ? `${nextPath}${window.location.search}` : nextPath;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history[replace ? "replaceState" : "pushState"]({}, "", nextUrl);
    }
  };

  const openGroup = (gid, { replace = false } = {}) => {
    setPage("groups");
    setActiveGroupId(gid);
    const nextPath = buildPath("groups", gid);
    if (window.location.pathname !== nextPath) {
      window.history[replace ? "replaceState" : "pushState"]({}, "", nextPath);
    }
  };

  const handleLeftGroup = async ({ groupId, groupName, repaired }) => {
    navigateTo("home", { replace: true });
    setLeaveNotice(
      repaired
        ? `You left "${groupName}". Remaining Secret Santa matches were updated automatically.`
        : `You left "${groupName}".`
    );
    await loadAccountData(user);
    let alreadyFilled = false;
    try {
      alreadyFilled = localStorage.getItem(feedbackStorageKey(user.userId)) === "1";
    } catch {
      alreadyFilled = false;
    }
    if (!alreadyFilled) {
      setPendingLeaveFeedback({ groupId, groupName });
    }
  };

  const handleSubmitLeaveFeedback = async ({ groupId, reason, websiteFeedback }) => {
    await apiRequest(`/groups/${groupId}/leave-feedback`, {
      method: "PUT",
      user,
      body: { reason, websiteFeedback },
    });
    try {
      localStorage.setItem(feedbackStorageKey(user.userId), "1");
    } catch {
      // Ignore storage failures.
    }
    setPendingLeaveFeedback(null);
    setLeaveNotice("Thank you for sharing your feedback!");
  };

  if (!user) {
    return (
      <div className="relative min-h-screen">
        <WinterBackdrop />
        <header className="border-b border-[#E5DEC9] bg-white/95 backdrop-blur-xs">
          <div className="h-1 bg-gradient-to-r from-[#0F3D2E] via-[#D4A338] to-[#9F1239]" />
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
            <button
              type="button"
              onClick={() => navigateTo("home")}
              className="inline-flex items-center gap-2.5 font-display text-xl font-bold text-[#0F3D2E]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#9F1239] text-white">
                <GiftIcon className="h-5 w-5" />
              </span>
              <span>Secret Santa</span>
            </button>
            {page === "about" && (
              <button
                type="button"
                onClick={() => navigateTo("home")}
                className="rounded-xl border border-[#D8CEB8] px-4 py-2 text-sm font-semibold text-[#0F3D2E] hover:bg-[#F3EFE6]"
              >
                ← Back to Sign In
              </button>
            )}
          </div>
        </header>

        <main
          className={`mx-auto max-w-6xl px-5 sm:px-8 ${
            page === "about"
              ? "py-8 sm:py-10"
              : "flex min-h-[calc(100vh-4.25rem)] items-center py-6 sm:py-8"
          }`}
        >
          {page === "about" ? (
            <AboutPage />
          ) : (
            <div className="animate-page grid w-full items-center gap-8 lg:grid-cols-12 lg:gap-10">
              <div className="animate-fade-up space-y-4 lg:col-span-7">
                <div className="overflow-hidden rounded-3xl border border-[#E5DEC9] bg-white shadow-md">
                  <img
                    src="/images/hero-exchange.jpg"
                    alt="Warm editorial Christmas gift exchange flat-lay with wrapped presents and wax-sealed invitation"
                    className="h-44 w-full object-cover transition-transform duration-500 hover:scale-[1.02] sm:h-52"
                  />
                </div>
                <div>
                  <span className="inline-flex items-center rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-bold text-[#92400E]">
                    Gift Exchanges Made Simple
                  </span>
                  <h1 className="mt-2.5 text-3xl font-bold leading-tight text-[#0F3D2E] sm:text-4xl lg:text-[2.6rem]">
                    Make Christmas gifting magical.
                  </h1>
                  <p className="mt-2.5 max-w-xl text-base leading-relaxed text-[#4A5D55]">
                    Plan a Secret Santa with friends, share wishlists privately, and reveal matches without spoiling
                    the surprise.
                  </p>

                  <div className="mt-4 flex flex-wrap gap-3 text-sm font-semibold text-[#0F3D2E]">
                    <button
                      type="button"
                      onClick={() => navigateTo("about")}
                      className="rounded-xl border border-[#0F3D2E] bg-white px-5 py-2.5 transition hover:bg-[#ECFDF5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D2E]/30"
                    >
                      Learn How It Works →
                    </button>
                  </div>
                </div>
              </div>

              <div
                className="animate-fade-up rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-xl sm:p-7 lg:col-span-5"
                style={{ animationDelay: "90ms" }}
              >
                {pendingVerification ? (
                  <form
                    className="space-y-3.5"
                    noValidate
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (authBusy) return;
                      const cleanCode = verificationCode.trim();
                      if (!cleanCode) {
                        setAuthError("Please enter the 6-digit verification code sent to your email.");
                        setAuthField("code");
                        return;
                      }
                      setAuthError("");
                      setAuthField("");
                      setAuthBusy(true);
                      try {
                        await confirmVerification({ code: cleanCode, password });
                        setPassword("");
                        setVerificationCode("");
                        setVerificationNotice("");
                      } catch (err) {
                        setAuthError(err.message || "Could not verify code.");
                        setAuthField("code");
                      } finally {
                        setAuthBusy(false);
                      }
                    }}
                  >
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#9F1239]">Verify Your Email</p>
                      <h2 className="mt-1 text-xl font-bold text-[#0F3D2E]">Check your inbox</h2>
                      <p className="mt-1 text-sm text-[#4A5D55]">
                        We sent a 6-digit code to <strong>{pendingVerification.email}</strong>.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="verify-code" className="sr-only">
                        Verification Code
                      </label>
                      <input
                        id="verify-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="Enter 6-digit verification code"
                        value={verificationCode}
                        onChange={(e) => {
                          setVerificationCode(e.target.value);
                          if (authError) {
                            setAuthError("");
                            setAuthField("");
                          }
                        }}
                        className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-3 text-sm tracking-widest text-[#172621] transition placeholder:tracking-normal placeholder:text-[#6B7D75] focus:border-[#0F3D2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/20"
                        required
                      />
                      {authError && (
                        <p role="alert" className="mt-1 pl-1 text-xs font-medium text-[#9F1239]">
                          *{authError}
                        </p>
                      )}
                      {verificationNotice && !authError && (
                        <p role="status" className="mt-1 pl-1 text-xs font-medium text-[#065F46]">
                          {verificationNotice}
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={authBusy}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#9F1239] py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#881337] disabled:opacity-60"
                    >
                      {authBusy ? "Verifying..." : "Verify & Sign In →"}
                    </button>

                    <div className="flex items-center justify-between pt-1 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={async () => {
                          setAuthError("");
                          try {
                            await resendVerificationCode();
                            setVerificationNotice("New verification code sent.");
                          } catch (err) {
                            setAuthError(err.message || "Could not resend code.");
                          }
                        }}
                        className="text-[#0F3D2E] hover:underline"
                      >
                        Resend code
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError("");
                          setVerificationNotice("");
                          setVerificationCode("");
                          cancelVerification();
                        }}
                        className="text-[#6B7D75] hover:text-[#172621] hover:underline"
                      >
                        ← Back
                      </button>
                    </div>
                  </form>
                ) : (
                <form
                  className="space-y-3.5"
                  noValidate
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (authBusy) return;
                    const cleanName = name.trim();
                    const cleanEmail = email.trim();
                    if (!cleanName) {
                      setAuthError("Please enter your name so your group knows who joined.");
                      setAuthField("name");
                      document.getElementById("signin-name")?.focus();
                      return;
                    }
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
                      setAuthError("Please enter a valid email address.");
                      setAuthField("email");
                      document.getElementById("signin-email")?.focus();
                      return;
                    }
                    if (password.length < 6) {
                      setAuthError("Password must be at least 6 characters.");
                      setAuthField("password");
                      document.getElementById("signin-password")?.focus();
                      return;
                    }
                    setAuthError("");
                    setAuthField("");
                    setCanOfferSignUp(false);
                    setAuthBusy(true);
                    try {
                      const result = await signIn({ name: cleanName, email: cleanEmail, password });
                      if (!result?.confirmationRequired) {
                        setPassword("");
                      }
                    } catch (err) {
                      const msg = err.message || "Could not sign in.";
                      setAuthError(msg);
                      setAuthField(msg.toLowerCase().includes("password") ? "password" : "general");
                      if (isCognitoMode && err?.code === "NotAuthorizedException") {
                        setCanOfferSignUp(true);
                      }
                    } finally {
                      setAuthBusy(false);
                    }
                  }}
                >
                  <div>
                    <label htmlFor="signin-name" className="sr-only">
                      Your Name
                    </label>
                    <input
                      id="signin-name"
                      type="text"
                      autoComplete="name"
                      placeholder="Your Name"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (authError) {
                          setAuthError("");
                          setAuthField("");
                          setCanOfferSignUp(false);
                        }
                      }}
                      aria-invalid={Boolean(authError && authField === "name")}
                      className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-3 text-sm text-[#172621] transition placeholder:text-[#6B7D75] focus:border-[#0F3D2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/20"
                      required
                    />
                    {authError && authField === "name" && (
                      <p role="alert" className="mt-1 pl-1 text-xs font-medium text-[#9F1239]">
                        *{authError}
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="signin-email" className="sr-only">
                      Email Address
                    </label>
                    <input
                      id="signin-email"
                      type="email"
                      autoComplete="email"
                      placeholder="Email Address (kept private)"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (authError) {
                          setAuthError("");
                          setAuthField("");
                          setCanOfferSignUp(false);
                        }
                      }}
                      aria-invalid={Boolean(authError && authField === "email")}
                      className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-3 text-sm text-[#172621] transition placeholder:text-[#6B7D75] focus:border-[#0F3D2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/20"
                      required
                    />
                    {authError && authField === "email" && (
                      <p role="alert" className="mt-1 pl-1 text-xs font-medium text-[#9F1239]">
                        *{authError}
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="signin-password" className="sr-only">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="signin-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="Password (min 6 characters)"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (authError) {
                            setAuthError("");
                            setAuthField("");
                            setCanOfferSignUp(false);
                          }
                        }}
                        aria-invalid={Boolean(authError && authField === "password")}
                        className="w-full rounded-xl border border-[#D8CEB8] bg-[#FBF8F2] px-4 py-3 pr-16 text-sm text-[#172621] transition placeholder:text-[#6B7D75] focus:border-[#0F3D2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D2E]/20"
                        minLength={6}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#4A5D55] hover:text-[#0F3D2E]"
                      >
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                    {authError && (authField === "password" || authField === "general" || !authField) && (
                      <p role="alert" className="mt-1 pl-1 text-xs font-medium text-[#9F1239]">
                        *{authError}
                      </p>
                    )}
                    {canOfferSignUp && (
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={async () => {
                          setAuthError("");
                          setAuthField("");
                          setCanOfferSignUp(false);
                          setAuthBusy(true);
                          try {
                            const res = await signUp({
                              name: name.trim(),
                              email: email.trim(),
                              password,
                            });
                            if (!res?.confirmationRequired) {
                              setPassword("");
                            }
                          } catch (err) {
                            setAuthError(err.message || "Could not create account.");
                            setAuthField("general");
                          } finally {
                            setAuthBusy(false);
                          }
                        }}
                        className="mt-1 pl-1 text-xs font-semibold text-[#0F3D2E] underline hover:text-[#0B2B20]"
                      >
                        New to Secret Santa? Create an account with this email
                      </button>
                    )}
                    {!authError && sessionExpiredMsg && (
                      <p role="status" className="mt-1.5 pl-1 text-xs font-medium text-[#92400E]">
                        {sessionExpiredMsg}
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#9F1239] py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#881337] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9F1239]/40 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {authBusy ? (
                      <>
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                          aria-hidden="true"
                        />
                        <span>Getting Started...</span>
                      </>
                    ) : (
                      "Get Started →"
                    )}
                  </button>

                  <p className="flex items-center justify-center gap-1.5 pt-1 text-center text-xs text-[#6B7D75]">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-3.5 w-3.5 shrink-0 text-[#0F3D2E]"
                      aria-hidden="true"
                    >
                      <rect x="3" y="11" width="18" height="11" rx="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    <span>Your email stays private · Never shared.</span>
                  </p>
                </form>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    );
  }

  const displayUser = {
    ...user,
    name: profile?.name || user.name,
    avatar: profile?.avatar || "",
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip">
      <WinterBackdrop />
      <header className="sticky top-0 z-30 border-b border-[#E5DEC9] bg-white/95 backdrop-blur-xs">
        <div className="h-1 bg-gradient-to-r from-[#0F3D2E] via-[#D4A338] to-[#9F1239]" />
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-8 lg:px-10">
          <button
            type="button"
            onClick={() => navigateTo("home")}
            className="inline-flex shrink-0 items-center gap-2.5 font-display text-lg font-bold text-[#0F3D2E] sm:text-xl"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#9F1239] text-white shadow-xs">
              <GiftIcon className="h-5 w-5" />
            </span>
            <span>Secret Santa</span>
          </button>

          <nav className="hidden items-center gap-1.5 md:flex">
            {NAV_ITEMS.map((item) => {
              const isActive = !activeGroupId && page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    isActive
                      ? "bg-[#0F3D2E] text-white shadow-xs"
                      : "text-[#4A5D55] hover:bg-[#ECFDF5] hover:text-[#0F3D2E]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <NotificationBell
              userId={user.userId}
              notifications={notifications}
              onOpen={() => loadAccountData(user)}
              onOpenGroup={(gid) => openGroup(gid)}
            />

            <button
              type="button"
              onClick={() => navigateTo("profile")}
              title="My Profile & Avatar"
              aria-label="My Profile"
              className={`group relative flex h-10 w-10 items-center justify-center rounded-full border-2 transition ${
                !activeGroupId && page === "profile"
                  ? "border-[#0F3D2E] bg-[#0F3D2E] text-[#FCD34D] ring-4 ring-[#0F3D2E]/15"
                  : displayUser.avatar
                  ? "border-[#D4A338] bg-[#FFFBEB] shadow-xs hover:scale-105 hover:border-[#0F3D2E]"
                  : "border-[#D4A338] bg-[#0F3D2E] text-[#FBF8F2] shadow-xs hover:scale-105 hover:bg-[#0B2B20]"
              }`}
            >
              <ProfileAvatarIcon avatar={displayUser.avatar} />
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#9F1239]"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo("home", { replace: true });
                signOut();
              }}
              className="rounded-xl border border-[#D8CEB8] px-3.5 py-2 text-sm font-semibold text-[#9F1239] hover:bg-[#FFF1F2]"
            >
              Sign out
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav className="flex items-center justify-around border-t border-[#EFE9DC] px-2 py-2 md:hidden">
          {[...NAV_ITEMS, { id: "profile", label: "Profile" }].map((item) => {
            const isActive = !activeGroupId && page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  isActive ? "bg-[#0F3D2E] text-white" : "text-[#4A5D55]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
        {inviteJoinError && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm font-semibold text-[#9F1239]"
          >
            <span>{inviteJoinError}</span>
            <button type="button" onClick={() => setInviteJoinError("")} className="text-xs underline">
              Dismiss
            </button>
          </div>
        )}
        {leaveNotice && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm font-semibold text-[#065F46]">
            <span>{leaveNotice}</span>
            <button type="button" onClick={() => setLeaveNotice("")} className="text-xs underline">
              Dismiss
            </button>
          </div>
        )}
        {accountLoading && !activeGroupId ? (
          <PageSkeleton />
        ) : activeGroupId ? (
          <GroupRoomPage
            key={`${activeGroupId}-${user.userId}`}
            user={displayUser}
            groupId={activeGroupId}
            onBack={() => {
              navigateTo("groups");
              loadAccountData(user);
            }}
            onActivity={() => loadAccountData(user)}
            onLeftGroup={handleLeftGroup}
          />
        ) : page === "groups" ? (
          <MyGroupsPage
            user={displayUser}
            groups={groups}
            onOpenGroup={(gid) => openGroup(gid)}
            onRefresh={() => loadAccountData(user)}
          />
        ) : page === "wishlists" ? (
          <WishlistsPage
            user={displayUser}
            wishlists={wishlists}
            onRefresh={() => loadAccountData(user)}
          />
        ) : page === "profile" ? (
          <ProfilePage
            user={displayUser}
            profile={profile}
            groups={groups}
            wishlists={wishlists}
            onProfileUpdated={(updated) => setProfile(updated)}
            onOpenGroup={(gid) => openGroup(gid)}
            onNavigate={navigateTo}
          />
        ) : page === "about" ? (
          <AboutPage />
        ) : (
          <HomePage
            user={displayUser}
            groups={groups}
            wishlists={wishlists}
            onNavigate={navigateTo}
            onOpenGroup={(gid) => openGroup(gid)}
            onRefresh={() => loadAccountData(user)}
          />
        )}
      </main>

      <LeaveFeedbackModal
        pendingLeave={pendingLeaveFeedback}
        onClose={() => setPendingLeaveFeedback(null)}
        onSubmitFeedback={handleSubmitLeaveFeedback}
      />

      <footer className="relative z-10 mt-16 border-t-2 border-[#D4A338]/40 bg-[#0B2B20] text-[#FBF8F2]">
        <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 lg:px-10 lg:py-12">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-12">
            {/* Brand & Holiday Note */}
            <div className="lg:col-span-5">
              <div className="inline-flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#9F1239] text-white shadow-sm">
                  <GiftIcon className="h-5 w-5" />
                </span>
                <span className="font-display text-xl font-bold text-white">Secret Santa</span>
              </div>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#D1FAE5]/85">
                Private wishlists, smart pair exclusions, and surprise match unwrapping built for friends and
                families near or far.
              </p>
              <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#FCD34D]/25 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-[#FCD34D]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#FCD34D]" aria-hidden="true" />
                Wishing you warm surprises and thoughtful gifts this holiday season.
              </p>
            </div>

            {/* Vertical Quick Navigation */}
            <div className="lg:col-span-3">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#FCD34D]">Explore</p>
              <nav aria-label="Footer navigation" className="mt-3.5 flex flex-col items-start gap-2.5 text-sm">
                <button
                  type="button"
                  onClick={() => navigateTo("home")}
                  className="text-[#D1FAE5]/90 transition hover:translate-x-0.5 hover:text-[#FCD34D]"
                >
                  Home
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo("groups")}
                  className="text-[#D1FAE5]/90 transition hover:translate-x-0.5 hover:text-[#FCD34D]"
                >
                  My Groups
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo("wishlists")}
                  className="text-[#D1FAE5]/90 transition hover:translate-x-0.5 hover:text-[#FCD34D]"
                >
                  My Wishlists
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo("profile")}
                  className="text-[#D1FAE5]/90 transition hover:translate-x-0.5 hover:text-[#FCD34D]"
                >
                  My Profile
                </button>
              </nav>
            </div>

            {/* Guide & Privacy Promise */}
            <div className="lg:col-span-4">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#FCD34D]">Guide &amp; Privacy</p>
              <div className="mt-3.5 flex flex-col items-start gap-2.5 text-sm">
                <button
                  type="button"
                  onClick={() => navigateTo("about")}
                  className="text-[#D1FAE5]/90 transition hover:translate-x-0.5 hover:text-[#FCD34D]"
                >
                  How It Works &amp; Privacy
                </button>
              </div>
              <div className="mt-4 rounded-2xl border border-white/10 bg-[#0F3D2E]/80 px-4 py-3 text-xs leading-relaxed text-[#D1FAE5]/85">
                Only you ever see who you are gifting. Organizers never see private Secret Santa pairings.
              </div>
            </div>
          </div>

          <div className="mt-9 flex flex-col items-center justify-between gap-2 border-t border-white/10 pt-5 text-xs text-[#D1FAE5]/65 sm:flex-row">
            <p>Secret Santa · Private Holiday Gift Exchanges</p>
            <p>Made for cozy winter celebrations</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainShell />
    </AuthProvider>
  );
}
