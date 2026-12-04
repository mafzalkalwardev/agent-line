"use client";

import { useEffect, useState } from "react";
import gsap from "gsap";
import { api, type AgentUser } from "./api";
import { ProductAnswers } from "./answers";
import { ThemeToggle } from "./theme-toggle";
import { Button } from "./ui/button";

export function LoginScreen({ onSuccess, notice }: { onSuccess: (user: AgentUser) => void; notice?: string }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lamps = gsap.utils.toArray<HTMLElement>(".login-lamp");
    if (reduce) {
      lamps.forEach((lamp, index) => {
        lamp.style.background = index === 0 ? "#e0a82e" : "#4a5568";
      });
      return;
    }
    const tween = gsap.timeline().to(lamps, {
      backgroundColor: "#5a7ec2",
      stagger: 0.06,
      duration: 0.18,
    });
    tween.to(lamps[0], { backgroundColor: "#e0a82e", duration: 0.16 }, ">-0.04");
    return () => {
      tween.kill();
    };
  }, []);

  return (
    <main className="login">
      <div className="login-rack" aria-hidden="true">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="login-lamp" />
        ))}
      </div>
      <div className="login-column">
      <div className="login-toolbar">
        <ThemeToggle />
      </div>
      <form
        className="login-card ui-card stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (submitting) return;
          setError("");
          setSubmitting(true);
          api<{ user: AgentUser }>("/api/login", {
            method: "POST",
            body: JSON.stringify({ username, password }),
          })
            .then((result) => onSuccess(result.user))
            .catch((reason: Error) => setError(reason.message))
            .finally(() => setSubmitting(false));
        }}
      >
        <h1 className="display wordmark">
          Agent Line
          <span>Sign in</span>
        </h1>
        {notice ? <p className="error" role="alert">{notice}</p> : null}
        <label className="stack">
          Username
          <input required value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" />
        </label>
        <label className="stack">
          Password
          <input
            type="password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
          />
        </label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <Button variant="primary" size="lg" className="login-submit" type="submit" disabled={submitting}>
          {submitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <ProductAnswers />
      </div>
    </main>
  );
}
