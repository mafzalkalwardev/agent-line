import { inviteHtml } from "@/lib/gateway-invite-page";
import { getRuntime } from "@/lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await context.params;
  const page = getRuntime().gatewayInvitePage(token);
  const html = await inviteHtml(page);
  return new Response(html, {
    status: page.status === "missing" ? 404 : 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
