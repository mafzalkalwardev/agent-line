import { dispatch } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request, context: { params: Promise<{ slug: string[] }> }): Promise<Response> {
  const { slug } = await context.params;
  return dispatch(request, slug);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
