import { createContext, useContext, useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";

const AuthContext = createContext(null);
const SESSION_KEY = "secret_santa_tab_user";

function readTabUser() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed?.idToken) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  // Stored per browser tab in sessionStorage so multiple tabs can sign in as different people.
  const [user, setUser] = useState(() => readTabUser());
  const [sessionExpiredMsg, setSessionExpiredMsg] = useState("");

  useEffect(() => {
    const handleExpired = () => {
      try {
        sessionStorage.removeItem(SESSION_KEY);
      } catch {
        // Ignore storage errors.
      }
      setUser(null);
      setSessionExpiredMsg("Your session expired. Please sign in again.");
    };
    window.addEventListener("ss-auth-expired", handleExpired);
    return () => window.removeEventListener("ss-auth-expired", handleExpired);
  }, []);

  const signIn = async ({ name, email, password }) => {
    const res = await apiRequest("/auth/session", {
      method: "POST",
      body: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
      },
    });
    const nextUser = {
      userId: res.userId,
      name: res.name,
      email: res.email,
      idToken: res.idToken,
    };
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(nextUser));
    } catch {
      // Ignore storage errors in restricted environments.
    }
    setSessionExpiredMsg("");
    setUser(nextUser);
    return nextUser;
  };

  const signOut = () => {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage errors.
    }
    setSessionExpiredMsg("");
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, signIn, signOut, sessionExpiredMsg }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
