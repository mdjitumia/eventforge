-- ============================================================================
-- EventForge Migration 006 (Step 6):
-- Approve & Publish Official Results + Public Event Leaderboard
-- Safe & idempotent: run directly in Supabase -> SQL Editor -> New query
-- ============================================================================

-- 1. Published Results table (1 official approved leaderboard snapshot per org + event)
CREATE TABLE IF NOT EXISTS public.published_results (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  event_title text NOT NULL,
  is_published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  published_by text,
  announcement text NOT NULL DEFAULT '',
  rankings jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT published_results_pkey PRIMARY KEY (id),
  CONSTRAINT published_results_org_event_key UNIQUE (org_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_published_results_org_pub
  ON public.published_results (org_id, is_published);

-- 2. Row Level Security
ALTER TABLE public.published_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ef_published_results_public_select ON public.published_results;
CREATE POLICY ef_published_results_public_select
  ON public.published_results
  FOR SELECT
  TO anon, authenticated
  USING (
    is_published = true
    OR public.ef_is_org_owner(org_id)
  );

-- 3. JSON serializer
CREATE OR REPLACE FUNCTION public.ef_published_result_to_json(pr public.published_results)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', pr.id,
    'org_id', pr.org_id,
    'event_id', pr.event_id,
    'event_title', pr.event_title,
    'is_published', pr.is_published,
    'published_at', pr.published_at,
    'published_by', pr.published_by,
    'announcement', pr.announcement,
    'rankings', pr.rankings,
    'updated_at', pr.updated_at
  );
$$;

-- 4. RPC: Org Owner approves and publishes official leaderboard for an event
CREATE OR REPLACE FUNCTION public.ef_publish_event_results(
  p_org_id uuid,
  p_event_id text,
  p_event_title text,
  p_announcement text DEFAULT '',
  p_include_drafts boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_org_name text;
  v_rankings jsonb;
  v_row public.published_results%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF NOT public.ef_is_org_owner(p_org_id) THEN
    RAISE EXCEPTION 'Only the organization owner can approve and publish official results.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  WITH agg AS (
    SELECT
      s.id AS submission_id,
      s.registration_id,
      s.team_name,
      s.title AS project_title,
      s.tagline,
      s.repo_url,
      s.demo_url,
      s.tech_stack,
      s.check_score,
      s.check_status,
      s.updated_at,
      round(avg(sc.total_score)::numeric, 2) AS avg_score,
      round(avg(sc.max_possible)::numeric, 2) AS max_possible,
      count(sc.id)::integer AS judge_count,
      count(sc.id) FILTER (WHERE sc.is_locked)::integer AS locked_count
    FROM public.submissions s
    JOIN public.judge_scores sc
      ON sc.submission_id = s.id
     AND sc.org_id = p_org_id
     AND (sc.is_locked = true OR coalesce(p_include_drafts, false) = true)
    WHERE s.org_id = p_org_id
      AND s.event_id = trim(p_event_id)
    GROUP BY s.id
  ),
  ranked AS (
    SELECT
      row_number() OVER (ORDER BY avg_score DESC, check_score DESC, updated_at ASC)::integer AS rank_num,
      *
    FROM agg
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'rank', r.rank_num,
        'submission_id', r.submission_id,
        'registration_id', r.registration_id,
        'team_name', r.team_name,
        'project_title', r.project_title,
        'tagline', r.tagline,
        'repo_url', r.repo_url,
        'demo_url', r.demo_url,
        'tech_stack', to_jsonb(r.tech_stack),
        'avg_score', r.avg_score,
        'max_possible', r.max_possible,
        'judge_count', r.judge_count,
        'locked_count', r.locked_count,
        'check_score', r.check_score,
        'award_label', CASE
          WHEN r.rank_num = 1 THEN '1st Place · Champion'
          WHEN r.rank_num = 2 THEN '2nd Place · 1st Runner-Up'
          WHEN r.rank_num = 3 THEN '3rd Place · 2nd Runner-Up'
          ELSE 'Finalist'
        END
      )
      ORDER BY r.rank_num ASC
    ),
    '[]'::jsonb
  )
  INTO v_rankings
  FROM ranked r;

  IF jsonb_array_length(v_rankings) = 0 THEN
    RAISE EXCEPTION 'No eligible judge scores found for this event. Have judges lock their scores first (or enable draft inclusion).';
  END IF;

  INSERT INTO public.published_results (
    org_id, event_id, event_title, is_published, published_at, published_by, announcement, rankings, updated_at
  )
  VALUES (
    p_org_id,
    trim(p_event_id),
    coalesce(nullif(trim(p_event_title), ''), trim(p_event_id)),
    true,
    now(),
    v_email,
    trim(coalesce(p_announcement, '')),
    v_rankings,
    now()
  )
  ON CONFLICT (org_id, event_id) DO UPDATE
    SET event_title = EXCLUDED.event_title,
        is_published = true,
        published_at = now(),
        published_by = EXCLUDED.published_by,
        announcement = EXCLUDED.announcement,
        rankings = EXCLUDED.rankings,
        updated_at = now()
  RETURNING * INTO v_row;

  SELECT coalesce(draft->'site'->'branding'->>'orgName', slug) INTO v_org_name
  FROM public.organizations WHERE id = p_org_id;

  INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
  VALUES (
    v_email,
    p_org_id,
    v_org_name,
    'results.publish',
    format('Published leaderboard for %s (%s ranked teams)', v_row.event_title, jsonb_array_length(v_rankings))
  );

  RETURN public.ef_published_result_to_json(v_row);
