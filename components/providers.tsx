"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, type AgentUser } from "./api";
import { ProductAnswers } from "./answers";
import { AppShell } from "./app-shell";
import { LoginScreen } from "./login-screen";
import { ToastProvider } from "./ui/toast";

const SessionContext = createContext<AgentUser | null>(null);

export function useAgent(): AgentUser {
  const user = useContext(SessionContext);
  if (!user) throw new Error("Sign in first.");
  return user;
}

function PostLoginRoute({ user, children }: { user: AgentUser; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (user.role === "admin" && pathname === "/") router.replace("/admin");
  }, [pathname, router, user.role]);
  return children;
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
      <ToastProvider>
        <AppShell user={user} onSignOut={() => setUser(null)}>
          <PostLoginRoute user={user}>{children}</PostLoginRoute>
        </AppShell>
      </ToastProvider>
    </SessionContext.Provider>
  );
}