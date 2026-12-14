import { FormEvent, useEffect, useRef, useState } from "react";
import {
  budgetRpc,
  centavos,
  money,
  Snapshot,
  today,
  Transaction,
  TransactionKind,
} from "../../lib/budget/client";
import styles from "../../styles/Budget.module.css";

export type Editor = "account" | "category" | "allocate" | "transaction";
interface Props {
  editor: Editor;
  data: Snapshot;
  month: string;
  accountId?: string;
  entry?: Transaction;
  close: () => void;
  saved: () => void;
}
const titles = {
  account: "Add account",
  category: "Add category",
  allocate: "Move budget money",
  transaction: "Add transaction",
};

export default function BudgetEditor({
  editor,
  data,
  month,
  accountId,
  entry,
  close,
  saved,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [id] = useState(() => entry?.id || crypto.randomUUID());
  const [kind, setKind] = useState<TransactionKind>(
    entry?.kind || (data.categories.length ? "expense" : "income")
  );
  const [account, setAccount] = useState(
    entry?.account || accountId || data.accounts[0]?.id
  );
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const date = today();
  const end = date.startsWith(month)
    ? date
    : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0))
        .toISOString()
        .slice(0, 10);
  const title = entry ? "Edit transaction" : titles[editor];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) || "");
    setBusy(true);
    setError("");
    try {
      if (editor === "account")
        await budgetRpc("budget_add_account", {
          p_id: id,
          p_name: value("name"),
          p_kind: value("type"),
          p_opening: centavos(value("amount")),
          p_day: value("day"),
        });
      if (editor === "category")
        await budgetRpc("budget_add_category", {
          p_id: id,
          p_name: value("name"),
        });
      if (editor === "allocate")
        await budgetRpc("budget_allocate", {
          p_id: id,
          p_month: month + "-01",
          p_source: source || null,
          p_target: value("target") || null,
          p_amount: centavos(value("amount")),
        });
      if (editor === "transaction")
        await budgetRpc("budget_save_transaction", {
          p_id: id,
          p_kind: kind,
          p_account: account,
          p_destination: kind === "transfer" ? value("target") : null,
          p_category: kind === "expense" ? value("category") : null,
          p_amount: centavos(value("amount")),
          p_day: value("day"),
        });
      saved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save. Try again.");
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="budget-form-title"
      className={styles.dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="budget-form-title">{title}</h2>
        {(editor === "account" || editor === "category") && (
          <label>
            Name
            <input
              name="name"
              required
              maxLength={100}
              pattern=".*\S.*"
              autoFocus
            />
          </label>
        )}
        {editor === "account" && (
          <label>
            Account type
            <select name="type">
              {["Checking", "Savings", "Cash", "E-wallet"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        )}
        {editor === "transaction" && (
          <>
            <label>
              Transaction type
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as TransactionKind)}
              >
                <option value="income">Income</option>
                <option value="expense" disabled={!data.categories.length}>
                  Expense
                </option>
                <option value="transfer" disabled={data.accounts.length < 2}>
                  Transfer
                </option>
              </select>
            </label>
            <label>
              {kind === "transfer" ? "From account" : "Account"}
              <select
                value={account}
                onChange={(e) => setAccount(e.target.value)}
              >
                {data.accounts.map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            {kind === "transfer" && (
              <label>
                To account
                <select
                  name="target"
                  defaultValue={entry?.destination || undefined}
                >
                  {data.accounts
                    .filter((a) => a.id !== account)
                    .map((a) => (
                      <option value={a.id} key={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {kind === "expense" && (
              <label>
                Category
                <select
                  name="category"
                  defaultValue={entry?.category || undefined}
                >
                  {data.categories.map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {editor === "allocate" && (
          <>
            <label>
              Move from
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                <option value="">Ready to Assign · {money(data.ready)}</option>
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {money(c.available)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Move to
              <select key={source} name="target">
                {source && <option value="">Ready to Assign</option>}
                {data.categories
                  .filter((c) => c.id !== source)
                  .map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        {editor !== "category" && (
          <label>
            {editor === "account" ? "Opening balance" : "Amount"} (₱)
            <input
              name="amount"
              type="number"
              inputMode="decimal"
              min={editor === "account" ? 0 : 0.01}
              max="9999999999.99"
              step="0.01"
              required
              defaultValue={
                entry
                  ? (entry.amount / 100).toFixed(2)
                  : editor === "account"
                  ? "0.00"
                  : undefined
              }
            />
          </label>
        )}
        {(editor === "transaction" || editor === "account") && (
          <label>
            {editor === "account" ? "Opening date" : "Transaction date"}
            <input
              type="date"
              name="day"
              required
              max={date}
              defaultValue={entry?.day || end}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className={styles.primary} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
