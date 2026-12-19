const API_BASE = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8000" : "");

export async function apiRequest(path, { method = "GET", body, user } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (user?.idToken) {
    headers.Authorization = `Bearer ${user.idToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && user && !path.startsWith("/auth/")) {
      window.dispatchEvent(new CustomEvent("ss-auth-expired"));
    }
    const err = new Error(data.error || "Something went wrong. Please try again.");
    err.status = res.status;
    throw err;
  }
  return data;
}
