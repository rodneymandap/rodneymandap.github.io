import Head from "next/head";
import { useRouter } from "next/router";
import { FormEvent, useEffect, useState } from "react";
import { getBudgetClient, hasBudgetConfig } from "../../lib/budget/supabase";
import styles from "../../styles/Budget.module.css";

export default function BudgetLogin() {
  const router = useRouter();
  const next = router.query.next;
  const destination =
    typeof next === "string" && /^\/budget(?:\?|$)/.test(next)
      ? next
      : "/budget";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!router.isReady || !hasBudgetConfig()) return;
    let active = true;
    getBudgetClient()
      .auth.getClaims()
      .then(({ data }) => {
        if (active && data?.claims?.sub) void router.replace(destination);
      });
    return () => {
      active = false;
    };
  }, [router, destination]);
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await getBudgetClient().auth.signInWithPassword({
        email: String(fields.get("email")).trim(),
        password: String(fields.get("password")),
      });
      if (result.error) throw result.error;
      await router.replace(destination);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to sign in.");
      setBusy(false);
    }
  }
  return (
    <main className={styles.page}>
      <Head>
        <title>Budget sign-in | Rodney Mandap</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <div className="mx-auto max-w-md px-4 py-16">
        <section className={styles.panel}>
          <h1 className="text-2xl font-bold">Personal budget</h1>
          <p>Sign in with your existing site login.</p>
          {hasBudgetConfig() ? (
            <form onSubmit={signIn} className="grid gap-4">
              <label className="grid gap-1">
                Email
                <input
                  required
                  name="email"
                  type="email"
                  autoComplete="username"
                />
              </label>
              <label className="grid gap-1">
                Password
                <input
                  required
                  name="password"
                  type="password"
                  autoComplete="current-password"
                />
              </label>
              {error && <p role="alert">{error}</p>}
              <button className={styles.primary} disabled={busy}>
                {busy ? "Signing in…" : "Open budget"}
              </button>
            </form>
          ) : (
            <p role="alert">
              The budget database connection needs configuration.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
