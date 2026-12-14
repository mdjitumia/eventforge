-- ============================================================================
-- EventForge Migration 003 (Step 3):
-- Project & Repository Submissions + Automated Pre-Evaluation Check Reports
-- Safe & idempotent: run directly in Supabase -> SQL Editor -> New query
-- ============================================================================

-- 1. Submissions table (1 living submission per verified registration, versioned via revision)
CREATE TABLE IF NOT EXISTS public.submissions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  event_title text NOT NULL,
  registration_id uuid NOT NULL REFERENCES public.registrations(id) ON DELETE CASCADE,
  team_name text NOT NULL,
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_by_email text NOT NULL,
  title text NOT NULL,
  tagline text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  repo_url text NOT NULL DEFAULT '',
  demo_url text NOT NULL DEFAULT '',
  video_url text NOT NULL DEFAULT '',
  slides_url text NOT NULL DEFAULT '',
  tech_stack text[] NOT NULL DEFAULT '{}'::text[],
  check_report jsonb NOT NULL DEFAULT '{}'::jsonb,
  check_score integer NOT NULL DEFAULT 0,
  check_status text NOT NULL DEFAULT 'warn' CHECK (check_status IN ('pass', 'warn', 'fail')),
  revision integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'flagged')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT submissions_pkey PRIMARY KEY (id),
  CONSTRAINT submissions_registration_unique UNIQUE (registration_id)
);

CREATE INDEX IF NOT EXISTS idx_submissions_org_event ON public.submissions (org_id, event_id);
CREATE INDEX IF NOT EXISTS idx_submissions_org_updated ON public.submissions (org_id, updated_at DESC);

