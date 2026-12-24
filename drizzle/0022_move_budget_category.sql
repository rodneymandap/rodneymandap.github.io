-- Custom SQL migration file, put your code below! --
CREATE OR REPLACE FUNCTION public.move_budget_category(
  p_category_id uuid,
  p_source_group_id uuid,
  p_target_group_id uuid,
  p_target_index integer,
  p_expected_source_ids uuid[],
  p_expected_target_ids uuid[]
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  source_ids uuid[];
  target_ids uuid[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_source_group_id IS NULL OR p_target_group_id IS NULL OR p_source_group_id = p_target_group_id THEN
    RAISE EXCEPTION 'Choose a different category group';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  IF (SELECT count(*) FROM public.budget_category_groups
      WHERE user_id = auth.uid() AND id IN (p_source_group_id, p_target_group_id)) <> 2 THEN
    RAISE EXCEPTION 'Category group not found';
  END IF;
  SELECT COALESCE(array_agg(id ORDER BY sort_order, id), ARRAY[]::uuid[]) INTO source_ids
  FROM public.budget_categories WHERE user_id = auth.uid() AND group_id = p_source_group_id;
  SELECT COALESCE(array_agg(id ORDER BY sort_order, id), ARRAY[]::uuid[]) INTO target_ids
  FROM public.budget_categories WHERE user_id = auth.uid() AND group_id = p_target_group_id;
  IF source_ids IS DISTINCT FROM p_expected_source_ids OR target_ids IS DISTINCT FROM p_expected_target_ids THEN
    RAISE EXCEPTION 'Categories changed elsewhere. Reload and try again.';
  END IF;
  IF p_category_id IS NULL OR array_position(source_ids, p_category_id) IS NULL
     OR p_target_index IS NULL OR p_target_index < 0 OR p_target_index > cardinality(target_ids) THEN
    RAISE EXCEPTION 'Invalid category move';
  END IF;
  source_ids := array_remove(source_ids, p_category_id);
  target_ids := COALESCE(target_ids[1:p_target_index], ARRAY[]::uuid[])
    || ARRAY[p_category_id]
    || COALESCE(target_ids[p_target_index + 1:cardinality(target_ids)], ARRAY[]::uuid[]);
  UPDATE public.budget_categories SET group_id = p_target_group_id
  WHERE user_id = auth.uid() AND id = p_category_id AND group_id = p_source_group_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Categories changed elsewhere. Reload and try again.'; END IF;
  UPDATE public.budget_categories AS category SET sort_order = positions.ordinality - 1
  FROM unnest(source_ids) WITH ORDINALITY AS positions(id, ordinality)
  WHERE category.user_id = auth.uid() AND category.group_id = p_source_group_id AND category.id = positions.id;
  UPDATE public.budget_categories AS category SET sort_order = positions.ordinality - 1
  FROM unnest(target_ids) WITH ORDINALITY AS positions(id, ordinality)
  WHERE category.user_id = auth.uid() AND category.group_id = p_target_group_id AND category.id = positions.id;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.move_budget_category(uuid, uuid, uuid, integer, uuid[], uuid[]) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.move_budget_category(uuid, uuid, uuid, integer, uuid[], uuid[]) TO authenticated;