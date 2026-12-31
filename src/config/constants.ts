export const STORE_ROLES = [
  'Manager',
  'Floor Manager',
  'Trainee Manager',
  'OIC',
  'Head Barista',
  'Head Chef',
  'Counter',
  'Barista',
  'Kitchen',
  'Pastry',
  'Dining',
  'Housekeeper',
  'Parking Attendant',
  'Maintenance'
] as const;

export const CORPORATE_ROLES = [
  'Owner',
  'Admin',
  'HR',
  'Finance',
  'Head Finance',
  'Logistics',
  'Supervisor'
] as const;

export const ALL_ROLES = [...STORE_ROLES, ...CORPORATE_ROLES] as const;
export type StaffRole = (typeof ALL_ROLES)[number];

export const MANAGER_PLUS_ROLES = [
  'Owner',
  'Admin',
  'HR',
  'Finance',
  'Head Finance',
  'Manager',
  'Floor Manager',
  'Supervisor'
] as const;

export const DEMO_OWNER_DEFAULT_PIN = '202601';

export function canManageAndLaunchKiosk(role: string): boolean {
  return (MANAGER_PLUS_ROLES as readonly string[]).includes(role);
}

export function canViewDeviceLogins(role: string | null | undefined): boolean {
  return role === 'Admin' || role === 'Owner';
}

export function canManageHolidays(role: string | null | undefined): boolean {
  return Boolean(role && ['Owner', 'Admin', 'HR', 'Finance', 'Head Finance'].includes(role));
}

export function canManageStoreCollage(role: string | null | undefined): boolean {
  return Boolean(role && ['Owner', 'Admin', 'HR'].includes(role));
}

export const PAYSLIP_NOTICE_MANAGER_ROLES = [
  'Owner',
  'Admin',
  'HR',
  'Finance',
  'Head Finance'
] as const;

export function canManagePayslipNotices(role: string | null | undefined): boolean {
  return Boolean(role && (PAYSLIP_NOTICE_MANAGER_ROLES as readonly string[]).includes(role));
}

export type RegionCode = 'NCR' | 'IVA_CAVITE' | 'IVA_RIZAL' | 'CAR_BAGUIO';
export type DayMode = 'REGULAR' | 'PEAK' | 'LOW_TRAFFIC';

export const COLORS = {
  latte: '#F1E9DB',
  canvasLight: '#FAF8F5',
  textDark: '#1C0F0A',
  espresso: '#1C0F0A',
  beanCore: '#120A07',
  textLight: '#FAF8F5',
  caramel: '#C67C4E',
  roast: '#3D2516'
} as const;

export const ANIMAL_ALIASES = [
  'Silent Falcon', 'Roasted Otter', 'Velvet Fox', 'Warm Badgers',
  'Quiet Heron', 'Amber Wolf', 'Copper Owl', 'Calm Finch',
  'Golden Koala', 'Cedar Deer'
] as const;

export const SECURITY_QUESTIONS = [
  "What is your mother's maiden name?",
  'What was the name of your first pet?',
  'Which city were you born in?',
  'What is your favorite coffee origin or drink?',
  'What was the name of your elementary school?'
] as const;

export const PAYROLL_CONSTANTS = {
  STANDARD_SHIFT_WORK_HRS: 8,
  MAX_BREAK_DEDUCTION_HRS: 1,
  LATE_FORFEIT_MINUTES: 30,
  ND_PREMIUM_RATE: 0.10,
  ND_START_HOUR: 22,
  ND_END_HOUR: 6,
  OT_MULTIPLIER: 1.25,
  HOLIDAY_OT_MULTIPLIER: 1.30,
  OT_MAX_HOURS: 2.0,
  SSS_RATE: 0.045,
  PHIC_RATE: 0.025,
  HDMF_PER_SHIFT: 5.0,
  REGULAR_HOLIDAY_MULT: 2.0,
  SPECIAL_HOLIDAY_MULT: 1.3,
  STRIKES_TO_SUSPEND: 3,
  REGULAR_WEEKLY_SHIFT_CAP: 6,
  PART_TIME_WEEKLY_SHIFT_CAP: 5,
  MIN_REST_HOURS_BETWEEN_SHIFTS: 10,
  FLEXI_ADVANCE_DAYS: 7
} as const;

export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday'
] as const;

export const SCHEDULE_REQUEST_OPTIONS = [
  'Morning',
  'Mid',
  'Closing',
  'Overnight',
  'Rest Day'
] as const;

export type ScheduleRequestPreference = (typeof SCHEDULE_REQUEST_OPTIONS)[number];

export const RECIPE_PDF_AUTH_ROLES = [
  'Owner',
  'Admin',
  'HR',
  'Finance',
  'Head Finance'
] as const;

