ALTER TABLE "budget_categories" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_category_groups" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
WITH ordered AS (
  SELECT id, row_number() OVER (PARTITION BY user_id, group_id ORDER BY name COLLATE "C", id) - 1 AS position
  FROM public.budget_categories
)
UPDATE public.budget_categories AS category
SET sort_order = ordered.position
FROM ordered
WHERE category.id = ordered.id;--> statement-breakpoint
WITH ordered AS (
  SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY name COLLATE "C", id) - 1 AS position
  FROM public.budget_category_groups
)
UPDATE public.budget_category_groups AS category_group
SET sort_order = ordered.position
FROM ordered
WHERE category_group.id = ordered.id;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.rename_budget_category(p_category_id uuid, p_expected_name text, p_name text)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE current_name text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter a category name of up to 100 characters'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  SELECT name INTO current_name FROM public.budget_categories
  WHERE user_id = auth.uid() AND id = p_category_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Category not found'; END IF;
  IF current_name IS DISTINCT FROM p_expected_name THEN RAISE EXCEPTION 'This category changed elsewhere. Reload and try again.'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.budget_categories
    WHERE user_id = auth.uid() AND id <> p_category_id AND lower(name) = lower(trim(p_name))
  ) THEN RAISE EXCEPTION 'A category with this name already exists'; END IF;
  UPDATE public.budget_categories SET name = trim(p_name)
  WHERE user_id = auth.uid() AND id = p_category_id;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.rename_budget_category(uuid, text, text) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.rename_budget_category(uuid, text, text) TO authenticated;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.set_budget_assignment(
  p_category_id uuid, p_month date, p_amount bigint, p_expected_amount bigint
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_amount IS NULL OR p_amount NOT BETWEEN -9007199254740991 AND 9007199254740991
    OR p_month IS NULL OR extract(day FROM p_month) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = auth.uid() AND id = p_category_id) THEN
    RAISE EXCEPTION 'Enter a valid assignment amount and month';
  END IF;
  IF p_expected_amount IS NULL THEN
    INSERT INTO public.budget_assignments (user_id, category_id, month, amount)
    VALUES (auth.uid(), p_category_id, p_month, p_amount)
    ON CONFLICT (user_id, category_id, month) DO NOTHING;
    IF NOT FOUND THEN RAISE EXCEPTION 'This assignment changed elsewhere. Reload and try again.'; END IF;
  ELSE
    UPDATE public.budget_assignments SET amount = p_amount
    WHERE user_id = auth.uid() AND category_id = p_category_id
      AND month = p_month AND amount = p_expected_amount;
    IF NOT FOUND THEN RAISE EXCEPTION 'This assignment changed elsewhere. Reload and try again.'; END IF;
  END IF;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.set_budget_assignment(uuid, date, bigint, bigint) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.set_budget_assignment(uuid, date, bigint, bigint) TO authenticated;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.reorder_budget_category_groups(p_group_ids uuid[], p_expected_group_ids uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE current_ids uuid[]; supplied_count bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  SELECT COALESCE(array_agg(id ORDER BY sort_order, id), ARRAY[]::uuid[]) INTO current_ids
  FROM public.budget_category_groups WHERE user_id = auth.uid();
  IF current_ids IS DISTINCT FROM p_expected_group_ids THEN RAISE EXCEPTION 'Category groups changed elsewhere. Reload and try again.'; END IF;
  SELECT count(DISTINCT id) INTO supplied_count FROM unnest(p_group_ids) AS items(id);
  IF p_group_ids IS NULL OR cardinality(p_group_ids) <> cardinality(current_ids) OR supplied_count <> cardinality(p_group_ids)
    OR EXISTS (SELECT id FROM unnest(p_group_ids) AS items(id) EXCEPT SELECT id FROM unnest(current_ids) AS items(id)) THEN
    RAISE EXCEPTION 'Invalid category group order';
  END IF;
  UPDATE public.budget_category_groups AS category_group
  SET sort_order = positions.ordinality - 1
  FROM unnest(p_group_ids) WITH ORDINALITY AS positions(id, ordinality)
  WHERE category_group.user_id = auth.uid() AND category_group.id = positions.id;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reorder_budget_category_groups(uuid[], uuid[]) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reorder_budget_category_groups(uuid[], uuid[]) TO authenticated;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.reorder_budget_categories(
  p_group_id uuid, p_category_ids uuid[], p_expected_category_ids uuid[]
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE current_ids uuid[]; supplied_count bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  SELECT COALESCE(array_agg(id ORDER BY sort_order, id), ARRAY[]::uuid[]) INTO current_ids
  FROM public.budget_categories WHERE user_id = auth.uid() AND group_id = p_group_id;
  IF current_ids IS DISTINCT FROM p_expected_category_ids THEN RAISE EXCEPTION 'Categories changed elsewhere. Reload and try again.'; END IF;
  SELECT count(DISTINCT id) INTO supplied_count FROM unnest(p_category_ids) AS items(id);
  IF p_category_ids IS NULL OR cardinality(p_category_ids) <> cardinality(current_ids) OR supplied_count <> cardinality(p_category_ids)
    OR EXISTS (SELECT id FROM unnest(p_category_ids) AS items(id) EXCEPT SELECT id FROM unnest(current_ids) AS items(id)) THEN
    RAISE EXCEPTION 'Invalid category order';
  END IF;
  UPDATE public.budget_categories AS category
  SET sort_order = positions.ordinality - 1
  FROM unnest(p_category_ids) WITH ORDINALITY AS positions(id, ordinality)
  WHERE category.user_id = auth.uid() AND category.group_id = p_group_id AND category.id = positions.id;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reorder_budget_categories(uuid, uuid[], uuid[]) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reorder_budget_categories(uuid, uuid[], uuid[]) TO authenticated;