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
  endedAt: string | null;
  disposition: string | null;
  note: string;
  agent: AgentUser | null;
  customer: Customer | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = (await response.json()) as { message?: string; error?: string };
  if (!response.ok) throw new ApiError(body.message || "Request failed", response.status, body.error || "error");
  return body as T;
}