export const RECIPE_PROPOSE_ROLES = [
  'Owner',
  'Admin',
  'Manager',
  'Floor Manager'
] as const;

export function canAuthorizeRecipePdfDownload(role: string | null | undefined): boolean {
  return Boolean(role && (RECIPE_PDF_AUTH_ROLES as readonly string[]).includes(role));
}

export function canProposeRecipeUpdate(role: string | null | undefined): boolean {
  return Boolean(role && (RECIPE_PROPOSE_ROLES as readonly string[]).includes(role));
}

export const APPROVAL_ACTIONS = [
  'STAFF_EDIT',
  'STAFF_TERMINATE',
  'ADD_HOLIDAY',
  'SHIFT_ADJUST',
  'SHIFT_INVALIDATE',
  'LEAVE_ACTION',
  'MASS_LEAVE_ACTION',
  'OT_APPROVE',
  'PAYROLL_CUTOFF',
  'THIRTEENTH_MONTH_PAYOUT',
  'FORGIVE_UNDERTIME',
  'EARLY_OUT_FULL_PAY',
  'SECURITY_UNLOCK',
  'PUBLISH_SCHEDULE',
  'RECIPE_UPDATE'
] as const;

export type ApprovalActionType = (typeof APPROVAL_ACTIONS)[number];

export type ApprovalLane = 'scheduling' | 'finance' | 'hr' | 'general';

export const APPROVAL_LANE_META: Record<ApprovalLane, { label: string; description: string }> = {
  scheduling: {
    label: 'Scheduling',
    description: 'Branch shift schedule drafts, shift adjustments, and co-signed publishing.'
  },
  finance: {
    label: 'Finance',
    description: 'Payroll cutoffs, 13th month pay distributions, overtime approvals, early-logout waivers, undertime forgiveness, and recipe version updates.'
  },
  hr: {
    label: 'HR',
    description: 'Staff edits, terminations, unlocks, early-logout waivers, punch invalidations, leaves, holidays, and recipe version updates.'
  },
  general: {
    label: 'General / Management',
    description: 'Executive cross-lane overview across all active approval queues.'
  }
};

export function approvalLaneForAction(actionType: string): ApprovalLane {
  if (['PUBLISH_SCHEDULE', 'SHIFT_ADJUST'].includes(actionType)) {
    return 'scheduling';
  }
  if (['PAYROLL_CUTOFF', 'THIRTEENTH_MONTH_PAYOUT', 'OT_APPROVE', 'FORGIVE_UNDERTIME', 'EARLY_OUT_FULL_PAY', 'RECIPE_UPDATE'].includes(actionType)) {
    return 'finance';
  }
  if (['STAFF_EDIT', 'STAFF_TERMINATE', 'SECURITY_UNLOCK', 'SHIFT_INVALIDATE', 'LEAVE_ACTION', 'MASS_LEAVE_ACTION', 'ADD_HOLIDAY'].includes(actionType)) {
    return 'hr';
  }
  return 'general';
}

/** Returns all department lanes where an approval action should appear (EARLY_OUT_FULL_PAY and RECIPE_UPDATE appear in BOTH Finance & HR). */
export function approvalLanesForAction(actionType: string): ApprovalLane[] {
  if (actionType === 'EARLY_OUT_FULL_PAY' || actionType === 'RECIPE_UPDATE') {
    return ['finance', 'hr'];
  }
  return [approvalLaneForAction(actionType)];
}

export function getAccessibleApprovalLanes(role: string | null | undefined): ApprovalLane[] {
  if (!role) return [];
  if (role === 'Admin' || role === 'Owner') return ['scheduling', 'finance', 'hr', 'general'];
  if (role === 'Finance' || role === 'Head Finance') return ['finance', 'scheduling'];
  if (role === 'HR') return ['hr', 'scheduling'];
  if (role === 'Manager' || role === 'Floor Manager' || role === 'Supervisor') return ['scheduling'];
  return [];
}

export function canRoleViewApproval(role: string, actionType: string): boolean {
  if (role === 'Admin' || role === 'Owner') return true;
  if (actionType === 'EARLY_OUT_FULL_PAY' || actionType === 'RECIPE_UPDATE') {
    return ['Finance', 'Head Finance', 'HR'].includes(role);
  }
  const lane = approvalLaneForAction(actionType);
  if (lane === 'finance') {
    return role === 'Finance' || role === 'Head Finance';
  }
  if (lane === 'hr') {
    return role === 'HR';
  }
  if (lane === 'scheduling') {
    if (actionType === 'PUBLISH_SCHEDULE') {
      return (MANAGER_PLUS_ROLES as readonly string[]).includes(role);
    }
    return ['HR', 'Supervisor', 'Manager', 'Floor Manager'].includes(role);
  }
  return false;
}

export function requiredSignaturesFor(_actionType: string): number {
  return 2;
}
