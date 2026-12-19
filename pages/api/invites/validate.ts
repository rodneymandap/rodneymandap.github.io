import type { NextApiRequest, NextApiResponse } from "next";
import { createServiceClient, hashInvitationToken, invitationError } from "../../../lib/invitations";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ error: "This invitation link is invalid." });
  }

  let client;
  try {
    client = createServiceClient();
  } catch {
    return res.status(500).json({ error: "Invitation service is not configured." });
  }
  const { data: invitation, error } = await client
    .from("user_invitations")
    .select("email,expires_at,accepted_at,revoked_at")
    .eq("token_hash", hashInvitationToken(token))
    .maybeSingle();
  if (error) return res.status(500).json({ error: "Could not verify this invitation." });
  if (!invitation) return res.status(404).json({ error: "This invitation link is invalid." });
  if (invitation.revoked_at) return res.status(410).json({ error: "This invitation has been revoked." });
  if (invitation.accepted_at) return res.status(410).json({ error: "This invitation has already been used." });
  if (Date.parse(invitation.expires_at) <= Date.now()) {
    return res.status(410).json({ error: "This invitation has expired." });
  }
  return res.status(200).json({ email: invitation.email });
}
