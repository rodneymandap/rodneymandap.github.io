import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
        if (table === "budget_categories") {
          if (!row.group_id && !rows.budget_category_groups.some(group => group.name === "General")) {
            rows.budget_category_groups.push({ id: "general", user_id: row.user_id, name: "General" });
          }
          rows[table].push({ id: `row${++sequence}`, group_id: row.group_id || "general", description: "", notes: "", target_amount: null, target_period: null, ...row });
        } else {
          rows[table].push({ id: `row${++sequence}`, ...row });
        }
      }
      return { error: null };
    };
    return {
      select: () => select,
      insert: (value: Row) => mutate(value),
      upsert: (value: Row | Row[]) => mutate(value, true),
      update: (value: Row) => ({
        eq: async (_field: string, id: string) => {
          if (nextError) {
            const message = nextError;
            nextError = null;
            return { error: { message } };
          }
          rows[table] = rows[table].map(row => row.id === id ? { ...row, ...value } : row);
          return { error: null };
        },
      }),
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
jest.mock("recharts", () => {
  const charts = jest.requireActual<typeof import("recharts")>("recharts");
  return {
    ...charts,
    ResponsiveContainer: ({ children, height }: { children: ReactElement; height: number }) =>
      <charts.ResponsiveContainer width={600} height={height}>{children}</charts.ResponsiveContainer>,
  };
});
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-public-key";
const BudgetPage = require("../pages/budget").default as () => ReactElement;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});

beforeEach(() => {
  rows = { budget_accounts: [], budget_categories: [], budget_category_groups: [], budget_transactions: [], budget_assignments: [] };
  allowed = true;
  session = { user: { id: "owner" } };
  nextError = null;
  sequence = 0;
  window.localStorage.clear();
  jest.clearAllMocks();
});

test("switches themes and restores the preference on the next visit", async () => {
  const { unmount } = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByRole("main").parentElement).not.toHaveClass("dark");
  fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  expect(window.localStorage.getItem("budget-tracker-theme")).toBe("dark");
  unmount();
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
  expect(window.localStorage.getItem("budget-tracker-theme")).toBe("light");
  expect(screen.getByRole("main").parentElement).not.toHaveClass("dark");
});

test("keeps the theme usable if browser storage is unavailable", async () => {
  const storage = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  expect(screen.getByRole("status")).toHaveTextContent("Could not save your theme preference");
  storage.mockRestore();
});

