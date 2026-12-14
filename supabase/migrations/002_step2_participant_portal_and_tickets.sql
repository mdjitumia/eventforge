-- ============================================================================
-- EventForge Migration 002 (Step 2):
-- Participant Portal (My Registrations, Payment Status & QR Ticket Pass)
-- Safe & idempotent: run directly in Supabase -> SQL Editor -> New query
-- ============================================================================

-- 1. Add ticket_code and check-in tracking columns to registrations
ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS ticket_code text,
  ADD COLUMN IF NOT EXISTS checked_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS checked_in_by text;

-- 2. Ticket code generator helper (EF-XXXX-XXXX using readable non-ambiguous chars)
CREATE OR REPLACE FUNCTION public.ef_generate_ticket_code()
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_out text := 'EF-';
  i integer;
BEGIN
  FOR i IN 1..8 LOOP
    IF i = 5 THEN
      v_out := v_out || '-';
    END IF;
    v_out := v_out || substr(v_chars, 1 + floor(random() * length(v_chars))::integer, 1);
  END LOOP;
  RETURN v_out;
END;
$$;

-- 3. Backfill any existing registrations that do not yet have a ticket_code
UPDATE public.registrations
SET ticket_code = public.ef_generate_ticket_code()
WHERE ticket_code IS NULL OR trim(ticket_code) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_org_ticket_code
  ON public.registrations (org_id, ticket_code)
  WHERE ticket_code IS NOT NULL;

-- 4. Auto-assign ticket_code on every new registration insert
CREATE OR REPLACE FUNCTION public.ef_trg_set_ticket_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_code text;
  v_tries integer := 0;
BEGIN
  IF NEW.ticket_code IS NULL OR trim(NEW.ticket_code) = '' THEN
    LOOP
      v_code := public.ef_generate_ticket_code();
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.registrations
        WHERE org_id = NEW.org_id AND ticket_code = v_code
      );
      v_tries := v_tries + 1;
      IF v_tries > 20 THEN
        v_code := 'EF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
        EXIT;
      END IF;
    END LOOP;
    NEW.ticket_code := v_code;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ef_set_ticket_code ON public.registrations;
CREATE TRIGGER trg_ef_set_ticket_code
  BEFORE INSERT ON public.registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.ef_trg_set_ticket_code();

-- 5. RPC: Authenticated participant fetches ONLY their own registrations for an org slug
CREATE OR REPLACE FUNCTION public.ef_my_registrations(p_slug text)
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
      ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.registrations r
  WHERE r.org_id = v_org.id
    AND EXISTS (
      SELECT 1 FROM public.registration_emails re
      WHERE re.registration_id = r.id
        AND re.org_id = v_org.id
        AND lower(re.email) = v_email
    );

  RETURN v_rows;
END;
$$;

-- 6. RPC: Authenticated participant updates their portal profile
CREATE OR REPLACE FUNCTION public.ef_update_participant_profile(
  p_slug text,
  p_name text,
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
  v_name text := trim(coalesce(p_name, ''));
  v_row public.portal_participants%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.';
  END IF;

  IF length(v_name) < 2 THEN
    RAISE EXCEPTION 'Name must be at least 2 characters.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE slug = lower(trim(coalesce(p_slug, '')))
    AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.';
  END IF;

  INSERT INTO public.portal_participants (org_id, user_id, email, name, phone, institution, student_id)
  VALUES (v_org.id, v_uid, v_email, v_name, trim(coalesce(p_phone, '')), trim(coalesce(p_institution, '')), trim(coalesce(p_student_id, '')))
  ON CONFLICT (org_id, user_id) DO UPDATE
    SET name = EXCLUDED.name,
        phone = EXCLUDED.phone,
        institution = EXCLUDED.institution,
        student_id = EXCLUDED.student_id
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'email', v_row.email,
    'phone', v_row.phone,
    'institution', v_row.institution,
    'student_id', v_row.student_id
  );
END;
$$;

-- 7. Permissions
GRANT EXECUTE ON FUNCTION public.ef_my_registrations(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ef_update_participant_profile(text, text, text, text, text) TO authenticated;
