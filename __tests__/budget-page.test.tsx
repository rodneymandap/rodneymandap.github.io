import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

type Row = Record<string, string | number | null>;
let rows: Record<string, Row[]>;
let allowed: boolean;
let session: { user: { id: string } } | null;
let authCallback: (event: string, value: typeof session) => void;
let nextError: string | null;
let sequence: number;

const mockClient = {
  auth: {
    getSession: jest.fn(async () => ({ data: { session }, error: null })),
    onAuthStateChange: jest.fn((callback: typeof authCallback) => {
      authCallback = callback;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    }),
    signInWithPassword: jest.fn(async () => {
      session = { user: { id: "owner" } };
      authCallback("SIGNED_IN", session);
      return { error: null };
    }),
    signOut: jest.fn(async () => {
      session = null;
      authCallback("SIGNED_OUT", null);
      return { error: null };
    }),
  },
  rpc: jest.fn(async () => ({ data: allowed, error: null })),
  from: jest.fn((table: string) => {
    const select = {
      order: () => select,
      range: async () => ({ data: rows[table], count: rows[table].length, error: null }),
      then: (resolve: (value: { data: Row[]; error: null }) => void) => resolve({ data: rows[table], error: null }),
    };
    const mutate = async (value: Row | Row[], upsert = false) => {
      if (nextError) {
        const message = nextError;
        nextError = null;
        return { error: { message } };
      }
      for (const row of Array.isArray(value) ? value : [value]) {
        if (upsert && table === "budget_assignments") {
          rows[table] = rows[table].filter(r => r.category_id !== row.category_id || r.month !== row.month);
        }
        rows[table].push({ id: `row${++sequence}`, ...row });
      }
      return { error: null };
    };
    return {
      select: () => select,
      insert: (value: Row) => mutate(value),
      upsert: (value: Row | Row[]) => mutate(value, true),
      delete: () => ({
        eq: async (_field: string, id: string) => {
          rows[table] = rows[table].filter(row => row.id !== id);
          return { error: null };
        },
      }),
    };
  }),
};

jest.mock("@supabase/supabase-js", () => ({ createClient: () => mockClient }));
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-public-key";
const BudgetPage = require("../pages/budget").default as () => ReactElement;

beforeEach(() => {
  rows = { budget_accounts: [], budget_categories: [], budget_transactions: [], budget_assignments: [] };
  allowed = true;
  session = { user: { id: "owner" } };
  nextError = null;
  sequence = 0;
  window.localStorage.clear();
  jest.clearAllMocks();
});

test("switches themes and restores the preference on the next visit", async () => {
  const { unmount } = render(<BudgetPage />);
  await screen.findByText("Your budget");
  expect(screen.getByRole("main").parentElement).not.toHaveClass("dark");
  fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  expect(window.localStorage.getItem("budget-tracker-theme")).toBe("dark");
  unmount();
  render(<BudgetPage />);
  await screen.findByText("Your budget");
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
  expect(window.localStorage.getItem("budget-tracker-theme")).toBe("light");
  expect(screen.getByRole("main").parentElement).not.toHaveClass("dark");
});

test("keeps the theme usable if browser storage is unavailable", async () => {
  const storage = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<BudgetPage />);
  await screen.findByText("Your budget");
  fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  expect(screen.getByRole("status")).toHaveTextContent("Could not save your theme preference");
  storage.mockRestore();
});

