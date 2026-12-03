import { GATEWAY_APK_FILENAME, readGatewayApk } from "@/lib/gateway-app";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ name: string }> }): Promise<Response> {
  const { name } = await context.params;
  if (name !== GATEWAY_APK_FILENAME) {
    return new Response("Not found.", { status: 404 });
  }
  const bytes = await readGatewayApk();
  if (!bytes) {
    return new Response("The Gateway APK is not published on this server yet.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="${GATEWAY_APK_FILENAME}"`,
      "Content-Length": String(bytes.length),
      "Cache-Control": "public, max-age=300",
    },
  });
}
