-- ============================================================================
-- EventForge Migration 007 (Step 7):
-- Event-Day QR Ticket Check-In (Duplicate-Scan Guard), Volunteer Check-In Feed,
-- and Initial Plan Selection on Sign-Up
-- Safe & idempotent: run directly in Supabase -> SQL Editor -> New query
-- ============================================================================

-- 1. RPC: Event-Day QR Ticket Check-In (with duplicate-scan guard & audit logging)
-- Accepts full QR payload ("EF1|<slug>|<ticketCode>|<regId>"), ticket code ("EF-XXXX-XXXX"), or UUID
CREATE OR REPLACE FUNCTION public.ef_checkin_ticket(
  p_org_id uuid,
  p_code text,
  p_force_undo boolean DEFAULT false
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
  v_is_owner boolean := false;
  v_role text;
  v_raw text := trim(coalesce(p_code, ''));
  v_parts text[];
  v_ticket_code text := '';
  v_reg_id uuid := NULL;
  v_reg public.registrations%ROWTYPE;
  v_org_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_org FROM public.organizations WHERE id = p_org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.';
  END IF;

  v_is_owner := (v_org.owner_id = v_uid);
  IF v_is_owner THEN
    v_role := 'owner';
  ELSE
    SELECT m.role INTO v_role
    FROM public.org_members m
    WHERE m.org_id = p_org_id AND m.user_id = v_uid;

    IF v_role IS NULL OR v_role NOT IN ('owner', 'organizer', 'volunteer') THEN
      RAISE EXCEPTION 'Only organization owners, organizers, or venue volunteers can scan check-in tickets.';
    END IF;
  END IF;

  IF p_force_undo AND v_role NOT IN ('owner', 'organizer') THEN
    RAISE EXCEPTION 'Only owners or organizers can undo a check-in.';
  END IF;

  IF v_raw = '' THEN
    RETURN jsonb_build_object(
      'outcome', 'not_found',
      'message', 'Enter or scan a valid QR ticket code.'
    );
  END IF;

  -- Parse EF1|<slug>|<ticketCode>|<registrationId> payload if scanned from QR
  IF upper(v_raw) LIKE 'EF1|%' THEN
    v_parts := string_to_array(v_raw, '|');
    IF array_length(v_parts, 1) >= 3 THEN
      v_ticket_code := upper(trim(v_parts[3]));
    END IF;
    IF array_length(v_parts, 1) >= 4 THEN
      BEGIN
        v_reg_id := trim(v_parts[4])::uuid;
      EXCEPTION WHEN others THEN
        v_reg_id := NULL;
      END;
    END IF;
  ELSE
    v_ticket_code := upper(v_raw);
    BEGIN
      v_reg_id := v_raw::uuid;
    EXCEPTION WHEN others THEN
      v_reg_id := NULL;
    END;
  END IF;

  -- Lookup registration strictly within this organization
  SELECT * INTO v_reg
  FROM public.registrations r
  WHERE r.org_id = p_org_id
    AND (
      (v_reg_id IS NOT NULL AND r.id = v_reg_id)
      OR (v_ticket_code <> '' AND upper(coalesce(r.ticket_code, '')) = v_ticket_code)
    )
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'outcome', 'not_found',
      'message', format('No ticket found matching "%s" in this organization.', coalesce(nullif(v_ticket_code, ''), v_raw))
    );
  END IF;

  v_org_name := coalesce(v_org.draft->'site'->'branding'->>'orgName', v_org.slug);

  -- Undo check-in path (Owner/Organizer)
  IF p_force_undo THEN
    UPDATE public.registrations
    SET checked_in_at = NULL,
        checked_in_by = NULL
    WHERE id = v_reg.id
    RETURNING * INTO v_reg;

    INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
    VALUES (
      v_email,
      p_org_id,
      v_org_name,
      'ticket.checkin_undo',
      format('Reverted check-in for %s (%s)', v_reg.team_name, coalesce(v_reg.ticket_code, v_reg.id::text))
    );

    RETURN jsonb_build_object(
      'outcome', 'undone',
      'message', format('Check-in reverted for %s.', v_reg.team_name),
      'registration', jsonb_build_object(
        'id', v_reg.id,
        'event_id', v_reg.event_id,
        'event_title', v_reg.event_title,
        'team_name', v_reg.team_name,
        'members', v_reg.members,
        'status', v_reg.status,
        'ticket_code', v_reg.ticket_code,
        'checked_in_at', v_reg.checked_in_at,
        'checked_in_by', v_reg.checked_in_by
      )
    );
  END IF;

  -- Block unverified or rejected registrations
  IF v_reg.status <> 'verified' THEN
    RETURN jsonb_build_object(
      'outcome', 'unverified',
      'message', format('Entry blocked: %s is currently "%s" (payment verification required).', v_reg.team_name, v_reg.status),
      'registration', jsonb_build_object(
        'id', v_reg.id,
        'event_id', v_reg.event_id,
        'event_title', v_reg.event_title,
        'team_name', v_reg.team_name,
        'members', v_reg.members,
        'status', v_reg.status,
        'ticket_code', v_reg.ticket_code,
        'checked_in_at', v_reg.checked_in_at,
        'checked_in_by', v_reg.checked_in_by
      )
    );
  END IF;

  -- Duplicate-Scan Guard
  IF v_reg.checked_in_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'outcome', 'duplicate',
      'message', format('DUPLICATE SCAN: %s (%s) already checked in by %s.', v_reg.team_name, coalesce(v_reg.ticket_code, ''), coalesce(v_reg.checked_in_by, 'staff')),
      'registration', jsonb_build_object(
        'id', v_reg.id,
        'event_id', v_reg.event_id,
        'event_title', v_reg.event_title,
        'team_name', v_reg.team_name,
        'members', v_reg.members,
        'status', v_reg.status,
        'ticket_code', v_reg.ticket_code,
        'checked_in_at', v_reg.checked_in_at,
        'checked_in_by', v_reg.checked_in_by
      )
    );
  END IF;

  -- Stamp first-time verified check-in
  UPDATE public.registrations
  SET checked_in_at = now(),
      checked_in_by = v_email
  WHERE id = v_reg.id
  RETURNING * INTO v_reg;

  INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
  VALUES (
    v_email,
    p_org_id,
    v_org_name,
    'ticket.checkin',
    format('Checked in %s (%s) for %s', v_reg.team_name, coalesce(v_reg.ticket_code, v_reg.id::text), v_reg.event_title)
  );

  RETURN jsonb_build_object(
    'outcome', 'checked_in',
    'message', format('Verified! %s checked in for %s.', v_reg.team_name, v_reg.event_title),
    'registration', jsonb_build_object(
      'id', v_reg.id,
      'event_id', v_reg.event_id,
      'event_title', v_reg.event_title,
      'team_name', v_reg.team_name,
      'members', v_reg.members,
      'status', v_reg.status,
      'ticket_code', v_reg.ticket_code,
      'checked_in_at', v_reg.checked_in_at,
      'checked_in_by', v_reg.checked_in_by
    )
  );