test("records income, assignments, spending, transfers, and corrections", async () => {
  render(<BudgetPage />);
  await screen.findByText("Your budget");
  expect(screen.queryByLabelText("Account name")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  await screen.findByText("Add your first savings account.");

  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Bank" } });
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  await screen.findByText("Bank", { selector: "strong" });
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Reserve" } });
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  await screen.findByText("Reserve", { selector: "strong" });

  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  expect(screen.getByText("Groceries", { selector: "strong" })).toBeInTheDocument();
  fireEvent.click(screen.getByText("Add a category"));
  fireEvent.change(screen.getByLabelText("New category name"), { target: { value: "Travel" } });
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  await screen.findByText("Travel", { selector: "strong" });

  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  expect(screen.queryByLabelText("Type")).not.toBeVisible();
  fireEvent.click(screen.getByText("New transaction"));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "income" } });
  fireEvent.change(screen.getByLabelText("Account"), { target: { value: "row10" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Salary" } });
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  await screen.findByText("Salary", { selector: "strong" });

  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  const category = rows.budget_categories.find(row => row.name === "Groceries")!;
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: category.id } });
  fireEvent.change(screen.getByLabelText("Set this month’s assignment (PHP)"), { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: "Set amount" }));
  await waitFor(() => expect(rows.budget_assignments).toHaveLength(1));

  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  fireEvent.click(screen.getByText("New transaction"));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "expense" } });
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: category.id } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "25" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Shop" } });
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  await screen.findByText("Shop", { selector: "strong" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  await screen.findByText("Overspent");

  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  fireEvent.click(screen.getByText("New transaction"));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  fireEvent.change(screen.getByLabelText("Destination account"), { target: { value: "row11" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Move" } });
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  await screen.findByText("Move", { selector: "strong" });

  jest.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Delete Shop" }));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(2));
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  await waitFor(() => expect(screen.queryByText("Overspent")).not.toBeInTheDocument());
});

test("denies users outside the allowlist", async () => {
  allowed = false;
  render(<BudgetPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("not authorized");
  expect(screen.queryByText("Categories")).not.toBeInTheDocument();
});

test("keeps a transaction draft while switching sections", async () => {
  render(<BudgetPage />);
  await screen.findByText("Your budget");
  expect(screen.getByRole("button", { name: "budget" })).toHaveAttribute("aria-current", "page");
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  expect(screen.queryByText("Categories")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("New transaction"));
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Draft" } });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  expect(screen.queryByLabelText("Description")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  fireEvent.click(screen.getByText("New transaction"));
  expect(screen.getByLabelText("Description")).toHaveValue("Draft");
});

test("reconciles an account with income and categorized expense adjustments", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_categories = [{ id: "food", name: "Groceries" }];
  render(<BudgetPage />);
  await screen.findByText("Your budget");
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "Reconcile Bank" }));
  fireEvent.change(screen.getByLabelText("Actual balance (PHP)"), { target: { value: "100.25" } });
  expect(screen.getByText(/as income, ready to assign/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save adjustment" }));
  await screen.findByRole("status");
  expect(rows.budget_transactions[0]).toMatchObject({ account_id: "bank", kind: "income", amount: 10025, category_id: null, description: "Balance reconciliation" });

  fireEvent.click(screen.getByRole("button", { name: "Reconcile Bank" }));
  fireEvent.change(screen.getByLabelText("Actual balance (PHP)"), { target: { value: "100.25" } });
  expect(screen.getByText("Balances match. No adjustment needed.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save adjustment" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Actual balance (PHP)"), { target: { value: "-10.00" } });
  expect(screen.getByRole("button", { name: "Save adjustment" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Adjustment category"), { target: { value: "food" } });
  fireEvent.click(screen.getByRole("button", { name: "Save adjustment" }));
  await screen.findByRole("status");
  expect(rows.budget_transactions[1]).toMatchObject({ account_id: "bank", kind: "expense", amount: 11025, category_id: "food", description: "Balance reconciliation" });
  expect(screen.getByText("-₱10.00")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  expect(screen.getByText("Overspent")).toBeInTheDocument();
});

test("requires review if the account balance changed before reconciliation", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_categories = [{ id: "food", name: "Groceries" }];
  render(<BudgetPage />);
  await screen.findByText("Your budget");
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "Reconcile Bank" }));
  fireEvent.change(screen.getByLabelText("Actual balance (PHP)"), { target: { value: "100" } });
  rows.budget_transactions.push({ id: "external", user_id: "owner", account_id: "bank", destination_account_id: null, category_id: null, date: "2026-01-01", kind: "income", amount: 2000, description: "External" });
  fireEvent.click(screen.getByRole("button", { name: "Save adjustment" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("account balance changed");
  expect(rows.budget_transactions).toHaveLength(1);
  expect(screen.getByText("+₱80.00")).toBeInTheDocument();
});

test("signs in and shows database errors", async () => {
  session = null;
  render(<BudgetPage />);
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "person@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByText("Your budget");
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  nextError = "Database unavailable";
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Bank" } });
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Database unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByLabelText("Password");
});
