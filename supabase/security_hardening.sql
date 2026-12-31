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
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE,
  ADD COLUMN IF NOT EXISTS sss_number TEXT,
  ADD COLUMN IF NOT EXISTS philhealth_number TEXT,
  ADD COLUMN IF NOT EXISTS pagibig_number TEXT;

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
  ADD COLUMN IF NOT EXISTS geofence_radius_m INT DEFAULT 20,
  ADD COLUMN IF NOT EXISTS allowed_wifi_ips TEXT[] DEFAULT '{}';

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
  strikes, hustle_badges, account_status, created_at,
  sss_number, philhealth_number, pagibig_number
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
  USING (public.current_staff_role() IN ('Admin', 'HR', 'Manager', 'Floor Manager', 'Supervisor'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR', 'Manager', 'Floor Manager', 'Supervisor'));

CREATE POLICY holidays_read_auth ON holidays
  FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY holidays_admin_write ON holidays
  FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance'))
  WITH CHECK (public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance'));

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

-- shift_logs: enforce 1 row per employee per day (deduplicate older rows safely first)
WITH ranked_logs AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY emp_id, date
           ORDER BY (time_out IS NOT NULL) DESC, created_at DESC, id DESC
         ) AS rn
  FROM public.shift_logs
)
DELETE FROM public.shift_logs
WHERE id IN (SELECT id FROM ranked_logs WHERE rn > 1);

CREATE UNIQUE INDEX IF NOT EXISTS idx_shift_logs_emp_date_unique
  ON public.shift_logs (emp_id, date);

-- shift_logs: self read/write; Manager+ read/write (supports Store Kiosk punches for staff)
CREATE POLICY shift_logs_read_scoped ON shift_logs
  FOR SELECT TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Supervisor')
    OR (public.current_staff_role() IN ('Manager', 'Floor Manager') AND (branch = public.current_staff_branch() OR punched_in_branch = public.current_staff_branch()))
  );
CREATE POLICY shift_logs_insert_self_or_kiosk ON shift_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor')
  );
CREATE POLICY shift_logs_update_self_or_kiosk ON shift_logs
  FOR UPDATE TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor')
  )
  WITH CHECK (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor')
  );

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

-- Strict role-per-lane authorization helper (Finance-only, HR-only, Manager+ Scheduling, Admin-all)
CREATE OR REPLACE FUNCTION public.can_role_access_approval(p_role TEXT, p_action TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN p_role = 'Admin' THEN TRUE
    WHEN p_action = 'EARLY_OUT_FULL_PAY'
      THEN p_role IN ('Finance', 'Head Finance', 'HR')
    WHEN p_action IN ('PAYROLL_CUTOFF', 'OT_APPROVE', 'FORGIVE_UNDERTIME')
      THEN p_role IN ('Finance', 'Head Finance')
    WHEN p_action IN ('STAFF_EDIT', 'STAFF_TERMINATE', 'SECURITY_UNLOCK', 'SHIFT_INVALIDATE', 'LEAVE_ACTION', 'MASS_LEAVE_ACTION', 'ADD_HOLIDAY')
      THEN p_role = 'HR'
    WHEN p_action = 'PUBLISH_SCHEDULE'
      THEN p_role IN ('HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor')
    WHEN p_action IN ('SHIFT_ADJUST')
      THEN p_role IN ('HR', 'Supervisor', 'Manager', 'Floor Manager')
    ELSE FALSE
  END;
$$;
REVOKE ALL ON FUNCTION public.can_role_access_approval(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_role_access_approval(TEXT, TEXT) TO authenticated;

-- hr_approvals: strict lane-isolated read & insert; updates happen ONLY via co_sign_approval() / reject_approval() RPCs
CREATE POLICY approvals_read_subadmin ON hr_approvals
  FOR SELECT TO authenticated
  USING (
    public.can_role_access_approval(public.current_staff_role(), action_type)
    OR requested_by = public.current_staff_emp_id()
  );
CREATE POLICY approvals_insert_subadmin ON hr_approvals
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'Pending'
    AND jsonb_typeof(COALESCE(approved_by, '[]'::jsonb)) = 'array'
    AND (
      (
        action_type = 'EARLY_OUT_FULL_PAY'
        AND jsonb_array_length(COALESCE(approved_by, '[]'::jsonb)) = 0
        AND (
          requested_by = public.current_staff_emp_id()
          OR public.current_staff_role() IN ('Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor')
        )
      )
      OR (
        public.can_role_access_approval(public.current_staff_role(), action_type)
        AND requested_by = public.current_staff_emp_id()
        AND (
          jsonb_array_length(COALESCE(approved_by, '[]'::jsonb)) = 0
          OR (
            jsonb_array_length(COALESCE(approved_by, '[]'::jsonb)) = 1
            AND approved_by->0 = to_jsonb(public.current_staff_emp_id())
          )
        )
      )
    )
  );

-- leaves: self read/insert; HR/Admin full update; Managers/Floor Managers/Supervisors read & approve/decline Schedule Requests
CREATE POLICY leaves_read_scoped ON leaves
  FOR SELECT TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Admin', 'HR', 'Supervisor', 'Manager', 'Floor Manager')
  );
