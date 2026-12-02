export interface HuntChannel {
  slot: number;
  e164: string;
  dialPrefix: string;
  isPrimary: boolean;
  busy: boolean;
}

export function huntSim(channels: HuntChannel[]): HuntChannel | null {
  const free = channels.filter((channel) => !channel.busy).sort((a, b) => a.slot - b.slot);
  return free.find((channel) => channel.isPrimary) ?? free.find((channel) => !channel.isPrimary) ?? null;
}
