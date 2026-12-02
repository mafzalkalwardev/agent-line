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

export function matchingLineChannels(
  listed: string,
  direction: string,
  mode: "simulate" | "gateway" | "infinix",
  targetNumbers: string[],
): string[] {
  const marker = mode === "infinix" ? "infinix-out" : "";
  const context = direction === "inbound" ? "from-infinix" : mode === "infinix" ? "line-hold" : "";
  if (!context || (direction !== "inbound" && !marker)) return [];
  const normalizedTargets = new Set(targetNumbers.map((number) => number.replace(/\D/g, "")).filter(Boolean));
  if (normalizedTargets.size === 0) return [];
  return [...new Set(listed.split("\n")
    .map((line) => line.split("!"))
    .filter((fields) => fields[1] === context)
    .filter((fields) => {
      const name = fields[0]?.trim() || "";
      const targetInChannel = [...normalizedTargets].some((number) => name.includes(number));
      const callerDigits = (fields[7] || "").replace(/\D/g, "");
      const callerMatches = normalizedTargets.has(callerDigits);
      return direction === "inbound"
        ? name.startsWith("PJSIP/infinix") && callerMatches
        : isLineChannel(name) && name.includes(marker) && targetInChannel;
    })
    .map((fields) => fields[0]?.trim())
    .filter((name): name is string => Boolean(name)) )];
}

export async function asteriskHasChannel(execute: AsteriskCommand, channel: string): Promise<boolean | null> {
  const listed = await execute("core show channels concise");
  if (listed === null) return null;
  if (!listed.trim() || /^\s*(no such command|unable to connect|error:)/im.test(listed)) return null;
  return listed.split("\n").some((line) => line.split("!")[0]?.trim() === channel);
}