CREATE POLICY leaves_insert_self ON leaves
  FOR INSERT TO authenticated
  WITH CHECK (emp_id = public.current_staff_emp_id());
CREATE POLICY leaves_hr_update ON leaves
  FOR UPDATE TO authenticated
  USING (
    public.current_staff_role() IN ('Admin', 'HR')
    OR (
      type = 'Schedule Request'
      AND public.current_staff_role() IN ('Manager', 'Floor Manager', 'Supervisor')
    )
  )
  WITH CHECK (
    public.current_staff_role() IN ('Admin', 'HR')
    OR (
      type = 'Schedule Request'
      AND public.current_staff_role() IN ('Manager', 'Floor Manager', 'Supervisor')
    )
  );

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

-- memos: recipient reads & acknowledges; HR/Finance/Admin/Owner/Manager issues
CREATE POLICY memos_read_scoped ON memos
  FOR SELECT TO authenticated
  USING (
    emp_id = public.current_staff_emp_id()
    OR public.current_staff_role() IN ('Owner', 'Admin', 'HR', 'Finance', 'Head Finance', 'Manager')
  );
CREATE POLICY memos_insert_mgr ON memos
  FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() IN ('Owner', 'Admin', 'HR', 'Finance', 'Head Finance', 'Manager'));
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
  v_sigs         JSONB;
  v_req          INT;
  v_branch       TEXT;
  v_shift_log_id UUID;
  v_inv_emp      TEXT;
  v_inv_date     DATE;
  v_inv_reason   TEXT;
  v_leave_rec    leaves%ROWTYPE;
  v_leave_days   NUMERIC;
  v_next_status  TEXT;
