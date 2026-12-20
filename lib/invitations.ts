import { createHash, randomBytes } from "node:crypto";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { NextApiRequest, NextApiResponse } from "next";
import { Resend } from "resend";

export const INVITATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export function createInvitationToken() {
  return randomBytes(32).toString("hex");
}

export function hashInvitationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createServiceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Invitation service is not configured.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function requireInviteAdmin(
  req: NextApiRequest,
  res: NextApiResponse
): Promise<{ client: SupabaseClient; user: User } | null> {
  const authorization = req.headers.authorization;
  const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) {
    res.status(401).json({ error: "Sign in with an administrator account." });
    return null;
  }

  let client: SupabaseClient;
  try {
    client = createServiceClient();
  } catch {
    res.status(500).json({ error: "Invitation service is not configured." });
    return null;
  }

  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) {
    res.status(401).json({ error: "Your session is invalid or expired." });
    return null;
  }
  const { data: verified, error: claimsError } = await client.auth.getClaims(token);
  if (claimsError || !verified || verified.claims.sub !== user.id) {
    res.status(401).json({ error: "Your session is invalid or expired." });
    return null;
  }
  if (verified.claims.client_id !== undefined) {
    res.status(403).json({ error: "OAuth connections cannot manage invitations." });
    return null;
  }
  const { data: admin, error: adminError } = await client
    .from("invite_admins")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (adminError) {
    res.status(500).json({ error: "Could not verify administrator access." });
    return null;
  }
  if (!admin) {
    res.status(403).json({ error: "You are not authorized to manage invitations." });
    return null;
  }
  return { client, user };
}

export async function sendInvitationEmail(email: string, token: string) {
  const key = process.env.RESEND_API_KEY;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!key || !siteUrl) {
    throw new Error("Invitation email delivery is not configured.");
  }
  const inviteUrl = new URL(`/signup/${token}`, siteUrl).toString();
  const resend = new Resend(key);
  const result = await resend.emails.send({
    from: process.env.FROM_EMAIL || "onboarding@resend.dev",
    to: email,
    subject: "You’re invited to create an account",
    text: `Create your account using this secure link (expires in 7 days): ${inviteUrl}`,
  });
  if (result.error) throw new Error("Could not send invitation email.");
}

export function invitationError(message: string) {
  if (message.includes("ACCOUNT_EXISTS")) {
    return { status: 409, error: "An account already exists for this email." };
  }
  if (message.includes("INVITE_PENDING")) {
    return { status: 409, error: "A pending invitation already exists for this email." };
  }
  if (message.includes("INVITE_RATE_LIMIT")) {
    return { status: 429, error: "Invitation limit reached. Try again later." };
  }
  if (message.includes("INVITE_INVALID")) return { status: 400, error: "This invitation link is invalid." };
  if (message.includes("INVITE_EXPIRED")) return { status: 410, error: "This invitation has expired." };
  if (message.includes("INVITE_REVOKED")) return { status: 410, error: "This invitation has been revoked." };
  if (message.includes("INVITE_USED")) return { status: 410, error: "This invitation has already been used." };
  if (message.includes("INVITE_EMAIL_MISMATCH")) return { status: 400, error: "The account email does not match this invitation." };
  return { status: 500, error: "The invitation could not be processed." };
}
