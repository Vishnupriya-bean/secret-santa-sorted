import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { registerTokenRefresher } from "../api/client.js";
import {
  cognitoConfirmSignUp,
  cognitoGlobalSignOut,
  cognitoRefreshSession,
  cognitoResendCode,
  cognitoSignIn,
  cognitoSignUp,
  isCognitoConfigured,
  readCognitoConfig,
} from "./cognito.js";
import { isJwtExpired } from "./jwt.js";

const AuthContext = createContext(null);
const SESSION_KEY = "secret_santa_tab_user";

function getAuthMode() {
  if (isCognitoConfigured(import.meta.env)) return "cognito";
  if (import.meta.env?.DEV) return "local";
  return "unconfigured";
}

function readTabUser(mode) {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed?.idToken) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    // Discard sessions created under a different auth mode or an expired non-refreshable token.
    if (parsed.authMode && parsed.authMode !== mode) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    if (mode === "local" && isJwtExpired(parsed.idToken, 0)) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const authMode = getAuthMode();
  const cognitoConfig = readCognitoConfig(import.meta.env);
  const localApiBase =
    import.meta.env?.VITE_API_URL || (import.meta.env?.DEV ? "http://127.0.0.1:8000" : "");

  // Stored per browser tab in sessionStorage so multiple tabs can test as different users.
  const [user, setUser] = useState(() => readTabUser(authMode));
  const [pendingVerification, setPendingVerification] = useState(null);
  const [sessionExpiredMsg, setSessionExpiredMsg] = useState("");

  const persistUser = useCallback((nextUser) => {
    try {
      if (nextUser) {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(nextUser));
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // Ignore storage errors in restricted environments.
    }
    setUser(nextUser);
  }, []);

  const signOut = useCallback(() => {
    if (authMode === "cognito" && user?.accessToken) {
      cognitoGlobalSignOut(user.accessToken, cognitoConfig);
    }
    setPendingVerification(null);
    setSessionExpiredMsg("");
    persistUser(null);
  }, [authMode, user?.accessToken, cognitoConfig.region, cognitoConfig.clientId, persistUser]);

  const refreshActiveSession = useCallback(
    async (currentUser = user) => {
      if (authMode !== "cognito" || !currentUser?.refreshToken) {
        throw new Error("Session expired.");
      }
      const refreshed = await cognitoRefreshSession(
        {
          refreshToken: currentUser.refreshToken,
          fallbackName: currentUser.name,
          fallbackEmail: currentUser.email,
        },
        cognitoConfig
      );
      persistUser(refreshed);
      return refreshed;
    },
    [authMode, user, cognitoConfig.region, cognitoConfig.clientId, persistUser]
  );

  useEffect(() => {
    return registerTokenRefresher(refreshActiveSession);
  }, [refreshActiveSession]);

  useEffect(() => {
    const handleExpired = () => {
      setPendingVerification(null);
      persistUser(null);
      setSessionExpiredMsg("Your session expired. Please sign in again.");
    };
    window.addEventListener("ss-auth-expired", handleExpired);
    return () => window.removeEventListener("ss-auth-expired", handleExpired);
  }, [persistUser]);

  const signUp = async ({ name, email, password }) => {
    if (authMode === "unconfigured") {
      throw new Error("Authentication is not configured for this environment.");
    }
    if (import.meta.env?.DEV && authMode === "local") {
      const { localSignIn } = await import("./localAuth.js");
      const localUser = await localSignIn({ name, email, password }, localApiBase);
      setSessionExpiredMsg("");
      persistUser(localUser);
      return localUser;
    }

    const result = await cognitoSignUp({ name, email, password }, cognitoConfig);
    if (result.confirmationRequired) {
      setPendingVerification({ email: result.email, name: result.name });
      return result;
    }
    setPendingVerification(null);
    setSessionExpiredMsg("");
    persistUser(result);
    return result;
  };

  const signIn = async ({ name, email, password }) => {
    if (authMode === "unconfigured") {
      throw new Error("Authentication is not configured for this environment.");
    }
    if (import.meta.env?.DEV && authMode === "local") {
      const { localSignIn } = await import("./localAuth.js");
      const localUser = await localSignIn({ name, email, password }, localApiBase);
      setSessionExpiredMsg("");
      persistUser(localUser);
      return localUser;
    }

    try {
      const session = await cognitoSignIn({ email, password, name }, cognitoConfig);
      setPendingVerification(null);
      setSessionExpiredMsg("");
      persistUser(session);
      return session;
    } catch (err) {
      if (err?.code === "UserNotFoundException") {
        return signUp({ name, email, password });
      }
      if (err?.code === "UserNotConfirmedException") {
        setPendingVerification({ email: email.trim().toLowerCase(), name: name.trim() });
      }
      throw err;
    }
  };

  const confirmVerification = async ({ code, password }) => {
    if (authMode !== "cognito" || !pendingVerification?.email) {
      throw new Error("No pending verification found.");
    }
    const session = await cognitoConfirmSignUp(
      {
        email: pendingVerification.email,
        code,
        password,
        name: pendingVerification.name,
      },
      cognitoConfig
    );
    setPendingVerification(null);
    setSessionExpiredMsg("");
    persistUser(session);
    return session;
  };

  const resendVerificationCode = async () => {
    if (authMode !== "cognito" || !pendingVerification?.email) {
      throw new Error("No pending verification found.");
    }
    await cognitoResendCode({ email: pendingVerification.email }, cognitoConfig);
  };

  const cancelVerification = () => {
    setPendingVerification(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authMode,
        isCognitoMode: authMode === "cognito",
        pendingVerification,
        sessionExpiredMsg,
        signIn,
        signUp,
        confirmVerification,
        resendVerificationCode,
        cancelVerification,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
