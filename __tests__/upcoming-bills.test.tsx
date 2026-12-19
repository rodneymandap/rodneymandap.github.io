import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import UpcomingBills from "../components/upcoming-bills";
import { RecurringSeries } from "../lib/recurring";

const rent: RecurringSeries = {
  id: "rent", account_id: "bank", category_id: "housing", kind: "expense", description: "Rent",
  payee: "Landlord", amount: 10000, start_date: "2026-01-15", end_date: null, frequency: "monthly", active: 1,
};

test("shows due bills and permits occurrence changes", async () => {
  const onResolve = jest.fn().mockResolvedValue(true);
  render(<UpcomingBills series={[{ ...rent, end_date: "2026-02-15" }]} occurrences={[]} accounts={[{ id: "bank", name: "Bank", type: "checking" }]}
    today="2026-02-15" locale="en-PH" currency="PHP" busy={false} onResolve={onResolve} onUpdate={jest.fn()} onDelete={jest.fn()} />);
  expect(screen.getByText(/Upcoming 30-day bills total/)).toHaveTextContent("100");
  expect(screen.getByText("Due soon")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit occurrence" }));
  const form = screen.getByRole("heading", { name: "Edit occurrence" }).closest("form")!;
  fireEvent.change(within(form).getByLabelText("Amount"), { target: { value: "125.00" } });
  fireEvent.change(within(form).getByLabelText("Description"), { target: { value: "Adjusted rent" } });
  fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ scheduledDate: "2026-02-15" }), "edit", 12500, "Adjusted rent"));
  fireEvent.click(screen.getByRole("button", { name: "Skip Rent" }));
  expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ scheduledDate: "2026-02-15" }), "skip");
  fireEvent.click(screen.getByRole("button", { name: "Confirm Rent" }));
  expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ scheduledDate: "2026-02-15" }), "confirm");
});

test("does not allow early confirmation of an upcoming item", () => {
  render(<UpcomingBills series={[rent]} occurrences={[]} accounts={[{ id: "bank", name: "Bank", type: "checking" }]}
    today="2026-02-10" locale="en-PH" currency="PHP" busy={false} onResolve={jest.fn()} onUpdate={jest.fn()} onDelete={jest.fn()} />);
  expect(screen.getByRole("button", { name: "Confirm Rent" })).toBeDisabled();
});

test("manages a series even when its next occurrence is outside the upcoming window", async () => {
  const onUpdate = jest.fn().mockResolvedValue(true);
  render(<UpcomingBills series={[{ ...rent, frequency: "yearly" }]} occurrences={[]} accounts={[{ id: "bank", name: "Bank", type: "checking" }]}
    today="2026-02-15" locale="en-PH" currency="PHP" busy={false} onResolve={jest.fn()} onUpdate={onUpdate} onDelete={jest.fn()} />);
  expect(screen.getByText("No upcoming recurring items.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit series Rent" }));
  fireEvent.change(screen.getByLabelText("Payee"), { target: { value: "New landlord" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: "rent" }), expect.objectContaining({ payee: "New landlord" })));
  jest.spyOn(window, "confirm").mockReturnValueOnce(true);
  fireEvent.click(screen.getByRole("button", { name: "Stop series Rent" }));
  expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: "rent" }), { active: 0 });
  jest.restoreAllMocks();
});
