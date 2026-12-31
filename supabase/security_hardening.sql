-- Calle Cafe V7.0 — Production Security Hardening (NO QR login yet)
-- Run AFTER supabase/schema.sql in the Supabase SQL Editor.
-- Covers:
--   1. Link staff to Supabase Auth (JWT) via auth_user_id + isolate secrets table
--   2. Enable DEFAULT-DENY RLS on all 16 core tables + staff_secrets
--   3. Role-scoped RLS policies via SECURITY DEFINER helpers
--   4. Server-side SECURITY DEFINER RPCs for multi-auth approvals & payroll cutoff
--   5. Private `verification_photos` Storage bucket + signed-URL-only policies

-- ============================================================================
-- 1. SUPABASE AUTH (JWT) LINK & ISOLATED SECRETS TABLE
-- ============================================================================
ALTER TABLE staff
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_auth_user_id_fkey') THEN
    ALTER TABLE staff
      ADD CONSTRAINT staff_auth_user_id_fkey
      FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
END $$;

ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS geofence_radius_m INT DEFAULT 20;

-- Move sensitive fields out of client-readable staff rows (lock with zero client policies)
CREATE TABLE IF NOT EXISTS staff_secrets (
  emp_id TEXT PRIMARY KEY REFERENCES staff(emp_id) ON DELETE CASCADE,
  password_hash TEXT,
  security_answer_hash TEXT,
  trusted_devices JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'staff' AND column_name = 'password_hash'
  ) THEN
    INSERT INTO staff_secrets (emp_id, password_hash, security_answer_hash, trusted_devices)
    SELECT emp_id, password_hash, security_answer_hash, COALESCE(trusted_devices, '[]'::jsonb)
    FROM staff
    ON CONFLICT (emp_id) DO NOTHING;

    ALTER TABLE staff DROP COLUMN password_hash, DROP COLUMN security_answer_hash;
  END IF;
END $$;

REVOKE ALL ON TABLE staff_secrets FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE VIEW staff_directory
WITH (security_invoker = true) AS
SELECT
  emp_id, auth_user_id, name, role, secondary_roles, branch, pay_type,
  rate, allowance, type, availability, pto_balance, manager_id, restriction,
  hire_date, reference_photo, security_question, is_setup_complete, is_locked,
  strikes, hustle_badges, account_status, created_at
FROM staff;

-- ============================================================================
-- 2. AUTH HELPER FUNCTIONS (SECURITY DEFINER, locked search_path)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_staff_emp_id()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT emp_id FROM staff WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM staff WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_staff_branch()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT branch FROM staff WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_sub_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.current_staff_role() IN (
    'Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor', 'Logistics'
  ), FALSE);
$$;

-- ============================================================================
-- 3. ENABLE DEFAULT-DENY RLS ON ALL 16 TABLES + staff_secrets
-- ============================================================================
ALTER TABLE locations               ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_shift_templates  ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_secrets           ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_logs              ENABLE ROW LEVEL SECURITY;
ALTER TABLE timesheets              ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_approvals            ENABLE ROW LEVEL SECURITY;
ALTER TABLE holidays                ENABLE ROW LEVEL SECURITY;
ALTER TABLE leaves                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_data              ENABLE ROW LEVEL SECURITY;
ALTER TABLE grievances              ENABLE ROW LEVEL SECURITY;
ALTER TABLE memos                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE supply_requests         ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries              ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_orders              ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipes                 ENABLE ROW LEVEL SECURITY;

-- Explicitly force RLS even for table owners where appropriate (staff_secrets stays locked)
ALTER TABLE staff_secrets FORCE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. ROLE-SCOPED RLS POLICIES (ZERO anonymous access anywhere)
-- ============================================================================
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = ANY (ARRAY[
        'locations','branch_shift_templates','staff','shifts','shift_logs','timesheets',
        'hr_approvals','holidays','leaves','sales_data','grievances','memos',
        'supply_requests','deliveries','job_orders','recipes'
      ])
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

-- staff_secrets: intentionally NO policies for anon or authenticated (service_role / RPC only)
REVOKE ALL ON TABLE public.staff_secrets FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

