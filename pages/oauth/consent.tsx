import Head from "next/head";
import Link from "next/link";
import { createClient, type OAuthAuthorizationDetails, type OAuthGrant, type Session } from "@supabase/supabase-js";
import { useRouter } from "next/router";
import { useEffect, useState, type FormEvent } from "react";

const url = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_COPILOT_LOCAL_BUDGET === "1" && typeof window !== "undefined"
  ? `${window.location.origin}/__local_supabase`
  : process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const client = url && key ? createClient(url, key) : null;
const input = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline focus:outline-2 focus:outline-blue-600";
const primary = "min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50";
const secondary = "min-h-11 rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50";

export default function ConsentPage() {
  const router = useRouter();
  const id = typeof router.query.authorization_id === "string" ? router.query.authorization_id : "";
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [details, setDetails] = useState<OAuthAuthorizationDetails | null>(null);
  const [grants, setGrants] = useState<OAuthGrant[]>([]);
  const [transactionWriteAccess, setTransactionWriteAccess] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (!client) { setChecking(false); setError("Supabase is not configured."); return; }
    client.auth.getSession().then(({ data, error: authError }) => {
      if (authError) setError(authError.message);
      setSession(data.session);
      setChecking(false);
    });
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!client || !session || !router.isReady) return;
    let active = true;
    setDetails(null);
    setError("");
    const load = async () => {
      if (!id) {
        const { data, error: loadError } = await client!.auth.oauth.listGrants();
        if (!active) return;
        if (loadError) setError(loadError.message);
        else setGrants(data ?? []);
        return;
      }
      const { data, error: loadError } = await client!.auth.oauth.getAuthorizationDetails(id);
      if (!active) return;
      if (loadError || !data) { setError(loadError?.message ?? "Invalid authorization request."); return; }
      if (!("authorization_id" in data)) { window.location.assign(data.redirect_url); return; }
      setDetails(data);
    };
    void load();
    return () => { active = false; };
  }, [session, id, router.isReady]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (!client) return;
    setBusy(true); setError("");
    const { error: signInError } = await client.auth.signInWithPassword({ email, password });
    setPassword("");
    if (signInError) setError(signInError.message);
    setBusy(false);
  }

  async function decide(approve: boolean) {
    if (!client || !id) return;
    setBusy(true); setError("");
    if (approve) {
      const { data: allowed, error: accessError } = await client.rpc("is_budget_owner");
      if (accessError || !allowed) {
        setError(accessError?.message ?? "This account cannot access the budget.");
        setBusy(false);
        return;
      }
      const writeGrants = client.from("budget_mcp_write_grants");
      const { error: revokeError } = await writeGrants.update({ revoked_at: new Date().toISOString() })
        .eq("client_id", details?.client.id).eq("operation", "create_transaction").is("revoked_at", null);
      if (revokeError) {
        setError("Could not update transaction-write authorization.");
        setBusy(false);
        return;
      }
      if (transactionWriteAccess) {
        const { data: existing, error: lookupError } = await writeGrants.select("id")
          .eq("client_id", details?.client.id).eq("operation", "create_transaction")
          .eq("resource_type", "budget").limit(1);
        if (lookupError) {
          setError("Could not update transaction-write authorization.");
          setBusy(false);
          return;
        }
        const { error: grantError } = existing?.length
          ? await writeGrants.update({ revoked_at: null, expires_at: null }).eq("id", existing[0].id)
          : await writeGrants.insert({
            client_id: details?.client.id,
            operation: "create_transaction",
            resource_type: "budget",
          });
        if (grantError) {
          setError("Could not update transaction-write authorization.");
          setBusy(false);
          return;
        }
      }
    }
    const result = approve
      ? await client.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
      : await client.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
    if (result.error || !result.data) {
      setError(result.error?.message ?? "Could not complete authorization.");
      setBusy(false);
      return;
    }
    window.location.assign(result.data.redirect_url);
  }

  async function revoke(clientId: string) {
    if (!client) return;
    setBusy(true); setError("");
    const { error: writeError } = await client.from("budget_mcp_write_grants")
      .update({ revoked_at: new Date().toISOString() }).eq("client_id", clientId).is("revoked_at", null);
    if (writeError) {
      setError("Could not revoke transaction-write authorization.");
      setBusy(false);
      return;
    }
    const { error: revokeError } = await client.auth.oauth.revokeGrant({ clientId });
    if (revokeError) setError(revokeError.message);
    else setGrants(current => current.filter(grant => grant.client.id !== clientId));
    setBusy(false);
  }

  return <>
    <Head><title>Budget connections</title><meta name="robots" content="noindex,nofollow" /></Head>
    <main className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900">
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-semibold text-blue-700">Private budget</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{id ? "Connect an application" : "Connected applications"}</h1>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {checking ? <p className="mt-5">Checking your session...</p> : !session && client ? <form onSubmit={signIn} className="mt-6 space-y-4">
          <p className="text-sm text-slate-600">Sign in to your budget account to continue.</p>
          <label className="block text-sm font-medium">Email<input className={`${input} mt-1`} type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} /></label>
          <label className="block text-sm font-medium">Password<input className={`${input} mt-1`} type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
          <button className={primary} disabled={busy}>Sign in</button>
        </form> : session && id && details ? <div className="mt-6 space-y-5">
          <p><strong className="break-words">{details.client.name}</strong> wants to connect as <strong className="break-all">{details.user.email}</strong>.</p>
          <div className="rounded-lg bg-blue-50 p-4 text-sm text-blue-950">
            <p className="font-semibold">Access to your budget</p>
            <p className="mt-1">This application can read your budget data, including accounts, transactions, categories, goals and recurring entries. Transaction creation is a separate permission, and every transaction still requires your explicit confirmation. Information it receives may be stored or shared by the application.</p>
          </div>
          <label className="flex gap-3 rounded-lg border border-slate-200 p-4 text-sm">
            <input
              className="mt-1"
              type="checkbox"
              checked={transactionWriteAccess}
              onChange={event => setTransactionWriteAccess(event.target.checked)}
            />
            <span><strong>Allow transaction creation</strong><br />This application can preview and create transactions in any budget account. You must confirm each transaction before it is created.</span>
          </label>
          <div className="space-y-2 break-all text-sm text-slate-700">
            <p><strong>Client ID:</strong> {details.client.id}</p>
            <p><strong>Redirect:</strong> {details.redirect_uri}</p>
            <p><strong>Requested OAuth scopes:</strong> {details.scope || "None"}</p>
          </div>
          <p className="text-sm text-slate-600">Only continue if you trust this application. OAuth credentials may also be usable with other services in this Supabase project.</p>
          <div className="flex flex-wrap gap-3"><button className={primary} disabled={busy} onClick={() => void decide(true)}>Allow access</button><button className={secondary} disabled={busy} onClick={() => void decide(false)}>Deny</button></div>
        </div> : session && !id && router.isReady ? <div className="mt-6 space-y-4">
          <p className="text-sm text-slate-600">Revoke access for applications you no longer trust. Previously issued access tokens can remain valid until they expire.</p>
          {grants.length === 0 ? <p>No connected applications.</p> : grants.map(grant => <div key={grant.client.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div className="min-w-0"><p className="break-words font-semibold">{grant.client.name}</p><p className="break-all text-sm text-slate-600">{grant.client.id}</p></div>
            <button className={secondary} disabled={busy} onClick={() => void revoke(grant.client.id)}>Revoke</button>
          </div>)}
          <Link className="inline-block text-sm text-blue-700 underline" href="/budget">Back to budget</Link>
        </div> : null}
      </div>
    </main>
  </>;
}
