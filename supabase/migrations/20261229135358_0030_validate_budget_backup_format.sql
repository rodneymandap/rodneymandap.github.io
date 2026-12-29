ALTER FUNCTION public.restore_budget_backup(jsonb) RENAME TO restore_budget_backup_unchecked;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.restore_budget_backup_unchecked(jsonb) FROM public, anon, authenticated;--> statement-breakpoint
CREATE FUNCTION public.restore_budget_backup(p_backup jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF jsonb_typeof(p_backup) IS DISTINCT FROM 'object'
    OR p_backup->>'format' IS DISTINCT FROM 'budget-tracker-backup'
    OR p_backup->>'schema_version' IS DISTINCT FROM '1'
    OR jsonb_typeof(p_backup->'data') IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_backup->'exported_at') IS DISTINCT FROM 'string' THEN
    RAISE EXCEPTION 'Unsupported or malformed Budget Tracker backup';
  END IF;
  BEGIN
    PERFORM (p_backup->>'exported_at')::timestamp with time zone;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Backup export timestamp is invalid';
  END;
  RETURN public.restore_budget_backup_unchecked(p_backup);
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.restore_budget_backup(jsonb) FROM public, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.restore_budget_backup(jsonb) TO authenticated;
