import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import DebtPayoffPlanner from "../components/debt-payoff-planner";
import { Account, Transaction } from "../lib/budget";

jest.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  LineChart: () => <div>Chart</div>,
  CartesianGrid: () => null, Line: () => null, Tooltip: () => null, XAxis: () => null, YAxis: () => null,
}));

const accounts: Account[] = [
  { id: "card", name: "Card", type: "credit_card" },
  { id: "loan", name: "Loan", type: "loan" },
];
const transactions: Transaction[] = accounts.map(account => ({
  id: account.id, account_id: account.id, destination_account_id: null, category_id: null, date: "2026-01-01",
  description: "", payee: null, amount: 12000, kind: "adjustment", adjustment_direction: "decrease",
}));
const props = {
  userId: "owner", accounts, transactions, currency: "PHP", locale: "en-PH", startMonth: "2026-01",
  schedules: [{ account_id: "loan", principal: 12000, annual_rate_bps: 0, term_months: 12, first_due_date: "2026-02-01", installments: [{ due_date: "2026-02-01", payment: 1000 }] }],
};

beforeEach(() => localStorage.clear());

test("uses loan defaults, updates both projections live, and restores browser inputs", () => {
  const { unmount } = render(<DebtPayoffPlanner {...props} />);
  expect(screen.getByLabelText("APR (%) for Loan")).toHaveValue("0.00");
  expect(screen.getByText(/Debt-free date \(avalanche\)/)).toHaveTextContent("Unavailable");
  fireEvent.change(screen.getByLabelText("APR (%) for Card"), { target: { value: "0" } });
  fireEvent.change(screen.getByLabelText("Monthly minimum for Card (PHP)"), { target: { value: "10.00" } });
  expect(screen.getByText(/Debt-free date \(avalanche\)/)).toHaveTextContent("Jan 2027");
  expect(screen.getByRole("img", { name: /Payoff timeline chart/ })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Adjust extra payment/), { target: { value: "2000" } });
  expect(screen.getByText(/Debt-free date \(avalanche\)/)).toHaveTextContent("Jul 2026");
  expect(within(screen.getByRole("heading", { name: "Snowball" }).parentElement!).getByText(/Total interest/)).toHaveTextContent("0.00");
  unmount();
  render(<DebtPayoffPlanner {...props} />);
  expect(screen.getByLabelText("Monthly minimum for Card (PHP)")).toHaveValue("10.00");
  expect(screen.getByText(/Debt-free date \(avalanche\)/)).toHaveTextContent("Jul 2026");
});

test("does not claim a debt-free date for mixed currencies", () => {
  render(<DebtPayoffPlanner {...props} accounts={[accounts[0], { ...accounts[1], currency_code: "USD" }]} />);
  expect(screen.getByText(/mixed currencies are not converted/)).toBeInTheDocument();
  expect(screen.getByText(/Debt-free date \(avalanche\)/)).toHaveTextContent("Unavailable");
});
