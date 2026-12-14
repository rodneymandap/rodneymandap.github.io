import { getBudgetClient } from "./supabase";

export interface Account {
  id: string;
  name: string;
  kind: string;
  balance: number;
  opening: number;
  opened: string;
}
export interface Category {
  id: string;
  name: string;
  assigned: number;
  spent: number;
  available: number;
}
export type TransactionKind = "income" | "expense" | "transfer";
export interface Transaction {
  id: string;
  kind: TransactionKind;
  account: string;
  destination: string | null;
  category: string | null;
  amount: number;
  day: string;
}
export interface Snapshot {
  ready: number;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
}
const pesos = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});
export const money = (centavos: number) => pesos.format(centavos / 100);
export function centavos(input: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(input))
    throw new Error("Enter a peso amount with up to two decimal places.");
  const [whole, fraction = ""] = input.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents > 999999999999)
    throw new Error("Amount exceeds the supported limit.");
  return cents;
}
export const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export async function budgetRpc(name: string, params: Record<string, unknown>) {
  const { data, error } = await getBudgetClient().rpc(name, params);
  if (error) throw new Error(error.message);
  return data;
}
