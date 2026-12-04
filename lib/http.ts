import { clearCookie, sessionCookie, tokenFromRequest } from "./auth";
import { SIGNED_OUT_ELSEWHERE } from "./session-message";
import { readGatewayAppManifest } from "./gateway-app";
import { HealthBodyTooLarge, MAX_HEALTH_BYTES, healthUsernameKey, readCappedStream, rememberHealthPost } from "./gateway-health";
import { GatewayPhoneError, gatewaySipCandidates, gatewaySipHost, gatewaySipPort } from "./gateway-phones";
import { HttpError, getRuntime } from "./runtime";
import type { UserRow } from "./schema";

export async function dispatch(request: Request, slug: string[]): Promise<Response> {
  const runtime = getRuntime();
  try {
    const path = slug.join("/");
    const method = request.method;
    if (path === "health" && method === "GET") return json(runtime.health());
    if (path === "login" && method === "POST") {
      const body = await readJson(request);
      const result = runtime.login(str(body, "username"), str(body, "password"));
      return json({ user: result.user }, 200, { "Set-Cookie": sessionCookie(result.token) });
    }
    if (path === "logout" && method === "POST") {
      const signingOut = runtime.authenticate(tokenFromRequest(request));
      if (signingOut.user) runtime.logout(signingOut.user);
      return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
    }
    if (path === "gateway/app" && method === "GET") return json(await readGatewayAppManifest());
    if (path === "gateway/health" && method === "POST") return postGatewayHealth(request, runtime);
    if (path === "gateway/provision" && method === "POST") {
      if (tooManyProvisionAttempts(request)) {
        return json({ error: "limited", message: "Wait a minute, then try that provisioning link again." }, 429);
      }
      const body = await readJson(request);
      try {
        const token = str(body, "token");
        const classified = runtime.classifyGatewayProvision(token);
        if (!classified.ok) {
          noteProvisionFailure(request);
          return json({ error: classified.code, message: classified.message }, 400);
        }
        const target = gatewayTarget(request, classified.transport);
        const tlsVerify = classified.transport === "tls" && process.env.ASTERISK_TLS_VERIFY !== "0";
        return json(runtime.redeemGatewayPhone(token, target.host, target.port, tlsVerify));
      } catch (error) {
        noteProvisionFailure(request);
        if (error instanceof GatewayPhoneError) return json({ error: error.code, message: error.message }, error.status);
        const message = error instanceof Error ? error.message : "This invite is not valid. Ask the admin for a new one.";
        return json({ error: "invalid", message }, 400);
      }
    }

    const auth = runtime.authenticate(tokenFromRequest(request));
    if (!auth.user) {
      throw new HttpError(
        401,
        auth.reason === "replaced" ? "signed_out_elsewhere" : "unauthorized",
        auth.reason === "replaced" ? SIGNED_OUT_ELSEWHERE : "Sign in again.",
      );
    }
    const user = auth.user;

    if (path === "me" && method === "GET") return json({ user: runtime.present(user) });
    if (path === "me/sip" && method === "GET") {
      if (user.role !== "agent") throw new HttpError(403, "forbidden", "Only an agent registers a phone.");
      return json({
        username: user.sipUsername,
        password: user.sipPassword,
        wssUrl: wssUrl(request),
        displayName: user.displayName,
      });
    }
    if (path === "channels" && method === "GET") return json(runtime.scopedSnapshot(user));
    if (path === "events" && method === "GET") return events(runtime, user, auth.sessionId);
    if (path === "customers" && method === "GET") {
      return json({ customers: runtime.listCustomers(new URL(request.url).searchParams.get("q") ?? "") });
    }
    if (path === "customers" && method === "POST") {
      const body = await readJson(request);
      return json(
        {
          customer: runtime.createCustomer({
            name: str(body, "name"),
            mobile: str(body, "mobile"),
            city: str(body, "city"),
            orderRef: str(body, "orderRef"),
            notes: str(body, "notes"),
            callId: num(body, "callId"),
          }),
        },
        201,
      );
    }
    if (path === "customers/lookup" && method === "GET") {
      const number = new URL(request.url).searchParams.get("number") ?? "";
      return json({ customer: runtime.lookupCustomer(number) });
    }
    const customerMatch = path.match(/^customers\/(\d+)$/);
    if (customerMatch && method === "GET") {
      const customer = runtime.lookupCustomer(
        runtime.listCustomers("").find((item) => item.id === Number(customerMatch[1]))?.mobile ?? "",
      );
      if (!customer) throw new HttpError(404, "not_found", "That customer does not exist.");
      return json({ customer, calls: runtime.listCalls(user, customer.id) });
    }
    if (customerMatch && method === "PATCH") {
      const body = await readJson(request);
      return json({
        customer: runtime.updateCustomer(Number(customerMatch[1]), {
          name: str(body, "name"),
          city: str(body, "city"),
          orderRef: str(body, "orderRef"),
          notes: str(body, "notes"),
          mobile: str(body, "mobile") || undefined,
        }),
      });
    }
    if (path === "calls" && method === "GET") {
      const customerId = new URL(request.url).searchParams.get("customerId");
      return json({ calls: runtime.listCalls(user, customerId ? Number(customerId) : undefined) });
    }
    if (path === "calls" && method === "POST") {
      const body = await readJson(request);
      const placed = await runtime.placeCall(user, {
        number: str(body, "number") || undefined,
        customerId: num(body, "customerId"),
        confirmInternational: body.confirmInternational === true,
      });
      return json(placed, 201);
    }
    const callMatch = path.match(/^calls\/(\d+)$/);
    if (callMatch && method === "PATCH") {
      const body = await readJson(request);
      return json({
        call: await runtime.updateCall(user, Number(callMatch[1]), {
          note: body.note === undefined ? undefined : str(body, "note"),
          disposition: str(body, "disposition") || undefined,
          outcome: body.outcome === null ? null : str(body, "outcome") || undefined,
          outcomeNote: body.outcomeNote === undefined ? undefined : str(body, "outcomeNote"),
          end: body.end === true && body.confirm === true,
          answer: body.answer === true,
          customerId: num(body, "customerId"),
        }),
      });
    }
    const recordingMatch = path.match(/^calls\/(\d+)\/recording$/);
    if (recordingMatch && method === "GET") {
      const url = new URL(request.url);
      const action = url.searchParams.get("download") === "1" ? "download" : "play";
      const file = runtime.recordingFile(user, Number(recordingMatch[1]), action);
      const data = await import("node:fs/promises").then((fs) => fs.readFile(file.path));
      return new Response(data, {
        status: 200,
        headers: {
          "Content-Type": file.mime,
          "Content-Disposition": action === "download" ? `attachment; filename="call-${recordingMatch[1]}.wav"` : "inline",
          "Cache-Control": "no-store",
        },
      });
    }
    if (path === "desk/activity" && method === "GET") {
      if (user.role !== "agent") throw new HttpError(403, "forbidden", "Desk time is for agents.");
      return json({ session: runtime.deskSnapshot(user.id) });
    }
    if (path === "desk/activity" && method === "POST") {
      if (user.role !== "agent") throw new HttpError(403, "forbidden", "Desk time is for agents.");
      const body = await readJson(request);
      const action = str(body, "action");
      if (action === "disconnect") {
        runtime.deskDisconnect(user.id);
        return json({ ok: true });
      }
      if (action === "logout") {
        runtime.deskLogout(user.id);
        return json({ ok: true });
      }
      if (action !== "heartbeat") throw new HttpError(400, "invalid", "Send a heartbeat.");
      return json({
        session: runtime.deskHeartbeat(user.id, { presence: body.presence, onCall: body.onCall === true }),
      });
    }
    if (path === "admin/desk-report" && method === "GET") {
      requireAdmin(user);
      const url = new URL(request.url);
      const result = runtime.deskReport({
        range: url.searchParams.get("range") ?? "today",
        from: url.searchParams.get("from") ?? undefined,
        to: url.searchParams.get("to") ?? undefined,
        agentId: /^\d+$/.test(url.searchParams.get("agentId") ?? "") ? Number(url.searchParams.get("agentId")) : undefined,
        format: url.searchParams.get("format") ?? undefined,
      });
      if (result.csv) {
        return new Response(result.csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="agent-line-desk-time.csv"',
          },
        });
      }
      return json(result.report);
    }
    if (path === "admin/desk-live" && method === "GET") {
      requireAdmin(user);
      return json(runtime.deskLive());
    }
    if (path === "admin/reports" && method === "GET") {
      requireAdmin(user);
      const url = new URL(request.url);
      const result = runtime.callReports(user, {
        range: url.searchParams.get("range") ?? "today",
        from: url.searchParams.get("from") ?? undefined,
        to: url.searchParams.get("to") ?? undefined,
        agentId: url.searchParams.get("agentId") ? Number(url.searchParams.get("agentId")) : undefined,
        format: url.searchParams.get("format") ?? undefined,
      });
      if (result.csv) {
        return new Response(result.csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="agent-line-report.csv"',
          },
        });
      }
      return json(result.report);
    }
    if (path === "agent/reports" && method === "GET") {
      if (user.role !== "agent") throw new HttpError(403, "forbidden", "Agents only.");
      const url = new URL(request.url);
      const result = runtime.callReports(user, {
        range: url.searchParams.get("range") ?? "today",
        from: url.searchParams.get("from") ?? undefined,
        to: url.searchParams.get("to") ?? undefined,
        format: url.searchParams.get("format") ?? undefined,
      });
      return json(result.report);
    }
    if (path === "admin/recording-status" && method === "GET") {
      requireAdmin(user);
      return json(await runtime.recordingAdminStatus());
    }
    if (path === "admin/recording-settings" && method === "PUT") {
      requireAdmin(user);
      const body = await readJson(request);
      return json(
        await runtime.updateRecordingSettings({
          agentRecordingsAllowed:
            body.agentRecordingsAllowed === undefined ? undefined : body.agentRecordingsAllowed === true,
          recordingDisclaimerEnabled:
            body.recordingDisclaimerEnabled === undefined
              ? undefined
              : body.recordingDisclaimerEnabled === true,
        }),
      );
    }
    if (path === "admin/audit" && method === "GET") {
      requireAdmin(user);
      return json({ entries: runtime.auditEntries(100) });
    }
    if (path === "admin/agents" && method === "GET") {
      requireAdmin(user);
      return json({
        agents: runtime.db
          .select()
          .from((await import("./schema")).users)
          .all()
          .filter((row) => row.role === "agent")
          .map((row) => runtime.present(row)),
        gatewaySlots: runtime.gatewayPhones().knownSlots(),
      });
    }
    if (path === "admin/agents" && method === "POST") {
      requireAdmin(user);
      const body = await readJson(request);
      return json(
        {
          agent: runtime.createAgent({
            username: str(body, "username"),
            displayName: str(body, "displayName") || str(body, "username"),
            password: str(body, "password"),
            simSlot: typeof body.simSlot === "number" ? body.simSlot : null,
          }, actorOf(user)),
        },
        201,
      );
    }
    if (path === "admin/lines" && method === "GET") {
      requireAdmin(user);
      return json(runtime.listLines());
    }
    if (path === "admin/stats" && method === "GET") {
      requireAdmin(user);
      return json(runtime.callStats());
    }
    const passwordMatch = path.match(/^admin\/agents\/(\d+)\/password$/);
    if (passwordMatch && method === "POST") {
      requireAdmin(user);
      return json(runtime.resetAgentPassword(Number(passwordMatch[1])));
    }
    const agentMatch = path.match(/^admin\/agents\/(\d+)$/);
    if (agentMatch && method === "PATCH") {
      requireAdmin(user);
      const body = await readJson(request);
      const simSlot = body.simSlot === null ? null : typeof body.simSlot === "number" ? body.simSlot : NaN;
      if (simSlot !== null && !Number.isInteger(simSlot)) throw new HttpError(400, "invalid", "Choose a SIM or clear the number.");
      return json({ agent: runtime.assignSim(Number(agentMatch[1]), simSlot, actorOf(user)) });
    }
    if (agentMatch && method === "DELETE") {
      requireAdmin(user);
      runtime.deleteAgent(Number(agentMatch[1]), actorOf(user));
      return json({ ok: true });
    }
    if (path === "admin/sims" && method === "GET") {
      requireAdmin(user);
      return json({ channels: runtime.snapshot().channels });
    }
    if (path === "admin/sims" && method === "PUT") {
      requireAdmin(user);
      const body = await readJson(request);
      if (!Array.isArray(body.sims)) throw new HttpError(400, "invalid", "Send all ten SIMs.");
      const sims = body.sims.map((item) => {
        if (!item || typeof item !== "object") throw new HttpError(400, "invalid", "Each SIM needs a slot.");
        const row = item as Record<string, unknown>;
        return {
          slot: Number(row.slot),
          e164: typeof row.e164 === "string" ? row.e164 : "",
          dialPrefix: typeof row.dialPrefix === "string" ? row.dialPrefix : "",
          isPrimary: row.isPrimary === true,
        };
      });
      return json({ channels: runtime.saveSims(sims) });
    }
    if (path === "admin/gateway-phones" && method === "GET") {
      requireAdmin(user);
      return json(await runtime.listGatewayPhones());
    }
    if (path === "admin/gateway-phones" && method === "POST") {
      requireAdmin(user);
      const body = await readJson(request);
      const slot = num(body, "slot");
      if (!slot) throw new HttpError(400, "invalid", "Choose a line from 1 to 10.");
      try {
        return json(runtime.createGatewayPhone(slot, str(body, "transport") || "tls", actorOf(user)), 201);
      } catch (error) {
        return gatewayPhoneFailure(error, "That line cannot be created.");
      }
    }
    const gatewayPhoneProvision = path.match(/^admin\/gateway-phones\/(\d+)\/provision$/);
    if (gatewayPhoneProvision && method === "POST") {
      requireAdmin(user);
      const body = await readJson(request);
      const slot = Number(gatewayPhoneProvision[1]);
      try {
        const transport = str(body, "transport") || runtime.gatewayPhoneTransport(slot);
        const target = gatewayTarget(request, transport);
        return json(runtime.issueGatewayPhone(slot, {
          transport,
          host: target.host,
          port: target.port,
          httpsPort: target.httpsPort,
        }, actorOf(user)), 201);
      } catch (error) {
        return gatewayPhoneFailure(error, "That line cannot be provisioned.");
      }
    }
    const gatewayPhoneOutboundSim = path.match(/^admin\/gateway-phones\/(\d+)\/outbound-sim$/);
    if (gatewayPhoneOutboundSim && method === "POST") {
      requireAdmin(user);
      const body = await readJson(request);
      const simSlot = num(body, "outboundSimSlot");
      if (simSlot !== 0 && simSlot !== 1) throw new HttpError(400, "invalid", "Choose SIM 1 or SIM 2.");
      try {
        return json(runtime.setGatewayOutboundSim(Number(gatewayPhoneOutboundSim[1]), simSlot, actorOf(user)));
      } catch (error) {
        return gatewayPhoneFailure(error, "That outbound SIM cannot be saved.");
      }
    }
    const gatewayPhoneTransportRoute = path.match(/^admin\/gateway-phones\/(\d+)\/transport$/);
    if (gatewayPhoneTransportRoute && method === "POST") {
      requireAdmin(user);
      const body = await readJson(request);
      const slot = Number(gatewayPhoneTransportRoute[1]);
      const transport = str(body, "transport");
      try {
        const target = gatewayTarget(request, transport);
        const changed = runtime.setGatewayPhoneTransport(slot, transport, target, actorOf(user));
        const origin = portalOrigin(request);
        return json({
          phone: changed.phone,
          slot: changed.invite.slot,
          username: changed.invite.username,
          expiresAt: changed.invite.expiresAt,
          path: changed.invite.path,
          url: `${origin}${changed.invite.path}`,
        });
      } catch (error) {
        return gatewayPhoneFailure(error, "That transport cannot be changed.");
      }
    }
    const gatewayPhonePassword = path.match(/^admin\/gateway-phones\/(\d+)\/password$/);
    if (gatewayPhonePassword && method === "POST") {
      requireAdmin(user);
      try {
        return json(runtime.rotateGatewayPhone(Number(gatewayPhonePassword[1]), actorOf(user)));
      } catch (error) {
        return gatewayPhoneFailure(error, "That password cannot be rotated.");
      }
    }
    const gatewayPhoneInvite = path.match(/^admin\/gateway-phones\/(\d+)\/invite$/);
    if (gatewayPhoneInvite && method === "POST") {
      requireAdmin(user);
      try {
        const slot = Number(gatewayPhoneInvite[1]);
        const target = gatewayTarget(request, runtime.gatewayPhoneTransport(slot));
        const created = runtime.createGatewayInvite(slot, target, actorOf(user));
        const origin = portalOrigin(request);
        return json({
          slot: created.slot,
          username: created.username,
          expiresAt: created.expiresAt,
          path: created.path,
          url: `${origin}${created.path}`,
        }, 201);
      } catch (error) {
        return gatewayPhoneFailure(error, "That invite cannot be created.");
      }
    }
    if (gatewayPhoneInvite && method === "DELETE") {
      requireAdmin(user);
      try {
        return json(runtime.revokeGatewayInvite(Number(gatewayPhoneInvite[1])));
      } catch (error) {
        return gatewayPhoneFailure(error, "That invite cannot be revoked.");
      }
    }
    const gatewayPhoneDisable = path.match(/^admin\/gateway-phones\/(\d+)\/disable$/);
    if (gatewayPhoneDisable && method === "POST") {
      requireAdmin(user);
      try {
        return json(runtime.setGatewayPhoneEnabled(Number(gatewayPhoneDisable[1]), false, actorOf(user)));
      } catch (error) {
        return gatewayPhoneFailure(error, "That line cannot be disabled.");
      }
    }
    const gatewayPhoneEnable = path.match(/^admin\/gateway-phones\/(\d+)\/enable$/);
    if (gatewayPhoneEnable && method === "POST") {
      requireAdmin(user);
      try {
        return json(runtime.setGatewayPhoneEnabled(Number(gatewayPhoneEnable[1]), true, actorOf(user)));
      } catch (error) {
        return gatewayPhoneFailure(error, "That line cannot be enabled.");
      }
    }
    const gatewayPhoneHealth = path.match(/^admin\/gateway-phones\/(\d+)\/health$/);
    if (gatewayPhoneHealth && method === "GET") {
      requireAdmin(user);
      try {
        return json(runtime.gatewayPhoneHealth(Number(gatewayPhoneHealth[1])));
      } catch (error) {
        return gatewayPhoneFailure(error, "That health report cannot be read.");
      }
    }
    const gatewayPhoneCommand = path.match(/^admin\/gateway-phones\/(\d+)\/commands$/);
    if (gatewayPhoneCommand && method === "POST") {
      requireAdmin(user);
      const body = await readJson(request);
      try {
        return json(runtime.enqueueGatewayCommand(Number(gatewayPhoneCommand[1]), str(body, "command")), 201);
      } catch (error) {
        return gatewayPhoneFailure(error, "That command cannot be queued.");
      }
    }
    const gatewayPhoneRemove = path.match(/^admin\/gateway-phones\/(\d+)$/);
    if (gatewayPhoneRemove && method === "DELETE") {
      requireAdmin(user);
      try {
        return json(runtime.removeGatewayPhone(Number(gatewayPhoneRemove[1]), actorOf(user)));
      } catch (error) {
        return gatewayPhoneFailure(error, "That line cannot be removed.");
      }
    }
    if (path === "admin/gateway" && method === "GET") {
      requireAdmin(user);
      return json(runtime.gatewayStatus());
    }
    if (path === "admin/gateway" && method === "PUT") {
      requireAdmin(user);
      const body = await readJson(request);
      return json(runtime.saveGateway({
        host: str(body, "host"),
        port: str(body, "port"),
        username: str(body, "username"),
        password: typeof body.password === "string" ? body.password : "",
      }));
    }
    if (path === "admin/settings" && method === "PUT") {
      requireAdmin(user);
      const body = await readJson(request);
      return json({ trunkMode: runtime.saveTrunkMode(str(body, "trunkMode")) });
    }
    if (path === "admin/simulate" && method === "POST") {
      requireAdmin(user);
      if (process.env.NODE_ENV === "production") throw new HttpError(404, "not_found", "That path does not exist.");
      const body = await readJson(request);
      const placed = await runtime.simulateInbound(Number(body.slot), str(body, "callerNumber"));
      return json(placed, 201);
    }
    if (path === "admin/setup-downloads" && method === "GET") {
      requireAdmin(user);
      const { listSetupDownloads, setupDownloadMeta } = await import("./setup-downloads");
      const [files, versions] = await Promise.all([listSetupDownloads(), setupDownloadMeta()]);
      return json({ ...versions, files });
    }
    const setupDownloadMatch = path.match(/^admin\/setup-downloads\/([a-z0-9-]+)$/);
    if (setupDownloadMatch && method === "GET") {
      requireAdmin(user);
      const { openSetupDownload } = await import("./setup-downloads");
      const file = await openSetupDownload(setupDownloadMatch[1] ?? "");
      if (!file) throw new HttpError(404, "not_found", "That download is not available. Run fetch-setup-downloads on the server.");
      return new Response(new Uint8Array(file.stream), {
        status: 200,
        headers: {
          "Content-Type": file.contentType,
          "Content-Disposition": `attachment; filename="${file.filename}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }
    throw new HttpError(404, "not_found", "That path does not exist.");
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.code, message: error.message }, error.status);
    console.error(error);
    return json({ error: "server", message: "Something went wrong." }, 500);
  }
}

function events(runtime: ReturnType<typeof getRuntime>, user: UserRow, sessionId: string): Response {
  const encoder = new TextEncoder();
  let unsubscribe = () => {};
  let closed = false;
  let entry: {
    userId: number;
    sessionId: string;
    push: (payload: unknown) => void;
    end: () => void;
  } | null = null;
  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const end = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        if (entry) runtime.forgetStream(entry);
        try {
          controller.close();
        } catch {
          // The browser already hung up.
        }
      };
      entry = { userId: user.id, sessionId, push: send, end };
      runtime.rememberStream(entry);
      send(runtime.scopedSnapshot(user));
      const listener = () => send(runtime.scopedSnapshot(user));
      runtime.listeners.add(listener);
      unsubscribe = () => runtime.listeners.delete(listener);
    },
    cancel() {
      if (closed) return;
      closed = true;
      unsubscribe();
      if (entry) runtime.forgetStream(entry);
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

function gatewayPhoneFailure(error: unknown, fallback: string): Response {
  if (error instanceof GatewayPhoneError) return json({ error: error.code, message: error.message }, error.status);
  if (error instanceof HttpError) return json({ error: error.code, message: error.message }, error.status);
  console.error(fallback);
  return json({ error: "invalid", message: fallback }, 400);
}

function actorOf(user: UserRow): { id: number; username: string } {
  return { id: user.id, username: user.username };
}

function requireAdmin(user: UserRow): void {
  if (user.role !== "admin") throw new HttpError(403, "forbidden", "An admin has to do that.");
}

function json(body: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const value = (await request.json()) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("bad");
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "invalid", "Send a JSON object.");
  }
}

function str(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value.trim() : "";
}

function num(body: Record<string, unknown>, key: string): number | undefined {
  const value = body[key];
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

const provisionFailures = new Map<string, { count: number; reset: number }>();
const healthByIp = new Map<string, number[]>();
const healthByPhone = new Map<string, number[]>();

async function postGatewayHealth(request: Request, runtime: ReturnType<typeof getRuntime>): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = await readLimitedJson(request, MAX_HEALTH_BYTES);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.code, message: error.message }, error.status);
    return json({ error: "invalid", message: "Send a JSON object." }, 400);
  }
  const now = Date.now();
  if (!rememberHealthPost(healthByIp, clientKey(request), now, { limit: 400, maxBuckets: 256 })) {
    return json({ error: "limited", message: "Wait a minute, then send the health report again." }, 429);
  }
  const username = str(body, "username");
  const phoneKey = healthUsernameKey(username);
  if (phoneKey && !rememberHealthPost(healthByPhone, phoneKey, now)) {
    return json({ error: "limited", message: "Wait a minute, then send the health report again." }, 429);
  }
  try {
    const result = runtime.acceptGatewayHealth(username, str(body, "password"), body.report);
    return json({ ok: true, commands: result.commands });
  } catch (error) {
    return gatewayPhoneFailure(error, "That health report was rejected.");
  }
}

async function readLimitedJson(request: Request, max: number): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > max) throw new HttpError(413, "limited", "That report is too large.");
  let raw: string;
  try {
    raw = await readCappedStream(request.body, max);
  } catch (error) {
    if (error instanceof HealthBodyTooLarge) throw new HttpError(413, "limited", "That report is too large.");
    throw new HttpError(400, "invalid", "Send a JSON object.");
  }
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("bad");
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid", "Send a JSON object.");
  }
}

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

function tooManyProvisionAttempts(request: Request): boolean {
  const entry = provisionFailures.get(clientKey(request));
  if (!entry || entry.reset < Date.now()) return false;
  return entry.count >= 20;
}

function noteProvisionFailure(request: Request): void {
  const key = clientKey(request);
  const current = provisionFailures.get(key);
  const now = Date.now();
  if (!current || current.reset < now) {
    provisionFailures.set(key, { count: 1, reset: now + 10 * 60 * 1000 });
    return;
  }
  current.count += 1;
}

function portalOrigin(request: Request): string {
  const explicit = process.env.PORTAL_PUBLIC_ORIGIN?.replace(/\/$/, "");
  if (explicit) return explicit;
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

function portalHost(request: Request): string {
  const explicit = process.env.PORTAL_PUBLIC_ORIGIN;
  if (explicit) {
    try {
      return new URL(explicit).hostname;
    } catch {
      // Fall through to the request host.
    }
  }
  const configured = process.env.ASTERISK_PUBLIC_HOST;
  if (configured && configured !== "0.0.0.0") return configured;
  return new URL(request.url).hostname || "127.0.0.1";
}

function httpsPort(request: Request): number | undefined {
  const explicit = process.env.PORTAL_PUBLIC_ORIGIN;
  if (explicit) {
    try {
      const url = new URL(explicit);
      const port = url.port ? Number(url.port) : undefined;
      return port && port !== 443 ? port : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function gatewayTarget(request: Request, transport: string): { host: string; port: number; httpsPort?: number } {
  return {
    host: gatewaySipHost(
      transport,
      gatewaySipCandidates(transport, process.env.ASTERISK_PUBLIC_HOST ?? "", portalHost(request)),
    ),
    port: gatewaySipPort(transport),
    httpsPort: httpsPort(request),
  };
}

function sipPort(): number {
  return gatewaySipPort("udp");
}

function wssUrl(request: Request): string {
  if (process.env.ASTERISK_WSS_URL) return process.env.ASTERISK_WSS_URL;
  const configured = process.env.ASTERISK_PUBLIC_HOST || process.env.ASTERISK_EXTERNAL_IP;
  const host = configured && configured !== "0.0.0.0" ? configured : new URL(request.url).hostname || "127.0.0.1";
  return `wss://${host}:8089/ws`;
}
