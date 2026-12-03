import type { LineSignalState } from "@/lib/line-signal";
export interface AgentUser {
  id: number;
  username: string;
  displayName: string;
  role: string;
  simSlot?: number | null;
  simNumber?: string;
}

export interface Channel {
  slot: number;
  e164: string;
  dialPrefix: string;
  isPrimary: boolean;
  state: "idle" | "ringing" | "busy";
  agentName: string | null;
  agentUsername: string | null;
  remoteNumber: string | null;
  direction: "inbound" | "outbound" | null;
  callId: number | null;
}

export interface Customer {
  id: number;
  name: string;
  mobile: string;
  city: string;
  orderRef: string;
  notes: string;
}

export interface CallRecord {
  id: number;
  direction: string;
  simSlot: number | null;
  simNumber: string;
  remoteNumber: string;
  startedAt: string;
  answeredAt?: string | null;
  endedAt: string | null;
  talkSecondsVerified?: boolean;
  talkSeconds?: number;
  callStatus?: string | null;
  disposition: string | null;
  outcome?: string | null;
  outcomeNote?: string;
  note: string;
  agent: AgentUser | null;
  customer: Customer | null;
  hasRecording?: boolean;
  /** Shop phone line state for tones; absent on older servers. */
  lineSignal?: LineSignalState | null;
}

export { ApiError, type ApiRequestInit } from "@/lib/api-client";
import { apiRequest } from "@/lib/api-client";

export async function api<T>(path: string, init?: Parameters<typeof apiRequest>[1]): Promise<T> {
  return apiRequest<T>(path, init);
}
