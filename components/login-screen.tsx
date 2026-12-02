"use client";

import { useEffect, useState } from "react";
import gsap from "gsap";
import { api, type AgentUser } from "./api";
import { ProductAnswers } from "./answers";

export function LoginScreen({ onSuccess }: { onSuccess: (user: AgentUser) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lamps = gsap.utils.toArray<HTMLElement>(".login-lamp");
    if (reduce) {
      lamps.forEach((lamp, index) => {
        lamp.style.background = index === 0 ? "#c4840a" : "#1b2a4a";
      });
      return;
    }
    const tween = gsap.timeline().to(lamps, {
      backgroundColor: "#1b2a4a",
      stagger: 0.06,
      duration: 0.18,
    });
    tween.to(lamps[0], { backgroundColor: "#c4840a", duration: 0.16 }, ">-0.04");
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
      <form
        className="login-card stack"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          api<{ user: AgentUser }>("/api/login", {
            method: "POST",
            body: JSON.stringify({ username, password }),
          })
            .then((result) => onSuccess(result.user))
            .catch((reason: Error) => setError(reason.message));
        }}
      >
        <h1 className="display wordmark">
          Agent Line
          <span>Sign in</span>
        </h1>
        <label className="stack">
          Username
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" />
        </label>
        <label className="stack">
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
          />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <button className="primary" type="submit">
          Sign in
        </button>
      </form>
      <ProductAnswers />
      </div>
    </main>
  );
}
