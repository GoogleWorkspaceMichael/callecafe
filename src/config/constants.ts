export const STORE_ROLES = [
  'Manager',
  'Floor Manager',
  'Counter',
  'Barista',
  'Kitchen',
  'Dining',
  'Housekeeper',
  'Parking Attendant',
  'Maintenance'
] as const;

export const CORPORATE_ROLES = [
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
  'Admin',
  'HR',
  'Finance',
  'Head Finance',
  'Manager',
  'Floor Manager',
  'Supervisor'
] as const;

export function canManageAndLaunchKiosk(role: string): boolean {
  return (MANAGER_PLUS_ROLES as readonly string[]).includes(role);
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
  OT_MAX_HOURS: 2.0,
  SSS_RATE: 0.045,
  PHIC_RATE: 0.025,
  HDMF_PER_SHIFT: 5.0,
  REGULAR_HOLIDAY_MULT: 2.0,
  SPECIAL_HOLIDAY_MULT: 1.3,
  STRIKES_TO_SUSPEND: 3,
  PART_TIME_WEEKLY_SHIFT_CAP: 5,
  MIN_REST_HOURS_BETWEEN_SHIFTS: 10,
  FLEXI_ADVANCE_DAYS: 7
} as const;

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
  'FORGIVE_UNDERTIME',
  'SECURITY_UNLOCK',
  'PUBLISH_SCHEDULE'
] as const;

export type ApprovalActionType = (typeof APPROVAL_ACTIONS)[number];

export function canRoleViewApproval(role: string, actionType: string): boolean {
  if (role === 'Admin') return true;
  if (role === 'Finance' || role === 'Head Finance') {
    return ['OT_APPROVE', 'PAYROLL_CUTOFF', 'SHIFT_ADJUST', 'FORGIVE_UNDERTIME', 'PUBLISH_SCHEDULE'].includes(actionType);
  }
  if (role === 'HR') {
    return actionType.startsWith('STAFF_') || actionType.startsWith('SHIFT_') ||
      ['LEAVE_ACTION', 'MASS_LEAVE_ACTION', 'ADD_HOLIDAY', 'FORGIVE_UNDERTIME', 'PUBLISH_SCHEDULE', 'SECURITY_UNLOCK'].includes(actionType);
  }
  if (role === 'Manager') {
    return ['PUBLISH_SCHEDULE', 'LEAVE_ACTION'].includes(actionType);
  }
  if (role === 'Supervisor') {
    return actionType === 'PUBLISH_SCHEDULE';
  }
  return false;
}

export function requiredSignaturesFor(actionType: string): number {
  return actionType === 'PUBLISH_SCHEDULE' ? 3 : 2;
}