END;
$$;

-- 5. RPC: Org Owner unpublishes results for an event
CREATE OR REPLACE FUNCTION public.ef_unpublish_event_results(
  p_org_id uuid,
  p_event_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_org_name text;
  v_row public.published_results%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF NOT public.ef_is_org_owner(p_org_id) THEN
    RAISE EXCEPTION 'Only the organization owner can unpublish results.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  UPDATE public.published_results
  SET is_published = false, updated_at = now()
  WHERE org_id = p_org_id AND event_id = trim(p_event_id)
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Published result record not found.';
  END IF;

  SELECT coalesce(draft->'site'->'branding'->>'orgName', slug) INTO v_org_name
  FROM public.organizations WHERE id = p_org_id;

  INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
  VALUES (
    v_email,
    p_org_id,
    v_org_name,
    'results.unpublish',
    format('Unpublished leaderboard for %s', v_row.event_title)
  );

  RETURN public.ef_published_result_to_json(v_row);
END;
$$;

-- 6. RPC: Org Owner lists all result publish records for their org
CREATE OR REPLACE FUNCTION public.ef_org_published_results(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rows jsonb;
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
    RAISE EXCEPTION 'Only organization owners or organizers can view result publication status.';
  END IF;

  SELECT coalesce(
    jsonb_agg(public.ef_published_result_to_json(pr) ORDER BY pr.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.published_results pr
  WHERE pr.org_id = p_org_id;

  RETURN v_rows;
END;
$$;

-- 7. RPC: Public visitors fetch all officially published leaderboards for an org slug
CREATE OR REPLACE FUNCTION public.ef_public_leaderboard(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_rows jsonb;
BEGIN
  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active'
    AND published IS NOT NULL;

  IF NOT FOUND THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(
    jsonb_agg(public.ef_published_result_to_json(pr) ORDER BY pr.published_at DESC NULLS LAST),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.published_results pr
  WHERE pr.org_id = v_org.id
    AND pr.is_published = true;

  RETURN v_rows;
END;
$$;

-- 8. Permissions
GRANT EXECUTE ON FUNCTION public.ef_publish_event_results(uuid, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_unpublish_event_results(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_org_published_results(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_public_leaderboard(text) TO anon, authenticated;
