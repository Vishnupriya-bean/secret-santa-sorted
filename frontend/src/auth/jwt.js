/**
 * Pure JWT payload helpers compatible with browser runtimes and Node.js.
 * Note: Signature verification is enforced on AWS by API Gateway CognitoAuthorizer.
 */

export function decodeJwtPayload(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    const jsonText = new TextDecoder().decode(bytes);
    return JSON.parse(jsonText);
  } catch {
    return null;
  }
}

export function isJwtExpired(token, bufferSeconds = 60) {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== "number") return false;
  const nowSec = Math.floor(Date.now() / 1000);
  return payload.exp <= nowSec + bufferSeconds;
}

export function extractUserFromIdToken(idToken, fallbackName = "", fallbackEmail = "") {
  const claims = decodeJwtPayload(idToken);
  if (!claims || !claims.sub) {
    throw new Error("Invalid authentication token received.");
  }
  return {
    userId: String(claims.sub),
    email: String(claims.email || fallbackEmail || "").trim().toLowerCase(),
    name: String(claims.name || fallbackName || "Santa Participant").trim(),
    expiresAt: typeof claims.exp === "number" ? claims.exp * 1000 : null,
  };
}
