import { openPhoneFile } from "@/lib/laptop-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await context.params;
  return openPhoneFile(file);
}
