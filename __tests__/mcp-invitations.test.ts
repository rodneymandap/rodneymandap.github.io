/**
 * @jest-environment node
 */
import { createMocks } from "node-mocks-http";
import { createClient } from "@supabase/supabase-js";
import { requireInviteAdmin } from "../lib/invitations";

jest.mock("@supabase/supabase-js", () => ({ createClient: jest.fn() }));

describe("OAuth invitation administration", () => {
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const getUser = jest.fn();
  const getClaims = jest.fn();
  const maybeSingle = jest.fn();
  const from = jest.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }));

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
    jest.mocked(createClient).mockReturnValue({ auth: { getUser, getClaims }, from } as never);
    getUser.mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
    maybeSingle.mockResolvedValue({ data: { user_id: "owner" }, error: null });
  });
  afterEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    process.env.SUPABASE_SERVICE_ROLE_KEY = oldKey;
    jest.clearAllMocks();
  });

  it("rejects a verified OAuth token even for an invitation admin", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "owner", client_id: "client" } }, error: null });
    const { req, res } = createMocks({ headers: { authorization: "Bearer token" } });
    expect(await requireInviteAdmin(req as never, res as never)).toBeNull();
    expect(res._getStatusCode()).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });

  it("allows an ordinary verified administrator session", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "owner" } }, error: null });
    const { req, res } = createMocks({ headers: { authorization: "Bearer token" } });
    expect(await requireInviteAdmin(req as never, res as never)).toEqual(expect.objectContaining({ user: { id: "owner" } }));
  });

  it("fails closed when verified claims cannot be obtained", async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error("invalid") });
    const { req, res } = createMocks({ headers: { authorization: "Bearer token" } });
    expect(await requireInviteAdmin(req as never, res as never)).toBeNull();
    expect(res._getStatusCode()).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });
});
