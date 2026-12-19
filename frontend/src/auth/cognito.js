import { extractUserFromIdToken } from "./jwt.js";

export function readCognitoConfig(env = import.meta.env) {
  const region = (env?.VITE_COGNITO_REGION || "").trim();
  const userPoolId = (env?.VITE_COGNITO_USER_POOL_ID || "").trim();
  const clientId = (env?.VITE_COGNITO_CLIENT_ID || "").trim();
  return { region, userPoolId, clientId };
}

export function isCognitoConfigured(env = import.meta.env) {
  const cfg = readCognitoConfig(env);
  return Boolean(cfg.region && cfg.clientId);
}

export class CognitoAuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CognitoAuthError";
    this.code = code;
  }
}

function mapCognitoError(errorType, rawMessage) {
  const code = String(errorType || "").split("#").pop();
  switch (code) {
    case "NotAuthorizedException":
      return new CognitoAuthError(code, "Incorrect email or password.");
    case "UserNotFoundException":
      return new CognitoAuthError(code, "No account found for this email address.");
    case "UserNotConfirmedException":
      return new CognitoAuthError(code, "Please enter the verification code sent to your email.");
    case "UsernameExistsException":
      return new CognitoAuthError(code, "An account with this email already exists. Try signing in instead.");
    case "InvalidPasswordException":
      return new CognitoAuthError(code, "Password must be at least 6 characters.");
    case "CodeMismatchException":
      return new CognitoAuthError(code, "That verification code is incorrect.");
    case "ExpiredCodeException":
      return new CognitoAuthError(code, "That verification code has expired. Request a new code.");
    case "LimitExceededException":
    case "TooManyRequestsException":
      return new CognitoAuthError(code, "Too many attempts. Please wait a moment and try again.");
    case "InvalidParameterException":
      return new CognitoAuthError(code, rawMessage || "Please check your details and try again.");
    default:
      return new CognitoAuthError(code || "CognitoError", rawMessage || "Could not sign in. Please try again.");
  }
}

async function callCognito(action, payload, config, fetchImpl = globalThis.fetch) {
  if (!config?.region || !config?.clientId) {
    throw new CognitoAuthError("ConfigError", "Authentication is not configured for this environment.");
  }
  const endpoint = `https://cognito-idp.${config.region}.amazonaws.com/`;
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": `AWSCognitoIdentityProviderService.${action}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw mapCognitoError(data.__type, data.message);
  }
  return data;
}

function buildSessionFromResult(authResult, fallbackName = "", fallbackEmail = "") {
  const idToken = authResult?.IdToken;
  if (!idToken) {
    throw new CognitoAuthError("MissingToken", "Did not receive a valid Cognito ID token.");
  }
  const claims = extractUserFromIdToken(idToken, fallbackName, fallbackEmail);
  return {
    ...claims,
    idToken,
    accessToken: authResult.AccessToken || null,
    refreshToken: authResult.RefreshToken || null,
    authMode: "cognito",
  };
}

export async function cognitoSignIn({ email, password, name = "" }, config, fetchImpl = globalThis.fetch) {
  const cleanEmail = email.trim().toLowerCase();
  const data = await callCognito(
    "InitiateAuth",
    {
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: config.clientId,
      AuthParameters: {
        USERNAME: cleanEmail,
        PASSWORD: password,
      },
    },
    config,
    fetchImpl
  );
  if (data.ChallengeName) {
    throw new CognitoAuthError(data.ChallengeName, "Additional sign-in verification is required.");
  }
  return buildSessionFromResult(data.AuthenticationResult, name, cleanEmail);
}

export async function cognitoSignUp({ email, password, name }, config, fetchImpl = globalThis.fetch) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  const signUpRes = await callCognito(
    "SignUp",
    {
      ClientId: config.clientId,
      Username: cleanEmail,
      Password: password,
      UserAttributes: [
        { Name: "email", Value: cleanEmail },
        { Name: "name", Value: cleanName },
      ],
    },
    config,
    fetchImpl
  );

  if (signUpRes.UserConfirmed) {
    return cognitoSignIn({ email: cleanEmail, password, name: cleanName }, config, fetchImpl);
  }
  return {
    confirmationRequired: true,
    email: cleanEmail,
    name: cleanName,
  };
}

export async function cognitoConfirmSignUp(
  { email, code, password, name = "" },
  config,
  fetchImpl = globalThis.fetch
) {
  const cleanEmail = email.trim().toLowerCase();
  await callCognito(
    "ConfirmSignUp",
    {
      ClientId: config.clientId,
      Username: cleanEmail,
      ConfirmationCode: String(code || "").trim(),
    },
    config,
    fetchImpl
  );
  return cognitoSignIn({ email: cleanEmail, password, name }, config, fetchImpl);
}

export async function cognitoResendCode({ email }, config, fetchImpl = globalThis.fetch) {
  const cleanEmail = email.trim().toLowerCase();
  return callCognito(
    "ResendConfirmationCode",
    {
      ClientId: config.clientId,
      Username: cleanEmail,
    },
    config,
    fetchImpl
  );
}

export async function cognitoRefreshSession(
  { refreshToken, fallbackName = "", fallbackEmail = "" },
  config,
  fetchImpl = globalThis.fetch
) {
  if (!refreshToken) {
    throw new CognitoAuthError("MissingRefreshToken", "Session expired. Please sign in again.");
  }
  const data = await callCognito(
    "InitiateAuth",
    {
      AuthFlow: "REFRESH_TOKEN_AUTH",
      ClientId: config.clientId,
      AuthParameters: {
        REFRESH_TOKEN: refreshToken,
      },
    },
    config,
    fetchImpl
  );
  const refreshed = buildSessionFromResult(data.AuthenticationResult, fallbackName, fallbackEmail);
  return {
    ...refreshed,
    refreshToken: refreshed.refreshToken || refreshToken,
  };
}

export async function cognitoGlobalSignOut(accessToken, config, fetchImpl = globalThis.fetch) {
  if (!accessToken || !config?.region || !config?.clientId) return;
  try {
    await callCognito("GlobalSignOut", { AccessToken: accessToken }, config, fetchImpl);
  } catch {
    // Ignore errors when token is already expired or revoked.
  }
}
