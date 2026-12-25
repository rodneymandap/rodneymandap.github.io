/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-key";

const mockRouter = jest.fn();
const mockQueries: Record<string, jest.Mock>[] = [];
const mockClient = {
  auth: {
    getSession: jest.fn(),
    onAuthStateChange: jest.fn(),
    oauth: {
      getAuthorizationDetails: jest.fn(),
      approveAuthorization: jest.fn(),
      denyAuthorization: jest.fn(),
      revokeGrant: jest.fn(),
    },
  },
  rpc: jest.fn(),
  from: jest.fn(),
};

jest.mock("next/router", () => ({ useRouter: () => mockRouter() }));
jest.mock("@supabase/supabase-js", () => ({ createClient: () => mockClient }));

const ConsentPage = require("../pages/oauth/consent").default;

function queryBuilder() {
  const query: Record<string, jest.Mock> & { then?: (resolve: (value: unknown) => unknown) => unknown } = {};
  for (const method of ["select", "eq", "limit", "update", "insert", "is"]) {
    query[method] = jest.fn(() => query);
  }
  query.then = resolve => Promise.resolve({ data: [], error: null }).then(resolve);
  mockQueries.push(query);
  return query;
}

describe("OAuth transaction-write consent", () => {
  beforeEach(() => {
    mockQueries.length = 0;
    mockRouter.mockReturnValue({ query: { authorization_id: "authorization" }, isReady: true });
    mockClient.auth.getSession.mockResolvedValue({ data: { session: { user: { id: "owner" } } }, error: null });
    mockClient.auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: jest.fn() } } });
    mockClient.auth.oauth.getAuthorizationDetails.mockResolvedValue({
      data: {
        authorization_id: "authorization",
        client: { id: "transaction-client", name: "Budget app" },
        user: { email: "owner@example.test" },
        redirect_uri: "https://client.example.test/callback",
        scope: "openid",
      },
      error: null,
    });
    mockClient.auth.oauth.approveAuthorization.mockResolvedValue({
      data: { redirect_url: "https://client.example.test/callback" },
      error: null,
    });
    mockClient.rpc.mockResolvedValue({ data: true, error: null });
    mockClient.from.mockImplementation(() => queryBuilder());
  });

  it("creates the budget-wide write grant only after the owner opts in", async () => {
    const assign = jest.fn();
    Object.defineProperty(window, "location", { configurable: true, value: { assign } });
    render(<ConsentPage />);

    fireEvent.click(await screen.findByRole("checkbox", { name: /allow transaction creation/i }));
    fireEvent.click(screen.getByRole("button", { name: "Allow access" }));

    await waitFor(() => expect(mockClient.auth.oauth.approveAuthorization).toHaveBeenCalled());
    expect(mockClient.from).toHaveBeenCalledWith("budget_mcp_write_grants");
    expect(mockQueries.flatMap(query => query.insert.mock.calls)).toContainEqual([expect.objectContaining({
      client_id: "transaction-client",
      operation: "create_transaction",
      resource_type: "budget",
    })]);
    expect(assign).toHaveBeenCalledWith("https://client.example.test/callback");
  });

  it("does not grant transaction writes when the owner leaves the option unchecked", async () => {
    const assign = jest.fn();
    Object.defineProperty(window, "location", { configurable: true, value: { assign } });
    render(<ConsentPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Allow access" }));

    await waitFor(() => expect(mockClient.auth.oauth.approveAuthorization).toHaveBeenCalled());
    expect(mockQueries.some(query => query.insert.mock.calls.length > 0)).toBe(false);
    expect(mockQueries.some(query => query.update.mock.calls.some(([values]) => values.revoked_at))).toBe(true);
    expect(assign).toHaveBeenCalledWith("https://client.example.test/callback");
  });
});
