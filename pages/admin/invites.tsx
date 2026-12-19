import Head from "next/head";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { FormEvent, useCallback, useEffect, useState } from "react";

const supabaseUrl = process.env.NODE_ENV === "development" &&
  process.env.NEXT_PUBLIC_COPILOT_LOCAL_BUDGET === "1" &&
  typeof window !== "undefined"
  ? `${window.location.origin}/__local_supabase`
  : process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabase: SupabaseClient | null = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey)
  : null;

type Invitation = {
  id: string;
  email: string;
  role: "member" | "admin";
  created_at: string;
  expires_at: string;
};

const inputClass = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-600 disabled:opacity-50";
const buttonClass = "inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50";
const secondaryButtonClass = "inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";

export default function AdminInvitesPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadInvitations = useCallback(async (current: Session) => {
    const response = await fetch("/api/invites", {
      headers: { Authorization: "Bearer " + current.access_token },
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Could not load invitations.");
    setInvitations(body.invitations);
    setIsAdmin(true);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setError("Supabase authentication is not configured.");
      setChecking(false);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setIsAdmin(false);
      setInvitations([]);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session) {
      setIsAdmin(false);
      setChecking(false);
      return;
    }
    let active = true;
    setChecking(true);
    loadInvitations(session)
      .then(() => { if (active) setError(""); })
      .catch(cause => {
        if (active) {
          setIsAdmin(false);
          setError(cause instanceof Error ? cause.message : "Could not load invitations.");
        }
      })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [session, loadInvitations]);

  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/invites", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, role }),
      });
      const body = await response.json();
      if (!response.ok) {
        if (response.status === 502) await loadInvitations(session);
        throw new Error(body.error || "Could not send invitation.");
      }
      setEmail("");
      setNotice("Invitation email sent.");
      await loadInvitations(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function updateInvitation(id: string, action: "resend" | "revoke") {
    if (!session) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/invites/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        headers: { Authorization: "Bearer " + session.access_token },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `Could not ${action} invitation.`);
      setNotice(body.message);
      await loadInvitations(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not ${action} invitation.`);
      await loadInvitations(session).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Head><title>Manage invitations</title></Head>
      <main className="mx-auto min-h-screen max-w-3xl px-5 py-12 text-slate-900">
        <h1 className="text-3xl font-bold">Manage invitations</h1>
        <p className="mt-2 text-slate-600">Invite people to create an account. Links expire after seven days.</p>
        {error && <p className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
        {notice && <p className="mt-5 rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">{notice}</p>}
        {checking ? <p className="mt-8">Checking administrator access…</p>
          : !session ? <p className="mt-8">Sign in to an administrator account to manage invitations.</p>
            : isAdmin && <div className="mt-8 grid gap-8">
              <form className="grid gap-4 rounded-2xl border border-slate-200 p-5" onSubmit={submitInvite}>
                <h2 className="text-xl font-semibold">Invite a user</h2>
                <label className="grid gap-2 text-sm font-medium">
                  Email address
                  <input className={inputClass} type="email" autoComplete="email" required maxLength={254}
                    value={email} onChange={event => setEmail(event.target.value)} />
                </label>
                <label className="grid gap-2 text-sm font-medium">
                  Role
                  <select className={inputClass} value={role} onChange={event => setRole(event.target.value as "member" | "admin")}>
                    <option value="member">Budget user</option>
                    <option value="admin">Administrator</option>
                  </select>
                </label>
                <button className={`${buttonClass} justify-self-start`} type="submit" disabled={busy}>
                  {busy ? "Working…" : "Send invitation"}
                </button>
              </form>

              <section>
                <h2 className="text-xl font-semibold">Pending invitations</h2>
                {invitations.length === 0 ? <p className="mt-3 text-slate-600">No pending invitations.</p>
                  : <ul className="mt-4 grid gap-3">
                    {invitations.map(invitation => {
                      const expired = Date.parse(invitation.expires_at) <= Date.now();
                      return <li key={invitation.id} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
                        <div className="min-w-0">
                          <p className="break-all font-medium">{invitation.email}</p>
                          <p className="mt-1 text-sm text-slate-600">
                            {invitation.role === "admin" ? "Administrator" : "Budget user"} · {expired ? "Expired" : `Expires ${new Date(invitation.expires_at).toLocaleDateString()}`}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button className={secondaryButtonClass} disabled={busy}
                            onClick={() => updateInvitation(invitation.id, "resend")}>Resend</button>
                          <button className={secondaryButtonClass} disabled={busy}
                            onClick={() => updateInvitation(invitation.id, "revoke")}>Revoke</button>
                        </div>
                      </li>;
                    })}
                  </ul>}
              </section>
            </div>}
      </main>
    </>
  );
}
