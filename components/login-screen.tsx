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
        lamp.style.background = index === 0 ? "#e3a008" : "#1b2a4a";
        lamp.style.color = index === 0 ? "#1b2a4a" : "#f3eee4";
      });
      return;
    }
    const tween = gsap.timeline().to(lamps, {
      backgroundColor: "#1b2a4a",
      color: "#f3eee4",
      stagger: 0.12,
      duration: 0.28,
    });
    tween.to(lamps[0], { backgroundColor: "#e3a008", color: "#1b2a4a", duration: 0.2 }, ">-0.05");
    return () => {
      tween.kill();
    };
  }, []);

  return (
    <main className="login">
      <div className="login-rack" aria-hidden="true">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="lamp login-lamp">
            <strong className="display">{index + 1}</strong>
            <small>SIM</small>
          </div>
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
          <span>Sign in to the queue</span>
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
