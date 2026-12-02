"use client";

const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "⌫"];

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
  return (
    <div className="stack">
      <input
        className="dial-display"
        aria-label="Number to call"
        inputMode="tel"
        placeholder="03…"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/[^\d*+]/g, "").slice(0, 16))}
      />
      <div className="pad">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key === "⌫" ? value.slice(0, -1) : `${value}${key}`.slice(0, 16))}
          >
            {key}
          </button>
        ))}
      </div>
      <button className="answer" type="button" disabled={disabled || value.length < 3} onClick={onCall}>
        {callLabel}
      </button>
    </div>
  );
}
