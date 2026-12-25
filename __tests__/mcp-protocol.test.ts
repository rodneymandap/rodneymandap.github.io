/**
 * @jest-environment node
 */
import { createServer, type Server } from "http";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createBudgetMcpServer } from "../lib/mcp-budget";
import { GET, POST } from "../app/api/mcp/[[...path]]/route";

jest.mock("std-env", () => ({ runtime: "node" }));
jest.mock("jose", () => ({
  createRemoteJWKSet: jest.fn(),
  decodeProtectedHeader: jest.fn(() => ({ alg: "RS256", kid: "test-key" })),
  jwtVerify: jest.fn(),
}));

const accountId = "10000000-0000-4000-8000-000000000001";
const rows: Record<string, Record<string, unknown>[]> = {
  budget_accounts: [{ id: accountId, name: "Test", type: "cash", currency_code: "USD", exchange_rate: "1" }],
  budget_transactions: [
    { id: "2", account_id: accountId, date: "2026-12-02", amount: 123, kind: "income", payee: "Example" },
    { id: "1", account_id: accountId, date: "2026-12-01", amount: 1, kind: "income", payee: "Other" },
  ],
};

function fixtureClient(): SupabaseClient {
  return {
    from(table: string) {
      let data = [...(rows[table] ?? [])];
      const query = {
        select: () => query,
        order: () => query,
        gte: (column: string, value: string) => { data = data.filter(row => String(row[column]) >= value); return query; },
        lte: (column: string, value: string) => { data = data.filter(row => String(row[column]) <= value); return query; },
        eq: (column: string, value: string) => { data = data.filter(row => row[column] === value); return query; },
        or: () => query,
        range: async (start: number, end: number) => ({ data: data.slice(start, end + 1), error: null }),
      };
      return query;
    },
    rpc: async () => ({ data: { ok: false, error: { code: "authentication" } }, error: null }),
  } as unknown as SupabaseClient;
}

describe("MCP HTTP protocol", () => {
  let server: Server;
  let url: string;

  beforeAll(async () => {
    const handler = createMcpHandler(() => createBudgetMcpServer(fixtureClient()));
    server = createServer(async (req, res) => {
      req.setEncoding("utf8");
      let body = "";
      for await (const chunk of req) body += chunk;
      const response = await handler.fetch(new Request(url, {
        method: req.method,
        headers: req.headers as HeadersInit,
        body,
      }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    url = `http://127.0.0.1:${address.port}/api/mcp`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });

  async function rpc(method: string, params: object = {}) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = await response.text();
    const data = body.startsWith("event:") ? body.match(/^data: (.+)$/m)?.[1] : body;
    expect(response.status).toBe(200);
    expect(data).toBeDefined();
    return JSON.parse(data!);
  }

  it("initializes and discovers the complete tool schemas", async () => {
    const initialized = await rpc("initialize", {
      protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "contract-test", version: "1" },
    });
    expect(initialized.result.serverInfo.name).toBe("private-budget");
    const listed = await rpc("tools/list");
    expect(listed.result.tools.map((tool: { name: string }) => tool.name).sort()).toEqual([
      "confirm_create_transaction", "confirm_update_transaction", "get_budget", "get_budget_alerts", "get_cashflow_forecast",
      "get_financial_summary", "get_liabilities", "get_upcoming_bills", "list_accounts",
      "list_recurring", "list_transactions", "preview_create_transaction", "preview_update_transaction", "simulate_cashflow",
    ]);
    for (const tool of listed.result.tools) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.description).toBeTruthy();
      expect(tool.annotations.readOnlyHint).toBe(!tool.name.startsWith("confirm_"));
    }
  });

  it("calls reads with filters, pagination, minor units and empty results", async () => {
    const call = async (name: string, args: object) => {
      const result = await rpc("tools/call", { name, arguments: args });
      expect(result.result.isError).not.toBe(true);
      return JSON.parse(result.result.content[0].text);
    };
    expect(await call("list_accounts", {})).toEqual([expect.objectContaining({ currency_code: "USD", balance: 124 })]);
    expect(await call("list_transactions", { from: "2026-12-02", payee: "Example", limit: 1 }))
      .toEqual({ transactions: [expect.objectContaining({ amount: 123 })], next_offset: 1 });
    expect(await call("list_transactions", { offset: 2 })).toEqual({ transactions: [], next_offset: null });
    expect(await call("list_recurring", {})).toEqual({ series: [], occurrences: [] });
    expect(await call("preview_create_transaction", {
      account_id: accountId, date: "2026-12-24", amount: 123, kind: "income",
    })).toEqual({ ok: false, error: { code: "authentication" } });
  });

  it("returns structured errors for invalid input and unknown tools", async () => {
    const invalid = await rpc("tools/call", { name: "list_transactions", arguments: { limit: 0 } });
    expect(invalid.result.isError).toBe(true);
    const unknown = await rpc("tools/call", { name: "not_a_tool", arguments: {} });
    expect(unknown.error || unknown.result?.isError).toBeTruthy();
  });
});

describe("MCP resource authentication", () => {
  const previous = { ...process.env };
  beforeEach(() => {
    process.env.MCP_RESOURCE_URL = "http://localhost:3000/api/mcp";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "local-test-key";
  });
  afterAll(() => { process.env = previous; });

  it("serves protected-resource metadata at both paths without redirecting", async () => {
    for (const path of ["/api/mcp/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp"]) {
      const response = await GET(new Request(`http://localhost:3000${path}`));
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(await response.json()).toMatchObject({
        resource: "http://localhost:3000/api/mcp",
        authorization_servers: ["https://example.test/auth/v1"],
      });
    }
  });

  it("rejects unauthenticated requests and noncanonical paths", async () => {
    const response = await POST(new Request("http://localhost:3000/api/mcp", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    }));
    expect(response.status).toBe(401);
    expect(response.headers.get("location")).toBeNull();
    expect((await GET(new Request("http://localhost:3000/api/mcp/"))).status).toBe(404);
  });

  it("rejects a token whose audience does not match the authenticated Supabase resource", async () => {
    const { jwtVerify } = require("jose") as { jwtVerify: jest.Mock };
    jwtVerify.mockRejectedValueOnce(Object.assign(new Error("Unexpected JWT audience"), {
      code: "ERR_JWT_CLAIM_VALIDATION_FAILED",
    }));
    const response = await POST(new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { authorization: ["Bearer", "test-audience-token"].join(" "), "content-type": "application/json" },
      body: "{}",
    }));
    expect(response.status).toBe(401);
    expect(jwtVerify).toHaveBeenCalledWith(
      "test-audience-token",
      undefined,
      expect.objectContaining({ audience: "authenticated", issuer: "https://example.test/auth/v1" }),
    );
  });

  it("rejects an MCP resource URL that does not identify the canonical endpoint", async () => {
    process.env.MCP_RESOURCE_URL = "https://example.test/api/other";
    const response = await GET(new Request("http://localhost:3000/api/mcp"));
    expect(response.status).toBe(503);
  });
});
