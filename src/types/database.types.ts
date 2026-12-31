import type { DayMode, RegionCode } from '../config/constants';

export interface Location {
  id: number;
  name: string;
  location_type: 'Store' | '24_7' | 'Mall' | 'Commissary' | 'HQ';
  open_time: string | null;
  close_time: string | null;
  is_24_hours: boolean;
  region_code: RegionCode;
  cluster_zone: string;
  base_rate: number;
  out_of_region_per_diem: number;
  reg_min_staff: number;
  reg_max_staff: number;
  peak_min_staff: number;
  peak_max_staff: number;
  peak_days: string[];
  latitude?: number | null;
  longitude?: number | null;
  geofence_radius_m?: number | null;
  allowed_wifi_ips?: string[] | null;
  status: 'Active' | 'Inactive';
}

export interface BranchShiftTemplate {
  id: string;
  branch: string;
  shift_name: string;
  start_time: string;
  end_time: string;
  day_mode: DayMode;
  critical_roles: Record<string, number>;
  buffer_roles: Record<string, number>;
  is_active: boolean;
}

export interface Staff {
  emp_id: string;
  name: string; // Stored encrypted (ENC-...)
  first_name?: string | null; // Stored encrypted (ENC-...) or plain
  middle_name?: string | null; // Stored encrypted (ENC-...) or plain
  last_name?: string | null; // Stored encrypted (ENC-...) or plain
  role: string;
  secondary_roles: string[];
  branch: string;
  pay_type: 'Hourly' | 'Fixed';
  rate: number;
  allowance: number;
  type: 'Regular' | 'Part-Time';
  availability: Record<string, string[]>; // e.g. { Monday: ['12:00-21:00'] }
  pto_balance: number;
  manager_id: string | null;
  restriction: string; // Weekly mandatory rest day, e.g. 'Sunday' or 'None'
  hire_date: string | null;
  birthdate?: string | null; // YYYY-MM-DD (Month & Day used for monthly celebrants)
  contact_number?: string | null; // Stored encrypted (ENC-...)
  personal_email?: string | null; // Stored encrypted (ENC-...)
  emergency_contact_name?: string | null;
  emergency_contact_relation?: string | null;
  emergency_contact_phone?: string | null; // Stored encrypted (ENC-...)
  statutory_grace_started_at?: string | null; // YYYY-MM-DD for 30-day statutory ID rule
  sss_number?: string | null;
  philhealth_number?: string | null;
  pagibig_number?: string | null;
  tin_number?: string | null;
  auth_user_id?: string | null;
  /** Demo mode only. Live passwords live in Supabase Auth, never on this row. */
  password_hash?: string;
  /** Demo mode only. Live owner PIN lives in server env / staff_secrets. */
  owner_pin_hash?: string | null;
  reference_photo: string | null;
  security_question: string | null;
  /** Demo mode only. Live answer hashes live in staff_secrets. */
  security_answer_hash?: string | null;
  trusted_devices: string[];
  is_setup_complete: boolean;
  is_locked: boolean;
  strikes: number;
  hustle_badges: number;
  account_status: 'Active' | 'Suspended';
  created_at?: string;
}

export interface Shift {
  id: string;
  emp_id: string;
  barista: string; // Encrypted name
  branch: string;
  date: string; // YYYY-MM-DD
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  role: string;
  is_standby: boolean;
  created_at?: string;
}

export interface ShiftLog {
  id: string;
  emp_id: string;
  employee_name: string;
  branch: string;
  date: string;
  time_in: string | null;
  time_in_photo: string | null;
  punched_in_branch: string | null;
  break_start: string | null;
  break_end: string | null;
  time_out: string | null;
  time_out_photo: string | null;
  punched_out_branch: string | null;
  gps_data: string | null;
  early_out_reason: string | null;
  hr_note: string;
  is_invalidated: boolean;
  created_at?: string;
}

export interface Timesheet {
  id: string;
  emp_id: string;
  employee_name: string;
  role: string;
  worked_branch: string;
  date: string;
  time_in: string;
  time_out: string;
  reg_hrs: number;
  ot_hrs: number;
  base_rate: number;
  allowance: number;
  deployment_allowance: number;
  nd_pay: number;
  late_deduct: number;
  undertime_deduct: number;
  gross_pay: number;
  sss_deduct: number;
  phic_deduct: number;
  hdmf_deduct: number;
  net_pay: number;
  note: string | null;
  early_out_reason: string | null;
  ot_approved: boolean;
  is_paid: boolean;
  created_at?: string;
}

export interface Holiday {
  id: string;
  date: string;
  name: string;
  type: 'Regular' | 'Special';
}

