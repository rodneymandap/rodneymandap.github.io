import Head from "next/head";
import { useRouter } from "next/router";
import { FormEvent, useEffect, useState } from "react";

const fieldClass = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-600 disabled:opacity-50";

export default function SignupPage() {
  const router = useRouter();
  const token = typeof router.query.token === "string" ? router.query.token : "";
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(false);

  useEffect(() => {
    if (!router.isReady) return;
    let active = true;
    if (!token) {
      setError("This invitation link is invalid.");
      setChecking(false);
      return;
    }
    fetch(`/api/invites/validate?token=${encodeURIComponent(token)}`)
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not verify this invitation.");
        if (active) setEmail(body.email);
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not verify this invitation.");
      })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [router.isReady, token]);

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name, password }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not create your account.");
      setPassword("");
      setCreated(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create your account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Head><title>Create your account</title></Head>
      <main className="mx-auto flex min-h-screen max-w-lg items-center px-5 py-12 text-slate-900">
        <section className="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold">Create your account</h1>
          {checking ? <p className="mt-5">Checking invitation…</p>
            : error && !email ? <p className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>
              : created ? <div className="mt-5 grid gap-4">
                <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">
                  Your account is ready. Sign in to continue.
                </p>
                <button className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800"
                  onClick={() => void router.push("/budget")}>Continue to sign in</button>
              </div>
                : <form className="mt-5 grid gap-4" onSubmit={createAccount}>
                  <p className="text-sm text-slate-600">Finish setting up the account invited for {email}.</p>
                  {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
                  <label className="grid gap-2 text-sm font-medium">
                    Name
                    <input className={fieldClass} value={name} onChange={event => setName(event.target.value)}
                      autoComplete="name" maxLength={100} required />
                  </label>
                  <label className="grid gap-2 text-sm font-medium">
                    Email address
                    <input className={fieldClass} value={email} type="email" autoComplete="email" readOnly />
                  </label>
                  <label className="grid gap-2 text-sm font-medium">
                    Password
                    <input className={fieldClass} value={password} onChange={event => setPassword(event.target.value)}
                      type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
                    <span className="text-xs font-normal text-slate-600">Use 12 to 128 characters.</span>
                  </label>
                  <button className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                    type="submit" disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
                </form>}
        </section>
      </main>
    </>
  );
}
