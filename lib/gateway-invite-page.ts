import QRCode from "qrcode";
import type { InvitePage } from "./gateway-phones";
import { readGatewayAppManifest, GATEWAY_APK_DOWNLOAD_PATH } from "./gateway-app";

export function renderInvitePage(input: InvitePage & { apkReady: boolean; qrSvg?: string }): string {
  const title = "Agent Line Gateway";
  const body = input.status === "ready" ? readyBody(input) : quietBody(input.status);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>
  body { margin: 0; font: 16px/1.45 system-ui, sans-serif; background: #f4f1ea; color: #1c1915; }
  main { max-width: 28rem; margin: 0 auto; padding: 1.25rem; }
  h1 { font-size: 1.4rem; margin: 0 0 0.25rem; }
  p, li { margin: 0.4rem 0; }
  ol { padding-left: 1.2rem; }
  a.button, button { display: block; text-align: center; background: #1f4d3a; color: #fff; text-decoration: none; border-radius: 0.6rem; padding: 0.85rem 1rem; margin: 0.75rem 0; font-weight: 600; }
  a.secondary { background: #243044; }
  .qr { background: #fff; border-radius: 0.6rem; padding: 0.75rem; }
  .qr svg { width: 100%; height: auto; }
  .muted { color: #5c564c; font-size: 0.92rem; }
</style>
</head>
<body>
<main>
<h1>${title}</h1>
${body}
</main>
</body>
</html>`;
}

function quietBody(status: InvitePage["status"]): string {
  const message =
    status === "expired"
      ? "This setup link has expired. Ask the shop admin for a new one."
      : status === "revoked"
        ? "This setup link was revoked. Ask the shop admin for a new one."
        : status === "used"
          ? "This phone was already set up. Ask for a new link only if you need to install it again."
          : "This setup link is not valid.";
  return `<p>${message}</p>`;
}

function readyBody(input: Extract<InvitePage, { status: "ready" }> & { apkReady: boolean; qrSvg?: string }): string {
  const uri = escapeHtml(input.provisionUri);
  const download = input.apkReady
    ? `<a class="button" href="${GATEWAY_APK_DOWNLOAD_PATH}">Download APK</a>`
    : `<p class="muted">The APK is not on this server yet. Ask the admin to publish it, then reload this page.</p>`;
  const qr = input.qrSvg ? `<div class="qr">${input.qrSvg}</div>` : "";
  return `<p>Line ${input.slot} · ${escapeHtml(input.username)}. The SIP password stays on the server until the app asks for it.</p>
${download}
<a class="button secondary" href="${uri}">Open in the app</a>
${qr}
<p class="muted">Or scan the code with the phone camera. It opens Agent Line Gateway with this line.</p>
<h2>On this phone</h2>
<ol>
<li>Download the APK and install it. If Android asks, allow this browser to install unknown apps.</li>
<li>Tap Open in the app, or scan the code.</li>
<li>Choose Agent Line Gateway as the default phone app, then allow notifications.</li>
<li>Turn on Developer options, then Wireless debugging, then Pair device with pairing code.</li>
<li>In Shizuku, enter that 6-digit code and the pairing port. Turn on Start on boot. No computer is used.</li>
<li>On Infinix, Tecno, or itel: Phone Master, Auto-start, allow Agent Line Gateway.</li>
</ol>
<p class="muted">The status line in the app should say SIP registered.</p>`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function invitePageResponse(page: InvitePage, apkReady: boolean): Promise<string> {
  if (page.status !== "ready") return renderInvitePage({ ...page, apkReady });
  let qrSvg = "";
  try {
    qrSvg = await QRCode.toString(page.provisionUri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  } catch {
    qrSvg = "";
  }
  return renderInvitePage({ ...page, apkReady, qrSvg });
}

export async function inviteHtml(page: InvitePage, root = process.cwd()): Promise<string> {
  const manifest = await readGatewayAppManifest(root);
  return invitePageResponse(page, manifest.ready);
}
