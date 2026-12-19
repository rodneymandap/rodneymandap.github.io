import type { NextApiRequest, NextApiResponse } from "next";
import { invitationError, requireInviteAdmin } from "../../../../lib/invitations";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const admin = await requireInviteAdmin(req, res);
  if (!admin) return;

  const id = typeof req.query.id === "string" ? req.query.id : "";
  const { data: revoked, error } = await admin.client.rpc("revoke_user_invitation", { p_id: id });
  if (error) {
    const failure = invitationError(error.message);
    return res.status(failure.status).json({ error: failure.error });
  }
  if (!revoked) return res.status(404).json({ error: "Pending invitation not found." });
  return res.status(200).json({ message: "Invitation revoked." });
}
