export type NumberKind = "pakistani" | "short" | "international" | "invalid";

export interface ParsedNumber {
  kind: NumberKind;
  stored: string;
  gateway: string;
  needsConfirm: boolean;
}

const empty: ParsedNumber = {
  kind: "invalid",
  stored: "",
  gateway: "",
  needsConfirm: false,
};

/** Digits of a cellular caller. SIP usernames such as gw02 are not a phone number. */
export function inboundCallerDigits(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (!value || /^gw\d{2}$/i.test(value) || value.toLowerCase() === "infinix") return "";
  const digits = value.replace(/\D/g, "");
  if (digits.length >= 7 && digits.length <= 15) return digits;
  return "";
}

export function parseNumber(input: string): ParsedNumber {
  const compact = input.trim().replace(/[\s().-]/g, "");
  if (!compact) return empty;

  const digits = compact.replace(/\D/g, "");
  if (!digits) return empty;

  if (compact.startsWith("00")) {
    const gateway = `00${digits.slice(2)}`;
    return { kind: "international", stored: gateway, gateway, needsConfirm: true };
  }

  if (compact.startsWith("+") && !compact.startsWith("+92")) {
    const gateway = `00${digits}`;
    return { kind: "international", stored: gateway, gateway, needsConfirm: true };
  }

  if (!compact.startsWith("+") && digits.length >= 3 && digits.length <= 6) {
    return { kind: "short", stored: digits, gateway: digits, needsConfirm: false };
  }

  let nsn = "";
  if (compact.startsWith("+92")) nsn = digits.slice(2);
  else if (digits.startsWith("92") && digits.length >= 12) nsn = digits.slice(2);
  else if (digits.startsWith("0")) nsn = digits.slice(1);
  else if (digits.startsWith("3") && digits.length === 10) nsn = digits;
  else return empty;

  nsn = nsn.replace(/^0+/, "");
  if (!/^3\d{9}$/.test(nsn)) return empty;

  return {
    kind: "pakistani",
    stored: `+92${nsn}`,
    gateway: `0${nsn}`,
    needsConfirm: false,
  };
}
