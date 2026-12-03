"use client";

import { forwardRef, type KeyboardEvent, type Ref } from "react";

const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

export const Dialpad = forwardRef(function Dialpad(
  {
    value,
    onChange,
    onCall,
    disabled,
    callLabel,
    showShortcutHint = false,
  }: {
    value: string;
    onChange: (value: string) => void;
    onCall: () => void;
    disabled: boolean;
    callLabel: string;
    showShortcutHint?: boolean;
  },
  ref: Ref<HTMLInputElement>,
) {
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
          ref={ref}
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
        {value ? (
          <button type="button" className="dial-clear btn-quiet" disabled={disabled} aria-label="Clear number" onClick={() => onChange("")}>
            Clear
          </button>
        ) : null}
      </div>
      <div className="pad" role="group" aria-label="Dial pad">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            className="dial-key"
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
          className="dial-backspace btn-quiet"
          disabled={disabled || !value}
          onClick={() => onChange(value.slice(0, -1))}
        >
          Backspace
        </button>
        <button className="primary answer dial-call btn-lg" type="button" disabled={disabled || value.length < 3} onClick={onCall}>
          {callLabel}
        </button>
      </div>
      {showShortcutHint ? (
        <p className="hint dial-hint">
          Type or tap a number, then press <kbd>Enter</kbd> to call. Press <kbd>?</kbd> for more shortcuts.
        </p>
      ) : null}
    </div>
  );
});