-- Service role (server.ts / Edge Functions): full access on all core tables + staff_secrets
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.locations,
  public.branch_shift_templates,
  public.staff,
  public.staff_secrets,
  public.shifts,
  public.shift_logs,
  public.timesheets,
  public.hr_approvals,
  public.holidays,
  public.leaves,
  public.sales_data,
  public.grievances,
  public.memos,
  public.supply_requests,
  public.deliveries,
  public.job_orders,
  public.recipes
TO service_role;

-- Authenticated clients: table privileges are enforced by the role-scoped RLS policies below
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.locations,
  public.branch_shift_templates,
  public.staff,
  public.shifts,
  public.shift_logs,
  public.timesheets,
  public.holidays,
  public.leaves,
  public.sales_data,
  public.memos,
  public.supply_requests,
  public.deliveries,
  public.job_orders,
  public.recipes
TO authenticated;

-- hr_approvals updates/rejections happen only via co_sign_approval() / reject_approval() RPCs
GRANT SELECT, INSERT ON TABLE public.hr_approvals TO authenticated;
-- grievances allow authenticated insert and HR/Admin select/update (no client deletes)
GRANT SELECT, INSERT, UPDATE ON TABLE public.grievances TO authenticated;

GRANT SELECT ON TABLE public.staff_directory TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

DROP POLICY IF EXISTS staff_secrets_service_role_all ON public.staff_secrets;
CREATE POLICY staff_secrets_service_role_all
  ON public.staff_secrets
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

-- Reference tables: authenticated read; Admin/HR write
CREATE POLICY locations_read_auth ON locations
  FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY locations_admin_write ON locations
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor'));

CREATE POLICY templates_read_auth ON branch_shift_templates
  FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY templates_mgr_write ON branch_shift_templates
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR', 'Manager', 'Supervisor'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR', 'Manager', 'Supervisor'));

CREATE POLICY holidays_read_auth ON holidays
  FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY holidays_admin_write ON holidays
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR'));

-- staff: self-read, HR/Admin/Manager/Finance read scoped; HR/Admin write
CREATE POLICY staff_read_self_or_priv ON staff
  FOR SELECT TO authenticated
  USING (
    auth_user_id = auth.uid()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Supervisor')
    OR (public.current_staff_role() IN ('Manager', 'Floor Manager') AND branch = public.current_staff_branch())
  );
CREATE POLICY staff_hr_write ON staff
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR'));

-- shifts: self-read, branch managers & corporate read; managers/HR/Admin write
CREATE POLICY shifts_read_scoped ON shifts
  FOR SELECT TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Supervisor')
    OR (public.current_staff_role() IN ('Manager', 'Floor Manager') AND branch = public.current_staff_branch())
  );
CREATE POLICY shifts_write_mgr ON shifts
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor'));

-- shift_logs: self read/insert; managers/HR/Finance read
CREATE POLICY shift_logs_read_scoped ON shift_logs
  FOR SELECT TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Supervisor')
    OR (public.current_staff_role() IN ('Manager', 'Floor Manager') AND (branch = public.current_staff_branch() OR punched_in_branch = public.current_staff_branch()))
  );
CREATE POLICY shift_logs_insert_self ON shift_logs
  FOR INSERT TO authenticated
  WITH CHECK (emp_id = public.current_staff_emp_id());
CREATE POLICY shift_logs_update_self_or_hr ON shift_logs
  FOR UPDATE TO authenticated
  USING (emp_id = public.current_staff_emp_id() OR public.current_staff_role() IN ('Admin', 'HR'))
  WITH CHECK (emp_id = public.current_staff_emp_id() OR public.current_staff_role() IN ('Admin', 'HR'));

-- timesheets: self-read; Finance/Head Finance/Admin full access (payroll mutations also gated via RPC)
CREATE POLICY timesheets_read_scoped ON timesheets
  FOR SELECT TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'Finance', 'Head Finance', 'HR')
  );
CREATE POLICY timesheets_finance_write ON timesheets
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'Finance', 'Head Finance'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'Finance', 'Head Finance'));

