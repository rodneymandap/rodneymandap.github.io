import { PreviewAccount, PreviewCategory } from "./types";

export const previewAccounts: PreviewAccount[] = [
  { id: "checking", name: "Main Checking", group: "Cash", balance: 12500 },
  { id: "savings", name: "Rainy Day Savings", group: "Cash", balance: 32000 },
  { id: "wallet", name: "Everyday Wallet", group: "Cash", balance: 2500 },
  { id: "cash", name: "Cash", group: "Cash", balance: 1500 },
  { id: "travel-card", name: "Travel Card", group: "Credit", balance: -7500 },
  { id: "daily-card", name: "Daily Card", group: "Credit", balance: -2000 },
  { id: "auto-loan", name: "Auto Loan", group: "Loans", balance: -90000 },
  { id: "home-loan", name: "Home Loan", group: "Loans", balance: -250000 },
];

export const previewCategories: PreviewCategory[] = [
  { id: "card-payments", name: "Card Payments", group: "Cash", assigned: 0, activity: 2, available: 5000, status: "available" },
  { id: "rent", name: "Rent & Home", group: "Monthly commitments", assigned: 0, activity: 1000, available: -1000, status: "overspent", note: "Over target by ₱1,000.00" },
  { id: "auto", name: "Auto payment", group: "Monthly commitments", assigned: 0, activity: 0, available: 0, status: "to-fill", note: "₱8,500.00 needed by the 24th" },
  { id: "insurance", name: "Insurance", group: "Monthly commitments", assigned: 0, activity: 3000, available: -3000, status: "overspent", note: "Over target by ₱3,000.00" },
  { id: "phone", name: "Phone & internet", group: "Monthly commitments", assigned: 1000, activity: 0, available: 1000, status: "funded", note: "Funded" },
  { id: "utilities", name: "Utilities", group: "Monthly commitments", assigned: 0, activity: 0, available: 0, status: "to-fill", note: "₱4,000.00 needed by the 10th" },
  { id: "groceries", name: "Groceries", group: "Everyday essentials", assigned: 6000, activity: 1800, available: 4200, status: "funded", note: "₱6,000.00 target" },
  { id: "fuel", name: "Fuel & transit", group: "Everyday essentials", assigned: 3000, activity: 1200, available: 1800, status: "funded", note: "₱3,000.00 target" },
  { id: "laundry", name: "Laundry", group: "Everyday essentials", assigned: 500, activity: 0, available: 500, status: "funded", note: "₱500.00 target" },
  { id: "pet-care", name: "Pet care", group: "Everyday essentials", assigned: 1000, activity: 250, available: 750, status: "funded", note: "₱1,000.00 target" },
  { id: "savings-goal", name: "Future plans", group: "Savings goals", assigned: 3500, activity: 0, available: 3500, status: "to-fill", note: "₱3,500.00 more needed" },
  { id: "fun", name: "Personal spending", group: "Everyday essentials", assigned: 2000, activity: 0, available: 2000, status: "funded", note: "₱2,000.00 target" },
];
