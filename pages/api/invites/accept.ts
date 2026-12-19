import type { NextApiRequest, NextApiResponse } from "next";
import {
  createServiceClient,
  hashInvitationToken,
  invitationError,
} from "../../../lib/invitations";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const { token, name, password } = req.body || {};
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ error: "This invitation link is invalid." });
  }
  if (typeof name !== "string" || name.trim().length < 1 || name.trim().length > 100) {
    return res.status(400).json({ error: "Enter your name (up to 100 characters)." });
  }
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: "Your password must be between 12 and 128 characters." });
  }

  let client;
  try {
    client = createServiceClient();
  } catch {
    return res.status(500).json({ error: "Invitation service is not configured." });
  }
  const tokenHash = hashInvitationToken(token);
  const { data: invitation, error: lookupError } = await client
    .from("user_invitations")
    .select("email,expires_at,accepted_at,revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (lookupError) return res.status(500).json({ error: "Could not verify this invitation." });
  if (!invitation) return res.status(404).json({ error: "This invitation link is invalid." });
  if (invitation.revoked_at) return res.status(410).json({ error: "This invitation has been revoked." });
  if (invitation.accepted_at) return res.status(410).json({ error: "This invitation has already been used." });
  if (Date.parse(invitation.expires_at) <= Date.now()) {
    return res.status(410).json({ error: "This invitation has expired." });
  }

  const { data: { user }, error: createError } = await client.auth.admin.createUser({
    email: invitation.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name.trim() },
  });
  if (createError || !user) {
    if (createError?.code === "email_exists" || createError?.message.toLowerCase().includes("already")) {
      return res.status(409).json({ error: "An account already exists for this email." });
    }
    return res.status(400).json({ error: "Could not create the account. Check your password and try again." });
  }

  const { error: acceptError } = await client.rpc("accept_user_invitation", {
    p_token_hash: tokenHash,
    p_user_id: user.id,
  });
  if (acceptError) {
    await client.auth.admin.deleteUser(user.id);
    const failure = invitationError(acceptError.message);
    return res.status(failure.status).json({ error: failure.error });
  }
  return res.status(201).json({ message: "Your account is ready. Sign in to continue." });
}
