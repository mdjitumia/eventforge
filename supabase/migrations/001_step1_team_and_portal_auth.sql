-- ============================================================================
-- EventForge Migration 001 (Step 1):
-- Team/Judge Invitations + Role-Based Organization Portal Auth
-- Safe & idempotent: run directly in Supabase -> SQL Editor -> New query
-- ============================================================================

-- 1. Organization Team & Judge Invites (Owner-controlled; NO open judge signup)
CREATE TABLE IF NOT EXISTS public.org_invites (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'judge' CHECK (role IN ('organizer', 'judge', 'volunteer')),
  assigned_events text[] NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  CONSTRAINT org_invites_pkey PRIMARY KEY (id),
  CONSTRAINT org_invites_org_email_key UNIQUE (org_id, email)
);

CREATE INDEX IF NOT EXISTS idx_org_invites_org_id ON public.org_invites (org_id);
CREATE INDEX IF NOT EXISTS idx_org_invites_email ON public.org_invites (lower(email));

-- 2. Organization Portal Participants (Open registration per published org site)
CREATE TABLE IF NOT EXISTS public.portal_participants (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  institution text NOT NULL DEFAULT '',
  student_id text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portal_participants_pkey PRIMARY KEY (id),
  CONSTRAINT portal_participants_org_user_key UNIQUE (org_id, user_id),
  CONSTRAINT portal_participants_org_email_key UNIQUE (org_id, email)
);

CREATE INDEX IF NOT EXISTS idx_portal_participants_org_id ON public.portal_participants (org_id);
CREATE INDEX IF NOT EXISTS idx_portal_participants_user_id ON public.portal_participants (user_id);

-- 3. Row Level Security (RLS)
ALTER TABLE public.org_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_participants ENABLE ROW LEVEL SECURITY;

-- org_invites policies (reads only; all writes go through SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS ef_org_invites_owner_select ON public.org_invites;
CREATE POLICY ef_org_invites_owner_select
  ON public.org_invites
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = org_invites.org_id AND o.owner_id = auth.uid()
    )
    OR lower(org_invites.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

-- portal_participants policies (reads only; all writes go through SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS ef_portal_participants_select ON public.portal_participants;
CREATE POLICY ef_portal_participants_select
  ON public.portal_participants
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = portal_participants.org_id AND o.owner_id = auth.uid()
    )
  );

-- Safe additive read policies on org_members so Owners and invited Staff/Judges can read memberships
DROP POLICY IF EXISTS ef_org_members_owner_or_self_select ON public.org_members;
CREATE POLICY ef_org_members_owner_or_self_select
  ON public.org_members
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = org_members.org_id AND o.owner_id = auth.uid()
    )
  );