test("records income, assignments, spending, transfers, and corrections", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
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
  fireEvent.click(screen.getByRole("button", { name: "Add a category" }));
  fireEvent.change(screen.getByLabelText("New category name"), { target: { value: "Travel" } });
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  await screen.findByText("Travel", { selector: "strong" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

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
  fireEvent.click(screen.getByRole("button", { name: /^Groceries/ }));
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

test("category creation dialogs preserve drafts, restore focus, and show errors", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  const categoryButton = screen.getByRole("button", { name: "Add a category" });
  const groupButton = screen.getByRole("button", { name: "Add a category group" });
  fireEvent.click(categoryButton);
  expect(screen.getByRole("dialog", { name: "Add a category" })).toBeVisible();
  expect(screen.getByLabelText("New category name")).toHaveFocus();
  fireEvent.change(screen.getByLabelText("New category name"), { target: { value: "Travel" } });
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(categoryButton).toHaveFocus();
  fireEvent.click(groupButton);
  expect(screen.getByRole("dialog", { name: "Add a category group" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(groupButton).toHaveFocus();
  fireEvent.click(categoryButton);
  expect(screen.getByLabelText("New category name")).toHaveValue("Travel");
  nextError = "Could not add category";
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not add category");
  expect(screen.getByLabelText("New category name")).toHaveValue("Travel");
});

test("edits assignments in category details and compares available balance with the target", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general", description: "", notes: "", target_amount: 10000, target_period: "weekly" }];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 6000 }];
  rows.budget_transactions = [{ id: "expense", kind: "expense", category_id: "food", account_id: "bank", destination_account_id: null, date: "2026-01-15", amount: 2000, description: "Food" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.change(screen.getByLabelText("Budget month"), { target: { value: "2026-01" } });
  expect(screen.getByRole("progressbar", { name: "Groceries target progress" })).toHaveAttribute("value", "4000");
  expect(screen.getByText(/₱40.00 available of ₱100.00 weekly target/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Groceries/ }));
  expect(screen.getByLabelText("Set this month’s assignment (PHP)")).toHaveValue("60.00");
  fireEvent.change(screen.getByLabelText("Set this month’s assignment (PHP)"), { target: { value: "80" } });
  fireEvent.click(screen.getByRole("button", { name: "Set amount" }));
  await waitFor(() => expect(rows.budget_assignments).toEqual(expect.arrayContaining([expect.objectContaining({ category_id: "food", month: "2026-01-01", amount: 8000 })])));
  await waitFor(() => expect(screen.getByRole("progressbar", { name: "Groceries target progress" })).toHaveAttribute("value", "6000"));
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  expect(screen.getByLabelText("Budget month")).toHaveValue("2026-02");
  expect(screen.getByLabelText("Set this month’s assignment (PHP)")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  expect(screen.getByLabelText("Set this month’s assignment (PHP)")).toHaveValue("80.00");
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  expect(screen.getByLabelText("Budget month")).toHaveValue("2025-12");
});

test("keeps target progress within its range when a category is overspent or overfunded", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", description: "", notes: "", target_amount: 10000, target_period: "monthly" },
    { id: "save", name: "Savings", group_id: "general", description: "", notes: "", target_amount: 5000, target_period: "one-time" },
  ];
  rows.budget_assignments = [{ category_id: "save", month: "2026-01-01", amount: 8000 }];
  rows.budget_transactions = [{ id: "expense", kind: "expense", category_id: "food", account_id: "bank", destination_account_id: null, date: "2026-01-15", amount: 2000, description: "Food" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.change(screen.getByLabelText("Budget month"), { target: { value: "2026-01" } });
  expect(screen.getByRole("progressbar", { name: "Groceries target progress" })).toHaveAttribute("value", "0");
  expect(screen.getByRole("progressbar", { name: "Savings target progress" })).toHaveAttribute("value", "5000");
  expect(screen.getByText(/-₱20.00 available of ₱100.00 monthly target/)).toBeInTheDocument();
});

test("denies users outside the allowlist", async () => {
  allowed = false;
  render(<BudgetPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("not authorized");
  expect(screen.queryByText("Categories")).not.toBeInTheDocument();
});

test("keeps a transaction draft while switching sections", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByRole("button", { name: "dashboard" })).toHaveAttribute("aria-current", "page");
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

test("groups categories and persists their details and flexible targets", async () => {
  const { unmount } = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.click(screen.getByRole("button", { name: "Add a category group" }));
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Essentials" } });
  fireEvent.click(screen.getByRole("button", { name: "Add group" }));
  await screen.findByText("Essentials", { selector: "span" });

  fireEvent.click(screen.getByRole("button", { name: /^Groceries/ }));
  fireEvent.change(screen.getByLabelText("Category group"), { target: { value: rows.budget_category_groups.find(g => g.name === "Essentials")!.id } });
  fireEvent.change(screen.getByLabelText("Category description"), { target: { value: "Food for home" } });
  fireEvent.change(screen.getByLabelText("Category notes"), { target: { value: "Shop on Fridays" } });
  fireEvent.change(screen.getByLabelText("Target budget (PHP)"), { target: { value: "250.50" } });
  fireEvent.change(screen.getByLabelText("Target frequency"), { target: { value: "weekly" } });
  fireEvent.click(screen.getByRole("button", { name: "Save category details" }));
  await waitFor(() => expect(rows.budget_categories.find(c => c.name === "Groceries")).toMatchObject({
    group_id: rows.budget_category_groups.find(g => g.name === "Essentials")!.id,
    description: "Food for home", notes: "Shop on Fridays", target_amount: 25050, target_period: "weekly",
  }));
  unmount();
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.click(screen.getByRole("button", { name: /^Groceries/ }));
  expect(screen.getByLabelText("Category description")).toHaveValue("Food for home");
  expect(screen.getByLabelText("Category notes")).toHaveValue("Shop on Fridays");
  expect(screen.getByLabelText("Target budget (PHP)")).toHaveValue("250.50");
  expect(screen.getByLabelText("Target frequency")).toHaveValue("weekly");
  fireEvent.change(screen.getByLabelText("Target frequency"), { target: { value: "one-time" } });
  fireEvent.click(screen.getByRole("button", { name: "Save category details" }));
  await waitFor(() => expect(rows.budget_categories.find(c => c.name === "Groceries")?.target_period).toBe("one-time"));
  fireEvent.change(screen.getByLabelText("Target budget (PHP)"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save category details" }));
  await waitFor(() => expect(rows.budget_categories.find(c => c.name === "Groceries")).toMatchObject({ target_amount: null, target_period: null }));
});

test("rejects an invalid category target without saving", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.click(screen.getByRole("button", { name: /^Groceries/ }));
  fireEvent.change(screen.getByLabelText("Target budget (PHP)"), { target: { value: "1.234" } });
  fireEvent.click(screen.getByRole("button", { name: "Save category details" }));
  expect(screen.getByRole("alert")).toHaveTextContent("valid target amount");
  expect(rows.budget_categories.find(c => c.name === "Groceries")?.target_amount).toBeNull();
});

test("reconciles an account with income and categorized expense adjustments", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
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
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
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
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  nextError = "Database unavailable";
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Bank" } });
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Database unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByLabelText("Password");
});

test("shows monthly cashflow, recent transactions, and opens the existing transaction form", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "reserve", name: "Reserve" }];
  rows.budget_categories = [{ id: "food", name: "Groceries" }, { id: "travel", name: "Travel" }];
  rows.budget_transactions = [
    { id: "1", account_id: "bank", destination_account_id: null, category_id: null, date: "2026-01-01", kind: "income", amount: 10000, description: "Salary" },
    { id: "2", account_id: "bank", destination_account_id: null, category_id: "food", date: "2026-01-02", kind: "expense", amount: 2500, description: "Groceries" },
    { id: "3", account_id: "bank", destination_account_id: "reserve", category_id: null, date: "2026-01-03", kind: "transfer", amount: 1000, description: "Transfer" },
    { id: "4", account_id: "bank", destination_account_id: null, category_id: "food", date: "2026-02-01", kind: "expense", amount: 3000, description: "Food" },
    { id: "5", account_id: "bank", destination_account_id: null, category_id: "travel", date: "2026-02-02", kind: "expense", amount: 2000, description: "Bus" },
    { id: "6", account_id: "bank", destination_account_id: null, category_id: "food", date: "2026-02-03", kind: "expense", amount: 1000, description: "Lunch" },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.change(screen.getByLabelText("Dashboard month"), { target: { value: "2026-02" } });
  expect(screen.getByText("₱15.00")).toBeInTheDocument();
  expect(screen.getByText("-₱60.00", { selector: "dd" })).toBeInTheDocument();
  expect(screen.getByText("₱40.00")).toBeInTheDocument();
  expect(within(screen.getByText("Travel", { selector: "li span" }).closest("li")!).getByText("₱20.00")).toBeInTheDocument();
  expect(screen.queryByText("Salary")).not.toBeInTheDocument();
  expect(screen.getByText("Transfer")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Dashboard month"), { target: { value: "2026-01" } });
  expect(within(screen.getByRole("figure", { name: "Cashflow by month" })).getByText("₱100.00")).toBeInTheDocument();
  expect(screen.getByText("₱75.00", { selector: "dd" })).toBeInTheDocument();
  expect(screen.getByText("₱15.00")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  expect(screen.getByLabelText("Type")).toBeVisible();
  expect(screen.getByLabelText("Type")).toHaveFocus();
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Draft" } });
  fireEvent.click(screen.getByRole("button", { name: "dashboard" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  expect(screen.getByLabelText("Description")).toHaveValue("Draft");
});

test("explains dashboard empty states", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByText("No expenses in this month.")).toBeInTheDocument();
  expect(screen.getByText("No income or expenses in these six months.")).toBeInTheDocument();
  expect(screen.getByText("No transactions yet. Add one to get started.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "adding an account" }));
  expect(screen.getByLabelText("Account name")).toBeInTheDocument();
});

test("renders vertical monthly cashflow bars and a selected-month expense donut", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_categories = [{ id: "food", name: "Groceries" }, { id: "travel", name: "Travel" }];
  rows.budget_transactions = [
    { id: "1", account_id: "bank", date: "2026-01-01", kind: "income", amount: 10000, description: "Salary" },
    { id: "2", account_id: "bank", category_id: "food", date: "2026-01-02", kind: "expense", amount: 2000, description: "Food" },
    { id: "3", account_id: "bank", category_id: "travel", date: "2026-01-03", kind: "expense", amount: 1000, description: "Bus" },
    { id: "4", account_id: "bank", category_id: "food", date: "2026-02-01", kind: "expense", amount: 5000, description: "Shop" },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.change(screen.getByLabelText("Dashboard month"), { target: { value: "2026-01" } });
  const comparison = screen.getByRole("figure", { name: "Cashflow by month" });
  const categories = screen.getByRole("figure", { name: "Spending by category" });
  const bars = () => Array.from(comparison.querySelectorAll(".recharts-bar-rectangle path")).filter(bar => Number(bar.getAttribute("height")) > 0);
  const slices = () => categories.querySelectorAll("path.recharts-sector");
  expect(comparison.querySelector(".recharts-surface")).toBeInTheDocument();
  const [income, expenses] = bars();
  expect(Number(income.getAttribute("height"))).toBeGreaterThan(Number(income.getAttribute("width")));
  expect(Number(expenses.getAttribute("height")) / Number(income.getAttribute("height"))).toBeCloseTo(0.3);
  expect(within(comparison).getByText("Aug 2025 – Jan 2026")).toBeInTheDocument();
  expect(slices()).toHaveLength(2);
  expect(slices()[0].getAttribute("d")?.match(/A/g)).toHaveLength(2);
  expect(within(screen.getByText("Groceries", { selector: "li span" }).closest("li")!).getByText("66.7%")).toBeInTheDocument();
  expect(within(screen.getByText("Travel", { selector: "li span" }).closest("li")!).getByText("33.3%")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Dashboard month"), { target: { value: "2026-02" } });
  const february = within(comparison).getByRole("rowheader", { name: "Feb 2026" }).closest("tr")!;
  expect(within(february).getByText("-₱50.00")).toBeInTheDocument();
  expect(bars()).toHaveLength(3);
  expect(slices()).toHaveLength(1);
  expect(within(categories).getByText("100%")).toBeInTheDocument();
  expect(within(categories).queryByText("Travel")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Dashboard month"), { target: { value: "" } });
  expect(screen.getByLabelText("Dashboard month")).toHaveValue("2026-02");
  fireEvent.change(screen.getByLabelText("Dashboard month"), { target: { value: "2026-03" } });
  expect(comparison.querySelector("svg")).toBeInTheDocument();
  expect(categories.querySelector("svg")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Dashboard month"), { target: { value: "2026-08" } });
  expect(comparison.querySelector("svg")).not.toBeInTheDocument();
  expect(within(comparison).getByText("No income or expenses in these six months.")).toBeInTheDocument();
});
