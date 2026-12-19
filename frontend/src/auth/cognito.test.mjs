import test from "node:test";
import assert from "node:assert/strict";

import {
  CognitoAuthError,
  cognitoConfirmSignUp,
  cognitoRefreshSession,
  cognitoSignIn,
  cognitoSignUp,
  isCognitoConfigured,
} from "./cognito.js";
import { decodeJwtPayload, extractUserFromIdToken, isJwtExpired } from "./jwt.js";
import { apiRequest, registerTokenRefresher } from "../api/client.js";

function makeJwt(claims) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${header}.${body}.fakesig`;
}

const SAMPLE_CONFIG = {
  region: "ap-south-2",
  userPoolId: "ap-south-2_TestPool",
  clientId: "test-web-client-id",
};

test("isCognitoConfigured requires region and clientId and never requires secrets", () => {
  assert.equal(
    isCognitoConfigured({ VITE_COGNITO_REGION: "ap-south-2", VITE_COGNITO_CLIENT_ID: "abc123" }),
    true
  );
  assert.equal(isCognitoConfigured({ VITE_COGNITO_REGION: "ap-south-2", VITE_COGNITO_CLIENT_ID: "" }), false);
});

test("JWT helpers extract Cognito ID token claims and expiry accurately", () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const pastExp = Math.floor(Date.now() / 1000) - 120;

  const validToken = makeJwt({
    sub: "cognito-uuid-123",
    email: "Priya@Example.com",
    name: "Priya Sharma",
    aud: "test-web-client-id",
    token_use: "id",
    exp: futureExp,
  });

  const payload = decodeJwtPayload(validToken);
  assert.equal(payload.sub, "cognito-uuid-123");
  assert.equal(isJwtExpired(validToken), false);

  const user = extractUserFromIdToken(validToken);
  assert.equal(user.userId, "cognito-uuid-123");
  assert.equal(user.email, "priya@example.com");
  assert.equal(user.name, "Priya Sharma");

  const expiredToken = makeJwt({ sub: "cognito-uuid-123", exp: pastExp });
  assert.equal(isJwtExpired(expiredToken), true);
});

test("Cognito sign-up, confirmation, and sign-in store ID token without client secrets", async () => {
  const calls = [];
  const exp = Math.floor(Date.now() / 1000) + 1800;
  const idToken = makeJwt({
    sub: "sub-new-user",
    email: "ananya@example.com",
    name: "Ananya",
    aud: SAMPLE_CONFIG.clientId,
    token_use: "id",
    exp,
  });

  const mockFetch = async (url, init) => {
    calls.push({ url, target: init.headers["X-Amz-Target"], body: JSON.parse(init.body) });
    const target = init.headers["X-Amz-Target"];
    if (target.endsWith(".SignUp")) {
      return {
        ok: true,
        json: async () => ({ UserConfirmed: false, UserSub: "sub-new-user" }),
      };
    }
    if (target.endsWith(".ConfirmSignUp")) {
      return { ok: true, json: async () => ({}) };
    }
    if (target.endsWith(".InitiateAuth")) {
      return {
        ok: true,
        json: async () => ({
          AuthenticationResult: {
            IdToken: idToken,
            AccessToken: "access-token-not-used-for-apigw",
            RefreshToken: "refresh-token-xyz",
          },
        }),
      };
    }
    throw new Error(`Unexpected Cognito call: ${target}`);
  };

  const signUpRes = await cognitoSignUp(
    { name: "Ananya", email: "Ananya@Example.com", password: "secret" },
    SAMPLE_CONFIG,
    mockFetch
  );
  assert.equal(signUpRes.confirmationRequired, true);
  assert.equal("SecretHash" in calls[0].body, false);

  const session = await cognitoConfirmSignUp(
    { email: "ananya@example.com", code: "123456", password: "secret", name: "Ananya" },
    SAMPLE_CONFIG,
    mockFetch
  );
  assert.equal(session.idToken, idToken);
  assert.equal(session.refreshToken, "refresh-token-xyz");
  assert.equal(session.userId, "sub-new-user");
  assert.equal(calls[2].body.AuthFlow, "USER_PASSWORD_AUTH");
});

test("Cognito maps wrong password and unconfirmed user errors cleanly", async () => {
  const mockErrFetch = (type, message) => async () => ({
    ok: false,
    json: async () => ({ __type: type, message }),
  });

  await assert.rejects(
    () =>
      cognitoSignIn(
        { email: "a@example.com", password: "wrongpw" },
        SAMPLE_CONFIG,
        mockErrFetch("NotAuthorizedException", "Incorrect username or password.")
      ),
    (err) => err instanceof CognitoAuthError && err.code === "NotAuthorizedException"
  );

  await assert.rejects(
    () =>
      cognitoSignIn(
        { email: "a@example.com", password: "secret" },
        SAMPLE_CONFIG,
        mockErrFetch("UserNotConfirmedException", "User is not confirmed.")
      ),
    (err) => err instanceof CognitoAuthError && err.code === "UserNotConfirmedException"
  );
});

test("apiRequest sends Bearer ID token, never sends X-Dev headers, and refreshes expired tokens", async () => {
  const expiredToken = makeJwt({ sub: "sub-1", exp: Math.floor(Date.now() / 1000) - 30 });
  const freshToken = makeJwt({ sub: "sub-1", email: "u@example.com", name: "User", exp: Math.floor(Date.now() / 1000) + 3600 });

  const unregister = registerTokenRefresher(async (user) => {
    return cognitoRefreshSession(
      { refreshToken: user.refreshToken, fallbackName: user.name, fallbackEmail: user.email },
      SAMPLE_CONFIG,
      async () => ({
        ok: true,
        json: async () => ({
          AuthenticationResult: { IdToken: freshToken, AccessToken: "fresh-access" },
        }),
      })
    );
  });

  let capturedHeaders = null;
  try {
    const res = await apiRequest("/me", {
      apiBase: "https://example.execute-api.ap-south-2.amazonaws.com",
      user: { userId: "sub-1", name: "User", email: "u@example.com", idToken: expiredToken, refreshToken: "ref-1" },
      fetchImpl: async (_url, init) => {
        capturedHeaders = init.headers;
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    assert.equal(res.ok, true);
    assert.equal(capturedHeaders.Authorization, `Bearer ${freshToken}`);
    assert.equal("X-Dev-User-Id" in capturedHeaders, false);
    assert.equal("X-Dev-Email" in capturedHeaders, false);

    // Reject unauthenticated requests properly (401)
    await assert.rejects(
      () =>
        apiRequest("/me", {
          apiBase: "https://example.execute-api.ap-south-2.amazonaws.com",
          fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: "Unauthorized" }) }),
        }),
      (err) => err.status === 401
    );

    // Normalize trailing slash on VITE_API_URL and send only CORS-allowed headers
    let requestedUrl = null;
    await apiRequest("/groups", {
      apiBase: "https://example.execute-api.ap-south-2.amazonaws.com/",
      user: { userId: "sub-1", name: "User", email: "u@example.com", idToken: freshToken },
      fetchImpl: async (url, init) => {
        requestedUrl = url;
        assert.deepEqual(Object.keys(init.headers).sort(), ["Authorization", "Content-Type"]);
        return { ok: true, status: 200, json: async () => ({ groups: [] }) };
      },
    });
    assert.equal(requestedUrl, "https://example.execute-api.ap-south-2.amazonaws.com/groups");
  } finally {
    unregister();
  }
});