-- 4. RPC: Owner invites or updates a Judge / Organizer / Volunteer
CREATE OR REPLACE FUNCTION public.ef_invite_member(
  p_email text,
  p_name text,
  p_role text,
  p_assigned_events text[] DEFAULT '{}'::text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org public.organizations%ROWTYPE;
  v_owner_email text;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_role text := lower(trim(coalesce(p_role, '')));
  v_invite_id uuid;
  v_accepted_uid uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE owner_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an organization owner can invite team members or judges.';
  END IF;

  IF v_org.status <> 'active' THEN
    RAISE EXCEPTION 'This organization is suspended.';
  END IF;

  IF v_email !~ '^\S+@\S+\.\S+$' THEN
    RAISE EXCEPTION 'Please enter a valid email address.';
  END IF;

  IF length(v_name) < 2 THEN
    RAISE EXCEPTION 'Member name must be at least 2 characters.';
  END IF;

  IF v_role NOT IN ('organizer', 'judge', 'volunteer') THEN
    RAISE EXCEPTION 'Invalid role. Choose judge, organizer, or volunteer.';
  END IF;

  SELECT lower(email) INTO v_owner_email FROM auth.users WHERE id = v_uid;
  IF v_email = v_owner_email THEN
    RAISE EXCEPTION 'You are already the owner of this organization.';
  END IF;

  INSERT INTO public.org_invites (org_id, email, name, role, assigned_events, status, invited_by)
  VALUES (v_org.id, v_email, v_name, v_role, coalesce(p_assigned_events, '{}'::text[]), 'pending', v_uid)
  ON CONFLICT (org_id, email) DO UPDATE
    SET name = EXCLUDED.name,
        role = EXCLUDED.role,
        assigned_events = EXCLUDED.assigned_events,
        status = CASE
          WHEN public.org_invites.status = 'accepted' THEN 'accepted'
          ELSE 'pending'
        END,
        invited_by = v_uid
  RETURNING id, accepted_user_id INTO v_invite_id, v_accepted_uid;

  -- Keep org_members synced if this member already activated their account
  IF v_accepted_uid IS NOT NULL THEN
    UPDATE public.org_members
    SET role = v_role, name = v_name
    WHERE org_id = v_org.id AND user_id = v_accepted_uid AND role <> 'owner';
  END IF;

  INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
  VALUES (coalesce(v_owner_email, v_uid::text), v_org.id, v_org.org_name, 'team_invite',
          'Invited ' || v_name || ' (' || v_email || ') as ' || v_role);

  RETURN v_invite_id;
END;
$$;

-- 5. RPC: Owner updates role or assigned events of an invited/active member
CREATE OR REPLACE FUNCTION public.ef_update_member_role(
  p_invite_id uuid,
  p_role text,
  p_assigned_events text[] DEFAULT '{}'::text[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org public.organizations%ROWTYPE;
  v_inv public.org_invites%ROWTYPE;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_actor text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF v_role NOT IN ('organizer', 'judge', 'volunteer') THEN
    RAISE EXCEPTION 'Invalid role.';
  END IF;

  SELECT * INTO v_org FROM public.organizations WHERE owner_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an organization owner can update team roles.';
  END IF;

  SELECT * INTO v_inv FROM public.org_invites WHERE id = p_invite_id AND org_id = v_org.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team member not found.';
  END IF;

  UPDATE public.org_invites
  SET role = v_role, assigned_events = coalesce(p_assigned_events, '{}'::text[])
  WHERE id = v_inv.id;

  IF v_inv.accepted_user_id IS NOT NULL THEN
    UPDATE public.org_members
    SET role = v_role
    WHERE org_id = v_org.id AND user_id = v_inv.accepted_user_id AND role <> 'owner';
  END IF;

  SELECT coalesce(email, v_uid::text) INTO v_actor FROM auth.users WHERE id = v_uid;
  INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
  VALUES (v_actor, v_org.id, v_org.org_name, 'team_role_updated',
          'Updated ' || v_inv.email || ' to ' || v_role);
END;
$$;

-- 6. RPC: Owner removes an invited or active Judge / Staff member
CREATE OR REPLACE FUNCTION public.ef_remove_team_member(p_invite_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org public.organizations%ROWTYPE;
  v_inv public.org_invites%ROWTYPE;
  v_actor text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_org FROM public.organizations WHERE owner_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an organization owner can remove team members.';
  END IF;

  SELECT * INTO v_inv FROM public.org_invites WHERE id = p_invite_id AND org_id = v_org.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team member not found.';
  END IF;

  IF v_inv.accepted_user_id IS NOT NULL THEN
    DELETE FROM public.org_members
    WHERE org_id = v_org.id AND user_id = v_inv.accepted_user_id AND role <> 'owner';
  END IF;

  DELETE FROM public.org_invites WHERE id = v_inv.id;

  SELECT coalesce(email, v_uid::text) INTO v_actor FROM auth.users WHERE id = v_uid;
  INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
  VALUES (v_actor, v_org.id, v_org.org_name, 'team_member_removed',
          'Removed ' || v_inv.email || ' (' || v_inv.role || ')');
END;
$$;

-- 7. RPC: Public check whether an email is pre-approved as Judge/Staff for an org slug
CREATE OR REPLACE FUNCTION public.ef_check_org_invite(p_slug text, p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_inv public.org_invites%ROWTYPE;
  v_mem public.org_members%ROWTYPE;
  v_email text := lower(trim(coalesce(p_email, '')));
BEGIN
  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active'
    AND published IS NOT NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('invited', false, 'reason', 'Organization site not found or not published.');
  END IF;

  SELECT * INTO v_inv
  FROM public.org_invites
  WHERE org_id = v_org.id AND lower(email) = v_email AND status IN ('pending', 'accepted');

  IF FOUND THEN
    RETURN jsonb_build_object(
      'invited', true,
      'status', v_inv.status,
      'role', v_inv.role,
      'name', v_inv.name
    );
  END IF;

  -- Also recognize existing org_members (e.g. Owner)
  SELECT * INTO v_mem
  FROM public.org_members
  WHERE org_id = v_org.id AND lower(email) = v_email;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'invited', true,
      'status', 'accepted',
      'role', v_mem.role,
      'name', v_mem.name
    );
  END IF;

  RETURN jsonb_build_object('invited', false);
END;
$$;

-- 8. RPC: Authenticated invited Judge/Staff activates & links their account to org_members
CREATE OR REPLACE FUNCTION public.ef_accept_org_invite(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_org public.organizations%ROWTYPE;
  v_inv public.org_invites%ROWTYPE;
  v_mem public.org_members%ROWTYPE;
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
    RAISE EXCEPTION 'Organization not found or suspended.';
  END IF;

  -- Already an existing member (including Owner)
  SELECT * INTO v_mem
  FROM public.org_members
  WHERE org_id = v_org.id AND user_id = v_uid;

  SELECT * INTO v_inv
  FROM public.org_invites
  WHERE org_id = v_org.id AND lower(email) = v_email AND status IN ('pending', 'accepted');

  IF NOT FOUND THEN
    IF v_mem.user_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'org_id', v_org.id,
        'role', v_mem.role,
        'name', v_mem.name,
        'email', v_mem.email,
        'assigned_events', '{}'::text[]
      );
    END IF;
    RAISE EXCEPTION 'This email has not been invited as a judge or staff member for this organization.';
  END IF;

  INSERT INTO public.org_members (org_id, user_id, email, name, role)
  VALUES (v_org.id, v_uid, v_email, v_inv.name, v_inv.role)
  ON CONFLICT (org_id, user_id) DO UPDATE
    SET email = EXCLUDED.email,
        name = EXCLUDED.name,
        role = CASE WHEN public.org_members.role = 'owner' THEN 'owner' ELSE EXCLUDED.role END;

  UPDATE public.org_invites
  SET status = 'accepted',
      accepted_user_id = v_uid,
      accepted_at = coalesce(accepted_at, now())
  WHERE id = v_inv.id;

  IF v_inv.status = 'pending' THEN
    INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
    VALUES (v_email, v_org.id, v_org.org_name, 'team_invite_accepted',
            v_inv.name || ' activated ' || v_inv.role || ' access');
  END IF;

  RETURN jsonb_build_object(
    'org_id', v_org.id,
    'role', v_inv.role,
    'name', v_inv.name,
    'email', v_email,
    'assigned_events', v_inv.assigned_events
  );
END;
$$;

-- 9. RPC: Participant registers / links their profile for a published org portal
CREATE OR REPLACE FUNCTION public.ef_register_portal_participant(
  p_slug text,
  p_name text DEFAULT '',
  p_phone text DEFAULT '',
  p_institution text DEFAULT '',
  p_student_id text DEFAULT ''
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
  v_name text;
  v_row public.portal_participants%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active'
    AND published IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization site not found or not published.';
  END IF;

  v_name := trim(coalesce(p_name, ''));
  IF v_name = '' THEN
    v_name := split_part(v_email, '@', 1);
  END IF;

  INSERT INTO public.portal_participants (org_id, user_id, email, name, phone, institution, student_id)
  VALUES (v_org.id, v_uid, v_email, v_name, trim(coalesce(p_phone, '')), trim(coalesce(p_institution, '')), trim(coalesce(p_student_id, '')))
  ON CONFLICT (org_id, user_id) DO UPDATE
    SET name = CASE WHEN trim(coalesce(p_name, '')) <> '' THEN EXCLUDED.name ELSE public.portal_participants.name END,
        phone = CASE WHEN trim(coalesce(p_phone, '')) <> '' THEN EXCLUDED.phone ELSE public.portal_participants.phone END,
        institution = CASE WHEN trim(coalesce(p_institution, '')) <> '' THEN EXCLUDED.institution ELSE public.portal_participants.institution END,
        student_id = CASE WHEN trim(coalesce(p_student_id, '')) <> '' THEN EXCLUDED.student_id ELSE public.portal_participants.student_id END
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'org_id', v_row.org_id,
    'user_id', v_row.user_id,
    'email', v_row.email,
    'name', v_row.name,
    'phone', v_row.phone,
    'institution', v_row.institution,
    'student_id', v_row.student_id
  );
END;
$$;

-- 10. RPC: Resolve signed-in user's exact portal role(s) for an organization slug
CREATE OR REPLACE FUNCTION public.ef_get_portal_session(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_org public.organizations%ROWTYPE;
  v_mem public.org_members%ROWTYPE;
  v_inv public.org_invites%ROWTYPE;
  v_part public.portal_participants%ROWTYPE;
  v_reg_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active';

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_inv
  FROM public.org_invites
  WHERE org_id = v_org.id AND lower(email) = v_email AND status IN ('pending', 'accepted');

  -- Auto-accept pending invite if this user is already authenticated with the invited email
  IF FOUND AND v_inv.status = 'pending' THEN
    INSERT INTO public.org_members (org_id, user_id, email, name, role)
    VALUES (v_org.id, v_uid, v_email, v_inv.name, v_inv.role)
    ON CONFLICT (org_id, user_id) DO NOTHING;

    UPDATE public.org_invites
    SET status = 'accepted', accepted_user_id = v_uid, accepted_at = now()
    WHERE id = v_inv.id;
  END IF;

  SELECT * INTO v_mem
  FROM public.org_members
  WHERE org_id = v_org.id AND user_id = v_uid;

  SELECT * INTO v_part
  FROM public.portal_participants
  WHERE org_id = v_org.id AND user_id = v_uid;

  SELECT count(*)::integer INTO v_reg_count
  FROM public.registration_emails
  WHERE org_id = v_org.id AND lower(email) = v_email;

  RETURN jsonb_build_object(
    'org_id', v_org.id,
    'user_id', v_uid,
    'email', v_email,
    'staff_role', v_mem.role,
    'staff_name', v_mem.name,
    'assigned_events', coalesce(v_inv.assigned_events, '{}'::text[]),
    'is_participant', (v_part.id IS NOT NULL OR v_reg_count > 0),
    'registration_count', v_reg_count,
    'participant', CASE
      WHEN v_part.id IS NOT NULL THEN jsonb_build_object(
        'id', v_part.id,
        'name', v_part.name,
        'email', v_part.email,
        'phone', v_part.phone,
        'institution', v_part.institution,
        'student_id', v_part.student_id
      )
      ELSE NULL
    END
  );
END;
$$;

-- 11. Function execute permissions
GRANT EXECUTE ON FUNCTION public.ef_check_org_invite(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ef_invite_member(text, text, text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_update_member_role(uuid, text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_remove_team_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_accept_org_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_register_portal_participant(text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_get_portal_session(text) TO authenticated;
