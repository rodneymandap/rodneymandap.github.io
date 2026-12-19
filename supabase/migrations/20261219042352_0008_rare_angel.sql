CREATE TABLE "invite_admins" (
	"user_id" uuid PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invite_admins" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "user_invitations_role_check" CHECK ("user_invitations"."role" in ('member', 'admin'))
);
--> statement-breakpoint
ALTER TABLE "user_invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invite_admins" ADD CONSTRAINT "invite_admins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_invitations_token_hash_key" ON "user_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "user_invitations_active_email_key" ON "user_invitations" USING btree (lower("email")) WHERE accepted_at is null and revoked_at is null;--> statement-breakpoint
REVOKE ALL ON public.invite_admins, public.user_invitations FROM PUBLIC, anon, authenticated;--> statement-breakpoint
GRANT ALL ON public.invite_admins, public.user_invitations TO service_role;--> statement-breakpoint
CREATE FUNCTION public.create_user_invitation(p_email text, p_role text, p_token_hash text, p_expires_at timestamptz, p_created_by uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  invitation_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(lower(p_email)));
  PERFORM pg_advisory_xact_lock(hashtext(p_created_by::text));
  IF NOT EXISTS (SELECT 1 FROM public.invite_admins WHERE user_id = p_created_by) THEN
    RAISE EXCEPTION 'NOT_ADMIN';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = lower(p_email)) THEN
    RAISE EXCEPTION 'ACCOUNT_EXISTS';
  END IF;
  UPDATE public.user_invitations SET revoked_at = now()
  WHERE lower(email) = lower(p_email) AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= now();
  IF EXISTS (SELECT 1 FROM public.user_invitations
    WHERE lower(email) = lower(p_email) AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()) THEN
    RAISE EXCEPTION 'INVITE_PENDING';
  END IF;
  IF (SELECT count(*) FROM public.user_invitations
    WHERE created_by = p_created_by AND created_at > now() - interval '1 hour') >= 5 THEN
    RAISE EXCEPTION 'INVITE_RATE_LIMIT';
  END IF;
  INSERT INTO public.user_invitations (email, role, token_hash, expires_at, created_by)
  VALUES (lower(p_email), p_role, p_token_hash, p_expires_at, p_created_by)
  RETURNING id INTO invitation_id;
  RETURN invitation_id;
END;
$$;--> statement-breakpoint
CREATE FUNCTION public.resend_user_invitation(p_id uuid, p_token_hash text, p_expires_at timestamptz)
RETURNS SETOF public.user_invitations LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  RETURN QUERY UPDATE public.user_invitations
    SET token_hash = p_token_hash, expires_at = p_expires_at
    WHERE id = p_id AND accepted_at IS NULL AND revoked_at IS NULL
    RETURNING *;
END;
$$;--> statement-breakpoint
CREATE FUNCTION public.revoke_user_invitation(p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.user_invitations SET revoked_at = now()
    WHERE id = p_id AND accepted_at IS NULL AND revoked_at IS NULL;
  RETURN FOUND;
END;
$$;--> statement-breakpoint
CREATE FUNCTION public.accept_user_invitation(p_token_hash text, p_user_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  invitation public.user_invitations%ROWTYPE;
  account_email text;
BEGIN
  SELECT * INTO invitation FROM public.user_invitations
    WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITE_INVALID'; END IF;
  IF invitation.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'INVITE_REVOKED'; END IF;
  IF invitation.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'INVITE_USED'; END IF;
  IF invitation.expires_at <= now() THEN RAISE EXCEPTION 'INVITE_EXPIRED'; END IF;
  SELECT lower(email) INTO account_email FROM auth.users WHERE id = p_user_id;
  IF account_email IS NULL OR account_email <> lower(invitation.email) THEN
    RAISE EXCEPTION 'INVITE_EMAIL_MISMATCH';
  END IF;
  UPDATE public.user_invitations SET accepted_at = now() WHERE id = invitation.id;
  INSERT INTO public.budget_owners (user_id) VALUES (p_user_id) ON CONFLICT (user_id) DO NOTHING;
  IF invitation.role = 'admin' THEN
    INSERT INTO public.invite_admins (user_id) VALUES (p_user_id) ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN invitation.email;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_user_invitation(text, text, text, timestamptz, uuid) FROM PUBLIC, anon, authenticated;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resend_user_invitation(uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.revoke_user_invitation(uuid) FROM PUBLIC, anon, authenticated;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.accept_user_invitation(text, uuid) FROM PUBLIC, anon, authenticated;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_user_invitation(text, text, text, timestamptz, uuid) TO service_role;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resend_user_invitation(uuid, text, timestamptz) TO service_role;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.revoke_user_invitation(uuid) TO service_role;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.accept_user_invitation(text, uuid) TO service_role;