import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import BudgetEditor, { Editor } from "../../components/budget/BudgetEditor";
import {
  budgetRpc,
  money,
  Snapshot,
  today,
  Transaction,
} from "../../lib/budget/client";
import { getBudgetClient } from "../../lib/budget/supabase";
import styles from "../../styles/Budget.module.css";

export default function Budget() {
  const router = useRouter();
  const current = today().slice(0, 7);
  const month =
    typeof router.query.month === "string" &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(router.query.month) &&
    router.query.month <= current
      ? router.query.month
      : current;
  const accountId =
    typeof router.query.account === "string" ? router.query.account : undefined;
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<{
    month: string;
    revision: number;
    data: Snapshot;
  }>();
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Editor>();
  const [entry, setEntry] = useState<Transaction>();
  const data =
    result?.month === month && result.revision === revision
      ? result.data
      : undefined;
  const account = data?.accounts.find((a) => a.id === accountId);

  useEffect(() => {
    if (!router.isReady) return;
    let active = true;
    setError("");
    budgetRpc("budget_snapshot", { p_month: month + "-01" })
      .then((data) => {
        if (active) setResult({ month, revision, data });
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [month, revision, router.isReady]);

  useEffect(() => {
    let sessionOwner: string | undefined;
    const { data } = getBudgetClient().auth.onAuthStateChange(
      (event, session) => {
        const owner = session?.user.id;
        if (
          event === "SIGNED_OUT" ||
          (event === "SIGNED_IN" && sessionOwner !== owner)
        ) {
          setResult(undefined);
          setEditor(undefined);
          refresh((n) => n + 1);
          if (event === "SIGNED_OUT") window.location.reload();
        }
        sessionOwner = owner;
      }
    );
    return () => data.subscription.unsubscribe();
  }, []);

  function open(type: Editor, transaction?: Transaction) {
    setEntry(transaction);
    setEditor(type);
  }
  const href = (id?: string) => ({
    pathname: "/budget",
    query: id ? { month, account: id } : { month },
  });
  const accounts = data?.accounts || [];
  const categories = data?.categories || [];
  const rows = (data?.transactions || []).filter(
    (t) => t.account === accountId || t.destination === accountId
  );
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name;
  return (
    <main className={styles.page}>
      <Head>
        <title>Personal budget | Rodney Mandap</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <header className={styles.top}>
        <span className={styles.brand}>
          <b aria-hidden="true">₱</b> Personal budget
        </span>
        <button
          onClick={async () => {
            const { error } = await getBudgetClient().auth.signOut({
              scope: "local",
            });
            if (error) setError(error.message);
          }}
        >
          Sign out
        </button>
      </header>
      <div className={styles.layout}>
        <aside>
          <Link href={href()} className={!accountId ? styles.selected : ""}>
            Monthly budget
          </Link>
          <h2>Accounts</h2>
          {accounts.map((a) => (
            <Link
              key={a.id}
              className={accountId === a.id ? styles.selected : ""}
              href={href(a.id)}
            >
              <span>{a.name}</span>
              <small>{money(a.balance)}</small>
            </Link>
          ))}
          {data && (
            <button onClick={() => open("account")}>+ Add account</button>
          )}
        </aside>
        <section className={styles.content}>
          <div className={styles.heading}>
            <h1>
              {accountId
                ? account?.name || "Account register"
                : "Monthly budget"}
            </h1>
            <label>
              Month
              <input
                type="month"
                value={month}
                max={current}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next && next <= current)
                    void router.push({
                      pathname: "/budget",
                      query: { ...router.query, month: next },
                    });
                }}
              />
            </label>
          </div>
          {error && (
            <p role="alert">
              {error}{" "}
              <button onClick={() => refresh((n) => n + 1)}>Reload</button>
            </p>
          )}
          {!data && !error && <p role="status">Loading budget…</p>}
          {data && (
            <>
              <div className={styles.balance}>
                <span>{account ? "Account balance" : "Ready to Assign"}</span>
                <strong>{money(account ? account.balance : data.ready)}</strong>
              </div>
              {!accounts.length ? (
                <div className={styles.panel}>
                  <h2>Add your first account</h2>
                  <p>Enter an opening balance to start budgeting.</p>
                  <button
                    className={styles.primary}
                    onClick={() => open("account")}
                  >
                    Add account
                  </button>
                </div>
              ) : accountId && !account ? (
                <p>
                  This account is unavailable for the selected month.{" "}
                  <Link href={href()}>View monthly budget</Link>
                </p>
              ) : account ? (
                <div className={styles.panel}>
                  <div className={styles.heading}>
                    <h2>Transactions</h2>
                    <button
                      className={styles.primary}
                      onClick={() => open("transaction")}
                    >
                      Add transaction
                    </button>
                  </div>
                  <ul className={styles.register}>
                    {rows.map((t) => {
                      const incoming =
                        t.kind === "income" || t.destination === accountId;
                      const title =
                        t.kind === "transfer"
                          ? incoming
                            ? "From " + accountName(t.account)
                            : "To " + accountName(t.destination)
                          : t.kind === "expense"
                          ? categories.find((c) => c.id === t.category)?.name
                          : "Income";
                      return (
                        <li key={t.id}>
                          <span>
                            {title}
                            <small>
                              {t.day} · {t.kind}
                            </small>
                          </span>
                          <strong>
                            {incoming ? "+" : "−"}
                            {money(t.amount)}
                          </strong>
                          <button onClick={() => open("transaction", t)}>
                            Edit
                          </button>
                        </li>
                      );
                    })}
                    {account.opened.startsWith(month) && (
                      <li>
                        <span>
                          Opening balance<small>{account.opened}</small>
                        </span>
                        <strong>{money(account.opening)}</strong>
                      </li>
                    )}
                  </ul>
                  {!rows.length && <p>No transactions recorded this month.</p>}
                </div>
              ) : (
                <div className={styles.panel}>
                  <div className={styles.heading}>
                    <h2>Categories</h2>
                    <div className={styles.actions}>
                      <button onClick={() => open("category")}>
                        Add category
                      </button>
                      {categories.length > 0 && (
                        <button
                          className={styles.primary}
                          onClick={() => open("allocate")}
                        >
                          Move money
                        </button>
                      )}
                    </div>
                  </div>
                  {!categories.length ? (
                    <p>Create a category, then assign money to it.</p>
                  ) : (
                    <div className={styles.scroll}>
                      <table>
                        <thead>
                          <tr>
                            {["Category", "Assigned", "Spent", "Available"].map(
                              (h) => (
                                <th key={h}>{h}</th>
                              )
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          {categories.map((c) => (
                            <tr key={c.id}>
                              <th scope="row">{c.name}</th>
                              <td>{money(c.assigned)}</td>
                              <td>{money(c.spent)}</td>
                              <td
                                className={
                                  c.available < 0
                                    ? styles.shortfall
                                    : styles.available
                                }
                              >
                                {money(c.available)}
                                {c.available < 0 && <small>Overspent</small>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {editor && data && (
        <BudgetEditor
          editor={editor}
          data={data}
          month={month}
          accountId={account?.id}
          entry={entry}
          close={() => setEditor(undefined)}
          saved={() => {
            setEditor(undefined);
            refresh((n) => n + 1);
          }}
        />
      )}
    </main>
  );
}
