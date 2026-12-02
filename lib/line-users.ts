import { randomBytes } from "node:crypto";

const alphabet = "abcdefghijkmnopqrstuvwxyz23456789";

export function lineUsername(slot: number): string {
  return `line${slot}`;
}

export function issuePassword(): string {
  const bytes = randomBytes(12);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}
