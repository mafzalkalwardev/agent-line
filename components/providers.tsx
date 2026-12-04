"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, type AgentUser } from "./api";
import { ProductAnswers } from "./answers";
import { AppShell } from "./app-shell";
import { LoginScreen } from "./login-screen";
import { ToastProvider } from "./ui/toast";

const SessionContext = createContext<AgentUser | null>(null);
const SignOutContext = createContext<() => void>(() => {});

export function useAgent(): AgentUser {
  const user = useContext(SessionContext);
  if (!user) throw new Error("Sign in first.");
  return user;
}

export function useSignOut(): () => void {
  return useContext(SignOutContext);
}

function PostLoginRoute({ user, children }: { user: AgentUser; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (user.role === "admin" && pathname === "/") router.replace("/admin/overview");
  }, [pathname, router, user.role]);
  return children;
}

export function Providers({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AgentUser | null | undefined>(undefined);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const onSignedOut = (event: Event) => {
      const detail = event instanceof CustomEvent && typeof event.detail === "string" ? event.detail : "";
      if (detail) setNotice(detail);
      setUser(null);
    };
    window.addEventListener("agent-line-signed-out", onSignedOut);
    api<{ user: AgentUser }>("/api/me")
      .then((result) => setUser(result.user))
      .catch(() => setUser(null));
    return () => window.removeEventListener("agent-line-signed-out", onSignedOut);
  }, []);

  if (user === undefined) {
    return (
      <main className="login login-wait">
        <h1 className="display wordmark">Agent Line</h1>
        <ProductAnswers />
      </main>
    );
  }

  if (!user) {
    return (
      <LoginScreen
        notice={notice || undefined}
        onSuccess={(next) => {
          setNotice("");
          setUser(next);
        }}
      />
    );
  }

  const signOut = () => setUser(null);
  return (
    <SessionContext.Provider value={user}>
      <SignOutContext.Provider value={signOut}>
        <ToastProvider>
          <AppShell user={user} onSignOut={signOut}>
            <PostLoginRoute user={user}>{children}</PostLoginRoute>
          </AppShell>
        </ToastProvider>
      </SignOutContext.Provider>
    </SessionContext.Provider>
  );
}