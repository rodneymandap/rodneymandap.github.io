import type { NextApiRequest, NextApiResponse } from "next";
import {
  createInvitationToken,
  hashInvitationToken,
  invitationError,
  INVITATION_LIFETIME_MS,
  requireInviteAdmin,
  sendInvitationEmail,
} from "../../../lib/invitations";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const admin = await requireInviteAdmin(req, res);
  if (!admin) return;

  if (req.method === "GET") {
    const { data, error } = await admin.client
      .from("user_invitations")
      .select("id,email,role,created_at,expires_at,accepted_at,revoked_at")
      .is("accepted_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false });
    if (error) return res.status(500).json({ error: "Could not load invitations." });
    return res.status(200).json({ invitations: data });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const requestedRole = req.body?.role;
  const role = requestedRole === undefined || requestedRole === "member"
    ? "member"
    : requestedRole === "admin" ? "admin" : "";
  if (email.length > 254 || !emailPattern.test(email)) {
    return res.status(400).json({ error: "Enter a valid email address." });
  }
  if (!role) return res.status(400).json({ error: "Choose a valid role." });

  const token = createInvitationToken();
  const expiresAt = new Date(Date.now() + INVITATION_LIFETIME_MS).toISOString();
  const { data: invitationId, error } = await admin.client.rpc("create_user_invitation", {
    p_email: email,
    p_role: role,
    p_token_hash: hashInvitationToken(token),
    p_expires_at: expiresAt,
    p_created_by: admin.user.id,
  });
  if (error) {
    const failure = invitationError(error.message);
    return res.status(failure.status).json({ error: failure.error });
  }

  try {
    await sendInvitationEmail(email, token);
  } catch {
    return res.status(502).json({
      error: "The invitation was created but the email could not be sent. Use Resend to try again.",
      invitationId,
    });
  }
  return res.status(201).json({ invitationId });
}