-- hr_approvals: sub-admins read & insert requests; updates happen ONLY via co_sign_approval() RPC
CREATE POLICY approvals_read_subadmin ON hr_approvals
  FOR SELECT TO authenticated
  USING (public.is_sub_admin());
CREATE POLICY approvals_insert_subadmin ON hr_approvals
  FOR INSERT TO authenticated
  WITH CHECK (public.is_sub_admin() AND requested_by = public.current_staff_emp_id());

-- leaves: self read/insert; HR/Admin/Manager read/update
CREATE POLICY leaves_read_scoped ON leaves
  FOR SELECT TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Manager', 'Floor Manager')
  );
CREATE POLICY leaves_insert_self ON leaves
  FOR INSERT TO authenticated
  WITH CHECK (emp_id = public.current_staff_emp_id());
CREATE POLICY leaves_hr_update ON leaves
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR'));

-- sales_data: Finance/Admin/Manager read; Finance/Admin write
CREATE POLICY sales_read_scoped ON sales_data
  FOR SELECT TO authenticated
  USING (
    public.current_staff_role() IN ('Admin', 'Finance', 'Head Finance', 'Supervisor')
    OR (public.current_staff_role() = 'Manager' AND branch = public.current_staff_branch())
  );
CREATE POLICY sales_finance_write ON sales_data
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'Finance', 'Head Finance'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'Finance', 'Head Finance'));

-- grievances (Anonymous Safe Space): any authenticated staff can INSERT; ONLY HR/Admin can SELECT/UPDATE
CREATE POLICY grievances_insert_auth ON grievances
  FOR INSERT TO authenticated
  WITH CHECK (TRUE);
CREATE POLICY grievances_hr_read_update ON grievances
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR'));
CREATE POLICY grievances_hr_update ON grievances
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR'));

-- memos: recipient reads & acknowledges; HR/Admin/Manager issues
CREATE POLICY memos_read_scoped ON memos
  FOR SELECT TO authenticated
  USING (emp_id = public.current_staff_emp_id() OR public.current_staff_role() IN ('Admin', 'HR', 'Manager'));
CREATE POLICY memos_insert_mgr ON memos
  FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR', 'Manager'));
CREATE POLICY memos_ack_self ON memos
  FOR UPDATE TO authenticated
  USING (emp_id = public.current_staff_emp_id())
  WITH CHECK (emp_id = public.current_staff_emp_id() AND status IN ('Unread', 'Acknowledged'));

-- supply_requests, deliveries, job_orders: operational roles
CREATE POLICY supplies_read_ops ON supply_requests
  FOR SELECT TO authenticated
  USING (
    public.current_staff_role() IN ('Admin', 'Logistics', 'Finance', 'Head Finance', 'Supervisor')
    OR branch = public.current_staff_branch()
  );
CREATE POLICY supplies_write_ops ON supply_requests
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'Logistics', 'Manager', 'Floor Manager', 'Supervisor'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'Logistics', 'Manager', 'Floor Manager', 'Supervisor'));

CREATE POLICY deliveries_read_ops ON deliveries
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'Logistics', 'Finance', 'Head Finance', 'Manager'));
CREATE POLICY deliveries_write_ops ON deliveries
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'Logistics', 'Manager'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'Logistics', 'Manager'));

CREATE POLICY job_orders_read_ops ON job_orders
  FOR SELECT TO authenticated
  USING (
    public.current_staff_role() IN ('Admin', 'Supervisor', 'Logistics', 'Maintenance')
    OR branch = public.current_staff_branch()
  );
CREATE POLICY job_orders_write_ops ON job_orders
  FOR ALL TO authenticated
  USING (public.is_sub_admin() OR public.current_staff_role() = 'Maintenance')
  WITH CHECK (public.is_sub_admin() OR public.current_staff_role() = 'Maintenance');

-- recipes: authenticated read; Admin/Manager/Kitchen write
CREATE POLICY recipes_read_auth ON recipes
  FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY recipes_write_admin ON recipes
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'Manager'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'Manager'));

