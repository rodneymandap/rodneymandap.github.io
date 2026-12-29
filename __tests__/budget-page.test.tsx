import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { accountBalance, type Account, type Transaction } from "../lib/budget";

type Row = Record<string, string | number | boolean | null | { due_date: string; payment: number }[]>;
let rows: Record<string, Row[]>;
let allowed: boolean;
let session: { user: { id: string } } | null;
let authCallback: (event: string, value: typeof session) => void;
let nextError: string | null;
let nextDeleteError: { message: string; code: string } | null;
let nextRestoreError: string | null;
let holdTransactionInsert: Promise<void> | null;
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
  rpc: jest.fn(async (name: string, args?: Record<string, string | number | null>) => {
    if (name === "is_budget_owner") return { data: allowed, error: null };
    if (name === "restore_budget_backup") {
      if (nextRestoreError) {
        const message = nextRestoreError;
        nextRestoreError = null;
        return { data: null, error: { message } };
      }
      return { data: { accounts: 0, transactions: 0 }, error: null };
    }
    if (name === "create_recurring_transaction" && args) {
      rows.budget_recurring_series.push({ id: `row${++sequence}`, ...args, active: 1 });
      rows.budget_transactions.push({
        id: `row${++sequence}`, account_id: args.account_id, category_id: args.category_id, destination_account_id: null,
        kind: args.kind, description: args.description, payee: args.payee, amount: args.amount, date: args.start_date,
      });
      return { data: null, error: null };
    }
    if (name === "update_budget_transaction" && args) {
      if (nextError) {
        const message = nextError;
        nextError = null;
        return { data: null, error: { message } };
      }
      const transaction = rows.budget_transactions.find(row => row.id === args.p_transaction_id);
      if (!transaction) return { data: null, error: { message: "Transaction not found" } };
      const occurrence = transaction.recurring_series_id
        ? rows.budget_recurring_occurrences.find(row => row.series_id === transaction.recurring_series_id && row.scheduled_date === transaction.recurring_scheduled_date && row.status === "confirmed")
        : null;
      if (transaction.recurring_series_id && !occurrence) {
        return { data: null, error: { message: "The recurring occurrence link is missing; the transaction was not changed" } };
      }
      Object.assign(transaction, {
        amount: args.p_amount, date: args.p_date, description: args.p_description,
        payee: args.p_payee, category_id: args.p_category_id,
      });
      if (occurrence) Object.assign(occurrence, { amount: args.p_amount, description: args.p_description });
      return { data: null, error: null };
    }
    if (name === "rename_budget_category" && args) {
      if (nextError) {
        const message = nextError;
        nextError = null;
        return { data: null, error: { message } };
      }
      const category = rows.budget_categories.find(row => row.id === args.p_category_id);
      if (!category || category.name !== args.p_expected_name) return { data: null, error: { message: "This category changed elsewhere. Reload and try again." } };
      if (rows.budget_categories.some(row => row.id !== args.p_category_id && String(row.name).toLocaleLowerCase() === String(args.p_name).toLocaleLowerCase())) {
        return { data: null, error: { message: "A category with this name already exists" } };
      }
      category.name = String(args.p_name).trim();
      return { data: null, error: null };
    }
    if (name === "set_budget_assignment" && args) {
      if (nextError) {
        const message = nextError;
        nextError = null;
        return { data: null, error: { message } };
      }
      const assignment = rows.budget_assignments.find(row => row.category_id === args.p_category_id && row.month === args.p_month);
      const expected = args.p_expected_amount;
      if (assignment ? assignment.amount !== expected : expected !== null) return { data: null, error: { message: "This assignment changed elsewhere. Reload and try again." } };
      if (assignment) assignment.amount = args.p_amount as number;
      else rows.budget_assignments.push({ category_id: String(args.p_category_id), month: String(args.p_month), amount: args.p_amount as number });
      return { data: null, error: null };
    }
    if (name === "reset_budget_assignments" && args) {
      if (nextError) {
        const message = nextError;
        nextError = null;
        return { data: null, error: { message } };
      }
      const selected = args.p_assignments as unknown as { category_id: string; expected_amount: number }[];
      const matches = selected.map(item => rows.budget_assignments.find(row => row.category_id === item.category_id && row.month === args.p_month));
      if (matches.some((row, index) => !row || row.amount !== selected[index].expected_amount)) {
        return { data: null, error: { message: "This assignment changed elsewhere. Reload and try again." } };
      }
      matches.forEach(row => { row!.amount = 0; });
      return { data: null, error: null };
    }
    if (name === "move_budget_category" && args) {
      if (nextError) {
        const message = nextError;
        nextError = null;
        return { data: null, error: { message } };
      }
      const sorted = (groupId: string) => rows.budget_categories.filter(row => row.group_id === groupId)
        .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)));
      const source = sorted(String(args.p_source_group_id));
      const target = sorted(String(args.p_target_group_id));
      if (JSON.stringify(source.map(row => row.id)) !== JSON.stringify(args.p_expected_source_ids)
        || JSON.stringify(target.map(row => row.id)) !== JSON.stringify(args.p_expected_target_ids)) {
        return { data: null, error: { message: "Categories changed elsewhere. Reload and try again." } };
      }
      const index = source.findIndex(row => row.id === args.p_category_id);
      if (index < 0 || Number(args.p_target_index) < 0 || Number(args.p_target_index) > target.length) {
        return { data: null, error: { message: "Invalid category move" } };
      }
      const [moved] = source.splice(index, 1);
      moved.group_id = String(args.p_target_group_id);
      target.splice(Number(args.p_target_index), 0, moved);
      source.forEach((row, sort_order) => { row.sort_order = sort_order; });
      target.forEach((row, sort_order) => { row.sort_order = sort_order; });
      return { data: null, error: null };
    }
    if ((name === "reorder_budget_category_groups" || name === "reorder_budget_categories") && args) {
      if (nextError) {
        const message = nextError;
        nextError = null;
        return { data: null, error: { message } };
      }
      const ordered = (items: Row[]) => [...items].sort((a, b) => {
        if (a.sort_order !== undefined || b.sort_order !== undefined) return Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id));
        return String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id));
      });
      const isGroupOrder = name === "reorder_budget_category_groups";
      const groupId = String(args.p_group_id ?? "");
      const relevant = isGroupOrder ? rows.budget_category_groups : rows.budget_categories.filter(row => row.group_id === groupId);
      const expected = args[isGroupOrder ? "p_expected_group_ids" : "p_expected_category_ids"] as unknown as string[];
      const desired = args[isGroupOrder ? "p_group_ids" : "p_category_ids"] as unknown as string[];
      if (JSON.stringify(ordered(relevant).map(row => row.id)) !== JSON.stringify(expected)) {
        return { data: null, error: { message: "Categories changed elsewhere. Reload and try again." } };
      }
      desired.forEach((id, sort_order) => {
        const row = relevant.find(item => item.id === id);
        if (row) row.sort_order = sort_order;
      });
      return { data: null, error: null };
    }
    if (name !== "create_budget_account" || !args) throw new Error(`Unexpected RPC: ${name}`);
    if (nextError) {
      const message = nextError;
      nextError = null;
      return { data: null, error: { message } };
    }
    const id = `row${++sequence}`;
    rows.budget_accounts.push({
      id, user_id: session!.user.id, name: args.account_name, type: args.account_type || "other",
      currency_code: args.account_currency || "PHP", exchange_rate: Number(args.account_exchange_rate || 1),
    });
    const balance = Number(args.opening_balance);
    const liability = args.account_type === "loan" || args.account_type === "credit_card";
    if (balance !== 0) rows.budget_transactions.push({
      id: `row${++sequence}`, user_id: session!.user.id, account_id: id,
      category_id: !liability && balance < 0 ? args.opening_category : null, destination_account_id: null,
      date: args.opening_date, kind: liability ? "adjustment" : balance < 0 ? "expense" : "income",
      adjustment_direction: liability ? balance < 0 ? "decrease" : "increase" : null,
      description: "Opening balance", amount: Math.abs(balance), protected_reason: "opening_balance",
    });
    return { data: id, error: null };
  }),
  from: jest.fn((table: string) => {
    const tableRows = () => table === "budget_accounts" ? rows[table].map(row => ({ type: "other", currency_code: "PHP", exchange_rate: 1, ...row })) : rows[table];
    const select = {
      order: () => select,
      range: async () => ({ data: tableRows(), count: rows[table].length, error: null }),
      then: (resolve: (value: { data: Row[]; error: null }) => void) => resolve({ data: tableRows(), error: null }),
    };
    const mutate = async (value: Row | Row[], upsert = false) => {
      if (table === "budget_transactions" && holdTransactionInsert) await holdTransactionInsert;
      if (nextError) {
        const message = nextError;
        nextError = null;
        return { error: { message } };
      }
      for (const row of Array.isArray(value) ? value : [value]) {
        if (upsert && table === "budget_assignments") {
          rows[table] = rows[table].filter(r => r.category_id !== row.category_id || r.month !== row.month);
        }
        if (upsert && table === "budget_loan_schedules") {
          rows[table] = rows[table].filter(r => r.account_id !== row.account_id);
        }
        if (upsert && table === "budget_preferences") {
          rows[table] = rows[table].filter(r => r.user_id !== row.user_id);
        }
        if (table === "budget_savings_goals") {
          rows[table].push({ id: `row${++sequence}`, archived_at: null, created_at: "2026-01-01T00:00:00Z", ...row });
        } else if (table === "budget_categories") {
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
          if (nextDeleteError) {
            const error = nextDeleteError;
            nextDeleteError = null;
            return { error };
          }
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
const BudgetPage = require("../pages/budget-classic").default as () => ReactElement;
const MainBudgetPage = require("../pages/budget").default as () => ReactElement;
const BudgetApp = require("../pages/budget").BudgetApp as (props: { redesign: boolean }) => ReactElement;

function chooseMonth(label: "Budget month" | "Dashboard month", value: string) {
  const [year, month] = value.split("-");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label} `) }));
  const picker = screen.getByRole("dialog", { name: `${label} picker` });
  fireEvent.change(within(picker).getByRole("textbox", { name: "Year" }), { target: { value: year } });
  const name = new Intl.DateTimeFormat("en-PH", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2020, Number(month) - 1, 1)));
  fireEvent.click(within(picker).getByRole("button", { name: `${name} ${Number(year)}` }));
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});

beforeEach(() => {
  rows = { budget_accounts: [], budget_categories: [], budget_category_groups: [], budget_transactions: [], budget_assignments: [], budget_loan_schedules: [], budget_savings_goals: [], budget_preferences: [], budget_recurring_series: [], budget_recurring_occurrences: [] };
  allowed = true;
  session = { user: { id: "owner" } };
  nextError = null;
  nextDeleteError = null;
  nextRestoreError = null;
  holdTransactionInsert = null;
  sequence = 0;
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  window.sessionStorage.clear();
  jest.clearAllMocks();
});

test("keeps all tracker sections available in navigation", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  const nav = screen.getByRole("navigation", { name: "Budget tracker sections" });
  for (const section of ["dashboard", "reports", "goals", "budget", "accounts", "transactions", "settings"]) {
    const item = within(nav).getByRole("button", { name: section });
    fireEvent.click(item);
    expect(item).toHaveAttribute("aria-current", "page");
  }
});

test("mobile Home uses the dashboard metrics, charts, and transaction entry", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_categories = [{ id: "food", name: "Food" }];
  rows.budget_transactions = [
    { id: "income", account_id: "bank", destination_account_id: null, category_id: null, date: "2026-01-01", kind: "income", amount: 10000, description: "Salary" },
    { id: "expense", account_id: "bank", destination_account_id: null, category_id: "food", date: "2026-01-02", kind: "expense", amount: 2500, description: "Lunch" },
  ];
  render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(within(nav).getByRole("button", { name: "Mobile Home" }));
  const dashboard = document.querySelector<HTMLElement>(".budget-dashboard")!;
  chooseMonth("Dashboard month", "2026-01");
  expect(within(dashboard).getByText("Monthly income").parentElement).toHaveTextContent("₱100.00");
  expect(within(dashboard).getByText("Monthly expense").parentElement).toHaveTextContent("₱25.00");
  expect(within(dashboard).getByRole("figure", { name: "Net worth by month" })).toBeInTheDocument();
  expect(within(dashboard).getByRole("figure", { name: "Cashflow by month" })).toBeInTheDocument();
  expect(within(dashboard).getByRole("figure", { name: "Spending by category" })).toBeInTheDocument();
  expect(within(dashboard).getByRole("heading", { name: "Upcoming bills and recurring income" })).toBeInTheDocument();
  expect(within(dashboard).getByRole("heading", { name: "Debt payoff planner" })).toBeInTheDocument();
  expect(within(dashboard).getByRole("heading", { name: "Savings goals" })).toBeInTheDocument();
  expect(within(dashboard).getByRole("heading", { name: "Recent transactions" })).toBeInTheDocument();
  const trigger = within(dashboard).getByRole("button", { name: "Add transaction" });
  expect(trigger).toHaveClass("budget-mobile-add-transaction");
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Add transaction" });
  expect(within(dialog).getByLabelText("Source account")).toHaveValue("bank");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  fireEvent.click(within(dashboard).getByRole("button", { name: "View all goals" }));
  expect(screen.getByRole("button", { name: "Add a goal" })).toBeInTheDocument();
  fireEvent.click(within(nav).getByRole("button", { name: "Mobile Home" }));
  const originalMatchMedia = window.matchMedia;
  const scrollTo = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: () => ({ matches: true }) });
  fireEvent.click(within(document.querySelector<HTMLElement>(".budget-dashboard")!).getByRole("button", { name: "View accounts" }));
  expect(within(nav).getByRole("button", { name: "Mobile Accounts" })).toHaveAttribute("aria-current", "page");
  expect(document.querySelector(".budget-mobile-accounts")).toBeInTheDocument();
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: originalMatchMedia });
  scrollTo.mockRestore();
});

test("redesign mobile navigation uses distinct decorative icons and keeps sections selectable", async () => {
  render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  const paths = new Set<string>();
  const buttons = within(nav).getAllByRole("button");

  expect(buttons).toHaveLength(5);
  for (const label of ["Home", "Plan", "Spending", "Accounts", "Reflect"]) {
    const item = within(nav).getByRole("button", { name: `Mobile ${label}` });
    const icon = item.querySelector("svg");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    const path = icon?.querySelector("path")?.getAttribute("d");
    expect(path).toBeTruthy();
    paths.add(path!);
    fireEvent.click(item);
    expect(item).toHaveAttribute("aria-current", "page");
    expect(buttons.filter(button => button.getAttribute("aria-current") === "page")).toEqual([item]);
    expect(buttons.filter(button => button.classList.contains("active"))).toEqual([item]);
  }
  expect(paths.size).toBe(5);
});

test.each([
  ["/", { budgetView: "dashboard" }, "Home"],
  ["/", { budgetView: "budget" }, "Plan"],
  ["/?view=transactions", null, "Spending"],
  ["/?view=account&budgetAccount=bank", null, "Accounts"],
  ["/?view=reports", null, "Reflect"],
])("mobile navigation restores %s with one selected destination", async (url, state, label) => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  window.history.replaceState(state, "", url);
  const visit = render(<BudgetApp redesign />);
  const assertSelected = async () => {
    const nav = await screen.findByRole("navigation", { name: "Budget mobile navigation" });
    const item = within(nav).getByRole("button", { name: `Mobile ${label}` });
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(nav.querySelectorAll(".active")).toHaveLength(1);
    expect(item).toHaveAttribute("aria-current", "page");
    expect(item).toHaveClass("active");
  };
  await assertSelected();
  visit.unmount();
  render(<BudgetApp redesign />);
  await assertSelected();
});

test("mobile navigation follows history changes without stale selections", async () => {
  render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(within(nav).getByRole("button", { name: "Mobile Spending" }));
  fireEvent.click(within(nav).getByRole("button", { name: "Mobile Reflect" }));

  for (const [url, label] of [["/?view=transactions", "Spending"], ["/?view=reports", "Reflect"]]) {
    window.history.replaceState(null, "", url);
    fireEvent(window, new PopStateEvent("popstate"));
    const selected = within(nav).getByRole("button", { name: `Mobile ${label}` });
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(nav.querySelectorAll(".active")).toHaveLength(1);
    expect(selected).toHaveAttribute("aria-current", "page");
    expect(selected).toHaveClass("active");
  }
});

test("mobile category details keep Plan selected", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general", target_amount: null, target_period: null }];
  render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  const plan = document.querySelector<HTMLElement>(".budget-mobile-plan")!;
  fireEvent.click(await within(plan).findByRole("button", { name: /Groceries/ }));
  fireEvent.click(within(plan).getByRole("button", { name: "Details" }));
  expect(screen.getByRole("dialog", { name: "Groceries" })).toBeInTheDocument();
  const selected = within(nav).getByRole("button", { name: "Mobile Plan" });
  expect(selected).toHaveAttribute("aria-current", "page");
  expect(selected).toHaveClass("active");
  expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(nav.querySelectorAll(".active")).toHaveLength(1);
});

test.each([true, false])("mobile plan opens transaction entry and restores focus with account available: %s", async hasAccount => {
  if (hasAccount) rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  const plan = document.querySelector<HTMLElement>(".budget-mobile-plan")!;
  const trigger = within(plan).getByRole("button", { name: "Add transaction" });
  const appbar = document.querySelector<HTMLElement>(".budget-mobile-appbar")!;
  expect(within(appbar).queryByRole("button", { name: "Add category" })).not.toBeInTheDocument();
  expect(within(appbar).queryByRole("button", { name: "Plan menu" })).not.toBeInTheDocument();
  expect(within(appbar).getByRole("button", { name: /^Choose month/ })).toBeInTheDocument();
  expect(trigger).toHaveAttribute("aria-controls", "add-transaction-dialog");
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Add transaction" });
  if (hasAccount) expect(within(dialog).getByLabelText("Source account")).toHaveValue("bank");
  else expect(within(dialog).getByText("Add an account before recording a transaction.")).toBeVisible();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  fireEvent.click(screen.getByRole("button", { name: "Mobile Spending" }));
  expect(document.querySelector(".budget-mobile-appbar")).not.toBeInTheDocument();
  const spendingTrigger = document.querySelector<HTMLButtonElement>(".budget-mobile-add-transaction")!;
  expect(spendingTrigger).toHaveAttribute("aria-controls", "add-transaction-dialog");
  fireEvent.click(spendingTrigger);
  const spendingDialog = screen.getByRole("dialog", { name: "Add transaction" });
  if (hasAccount) expect(within(spendingDialog).getByLabelText("Source account")).toHaveValue("bank");
  else expect(within(spendingDialog).getByText("Add an account before recording a transaction.")).toBeVisible();
  fireEvent.click(within(spendingDialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(spendingTrigger).toHaveFocus());
  fireEvent.click(screen.getByRole("button", { name: "Mobile Home" }));
  const homeTrigger = document.querySelector<HTMLButtonElement>(".budget-dashboard .budget-mobile-add-transaction")!;
  fireEvent.click(homeTrigger);
  const homeDialog = screen.getByRole("dialog", { name: "Add transaction" });
  if (hasAccount) expect(within(homeDialog).getByLabelText("Source account")).toHaveValue("bank");
  else expect(within(homeDialog).getByText("Add an account before recording a transaction.")).toBeVisible();
  fireEvent.click(within(homeDialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(homeTrigger).toHaveFocus());
});

test("mobile plan month picker selects a budget month", async () => {
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  const appbar = document.querySelector<HTMLElement>(".budget-mobile-appbar")!;
  const trigger = within(appbar).getByRole("button", { name: /^Choose month/ });
  fireEvent.click(trigger);
  const picker = within(appbar).getByRole("dialog", { name: "Choose month picker" });
  fireEvent.change(within(picker).getByLabelText("Year"), { target: { value: "2020" } });
  fireEvent.click(within(picker).getByRole("button", { name: "January 2020" }));
  expect(trigger).toHaveAccessibleName("Choose month January 2020");
  expect(trigger).toHaveFocus();
});

test("mobile Plan actions preserve the month, dismiss, and open management and creation", async () => {
  rows.budget_category_groups = [{ id: "needs", name: "Needs", sort_order: 0 }];
  rows.budget_categories = [{ id: "food", name: "🛒 Food", group_id: "needs", target_amount: 2500, target_period: "monthly", sort_order: 0 }];
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  const appbar = document.querySelector<HTMLElement>(".budget-mobile-appbar")!;
  const month = within(appbar).getByRole("button", { name: /^Choose month/ });
  fireEvent.click(month);
  const picker = within(appbar).getByRole("dialog", { name: "Choose month picker" });
  fireEvent.change(within(picker).getByLabelText("Year"), { target: { value: "2020" } });
  fireEvent.click(within(picker).getByRole("button", { name: "January 2020" }));
  const actions = within(appbar).getByRole("button", { name: "Plan actions" });
  fireEvent.click(actions);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(actions).toHaveFocus();
  expect(actions).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(actions);
  fireEvent.pointerDown(document.body);
  expect(actions).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(actions);
  fireEvent.click(within(appbar).getByRole("button", { name: "Manage plan" }));
  const manage = screen.getByRole("dialog", { name: "Manage plan" });
  expect(within(manage).getByText("🛒 Food")).toBeInTheDocument();
  expect(within(manage).getByRole("button", { name: "Edit target for 🛒 Food" })).toHaveTextContent("25.00");
  expect(within(manage).getByText(/Monthly targets:/)).toHaveTextContent("25.00");
  fireEvent.click(within(manage).getByRole("button", { name: "‹ Plan" }));
  expect(actions).toHaveFocus();
  expect(month).toHaveAccessibleName("Choose month January 2020");
  fireEvent.click(actions);
  fireEvent.click(within(appbar).getByRole("button", { name: "Add group" }));
  const create = screen.getByRole("dialog", { name: "Add a category group" });
  expect(within(create).getByLabelText("Group name")).toHaveFocus();
  fireEvent.click(within(create).getByRole("button", { name: "Cancel" }));
  expect(actions).toHaveFocus();
});

test("mobile Plan actions are unavailable before sign-in", async () => {
  session = null;
  render(<BudgetApp redesign />);
  await screen.findByRole("heading", { name: "Sign in" });
  expect(screen.queryByRole("button", { name: "Plan actions" })).not.toBeInTheDocument();
});

test("mobile ordering saves expected IDs, supports empty groups and reports conflicts", async () => {
  rows.budget_category_groups = [
    { id: "needs", name: "Needs", sort_order: 0 },
    { id: "empty", name: "Empty", sort_order: 1 },
    { id: "cards", name: "Card payments", sort_order: 2, system_key: "credit_card_payments" },
  ];
  rows.budget_categories = [
    { id: "food", name: "🛒 Food", group_id: "needs", sort_order: 0, target_amount: 2500, target_period: "monthly" },
    { id: "home", name: "Home", group_id: "needs", sort_order: 1, target_amount: null, target_period: null },
    { id: "payment", name: "Payment", group_id: "cards", sort_order: 0, credit_card_account_id: "card" },
  ];
  rows.budget_accounts = [{ id: "card", name: "Visa", type: "credit_card" }];
  rows.budget_assignments = [{ category_id: "food", month: "2020-01-01", amount: 1500 }];
  const originalAssignments = JSON.stringify(rows.budget_assignments);
  const { unmount } = render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(screen.getByRole("button", { name: "Plan actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Reorder categories" }));
  let dialog = screen.getByRole("dialog", { name: "Reorder categories" });
  expect(within(dialog).getByText("Drop categories here")).toBeInTheDocument();
  expect(within(dialog).queryByLabelText("Move Visa Payment to group")).not.toBeInTheDocument();
  const groupPicker = within(dialog).getByLabelText("Move 🛒 Food to group");
  expect(within(groupPicker).queryByRole("option", { name: "Card payments" })).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Move 🛒 Food down" }));
  await waitFor(() => expect(mockClient.rpc).toHaveBeenCalledWith("reorder_budget_categories", {
    p_group_id: "needs", p_category_ids: ["home", "food"], p_expected_category_ids: ["food", "home"],
  }));
  await waitFor(() => expect(within(dialog).getByText("🛒 Food moved to position 2 of 2.")).toBeInTheDocument());
  fireEvent.change(within(dialog).getByLabelText("Move 🛒 Food to group"), { target: { value: "empty" } });
  await waitFor(() => expect(mockClient.rpc).toHaveBeenCalledWith("move_budget_category", {
    p_category_id: "food", p_source_group_id: "needs", p_target_group_id: "empty", p_target_index: 0,
    p_expected_source_ids: ["home", "food"], p_expected_target_ids: [],
  }));
  await waitFor(() => expect(within(dialog).getByText("🛒 Food moved to Empty, position 1 of 1.")).toBeInTheDocument());
  fireEvent.click(within(dialog).getByRole("button", { name: "Move group Empty up" }));
  await waitFor(() => expect(within(dialog).getByText("Empty moved to position 1 of 3.")).toBeInTheDocument());
  expect(mockClient.rpc).toHaveBeenCalledWith("reorder_budget_category_groups", {
    p_group_ids: ["empty", "needs", "cards"], p_expected_group_ids: ["needs", "empty", "cards"],
  });
  nextError = "Categories changed elsewhere. Reload and try again.";
  fireEvent.click(within(dialog).getByRole("button", { name: "Move group Empty down" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Categories changed elsewhere");
  expect(within(dialog).getByText("The order was not changed.")).toBeInTheDocument();
  expect(JSON.stringify(rows.budget_assignments)).toBe(originalAssignments);
  expect(rows.budget_categories.find(category => category.id === "food")).toMatchObject({ group_id: "empty", target_amount: 2500 });
  fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
  expect(screen.getByRole("dialog", { name: "Manage plan" })).toBeInTheDocument();
  unmount();
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(screen.getByRole("button", { name: "Plan actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Reorder categories" }));
  dialog = screen.getByRole("dialog", { name: "Reorder categories" });
  expect(Array.from(dialog.querySelectorAll("[data-budget-group]")).map(item => item.getAttribute("data-budget-group"))).toEqual(["empty", "needs", "cards"]);
  expect(within(dialog.querySelector<HTMLElement>('[data-budget-group="empty"]')!).getByText("🛒 Food")).toBeInTheDocument();
});

test("mobile drag handles move a category into an empty group", async () => {
  rows.budget_category_groups = [{ id: "needs", name: "Needs", sort_order: 0 }, { id: "empty", name: "Empty", sort_order: 1 }];
  rows.budget_categories = [{ id: "food", name: "Food", group_id: "needs", sort_order: 0 }];
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(screen.getByRole("button", { name: "Plan actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Reorder categories" }));
  const dialog = screen.getByRole("dialog", { name: "Reorder categories" });
  const original = document.elementFromPoint;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => within(dialog).getByText("Drop categories here") });
  const pointer = (target: Node | Window, type: string, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: y });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(target, event);
  };
  pointer(within(dialog).getByRole("button", { name: "Drag category Food" }), "pointerdown", 10);
  pointer(window, "pointermove", 40);
  pointer(window, "pointerup", 40);
  if (original) Object.defineProperty(document, "elementFromPoint", { configurable: true, value: original });
  else delete (document as Partial<Document>).elementFromPoint;
  await waitFor(() => expect(rows.budget_categories[0].group_id).toBe("empty"));
  expect(mockClient.rpc).toHaveBeenCalledWith("move_budget_category", expect.objectContaining({ p_category_id: "food", p_expected_target_ids: [] }));
});

test("mobile reorder auto-scrolls long lists while dragging", async () => {
  rows.budget_category_groups = [{ id: "needs", name: "Needs", sort_order: 0 }];
  rows.budget_categories = Array.from({ length: 30 }, (_, index) => ({ id: `c${index}`, name: `Category ${index}`, group_id: "needs", sort_order: index }));
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(screen.getByRole("button", { name: "Plan actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Reorder categories" }));
  const dialog = screen.getByRole("dialog", { name: "Reorder categories" });
  const scroll = dialog.querySelector<HTMLElement>(".budget-mobile-plan-dialog-scroll")!;
  jest.spyOn(scroll, "getBoundingClientRect").mockReturnValue({ top: 100, bottom: 500, height: 400 } as DOMRect);
  const scrollBy = jest.fn();
  scroll.scrollBy = scrollBy;
  const original = document.elementFromPoint;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => null });
  const pointer = (target: Node | Window, type: string, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: y });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(target, event);
  };
  pointer(within(dialog).getByRole("button", { name: "Drag category Category 0" }), "pointerdown", 200);
  pointer(window, "pointermove", 490);
  await waitFor(() => expect(scrollBy).toHaveBeenCalledWith(0, 12));
  pointer(window, "pointercancel", 490);
  if (original) Object.defineProperty(document, "elementFromPoint", { configurable: true, value: original });
  else delete (document as Partial<Document>).elementFromPoint;
  expect(within(dialog).getByText("The order was not changed.")).toBeInTheDocument();
});

test("mobile category details preserve drafts, show spending insights, and return focus to the plan", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "🛒 Food", group_id: "general", description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 75 }];
  rows.budget_accounts = [{ id: "bank", name: "Bank", currency_code: "USD", exchange_rate: 50 }];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 5000 }];
  rows.budget_transactions = [
    { id: "last", account_id: "bank", category_id: "food", kind: "expense", date: "2025-12-10", amount: 100, base_amount: 6000 },
    { id: "current", account_id: "bank", category_id: "food", kind: "expense", date: "2026-01-10", amount: 100, base_amount: 2000 },
    { id: "transfer", account_id: "bank", category_id: "food", kind: "transfer", date: "2025-12-10", amount: 90000 },
  ];
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  chooseMonth("Budget month", "2026-01");
  const plan = document.querySelector<HTMLElement>(".budget-mobile-plan")!;
  const trigger = within(plan).getByRole("button", { name: /🛒 Food/ });
  fireEvent.click(trigger);
  const details = within(plan).getByRole("button", { name: "Details" });
  fireEvent.click(details);
  const dialog = within(plan).getByRole("dialog", { name: "🛒 Food" });
  expect(within(dialog).getByRole("button", { name: /Back to plan/ })).toHaveFocus();
  expect(dialog).toHaveTextContent("Jan 2026");
  expect(dialog).toHaveTextContent("Overspent by");
  expect(dialog).toHaveTextContent("No target set.");
  expect(dialog).toHaveTextContent("Last month: ₱60.00");
  expect(dialog).toHaveTextContent("Monthly average: ₱10.00");
  fireEvent.click(within(dialog).getByRole("button", { name: "Use average as target" }));
  const target = within(dialog).getByLabelText("Target amount (PHP)");
  expect(target).toHaveValue("10.00");
  expect(rows.budget_categories[0].target_amount).toBeNull();
  fireEvent.change(target, { target: { value: "0" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save target" }));
  expect(within(dialog).getByRole("alert")).toHaveTextContent("positive target");
  fireEvent.change(target, { target: { value: "120" } });
  nextError = "Target save failed";
  fireEvent.click(within(dialog).getByRole("button", { name: "Save target" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Target save failed");
  expect(target).toHaveValue("120");
  fireEvent.change(within(dialog).getByLabelText("Target period"), { target: { value: "weekly" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save target" }));
  await waitFor(() => expect(rows.budget_categories[0]).toEqual(expect.objectContaining({ target_amount: 12000, target_period: "weekly" })));
  await within(dialog).findByRole("button", { name: "Edit target" });
  fireEvent.change(within(dialog).getByLabelText("Category notes"), { target: { value: "Remember this" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save category details" }));
  await waitFor(() => expect(rows.budget_categories[0].notes).toBe("Remember this"));
  await waitFor(() => expect(within(dialog).getByRole("button", { name: /Back to plan/ })).toBeEnabled());
  fireEvent.click(within(dialog).getByRole("button", { name: /Back to plan/ }));
  await waitFor(() => expect(details).toHaveFocus());
  expect(screen.getByRole("button", { name: "Budget month January 2026" })).toBeInTheDocument();
});

test("mobile target cancellation restores the saved target and empty history remains explicit", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Food", group_id: "general", description: "", notes: "", target_amount: 1000, target_period: "monthly", warning_threshold: 75 }];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 2000 }];
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  chooseMonth("Budget month", "2026-01");
  const plan = document.querySelector<HTMLElement>(".budget-mobile-plan")!;
  const trigger = within(plan).getByRole("button", { name: /Food/ });
  fireEvent.click(trigger);
  const details = within(plan).getByRole("button", { name: "Details" });
  fireEvent.click(details);
  const dialog = within(plan).getByRole("dialog", { name: "Food" });
  expect(dialog).toHaveTextContent("Funded");
  expect(within(dialog).getByRole("progressbar", { name: "Target progress" })).toHaveAttribute("value", "1000");
  expect(dialog).toHaveTextContent("No spending history");
  fireEvent.click(within(dialog).getByRole("button", { name: "Edit target" }));
  const amount = within(dialog).getByLabelText("Target amount (PHP)");
  expect(amount).toHaveFocus();
  fireEvent.change(amount, { target: { value: "500" } });
  fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
  expect(within(dialog).getByRole("button", { name: "Edit target" })).toHaveFocus();
  fireEvent.click(within(dialog).getByRole("button", { name: "Edit target" }));
  expect(within(dialog).getByLabelText("Target amount (PHP)")).toHaveValue("10.00");
  fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
  fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
  await waitFor(() => expect(details).toHaveFocus());
  expect(rows.budget_categories[0].target_amount).toBe(1000);
});

test("mobile assignment previews and applies target shortfall without changing transactions", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Food", group_id: "general", target_amount: 10000, target_period: "monthly" }];
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 6000 }];
  rows.budget_transactions = [
    { id: "income", account_id: "bank", kind: "income", date: "2026-01-01", amount: 20000 },
    { id: "expense", account_id: "bank", category_id: "food", kind: "expense", date: "2026-01-10", amount: 2000 },
  ];
  const transactions = JSON.stringify(rows.budget_transactions);
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  chooseMonth("Budget month", "2026-01");
  const plan = document.querySelector<HTMLElement>(".budget-mobile-plan")!;
  const row = within(plan).getByRole("button", { name: /Food/ });
  fireEvent.click(row);
  expect(row).toHaveAttribute("aria-pressed", "true");
  const editor = within(plan).getByRole("region", { name: "Assign to Food" });
  expect(editor).toHaveTextContent("General · Jan 2026");
  expect(editor).toHaveTextContent("Ready to assign: ₱140.00 · Available: ₱40.00");
  fireEvent.click(within(editor).getByRole("button", { name: /Add target shortfall/ }));
  expect(within(editor).getByLabelText("Set total assigned (PHP)")).toHaveValue("120.00");
  expect(editor).toHaveTextContent("Ready to assign: ₱80.00 · Available: ₱100.00");
  expect(rows.budget_assignments[0].amount).toBe(6000);
  fireEvent.click(within(editor).getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(rows.budget_assignments[0].amount).toBe(12000));
  await waitFor(() => expect(within(plan).queryByRole("region", { name: "Assign to Food" })).not.toBeInTheDocument());
  expect(mockClient.rpc).toHaveBeenCalledWith("set_budget_assignment", { p_category_id: "food", p_month: "2026-01-01", p_amount: 12000, p_expected_amount: 6000 });
  expect(row).toHaveTextContent("Assigned ₱120.00");
  expect(row).toHaveTextContent("₱100.00");
  expect(JSON.stringify(rows.budget_transactions)).toBe(transactions);
});

test("mobile assignment retains drafts, validates locale arithmetic and rejects stale saves", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }, { id: "cards", name: "Cards" }];
  rows.budget_accounts = [{ id: "card", name: "Visa", type: "credit_card" }];
  rows.budget_categories = [
    { id: "food", name: "Food", group_id: "general", target_amount: null },
    { id: "payment", name: "Payment", group_id: "cards", credit_card_account_id: "card", target_amount: null },
  ];
  rows.budget_preferences = [{ default_currency: "EUR", locale: "de-DE", first_day_of_week: 1 }];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 5000 }];
  render(<BudgetApp redesign />);
  await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(screen.getByRole("button", { name: /^Budget month / }));
  const picker = screen.getByRole("dialog", { name: "Budget month picker" });
  fireEvent.change(within(picker).getByRole("textbox", { name: "Year" }), { target: { value: "2026" } });
  fireEvent.click(within(picker).getByRole("button", { name: "Januar 2026" }));
  const plan = document.querySelector<HTMLElement>(".budget-mobile-plan")!;
  fireEvent.click(within(plan).getByRole("button", { name: /Food/ }));
  let editor = within(plan).getByRole("region", { name: "Assign to Food" });
  const press = (key: string) => fireEvent.click(within(editor).getByRole("button", { name: key }));
  press("Clear"); ["1", ",", "1", "5", "-", "0", ",", "2", "9"].forEach(press);
  expect(within(editor).getByLabelText("Set total assigned (EUR)")).toHaveValue("1,15-0,29");
  fireEvent.click(within(plan).getByRole("button", { name: /Visa Payment/ }));
  let cardEditor = within(plan).getByRole("region", { name: "Assign to Visa Payment" });
  fireEvent.click(within(cardEditor).getByRole("button", { name: "Cancel" }));
  fireEvent.click(within(plan).getByRole("button", { name: /Food/ }));
  editor = within(plan).getByRole("region", { name: "Assign to Food" });
  expect(within(editor).getByLabelText("Set total assigned (EUR)")).toHaveValue("1,15-0,29");
  nextError = "Save failed";
  press("Apply");
  expect(await within(editor).findByRole("alert")).toHaveTextContent("Save failed");
  expect(within(editor).getByLabelText("Set total assigned (EUR)")).toHaveValue("1,15-0,29");
  press("Apply");
  await waitFor(() => expect(rows.budget_assignments[0].amount).toBe(86));
  await waitFor(() => expect(within(plan).queryByRole("region", { name: "Assign to Food" })).not.toBeInTheDocument());

  fireEvent.click(within(plan).getByRole("button", { name: /Visa Payment/ }));
  cardEditor = within(plan).getByRole("region", { name: "Assign to Visa Payment" });
  fireEvent.click(within(cardEditor).getByRole("button", { name: "Clear" }));
  fireEvent.click(within(cardEditor).getByRole("button", { name: "-" }));
  fireEvent.click(within(cardEditor).getByRole("button", { name: "1" }));
  fireEvent.click(within(cardEditor).getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(rows.budget_assignments).toContainEqual(expect.objectContaining({ category_id: "payment", amount: -100 })));
  await waitFor(() => expect(within(plan).queryByRole("region", { name: "Assign to Visa Payment" })).not.toBeInTheDocument());
  fireEvent.click(within(plan).getByRole("button", { name: /Food/ }));
  editor = within(plan).getByRole("region", { name: "Assign to Food" });
  press("Clear"); press("0"); press("Apply");
  await waitFor(() => expect(rows.budget_assignments[0].amount).toBe(0));
  await waitFor(() => expect(within(plan).queryByRole("region", { name: "Assign to Food" })).not.toBeInTheDocument());
  fireEvent.click(within(plan).getByRole("button", { name: /Food/ }));
  editor = within(plan).getByRole("region", { name: "Assign to Food" });
  press("Clear"); press("1"); press("+"); press("Apply");
  expect(within(editor).getByRole("alert")).toHaveTextContent("valid assignment");
  press("Clear"); Array.from({ length: 18 }).forEach(() => press("9")); press("Apply");
  expect(within(editor).getByRole("alert")).toHaveTextContent("valid assignment");
  press("Clear"); press("1"); press("+"); press("Backspace");
  rows.budget_assignments[0].amount = 999;
  press("Apply");
  expect(await within(editor).findByRole("alert")).toHaveTextContent("changed elsewhere");
  expect(within(editor).getByLabelText("Set total assigned (EUR)")).toHaveValue("1");
  press("Cancel");
  expect(rows.budget_assignments[0].amount).toBe(999);
});

test("redesigned transaction actions use accessible icons and respect protected entries", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_transactions = [
    { id: "expense", account_id: "bank", category_id: null, destination_account_id: null, kind: "expense", date: "2026-01-15", amount: 1000, description: "Lunch" },
    { id: "opening", account_id: "bank", category_id: null, destination_account_id: null, kind: "income", date: "2026-01-14", amount: 1000, description: "Opening balance", protected_reason: "opening_balance" },
  ];
  render(<BudgetApp redesign />);
  fireEvent.click(await screen.findByRole("button", { name: "Mobile Spending" }));
  const nav = await screen.findByRole("region", { name: "Transaction register" });
  for (const name of ["Edit Lunch", "Delete Lunch", "Delete Opening balance"]) {
    const action = within(nav).getByRole("button", { name });
    expect(action.textContent).toBe("");
    expect(action.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  }
  expect(within(nav).queryByRole("button", { name: "Edit Opening balance" })).not.toBeInTheDocument();
  fireEvent.click(within(nav).getByRole("button", { name: "Edit Lunch" }));
  expect(screen.getByRole("dialog", { name: "Edit transaction" })).toBeVisible();
});

test("classic account activity uses accessible edit and delete icons", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_transactions = [{ id: "expense", account_id: "bank", category_id: null, destination_account_id: null, kind: "expense", date: "2026-01-15", amount: 1000, description: "Lunch" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  expect(screen.getByRole("button", { name: "Edit Lunch" }).querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  for (const name of ["Edit Lunch", "Delete Lunch"]) {
    expect(screen.getByRole("button", { name }).querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  }
});

test("serves the redesigned plan and account register on the budget route", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking", currency_code: "PHP", exchange_rate: 1 }];
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general", sort_order: 0, target_amount: 10000, target_period: "monthly" }];
  window.history.replaceState(null, "", "/budget");
  render(<MainBudgetPage />);

  await screen.findByRole("heading", { name: "Plan your budget" });
  fireEvent.click(screen.getByRole("button", { name: "Underfunded · 1" }));
  expect(screen.getByRole("row", { name: "Category Groceries" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "All Accounts" }));
  expect(screen.getByRole("heading", { name: "All Accounts" })).toBeVisible();
  expect(window.location.pathname).toBe("/budget");
  expect(new URLSearchParams(window.location.search).get("view")).toBe("transactions");
});

test("removes decorative icons from account and category rows while keeping status indicators", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking", currency_code: "PHP", exchange_rate: 1 }];
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [{ id: "food", name: "🛒 Groceries", group_id: "general", sort_order: 0 }];
  const { container, unmount } = render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget mobile navigation" });

  fireEvent.click(within(nav).getByRole("button", { name: "Mobile Plan" }));
  const mobileCategory = container.querySelector(".budget-mobile-category-row");
  expect(mobileCategory).toHaveTextContent("🛒 Groceries");
  expect(mobileCategory?.querySelector(".h-10.w-10")).not.toBeInTheDocument();

  fireEvent.click(within(nav).getByRole("button", { name: "Mobile Accounts" }));
  const mobileAccount = container.querySelector(".budget-mobile-account-row");
  expect(mobileAccount).toHaveTextContent("Bank");
  expect(mobileAccount?.querySelector(".budget-mobile-account-dot")).toBeInTheDocument();
  expect(mobileAccount?.querySelector(".h-10.w-10")).not.toBeInTheDocument();

  unmount();
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  window.sessionStorage.clear();
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  const classicCategory = document.querySelector('[data-budget-category="food"]');
  expect(classicCategory).toHaveTextContent("🛒 Groceries");
  expect(classicCategory?.querySelector(".h-9.w-9")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  const classicAccount = screen.getByRole("button", { name: "View Bank" });
  expect(classicAccount.querySelector(".h-10.w-10")).not.toBeInTheDocument();
});

test("creates, edits, and reloads category names with emoji and text emoticons", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  const { unmount } = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));

  fireEvent.click(screen.getByRole("button", { name: "Add a category" }));
  fireEvent.change(screen.getByLabelText("New category name"), { target: { value: "🛒 Groceries" } });
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  await screen.findByRole("button", { name: "Edit category name: 🛒 Groceries" });
  const category = rows.budget_categories.find(row => row.name === "🛒 Groceries")!;
  const categoryId = category.id;

  fireEvent.click(screen.getByRole("button", { name: "Edit category name: 🛒 Groceries" }));
  const emojiName = screen.getByRole("textbox", { name: "Category name for 🛒 Groceries" });
  fireEvent.change(emojiName, { target: { value: ":) Fun" } });
  fireEvent.keyDown(emojiName, { key: "Enter" });
  await screen.findByRole("button", { name: "Edit category name: :) Fun" });
  expect(rows.budget_categories.find(row => row.id === categoryId)?.name).toBe(":) Fun");

  unmount();
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  window.sessionStorage.clear();
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  await screen.findByRole("button", { name: "Edit category name: :) Fun" });
  expect(rows.budget_categories.find(row => row.id === categoryId)?.name).toBe(":) Fun");

  fireEvent.click(screen.getByRole("button", { name: "Edit category name: :) Fun" }));
  const emoticonName = screen.getByRole("textbox", { name: "Category name for :) Fun" });
  fireEvent.change(emoticonName, { target: { value: "Fun" } });
  fireEvent.keyDown(emoticonName, { key: "Enter" });
  await screen.findByRole("button", { name: "Edit category name: Fun" });
  expect(rows.budget_categories.find(row => row.id === categoryId)?.name).toBe("Fun");
});

test("retains the active section and unsaved settings through tab returns and same-user token refreshes", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  await screen.findByRole("heading", { name: "Settings" });
  const locale = screen.getByLabelText("Number and date format");
  fireEvent.change(locale, { target: { value: "en-US" } });

  const rpcCallsBeforeRefresh = mockClient.rpc.mock.calls.length;
  for (let index = 0; index < 3; index++) {
    fireEvent(document, new Event("visibilitychange"));
    act(() => authCallback("TOKEN_REFRESHED", { user: { id: "owner" } }));
  }

  await screen.findByRole("heading", { name: "Settings" });
  expect(screen.getByRole("button", { name: "settings" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByLabelText("Number and date format")).toHaveValue("en-US");
  expect(mockClient.rpc).toHaveBeenCalledTimes(rpcCallsBeforeRefresh);
});

test("restores the active section after a page remount in the same tab", async () => {
  const firstVisit = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  await screen.findByRole("heading", { name: "Settings" });
  firstVisit.unmount();
  window.history.replaceState(null, "", "/");

  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Settings" });
  expect(screen.getByRole("button", { name: "settings" })).toHaveAttribute("aria-current", "page");
});

test("resets the active section when signing out", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  await screen.findByRole("heading", { name: "Settings" });
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

  await screen.findByLabelText("Password");
  await waitFor(() => expect(window.sessionStorage.getItem("budget-tracker-view")).toBe("dashboard"));
});

test("shows readable card payment names across Plan and transaction filters without changing stored data", async () => {
  const firstId = "11111111-1111-4111-8111-111111111111";
  const secondId = "22222222-2222-4222-8222-222222222222";
  rows.budget_accounts = [
    { id: firstId, name: "Example CC", type: "credit_card" },
    { id: secondId, name: "Example CC", type: "credit_card" },
  ];
  rows.budget_category_groups = [{ id: "cards", name: "Credit Card Payments", sort_order: 0, system_key: "credit_card_payments" }];
  rows.budget_categories = [
    { id: "payment-1", name: `Example CC payment ${firstId}`, group_id: "cards", sort_order: 0, target_amount: null, target_period: null, credit_card_account_id: firstId },
    { id: "payment-2", name: `Example CC payment ${secondId}`, group_id: "cards", sort_order: 1, target_amount: null, target_period: null, credit_card_account_id: secondId },
  ];
  const originalCategories = rows.budget_categories.map(category => ({ ...category }));
  const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-01`;
  rows.budget_assignments = [{ category_id: "payment-1", month, amount: 5000 }];

  render(<BudgetApp redesign />);
  const mobilePlan = await waitFor(() => {
    const plan = document.querySelector<HTMLElement>(".budget-mobile-plan");
    expect(plan).toBeInTheDocument();
    expect(within(plan!).getAllByText("Example CC Payment")).toHaveLength(2);
    return plan!;
  });
  fireEvent.click(within(mobilePlan).getAllByRole("button", { name: /Example CC Payment/ })[0]);
  fireEvent.click(within(mobilePlan).getByRole("button", { name: "Details" }));
  const details = within(mobilePlan).getByRole("region", { name: "Example CC Payment details" });
  expect(details).toHaveTextContent("Assigned");
  expect(details).toHaveTextContent("₱50.00");
  expect(details).toHaveTextContent("Reserved:");
  expect(details).toHaveTextContent("Current amount owed:");
  expect(details).toHaveTextContent("Unfunded remainder:");
  expect(details).toHaveTextContent("managed by its credit card account");
  expect(within(details).queryByRole("button", { name: /target/i })).not.toBeInTheDocument();
  expect(screen.getAllByRole("row", { name: "Category Example CC Payment" })).toHaveLength(2);
  expect(screen.getAllByRole("button", { name: "Edit assignment for Example CC Payment" })).toHaveLength(2);
  for (const id of [firstId, secondId]) {
    expect(document.body).not.toHaveTextContent(id);
    expect(document.querySelector(`[aria-label*="${id}"]`)).not.toBeInTheDocument();
  }

  fireEvent.click(within(details).getByRole("button", { name: /Back to plan/ }));
  fireEvent.click(within(mobilePlan).getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Mobile Spending" }));
  const filter = screen.getByLabelText("Filter category");
  expect(within(filter).getAllByRole("option", { name: "Example CC Payment" })).toHaveLength(2);
  expect(filter).not.toHaveTextContent(firstId);
  expect(filter).not.toHaveTextContent(secondId);
  expect(rows.budget_categories).toEqual(originalCategories);
  expect(rows.budget_assignments).toEqual([{ category_id: "payment-1", month, amount: 5000 }]);
  expect(rows.budget_transactions).toEqual([]);
});

test("shows linked card reserves, debt and unfunded amounts in the budget", async () => {
  rows.budget_accounts = [
    { id: "bank", name: "Checking", type: "checking" },
    { id: "card", name: "Travel Card", type: "credit_card" },
  ];
  rows.budget_category_groups = [
    { id: "needs", name: "Needs", sort_order: 0 },
    { id: "cards", name: "Credit Card Payments", sort_order: 1, system_key: "credit_card_payments" },
  ];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "needs", sort_order: 0, target_amount: null, target_period: null },
    { id: "card-payment", name: "Travel Card payment internal", group_id: "cards", sort_order: 0, target_amount: null, target_period: null, credit_card_account_id: "card" },
  ];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 50000 }];
  rows.budget_transactions = [
    { id: "purchase", account_id: "card", category_id: "food", destination_account_id: null, kind: "expense", date: "2026-01-10", amount: 100000, description: "Trip", credit_card_reserve_eligible: true },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  chooseMonth("Budget month", "2026-01");
  fireEvent.click(screen.getByRole("button", { name: "Category details: Travel Card Payment" }));

  const details = screen.getByRole("complementary", { name: "Category details" });
  expect(within(details).getByText("Available to pay")).toBeInTheDocument();
  expect(within(details).getByText("Current amount owed")).toBeInTheDocument();
  expect(within(details).getByText("Unfunded remainder")).toBeInTheDocument();
  expect(within(details).getAllByText("₱500.00").length).toBeGreaterThanOrEqual(2);
});

test("records card payments as transfers and warns before spending beyond the reserve", async () => {
  rows.budget_accounts = [
    { id: "bank", name: "Checking", type: "checking" },
    { id: "card", name: "Travel Card", type: "credit_card" },
  ];
  rows.budget_category_groups = [{ id: "cards", name: "Credit Card Payments", sort_order: 0, system_key: "credit_card_payments" }];
  rows.budget_categories = [
    { id: "payment", name: "Travel Card internal", group_id: "cards", target_amount: null, target_period: null, credit_card_account_id: "card" },
  ];
  rows.budget_assignments = [{ category_id: "payment", month: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-01`, amount: 5000 }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Checking" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  fireEvent.change(screen.getByLabelText("Destination account"), { target: { value: "card" } });
  fireEvent.change(screen.getByLabelText("Transfer purpose"), { target: { value: "credit_card_payment" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "60" } });
  expect(screen.getByRole("alert")).toHaveTextContent("exceeds the reserved amount by ₱10.00");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));

  await waitFor(() => expect(rows.budget_transactions).toContainEqual(expect.objectContaining({
    kind: "transfer", budget_effect: "credit_card_payment", account_id: "bank", destination_account_id: "card", amount: 6000,
  })));
});


test("keeps filters compact and allows clearing them while results are visible", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_transactions = [{ id: "1", account_id: "bank", destination_account_id: null, category_id: null, date: "2025-01-15", kind: "income", description: "Salary", payee: null, amount: 1250 }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  const disclosure = screen.getByText("More filters").parentElement;
  expect(disclosure).not.toHaveAttribute("open");
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "salary" } });
  expect(screen.getByText("Salary")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByLabelText("Search transactions")).toHaveValue("");
  expect(new URLSearchParams(window.location.search).has("q")).toBe(false);
  expect(new URLSearchParams(window.location.search).get("view")).toBe("transactions");
  fireEvent.click(screen.getByText("More filters"));
  expect(disclosure).toHaveAttribute("open");
});

test("creates a recurring transaction from the transaction form", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "income" } });
  fireEvent.change(screen.getByLabelText("Received from"), { target: { value: "Employer" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText("Repeat"), { target: { value: "monthly" } });
  fireEvent.change(screen.getByLabelText("Repeat until (optional)"), { target: { value: "2099-12-31" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await waitFor(() => expect(mockClient.rpc).toHaveBeenCalledWith("create_recurring_transaction", expect.objectContaining({
    account_id: "bank", kind: "income", frequency: "monthly", end_date: "2099-12-31", amount: 10000,
  })));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(1));
});

test("combines transaction filters, restores them from the URL, and clears empty results", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "cash", name: "Cash" }];
  rows.budget_categories = [
    { id: "food", name: "Food", group_id: "general", description: "", notes: "", target_amount: null, target_period: null },
    { id: "travel", name: "Travel", group_id: "general", description: "", notes: "", target_amount: null, target_period: null },
  ];
  rows.budget_transactions = [
    { id: "1", account_id: "bank", destination_account_id: null, category_id: "food", date: "2025-01-15", kind: "expense", description: "Lunch", payee: "Market", amount: 1250 },
    { id: "2", account_id: "cash", destination_account_id: null, category_id: "travel", date: "2025-02-01", kind: "expense", description: "Taxi", payee: "Market", amount: 1250 },
    { id: "3", account_id: "bank", destination_account_id: "cash", category_id: null, date: "2025-01-20", kind: "transfer", description: "Move", payee: null, amount: 3000 },
  ];
  const page = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  fireEvent.click(screen.getByText("More filters"));
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "market" } });
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2025-01-01" } });
  fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2025-01-31" } });
  fireEvent.change(screen.getByLabelText("Filter account"), { target: { value: "bank" } });
  fireEvent.change(screen.getByLabelText("Filter category"), { target: { value: "food" } });
  fireEvent.change(screen.getByLabelText("Filter type"), { target: { value: "expense" } });
  expect(screen.getByText("Lunch")).toBeInTheDocument();
  expect(screen.queryByText("Taxi")).not.toBeInTheDocument();
  expect(screen.queryByText("Move")).not.toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get("q")).toBe("market");
  page.unmount();
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Transactions" });
  fireEvent.click(screen.getByText("More filters (5 active)"));
  expect(screen.getByLabelText("Filter category")).toHaveValue("food");
  expect(screen.getByLabelText("From date")).toHaveValue("2025-01-01");
  expect(screen.getByText("Lunch")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "12.50" } });
  expect(screen.getByText("Lunch")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "missing" } });
  expect(screen.getByText("No transactions match your filters.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("Taxi")).toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).has("q")).toBe(false);
  fireEvent.change(screen.getByLabelText("Filter account"), { target: { value: "cash" } });
  fireEvent.change(screen.getByLabelText("Filter type"), { target: { value: "transfer" } });
  expect(screen.getByText("Move")).toBeInTheDocument();
  expect(screen.queryByText("Taxi")).not.toBeInTheDocument();
});

test("recategorizes expenses and loan repayments, but not other transaction kinds", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "loan", name: "Loan", type: "loan" }];
  rows.budget_categories = [
    { id: "food", name: "Food", group_id: "general", description: "", notes: "", target_amount: null, target_period: null },
    { id: "travel", name: "Travel", group_id: "general", description: "", notes: "", target_amount: null, target_period: null },
  ];
  rows.budget_transactions = [
    { id: "1", account_id: "bank", destination_account_id: null, category_id: "food", date: "2025-01-15", kind: "expense", description: "Lunch", payee: "Market", amount: 1250 },
    { id: "2", account_id: "bank", destination_account_id: "loan", category_id: "food", date: "2025-01-16", kind: "transfer", budget_effect: "loan_repayment", description: "Repayment", payee: null, amount: 3000 },
    { id: "3", account_id: "bank", destination_account_id: null, category_id: null, date: "2025-01-17", kind: "income", description: "Salary", payee: "Work", amount: 5000 },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  expect(screen.queryByLabelText("Category for Salary on 2025-01-17")).not.toBeInTheDocument();
  nextError = "Update failed";
  fireEvent.change(screen.getByLabelText("Category for Lunch on 2025-01-15"), { target: { value: "travel" } });
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Category for Lunch on 2025-01-15")).toHaveValue("food");
  fireEvent.change(screen.getByLabelText("Category for Lunch on 2025-01-15"), { target: { value: "travel" } });
  await waitFor(() => expect(screen.getByLabelText("Category for Lunch on 2025-01-15")).toHaveValue("travel"));
  fireEvent.change(screen.getByLabelText("Category for Repayment on 2025-01-16"), { target: { value: "travel" } });
  await waitFor(() => expect(rows.budget_transactions.find(t => t.id === "2")?.category_id).toBe("travel"));
  fireEvent.click(screen.getByText("More filters"));
  fireEvent.change(screen.getByLabelText("Filter category"), { target: { value: "travel" } });
  expect(screen.getByText("Lunch")).toBeInTheDocument();
  expect(screen.getByText("Repayment")).toBeInTheDocument();
  expect(screen.queryByText("Salary")).not.toBeInTheDocument();
});

test("edits an expense in place and leaves it unchanged when saving fails", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_categories = [
    { id: "food", name: "Food", group_id: "general", description: "", notes: "", target_amount: null, target_period: null },
    { id: "travel", name: "Travel", group_id: "general", description: "", notes: "", target_amount: null, target_period: null },
  ];
  rows.budget_transactions = [{ id: "expense", user_id: "owner", account_id: "bank", destination_account_id: null, category_id: "food", date: "2025-01-15", kind: "expense", description: "Lunch", payee: "Market", amount: 1250 }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit Lunch" }));
  const dialog = screen.getByRole("dialog", { name: "Edit transaction" });
  fireEvent.change(within(dialog).getByLabelText("Amount (PHP)"), { target: { value: "30.50" } });
  fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2025-01-16" } });
  fireEvent.change(within(dialog).getByLabelText("Description (optional)"), { target: { value: "Dinner" } });
  fireEvent.change(within(dialog).getByLabelText("Payee"), { target: { value: "Cafe" } });
  fireEvent.change(within(dialog).getByLabelText("Category"), { target: { value: "travel" } });

  nextError = "Unable to update";
  fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Unable to update");
  expect(rows.budget_transactions[0]).toMatchObject({ amount: 1250, date: "2025-01-15", description: "Lunch", payee: "Market", category_id: "food" });
  expect(within(dialog).getByLabelText("Description (optional)")).toHaveValue("Dinner");

  fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(rows.budget_transactions[0]).toMatchObject({
    amount: 3050, date: "2025-01-16", description: "Dinner", payee: "Cafe", category_id: "travel",
  }));
  expect(rows.budget_transactions[0].id).toBe("expense");
  expect(mockClient.rpc).toHaveBeenCalledWith("update_budget_transaction", expect.objectContaining({
    p_transaction_id: "expense", p_amount: 3050, p_date: "2025-01-16", p_category_id: "travel",
  }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

test("edits transfer amount without changing either account route", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "reserve", name: "Reserve" }];
  rows.budget_transactions = [{ id: "transfer", account_id: "bank", destination_account_id: "reserve", category_id: null, date: "2025-01-15", kind: "transfer", budget_effect: "none", description: "Move", payee: null, amount: 3000 }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit Move" }));
  const dialog = screen.getByRole("dialog", { name: "Edit transaction" });
  expect(within(dialog).getByLabelText("Source account")).toBeDisabled();
  expect(within(dialog).getByLabelText("Destination account")).toBeDisabled();
  expect(within(dialog).getByLabelText("Transfer purpose")).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText("Amount (PHP)"), { target: { value: "75" } });
  fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2025-01-16" } });
  fireEvent.change(within(dialog).getByLabelText("Description (optional)"), { target: { value: "Moved savings" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(rows.budget_transactions[0]).toMatchObject({
    amount: 7500, date: "2025-01-16", description: "Moved savings", account_id: "bank", destination_account_id: "reserve",
  }));
  expect(accountBalance("bank", rows.budget_transactions as unknown as Transaction[], rows.budget_accounts as unknown as Account[])).toBe(-7500);
  expect(accountBalance("reserve", rows.budget_transactions as unknown as Transaction[], rows.budget_accounts as unknown as Account[])).toBe(7500);
});

test("edits only the linked recurring occurrence and preserves its confirmation", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_categories = [{ id: "food", name: "Food", group_id: "general", description: "", notes: "", target_amount: null, target_period: null }];
  rows.budget_recurring_series = [{ id: "series", account_id: "bank", category_id: "food", kind: "expense", description: "Coffee", payee: "Cafe", amount: 5000, start_date: "2025-01-01", end_date: null, frequency: "monthly", active: 1 }];
  rows.budget_recurring_occurrences = [{ series_id: "series", scheduled_date: "2025-01-15", status: "confirmed", amount: 2500, description: "Coffee stop" }];
  rows.budget_transactions = [{
    id: "occurrence", account_id: "bank", destination_account_id: null, category_id: "food", date: "2025-01-15",
    kind: "expense", description: "Coffee stop", payee: "Cafe", amount: 2500, recurring_series_id: "series",
    recurring_scheduled_date: "2025-01-15",
  }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit Coffee stop" }));
  const dialog = screen.getByRole("dialog", { name: "Edit transaction" });
  expect(within(dialog).getByText(/Only this confirmed occurrence will change/)).toBeInTheDocument();
  expect(within(dialog).queryByLabelText("Repeat")).not.toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Amount (PHP)"), { target: { value: "35" } });
  fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2025-01-16" } });
  fireEvent.change(within(dialog).getByLabelText("Description (optional)"), { target: { value: "Coffee meeting" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(rows.budget_transactions[0]).toMatchObject({
    amount: 3500, date: "2025-01-16", description: "Coffee meeting", recurring_series_id: "series", recurring_scheduled_date: "2025-01-15",
  }));
  expect(rows.budget_recurring_occurrences[0]).toMatchObject({
    status: "confirmed", amount: 3500, description: "Coffee meeting", scheduled_date: "2025-01-15",
  });
  expect(rows.budget_recurring_series[0]).toMatchObject({ amount: 5000, description: "Coffee" });
});

test("protects opening and reconciliation entries with guidance", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_transactions = [
    { id: "opening", account_id: "bank", destination_account_id: null, category_id: null, date: "2025-01-01", kind: "income", description: "Opening balance", payee: null, amount: 10000, protected_reason: "opening_balance" },
    { id: "reconcile", account_id: "bank", destination_account_id: null, category_id: null, date: "2025-01-02", kind: "adjustment", description: "Balance reconciliation", payee: null, amount: 1000, adjustment_direction: "increase", protected_reason: "reconciliation" },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  expect(screen.queryByRole("button", { name: "Edit Opening balance" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit Balance reconciliation" })).not.toBeInTheDocument();
  expect(screen.getAllByText(/Protected from edits/)).toHaveLength(2);
  const confirm = jest.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete Opening balance" }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Delete this protected balance entry"));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(1));
  expect(rows.budget_transactions[0].id).toBe("reconcile");
  confirm.mockRestore();
});

test("switches themes and restores the preference on the next visit", async () => {
  window.localStorage.setItem("budget-tracker-theme", "light");
  const { unmount } = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByRole("main").parentElement).not.toHaveClass("dark");
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  expect(window.localStorage.getItem("budget-tracker-theme")).toBe("dark");
  unmount();
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Settings" });
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
  expect(window.localStorage.getItem("budget-tracker-theme")).toBe("light");
  expect(screen.getByRole("main").parentElement).not.toHaveClass("dark");
});

test("keeps the theme usable if browser storage is unavailable", async () => {
  window.localStorage.setItem("budget-tracker-theme", "light");
  const storage = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(screen.getByRole("main").parentElement).toHaveClass("dark");
  expect(screen.getByText(/Could not save your theme preference/)).toBeInTheDocument();
  storage.mockRestore();
});

test("places sign out in navigation and theme controls in settings", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(within(screen.getByRole("navigation", { name: "Budget tracker sections" })).getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Switch to .* mode/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  expect(screen.getByRole("button", { name: /Switch to .* mode/ })).toBeInTheDocument();
});

test("previews native backup files and requires confirmation before restore", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  await screen.findByRole("heading", { name: "Settings" });

  const contents = JSON.stringify({
    format: "budget-tracker-backup",
    schema_version: 1,
    exported_at: "2026-12-29T00:00:00.000Z",
    data: {
      accounts: [], category_groups: [], categories: [], transactions: [], assignments: [],
      preferences: [], recurring_series: [], recurring_occurrences: [], loan_schedules: [], savings_goals: [],
    },
  });
  const selectFile = () => {
    const file = new File([contents], "empty-backup.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => contents });
    fireEvent.change(screen.getByLabelText("Choose a Budget Tracker backup (.json)"), { target: { files: [file] } });
  };

  selectFile();
  await screen.findByRole("heading", { name: "Backup preview" });
  const restore = screen.getByRole("button", { name: "Restore backup" });
  expect(restore).toBeDisabled();
  expect(mockClient.rpc).not.toHaveBeenCalledWith("restore_budget_backup", expect.anything());
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("heading", { name: "Backup preview" })).not.toBeInTheDocument();
  expect(mockClient.rpc).not.toHaveBeenCalledWith("restore_budget_backup", expect.anything());

  selectFile();
  await screen.findByRole("heading", { name: "Backup preview" });
  fireEvent.click(screen.getByRole("checkbox", { name: /I understand this restore/ }));
  fireEvent.click(screen.getByRole("button", { name: "Restore backup" }));
  await screen.findByText(/Backup restored: 0 accounts, 0 categories, 0 transactions, 0 assignments/);
  expect(mockClient.rpc).toHaveBeenCalledWith("restore_budget_backup", { p_backup: expect.objectContaining({ schema_version: 1 }) });
});

test("downloads a native JSON backup from the signed-in Settings section", async () => {
  rows.budget_category_groups = [{ id: "10000000-0000-4000-8000-000000000001", name: "General", sort_order: 0, system_key: null }];
  rows.budget_categories = [{
    id: "20000000-0000-4000-8000-000000000001", name: "Groceries", icon: "cart", color: "blue",
    group_id: "10000000-0000-4000-8000-000000000001", description: "", notes: "",
    target_amount: null, target_period: null, warning_threshold: 75, sort_order: 0, credit_card_account_id: null,
  }];
  const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
  const createObjectURL = jest.fn(() => "blob:budget-backup");
  const revokeObjectURL = jest.fn();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    render(<BudgetPage />);
    await screen.findByRole("heading", { name: "Dashboard" });
    fireEvent.click(screen.getByRole("button", { name: "settings" }));
    await screen.findByRole("heading", { name: "Settings" });
    fireEvent.click(screen.getByRole("button", { name: "Download JSON backup" }));
    await waitFor(() => {
      const error = screen.queryByRole("alert");
      if (error) throw new Error(`Backup export failed: ${error.textContent}`);
      expect(screen.getByText("Your version 1 budget backup was downloaded.")).toBeInTheDocument();
    });
    expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: "application/json" }));
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:budget-backup");
  } finally {
    click.mockRestore();
    if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate);
    else delete (URL as Partial<typeof URL>).createObjectURL;
    if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke);
    else delete (URL as Partial<typeof URL>).revokeObjectURL;
  }
});

test("clears an uncommitted backup preview when the signed-in user changes", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  await screen.findByRole("heading", { name: "Settings" });
  const contents = JSON.stringify({
    format: "budget-tracker-backup",
    schema_version: 1,
    exported_at: "2026-12-29T00:00:00.000Z",
    data: {
      accounts: [], category_groups: [], categories: [], transactions: [], assignments: [],
      preferences: [], recurring_series: [], recurring_occurrences: [], loan_schedules: [], savings_goals: [],
    },
  });
  const file = new File([contents], "private-backup.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => contents });
  fireEvent.change(screen.getByLabelText("Choose a Budget Tracker backup (.json)"), { target: { files: [file] } });
  await screen.findByRole("heading", { name: "Backup preview" });

  act(() => authCallback("SIGNED_IN", { user: { id: "another-user" } }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Backup preview" })).not.toBeInTheDocument());
  expect(screen.queryByText("Selected file: private-backup.json")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Restore backup" })).not.toBeInTheDocument();
});

test("allows signing out when budget access is denied", async () => {
  allowed = false;
  render(<BudgetPage />);
  expect(await screen.findByText(/Your budget is unavailable/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByLabelText("Password");
});

test("records income, assignments, spending, transfers, and corrections", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.queryByLabelText("Account name")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  await screen.findByText(/Add your first account/);

  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Bank" } });
  fireEvent.click(within(screen.getByRole("dialog", { name: "Add an account" })).getByRole("button", { name: "Add account" }));
  await screen.findByText("Bank", { selector: "strong" });
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Reserve" } });
  fireEvent.click(within(screen.getByRole("dialog", { name: "Add an account" })).getByRole("button", { name: "Add account" }));
  await screen.findByText("Reserve", { selector: "strong" });

  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  expect(screen.getByRole("button", { name: "Edit category name: Groceries" })).toHaveTextContent("Groceries");
  fireEvent.click(screen.getByRole("button", { name: "Add a category" }));
  fireEvent.change(screen.getByLabelText("New category name"), { target: { value: "Travel" } });
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  await screen.findByRole("button", { name: "Edit category name: Travel" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "income" } });
  fireEvent.change(screen.getByLabelText("Received from"), { target: { value: "  Employer  " } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "Salary" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await screen.findByText("Salary", { selector: "p" });
  expect(rows.budget_transactions[0]).toMatchObject({ account_id: rows.budget_accounts.find(a => a.name === "Bank")!.id, kind: "income", payee: "Employer" });
  expect(screen.getByText(/From Employer/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  const category = rows.budget_categories.find(row => row.name === "Groceries")!;
  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
  fireEvent.change(screen.getByLabelText("Set this month’s assignment (PHP)"), { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: "Set amount" }));
  await waitFor(() => expect(rows.budget_assignments).toHaveLength(1));

  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "expense" } });
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: category.id } });
  fireEvent.change(screen.getByLabelText("Payee"), { target: { value: "Market" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "25" } });
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "Shop" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await screen.findByText("Shop", { selector: "p" });
  expect(rows.budget_transactions.find(t => t.description === "Shop")).toMatchObject({ payee: "Market" });
  expect(screen.getByText(/To Market/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "dashboard" }));
  expect(screen.getByText(/To Market/)).toBeInTheDocument();
  expect(screen.getByText(/From Employer/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  await screen.findByText("Overspent");

  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Payee"), { target: { value: "Not a transfer payee" } });
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  expect(screen.queryByLabelText("Payee")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Received from")).not.toBeInTheDocument();
  const destination = screen.getByLabelText("Destination account");
  expect(within(destination).queryByRole("option", { name: "Bank" })).not.toBeInTheDocument();
  fireEvent.change(destination, { target: { value: rows.budget_accounts.find(a => a.name === "Reserve")!.id } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "Move" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await screen.findByText("Move", { selector: "p" });
  expect(rows.budget_transactions.find(t => t.description === "Move")).toMatchObject({ account_id: rows.budget_accounts.find(a => a.name === "Bank")!.id, destination_account_id: rows.budget_accounts.find(a => a.name === "Reserve")!.id, payee: null });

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

test("customizes category and account icons and colors consistently", async () => {
  const date = new Date();
  const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking", icon: "bank", color: "emerald" }];
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", icon: "home", color: "rose", group_id: "general", description: "", notes: "", target_amount: null, target_period: null }];
  rows.budget_transactions = [{ id: "expense", kind: "expense", category_id: "food", account_id: "bank", destination_account_id: null, date: `${month}-10`, amount: 2000, description: "Food" }];
  const { container } = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(container.querySelector('[class*="fill-rose-700"]')).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
  fireEvent.change(screen.getByLabelText("Category icon"), { target: { value: "cart" } });
  fireEvent.change(screen.getByLabelText("Category color"), { target: { value: "amber" } });
  fireEvent.click(screen.getByRole("button", { name: "Save category details" }));
  await waitFor(() => expect(rows.budget_categories[0]).toMatchObject({ icon: "cart", color: "amber" }));

  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Change icon & color" }));
  fireEvent.change(screen.getByLabelText("Account icon"), { target: { value: "wallet" } });
  fireEvent.change(screen.getByLabelText("Account color"), { target: { value: "violet" } });
  fireEvent.click(screen.getByRole("button", { name: "Save appearance" }));
  await waitFor(() => expect(rows.budget_accounts[0]).toMatchObject({ icon: "wallet", color: "violet" }));
});

test("edits assignments in category details and compares available balance with the target", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general", description: "", notes: "", target_amount: 10000, target_period: "weekly" }];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 6000 }];
  rows.budget_transactions = [{ id: "expense", kind: "expense", category_id: "food", account_id: "bank", destination_account_id: null, date: "2026-01-15", amount: 2000, description: "Food" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  chooseMonth("Budget month", "2026-01");
  expect(screen.getByRole("progressbar", { name: "Groceries target progress" })).toHaveAttribute("value", "4000");
  expect(screen.getByText(/₱40.00 available of ₱100.00 weekly target/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
  expect(screen.getByLabelText("Set this month’s assignment (PHP)")).toHaveValue("60.00");
  fireEvent.change(screen.getByLabelText("Set this month’s assignment (PHP)"), { target: { value: "80" } });
  fireEvent.click(screen.getByRole("button", { name: "Set amount" }));
  await waitFor(() => expect(rows.budget_assignments).toEqual(expect.arrayContaining([expect.objectContaining({ category_id: "food", month: "2026-01-01", amount: 8000 })])));
  await waitFor(() => expect(screen.getByRole("progressbar", { name: "Groceries target progress" })).toHaveAttribute("value", "6000"));
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  expect(screen.getByRole("button", { name: /^Budget month / })).toHaveTextContent("February 2026");
  expect(screen.getByLabelText("Set this month’s assignment (PHP)")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  expect(screen.getByLabelText("Set this month’s assignment (PHP)")).toHaveValue("80.00");
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  expect(screen.getByRole("button", { name: /^Budget month / })).toHaveTextContent("December 2025");
});

test("saves inline category names and month assignments on Enter, cancels with Escape, and retains failed drafts", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", sort_order: 0, target_amount: 10000, target_period: "monthly" },
    { id: "housing", name: "Housing", group_id: "general", sort_order: 1 },
  ];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 6000 }];
  rows.budget_transactions = [{ id: "expense", kind: "expense", category_id: "food", account_id: "bank", destination_account_id: null, date: "2026-01-15", amount: 2000, description: "Food" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  chooseMonth("Budget month", "2026-01");

  fireEvent.click(screen.getByRole("button", { name: "Edit category name: Groceries" }));
  const nameInput = screen.getByLabelText("Category name for Groceries");
  fireEvent.change(nameInput, { target: { value: "Market" } });
  fireEvent.keyDown(nameInput, { key: "Enter" });
  await waitFor(() => expect(rows.budget_categories.find(category => category.id === "food")?.name).toBe("Market"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit assignment for Market" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Market" }));
  const assignmentInput = screen.getByRole("textbox", { name: /Assignment \(PHP\) for Market/ });
  fireEvent.change(assignmentInput, { target: { value: "80" } });
  fireEvent.keyDown(assignmentInput, { key: "Enter" });
  await waitFor(() => expect(rows.budget_assignments).toContainEqual(expect.objectContaining({ category_id: "food", month: "2026-01-01", amount: 8000 })));
  await waitFor(() => expect(screen.getByRole("progressbar", { name: "Market target progress" })).toHaveAttribute("value", "6000"));

  await waitFor(() => expect(screen.getByRole("button", { name: "Edit assignment for Market" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Market" }));
  const savedAssignment = screen.getByRole("textbox", { name: /Assignment \(PHP\) for Market/ });
  nextError = "Assignment save failed";
  fireEvent.change(savedAssignment, { target: { value: "90" } });
  fireEvent.keyDown(savedAssignment, { key: "Enter" });
  expect(await screen.findByRole("alert")).toHaveTextContent("Assignment save failed");
  expect(rows.budget_assignments.find(assignment => assignment.category_id === "food")?.amount).toBe(8000);
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Market" }));
  const failedAssignment = screen.getByRole("textbox", { name: /Assignment \(PHP\) for Market/ });
  expect(failedAssignment).toHaveValue("90");
  fireEvent.keyDown(failedAssignment, { key: "Escape" });
  expect(screen.getByRole("button", { name: "Edit assignment for Market" })).toHaveTextContent("80.00");

  fireEvent.click(screen.getByRole("button", { name: "Edit category name: Market" }));
  const renamedInput = screen.getByLabelText("Category name for Market");
  fireEvent.change(renamedInput, { target: { value: "Housing" } });
  fireEvent.blur(renamedInput);
  expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
  expect(rows.budget_categories.find(category => category.id === "food")?.name).toBe("Market");

  fireEvent.click(screen.getByRole("button", { name: "Edit category name: Market" }));
  expect(screen.getByLabelText("Category name for Market")).toHaveValue("Housing");
  fireEvent.change(screen.getByLabelText("Category name for Market"), { target: { value: "Discard this" } });
  fireEvent.keyDown(screen.getByLabelText("Category name for Market"), { key: "Escape" });
  expect(screen.getByRole("button", { name: "Edit category name: Market" })).toHaveTextContent("Market");

  nextError = "Network unavailable";
  fireEvent.click(screen.getByRole("button", { name: "Edit category name: Market" }));
  fireEvent.change(screen.getByLabelText("Category name for Market"), { target: { value: "Unsaved" } });
  fireEvent.keyDown(screen.getByLabelText("Category name for Market"), { key: "Enter" });
  expect(await screen.findByRole("alert")).toHaveTextContent("Network unavailable");
  expect(rows.budget_categories.find(category => category.id === "food")?.name).toBe("Market");
  fireEvent.click(screen.getByRole("button", { name: "Edit category name: Market" }));
  expect(screen.getByLabelText("Category name for Market")).toHaveValue("Unsaved");
});

test("redesign edits category names inline without losing details or failed drafts", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", sort_order: 0, target_amount: null, target_period: null, description: "", notes: "" },
    { id: "home", name: "Housing", group_id: "general", sort_order: 1, target_amount: null, target_period: null, description: "", notes: "" },
  ];
  render(<BudgetApp redesign />);
  fireEvent.click(await screen.findByRole("button", { name: "Groceries" }));
  expect(screen.getByLabelText("Category name")).toHaveValue("Groceries");
  fireEvent.click(screen.getByRole("button", { name: "Edit category name: Groceries" }));
  const name = screen.getByRole("textbox", { name: "Category name for Groceries" }) as HTMLInputElement;
  expect(name).toHaveFocus();
  expect(name.selectionEnd! - name.selectionStart!).toBe(name.value.length);
  fireEvent.change(name, { target: { value: "Market" } });
  fireEvent.keyDown(name, { key: "Enter" });
  await waitFor(() => expect(rows.budget_categories[0].name).toBe("Market"));
  await waitFor(() => expect(screen.getByRole("row", { name: "Category Market" })).toHaveFocus());
  expect(screen.getByLabelText("Category name")).toHaveValue("Market");

  await waitFor(() => expect(screen.getByRole("button", { name: "Edit category name: Market" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Edit category name: Market" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Category name for Market" }), { target: { value: "Housing" } });
  fireEvent.blur(screen.getByRole("textbox", { name: "Category name for Market" }));
  expect(screen.getByRole("alert")).toHaveTextContent("already exists");
  fireEvent.click(screen.getByRole("button", { name: "Edit category name: Market" }));
  const failedDraft = screen.getByRole("textbox", { name: "Category name for Market" });
  expect(failedDraft).toHaveValue("Housing");
  expect(failedDraft).toHaveAttribute("aria-invalid", "true");
  fireEvent.keyDown(failedDraft, { key: "Escape" });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(rows.budget_categories[0].name).toBe("Market");
});

test("redesign handles blank and failed inline assignments without losing amounts", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", sort_order: 0, target_amount: null, target_period: null },
    { id: "home", name: "Housing", group_id: "general", sort_order: 1, target_amount: null, target_period: null },
  ];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 6000 }];
  render(<BudgetApp redesign />);
  await screen.findByRole("button", { name: "Edit assignment for Groceries" });
  chooseMonth("Budget month", "2026-01");
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Housing" }));
  fireEvent.blur(screen.getByRole("textbox", { name: /Assignment \(PHP\) for Housing/ }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(mockClient.rpc).not.toHaveBeenCalledWith("set_budget_assignment", expect.anything());

  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Groceries" }));
  const assignment = screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ }) as HTMLInputElement;
  expect(assignment.selectionEnd! - assignment.selectionStart!).toBe(assignment.value.length);
  fireEvent.change(assignment, { target: { value: "" } });
  fireEvent.keyDown(assignment, { key: "Enter" });
  await waitFor(() => expect(rows.budget_assignments[0].amount).toBe(0));
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit assignment for Groceries" })).toBeEnabled());

  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Groceries" }));
  nextError = "Assignment save failed";
  fireEvent.change(screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ }), { target: { value: "80" } });
  fireEvent.blur(screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Assignment save failed");
  expect(rows.budget_assignments[0].amount).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Groceries" }));
  const failedDraft = screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ });
  expect(failedDraft).toHaveValue("80");
  fireEvent.keyDown(failedDraft, { key: "Escape" });
  await waitFor(() => expect(screen.getByRole("row", { name: "Category Groceries" })).toHaveFocus());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("redesign calculates inline assignments and retains invalid expressions", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general", sort_order: 0 }];
  render(<BudgetApp redesign />);
  await screen.findByRole("button", { name: "Edit assignment for Groceries" });
  chooseMonth("Budget month", "2026-01");
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Groceries" }));
  const input = screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ });
  expect(input).toHaveAccessibleDescription(/Use \+/);
  fireEvent.change(input, { target: { value: "10 + 2 * 3" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(rows.budget_assignments).toContainEqual(expect.objectContaining({ category_id: "food", amount: 1600 })));
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit assignment for Groceries" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Groceries" }));
  fireEvent.change(screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ }), { target: { value: "5 / 0" } });
  fireEvent.keyDown(screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ }), { key: "Enter" });
  expect(screen.getByRole("alert")).toBeVisible();
  expect(rows.budget_assignments[0].amount).toBe(1600);
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Groceries" }));
  expect(screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ })).toHaveValue("5 / 0");
});

test("redesign resets selected assignments together and preserves them on conflict", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", sort_order: 0 },
    { id: "home", name: "Housing", group_id: "general", sort_order: 1 },
  ];
  rows.budget_assignments = [
    { category_id: "food", month: "2026-01-01", amount: 6000 },
    { category_id: "home", month: "2026-01-01", amount: 4000 },
  ];
  const confirm = jest.spyOn(window, "confirm").mockReturnValue(true);
  render(<BudgetApp redesign />);
  await screen.findByRole("checkbox", { name: "Select Groceries" });
  chooseMonth("Budget month", "2026-01");
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Groceries" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Housing" }));
  nextError = "This assignment changed elsewhere. Reload and try again.";
  fireEvent.click(screen.getByRole("button", { name: "Reset assigned amounts" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("changed elsewhere");
  expect(rows.budget_assignments.map(row => row.amount)).toEqual([6000, 4000]);
  fireEvent.click(screen.getByRole("button", { name: "Reset assigned amounts" }));
  await waitFor(() => expect(rows.budget_assignments.map(row => row.amount)).toEqual([0, 0]));
  await waitFor(() => expect(screen.queryByText("2 categories selected")).not.toBeInTheDocument());
  confirm.mockRestore();
});

test("redesign opens an account register from the sidebar and returns to the plan", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }, { id: "cash", name: "Wallet", type: "cash" }];
  rows.budget_transactions = [
    { id: "income", account_id: "bank", category_id: null, destination_account_id: null, kind: "income", date: "2026-01-15", amount: 10000, description: "Salary", payee: "Employer" },
    { id: "other", account_id: "cash", category_id: null, destination_account_id: null, kind: "income", date: "2026-01-16", amount: 1000, description: "Other income", payee: "Employer" },
  ];
  render(<BudgetApp redesign />);
  const sidebar = await screen.findByRole("region", { name: "Cash accounts" });
  fireEvent.click(within(sidebar).getByRole("button", { name: /Bank/ }));
  expect(screen.getByRole("heading", { name: "Bank", level: 2 })).toBeVisible();
  const details = screen.getByRole("complementary", { name: "Account details" });
  expect(within(details).getByText("Salary")).toBeVisible();
  expect(within(details).queryByText("Other income")).not.toBeInTheDocument();
  expect(within(details).getByRole("button", { name: "Add transaction" })).toBeEnabled();
  expect(window.location.pathname).toBe("/");
  expect(new URLSearchParams(window.location.search).get("budgetAccount")).toBe("bank");
  fireEvent.click(within(sidebar).getByRole("button", { name: /Wallet/ }));
  expect(screen.getByRole("heading", { name: "Wallet", level: 2 })).toBeVisible();
  window.history.replaceState({ budgetView: "accounts" }, "", "/?view=account&budgetAccount=bank");
  fireEvent(window, new PopStateEvent("popstate"));
  expect(screen.getByRole("heading", { name: "Bank", level: 2 })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Plan" }));
  expect(screen.getByRole("heading", { name: "Categories" })).toBeVisible();
  expect(new URLSearchParams(window.location.search).has("budgetAccount")).toBe(false);
});

test("mobile accounts open details and return to the account list", async () => {
  const scrollTo = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(within(nav).getByRole("button", { name: "Mobile Accounts" }));
  const list = document.querySelector<HTMLElement>(".budget-mobile-accounts")!;
  const account = within(list).getByRole("button", { name: /Bank/ });
  const emptyDetails = screen.getByRole("complementary", { name: "Account details" });
  expect(emptyDetails.parentElement).toHaveClass("hidden", "md:grid");

  const group = within(list).getByRole("button", { name: /Cash/ });
  fireEvent.click(group);
  expect(group).toHaveAttribute("aria-expanded", "false");
  expect(within(list).queryByRole("button", { name: /Bank/ })).not.toBeInTheDocument();
  fireEvent.click(group);
  fireEvent.click(within(list).getByRole("button", { name: /Bank/ }));
  expect(account).not.toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get("budgetAccount")).toBe("bank");
  expect(screen.getByRole("complementary", { name: "Account details" })).toHaveTextContent("Bank");
  expect(within(nav).getByRole("button", { name: "Mobile Accounts" })).toHaveClass("active");
  expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: "‹ All accounts" }));
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
  expect(new URLSearchParams(window.location.search).has("budgetAccount")).toBe(false);
  expect(within(document.querySelector<HTMLElement>(".budget-mobile-accounts")!).getByRole("button", { name: /Bank/ })).toBeInTheDocument();
  scrollTo.mockRestore();
});

test("redesign account groups remain collapsible and selectable", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  render(<BudgetApp redesign />);
  const group = await screen.findByRole("region", { name: "Cash accounts" });
  const toggle = within(group).getByRole("button", { expanded: true });
  const account = within(group).getByRole("button", { name: /Bank/ });

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(account).not.toBeVisible();
  fireEvent.click(toggle);
  expect(account).toBeVisible();
  fireEvent.click(account);
  expect(screen.getByRole("heading", { name: "Bank", level: 2 })).toBeVisible();
});

test("redesign restores a sidebar account register on reload", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  window.history.replaceState(null, "", "/?view=account&budgetAccount=bank");
  render(<BudgetApp redesign />);
  expect(await screen.findByRole("heading", { name: "Bank", level: 2 })).toBeVisible();
  expect(screen.getByRole("complementary", { name: "Account details" })).toBeVisible();
});

test("redesign preserves settings and drafts through token refreshes and restores the section", async () => {
  const firstVisit = render(<BudgetApp redesign />);
  await screen.findByRole("heading", { name: "Plan your budget" });
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  fireEvent.change(screen.getByLabelText("Number and date format"), { target: { value: "en-US" } });
  const rpcCalls = mockClient.rpc.mock.calls.length;
  act(() => authCallback("TOKEN_REFRESHED", { user: { id: "owner" } }));
  expect(screen.getByLabelText("Number and date format")).toHaveValue("en-US");
  expect(mockClient.rpc).toHaveBeenCalledTimes(rpcCalls);
  await waitFor(() => expect(window.sessionStorage.getItem("budget-tracker-view")).toBe("settings"));
  firstVisit.unmount();
  window.history.replaceState(null, "", "/");
  render(<BudgetApp redesign />);
  expect(await screen.findByRole("heading", { name: "Settings" })).toBeVisible();
});

test("redesign prioritizes explicit account links and handles a saved account without an ID", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  window.sessionStorage.setItem("budget-tracker-view", "settings");
  window.history.replaceState(null, "", "/?view=account&budgetAccount=bank");
  const accountVisit = render(<BudgetApp redesign />);
  expect(await screen.findByRole("heading", { name: "Bank", level: 2 })).toBeVisible();
  await waitFor(() => expect(window.sessionStorage.getItem("budget-tracker-view")).toBe("accounts"));
  accountVisit.unmount();
  window.history.replaceState(null, "", "/");
  render(<BudgetApp redesign />);
  expect(await screen.findByRole("heading", { name: "Plan your budget" })).toBeVisible();
});

test("redesign mobile transaction card opens the editor and keeps protected entries read-only", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  rows.budget_categories = [{ id: "food", name: "Food", group_id: "general", target_amount: null, target_period: null }];
  rows.budget_transactions = [
    { id: "expense", account_id: "bank", category_id: "food", destination_account_id: null, kind: "expense", date: "2026-01-15", amount: 1000, description: "Lunch", payee: "Market" },
    { id: "balance", account_id: "bank", category_id: null, destination_account_id: null, kind: "adjustment", adjustment_direction: "increase", date: "2026-01-14", amount: 500, description: "Balance", payee: null },
  ];
  render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget planner sections" });
  fireEvent.click(within(nav).getByRole("button", { name: "All Accounts" }));

  const card = screen.getByRole("button", { name: "Open Lunch transaction" });
  const row = card.closest("tr")!;
  expect(within(row).getByText("Food", { selector: "span.md\\:hidden" })).toBeInTheDocument();
  expect(within(row).getByLabelText("Category for Lunch on 2026-01-15")).toHaveClass("hidden", "md:block");
  expect(within(row).getByRole("button", { name: "Edit Lunch" })).toHaveClass("hidden", "md:inline-grid");
  expect(within(row).getByRole("button", { name: "Delete Lunch" })).toHaveClass("hidden", "md:inline-grid");
  fireEvent.click(card);
  const dialog = screen.getByRole("dialog", { name: "Edit transaction" });
  expect(within(dialog).getByLabelText("Category")).toHaveValue("food");
  fireEvent.click(within(dialog).getByRole("button", { name: "Close dialog" }));
  await waitFor(() => expect(card).toHaveFocus());
  expect(screen.queryByRole("button", { name: "Open Balance transaction" })).not.toBeInTheDocument();
  expect(screen.getByText("Protected balance entry")).toBeInTheDocument();
});

test("redesign consolidates all and individual account registers with scoped filters and transfers", async () => {
  rows.budget_accounts = [
    { id: "bank", name: "Bank", type: "checking", currency_code: "USD", exchange_rate: 50 },
    { id: "cash", name: "Wallet", type: "cash", currency_code: "JPY", exchange_rate: 0.4 },
  ];
  rows.budget_categories = [{ id: "food", name: "Food", group_id: "general", target_amount: null, target_period: null }];
  rows.budget_transactions = [
    { id: "expense", account_id: "bank", category_id: "food", destination_account_id: null, kind: "expense", date: "2026-01-15", amount: 1000, description: "Lunch", payee: "Market" },
    { id: "transfer", account_id: "bank", category_id: null, destination_account_id: "cash", kind: "transfer", date: "2026-01-16", amount: 1000, destination_amount: 1500, description: "Trip funds", payee: null },
    { id: "other", account_id: "cash", category_id: null, destination_account_id: null, kind: "income", date: "2026-01-17", amount: 2000, description: "Cash gift", payee: "Friend" },
  ];
  render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget planner sections" });
  expect(within(nav).queryByRole("button", { name: "Transactions" })).not.toBeInTheDocument();
  fireEvent.click(within(nav).getByRole("button", { name: "All Accounts" }));
  expect(screen.getByRole("heading", { name: "All Accounts" })).toBeVisible();
  expect(screen.getByText("Lunch")).toBeVisible();
  expect(screen.getByText("Cash gift")).toBeVisible();
  const register = screen.getByRole("region", { name: "Transaction register" });
  const entryMemos = () => within(register).getAllByRole("row").slice(1).map(row => within(row).getAllByRole("cell")[4].textContent);
  expect(entryMemos()).toEqual(["Memo:Cash gift", "Memo:Trip funds", "Memo:Trip funds", "Memo:Lunch"]);
  fireEvent.change(screen.getByLabelText("Sort by date"), { target: { value: "oldest" } });
  expect(entryMemos()).toEqual(["Memo:Lunch", "Memo:Trip funds", "Memo:Trip funds", "Memo:Cash gift"]);
  fireEvent.change(screen.getByLabelText("Sort by date"), { target: { value: "newest" } });
  const allTransferEntries = screen.getAllByText("Trip funds");
  expect(allTransferEntries).toHaveLength(2);
  const outgoing = allTransferEntries[0].closest("tr")!;
  const incoming = allTransferEntries[1].closest("tr")!;
  expect(within(outgoing).getByText("Bank")).toBeVisible();
  expect(within(outgoing).getAllByRole("cell")[5]).toHaveTextContent("$10.00");
  expect(within(incoming).getByText("Wallet")).toBeVisible();
  expect(within(incoming).getAllByRole("cell")[6]).toHaveTextContent("¥1,500");
  const confirm = jest.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(within(incoming).getByRole("button", { name: "Delete Trip funds (Wallet)" }));
  expect(confirm).toHaveBeenCalledWith("Delete this transfer from both accounts?");
  confirm.mockRestore();
  fireEvent.click(screen.getByRole("button", { name: "Edit Lunch" }));
  expect(screen.getByRole("dialog", { name: "Edit transaction" })).toBeVisible();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close dialog" }));
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "1,500" } });
  expect(screen.getAllByText("Trip funds")).toHaveLength(1);
  expect(within(screen.getByText("Trip funds").closest("tr")!).getByText("Wallet")).toBeVisible();
  expect(within(register).getByText("1 entry matching")).toBeVisible();
  fireEvent.click(within(register).getByRole("button", { name: "Clear filters" }));
  expect(screen.getAllByText("Trip funds")).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "1,500" } });
  fireEvent.click(screen.getByText("Filters"));
  fireEvent.change(screen.getByLabelText("Filter account"), { target: { value: "bank" } });
  expect(screen.queryByText("Trip funds")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "Market" } });
  expect(screen.queryByText("Cash gift")).not.toBeInTheDocument();
  fireEvent.click(within(nav).getByRole("button", { name: "All Accounts" }));
  expect(screen.getByLabelText("Search transactions")).toHaveValue("");
  expect(screen.getByText("Cash gift")).toBeVisible();

  const sidebar = screen.getByRole("region", { name: "Cash accounts" });
  fireEvent.click(within(sidebar).getByRole("button", { name: /Wallet/ }));
  const transfer = screen.getByText("Trip funds").closest("tr")!;
  expect(within(transfer).getByText("Transfer from Bank")).toBeVisible();
  expect(within(transfer).getAllByRole("cell")[4]).toHaveTextContent("—");
  expect(within(transfer).getAllByRole("cell")[5]).toHaveTextContent("¥1,500");
  expect(screen.queryByText("Lunch")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "1,500" } });
  expect(screen.getByText("Trip funds")).toBeVisible();
  expect(screen.queryByText("Cash gift")).not.toBeInTheDocument();
  fireEvent.click(within(sidebar).getByRole("button", { name: /Bank/ }));
  expect(screen.getByLabelText("Search transactions")).toHaveValue("");
  expect(screen.getByText("Lunch")).toBeVisible();
  expect(screen.queryByText("Cash gift")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Account settings"));
  expect(screen.getByRole("button", { name: "Rename account" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  expect(within(screen.getByRole("dialog")).getByLabelText("Source account")).toHaveValue("bank");
});

test("redesign selects multiple categories and opens the selected month's activity", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", sort_order: 0, target_amount: 10000, target_period: "monthly" },
    { id: "home", name: "Housing", group_id: "general", sort_order: 1, target_amount: null, target_period: null, warning_threshold: 1 },
  ];
  rows.budget_transactions = [
    { id: "food-spend", account_id: "bank", category_id: "food", destination_account_id: null, kind: "expense", date: "2026-02-12", amount: 2000, description: "Market trip", payee: "Market" },
    { id: "other-month", account_id: "bank", category_id: "food", destination_account_id: null, kind: "expense", date: "2026-01-12", amount: 1000, description: "Earlier trip", payee: "Market" },
  ];
  render(<BudgetApp redesign />);
  await screen.findByRole("checkbox", { name: "Select Groceries" });
  chooseMonth("Budget month", "2026-02");
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Groceries" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Housing" }));
  expect(screen.getByText("2 categories selected")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(screen.getByRole("checkbox", { name: "Select Groceries" })).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: /Underfunded/ }));
  expect(screen.getByRole("row", { name: "Category Groceries" })).toBeVisible();
  expect(screen.queryByRole("row", { name: "Category Housing" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /View Groceries activity for/ }));
  expect(screen.getByRole("heading", { name: "All Accounts" })).toBeVisible();
  expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual(expect.objectContaining({
    view: "transactions", category: "food", from: "2026-02-01", to: "2026-02-28",
  }));
  expect(screen.getByText("Market trip")).toBeVisible();
  expect(screen.queryByText("Earlier trip")).not.toBeInTheDocument();
});

test("redesign filters reveal matching collapsed groups and identify hidden selections", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", sort_order: 0, target_amount: 10000, target_period: "monthly" },
    { id: "home", name: "Housing", group_id: "general", sort_order: 1, target_amount: 0, target_period: "monthly" },
  ];
  rows.budget_transactions = [
    { id: "housing-spend", account_id: "bank", category_id: "home", destination_account_id: null, kind: "expense", date: "2026-02-12", amount: 1000, description: "Housing expense", payee: null },
  ];
  render(<BudgetApp redesign />);
  await screen.findByRole("checkbox", { name: "Select Housing" });
  chooseMonth("Budget month", "2026-02");
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Housing" }));
  fireEvent.click(screen.getByRole("button", { name: "Collapse General categories" }));
  expect(screen.queryByRole("row", { name: "Category Groceries" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Underfunded · 1" }));
  expect(screen.getByRole("button", { name: "Underfunded · 1" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("row", { name: "Category Groceries" })).toBeVisible();
  expect(screen.queryByRole("row", { name: "Category Housing" })).not.toBeInTheDocument();
  expect(screen.getByText("1 category selected (1 hidden by filter)")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Overspent · 1" }));
  expect(screen.getByRole("row", { name: "Category Housing" })).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "Select Housing" })).toBeChecked();
  expect(screen.getByRole("button", { name: "To fill · 1" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Available · 0" }));
  expect(screen.getByText(/No categories match this filter/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Show all categories" }));
  expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("row", { name: "Category Groceries" })).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "Select Housing" })).toBeChecked();
});

test("reorders rows by dragging and groups by keyboard, persisting the order", async () => {
  rows.budget_category_groups = [
    { id: "needs", name: "Needs", sort_order: 0 },
    { id: "wants", name: "Wants", sort_order: 1 },
  ];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "needs", sort_order: 0 },
    { id: "home", name: "Housing", group_id: "needs", sort_order: 1 },
    { id: "fun", name: "Movies", group_id: "wants", sort_order: 0 },
  ];
  const { unmount } = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));

  const originalElementFromPoint = document.elementFromPoint;
  const dropTarget = document.querySelector<HTMLElement>('[data-budget-category="home"]')!;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => dropTarget });
  const pointer = (target: Node | Window, type: string, x: number, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(target, event);
  };
  const name = screen.getByRole("button", { name: "Edit category name: Groceries" });
  pointer(name, "pointerdown", 10, 10);
  expect(document.querySelector("[data-budget-drag-preview]")).not.toBeInTheDocument();
  pointer(window, "pointermove", 20, 20);
  const preview = document.querySelector<HTMLElement>("[data-budget-drag-preview]")!;
  expect(preview).toHaveTextContent("Groceries");
  expect(preview).toHaveAttribute("aria-hidden", "true");
  expect(preview).toHaveStyle({ transform: "translate3d(36px, 36px, 0)" });
  expect(dropTarget).toHaveClass("budget-drop-after");
  pointer(window, "pointermove", 30, 40);
  expect(preview).toHaveStyle({ transform: "translate3d(46px, 56px, 0)" });
  pointer(window, "pointerup", 20, 20);
  expect(document.querySelector("[data-budget-drag-preview]")).not.toBeInTheDocument();
  fireEvent.click(name);
  expect(screen.queryByLabelText("Category name for Groceries")).not.toBeInTheDocument();
  if (originalElementFromPoint) Object.defineProperty(document, "elementFromPoint", { configurable: true, value: originalElementFromPoint });
  else delete (document as Partial<Document>).elementFromPoint;
  await waitFor(() => expect(rows.budget_categories.find(category => category.id === "food")?.sort_order).toBe(1));
  expect(rows.budget_categories.find(category => category.id === "home")?.sort_order).toBe(0);

  const needsHeader = screen.getByText("Needs").closest("summary")!;
  await waitFor(() => expect(screen.getByRole("group", { name: "Category Groceries" })).not.toHaveClass("opacity-50"));
  fireEvent.keyDown(needsHeader, { key: "ArrowDown" });
  await waitFor(() => expect(rows.budget_category_groups.find(group => group.id === "needs")?.sort_order).toBe(1));
  expect(rows.budget_category_groups.find(group => group.id === "wants")?.sort_order).toBe(0);
  await screen.findByText("Needs moved to position 2 of 2.");
  nextError = "Reorder failed";
  fireEvent.keyDown(screen.getByText("Wants").closest("summary")!, { key: "ArrowDown" });
  expect(await screen.findByRole("alert")).toHaveTextContent("Reorder failed");
  expect(rows.budget_category_groups.find(group => group.id === "needs")?.sort_order).toBe(1);
  expect(rows.budget_category_groups.find(group => group.id === "wants")?.sort_order).toBe(0);

  unmount();
  render(<BudgetPage />);
  await waitFor(() => expect(screen.getByRole("button", { name: "budget" })).toHaveAttribute("aria-current", "page"));
  expect(Array.from(document.querySelectorAll("[data-budget-group]")).map(group => group.getAttribute("data-budget-group")))
    .toEqual(["wants", "needs"]);
  expect(screen.getAllByRole("group", { name: /^Category / }).map(row => row.getAttribute("aria-label")))
    .toEqual(["Category Movies", "Category Housing", "Category Groceries"]);
});

test("keeps clicks, keyboard reordering, and outside drops independent", async () => {
  rows.budget_category_groups = [{ id: "needs", name: "Needs", sort_order: 0 }, { id: "wants", name: "Wants", sort_order: 1 }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "needs", sort_order: 0 },
    { id: "home", name: "Housing", group_id: "needs", sort_order: 1 },
    { id: "fun", name: "Movies", group_id: "wants", sort_order: 0 },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  const pointer = (target: Node | Window, type: string, x: number, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(target, event);
  };
  const originalElementFromPoint = document.elementFromPoint;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => null });
  const row = screen.getByRole("group", { name: "Category Groceries" });
  pointer(row, "pointerdown", 10, 10);
  pointer(window, "pointermove", 20, 20);
  expect(document.querySelector("[data-budget-drag-preview]")).toHaveTextContent("Groceries");
  pointer(window, "pointercancel", 20, 20);
  expect(document.querySelector("[data-budget-drag-preview]")).not.toBeInTheDocument();
  pointer(row, "pointerdown", 10, 10);
  pointer(window, "pointermove", 20, 20);
  pointer(window, "pointerup", 20, 20);
  expect(screen.getByText("The order was not changed.")).toBeInTheDocument();
  expect(rows.budget_categories.find(category => category.id === "food")?.sort_order).toBe(0);
  if (originalElementFromPoint) Object.defineProperty(document, "elementFromPoint", { configurable: true, value: originalElementFromPoint });
  else delete (document as Partial<Document>).elementFromPoint;

  fireEvent.keyDown(row, { key: "ArrowDown" });
  await screen.findByText("Groceries moved to position 2 of 2.");
  expect(rows.budget_categories.find(category => category.id === "food")?.sort_order).toBe(1);
  const name = screen.getByRole("button", { name: "Edit category name: Groceries" });
  pointer(name, "pointerdown", 10, 10);
  pointer(window, "pointerup", 10, 10);
  fireEvent.click(name);
  expect(screen.getByLabelText("Category name for Groceries")).toBeVisible();
});

test("moves categories between populated and empty groups by drag and keyboard", async () => {
  rows.budget_category_groups = [
    { id: "needs", name: "Needs", sort_order: 0 },
    { id: "wants", name: "Wants", sort_order: 1 },
    { id: "savings", name: "Savings", sort_order: 2 },
  ];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "needs", sort_order: 0 },
    { id: "home", name: "Housing", group_id: "needs", sort_order: 1 },
    { id: "fun", name: "Movies", group_id: "wants", sort_order: 0 },
  ];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 6000 }];
  rows.budget_transactions = [{ id: "expense", kind: "expense", category_id: "food", account_id: "bank", destination_account_id: null, date: "2026-01-15", amount: 2000, description: "Food" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
  const originalElementFromPoint = document.elementFromPoint;
  let destination: Element | null = document.querySelector('[data-budget-category="fun"]');
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => destination });
  const drag = (source: Element) => {
    for (const [type, target, x] of [["pointerdown", source, 10], ["pointermove", window, 30], ["pointerup", window, 30]] as const) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 10 });
      Object.defineProperty(event, "pointerId", { value: 1 });
      fireEvent(target, event);
      if (type === "pointermove" && destination?.hasAttribute("data-budget-category")) {
        expect(destination).toHaveClass("budget-drop-before");
      }
    }
  };
  try {
    drag(screen.getByRole("group", { name: "Category Groceries" }));
    await screen.findByText("Groceries moved to Wants, position 1 of 2.");
    expect(rows.budget_categories.find(category => category.id === "food")).toMatchObject({ group_id: "wants", sort_order: 0 });
    expect(rows.budget_categories.find(category => category.id === "fun")?.sort_order).toBe(1);
    expect(rows.budget_categories.find(category => category.id === "home")?.sort_order).toBe(0);
    expect(rows.budget_assignments[0]).toMatchObject({ category_id: "food", amount: 6000 });
    expect(rows.budget_transactions[0]).toMatchObject({ category_id: "food", amount: 2000 });
    expect(screen.getByLabelText("Category group")).toHaveValue("wants");

    const savings = document.querySelector<HTMLElement>('[data-budget-group="savings"]')!;
    fireEvent.click(within(savings).getByText("Savings"));
    expect(savings).not.toHaveAttribute("open");
    destination = savings.querySelector("summary");
    drag(screen.getByRole("group", { name: "Category Groceries" }));
    await screen.findByText("Groceries moved to Savings, position 1 of 1.");
    expect(savings).toHaveAttribute("open");
    expect(rows.budget_categories.find(category => category.id === "food")).toMatchObject({ group_id: "savings", sort_order: 0 });
    expect(rows.budget_categories.find(category => category.id === "fun")?.sort_order).toBe(0);

    fireEvent.keyDown(screen.getByRole("group", { name: "Category Groceries" }), { key: "ArrowLeft" });
    await screen.findByText("Groceries moved to Wants, position 2 of 2.");
    expect(rows.budget_categories.find(category => category.id === "food")).toMatchObject({ group_id: "wants", sort_order: 1 });
    await waitFor(() => expect(screen.getByRole("group", { name: "Category Groceries" })).toHaveFocus());
  } finally {
    if (originalElementFromPoint) Object.defineProperty(document, "elementFromPoint", { configurable: true, value: originalElementFromPoint });
    else delete (document as Partial<Document>).elementFromPoint;
  }
});

test("keeps the original group when moving a category fails", async () => {
  rows.budget_category_groups = [{ id: "needs", name: "Needs", sort_order: 0 }, { id: "wants", name: "Wants", sort_order: 1 }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "needs", sort_order: 0 }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  nextError = "Categories changed elsewhere. Reload and try again.";
  fireEvent.keyDown(screen.getByRole("group", { name: "Category Groceries" }), { key: "ArrowRight" });
  expect(await screen.findByRole("alert")).toHaveTextContent("Categories changed elsewhere");
  expect(rows.budget_categories[0]).toMatchObject({ group_id: "needs", sort_order: 0 });
});

test("drags a group without collapsing it and preserves normal summary clicks", async () => {
  rows.budget_category_groups = [{ id: "needs", name: "Needs", sort_order: 0 }, { id: "wants", name: "Wants", sort_order: 1 }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "needs", sort_order: 0 }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  const needs = screen.getByText("Needs").closest("summary")!;
  const group = needs.closest("details")!;
  const originalElementFromPoint = document.elementFromPoint;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => screen.getByText("Wants") });
  const pointer = (target: Node | Window, type: string, x: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 10 });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(target, event);
  };
  pointer(needs, "pointerdown", 10);
  pointer(window, "pointermove", 25);
  expect(document.querySelector("[data-budget-drag-preview]")).toHaveTextContent("Moving group");
  pointer(window, "pointerup", 25);
  fireEvent.click(needs);
  expect(group).toHaveAttribute("open");
  await screen.findByText("Needs moved to position 2 of 2.");
  if (originalElementFromPoint) Object.defineProperty(document, "elementFromPoint", { configurable: true, value: originalElementFromPoint });
  else delete (document as Partial<Document>).elementFromPoint;
  fireEvent.click(needs);
  expect(group).not.toHaveAttribute("open");
});

test("redesign drops categories precisely before and after rows and into collapsed groups", async () => {
  rows.budget_category_groups = [
    { id: "needs", name: "Needs", sort_order: 0 },
    { id: "wants", name: "Wants", sort_order: 1 },
    { id: "savings", name: "Savings", sort_order: 2 },
  ];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "needs", sort_order: 0 },
    { id: "home", name: "Housing", group_id: "needs", sort_order: 1 },
    { id: "bills", name: "Bills", group_id: "needs", sort_order: 2 },
    { id: "fun", name: "Movies", group_id: "wants", sort_order: 0 },
  ];
  render(<BudgetApp redesign />);
  await screen.findByRole("row", { name: "Category Groceries" });
  const originalElementFromPoint = document.elementFromPoint;
  let destination: Element | null = null;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => destination });
  const pointer = (target: Node | Window, type: string, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: y });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(target, event);
  };
  const drag = (sourceId: string, target: HTMLElement, y: number, marker: string) => {
    destination = target;
    Object.defineProperty(target, "getBoundingClientRect", { configurable: true, value: () => ({ top: 100, bottom: 140, height: 40 }) });
    pointer(document.querySelector(`[data-budget-category="${sourceId}"]`)!, "pointerdown", 10);
    pointer(window, "pointermove", y);
    expect(target).toHaveClass(marker);
    pointer(window, "pointerup", y);
  };
  try {
    drag("food", document.querySelector<HTMLElement>('[data-budget-category="bills"]')!, 110, "budget-table-drop-before");
    await screen.findByText("Groceries moved to position 2 of 3.");
    expect(rows.budget_categories.find(category => category.id === "food")?.sort_order).toBe(1);
    drag("food", document.querySelector<HTMLElement>('[data-budget-category="bills"]')!, 130, "budget-table-drop-after");
    await screen.findByText("Groceries moved to position 3 of 3.");
    drag("food", document.querySelector<HTMLElement>('[data-budget-category="fun"]')!, 130, "budget-table-drop-after");
    await screen.findByText("Groceries moved to Wants, position 2 of 2.");
    expect(rows.budget_categories.find(category => category.id === "food")).toMatchObject({ group_id: "wants", sort_order: 1 });

    fireEvent.click(screen.getByRole("button", { name: "Collapse Savings categories" }));
    const savings = document.querySelector<HTMLElement>('[data-budget-group="savings"] tr')!;
    drag("food", savings, 110, "budget-table-drop-inside");
    await screen.findByText("Groceries moved to Savings, position 1 of 1.");
    expect(screen.getByRole("button", { name: "Collapse Savings categories" })).toHaveAttribute("aria-expanded", "true");
    expect(rows.budget_categories.find(category => category.id === "food")).toMatchObject({ group_id: "savings", sort_order: 0 });
  } finally {
    if (originalElementFromPoint) Object.defineProperty(document, "elementFromPoint", { configurable: true, value: originalElementFromPoint });
    else delete (document as Partial<Document>).elementFromPoint;
  }
});

test("redesign reorders groups, cancels drags, and rejects protected category destinations", async () => {
  rows.budget_category_groups = [
    { id: "needs", name: "Needs", sort_order: 0 },
    { id: "wants", name: "Wants", sort_order: 1 },
    { id: "cards", name: "Cards", sort_order: 2, system_key: "credit_card_payments" },
  ];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "needs", sort_order: 0 }];
  render(<BudgetApp redesign />);
  const food = await screen.findByRole("row", { name: "Category Groceries" });
  const originalElementFromPoint = document.elementFromPoint;
  let destination: Element | null = document.querySelector('[data-budget-group="cards"] tr');
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => destination });
  const pointer = (target: Node | Window, type: string, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: y });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(target, event);
  };
  try {
    pointer(food, "pointerdown", 10);
    pointer(window, "pointermove", 130);
    expect(destination).not.toHaveClass("budget-table-drop-inside");
    pointer(window, "pointerup", 130);
    expect(mockClient.rpc).not.toHaveBeenCalledWith("move_budget_category", expect.anything());

    destination = document.querySelector('[data-budget-category="food"]');
    pointer(food, "pointerdown", 10);
    pointer(window, "pointermove", 130);
    fireEvent.keyDown(window, { key: "Escape" });
    pointer(window, "pointerup", 130);
    expect(document.querySelector("[data-budget-drag-preview]")).not.toBeInTheDocument();

    const wants = document.querySelector<HTMLElement>('[data-budget-group="wants"]')!;
    destination = wants.querySelector("tr");
    Object.defineProperty(wants, "getBoundingClientRect", { configurable: true, value: () => ({ top: 100, bottom: 140, height: 40 }) });
    pointer(screen.getByRole("row", { name: "Category group Needs" }), "pointerdown", 10);
    pointer(window, "pointermove", 130);
    expect(wants).toHaveClass("budget-table-group-drop-after");
    pointer(window, "pointerup", 130);
    await screen.findByText("Needs moved to position 2 of 3.");
    expect(rows.budget_category_groups.find(group => group.id === "needs")?.sort_order).toBe(1);
  } finally {
    if (originalElementFromPoint) Object.defineProperty(document, "elementFromPoint", { configurable: true, value: originalElementFromPoint });
    else delete (document as Partial<Document>).elementFromPoint;
  }
});

test("does not overwrite an assignment changed elsewhere", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General", sort_order: 0 }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general", sort_order: 0 }];
  rows.budget_assignments = [{ category_id: "food", month: "2026-01-01", amount: 5000 }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  chooseMonth("Budget month", "2026-01");
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Groceries" }));
  const assignment = screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ });
  fireEvent.change(assignment, { target: { value: "70" } });
  rows.budget_assignments[0] = { ...rows.budget_assignments[0], amount: 6500 };
  fireEvent.keyDown(assignment, { key: "Enter" });
  await waitFor(() => expect(mockClient.rpc).toHaveBeenCalledWith("set_budget_assignment", expect.objectContaining({ p_expected_amount: 5000 })));
  expect(await screen.findByRole("alert")).toHaveTextContent("changed elsewhere");
  expect(rows.budget_assignments[0].amount).toBe(6500);
  fireEvent.click(screen.getByRole("button", { name: "Edit assignment for Groceries" }));
  expect(screen.getByRole("textbox", { name: /Assignment \(PHP\) for Groceries/ })).toHaveValue("70");
});

test("navigates and dismisses the month picker with keyboard and pointer", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  chooseMonth("Dashboard month", "2026-02");
  const trigger = screen.getByRole("button", { name: /^Dashboard month / });
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  expect(screen.getByRole("button", { name: "February 2026" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Previous year" }));
  fireEvent.click(screen.getByRole("button", { name: "January 2025" }));
  expect(trigger).toHaveTextContent("January 2025");
  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getByRole("button", { name: "January 2025" }), { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Dashboard month picker" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("dialog", { name: "Dashboard month picker" })).not.toBeInTheDocument();
  fireEvent.click(trigger);
  fireEvent.change(screen.getByRole("textbox", { name: "Year" }), { target: { value: "0001" } });
  expect(screen.getByRole("button", { name: "Previous year" })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Year" }), { target: { value: "9999" } });
  expect(screen.getByRole("button", { name: "Next year" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "This month" }));
  const today = new Date();
  expect(trigger).toHaveTextContent(new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" }).format(today));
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
  chooseMonth("Budget month", "2026-01");
  expect(screen.getByRole("progressbar", { name: "Groceries target progress" })).toHaveAttribute("value", "0");
  expect(screen.getByRole("progressbar", { name: "Savings target progress" })).toHaveAttribute("value", "5000");
  expect(screen.getByText(/-₱20.00 available of ₱100.00 monthly target/)).toBeInTheDocument();
});

test("saves a category warning threshold and covers overspending from carried-over funds", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 75 },
    { id: "save", name: "Savings", group_id: "general", description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 75 },
  ];
  rows.budget_assignments = [{ category_id: "save", month: "2025-12-01", amount: 5000 }];
  rows.budget_transactions = [{ id: "expense", kind: "expense", category_id: "food", account_id: "bank", destination_account_id: null, date: "2026-01-15", amount: 2000, description: "Food" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  chooseMonth("Budget month", "2026-01");
  expect(screen.getByRole("progressbar", { name: "Groceries spending progress" })).toHaveAttribute("aria-valuetext", "Overspent with no budget");
  fireEvent.click(screen.getByRole("button", { name: "Cover Groceries overspending" }));
  expect(screen.getByText("Overspent by ₱20.00.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Spending warning threshold (%)"), { target: { value: "90" } });
  fireEvent.click(screen.getByRole("button", { name: "Save category details" }));
  await waitFor(() => expect(rows.budget_categories[0].warning_threshold).toBe(90));
  fireEvent.change(screen.getByLabelText("Cover from category"), { target: { value: "save" } });
  fireEvent.click(screen.getByRole("button", { name: "Cover from another category" }));
  await waitFor(() => expect(rows.budget_assignments).toEqual(expect.arrayContaining([
    expect.objectContaining({ category_id: "food", month: "2026-01-01", amount: 2000 }),
    expect.objectContaining({ category_id: "save", month: "2026-01-01", amount: -2000 }),
  ])));
  await waitFor(() => expect(screen.queryByText("Overspent by ₱20.00.")).not.toBeInTheDocument());
  expect(screen.getByLabelText("Set this month’s assignment (PHP)")).toHaveValue("20.00");
});

test("shows the configured warning state and leaves assignments unchanged if covering fails", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [
    { id: "food", name: "Groceries", group_id: "general", description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 80 },
    { id: "save", name: "Savings", group_id: "general", description: "", notes: "", target_amount: null, target_period: null },
    { id: "empty", name: "Empty", group_id: "general", description: "", notes: "", target_amount: null, target_period: null },
  ];
  rows.budget_assignments = [
    { category_id: "food", month: "2026-01-01", amount: 10000 },
    { category_id: "save", month: "2026-01-01", amount: 5000 },
  ];
  rows.budget_transactions = [{ id: "expense", kind: "expense", category_id: "food", account_id: "bank", destination_account_id: null, date: "2026-01-15", amount: 8000, description: "Food" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  chooseMonth("Budget month", "2026-01");
  expect(screen.getByRole("progressbar", { name: "Groceries spending progress" })).toHaveAttribute("aria-valuetext", "80% spent");
  expect(screen.getByText(/Nearing budget/)).toBeInTheDocument();
  rows.budget_transactions[0].amount = 12000;
  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
  fireEvent.click(screen.getByRole("button", { name: "Set amount" }));
  await screen.findByRole("button", { name: "Cover Groceries overspending" });
  expect(within(screen.getByLabelText("Cover from category")).queryByRole("option", { name: "Empty" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Cover from category"), { target: { value: "save" } });
  nextError = "Cover failed";
  fireEvent.click(screen.getByRole("button", { name: "Cover from another category" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Cover failed");
  expect(rows.budget_assignments).toEqual(expect.arrayContaining([
    expect.objectContaining({ category_id: "food", amount: 10000 }),
    expect.objectContaining({ category_id: "save", amount: 5000 }),
  ]));
});

test("denies users outside the allowlist", async () => {
  allowed = false;
  render(<BudgetPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("not authorized");
  expect(screen.queryByText("Categories")).not.toBeInTheDocument();
});

test("saves transactions without descriptions and labels them by type", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "reserve", name: "Reserve" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general", description: "", notes: "", target_amount: null, target_period: null }];
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));

  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  expect(screen.getByLabelText("Description (optional)")).not.toBeRequired();
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "food" } });
  fireEvent.change(screen.getByLabelText("Payee"), { target: { value: "Market" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "   " } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await screen.findByRole("button", { name: "Delete Expense" });
  expect(rows.budget_transactions[0]).toMatchObject({ kind: "expense", description: "", payee: "Market" });
  expect(screen.getByText(/To Market/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "income" } });
  fireEvent.change(screen.getByLabelText("Received from"), { target: { value: "Employer" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "20" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await screen.findByRole("button", { name: "Delete Income" });
  expect(rows.budget_transactions[1]).toMatchObject({ kind: "income", description: "" });

  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  fireEvent.change(screen.getByLabelText("Destination account"), { target: { value: "reserve" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "5" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await screen.findByRole("button", { name: "Delete Transfer" });
  expect(rows.budget_transactions[2]).toMatchObject({ kind: "transfer", description: "" });

  fireEvent.click(screen.getByRole("button", { name: "dashboard" }));
  for (const title of ["Expense", "Income", "Transfer"]) {
    expect(screen.getByText(title, { selector: "strong" })).toBeInTheDocument();
  }
});

test("tracks a loan, editable estimate, funding and categorized principal payment", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  rows.budget_categories = [{ id: "debt", name: "Loan principal", group_id: "general", description: "", notes: "", target_amount: null, target_period: null }];
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Loan" } });
  fireEvent.change(screen.getByLabelText("Account type"), { target: { value: "loan" } });
  fireEvent.change(screen.getByLabelText("Initial amount owed (PHP)"), { target: { value: "1000" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }));
  await screen.findByRole("button", { name: "View Loan" });
  expect(rows.budget_transactions[0]).toMatchObject({ kind: "adjustment", adjustment_direction: "decrease", amount: 100000 });
  fireEvent.click(screen.getByRole("button", { name: "View Loan" }));
  expect(screen.getAllByText(/₱1,000\.00 owed/).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText("Annual rate (%)"), { target: { value: "0" } });
  fireEvent.change(screen.getByLabelText("Term (months)"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("First due date"), { target: { value: "2027-01-31" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate estimate" }));
  expect(screen.getByLabelText("Due date 2")).toHaveValue("2027-02-28");
  fireEvent.change(screen.getByLabelText("Payment 1 (PHP)"), { target: { value: "400" } });
  expect(screen.getByText(/leaves ₱100\.00 unpaid/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save estimate" }));
  await waitFor(() => expect(rows.budget_loan_schedules).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "View Loan" }));
  expect(screen.getByLabelText("Payment 1 (PHP)")).toHaveValue("400.00");

  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  fireEvent.change(screen.getByLabelText("Destination account"), { target: { value: "bank" } });
  fireEvent.change(screen.getByLabelText("Transfer purpose"), { target: { value: "loan_disbursement" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "100" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(2));
  expect(rows.budget_transactions[1]).toMatchObject({ budget_effect: "loan_disbursement", category_id: null });
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  fireEvent.change(screen.getByLabelText("Destination account"), { target: { value: rows.budget_accounts.find(account => account.name === "Loan")!.id } });
  fireEvent.change(screen.getByLabelText("Transfer purpose"), { target: { value: "loan_repayment" } });
  fireEvent.change(screen.getByLabelText("Principal payment category"), { target: { value: "debt" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "50" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(3));
  expect(rows.budget_transactions[2]).toMatchObject({ budget_effect: "loan_repayment", category_id: "debt" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  expect(screen.getByText("₱100.00")).toBeInTheDocument();
  expect(screen.getByText("Overspent")).toBeInTheDocument();
});

test("reclassifies an account without rewriting history and reconciles debt as an adjustment", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Card", type: "other" }];
  rows.budget_transactions = [{ id: "old", account_id: "bank", kind: "income", amount: 10000, description: "Old income", date: "2026-01-01", category_id: null, destination_account_id: null }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Card" }));
  fireEvent.click(screen.getByRole("button", { name: "Change type" }));
  fireEvent.change(screen.getByLabelText("New account type"), { target: { value: "credit_card" } });
  fireEvent.click(screen.getByRole("button", { name: "Save type" }));
  await screen.findByText(/Existing transactions remain unchanged/);
  expect(rows.budget_transactions[0]).toMatchObject({ kind: "income", amount: 10000 });
  expect(screen.getAllByText(/₱100\.00 credit/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: "Reconcile Card" }));
  fireEvent.change(screen.getByLabelText("Actual amount owed (PHP)"), { target: { value: "50" } });
  expect(screen.queryByLabelText("Adjustment category")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save adjustment" }));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(2));
  expect(rows.budget_transactions[1]).toMatchObject({ kind: "adjustment", adjustment_direction: "decrease", amount: 15000, category_id: null });
  expect(screen.getAllByText(/₱50\.00 owed/).length).toBeGreaterThan(0);
});

test("requires a non-blank payee or income source", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general", description: "", notes: "", target_amount: null, target_period: null }];
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "food" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "10" } });
  const form = screen.getByRole("dialog").querySelector("form")!;
  const payee = screen.getByLabelText("Payee");
  expect(payee).toBeRequired();
  expect(payee).toBeInvalid();
  fireEvent.submit(form);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a payee.");
  fireEvent.change(payee, { target: { value: "  " } });
  fireEvent.submit(form);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a payee.");

  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "income" } });
  const incomeSource = screen.getByLabelText("Received from");
  expect(incomeSource).toBeRequired();
  fireEvent.change(incomeSource, { target: { value: "" } });
  expect(incomeSource).toBeInvalid();
  fireEvent.submit(form);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter who the money was received from.");
  fireEvent.change(incomeSource, { target: { value: "  " } });
  fireEvent.submit(form);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter who the money was received from.");
  expect(rows.budget_transactions).toHaveLength(0);
});

test("keeps a failed transaction draft but discards it on cancel or Escape", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByRole("button", { name: "dashboard" })).toHaveAttribute("aria-current", "page");
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  const trigger = screen.getByRole("button", { name: "Add transaction" });
  fireEvent.click(trigger);
  expect(screen.getByLabelText("Source account")).toHaveFocus();
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "income" } });
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "Draft" } });
  fireEvent.change(screen.getByLabelText("Received from"), { target: { value: "Client" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "20" } });
  nextError = "Unable to save";
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("Unable to save");
  expect(screen.getByLabelText("Description (optional)")).toHaveValue("Draft");
  expect(screen.getByLabelText("Received from")).toHaveValue("Client");
  expect(screen.getByLabelText("Amount (PHP)")).toHaveValue("20");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  expect(screen.getByLabelText("Description (optional)")).toHaveValue("");
  expect(screen.getByLabelText("Payee")).toHaveValue("");
  expect(screen.getByLabelText("Amount (PHP)")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "Another draft" } });
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  expect(screen.getByLabelText("Description (optional)")).toHaveValue("");
});

test("requires a different destination account for transfers", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  const trigger = screen.getByRole("button", { name: "Add transaction" });
  fireEvent.click(trigger);
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  expect(screen.getByText("Add another account before making a transfer.")).toBeInTheDocument();
  expect(screen.getByLabelText("Destination account")).toBeDisabled();
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" })).toBeDisabled();
});

test("rejects a transfer to the selected source account", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "reserve", name: "Reserve" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  const destination = screen.getByLabelText("Destination account") as HTMLSelectElement;
  const invalidOption = document.createElement("option");
  invalidOption.value = "bank";
  invalidOption.textContent = "Bank";
  destination.appendChild(invalidOption);
  fireEvent.change(destination, { target: { value: "bank" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "Invalid transfer" } });
  fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
  expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent("valid category or destination");
  expect(rows.budget_transactions).toHaveLength(0);
});

test("prevents dismissing the transaction modal while saving", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  let release = () => {};
  holdTransactionInsert = new Promise(resolve => { release = resolve; });
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  const trigger = screen.getByRole("button", { name: "Add transaction" });
  fireEvent.click(trigger);
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "income" } });
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "Saving" } });
  fireEvent.change(screen.getByLabelText("Received from"), { target: { value: "Client" } });
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Add transaction" }));
  expect(within(dialog).getByRole("button", { name: "Adding…" })).toBeDisabled();
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(within(dialog).getByRole("button", { name: "Close dialog" })).toBeDisabled();
  fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
  expect(dialog).toBeVisible();
  release();
  await screen.findByText("Saving", { selector: "p" });
  expect(rows.budget_transactions[0].payee).toBe("Client");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() => expect(trigger).toHaveFocus());
});

test("groups categories and persists their details and flexible targets", async () => {
  const { unmount } = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.click(screen.getByRole("button", { name: "Add a category group" }));
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Essentials" } });
  fireEvent.click(screen.getByRole("button", { name: "Add group" }));
  await screen.findByText("Essentials", { selector: "span" });

  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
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
  await waitFor(() => expect(screen.getByRole("button", { name: "budget" })).toHaveAttribute("aria-current", "page"));
  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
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
  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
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
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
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
  expect(screen.getAllByText("-₱10.00").length).toBeGreaterThan(0);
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
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Reconcile Bank" }));
  fireEvent.change(screen.getByLabelText("Actual balance (PHP)"), { target: { value: "100" } });
  rows.budget_transactions.push({ id: "external", user_id: "owner", account_id: "bank", destination_account_id: null, category_id: null, date: "2026-01-01", kind: "income", amount: 2000, description: "External" });
  fireEvent.click(screen.getByRole("button", { name: "Save adjustment" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("account balance changed");
  expect(rows.budget_transactions).toHaveLength(1);
  expect(screen.getByText("+₱80.00")).toBeInTheDocument();
});

test("creates accounts with optional positive or categorized negative opening balances", async () => {
  rows.budget_category_groups = [{ id: "general", name: "General" }];
  rows.budget_categories = [{ id: "food", name: "Groceries", group_id: "general" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  const name = screen.getByLabelText("Account name");
  const balance = screen.getByLabelText("Initial balance (PHP)");
  fireEvent.change(name, { target: { value: "Cash" } });
  fireEvent.change(balance, { target: { value: "1.234" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }));
  expect(screen.getByRole("alert")).toHaveTextContent("valid opening balance");
  expect(rows.budget_accounts).toHaveLength(0);

  fireEvent.change(balance, { target: { value: "100.25" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }));
  await screen.findByRole("button", { name: "View Cash" });
  expect(screen.queryByText("Tracked balance")).not.toBeInTheDocument();
  expect(rows.budget_transactions[0]).toMatchObject({ account_id: rows.budget_accounts[0].id, kind: "income", amount: 10025, category_id: null, description: "Opening balance" });

  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  fireEvent.change(name, { target: { value: "Debt" } });
  fireEvent.change(balance, { target: { value: "-10.50" } });
  fireEvent.change(screen.getByLabelText("Opening balance category"), { target: { value: "food" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }));
  await screen.findByRole("button", { name: "View Debt" });
  expect(rows.budget_transactions[1]).toMatchObject({ account_id: rows.budget_accounts[1].id, kind: "expense", amount: 1050, category_id: "food" });

  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  fireEvent.change(name, { target: { value: "Empty" } });
  fireEvent.change(balance, { target: { value: "0" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }));
  await screen.findByRole("button", { name: "View Empty" });
  expect(rows.budget_transactions).toHaveLength(2);
});

test("preserves the account creation draft after a failed opening balance transaction", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Cash" } });
  fireEvent.change(screen.getByLabelText("Initial balance (PHP)"), { target: { value: "10" } });
  nextError = "Could not create account";
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not create account");
  expect(screen.getByLabelText("Account name")).toHaveValue("Cash");
  expect(screen.getByLabelText("Initial balance (PHP)")).toHaveValue("10");
  expect(rows.budget_accounts).toHaveLength(0);
  expect(rows.budget_transactions).toHaveLength(0);
});

test("opens and dismisses account creation as a modal", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  const trigger = screen.getByRole("button", { name: "Add account" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Add an account" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(screen.getByLabelText("Account name")).toHaveFocus();
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Draft" } });
  fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  expect(screen.getByLabelText("Account name")).toHaveValue("");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test("shows account details only after selection and does not select another account on deletion", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "reserve", name: "Reserve" }];
  const confirm = jest.spyOn(window, "confirm").mockReturnValue(true);
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  const details = screen.getByRole("complementary", { name: "Account details" });
  expect(within(details).getByText(/Select an account/)).toBeInTheDocument();
  expect(within(details).queryByText("Tracked balance")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "View Bank" })).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  expect(within(details).getByRole("heading", { name: "Bank" })).toBeInTheDocument();
  fireEvent.click(within(details).getByRole("button", { name: "Delete account" }));
  await screen.findByText(/Select an account/);
  expect(screen.getByRole("button", { name: "View Reserve" })).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(screen.getByRole("button", { name: "View Reserve" }));
  expect(within(details).getByRole("heading", { name: "Reserve" })).toBeInTheDocument();
  confirm.mockRestore();
});

test("shows account-relative transfers and blocks deleting either referenced account", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "reserve", name: "Reserve" }];
  rows.budget_transactions = [{ id: "move", account_id: "bank", destination_account_id: "reserve", category_id: null, date: "2026-01-03", kind: "transfer", amount: 1000, description: "Move" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  let details = screen.getByRole("complementary", { name: "Account details" });
  expect(within(details).getByText(/Transfer to Reserve/)).toBeInTheDocument();
  expect(within(details).getByText("−₱10.00")).toBeInTheDocument();
  fireEvent.click(within(details).getByRole("button", { name: "Delete account" }));
  expect(screen.getByRole("alert")).toHaveTextContent("has transactions");
  fireEvent.click(screen.getByRole("button", { name: "View Reserve" }));
  expect(screen.getByRole("button", { name: "View Reserve" })).toHaveAttribute("aria-pressed", "true");
  details = screen.getByRole("complementary", { name: "Account details" });
  expect(within(details).getByText(/Transfer from Bank/)).toBeInTheDocument();
  expect(within(details).getByText("+₱10.00")).toBeInTheDocument();
  fireEvent.click(within(details).getByRole("button", { name: "Delete account" }));
  expect(screen.getByRole("alert")).toHaveTextContent("has transactions");
  expect(rows.budget_accounts).toHaveLength(2);
});

test("deletes transfers from either account and updates both balances", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "reserve", name: "Reserve" }];
  rows.budget_transactions = [
    { id: "outgoing", account_id: "bank", destination_account_id: "reserve", category_id: null, date: "2026-01-03", kind: "transfer", amount: 1000, description: "First transfer" },
    { id: "incoming", account_id: "reserve", destination_account_id: "bank", category_id: null, date: "2026-01-04", kind: "transfer", amount: 3000, description: "Second transfer" },
  ];
  const confirm = jest.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete First transfer" }));
  expect(rows.budget_transactions).toHaveLength(2);
  expect(confirm).toHaveBeenLastCalledWith("Delete this transfer from both accounts?");
  nextDeleteError = { message: "Delete failed", code: "error" };
  fireEvent.click(screen.getByRole("button", { name: "Delete First transfer" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Delete failed");
  expect(rows.budget_transactions).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Delete First transfer" }));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(1));
  expect(screen.getByRole("button", { name: "View Bank" })).toHaveTextContent("₱30.00");
  expect(screen.getByRole("button", { name: "View Reserve" })).toHaveTextContent("-₱30.00");
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete Second transfer" }));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(0));
  expect(screen.getByRole("button", { name: "View Bank" })).toHaveTextContent("₱0.00");
  expect(screen.getByRole("button", { name: "View Reserve" })).toHaveTextContent("₱0.00");
  confirm.mockRestore();
});

test("renames and deletes an unreferenced account only after confirmation", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  const confirm = jest.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Rename account" }));
  fireEvent.change(screen.getByLabelText("New account name"), { target: { value: "  Main  " } });
  fireEvent.click(screen.getByRole("button", { name: "Save name" }));
  await screen.findByRole("heading", { name: "Main" });
  expect(rows.budget_accounts[0].name).toBe("Main");
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
  expect(rows.budget_accounts).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
  await waitFor(() => expect(rows.budget_accounts).toHaveLength(0));
  expect(await screen.findByText(/Add your first account/)).toBeInTheDocument();
  confirm.mockRestore();
});

test("reports a transaction added concurrently when deleting an account", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  const confirm = jest.spyOn(window, "confirm").mockReturnValue(true);
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  nextDeleteError = { code: "23503", message: "foreign key violation" };
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("has transactions");
  expect(rows.budget_accounts).toHaveLength(1);
  confirm.mockRestore();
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
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Bank" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Database unavailable");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close dialog" }));
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByLabelText("Password");
});

test("shows loading skeletons until budget access is resolved", async () => {
  let resolveAccess!: (value: { data: boolean; error: null }) => void;
  mockClient.rpc.mockImplementationOnce(() => new Promise(resolve => { resolveAccess = resolve; }));
  render(<BudgetPage />);
  await waitFor(() => expect(resolveAccess).toBeDefined());
  expect(screen.getByRole("status", { name: "Loading budget" })).toBeInTheDocument();
  expect(screen.queryByText(/Your budget is unavailable/)).not.toBeInTheDocument();
  resolveAccess({ data: true, error: null });
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.queryByRole("status", { name: "Loading budget" })).not.toBeInTheDocument();
});

test("shows accessible monthly trends, category insights and month-end net worth", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  rows.budget_categories = [{ id: "food", name: "Dining out" }, { id: "new", name: "New category" }];
  rows.budget_transactions = [
    { id: "1", account_id: "bank", destination_account_id: null, category_id: null, date: "2025-12-01", kind: "income", amount: 10000, description: "Pay" },
    { id: "2", account_id: "bank", destination_account_id: null, category_id: "food", date: "2025-12-02", kind: "expense", amount: 1000, description: "Food" },
    { id: "3", account_id: "bank", destination_account_id: null, category_id: null, date: "2026-01-01", kind: "income", amount: 12000, description: "Pay" },
    { id: "4", account_id: "bank", destination_account_id: null, category_id: "food", date: "2026-01-02", kind: "expense", amount: 1320, description: "Food" },
    { id: "5", account_id: "bank", destination_account_id: null, category_id: "new", date: "2026-01-03", kind: "expense", amount: 100, description: "New" },
    { id: "6", account_id: "bank", destination_account_id: null, category_id: null, date: "2026-02-01", kind: "income", amount: 50000, description: "Future" },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  chooseMonth("Dashboard month", "2026-01");
  expect(within(screen.getByText("Monthly income", { selector: "dt" }).parentElement!).getByText("▲ Increased 20.0% vs previous month")).toBeInTheDocument();
  expect(within(screen.getByText("Monthly expense", { selector: "dt" }).parentElement!).getByText("▲ Increased 42.0% vs previous month")).toHaveClass("text-red-800");
  expect(within(screen.getByText("Savings rate", { selector: "dt" }).parentElement!).getByText(/▼ Decreased/)).toBeInTheDocument();
  expect(screen.getByText("Dining out is 32% higher than last month.")).toBeInTheDocument();
  expect(screen.queryByText(/New category is/)).not.toBeInTheDocument();
  const history = within(screen.getByRole("figure", { name: "Net worth by month" }));
  expect(history.getByText("₱195.80")).toBeInTheDocument();
  expect(within(screen.getByText("Net worth", { selector: "dt" }).parentElement!).getByText("₱195.80")).toBeInTheDocument();
  chooseMonth("Dashboard month", "2025-12");
  expect(screen.queryByRole("heading", { name: "Insights" })).not.toBeInTheDocument();
  expect(within(screen.getByText("Monthly income", { selector: "dt" }).parentElement!).getByText("Not enough data to compare")).toBeInTheDocument();
});

test("shows monthly cashflow and opens transaction entry from the dashboard", async () => {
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
  chooseMonth("Dashboard month", "2026-02");
  expect(screen.getByText("₱15.00", { selector: "dd" })).toBeInTheDocument();
  expect(screen.getByText("-₱60.00", { selector: "dd" })).toBeInTheDocument();
  expect(screen.getByText("₱40.00")).toBeInTheDocument();
  expect(within(screen.getByText("Travel", { selector: "li span" }).closest("li")!).getByText("₱20.00")).toBeInTheDocument();
  expect(screen.queryByText("Salary")).not.toBeInTheDocument();
  expect(screen.getByText("Transfer")).toBeInTheDocument();
  chooseMonth("Dashboard month", "2026-01");
  expect(within(screen.getByRole("figure", { name: "Cashflow by month" })).getByText("₱100.00")).toBeInTheDocument();
  expect(screen.getAllByText("₱75.00", { selector: "dd" })).toHaveLength(2);
  const trigger = screen.getByRole("button", { name: "Add transaction" });
  fireEvent.click(trigger);
  expect(screen.getByLabelText("Source account")).toHaveValue("bank");
  expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(trigger).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "dashboard" }));
  fireEvent.click(screen.getByRole("button", { name: "View accounts" }));
  expect(screen.getByText(/Select an account to see/)).toBeInTheDocument();
  expect(screen.queryByText("Tracked balance")).not.toBeInTheDocument();
});

test("saves dashboard transactions to the chosen account and refreshes the view", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "dollar", name: "Dollar", currency_code: "USD" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  const trigger = screen.getByRole("button", { name: "Add transaction" });
  fireEvent.click(trigger);
  fireEvent.change(screen.getByLabelText("Source account"), { target: { value: "dollar" } });
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "income" } });
  fireEvent.change(screen.getByLabelText("Received from"), { target: { value: "Client" } });
  fireEvent.change(screen.getByLabelText("Amount (USD)"), { target: { value: "12.34" } });
  fireEvent.change(screen.getByLabelText("Description (optional)"), { target: { value: "Dashboard income" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await screen.findByText("Dashboard income");
  expect(rows.budget_transactions[0]).toMatchObject({ account_id: "dollar", amount: 1234, kind: "income" });
  await waitFor(() => expect(trigger).toHaveFocus());
});

test("preselects the account from details and resets transfer destination when the source changes", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }, { id: "loan", name: "Loan", type: "loan" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Loan" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  expect(screen.getByLabelText("Source account")).toHaveValue("loan");
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  fireEvent.change(screen.getByLabelText("Destination account"), { target: { value: "bank" } });
  fireEvent.change(screen.getByLabelText("Transfer purpose"), { target: { value: "loan_disbursement" } });
  fireEvent.change(screen.getByLabelText("Source account"), { target: { value: "bank" } });
  expect(screen.getByLabelText("Destination account")).toHaveValue("");
  expect(screen.queryByLabelText("Transfer purpose")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Destination account"), { target: { value: "loan" } });
  expect(screen.getByLabelText("Transfer purpose")).toHaveValue("none");
  fireEvent.change(screen.getByLabelText("Amount (PHP)"), { target: { value: "10" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  await waitFor(() => expect(rows.budget_transactions).toHaveLength(1));
  expect(rows.budget_transactions[0]).toMatchObject({ account_id: "bank", destination_account_id: "loan", budget_effect: "none" });
});

test("offers account creation before recording a transaction when no accounts exist", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  const trigger = screen.getByRole("button", { name: "Add transaction" });
  fireEvent.click(trigger);
  expect(screen.getByText("Add an account before recording a transaction.")).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add account" }));
  expect(screen.getByRole("dialog", { name: "Add an account" })).toBeVisible();
  expect(screen.getByLabelText("Account name")).toHaveFocus();
});

test("opens transaction entry from the transaction list and restores focus on Escape", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "transactions" }));
  const trigger = screen.getByRole("button", { name: "Add transaction" });
  fireEvent.click(trigger);
  expect(screen.getByLabelText("Source account")).toHaveFocus();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
  expect(trigger).toHaveFocus();
});

test("mobile Reflect keeps report filters, details, and data tables usable", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  rows.budget_categories = [{ id: "food", name: "Groceries" }];
  rows.budget_transactions = [
    { id: "expense", account_id: "bank", date: "2026-01-02", kind: "expense", category_id: "food", amount: 2500, payee: "Market", description: "Groceries" },
  ];
  render(<BudgetApp redesign />);
  const nav = await screen.findByRole("navigation", { name: "Budget mobile navigation" });
  fireEvent.click(within(nav).getByRole("button", { name: "Mobile Reflect" }));
  expect(document.querySelector(".budget-mobile-view-reports")).toBeInTheDocument();
  expect(document.querySelector(".budget-mobile-appbar")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Reports" })).toHaveClass("sr-only", "md:not-sr-only");
  fireEvent.click(screen.getByText("How reports are calculated"));
  expect(screen.getByText(/Existing entries without known historical rates/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Date range"), { target: { value: "custom" } });
  fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-01-01" } });
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: "2026-01-31" } });
  const figure = screen.getByRole("figure", { name: "Top payees by expense" });
  fireEvent.click(within(figure).getByText("View data table"));
  expect(within(figure).getByRole("table", { name: "Top payees by expense" })).toHaveTextContent("Market");
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: "2025-12-31" } });
  expect(screen.getByRole("alert")).toHaveTextContent("Choose a valid start date");
});

test("shows selectable reports with accessible tables and transfer-free cashflow", async () => {
  rows.budget_accounts = [
    { id: "bank", name: "Bank", type: "checking" },
    { id: "reserve", name: "Reserve", type: "savings" },
  ];
  rows.budget_categories = [{ id: "food", name: "Groceries" }];
  rows.budget_transactions = [
    { id: "1", account_id: "bank", date: "2026-01-01", kind: "income", amount: 10000, description: "Salary" },
    { id: "2", account_id: "bank", date: "2026-01-02", kind: "expense", category_id: "food", amount: 2500, payee: "Market", description: "Groceries" },
    { id: "3", account_id: "bank", destination_account_id: "reserve", date: "2026-01-03", kind: "transfer", amount: 1000, payee: "Transfer only", description: "Transfer" },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "reports" }));
  expect(screen.getByRole("heading", { name: "Reports" })).toBeInTheDocument();
  const calculationDetails = screen.getByText("How reports are calculated").closest("details");
  expect(calculationDetails).not.toHaveAttribute("open");
  fireEvent.click(screen.getByText("How reports are calculated"));
  expect(calculationDetails).toHaveAttribute("open");
  expect(within(calculationDetails!).getByText(/Existing entries without known historical rates/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Date range"), { target: { value: "custom" } });
  fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-01-01" } });
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: "2026-01-31" } });
  screen.getAllByText("View data table").forEach(summary => fireEvent.click(summary));

  const cashflow = screen.getByRole("table", { name: "Monthly income, expenses, and cashflow" });
  expect(within(cashflow).getByRole("row", { name: /Jan 2026/ })).toHaveTextContent("₱100.00");
  expect(within(cashflow).getByRole("row", { name: /Jan 2026/ })).toHaveTextContent("₱25.00");
  expect(within(cashflow).getByRole("row", { name: /Jan 2026/ })).toHaveTextContent("₱75.00");
  expect(screen.getByRole("table", { name: "Monthly spending by category" })).toHaveTextContent("Groceries");
  expect(screen.getByRole("table", { name: "Top payees by expense" })).toHaveTextContent("Market");
  expect(screen.getByRole("table", { name: "Month-end net worth by account type" })).toHaveTextContent("Checking account");
  expect(screen.queryByText("Transfer only")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Print or save report as PDF" })).toBeInTheDocument();
});

test("explains dashboard empty states", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByText("No expenses in this month.")).toBeInTheDocument();
  expect(screen.getByText("No income or expenses in these six months.")).toBeInTheDocument();
  expect(screen.getByText("No transactions yet. Add one to get started.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  expect(screen.getByText("Add an account before recording a transaction.")).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Add your first account" }));
  expect(screen.getByRole("dialog", { name: "Add an account" })).toBeVisible();
});

test("shows and persists the welcome checklist dismissal", async () => {
  const page = render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByRole("heading", { name: "Welcome! Let’s get your budget started." })).toBeInTheDocument();
  const checklist = screen.getByRole("region", { name: "Welcome! Let’s get your budget started." });
  expect(within(checklist).getAllByRole("button", { name: "Start" })).toHaveLength(4);
  fireEvent.click(within(checklist).getByRole("button", { name: "Dismiss checklist" }));
  expect(window.localStorage.getItem("budget-onboarding-dismissed-owner")).toBe("true");
  page.unmount();
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.queryByRole("heading", { name: "Welcome! Let’s get your budget started." })).not.toBeInTheDocument();
});

test("applies the starter category template and allows its categories to be edited", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply Needs / Wants / Savings template" }));
  await screen.findByText("Needs");
  const needs = rows.budget_category_groups.find(group => group.name === "Needs");
  const groceries = rows.budget_categories.find(category => category.name === "Groceries");
  expect(needs).toBeDefined();
  expect(groceries?.group_id).toBe(needs?.id);
  expect(rows.budget_category_groups.map(group => group.name)).toEqual(expect.arrayContaining(["Needs", "Wants", "Savings"]));
  expect(screen.getByRole("button", { name: "Starter template applied" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Category details: Groceries" }));
  fireEvent.change(screen.getByLabelText("Category name"), { target: { value: "Market" } });
  fireEvent.click(screen.getByRole("button", { name: "Save category details" }));
  await waitFor(() => expect(rows.budget_categories.find(category => category.id === groceries?.id)?.name).toBe("Market"));
});

test("explains Ready to assign through a keyboard-accessible tooltip", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "budget" }));
  const helpButton = screen.getByRole("button", { name: "About Ready to assign" });
  expect(helpButton).toHaveAttribute("aria-describedby", "ready-to-assign-help");
  expect(document.getElementById("ready-to-assign-help")).toHaveTextContent("A negative balance means you assigned more than you have.");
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
  chooseMonth("Dashboard month", "2026-01");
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
  chooseMonth("Dashboard month", "2026-02");
  const february = within(comparison).getByRole("rowheader", { name: "Feb 2026" }).closest("tr")!;
  expect(within(february).getByText("-₱50.00")).toBeInTheDocument();
  expect(bars()).toHaveLength(3);
  expect(slices()).toHaveLength(1);
  expect(within(categories).getByText("100%")).toBeInTheDocument();
  expect(within(categories).queryByText("Travel")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Dashboard month / }));
  fireEvent.change(screen.getByRole("textbox", { name: "Year" }), { target: { value: "" } });
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a year from 1 to 9999");
  expect(screen.getByRole("button", { name: /^Dashboard month / })).toHaveTextContent("February 2026");
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Year" }), { key: "Escape" });
  chooseMonth("Dashboard month", "2026-03");
  expect(comparison.querySelector("svg")).toBeInTheDocument();
  expect(categories.querySelector("svg")).not.toBeInTheDocument();
  chooseMonth("Dashboard month", "2026-08");
  expect(comparison.querySelector("svg")).not.toBeInTheDocument();
  expect(within(comparison).getByText("No income or expenses in these six months.")).toBeInTheDocument();
});

test("creates, edits, archives, and lists savings goals linked to a category", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "goals" }));
  fireEvent.click(screen.getByRole("button", { name: "Add a goal" }));
  fireEvent.change(screen.getByLabelText("Goal name"), { target: { value: "Vacation" } });
  fireEvent.change(screen.getByLabelText("Target amount (PHP)"), { target: { value: "5000" } });
  fireEvent.change(screen.getByLabelText("Deadline"), { target: { value: "2027-12-31" } });
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: rows.budget_categories[0].id } });
  fireEvent.click(screen.getByRole("button", { name: "Create goal" }));
  await screen.findByRole("button", { name: "Edit Vacation" });
  expect(rows.budget_savings_goals[0]).toMatchObject({
    name: "Vacation", target_amount: 500000, deadline: "2027-12-31",
    category_id: rows.budget_categories[0].id, account_id: null,
  });
  expect(screen.getByRole("button", { name: "Archive Vacation" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Edit Vacation" }));
  fireEvent.change(screen.getByLabelText("Goal name"), { target: { value: "Summer trip" } });
  fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
  await screen.findByRole("button", { name: "Edit Summer trip" });
  expect(rows.budget_savings_goals[0].name).toBe("Summer trip");

  jest.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Archive Summer trip" }));
  await screen.findByText("Archived goals (1)");
  expect(rows.budget_savings_goals[0].archived_at).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "dashboard" }));
  expect(screen.getByText(/No active goals yet/)).toBeInTheDocument();
});

test("shows account-linked goal progress and a completion celebration on the dashboard", async () => {
  rows.budget_accounts = [{ id: "reserve", name: "Emergency savings", type: "savings" }];
  rows.budget_transactions = [{ id: "deposit", account_id: "reserve", kind: "income", amount: 60000, description: "Deposit", date: "2026-01-01" }];
  rows.budget_savings_goals = [{
    id: "emergency-goal", name: "Emergency fund", target_amount: 50000, deadline: "2027-12-31",
    category_id: null, account_id: "reserve", archived_at: null, created_at: "2026-01-01T00:00:00Z",
  }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(screen.getByRole("progressbar", { name: "Emergency fund progress" })).toHaveAttribute("aria-valuenow", "100");
  expect(screen.getByText("🎉 Goal reached")).toBeInTheDocument();
});

test("warns before deleting an account linked to a savings goal", async () => {
  rows.budget_accounts = [{ id: "reserve", name: "Emergency savings", type: "savings" }];
  rows.budget_savings_goals = [{
    id: "emergency-goal", name: "Emergency fund", target_amount: 50000, deadline: "2027-12-31",
    category_id: null, account_id: "reserve", archived_at: null, created_at: "2026-01-01T00:00:00Z",
  }];
  const confirm = jest.spyOn(window, "confirm").mockReturnValue(false);
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Emergency savings" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("delete 1 linked savings goal"));
  expect(rows.budget_savings_goals).toHaveLength(1);
  confirm.mockRestore();
});

test("saves locale and week preferences without reinterpreting existing amounts", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  rows.budget_transactions = [{ id: "income", account_id: "bank", kind: "income", amount: 123456, description: "Pay", date: "2026-01-01" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  expect(screen.getByLabelText("Default currency")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Number and date format"), { target: { value: "en-US" } });
  fireEvent.change(screen.getByLabelText("First day of week"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await screen.findByText("Settings saved.");
  expect(rows.budget_preferences[0]).toMatchObject({
    default_currency: "PHP", locale: "en-US", first_day_of_week: 0,
  });
});

test("allows choosing a default currency before currency-denominated data exists", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  fireEvent.change(screen.getByLabelText("Default currency"), { target: { value: "USD" } });
  await screen.findByText("Default currency saved.");
  expect(rows.budget_preferences[0]).toMatchObject({ default_currency: "USD" });
});

test("prevents changing an account currency after transactions exist", async () => {
  rows.budget_accounts = [{ id: "bank", name: "Bank", type: "checking" }];
  rows.budget_transactions = [{ id: "income", account_id: "bank", kind: "income", amount: 123456, description: "Pay", date: "2026-01-01" }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Bank" }));
  fireEvent.click(screen.getByRole("button", { name: "Currency and rate" }));
  const currencyForm = screen.getByText(/Currency cannot be changed after transactions exist\. The manual rate is used for current account valuations/).closest("form");
  expect(within(currencyForm!).getByLabelText("Account currency")).toBeDisabled();
});

test("keeps the recorded transfer receipt unchanged after the current rate changes", async () => {
  rows.budget_accounts = [
    { id: "usd", name: "Dollar account", type: "checking", currency_code: "USD", exchange_rate: 55.5 },
    { id: "php", name: "Peso account", type: "cash", currency_code: "PHP", exchange_rate: 1 },
  ];
  rows.budget_transactions = [{
    id: "transfer", account_id: "usd", destination_account_id: "php", category_id: null, date: "2026-01-15",
    kind: "transfer", description: "Move", payee: null, amount: 10000, base_amount: 555000,
    exchange_rate_snapshot: 55.5, exchange_rate_date: "2026-01-01T00:00:00Z", conversion_source: "recorded",
    destination_amount: 555000, destination_base_amount: 555000, destination_exchange_rate_snapshot: 1,
    destination_exchange_rate_date: "2026-01-01T00:00:00Z",
  }];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Peso account" }));
  expect(screen.getByText("+₱5,550.00")).toBeInTheDocument();
  expect(screen.getByText(/received at 1 PHP =/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "View Dollar account" }));
  fireEvent.click(screen.getByRole("button", { name: "Currency and rate" }));
  fireEvent.change(screen.getByLabelText("Exchange rate (1 USD = PHP)"), { target: { value: "60" } });
  fireEvent.click(screen.getByRole("button", { name: "Save currency" }));
  await screen.findByText("Current exchange rate updated. Recorded historical conversions are unchanged.");
  expect(rows.budget_accounts.find(account => account.id === "usd")?.exchange_rate).toBe(60);
  fireEvent.click(screen.getByRole("button", { name: "View Peso account" }));
  expect(screen.getByText("+₱5,550.00")).toBeInTheDocument();
});

test("rejects a transfer that rounds to zero in the destination currency", async () => {
  rows.budget_accounts = [
    { id: "usd", name: "Dollar account", type: "checking", currency_code: "USD", exchange_rate: 0.01 },
    { id: "php", name: "Peso account", type: "cash", currency_code: "PHP", exchange_rate: 1 },
  ];
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "accounts" }));
  fireEvent.click(screen.getByRole("button", { name: "View Dollar account" }));
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "transfer" } });
  fireEvent.change(screen.getByLabelText("Destination account"), { target: { value: "php" } });
  fireEvent.change(screen.getByLabelText("Amount (USD)"), { target: { value: "0.01" } });
  expect(screen.getByText(/This amount rounds to zero in the destination currency/)).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add transaction" }));
  expect(screen.getByRole("alert")).toHaveTextContent("This transfer rounds to less than one unit");
  expect(rows.budget_transactions).toHaveLength(0);
});

test("creates a foreign-currency account without changing its stored opening amount", async () => {
  render(<BudgetPage />);
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("button", { name: "Add your first account" }));
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Dollar account" } });
  fireEvent.change(screen.getByLabelText("Account currency"), { target: { value: "USD" } });
  fireEvent.change(screen.getByLabelText("Exchange rate (1 USD = PHP)"), { target: { value: "55.5" } });
  fireEvent.change(screen.getByLabelText("Initial balance (USD)"), { target: { value: "10.25" } });
  fireEvent.click(within(screen.getByRole("dialog", { name: "Add an account" })).getByRole("button", { name: "Add account" }));
  await screen.findByText("Dollar account");
  expect(mockClient.rpc).toHaveBeenCalledWith("create_budget_account", expect.objectContaining({
    account_currency: "USD", account_exchange_rate: 55.5, opening_balance: 1025,
  }));
  expect(rows.budget_accounts[0]).toMatchObject({ currency_code: "USD", exchange_rate: 55.5 });
  expect(rows.budget_transactions[0]).toMatchObject({ amount: 1025, kind: "income" });
});