-- 2. Row Level Security (reads allowed for org owner, org staff/judges, or team members; writes via RPC)
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ef_submissions_select ON public.submissions;
CREATE POLICY ef_submissions_select
  ON public.submissions
  FOR SELECT
  TO authenticated
  USING (
    public.ef_is_org_owner(org_id)
    OR EXISTS (
      SELECT 1 FROM public.org_members m
      WHERE m.org_id = submissions.org_id
        AND m.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.registration_emails re
      WHERE re.registration_id = submissions.registration_id
        AND re.org_id = submissions.org_id
        AND lower(re.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

-- 3. Helper to serialize a submission row to jsonb
CREATE OR REPLACE FUNCTION public.ef_submission_to_json(s public.submissions)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', s.id,
    'org_id', s.org_id,
    'event_id', s.event_id,
    'event_title', s.event_title,
    'registration_id', s.registration_id,
    'team_name', s.team_name,
    'submitted_by_email', s.submitted_by_email,
    'title', s.title,
    'tagline', s.tagline,
    'summary', s.summary,
    'repo_url', s.repo_url,
    'demo_url', s.demo_url,
    'video_url', s.video_url,
    'slides_url', s.slides_url,
    'tech_stack', to_jsonb(s.tech_stack),
    'check_report', s.check_report,
    'check_score', s.check_score,
    'check_status', s.check_status,
    'revision', s.revision,
    'status', s.status,
    'created_at', s.created_at,
    'updated_at', s.updated_at
  );
$$;

-- 4. RPC: Authenticated participant fetches ONLY their own team submissions for an org slug
CREATE OR REPLACE FUNCTION public.ef_my_submissions(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_org public.organizations%ROWTYPE;
  v_rows jsonb;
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
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(
    jsonb_agg(public.ef_submission_to_json(s) ORDER BY s.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.submissions s
  WHERE s.org_id = v_org.id
    AND EXISTS (
      SELECT 1 FROM public.registration_emails re
      WHERE re.registration_id = s.registration_id
        AND re.org_id = v_org.id
        AND lower(re.email) = v_email
    );

  RETURN v_rows;
END;
$$;

-- 5. RPC: Participant creates or updates a project submission for a verified team registration
CREATE OR REPLACE FUNCTION public.ef_upsert_submission(
  p_slug text,
  p_registration_id uuid,
  p_title text,
  p_tagline text DEFAULT '',
  p_summary text DEFAULT '',
  p_repo_url text DEFAULT '',
  p_demo_url text DEFAULT '',
  p_video_url text DEFAULT '',
  p_slides_url text DEFAULT '',
  p_tech_stack text[] DEFAULT '{}'::text[],
  p_check_report jsonb DEFAULT '{}'::jsonb,
  p_check_score integer DEFAULT 0,
  p_check_status text DEFAULT 'warn'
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
  v_reg public.registrations%ROWTYPE;
  v_title text := trim(coalesce(p_title, ''));
  v_check_status text := lower(trim(coalesce(p_check_status, 'warn')));
  v_score integer := greatest(0, least(100, coalesce(p_check_score, 0)));
  v_row public.submissions%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF length(v_title) < 3 THEN
    RAISE EXCEPTION 'Project title must be at least 3 characters.';
  END IF;

  IF v_check_status NOT IN ('pass', 'warn', 'fail') THEN
    v_check_status := 'warn';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.';
  END IF;

  SELECT * INTO v_reg
  FROM public.registrations
  WHERE id = p_registration_id
    AND org_id = v_org.id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration not found for this organization.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.registration_emails re
    WHERE re.registration_id = v_reg.id
      AND re.org_id = v_org.id
      AND lower(re.email) = v_email
  ) THEN
    RAISE EXCEPTION 'You are not listed as a member of this team registration.';
  END IF;

  IF v_reg.status <> 'verified' THEN
    RAISE EXCEPTION 'Project submissions unlock once your registration is verified by the organizers.';
  END IF;

  INSERT INTO public.submissions (
    org_id,
    event_id,
    event_title,
    registration_id,
    team_name,
    submitted_by,
    submitted_by_email,
    title,
    tagline,
    summary,
    repo_url,
    demo_url,
    video_url,
    slides_url,
    tech_stack,
    check_report,
    check_score,
    check_status,
    revision,
    status,
    updated_at
  )
  VALUES (
    v_org.id,
    v_reg.event_id,
    v_reg.event_title,
    v_reg.id,
    v_reg.team_name,
    v_uid,
    v_email,
    v_title,
    trim(coalesce(p_tagline, '')),
    trim(coalesce(p_summary, '')),
    trim(coalesce(p_repo_url, '')),
    trim(coalesce(p_demo_url, '')),
    trim(coalesce(p_video_url, '')),
    trim(coalesce(p_slides_url, '')),
    coalesce(p_tech_stack, '{}'::text[]),
    coalesce(p_check_report, '{}'::jsonb),
    v_score,
    v_check_status,
    1,
    'submitted',
    now()
  )
  ON CONFLICT (registration_id) DO UPDATE
    SET submitted_by = EXCLUDED.submitted_by,
        submitted_by_email = EXCLUDED.submitted_by_email,
        title = EXCLUDED.title,
        tagline = EXCLUDED.tagline,
        summary = EXCLUDED.summary,
        repo_url = EXCLUDED.repo_url,
        demo_url = EXCLUDED.demo_url,
        video_url = EXCLUDED.video_url,
        slides_url = EXCLUDED.slides_url,
        tech_stack = EXCLUDED.tech_stack,
        check_report = EXCLUDED.check_report,
        check_score = EXCLUDED.check_score,
        check_status = EXCLUDED.check_status,
        revision = public.submissions.revision + 1,
        status = 'submitted',
        updated_at = now()
  RETURNING * INTO v_row;

  RETURN public.ef_submission_to_json(v_row);
END;
$$;

-- 6. RPC: Org Owner / Organizer lists all submissions for their organization
CREATE OR REPLACE FUNCTION public.ef_org_submissions(p_org_id uuid)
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
    RAISE EXCEPTION 'Only organization owners or organizers can view all submissions.';
  END IF;

  SELECT coalesce(
    jsonb_agg(public.ef_submission_to_json(s) ORDER BY s.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.submissions s
  WHERE s.org_id = p_org_id;

  RETURN v_rows;
END;
$$;

-- 7. RPC: Org Owner toggles submission status ('submitted' | 'flagged')
CREATE OR REPLACE FUNCTION public.ef_set_submission_status(p_submission_id uuid, p_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_status text := lower(trim(coalesce(p_status, '')));
  v_row public.submissions%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF v_status NOT IN ('submitted', 'flagged') THEN
    RAISE EXCEPTION 'Invalid submission status.';
  END IF;

  SELECT * INTO v_row FROM public.submissions WHERE id = p_submission_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.';
  END IF;

  IF NOT public.ef_is_org_owner(v_row.org_id) THEN
    RAISE EXCEPTION 'Only the organization owner can update submission status.';
  END IF;

  UPDATE public.submissions
  SET status = v_status, updated_at = now()
  WHERE id = p_submission_id
  RETURNING * INTO v_row;

  RETURN public.ef_submission_to_json(v_row);
END;
$$;

-- 8. RPC: Org Owner deletes a submission
CREATE OR REPLACE FUNCTION public.ef_delete_submission(p_submission_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  SELECT org_id INTO v_org_id FROM public.submissions WHERE id = p_submission_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.';
  END IF;

  IF NOT public.ef_is_org_owner(v_org_id) THEN
    RAISE EXCEPTION 'Only the organization owner can delete submissions.';
  END IF;

  DELETE FROM public.submissions WHERE id = p_submission_id;
END;
$$;

-- 9. Permissions
GRANT EXECUTE ON FUNCTION public.ef_my_submissions(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_upsert_submission(text, uuid, text, text, text, text, text, text, text, text[], jsonb, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_org_submissions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_set_submission_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_delete_submission(uuid) TO authenticated;
