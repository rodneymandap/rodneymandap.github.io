import { createMcpHandler } from "@modelcontextprotocol/server";
import { pipeline } from "@supabase/middleware";
import { withOAuthProtectedResource, withSupabase } from "@supabase/server";
import { createBudgetMcpServer } from "../../../../lib/mcp-budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request): Promise<Response> {
  const resource = process.env.MCP_RESOURCE_URL;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!resource || !supabaseUrl || !key) {
    return Response.json({ error: "MCP server is not configured." }, { status: 503 });
  }

  let resourceUrl: URL;
  let projectUrl: URL;
  try {
    resourceUrl = new URL(resource);
    projectUrl = new URL(supabaseUrl);
  } catch {
    return Response.json({ error: "MCP server configuration is invalid." }, { status: 503 });
  }
  const isLoopback = resourceUrl.hostname === "localhost" || resourceUrl.hostname === "127.0.0.1";
  if (resourceUrl.pathname !== "/api/mcp" || resourceUrl.search || resourceUrl.hash ||
      resourceUrl.username || resourceUrl.password ||
      (resourceUrl.protocol !== "https:" && !(resourceUrl.protocol === "http:" && isLoopback))) {
    return Response.json({ error: "MCP resource URL is invalid." }, { status: 503 });
  }
  const requestUrl = new URL(request.url);
  if (requestUrl.pathname === "/.well-known/oauth-protected-resource/api/mcp") {
    requestUrl.pathname = "/api/mcp/oauth-protected-resource";
    request = new Request(requestUrl, request);
  }
  const pathname = requestUrl.pathname;
  if (pathname !== "/api/mcp" && pathname !== "/api/mcp/oauth-protected-resource") {
    return new Response("Not found", { status: 404 });
  }

  const issuer = `${projectUrl.origin}${projectUrl.pathname.replace(/\/$/, "")}/auth/v1`;
  const handler = pipeline([
    withOAuthProtectedResource({ resourceServer: resourceUrl.href, authorizationServer: issuer }),
    withSupabase({
      auth: "user",
      issuer,
      audience: "authenticated",
      env: {
        url: supabaseUrl,
        publishableKeys: { default: key },
        jwks: new URL(`${issuer}/.well-known/jwks.json`),
      },
    }),
  ], async (req, context) => {
    if (typeof context.jwtClaims?.client_id !== "string" || !context.jwtClaims.client_id) {
      return Response.json({ error: "An OAuth client token is required." }, { status: 403 });
    }
    const { data: allowed, error } = await context.supabase.rpc("is_budget_owner");
    if (error) return Response.json({ error: "Could not verify budget access." }, { status: 503 });
    if (!allowed) return Response.json({ error: "Budget access is not authorized." }, { status: 403 });
    return createMcpHandler(() => createBudgetMcpServer(context.supabase)).fetch(req);
  });
  return handler(request);
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
export const OPTIONS = handle;
