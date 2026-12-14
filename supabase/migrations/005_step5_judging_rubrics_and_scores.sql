-- ============================================================================
-- EventForge Migration 005 (Step 5):
-- Judge Scoring Workbench, Custom Event Rubrics, Score Lock & Owner Unlock
-- Safe & idempotent: run directly in Supabase -> SQL Editor -> New query
-- ============================================================================

-- 1. Custom Event Rubrics (optional per org + event; app falls back to default 100-pt rubric)
CREATE TABLE IF NOT EXISTS public.event_rubrics (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  criteria jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_rubrics_pkey PRIMARY KEY (id),
  CONSTRAINT event_rubrics_org_event_key UNIQUE (org_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_event_rubrics_org ON public.event_rubrics (org_id);

-- 2. Judge Scores (1 score sheet per judge per submission, with Score Lock & Owner Unlock audit)
CREATE TABLE IF NOT EXISTS public.judge_scores (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL REFERENCES public.registrations(id) ON DELETE CASCADE,
  judge_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  judge_email text NOT NULL,
  judge_name text NOT NULL,
  criteria_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_score numeric(6,2) NOT NULL DEFAULT 0,
  max_possible numeric(6,2) NOT NULL DEFAULT 100,
  feedback text NOT NULL DEFAULT '',
  is_locked boolean NOT NULL DEFAULT false,
  locked_at timestamptz,
  unlocked_by text,
  unlocked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT judge_scores_pkey PRIMARY KEY (id),
  CONSTRAINT judge_scores_sub_judge_key UNIQUE (submission_id, judge_user_id)
);

CREATE INDEX IF NOT EXISTS idx_judge_scores_org_event ON public.judge_scores (org_id, event_id);
CREATE INDEX IF NOT EXISTS idx_judge_scores_sub ON public.judge_scores (submission_id);

-- 3. Row Level Security
ALTER TABLE public.event_rubrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.judge_scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ef_event_rubrics_select ON public.event_rubrics;
CREATE POLICY ef_event_rubrics_select
  ON public.event_rubrics
  FOR SELECT
  TO authenticated
  USING (
    public.ef_is_org_owner(org_id)
    OR EXISTS (
      SELECT 1 FROM public.org_members m
      WHERE m.org_id = event_rubrics.org_id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS ef_judge_scores_select ON public.judge_scores;
CREATE POLICY ef_judge_scores_select
  ON public.judge_scores
  FOR SELECT
  TO authenticated
  USING (
    judge_user_id = auth.uid()
    OR public.ef_is_org_owner(org_id)
    OR EXISTS (
      SELECT 1 FROM public.org_members m
      WHERE m.org_id = judge_scores.org_id
        AND m.user_id = auth.uid()
        AND m.role IN ('owner', 'organizer')
    )
  );

-- 4. JSON serializer for judge_scores
CREATE OR REPLACE FUNCTION public.ef_judge_score_to_json(sc public.judge_scores)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', sc.id,
    'org_id', sc.org_id,
    'event_id', sc.event_id,
    'submission_id', sc.submission_id,
    'registration_id', sc.registration_id,
    'judge_user_id', sc.judge_user_id,
    'judge_email', sc.judge_email,
    'judge_name', sc.judge_name,
    'criteria_scores', sc.criteria_scores,
    'total_score', sc.total_score,
    'max_possible', sc.max_possible,
    'feedback', sc.feedback,
    'is_locked', sc.is_locked,
    'locked_at', sc.locked_at,
    'unlocked_by', sc.unlocked_by,
    'unlocked_at', sc.unlocked_at,
    'created_at', sc.created_at,
    'updated_at', sc.updated_at
  );
$$;

-- 5. RPC: Judge / Staff fetches assigned submissions, rubrics, and their own scores
CREATE OR REPLACE FUNCTION public.ef_judge_workbench_data(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_org public.organizations%ROWTYPE;
  v_is_owner boolean := false;
  v_role text;
  v_assigned text[] := '{}'::text[];
  v_subs jsonb;
  v_rubrics jsonb;
  v_scores jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.';
  END IF;

  v_is_owner := (v_org.owner_id = v_uid);

  IF v_is_owner THEN
    v_role := 'owner';
    v_assigned := '{}'::text[];
  ELSE
    SELECT m.role INTO v_role
    FROM public.org_members m
    WHERE m.org_id = v_org.id AND m.user_id = v_uid;

    IF v_role IS NULL OR v_role NOT IN ('owner', 'organizer', 'judge') THEN
      RAISE EXCEPTION 'Judge or organizer access required.';
    END IF;

    SELECT coalesce(i.assigned_events, '{}'::text[]) INTO v_assigned
    FROM public.org_invites i
    WHERE i.org_id = v_org.id
      AND lower(i.email) = v_email
      AND i.status <> 'revoked'
    LIMIT 1;
    v_assigned := coalesce(v_assigned, '{}'::text[]);
  END IF;

  SELECT coalesce(
    jsonb_agg(public.ef_submission_to_json(s) ORDER BY s.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_subs
  FROM public.submissions s
  WHERE s.org_id = v_org.id
    AND (cardinality(v_assigned) = 0 OR s.event_id = ANY(v_assigned));

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'event_id', r.event_id,
        'criteria', r.criteria,
        'updated_at', r.updated_at
      )
    ),
    '[]'::jsonb
  )
  INTO v_rubrics
  FROM public.event_rubrics r
  WHERE r.org_id = v_org.id;

  SELECT coalesce(
    jsonb_agg(public.ef_judge_score_to_json(sc) ORDER BY sc.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_scores
  FROM public.judge_scores sc
  WHERE sc.org_id = v_org.id
    AND sc.judge_user_id = v_uid;

  RETURN jsonb_build_object(
    'submissions', v_subs,
    'rubrics', v_rubrics,
    'my_scores', v_scores
  );
END;
$$;

-- 6. RPC: Judge saves draft or locks final score (DB strictly enforces lock!)
CREATE OR REPLACE FUNCTION public.ef_save_judge_score(
  p_slug text,
  p_submission_id uuid,
  p_criteria_scores jsonb,
  p_total_score numeric,
  p_max_possible numeric,
  p_feedback text DEFAULT '',
  p_lock boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_org public.organizations%ROWTYPE;
  v_sub public.submissions%ROWTYPE;
  v_existing public.judge_scores%ROWTYPE;
  v_is_owner boolean := false;
  v_role text;
  v_name text;
  v_assigned text[] := '{}'::text[];
  v_row public.judge_scores%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.';
  END IF;

  SELECT * INTO v_sub
  FROM public.submissions
  WHERE id = p_submission_id AND org_id = v_org.id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.';
  END IF;

  v_is_owner := (v_org.owner_id = v_uid);
  IF v_is_owner THEN
    v_role := 'owner';
    v_name := coalesce(nullif(trim(v_org.owner_name), ''), split_part(v_email, '@', 1));
  ELSE
    SELECT m.role, m.name INTO v_role, v_name
    FROM public.org_members m
    WHERE m.org_id = v_org.id AND m.user_id = v_uid;

    IF v_role IS NULL OR v_role NOT IN ('owner', 'organizer', 'judge') THEN
      RAISE EXCEPTION 'Only assigned judges or organizers can score submissions.';
    END IF;

    SELECT coalesce(i.assigned_events, '{}'::text[]) INTO v_assigned
    FROM public.org_invites i
    WHERE i.org_id = v_org.id
      AND lower(i.email) = v_email
      AND i.status <> 'revoked'
    LIMIT 1;
    v_assigned := coalesce(v_assigned, '{}'::text[]);

    IF cardinality(v_assigned) > 0 AND NOT (v_sub.event_id = ANY(v_assigned)) THEN
      RAISE EXCEPTION 'You are not assigned to judge this event.';
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM public.judge_scores
  WHERE submission_id = v_sub.id AND judge_user_id = v_uid;

  IF FOUND AND v_existing.is_locked THEN
    RAISE EXCEPTION 'This score is locked. Ask the organization owner to unlock it before making changes.';
  END IF;

  INSERT INTO public.judge_scores (
    org_id, event_id, submission_id, registration_id,
    judge_user_id, judge_email, judge_name,
    criteria_scores, total_score, max_possible, feedback,
    is_locked, locked_at, updated_at
  )
  VALUES (
    v_org.id,
    v_sub.event_id,
    v_sub.id,
    v_sub.registration_id,
    v_uid,
    v_email,
    coalesce(nullif(trim(v_name), ''), split_part(v_email, '@', 1)),
    coalesce(p_criteria_scores, '{}'::jsonb),
    greatest(0, coalesce(p_total_score, 0)),
    greatest(1, coalesce(p_max_possible, 100)),
    trim(coalesce(p_feedback, '')),
    coalesce(p_lock, false),
    CASE WHEN coalesce(p_lock, false) THEN now() ELSE NULL END,
    now()
  )
  ON CONFLICT (submission_id, judge_user_id) DO UPDATE
    SET criteria_scores = EXCLUDED.criteria_scores,
        total_score = EXCLUDED.total_score,
        max_possible = EXCLUDED.max_possible,
        feedback = EXCLUDED.feedback,
        is_locked = EXCLUDED.is_locked,
        locked_at = CASE WHEN EXCLUDED.is_locked THEN now() ELSE NULL END,
        updated_at = now()
  RETURNING * INTO v_row;

  RETURN public.ef_judge_score_to_json(v_row);
END;
$$;

-- 7. RPC: Org Owner fetches complete judging overview (submissions + rubrics + all judge scores)
CREATE OR REPLACE FUNCTION public.ef_org_judging_overview(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_subs jsonb;
  v_rubrics jsonb;
  v_scores jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF NOT (
    public.ef_is_org_owner(p_org_id)
    OR EXISTS (
      SELECT 1 FROM public.org_members m
      WHERE m.org_id = p_org_id
        AND m.user_id = v_uid
        AND m.role IN ('owner', 'organizer')
    )
  ) THEN
    RAISE EXCEPTION 'Only organization owners or organizers can view judging oversight.';
  END IF;

  SELECT coalesce(
    jsonb_agg(public.ef_submission_to_json(s) ORDER BY s.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_subs
  FROM public.submissions s
  WHERE s.org_id = p_org_id;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'event_id', r.event_id,
        'criteria', r.criteria,
        'updated_at', r.updated_at
      )
    ),
    '[]'::jsonb
  )
  INTO v_rubrics
  FROM public.event_rubrics r
  WHERE r.org_id = p_org_id;

  SELECT coalesce(
    jsonb_agg(public.ef_judge_score_to_json(sc) ORDER BY sc.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_scores
  FROM public.judge_scores sc
  WHERE sc.org_id = p_org_id;

  RETURN jsonb_build_object(
    'submissions', v_subs,
    'rubrics', v_rubrics,
    'scores', v_scores
  );
END;
$$;

-- 8. RPC: Org Owner saves custom rubric criteria for an event
CREATE OR REPLACE FUNCTION public.ef_upsert_event_rubric(
  p_org_id uuid,
  p_event_id text,
  p_criteria jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.event_rubrics%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF NOT public.ef_is_org_owner(p_org_id) THEN
    RAISE EXCEPTION 'Only the organization owner can edit event rubrics.';
  END IF;

  IF jsonb_typeof(coalesce(p_criteria, '[]'::jsonb)) <> 'array' OR jsonb_array_length(coalesce(p_criteria, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'Rubric must contain at least one scoring criterion.';
  END IF;

  INSERT INTO public.event_rubrics (org_id, event_id, criteria, updated_at)
  VALUES (p_org_id, trim(p_event_id), p_criteria, now())
  ON CONFLICT (org_id, event_id) DO UPDATE
    SET criteria = EXCLUDED.criteria,
        updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'event_id', v_row.event_id,
    'criteria', v_row.criteria,
    'updated_at', v_row.updated_at
  );
END;
$$;

-- 9. RPC: Org Owner unlocks a locked judge score (audited in audit_logs)
CREATE OR REPLACE FUNCTION public.ef_unlock_judge_score(p_score_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_org_name text;
  v_row public.judge_scores%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_row FROM public.judge_scores WHERE id = p_score_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Score record not found.';
  END IF;

  IF NOT public.ef_is_org_owner(v_row.org_id) THEN
    RAISE EXCEPTION 'Only the organization owner can unlock locked judge scores.';
  END IF;

  UPDATE public.judge_scores
  SET is_locked = false,
      unlocked_by = v_email,
      unlocked_at = now(),
      updated_at = now()
  WHERE id = p_score_id
  RETURNING * INTO v_row;

  SELECT coalesce(draft->'site'->'branding'->>'orgName', slug) INTO v_org_name
  FROM public.organizations WHERE id = v_row.org_id;

  INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
  VALUES (
    v_email,
    v_row.org_id,
    v_org_name,
    'score.unlock',
    format('Unlocked score by %s for submission %s', v_row.judge_email, v_row.submission_id)
  );

  RETURN public.ef_judge_score_to_json(v_row);
END;
$$;

-- 10. Permissions
GRANT EXECUTE ON FUNCTION public.ef_judge_workbench_data(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_save_judge_score(text, uuid, jsonb, numeric, numeric, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_org_judging_overview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_upsert_event_rubric(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_unlock_judge_score(uuid) TO authenticated;