-- ============================================================================
-- 5. SERVER-SIDE SECURITY DEFINER RPCs (TRUST-BOUNDARY LOGIC)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.co_sign_approval(p_approval_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_emp_id TEXT := public.current_staff_emp_id();
  v_role   TEXT := public.current_staff_role();
  v_rec    hr_approvals%ROWTYPE;
  v_sigs   JSONB;
  v_req    INT;
BEGIN
  PERFORM set_config('calle.trusted_rpc', 'on', true);

  IF v_emp_id IS NULL OR NOT public.is_sub_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Sub-Admin JWT session required';
  END IF;

  SELECT * INTO v_rec FROM hr_approvals WHERE id = p_approval_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approval record not found'; END IF;
  IF v_rec.status <> 'Pending' THEN RAISE EXCEPTION 'Approval is already %', v_rec.status; END IF;

  -- Enforce unique signer
  IF v_rec.approved_by ? v_emp_id THEN
    RAISE EXCEPTION 'Duplicate signature: % already signed', v_emp_id;
  END IF;

  -- Role authorization matrix (server-enforced)
  IF v_role <> 'Admin' THEN
    IF v_rec.action_type IN ('PAYROLL_CUTOFF', 'OT_APPROVE') AND v_role NOT IN ('Finance', 'Head Finance') THEN
      RAISE EXCEPTION 'Role % cannot sign %', v_role, v_rec.action_type;
    END IF;
    IF v_rec.action_type IN ('STAFF_EDIT', 'STAFF_TERMINATE', 'SECURITY_UNLOCK', 'ADD_HOLIDAY') AND v_role <> 'HR' THEN
      RAISE EXCEPTION 'Role % cannot sign %', v_role, v_rec.action_type;
    END IF;
  END IF;

  v_sigs := COALESCE(v_rec.approved_by, '[]'::jsonb) || to_jsonb(v_emp_id);
  v_req := CASE WHEN v_rec.action_type = 'PUBLISH_SCHEDULE' THEN 3 ELSE 2 END;

  IF jsonb_array_length(v_sigs) >= v_req THEN
    UPDATE hr_approvals SET approved_by = v_sigs, status = 'Approved' WHERE id = p_approval_id;

    -- Atomic server-side execution of sensitive mutations
    IF v_rec.action_type = 'SECURITY_UNLOCK' THEN
      UPDATE staff SET is_locked = FALSE WHERE emp_id = v_rec.payload->>'emp_id';
    ELSIF v_rec.action_type = 'STAFF_TERMINATE' THEN
      UPDATE staff SET account_status = 'Suspended' WHERE emp_id = v_rec.payload->>'emp_id';
    ELSIF v_rec.action_type = 'OT_APPROVE' THEN
      UPDATE timesheets
      SET ot_approved = TRUE, ot_hrs = LEAST(2.0, GREATEST(0, COALESCE((v_rec.payload->>'ot_hrs')::numeric, 0)))
      WHERE id = (v_rec.payload->>'timesheet_id')::uuid;
    ELSIF v_rec.action_type = 'PAYROLL_CUTOFF' THEN
      UPDATE timesheets SET is_paid = TRUE WHERE is_paid = FALSE;
    ELSIF v_rec.action_type = 'FORGIVE_UNDERTIME' THEN
      UPDATE timesheets SET undertime_deduct = 0 WHERE id = (v_rec.payload->>'timesheet_id')::uuid;
    ELSIF v_rec.action_type = 'LEAVE_ACTION' THEN
      UPDATE leaves SET status = COALESCE(v_rec.payload->>'status', 'Approved')
      WHERE id = (v_rec.payload->>'leave_id')::uuid;
    END IF;

    RETURN jsonb_build_object('status', 'Approved', 'signatures', jsonb_array_length(v_sigs), 'required', v_req);
  END IF;

  UPDATE hr_approvals SET approved_by = v_sigs WHERE id = p_approval_id;
  RETURN jsonb_build_object('status', 'Pending', 'signatures', jsonb_array_length(v_sigs), 'required', v_req);
END;
$$;

REVOKE ALL ON FUNCTION public.co_sign_approval(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.co_sign_approval(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_approval(p_approval_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_emp_id TEXT := public.current_staff_emp_id();
BEGIN
  IF v_emp_id IS NULL OR NOT public.is_sub_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Sub-Admin JWT session required';
  END IF;

  UPDATE hr_approvals
  SET status = 'Rejected'
  WHERE id = p_approval_id AND status = 'Pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending approval not found';
  END IF;

  RETURN jsonb_build_object('status', 'Rejected');
END;
$$;

REVOKE ALL ON FUNCTION public.reject_approval(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_approval(TEXT) TO authenticated;

-- Payroll flags cannot be flipped by a direct table update. co_sign_approval sets calle.trusted_rpc.
CREATE OR REPLACE FUNCTION public.guard_payroll_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public AS $$
BEGIN
  IF current_setting('calle.trusted_rpc', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.is_paid IS DISTINCT FROM OLD.is_paid
     OR NEW.ot_approved IS DISTINCT FROM OLD.ot_approved
     OR NEW.ot_hrs IS DISTINCT FROM OLD.ot_hrs
     OR NEW.undertime_deduct IS DISTINCT FROM OLD.undertime_deduct THEN
    RAISE EXCEPTION 'Payroll finalization must go through co_sign_approval';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS timesheets_guard_payroll ON timesheets;
CREATE TRIGGER timesheets_guard_payroll
  BEFORE UPDATE ON timesheets
  FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_fields();

REVOKE ALL ON FUNCTION public.current_staff_emp_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_staff_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_staff_branch() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_sub_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_staff_emp_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_staff_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_staff_branch() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_sub_admin() TO authenticated;

-- ============================================================================
-- 6. PRIVATE `verification_photos` STORAGE BUCKET (SIGNED URLs ONLY)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('verification_photos', 'verification_photos', FALSE)
ON CONFLICT (id) DO UPDATE SET public = FALSE;

DROP POLICY IF EXISTS vphotos_insert_own ON storage.objects;
DROP POLICY IF EXISTS vphotos_select_scoped ON storage.objects;

-- Authenticated user may upload strictly inside their own auth.uid() folder
CREATE POLICY vphotos_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'verification_photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Read allowed only via signed URL request by owner or privileged HR/Admin/Manager
CREATE POLICY vphotos_select_scoped ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'verification_photos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.current_staff_role() IN ('Admin', 'HR', 'Manager', 'Floor Manager', 'Supervisor')
    )
  );

-- ============================================================================
-- 7. APP LOGIN & DEVICE MONITORING TABLE (IMMUTABLE AUDIT TRAIL)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.login_events (
  id TEXT PRIMARY KEY,
  emp_id TEXT REFERENCES public.staff(emp_id) ON DELETE CASCADE,
  employee_name TEXT NOT NULL,
  role TEXT NOT NULL,
  branch TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('LOGIN', 'LOGOUT')),
  device_label TEXT NOT NULL,
  device_id TEXT NOT NULL,
  user_agent TEXT,
  event_date DATE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_events_date_branch ON public.login_events (event_date DESC, branch);
CREATE INDEX IF NOT EXISTS idx_login_events_emp_created ON public.login_events (emp_id, created_at DESC);

ALTER TABLE public.login_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.login_events FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.login_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.login_events TO service_role;

DROP POLICY IF EXISTS login_events_insert_self ON public.login_events;
DROP POLICY IF EXISTS login_events_read_scoped ON public.login_events;

-- Authenticated users may only log their own LOGIN / LOGOUT event (cannot spoof others)
CREATE POLICY login_events_insert_self ON public.login_events
  FOR INSERT TO authenticated
  WITH CHECK (emp_id = public.current_staff_emp_id());

-- Admin/HR/Finance/Head Finance/Supervisor read all branches; Managers read their branch; staff read own
CREATE POLICY login_events_read_scoped ON public.login_events
  FOR SELECT TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Supervisor')
    OR (public.current_staff_role() IN ('Manager', 'Floor Manager') AND branch = public.current_staff_branch())
  );

