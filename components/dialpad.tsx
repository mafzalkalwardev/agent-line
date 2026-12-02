"use client";

import type { KeyboardEvent } from "react";

const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

export function Dialpad({
  value,
  onChange,
  onCall,
  disabled,
  callLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  onCall: () => void;
  disabled: boolean;
  callLabel: string;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (!disabled && value.length >= 3) onCall();
    }
    if (event.key === "Escape") onChange("");
  }

  return (
    <div className="dialer stack">
      <div className="dial-input-row">
        <label className="sr-only" htmlFor="dial-number">Customer phone number</label>
        <input
          id="dial-number"
          className="dial-display"
          aria-label="Customer phone number"
          autoComplete="tel"
          inputMode="tel"
          placeholder="03xx xxx xxxx"
          value={value}
          disabled={disabled}
          onKeyDown={onKeyDown}
          onChange={(event) => onChange(event.target.value.replace(/[^\d*#+]/g, "").slice(0, 16))}
        />
        {value ? <button type="button" className="dial-clear" disabled={disabled} aria-label="Clear number" onClick={() => onChange("")}>Clear</button> : null}
      </div>
      <div className="pad" role="group" aria-label="Dial pad">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            disabled={disabled}
            aria-label={key === "*" ? "Star" : key === "#" ? "Hash" : key}
            onClick={() => onChange(`${value}${key}`.slice(0, 16))}
          >
            {key}
          </button>
        ))}
      </div>
      <div className="dialer-actions">
        <button
          type="button"
          className="dial-backspace"
          disabled={disabled || !value}
          onClick={() => onChange(value.slice(0, -1))}
        >
          Backspace
        </button>
        <button className="answer dial-call" type="button" disabled={disabled || value.length < 3} onClick={onCall}>
          {callLabel}
        </button>
      </div>
      <p className="hint dial-hint">You can type, paste, or tap a number. Press Enter to place the call.</p>
    </div>
  );
}
