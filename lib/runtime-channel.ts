export type AsteriskCommand = (command: string) => Promise<string | null>;

export function isLineChannel(name: string): boolean {
  return (
    name.startsWith("PJSIP/infinix") ||
    name.startsWith("PJSIP/gateway") ||
    name.includes("infinix-out") ||
    name.includes("gateway-out") ||
    name.includes("line-call") ||
    name.includes("line-hold") ||
    name.includes("infinix-media") ||
    name.includes("sim-inbound") ||
    name.includes("simulate-trunk")
  );
}

const OUTBOUND_INFINIX_CONTEXTS = new Set(["line-hold", "infinix-out", "infinix-media"]);

function outboundInfinixFieldMatches(
  name: string,
  context: string,
  normalizedTargets: Set<string>,
  callerDigits: string,
): boolean {
  if (name.startsWith("PJSIP/infinix")) {
    return (
      normalizedTargets.has(callerDigits) ||
      [...normalizedTargets].some((number) => name.includes(number))
    );
  }
  return (
    OUTBOUND_INFINIX_CONTEXTS.has(context) &&
    [...normalizedTargets].some((number) => name.includes(number))
  );
}

export function matchingLineChannels(
  listed: string,
  direction: string,
  mode: "simulate" | "gateway" | "infinix",
  targetNumbers: string[],
): string[] {
  const marker = mode === "infinix" ? "infinix-out" : "";
  const normalizedTargets = new Set(targetNumbers.map((number) => number.replace(/\D/g, "")).filter(Boolean));
  if (normalizedTargets.size === 0) return [];
  if (direction === "inbound") {
    if (mode !== "infinix") return [];
    return [
      ...new Set(
        listed
          .split("\n")
          .map((line) => line.split("!"))
          .filter((fields) => fields[1] === "from-infinix")
          .filter((fields) => {
            const name = fields[0]?.trim() || "";
            const callerDigits = (fields[7] || "").replace(/\D/g, "");
            return name.startsWith("PJSIP/infinix") && normalizedTargets.has(callerDigits);
          })
          .map((fields) => fields[0]?.trim())
          .filter((name): name is string => Boolean(name)),
      ),
    ];
  }
  if (!marker && mode !== "infinix") return [];
  return [
    ...new Set(
      listed
        .split("\n")
        .map((line) => line.split("!"))
        .filter((fields) => (mode === "infinix" ? OUTBOUND_INFINIX_CONTEXTS.has(fields[1] || "") : fields[1] === "line-hold"))
        .filter((fields) => {
          const name = fields[0]?.trim() || "";
          if (!isLineChannel(name)) return false;
          const callerDigits = (fields[7] || "").replace(/\D/g, "");
          if (mode === "infinix") {
            return outboundInfinixFieldMatches(name, fields[1] || "", normalizedTargets, callerDigits);
          }
          return name.includes(marker) && [...normalizedTargets].some((number) => name.includes(number));
        })
        .map((fields) => fields[0]?.trim())
        .filter((name): name is string => Boolean(name)),
    ),
  ];
}

/** Channels that must hang up for desk Hang up on an Infinix outbound call (GSM leg is PJSIP/infinix). */
/** Local ;1/;2 pair plus every PJSIP/infinix leg while an outbound dial is up. */
export function infinixOutboundHangupLegs(listed: string, matched: string[]): string[] {
  if (matched.length === 0) return [];
  const legs = new Set<string>();
  const localBases = new Set(
    matched.filter((name) => name.startsWith("Local/")).map((name) => name.replace(/;\d$/, "")),
  );
  for (const line of listed.split("\n")) {
    const name = line.split("!")[0]?.trim() || "";
    if (!name) continue;
    if (name.startsWith("PJSIP/infinix")) legs.add(name);
    if (name.startsWith("Local/") && localBases.has(name.replace(/;\d$/, ""))) legs.add(name);
  }
  return [...legs];
}

export function hangupChannelsForCall(
  listed: string,
  direction: string,
  mode: "simulate" | "gateway" | "infinix",
  targetNumbers: string[],
  remembered?: string,
): string[] {
  const channels = new Set<string>();
  if (remembered) channels.add(remembered);
  const matched = matchingLineChannels(listed, direction, mode, targetNumbers);
  for (const name of matched) channels.add(name);
  if (mode === "infinix" && direction === "outbound") {
    const normalizedTargets = new Set(targetNumbers.map((number) => number.replace(/\D/g, "")).filter(Boolean));
    const pjsip = listed
      .split("\n")
      .map((line) => line.split("!"))
      .filter((fields) => (fields[0]?.trim() || "").startsWith("PJSIP/infinix"))
      .filter((fields) => {
        const callerDigits = (fields[7] || "").replace(/\D/g, "");
        return normalizedTargets.has(callerDigits) || [...normalizedTargets].some((n) => (fields[0] || "").includes(n));
      })
      .map((fields) => fields[0]?.trim())
      .filter((name): name is string => Boolean(name));
    for (const name of pjsip) channels.add(name);
    if (matched.length > 0) {
      for (const name of infinixOutboundHangupLegs(listed, matched)) channels.add(name);
    }
  }
  return [...channels];
}

export interface OpenCallChannelCandidate {
  id: number;
  direction: string;
  remoteNumber: string;
}

export function matchOpenCallChannels(
  listed: string,
  calls: OpenCallChannelCandidate[],
  mode: "simulate" | "gateway" | "infinix",
): { matched: Map<number, string>; orphaned: number[]; ambiguous: number[] } {
  const matched = new Map<number, string>();
  const orphaned: number[] = [];
  const ambiguous: number[] = [];
  for (const call of calls) {
    const parsedDigits = call.remoteNumber.replace(/\D/g, "");
    const targets = call.remoteNumber.startsWith("+92")
      ? [call.remoteNumber.replace(/^\+92/, "0").replace(/\D/g, ""), parsedDigits]
      : [parsedDigits];
    const channels = matchingLineChannels(listed, call.direction, mode, targets);
    if (channels.length === 1) matched.set(call.id, channels[0]);
    else if (channels.length === 0) orphaned.push(call.id);
    else ambiguous.push(call.id);
  }
  const claims = new Map<string, number[]>();
  for (const [id, channel] of matched) claims.set(channel, [...(claims.get(channel) ?? []), id]);
  for (const ids of claims.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      matched.delete(id);
      ambiguous.push(id);
    }
  }
  return { matched, orphaned, ambiguous };
}

export function parseAsteriskChannelList(listed: string | null): string[] | null {
  if (listed === null) return null;
  if (/^\s*(no such command|unable to connect|error:)/im.test(listed)) return null;
  if (!listed.trim()) return [];
  return listed
    .split("\n")
    .map((line) => line.split("!")[0]?.trim() ?? "")
    .filter(Boolean);
}

export function listedHasLineChannel(listed: string | null): boolean | null {
  const names = parseAsteriskChannelList(listed);
  if (names === null) return null;
  return names.some((name) => isLineChannel(name));
}

export async function asteriskHasChannel(execute: AsteriskCommand, channel: string): Promise<boolean | null> {
  const listed = await execute("core show channels concise");
  const names = parseAsteriskChannelList(listed);
  if (names === null) return null;
  return names.includes(channel);
}
