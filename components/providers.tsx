"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type AgentUser } from "./api";
import { ProductAnswers } from "./answers";
import { LoginScreen } from "./login-screen";
import { Nav } from "./nav";

const SessionContext = createContext<AgentUser | null>(null);

export function useAgent(): AgentUser {
  const user = useContext(SessionContext);
  if (!user) throw new Error("Sign in first.");
  return user;
}

export function Providers({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AgentUser | null | undefined>(undefined);

  useEffect(() => {
    api<{ user: AgentUser }>("/api/me")
      .then((result) => setUser(result.user))
      .catch(() => setUser(null));
  }, []);

  if (user === undefined) {
    return (
      <main className="login login-wait">
        <h1 className="display wordmark">Agent Line</h1>
        <ProductAnswers />
      </main>
    );
  }

  if (!user) return <LoginScreen onSuccess={setUser} />;

  return (
    <SessionContext.Provider value={user}>
      <div className="shell">
        <Nav user={user} onSignOut={() => setUser(null)} />
        {children}
      </div>
    </SessionContext.Provider>
  );
}
