/**
 * @jest-environment node
 */
import { createMocks } from "node-mocks-http";
import type { SupabaseClient } from "@supabase/supabase-js";
import acceptHandler from "../pages/api/invites/accept";
import validateHandler from "../pages/api/invites/validate";
import { createServiceClient, hashInvitationToken } from "../lib/invitations";

const mockCreateServiceClient = jest.mocked(createServiceClient);
jest.mock("../lib/invitations", () => ({
  ...jest.requireActual("../lib/invitations"),
  createServiceClient: jest.fn(),
}));

const token = "a".repeat(64);
const makeClient = (invitation: Record<string, unknown> | null) => {
  const maybeSingle = jest.fn().mockResolvedValue({ data: invitation, error: null });
  const eq = jest.fn().mockReturnValue({ maybeSingle });
  const select = jest.fn().mockReturnValue({ eq });
  const from = jest.fn().mockReturnValue({ select });
  const rpc = jest.fn().mockResolvedValue({ error: null });
  const createUser = jest.fn().mockResolvedValue({ data: { user: { id: "new-user" } }, error: null });
  const deleteUser = jest.fn().mockResolvedValue({ error: null });
  const client = {
    from,
    rpc,
    auth: { admin: { createUser, deleteUser } },
  };
  mockCreateServiceClient.mockReturnValue(client as unknown as SupabaseClient);
  return { client, rpc, createUser, deleteUser };
};

describe("invitation token lifecycle API", () => {
  afterEach(() => mockCreateServiceClient.mockReset());

  it("only exposes an unexpired, unused invitation for signup", async () => {
    makeClient({
      email: "person@example.com",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      accepted_at: null,
      revoked_at: null,
    });
    const { req, res } = createMocks({ method: "GET", query: { token } });

    await validateHandler(req as never, res as never);

    expect(res._getStatusCode()).toBe(200);
    expect(res._getJSONData()).toEqual({ email: "person@example.com" });
  });

  it.each([
    ["expired", { expires_at: new Date(Date.now() - 1_000).toISOString() }, "This invitation has expired."],
    ["revoked", { expires_at: new Date(Date.now() + 60_000).toISOString(), revoked_at: "2026-01-01" }, "This invitation has been revoked."],
    ["used", { expires_at: new Date(Date.now() + 60_000).toISOString(), accepted_at: "2026-01-01" }, "This invitation has already been used."],
  ])("rejects a %s invitation", async (_label, status, message) => {
    makeClient({
      email: "person@example.com",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      ...status,
    });
    const { req, res } = createMocks({ method: "GET", query: { token } });

    await validateHandler(req as never, res as never);

    expect(res._getStatusCode()).toBe(410);
    expect(res._getJSONData()).toEqual({ error: message });
  });

  it("creates the Supabase Auth account and consumes the invitation", async () => {
    const { rpc, createUser } = makeClient({
      email: "person@example.com",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      accepted_at: null,
      revoked_at: null,
    });
    const { req, res } = createMocks({
      method: "POST",
      body: { token, name: "Person Name", password: "a-secure-password" },
    });

    await acceptHandler(req as never, res as never);

    expect(res._getStatusCode()).toBe(201);
    expect(createUser).toHaveBeenCalledWith(expect.objectContaining({
      email: "person@example.com",
      password: "a-secure-password",
      email_confirm: true,
    }));
    expect(rpc).toHaveBeenCalledWith("accept_user_invitation", expect.objectContaining({
      p_user_id: "new-user",
      p_token_hash: hashInvitationToken(token),
    }));
  });

  it("does not create an account when the invitation is already used", async () => {
    const { createUser } = makeClient({
      email: "person@example.com",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      accepted_at: "2026-01-01",
      revoked_at: null,
    });
    const { req, res } = createMocks({
      method: "POST",
      body: { token, name: "Person Name", password: "a-secure-password" },
    });

    await acceptHandler(req as never, res as never);

    expect(res._getStatusCode()).toBe(410);
    expect(createUser).not.toHaveBeenCalled();
  });
});
