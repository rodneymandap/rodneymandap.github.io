-- Run inside a transaction after loading 0022_move_budget_category.sql; all fixtures are rolled back.
INSERT INTO auth.users (id) VALUES
  ('f0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000002');
INSERT INTO public.budget_owners (user_id) VALUES
  ('f0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000002');
INSERT INTO public.budget_category_groups (id, user_id, name, sort_order) VALUES
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'Source', 0),
  ('f1000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'Target', 1),
  ('f1000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000001', 'Empty', 2),
  ('f1000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000002', 'Other owner', 0);
INSERT INTO public.budget_categories (id, user_id, group_id, name, sort_order) VALUES
  ('f2000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'Move', 0),
  ('f2000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'Remaining', 1),
  ('f2000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002', 'Existing', 0);
INSERT INTO public.budget_assignments (user_id, category_id, month, amount)
VALUES ('f0000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001', '2026-01-01', 6000);
INSERT INTO public.budget_accounts (id, user_id, name)
VALUES ('f3000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'Test account');
INSERT INTO public.budget_transactions (id, user_id, account_id, category_id, date, description, amount, kind)
VALUES ('f4000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
  'f3000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001', '2026-01-02', 'Test', 2000, 'expense');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
DO $$
DECLARE
  source uuid := 'f1000000-0000-4000-8000-000000000001';
  target uuid := 'f1000000-0000-4000-8000-000000000002';
  empty_group uuid := 'f1000000-0000-4000-8000-000000000003';
  foreign_group uuid := 'f1000000-0000-4000-8000-000000000004';
  moved uuid := 'f2000000-0000-4000-8000-000000000001';
  remaining uuid := 'f2000000-0000-4000-8000-000000000002';
  existing uuid := 'f2000000-0000-4000-8000-000000000003';
BEGIN
  PERFORM public.move_budget_category(moved, source, target, 0, ARRAY[moved, remaining], ARRAY[existing]);
  IF (SELECT array_agg(id ORDER BY sort_order, id) FROM public.budget_categories WHERE group_id = source) IS DISTINCT FROM ARRAY[remaining]
     OR (SELECT array_agg(id ORDER BY sort_order, id) FROM public.budget_categories WHERE group_id = target) IS DISTINCT FROM ARRAY[moved, existing]
     OR NOT EXISTS (SELECT 1 FROM public.budget_assignments WHERE category_id = moved AND amount = 6000)
     OR NOT EXISTS (SELECT 1 FROM public.budget_transactions WHERE category_id = moved AND amount = 2000) THEN
    RAISE EXCEPTION 'Move order or linked data preservation failed';
  END IF;
  BEGIN
    PERFORM public.move_budget_category(moved, target, empty_group, 0, ARRAY[existing], ARRAY[]::uuid[]);
    RAISE EXCEPTION 'Stale move unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Categories changed elsewhere%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.move_budget_category(moved, target, foreign_group, 0, ARRAY[moved, existing], ARRAY[]::uuid[]);
    RAISE EXCEPTION 'Cross-owner move unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Category group not found' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.move_budget_category(moved, target, empty_group, 1, ARRAY[moved, existing], ARRAY[]::uuid[]);
    RAISE EXCEPTION 'Invalid index unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Invalid category move' THEN RAISE; END IF;
  END;
  PERFORM public.move_budget_category(moved, target, empty_group, 0, ARRAY[moved, existing], ARRAY[]::uuid[]);
  IF NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE id = moved AND group_id = empty_group AND sort_order = 0)
     OR NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE id = existing AND group_id = target AND sort_order = 0) THEN
    RAISE EXCEPTION 'Move to empty group failed';
  END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
DO $$ BEGIN
  BEGIN
    PERFORM public.move_budget_category(
      'f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000003',
      'f1000000-0000-4000-8000-000000000002', 0, ARRAY[]::uuid[], ARRAY[]::uuid[]
    );
    RAISE EXCEPTION 'Unauthorized move unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Not authorized' THEN RAISE; END IF;
  END;
END $$;
ROLLBACK;