export interface LeaveRequest {
  id: string;
  emp_id: string;
  type: 'Sick' | 'Vacation' | 'Unplanned' | 'Emergency' | 'Flexi-Shift' | 'Schedule Request';
  start_date: string;
  end_date: string;
  duration: 'Full' | 'Half' | 'Morning' | 'Mid' | 'Closing' | 'Overnight' | 'Rest Day';
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Pending Med Cert';
  hr_note: string | null;
  is_paid: boolean;
  med_cert_url: string | null;
  created_at?: string;
}

export interface SalesRecord {
  id: string;
  date: string;
  branch: string;
  product_name: string;
  category: string;
  qty_sold: number;
  revenue: number;
  created_at?: string;
}

export interface Grievance {
  id: string;
  encrypted_emp_id: string;
  alias: string;
  category: string;
  message: string;
  branch: string;
  status: 'Unread' | 'Reviewed' | 'Resolved';
  created_at?: string;
}

export interface Memo {
  id: string;
  emp_id: string;
  type:
    | 'Verbal Warning'
    | 'Written Warning'
    | 'Notice of Suspension'
    | 'Shift Coverage'
    | 'General'
    | 'Payslip Receipt';
  message: string;
  issued_by: string;
  status: 'Unread' | 'Acknowledged';
  created_at?: string;
}

export type SupplyCategory = 'Pastry' | 'Dairy' | 'Syrup' | 'Beans' | 'Packaging' | 'Cleaning' | 'Equipment';

export interface SupplyLineItem {
  id: string;
  name: string;
  flavor?: string | null;
  category: SupplyCategory;
  unit: string;
  requested_qty: number;
  received_qty: number | null;
  tray_count?: number | null;
  pcs_per_tray?: number | null;
  item_note?: string | null;
}

export interface SupplyRequest {
  id: string;
  item: string;
  qty: number;
  unit: string;
  reason: string;
  requested_by: string;
  branch: string;
  req_type: SupplyCategory;
  status: 'Pending' | 'In Transit' | 'Delivered' | 'Verified';
  assigned_driver: string | null;
  verified_qty: number | null;
  verification_note: string | null;
  verified_by: string | null;
  items?: SupplyLineItem[] | null;
  surge_reason?: string | null;
  delivery_photo?: string | null;
  dispatched_at?: string | null;
  dispatched_by?: string | null;
  delivered_at?: string | null;
  delivered_by?: string | null;
  delivery_note?: string | null;
  verified_at?: string | null;
  created_at?: string;
}

export interface Delivery {
  id: string;
  item: string;
  qty: number;
  unit: string;
  cost: number;
  logged_by: string;
  branch: string;
  receipt_photo: string | null;
  created_at?: string;
}

export interface JobOrder {
  id: string;
  branch: string;
  reported_by: string;
  issue_type: string;
  description: string;
  priority: 'Low' | 'Medium' | 'High' | 'Critical';
  before_photo_url: string | null;
  status: 'Pending' | 'Assigned' | 'In Progress' | 'Resolved';
  assigned_tech: string | null;
  update_logs: Array<{ at: string; by: string; note: string }>;
  supervisor_note: string | null;
  created_at?: string;
}

export interface RecipeVersionEntry {
  version: string;
  previous_version: string | null;
  change_type: 'initial' | 'minor' | 'major';
  what_changed: string;
  why_changed: string;
  diff_summary?: string[];
  proposed_by: string;
  proposed_by_name: string;
  hr_approved_by?: string | null;
  finance_approved_by?: string | null;
  approved_at: string;
}

export interface Recipe {
  id: string;
  name: string;
  category: string;
  ingredients: string;
  instructions: string;
  photo_b64: string | null;
  yield_note?: string | null;
  prep_time?: string | null;
  serving_note?: string | null;
  version?: string | null;
  version_history?: RecipeVersionEntry[] | null;
  created_at?: string;
}

export interface AuditEntry {
  id: string;
  action: 'POST' | 'PATCH' | 'DELETE';
  table: string;
  target: string;
  timestamp: string;
  summary: string;
}

export interface ApprovalRecord {
  id: string;
  action_type: string;
  target_info: string;
  payload: Record<string, unknown>;
  requested_by: string;
  requested_by_name: string;
  approved_by: string[];
  status: 'Pending' | 'Approved' | 'Rejected';
  created_at?: string;
}

export interface KioskOtp {
  code: string;
  branch: string;
  generatedBy: string;
  expiresAt: number;
}

export interface LoginEvent {
  id: string;
  emp_id: string;
  employee_name: string;
  role: string;
  branch: string;
  event_type: 'LOGIN' | 'LOGOUT';
  device_label: string;
  device_id: string;
  user_agent: string | null;
  event_date: string; // YYYY-MM-DD (Asia/Manila)
  created_at?: string;
}

