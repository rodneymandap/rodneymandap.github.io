import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import Budget from "../pages/budget";
import { centavos, budgetRpc } from "../lib/budget/client";

const mockQuery: Record<string, string> = { month: "2025-01" };
jest.mock("next/router", () => ({
  useRouter: () => ({ query: mockQuery, isReady: true }),
}));
jest.mock("../lib/budget/supabase", () => ({
  getBudgetClient: () => ({
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: jest.fn() } },
      }),
    },
  }),
}));
jest.mock("../lib/budget/client", () => ({
  ...jest.requireActual("../lib/budget/client"),
  budgetRpc: jest.fn(),
}));
const call = budgetRpc as jest.Mock;
const accounts = [
  {
    id: "wallet",
    name: "Wallet",
    kind: "Cash",
    opened: "2025-01-01",
    opening: 200000,
    balance: 150000,
  },
];
const categories = [
  {
    id: "food",
    name: "Groceries",
    assigned: 300000,
    spent: 50000,
    available: 250000,
  },
];
const transactions = [
  {
    id: "purchase",
    day: "2025-01-10",
    kind: "expense",
    account: "wallet",
    category: "food",
    amount: 50000,
  },
];

beforeEach(() => {
  delete mockQuery.account;
  call.mockReset();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  Object.defineProperty(global.crypto, "randomUUID", {
    configurable: true,
    value: () => "generated-id",
  });
});

it("opens a first account using an exact peso amount and refreshes the budget", async () => {
  call
    .mockResolvedValueOnce({
      accounts: [],
      categories: [],
      transactions: [],
      ready: 0,
    })
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({
      accounts,
      categories: [],
      transactions: [],
      ready: 200000,
    });
  render(<Budget />);
  await screen.findByRole("heading", { name: "Add your first account" });
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  const form = within(screen.getByRole("dialog"));
  fireEvent.change(form.getByLabelText("Name"), {
    target: { value: "Wallet" },
  });
  fireEvent.change(form.getByLabelText("Account type"), {
    target: { value: "Cash" },
  });
  fireEvent.change(form.getByLabelText(/Opening balance/), {
    target: { value: "2000.09" },
  });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  expect(
    await screen.findByText("Create a category, then assign money to it.")
  ).toBeInTheDocument();
  expect(call).toHaveBeenCalledWith("budget_add_account", {
    p_id: "generated-id",
    p_name: "Wallet",
    p_kind: "Cash",
    p_opening: 200009,
    p_day: "2025-01-31",
  });
});

it("shows category balances and supports moving assigned funds back to the pool", async () => {
  const snapshot = { accounts, categories, transactions, ready: 700000 };
  call.mockResolvedValue(snapshot);
  render(<Budget />);
  expect(await screen.findByText("₱2,500.00")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Move money" }));
  const form = within(screen.getByRole("dialog"));
  fireEvent.change(form.getByLabelText("Move from"), {
    target: { value: "food" },
  });
  fireEvent.change(form.getByLabelText(/Amount/), { target: { value: "200" } });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await screen.findByRole("button", { name: "Move money" });
  expect(call).toHaveBeenCalledWith("budget_allocate", {
    p_id: "generated-id",
    p_month: "2025-01-01",
    p_source: "food",
    p_target: null,
    p_amount: 20000,
  });
});

it("corrects the original register entry and retains the form on failure", async () => {
  mockQuery.account = "wallet";
  call
    .mockResolvedValueOnce({
      accounts,
      categories,
      transactions,
      ready: 700000,
    })
    .mockRejectedValueOnce(new Error("Save failed"));
  render(<Budget />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  const form = within(screen.getByRole("dialog"));
  fireEvent.change(form.getByLabelText(/Amount/), {
    target: { value: "501.01" },
  });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  expect(await form.findByRole("alert")).toHaveTextContent("Save failed");
  expect(call).toHaveBeenCalledWith("budget_save_transaction", {
    p_id: "purchase",
    p_kind: "expense",
    p_account: "wallet",
    p_destination: null,
    p_category: "food",
    p_amount: 50101,
    p_day: "2025-01-10",
  });
});

it("rejects fractional centavos", () =>
  expect(() => centavos("1.001")).toThrow());
