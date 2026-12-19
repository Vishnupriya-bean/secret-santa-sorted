import { isJwtExpired } from "./jwt.js";

/**
 * Local development session helper (only used when Cognito env vars are unset in DEV mode).
 * Production builds authenticate directly with Amazon Cognito via cognito.js.
 */
export async function localSignIn({ name, email, password }, apiBase = "http://127.0.0.1:8000", fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(`${apiBase}/auth/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Could not sign in.");
  }
  return {
    userId: data.userId,
    name: data.name,
    email: data.email,
    idToken: data.idToken,
    refreshToken: null,
    accessToken: null,
    expiresAt: null,
    authMode: "local",
  };
}

export function isLocalTokenValid(user) {
  return Boolean(user?.idToken) && !isJwtExpired(user.idToken, 0);
}
