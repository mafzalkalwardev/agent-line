export function audioUuid(callId: number): string {
  const hex = Math.max(0, Math.floor(callId)).toString(16).padStart(12, "0");
  return `00000000-0000-4000-8000-${hex}`;
}

export function audioExten(callId: number): string {
  return audioUuid(callId).replace(/-/g, "");
}

export function callIdFromUuid(uuid: string): number | null {
  const match = /^00000000-0000-4000-8000-([0-9a-f]{12})$/i.exec(uuid.trim());
  if (!match) return null;
  const id = Number.parseInt(match[1], 16);
  return Number.isSafeInteger(id) ? id : null;
}

export function formatUuid(bytes: Buffer): string {
  const hex = bytes.subarray(0, 16).toString("hex");
  if (hex.length < 32) return "";
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
