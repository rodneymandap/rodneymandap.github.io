import type { NextApiRequest, NextApiResponse } from "next";
import {
  createInvitationToken,
  hashInvitationToken,
  invitationError,
  INVITATION_LIFETIME_MS,
  requireInviteAdmin,
  sendInvitationEmail,
} from "../../../../lib/invitations";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const admin = await requireInviteAdmin(req, res);
  if (!admin) return;

  const id = typeof req.query.id === "string" ? req.query.id : "";
  const token = createInvitationToken();
  const { data, error } = await admin.client.rpc("resend_user_invitation", {
    p_id: id,
    p_token_hash: hashInvitationToken(token),
    p_expires_at: new Date(Date.now() + INVITATION_LIFETIME_MS).toISOString(),
  });
  if (error) {
    const failure = invitationError(error.message);
    return res.status(failure.status).json({ error: failure.error });
  }
  const invitation = Array.isArray(data) ? data[0] : data;
  if (!invitation) return res.status(404).json({ error: "Pending invitation not found." });

  try {
    await sendInvitationEmail(invitation.email, token);
  } catch {
    return res.status(502).json({ error: "The invite link was renewed but the email could not be sent." });
  }
  return res.status(200).json({ message: "Invitation email sent." });
}
