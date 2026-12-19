import { isJwtExpired } from "../auth/jwt.js";

const DEFAULT_API_BASE =
  import.meta.env?.VITE_API_URL || (import.meta.env?.DEV ? "http://127.0.0.1:8000" : "");

let _tokenRefresher = null;

export function registerTokenRefresher(fn) {
  _tokenRefresher = fn;
  return () => {
    if (_tokenRefresher === fn) {
      _tokenRefresher = null;
    }
  };
}

function notifyAuthExpired() {
  if (typeof globalThis.window?.dispatchEvent === "function" && typeof CustomEvent === "function") {
    globalThis.window.dispatchEvent(new CustomEvent("ss-auth-expired"));
  }
}

export async function apiRequest(
  path,
  { method = "GET", body, user, apiBase = DEFAULT_API_BASE, fetchImpl = globalThis.fetch } = {}
) {
  if (!apiBase) {
    throw new Error("Service address is not configured. Please check environment settings.");
  }

  let activeToken = user?.idToken || null;
  if (activeToken && isJwtExpired(activeToken, 60) && _tokenRefresher) {
    try {
      const refreshed = await _tokenRefresher(user);
      if (refreshed?.idToken) {
        activeToken = refreshed.idToken;
      }
    } catch {
      notifyAuthExpired();
      const err = new Error("Your session expired. Please sign in again.");
      err.status = 401;
      throw err;
    }
  }

  const headers = { "Content-Type": "application/json" };
  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }

  const normalizedBase = apiBase.replace(/\/+$/, "");
  const res = await fetchImpl(`${normalizedBase}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && user && !path.startsWith("/auth/")) {
      notifyAuthExpired();
    }
    const err = new Error(data.error || "Something went wrong. Please try again.");
    err.status = res.status;
    throw err;
  }
  return data;
}