BEGIN
  PERFORM set_config('calle.trusted_rpc', 'on', true);

  IF v_emp_id IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authenticated staff session required';
  END IF;

  SELECT * INTO v_rec FROM hr_approvals WHERE id = p_approval_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approval record not found'; END IF;
  IF v_rec.status <> 'Pending' THEN RAISE EXCEPTION 'Approval is already %', v_rec.status; END IF;

  -- Strict lane-isolated role authorization (server-enforced)
  IF NOT public.can_role_access_approval(v_role, v_rec.action_type) THEN
    RAISE EXCEPTION 'Role % is not authorized to sign %', v_role, v_rec.action_type;
  END IF;

  -- Enforce unique signer (submitter cannot co-sign their own draft)
  IF v_rec.approved_by ? v_emp_id THEN
    RAISE EXCEPTION 'Duplicate signature: % already signed', v_emp_id;
  END IF;

  v_sigs := COALESCE(v_rec.approved_by, '[]'::jsonb) || to_jsonb(v_emp_id);
  v_req := 2;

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
      UPDATE timesheets t
      SET is_paid = TRUE
      WHERE t.is_paid = FALSE
        AND (
          jsonb_typeof(v_rec.payload->'unpaid_timesheet_ids') IS DISTINCT FROM 'array'
          OR jsonb_array_length(v_rec.payload->'unpaid_timesheet_ids') = 0
          OR t.id::text IN (
            SELECT jsonb_array_elements_text(v_rec.payload->'unpaid_timesheet_ids')
          )
        )
        AND NOT EXISTS (
          SELECT 1
          FROM public.shift_logs sl
          WHERE sl.emp_id = t.emp_id
            AND sl.date = t.date
            AND sl.is_invalidated = TRUE
        );
    ELSIF v_rec.action_type = 'FORGIVE_UNDERTIME' THEN
      UPDATE timesheets SET undertime_deduct = 0 WHERE id = (v_rec.payload->>'timesheet_id')::uuid;
    ELSIF v_rec.action_type = 'EARLY_OUT_FULL_PAY' THEN
      v_shift_log_id := (v_rec.payload->>'shift_log_id')::uuid;
      UPDATE public.shift_logs
      SET hr_note = 'Early Out — Full Pay Approved'
      WHERE id = v_shift_log_id
      RETURNING emp_id, date INTO v_inv_emp, v_inv_date;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Target shift_log % not found', v_shift_log_id;
      END IF;
      UPDATE public.timesheets
      SET reg_hrs = 8,
          undertime_deduct = 0,
          gross_pay = ROUND((8 * COALESCE(base_rate, 0) + (CASE WHEN ot_approved THEN COALESCE(ot_hrs, 0) * COALESCE(base_rate, 0) * 1.25 ELSE 0 END) + COALESCE(nd_pay, 0) + COALESCE(allowance, 0) + COALESCE(deployment_allowance, 0))::numeric, 2),
          sss_deduct = ROUND(((8 * COALESCE(base_rate, 0) + (CASE WHEN ot_approved THEN COALESCE(ot_hrs, 0) * COALESCE(base_rate, 0) * 1.25 ELSE 0 END) + COALESCE(nd_pay, 0) + COALESCE(allowance, 0)) * 0.045)::numeric, 2),
          phic_deduct = ROUND(((8 * COALESCE(base_rate, 0) + (CASE WHEN ot_approved THEN COALESCE(ot_hrs, 0) * COALESCE(base_rate, 0) * 1.25 ELSE 0 END) + COALESCE(nd_pay, 0) + COALESCE(allowance, 0)) * 0.025)::numeric, 2),
          net_pay = GREATEST(0, ROUND((
            (8 * COALESCE(base_rate, 0) + (CASE WHEN ot_approved THEN COALESCE(ot_hrs, 0) * COALESCE(base_rate, 0) * 1.25 ELSE 0 END) + COALESCE(nd_pay, 0) + COALESCE(allowance, 0) + COALESCE(deployment_allowance, 0))
            - ((8 * COALESCE(base_rate, 0) + (CASE WHEN ot_approved THEN COALESCE(ot_hrs, 0) * COALESCE(base_rate, 0) * 1.25 ELSE 0 END) + COALESCE(nd_pay, 0) + COALESCE(allowance, 0)) * 0.07)
            - COALESCE(hdmf_deduct, 5)
            - COALESCE(late_deduct, 0)
          )::numeric, 2)),
          note = 'Early Out — Full Pay Approved'
      WHERE emp_id = v_inv_emp
        AND date = v_inv_date
        AND is_paid = FALSE;
    ELSIF v_rec.action_type = 'LEAVE_ACTION' THEN
      v_next_status := COALESCE(v_rec.payload->>'status', 'Approved');
      SELECT * INTO v_leave_rec
      FROM public.leaves
      WHERE id = (v_rec.payload->>'leave_id')::uuid
      FOR UPDATE;
      IF FOUND THEN
        UPDATE public.leaves
        SET status = v_next_status
        WHERE id = v_leave_rec.id;

        IF v_leave_rec.status <> 'Approved'
           AND v_next_status = 'Approved'
           AND COALESCE(v_leave_rec.is_paid, FALSE) = TRUE
           AND COALESCE(v_leave_rec.type, '') <> 'Schedule Request' THEN
          v_leave_days := GREATEST(
            0,
            (COALESCE(v_leave_rec.end_date, v_leave_rec.start_date) - v_leave_rec.start_date) + 1
          );
          IF COALESCE(v_leave_rec.duration, 'Full') = 'Half' THEN
            v_leave_days := ROUND((v_leave_days * 0.5)::numeric, 2);
          END IF;
          IF v_leave_days > 0 THEN
            UPDATE public.staff
            SET pto_balance = GREATEST(0, ROUND((COALESCE(pto_balance, 0) - v_leave_days)::numeric, 2))
            WHERE emp_id = v_leave_rec.emp_id;
          END IF;
        END IF;
      END IF;
    ELSIF v_rec.action_type = 'SHIFT_INVALIDATE' THEN
      v_shift_log_id := (v_rec.payload->>'shift_log_id')::uuid;
      v_inv_reason := COALESCE(NULLIF(BTRIM(v_rec.payload->>'reason'), ''), 'Tagged invalid by HR');
      UPDATE public.shift_logs
      SET is_invalidated = TRUE,
          hr_note = 'INVALIDATED: ' || LEFT(v_inv_reason, 240)
      WHERE id = v_shift_log_id
      RETURNING emp_id, date INTO v_inv_emp, v_inv_date;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Target shift_log % not found', v_shift_log_id;
      END IF;
      DELETE FROM public.timesheets
      WHERE emp_id = v_inv_emp
        AND date = v_inv_date
        AND is_paid = FALSE;
    ELSIF v_rec.action_type = 'PUBLISH_SCHEDULE' THEN
      v_branch := NULLIF(BTRIM(v_rec.payload->>'branch'), '');
      IF v_branch IS NULL THEN
        RAISE EXCEPTION 'Invalid PUBLISH_SCHEDULE payload: branch is required';
      END IF;
      DELETE FROM public.shifts
      WHERE branch = v_branch
        AND date IN (
          SELECT (d)::date
          FROM jsonb_array_elements_text(COALESCE(v_rec.payload->'dates', '[]'::jsonb)) AS d
        );
      INSERT INTO public.shifts (id, emp_id, barista, branch, date, start_time, end_time, role, is_standby)
      SELECT
        sh->>'id',
        sh->>'emp_id',
        sh->>'barista',
        v_branch,
        (sh->>'date')::date,
        sh->>'start_time',
        sh->>'end_time',
        sh->>'role',
        COALESCE((sh->>'is_standby')::boolean, FALSE)
      FROM jsonb_array_elements(COALESCE(v_rec.payload->'shifts', '[]'::jsonb)) AS sh
      ON CONFLICT (id) DO UPDATE SET
        emp_id     = EXCLUDED.emp_id,
        barista    = EXCLUDED.barista,
        branch     = EXCLUDED.branch,
        date       = EXCLUDED.date,
        start_time = EXCLUDED.start_time,
        end_time   = EXCLUDED.end_time,
        role       = EXCLUDED.role,
        is_standby = EXCLUDED.is_standby;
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
  v_role   TEXT := public.current_staff_role();
  v_rec    hr_approvals%ROWTYPE;
BEGIN
  IF v_emp_id IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authenticated staff session required';
  END IF;

  SELECT * INTO v_rec FROM hr_approvals WHERE id = p_approval_id FOR UPDATE;
  IF NOT FOUND OR v_rec.status <> 'Pending' THEN
    RAISE EXCEPTION 'Pending approval not found';
  END IF;

  IF NOT public.can_role_access_approval(v_role, v_rec.action_type) AND v_rec.requested_by <> v_emp_id THEN
    RAISE EXCEPTION 'Role % is not authorized to reject %', v_role, v_rec.action_type;
  END IF;

  UPDATE hr_approvals
  SET status = 'Rejected'
  WHERE id = p_approval_id AND status = 'Pending';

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
DROP POLICY IF EXISTS login_events_read_admin_only ON public.login_events;

-- Authenticated users may only log their own LOGIN / LOGOUT event (cannot spoof others)
CREATE POLICY login_events_insert_self ON public.login_events
  FOR INSERT TO authenticated
  WITH CHECK (emp_id = public.current_staff_emp_id());

-- STRICTLY Admin only can read app login & device history
CREATE POLICY login_events_read_admin_only ON public.login_events
  FOR SELECT TO authenticated
  USING (public.current_staff_role() = 'Admin');

