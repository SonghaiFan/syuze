import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, context: RouteContext) {
  const upstream = process.env.SUPABASE_UPSTREAM_URL;
  if (!upstream) return new Response("Local Supabase upstream is not configured", { status: 503 });

  const { path } = await context.params;
  if (!path.length || !["auth", "rest", "storage", "functions"].includes(path[0])) {
    return new Response("Unsupported Supabase API path", { status: 404 });
  }

  const target = new URL(`/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`, upstream);
  const headers = new Headers(request.headers);
  for (const header of ["host", "connection", "content-length", "accept-encoding"]) headers.delete(header);

  const hasBody = !["GET", "HEAD"].includes(request.method);
  const init = {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    cache: "no-store" as const,
    ...(hasBody ? { duplex: "half" as const } : {}),
  } as RequestInit;

  try {
    const response = await fetch(target, init);
    const responseHeaders = new Headers(response.headers);
    for (const header of ["connection", "content-encoding", "content-length", "transfer-encoding"]) {
      responseHeaders.delete(header);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch {
    return new Response("Local Supabase is unavailable", { status: 502 });
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
