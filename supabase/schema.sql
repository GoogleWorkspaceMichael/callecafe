-- Calle Cafe Workforce & ERP Platform (V7.0) — Supabase PostgreSQL Schema

CREATE TABLE IF NOT EXISTS locations (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    location_type TEXT DEFAULT 'Store',
    open_time TEXT,
    close_time TEXT,
    is_24_hours BOOLEAN DEFAULT FALSE,
    region_code TEXT NOT NULL DEFAULT 'NCR',
    cluster_zone TEXT NOT NULL DEFAULT 'MANILA_U_BELT',
    base_rate NUMERIC DEFAULT 0,
    out_of_region_per_diem NUMERIC DEFAULT 350,
    reg_min_staff INT DEFAULT 6,
    reg_max_staff INT DEFAULT 15,
    peak_min_staff INT DEFAULT 8,
    peak_max_staff INT DEFAULT 17,
    peak_days JSONB DEFAULT '["Friday","Saturday","Sunday"]'::jsonb,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    geofence_radius_m INT DEFAULT 20,
    allowed_wifi_ips TEXT[] DEFAULT '{}',
    status TEXT DEFAULT 'Active'
);

CREATE TABLE IF NOT EXISTS branch_shift_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch TEXT REFERENCES locations(name) ON DELETE CASCADE,
    shift_name TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    day_mode TEXT NOT NULL DEFAULT 'REGULAR',
    critical_roles JSONB NOT NULL DEFAULT '{}'::jsonb,
    buffer_roles JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS staff (
    emp_id TEXT PRIMARY KEY,
    auth_user_id UUID UNIQUE,
    name TEXT NOT NULL,
    role TEXT DEFAULT 'Barista',
    secondary_roles JSONB DEFAULT '[]'::jsonb,
    branch TEXT REFERENCES locations(name) ON UPDATE CASCADE,
    pay_type TEXT DEFAULT 'Hourly',
    rate NUMERIC DEFAULT 0,
    allowance NUMERIC DEFAULT 0,
    type TEXT DEFAULT 'Regular',
    availability JSONB DEFAULT '{}'::jsonb,
    pto_balance NUMERIC DEFAULT 0,
    manager_id TEXT,
    restriction TEXT DEFAULT 'None',
    hire_date DATE,
    sss_number TEXT,
    philhealth_number TEXT,
    pagibig_number TEXT,
    tin_number TEXT,
    reference_photo TEXT,
    security_question TEXT,
    trusted_devices JSONB DEFAULT '[]'::jsonb,
    is_setup_complete BOOLEAN DEFAULT FALSE,
    is_locked BOOLEAN DEFAULT FALSE,
    strikes INT DEFAULT 0,
    hustle_badges INT DEFAULT 0,
    account_status TEXT DEFAULT 'Active',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Password and security-answer hashes never live on the client-readable staff row.
CREATE TABLE IF NOT EXISTS staff_secrets (
    emp_id TEXT PRIMARY KEY REFERENCES staff(emp_id) ON DELETE CASCADE,
    password_hash TEXT,
    security_answer_hash TEXT,
    trusted_devices JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shifts (
    id TEXT PRIMARY KEY,
    emp_id TEXT REFERENCES staff(emp_id) ON DELETE CASCADE,
    barista TEXT,
    branch TEXT,
    date DATE NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    role TEXT,
    is_standby BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shift_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    emp_id TEXT REFERENCES staff(emp_id) ON DELETE CASCADE,
    employee_name TEXT NOT NULL,
    branch TEXT,
    date DATE NOT NULL,
    time_in TEXT,
    time_in_photo TEXT,
    punched_in_branch TEXT,
    break_start TEXT,
    break_end TEXT,
    time_out TEXT,
    time_out_photo TEXT,
    punched_out_branch TEXT,
    gps_data TEXT,
    early_out_reason TEXT,
    hr_note TEXT DEFAULT 'Valid',
    is_invalidated BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_shift_logs_emp_date_unique ON shift_logs (emp_id, date);

CREATE TABLE IF NOT EXISTS timesheets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    emp_id TEXT REFERENCES staff(emp_id) ON DELETE CASCADE,
    employee_name TEXT NOT NULL,
    role TEXT,
    worked_branch TEXT,
    date DATE NOT NULL,
    time_in TEXT NOT NULL,
    time_out TEXT NOT NULL,
    reg_hrs NUMERIC DEFAULT 0,
    ot_hrs NUMERIC DEFAULT 0,
    base_rate NUMERIC DEFAULT 0,
    allowance NUMERIC DEFAULT 0,
    deployment_allowance NUMERIC DEFAULT 0,
    nd_pay NUMERIC DEFAULT 0,
    late_deduct NUMERIC DEFAULT 0,
    undertime_deduct NUMERIC DEFAULT 0,
    gross_pay NUMERIC DEFAULT 0,
    sss_deduct NUMERIC DEFAULT 0,
    phic_deduct NUMERIC DEFAULT 0,
    hdmf_deduct NUMERIC DEFAULT 0,
    net_pay NUMERIC DEFAULT 0,
    note TEXT,
    early_out_reason TEXT,
    ot_approved BOOLEAN DEFAULT FALSE,
    is_paid BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_approvals (
    id TEXT PRIMARY KEY,
    action_type TEXT NOT NULL,
    target_info TEXT NOT NULL,
    payload JSONB NOT NULL,
    requested_by TEXT NOT NULL,
    requested_by_name TEXT NOT NULL,
    approved_by JSONB DEFAULT '[]'::jsonb,
    status TEXT DEFAULT 'Pending',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS holidays (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    date DATE NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leaves (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    emp_id TEXT REFERENCES staff(emp_id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    duration TEXT DEFAULT 'Full',
    reason TEXT,
    status TEXT DEFAULT 'Pending',
    hr_note TEXT,
    is_paid BOOLEAN DEFAULT FALSE,
    med_cert_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales_data (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    date DATE NOT NULL,
    branch TEXT NOT NULL,
    product_name TEXT NOT NULL,
    category TEXT,
    qty_sold INT DEFAULT 0,
    revenue NUMERIC DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS grievances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    encrypted_emp_id TEXT NOT NULL,
    alias TEXT NOT NULL,
    category TEXT NOT NULL,
    message TEXT NOT NULL,
    branch TEXT,
    status TEXT DEFAULT 'Unread',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS memos (
    id TEXT PRIMARY KEY,
    emp_id TEXT REFERENCES staff(emp_id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    message TEXT NOT NULL,
    issued_by TEXT NOT NULL,
    status TEXT DEFAULT 'Unread',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS supply_requests (
    id TEXT PRIMARY KEY,
    item TEXT NOT NULL,
    qty INT DEFAULT 0,
    unit TEXT,
    reason TEXT,
    requested_by TEXT,
    branch TEXT,
    req_type TEXT DEFAULT 'Pastry',
    status TEXT DEFAULT 'Pending',
    assigned_driver TEXT,
    verified_qty INT,
    verification_note TEXT,
    verified_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item TEXT NOT NULL,
    qty NUMERIC DEFAULT 0,
    unit TEXT,
    cost NUMERIC DEFAULT 0,
    logged_by TEXT,
    branch TEXT,
    receipt_photo TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS job_orders (
    id TEXT PRIMARY KEY,
    branch TEXT,
    reported_by TEXT,
    issue_type TEXT,
    description TEXT,
    priority TEXT,
    before_photo_url TEXT,
    status TEXT DEFAULT 'Pending',
    assigned_tech TEXT,
    update_logs JSONB DEFAULT '[]'::jsonb,
    supervisor_note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT,
    ingredients TEXT,
    instructions TEXT,
    photo_b64 TEXT,
    yield_note TEXT,
    prep_time TEXT,
    serving_note TEXT,
    version TEXT DEFAULT 'v1.0',
    version_history JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE recipes ADD COLUMN IF NOT EXISTS yield_note TEXT;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS prep_time TEXT;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS serving_note TEXT;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS version TEXT DEFAULT 'v1.0';
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS version_history JSONB DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS login_events (
    id TEXT PRIMARY KEY,
    emp_id TEXT REFERENCES staff(emp_id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_login_events_date_branch ON login_events (event_date DESC, branch);
CREATE INDEX IF NOT EXISTS idx_login_events_emp_created ON login_events (emp_id, created_at DESC);

-- Default-deny for the core tables plus staff_secrets.
-- Role policies, co_sign_approval / reject_approval, and the private photo bucket
-- are in security_hardening.sql. Run that file next. No QR login in this pass.
ALTER TABLE login_events            ENABLE ROW LEVEL SECURITY;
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
ALTER TABLE staff_secrets           FORCE ROW LEVEL SECURITY;
