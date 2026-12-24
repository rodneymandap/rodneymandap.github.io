CREATE OR REPLACE FUNCTION public.reset_budget_assignments(p_month date, p_assignments jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  item record;
  item_count integer;
  distinct_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_month IS NULL OR extract(day FROM p_month) <> 1
    OR p_assignments IS NULL OR jsonb_typeof(p_assignments) <> 'array'
    OR jsonb_array_length(p_assignments) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Invalid assignment selection';
  END IF;
  SELECT count(*), count(DISTINCT category_id) INTO item_count, distinct_count
  FROM jsonb_to_recordset(p_assignments) AS items(category_id uuid, expected_amount bigint);
  IF item_count <> distinct_count OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_assignments) AS items(category_id uuid, expected_amount bigint)
    WHERE category_id IS NULL OR expected_amount IS NULL OR expected_amount = 0
  ) THEN RAISE EXCEPTION 'Invalid assignment selection'; END IF;
  FOR item IN
    SELECT category_id, expected_amount
    FROM jsonb_to_recordset(p_assignments) AS items(category_id uuid, expected_amount bigint)
    ORDER BY category_id
  LOOP
    PERFORM public.set_budget_assignment(item.category_id, p_month, 0, item.expected_amount);
  END LOOP;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reset_budget_assignments(date, jsonb) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reset_budget_assignments(date, jsonb) TO authenticated;
