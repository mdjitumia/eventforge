-- ============================================================================
-- EventForge Migration 004 (Step 4):
-- Smart Team Matching (Opt-In Skill Profiles & Teammate Proposals)
-- Safe & idempotent: run directly in Supabase -> SQL Editor -> New query
-- ============================================================================

-- 1. Opt-in Team Matching Profiles (1 profile per user per event within an org)
CREATE TABLE IF NOT EXISTS public.team_matching_profiles (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  event_title text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  display_name text NOT NULL,
  institution text NOT NULL DEFAULT '',
  role_title text NOT NULL DEFAULT '',
  skills text[] NOT NULL DEFAULT '{}'::text[],
  looking_for text[] NOT NULL DEFAULT '{}'::text[],
  bio text NOT NULL DEFAULT '',
  github_url text NOT NULL DEFAULT '',
  availability text NOT NULL DEFAULT 'full' CHECK (availability IN ('full', 'part', 'remote')),
  is_open boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_matching_profiles_pkey PRIMARY KEY (id),
  CONSTRAINT team_matching_profiles_org_event_user_key UNIQUE (org_id, event_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tm_profiles_org_event_open
  ON public.team_matching_profiles (org_id, event_id, is_open);

-- 2. Direct Teammate Proposals between opted-in participants
CREATE TABLE IF NOT EXISTS public.team_proposals (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  event_title text NOT NULL,
  sender_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_email text NOT NULL,
  sender_name text NOT NULL,
  receiver_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_email text NOT NULL,
  receiver_name text NOT NULL,
  proposed_team_name text NOT NULL DEFAULT '',
  message text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CONSTRAINT team_proposals_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_tm_proposals_org_sender ON public.team_proposals (org_id, sender_user_id);
CREATE INDEX IF NOT EXISTS idx_tm_proposals_org_receiver ON public.team_proposals (org_id, receiver_user_id);

-- 3. Row Level Security (reads scoped safely; all writes through SECURITY DEFINER RPCs)
ALTER TABLE public.team_matching_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_proposals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ef_tm_profiles_select ON public.team_matching_profiles;
CREATE POLICY ef_tm_profiles_select
  ON public.team_matching_profiles
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR is_open = true
    OR public.ef_is_org_owner(org_id)
  );

DROP POLICY IF EXISTS ef_tm_proposals_select ON public.team_proposals;
CREATE POLICY ef_tm_proposals_select
  ON public.team_proposals
  FOR SELECT
  TO authenticated
  USING (
    sender_user_id = auth.uid()
    OR receiver_user_id = auth.uid()
    OR public.ef_is_org_owner(org_id)
  );

-- 4. JSON serializers
CREATE OR REPLACE FUNCTION public.ef_tm_profile_to_json(p public.team_matching_profiles, include_email boolean DEFAULT false)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', p.id,
    'org_id', p.org_id,
    'event_id', p.event_id,
    'event_title', p.event_title,
    'user_id', p.user_id,
    'email', CASE WHEN include_email THEN p.email ELSE NULL END,
    'display_name', p.display_name,
    'institution', p.institution,
    'role_title', p.role_title,
    'skills', to_jsonb(p.skills),
    'looking_for', to_jsonb(p.looking_for),
    'bio', p.bio,
    'github_url', p.github_url,
    'availability', p.availability,
    'is_open', p.is_open,
    'created_at', p.created_at,
    'updated_at', p.updated_at
  );
$$;

CREATE OR REPLACE FUNCTION public.ef_tm_proposal_to_json(pr public.team_proposals, viewer_uid uuid)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', pr.id,
    'org_id', pr.org_id,
    'event_id', pr.event_id,
    'event_title', pr.event_title,
    'sender_user_id', pr.sender_user_id,
    'sender_name', pr.sender_name,
    'sender_email', CASE WHEN pr.status = 'accepted' OR pr.sender_user_id = viewer_uid THEN pr.sender_email ELSE NULL END,
    'receiver_user_id', pr.receiver_user_id,
    'receiver_name', pr.receiver_name,
    'receiver_email', CASE WHEN pr.status = 'accepted' OR pr.receiver_user_id = viewer_uid THEN pr.receiver_email ELSE NULL END,
    'proposed_team_name', pr.proposed_team_name,
    'message', pr.message,
    'status', pr.status,
    'created_at', pr.created_at,
    'responded_at', pr.responded_at
  );