END;
$$;

-- 2. RPC: Volunteer / Organizer / Owner fetches check-in roster for an org slug
CREATE OR REPLACE FUNCTION public.ef_volunteer_checkin_data(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org public.organizations%ROWTYPE;
  v_role text;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.';
  END IF;

  IF v_org.owner_id = v_uid THEN
    v_role := 'owner';
  ELSE
    SELECT m.role INTO v_role
    FROM public.org_members m
    WHERE m.org_id = v_org.id AND m.user_id = v_uid;

    IF v_role IS NULL OR v_role NOT IN ('owner', 'organizer', 'volunteer') THEN
      RAISE EXCEPTION 'Volunteer, organizer, or owner access required.';
    END IF;
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'event_id', r.event_id,
        'event_title', r.event_title,
        'team_name', r.team_name,
        'members', r.members,
        'payment_method', r.payment_method,
        'sender_number', r.sender_number,
        'txn_id', r.txn_id,
        'amount', r.amount,
        'status', r.status,
        'ticket_code', r.ticket_code,
        'checked_in_at', r.checked_in_at,
        'checked_in_by', r.checked_in_by,
        'created_at', r.created_at
      )
      ORDER BY r.checked_in_at DESC NULLS LAST, r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.registrations r
  WHERE r.org_id = v_org.id;

  RETURN jsonb_build_object(
    'org_id', v_org.id,
    'role', v_role,
    'registrations', v_rows
  );
END;
$$;

-- 3. RPC: Set initial plan right after organization sign-up (Free / Pro / Enterprise)
CREATE OR REPLACE FUNCTION public.ef_set_initial_plan(p_plan text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_plan text := lower(trim(coalesce(p_plan, 'free')));
  v_org public.organizations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF v_plan NOT IN ('free', 'pro', 'enterprise') THEN
    RAISE EXCEPTION 'Invalid plan selected.';
  END IF;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE owner_id = v_uid
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.';
  END IF;

  -- Only allow self-selecting initial plan during onboarding (within 15 minutes of creation)
  IF v_org.created_at < now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'Plan upgrades after signup must be approved by the platform administrator.';
  END IF;

  UPDATE public.organizations
  SET plan = v_plan
  WHERE id = v_org.id;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  INSERT INTO public.audit_logs (actor, org_id, org_name, action, detail)
  VALUES (
    coalesce(v_email, v_org.owner_email),
    v_org.id,
    coalesce(v_org.draft->'site'->'branding'->>'orgName', v_org.slug),
    'org.plan_selected',
    format('Selected %s plan during signup', v_plan)
  );
END;
$$;

-- 4. Permissions
GRANT EXECUTE ON FUNCTION public.ef_checkin_ticket(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_volunteer_checkin_data(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_set_initial_plan(text) TO authenticated;