$$;

-- 5. RPC: Fetch full Smart Team Matching state for the authenticated user on an org slug
CREATE OR REPLACE FUNCTION public.ef_team_matching_state(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org public.organizations%ROWTYPE;
  v_mine jsonb;
  v_pool jsonb;
  v_props jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active';

  IF NOT FOUND THEN
    RETURN jsonb_build_object('my_profiles', '[]'::jsonb, 'pool', '[]'::jsonb, 'proposals', '[]'::jsonb);
  END IF;

  SELECT coalesce(
    jsonb_agg(public.ef_tm_profile_to_json(p, true) ORDER BY p.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_mine
  FROM public.team_matching_profiles p
  WHERE p.org_id = v_org.id
    AND p.user_id = v_uid;

  SELECT coalesce(
    jsonb_agg(public.ef_tm_profile_to_json(p, false) ORDER BY p.updated_at DESC),
    '[]'::jsonb
  )
  INTO v_pool
  FROM public.team_matching_profiles p
  WHERE p.org_id = v_org.id
    AND p.is_open = true
    AND p.user_id <> v_uid;

  SELECT coalesce(
    jsonb_agg(public.ef_tm_proposal_to_json(pr, v_uid) ORDER BY pr.created_at DESC),
    '[]'::jsonb
  )
  INTO v_props
  FROM public.team_proposals pr
  WHERE pr.org_id = v_org.id
    AND (pr.sender_user_id = v_uid OR pr.receiver_user_id = v_uid);

  RETURN jsonb_build_object(
    'my_profiles', v_mine,
    'pool', v_pool,
    'proposals', v_props
  );
END;
$$;

-- 6. RPC: Participant opts in / updates their Team Matching profile for an event
CREATE OR REPLACE FUNCTION public.ef_upsert_matching_profile(
  p_slug text,
  p_event_id text,
  p_event_title text,
  p_role_title text DEFAULT '',
  p_skills text[] DEFAULT '{}'::text[],
  p_looking_for text[] DEFAULT '{}'::text[],
  p_bio text DEFAULT '',
  p_github_url text DEFAULT '',
  p_availability text DEFAULT 'full',
  p_is_open boolean DEFAULT true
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
  v_part public.portal_participants%ROWTYPE;
  v_name text;
  v_inst text := '';
  v_avail text := lower(trim(coalesce(p_availability, 'full')));
  v_row public.team_matching_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF trim(coalesce(p_event_id, '')) = '' THEN
    RAISE EXCEPTION 'Please select an event.';
  END IF;

  IF v_avail NOT IN ('full', 'part', 'remote') THEN
    v_avail := 'full';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.';
  END IF;

  SELECT * INTO v_part
  FROM public.portal_participants
  WHERE org_id = v_org.id AND user_id = v_uid;

  v_name := coalesce(nullif(trim(v_part.name), ''), split_part(v_email, '@', 1));
  v_inst := coalesce(v_part.institution, '');

  INSERT INTO public.team_matching_profiles (
    org_id, event_id, event_title, user_id, email, display_name, institution,
    role_title, skills, looking_for, bio, github_url, availability, is_open, updated_at
  )
  VALUES (
    v_org.id,
    trim(p_event_id),
    coalesce(nullif(trim(p_event_title), ''), trim(p_event_id)),
    v_uid,
    v_email,
    v_name,
    v_inst,
    trim(coalesce(p_role_title, '')),
    coalesce(p_skills, '{}'::text[]),
    coalesce(p_looking_for, '{}'::text[]),
    trim(coalesce(p_bio, '')),
    trim(coalesce(p_github_url, '')),
    v_avail,
    coalesce(p_is_open, true),
    now()
  )
  ON CONFLICT (org_id, event_id, user_id) DO UPDATE
    SET event_title = EXCLUDED.event_title,
        display_name = EXCLUDED.display_name,
        institution = EXCLUDED.institution,
        role_title = EXCLUDED.role_title,
        skills = EXCLUDED.skills,
        looking_for = EXCLUDED.looking_for,
        bio = EXCLUDED.bio,
        github_url = EXCLUDED.github_url,
        availability = EXCLUDED.availability,
        is_open = EXCLUDED.is_open,
        updated_at = now()
  RETURNING * INTO v_row;

  RETURN public.ef_tm_profile_to_json(v_row, true);
END;
$$;

-- 7. RPC: Delete own matching profile
CREATE OR REPLACE FUNCTION public.ef_delete_matching_profile(p_profile_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  DELETE FROM public.team_matching_profiles
  WHERE id = p_profile_id AND user_id = v_uid;
END;
$$;

-- 8. RPC: Send a teammate proposal to an opted-in participant
CREATE OR REPLACE FUNCTION public.ef_send_team_proposal(
  p_slug text,
  p_target_profile_id uuid,
  p_proposed_team_name text DEFAULT '',
  p_message text DEFAULT ''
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
  v_target public.team_matching_profiles%ROWTYPE;
  v_sender_part public.portal_participants%ROWTYPE;
  v_sender_name text;
  v_row public.team_proposals%ROWTYPE;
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

  SELECT * INTO v_target
  FROM public.team_matching_profiles
  WHERE id = p_target_profile_id
    AND org_id = v_org.id;

  IF NOT FOUND OR NOT v_target.is_open THEN
    RAISE EXCEPTION 'This participant is no longer open for team proposals.';
  END IF;

  IF v_target.user_id = v_uid THEN
    RAISE EXCEPTION 'You cannot send a teammate proposal to yourself.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.team_proposals pr
    WHERE pr.org_id = v_org.id
      AND pr.event_id = v_target.event_id
      AND pr.status = 'pending'
      AND (
        (pr.sender_user_id = v_uid AND pr.receiver_user_id = v_target.user_id)
        OR (pr.sender_user_id = v_target.user_id AND pr.receiver_user_id = v_uid)
      )
  ) THEN
    RAISE EXCEPTION 'A pending proposal already exists between you and this participant for this event.';
  END IF;

  SELECT * INTO v_sender_part
  FROM public.portal_participants
  WHERE org_id = v_org.id AND user_id = v_uid;

  v_sender_name := coalesce(nullif(trim(v_sender_part.name), ''), split_part(v_email, '@', 1));

  INSERT INTO public.team_proposals (
    org_id, event_id, event_title,
    sender_user_id, sender_email, sender_name,
    receiver_user_id, receiver_email, receiver_name,
    proposed_team_name, message, status
  )
  VALUES (
    v_org.id,
    v_target.event_id,
    v_target.event_title,
    v_uid,
    v_email,
    v_sender_name,
    v_target.user_id,
    v_target.email,
    v_target.display_name,
    trim(coalesce(p_proposed_team_name, '')),
    trim(coalesce(p_message, '')),
    'pending'
  )
  RETURNING * INTO v_row;

  RETURN public.ef_tm_proposal_to_json(v_row, v_uid);
END;
$$;

-- 9. RPC: Respond to a teammate proposal (receiver accepts/declines, sender withdraws)
CREATE OR REPLACE FUNCTION public.ef_respond_team_proposal(
  p_proposal_id uuid,
  p_action text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_action text := lower(trim(coalesce(p_action, '')));
  v_row public.team_proposals%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF v_action NOT IN ('accepted', 'declined', 'withdrawn') THEN
    RAISE EXCEPTION 'Invalid proposal action.';
  END IF;

  SELECT * INTO v_row FROM public.team_proposals WHERE id = p_proposal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proposal not found.';
  END IF;

  IF v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'This proposal has already been resolved.';
  END IF;

  IF v_action IN ('accepted', 'declined') AND v_row.receiver_user_id <> v_uid THEN
    RAISE EXCEPTION 'Only the recipient can accept or decline this proposal.';
  END IF;

  IF v_action = 'withdrawn' AND v_row.sender_user_id <> v_uid THEN
    RAISE EXCEPTION 'Only the sender can withdraw this proposal.';
  END IF;

  UPDATE public.team_proposals
  SET status = v_action,
      responded_at = now()
  WHERE id = p_proposal_id
  RETURNING * INTO v_row;

  RETURN public.ef_tm_proposal_to_json(v_row, v_uid);
END;
$$;

-- 10. Permissions
GRANT EXECUTE ON FUNCTION public.ef_team_matching_state(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_upsert_matching_profile(text, text, text, text, text[], text[], text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_delete_matching_profile(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_send_team_proposal(text, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_respond_team_proposal(uuid, text) TO authenticated;
