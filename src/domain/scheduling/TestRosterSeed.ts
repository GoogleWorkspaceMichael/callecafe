import type { Staff } from '../../types/database.types';

export const TEST_STAFF_PREFIX = 'TEST-';

export function isTestStaffId(empId: string | null | undefined): boolean {
  return Boolean(empId && empId.toUpperCase().startsWith(TEST_STAFF_PREFIX));
}

export interface TestRosterSpec {
  emp_id: string;
  plainName: string;
  role: string;
  secondary_roles: string[];
  branch: string;
  type: 'Regular' | 'Part-Time';
  rate: number;
  restriction: string;
  availability?: Record<string, string[]>;
}

const TAFT_SPECS: TestRosterSpec[] = [
  { emp_id: 'TEST-TAFT-01', plainName: '[TEST] Taft Manager A', role: 'Manager', secondary_roles: ['Barista', 'Counter'], branch: 'Calle Taft', type: 'Regular', rate: 115, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAFT-02', plainName: '[TEST] Taft Manager B', role: 'Manager', secondary_roles: ['Dining', 'Counter'], branch: 'Calle Taft', type: 'Regular', rate: 115, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAFT-03', plainName: '[TEST] Taft Manager C', role: 'Manager', secondary_roles: ['Barista'], branch: 'Calle Taft', type: 'Regular', rate: 115, restriction: 'Thursday' },
  { emp_id: 'TEST-TAFT-04', plainName: '[TEST] Taft Manager D', role: 'Manager', secondary_roles: ['Dining'], branch: 'Calle Taft', type: 'Regular', rate: 115, restriction: 'Monday' },
  { emp_id: 'TEST-TAFT-05', plainName: '[TEST] Taft Barista 1', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Monday' },
  { emp_id: 'TEST-TAFT-06', plainName: '[TEST] Taft Barista 2', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAFT-07', plainName: '[TEST] Taft Barista 3', role: 'Barista', secondary_roles: ['Dining'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAFT-08', plainName: '[TEST] Taft Barista 4', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Thursday' },
  { emp_id: 'TEST-TAFT-09', plainName: '[TEST] Taft Barista 5', role: 'Barista', secondary_roles: ['Dining'], branch: 'Calle Taft', type: 'Part-Time', rate: 80.63, restriction: 'Sunday', availability: { Monday: ['12:00-22:00'], Wednesday: ['12:00-22:00'], Friday: ['12:00-02:00'], Saturday: ['08:00-02:00'], Sunday: ['08:00-22:00'] } },
  { emp_id: 'TEST-TAFT-10', plainName: '[TEST] Taft Barista 6', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Taft', type: 'Part-Time', rate: 80.63, restriction: 'Monday', availability: { Tuesday: ['12:00-22:00'], Thursday: ['12:00-22:00'], Friday: ['12:00-02:00'], Saturday: ['08:00-02:00'], Sunday: ['08:00-02:00'] } },
  { emp_id: 'TEST-TAFT-11', plainName: '[TEST] Taft Kitchen 1', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Monday' },
  { emp_id: 'TEST-TAFT-12', plainName: '[TEST] Taft Kitchen 2', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAFT-13', plainName: '[TEST] Taft Kitchen 3', role: 'Kitchen', secondary_roles: ['Barista'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAFT-14', plainName: '[TEST] Taft Kitchen 4', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Thursday' },
  { emp_id: 'TEST-TAFT-15', plainName: '[TEST] Taft Kitchen 5', role: 'Kitchen', secondary_roles: [], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Monday' },
  { emp_id: 'TEST-TAFT-16', plainName: '[TEST] Taft Counter 1', role: 'Counter', secondary_roles: ['Barista', 'Dining'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAFT-17', plainName: '[TEST] Taft Counter 2', role: 'Counter', secondary_roles: ['Dining'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAFT-18', plainName: '[TEST] Taft Dining 1', role: 'Dining', secondary_roles: ['Counter'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Thursday' },
  { emp_id: 'TEST-TAFT-19', plainName: '[TEST] Taft Housekeeper', role: 'Housekeeper', secondary_roles: ['Dining'], branch: 'Calle Taft', type: 'Regular', rate: 80.63, restriction: 'Monday' }
];

const DAPITAN_SPECS: TestRosterSpec[] = [
  { emp_id: 'TEST-DAP-01', plainName: '[TEST] Dapitan Manager', role: 'Manager', secondary_roles: ['Barista', 'Counter'], branch: 'Calle Dapitan', type: 'Regular', rate: 112, restriction: 'Tuesday' },
  { emp_id: 'TEST-DAP-02', plainName: '[TEST] Dapitan Barista 1', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Dapitan', type: 'Regular', rate: 80.63, restriction: 'Wednesday' },
  { emp_id: 'TEST-DAP-03', plainName: '[TEST] Dapitan Barista 2', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Dapitan', type: 'Regular', rate: 80.63, restriction: 'Thursday' },
  { emp_id: 'TEST-DAP-04', plainName: '[TEST] Dapitan Kitchen 1', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Dapitan', type: 'Regular', rate: 80.63, restriction: 'Monday' },
  { emp_id: 'TEST-DAP-05', plainName: '[TEST] Dapitan Kitchen 2', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Dapitan', type: 'Regular', rate: 80.63, restriction: 'Friday' },
  { emp_id: 'TEST-DAP-06', plainName: '[TEST] Dapitan Counter 1', role: 'Counter', secondary_roles: ['Barista'], branch: 'Calle Dapitan', type: 'Regular', rate: 80.63, restriction: 'Tuesday' },
  { emp_id: 'TEST-DAP-07', plainName: '[TEST] Dapitan Counter 2', role: 'Counter', secondary_roles: ['Dining'], branch: 'Calle Dapitan', type: 'Regular', rate: 80.63, restriction: 'Wednesday' },
  { emp_id: 'TEST-DAP-08', plainName: '[TEST] Dapitan Flex 1', role: 'Dining', secondary_roles: ['Barista', 'Counter', 'Kitchen'], branch: 'Calle Dapitan', type: 'Regular', rate: 80.63, restriction: 'Thursday' },
  { emp_id: 'TEST-DAP-09', plainName: '[TEST] Dapitan Flex 2', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Dapitan', type: 'Part-Time', rate: 80.63, restriction: 'Sunday', availability: { Monday: ['12:00-02:00'], Wednesday: ['12:00-02:00'], Friday: ['12:00-02:00'], Saturday: ['08:00-02:00'] } }
];

const TAGAYTAY_SPECS: TestRosterSpec[] = [
  { emp_id: 'TEST-TAG-01', plainName: '[TEST] Tagaytay Mgr 1', role: 'Manager', secondary_roles: ['Floor Manager'], branch: 'Calle Tagaytay', type: 'Regular', rate: 95, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-02', plainName: '[TEST] Tagaytay Mgr 2', role: 'Manager', secondary_roles: ['Floor Manager'], branch: 'Calle Tagaytay', type: 'Regular', rate: 95, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-03', plainName: '[TEST] Tagaytay Mgr 3', role: 'Manager', secondary_roles: ['Floor Manager'], branch: 'Calle Tagaytay', type: 'Regular', rate: 95, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAG-04', plainName: '[TEST] Tagaytay Mgr 4', role: 'Manager', secondary_roles: ['Floor Manager'], branch: 'Calle Tagaytay', type: 'Regular', rate: 95, restriction: 'Thursday' },
  { emp_id: 'TEST-TAG-05', plainName: '[TEST] Tagaytay FlrMgr 1', role: 'Floor Manager', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 90, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-06', plainName: '[TEST] Tagaytay FlrMgr 2', role: 'Floor Manager', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 90, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-07', plainName: '[TEST] Tagaytay FlrMgr 3', role: 'Floor Manager', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 90, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAG-08', plainName: '[TEST] Tagaytay Barista 1', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-09', plainName: '[TEST] Tagaytay Barista 2', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-10', plainName: '[TEST] Tagaytay Barista 3', role: 'Barista', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAG-11', plainName: '[TEST] Tagaytay Barista 4', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Thursday' },
  { emp_id: 'TEST-TAG-12', plainName: '[TEST] Tagaytay Barista 5', role: 'Barista', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Friday' },
  { emp_id: 'TEST-TAG-13', plainName: '[TEST] Tagaytay Barista 6', role: 'Barista', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-14', plainName: '[TEST] Tagaytay Kitchen 1', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-15', plainName: '[TEST] Tagaytay Kitchen 2', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-16', plainName: '[TEST] Tagaytay Kitchen 3', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAG-17', plainName: '[TEST] Tagaytay Kitchen 4', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Thursday' },
  { emp_id: 'TEST-TAG-18', plainName: '[TEST] Tagaytay Kitchen 5', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAG-19', plainName: '[TEST] Tagaytay Kitchen 6', role: 'Kitchen', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-20', plainName: '[TEST] Tagaytay Counter 1', role: 'Counter', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-21', plainName: '[TEST] Tagaytay Counter 2', role: 'Counter', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-22', plainName: '[TEST] Tagaytay Counter 3', role: 'Counter', secondary_roles: ['Barista'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAG-23', plainName: '[TEST] Tagaytay Counter 4', role: 'Counter', secondary_roles: ['Barista'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Thursday' },
  { emp_id: 'TEST-TAG-24', plainName: '[TEST] Tagaytay Dining 1', role: 'Dining', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-25', plainName: '[TEST] Tagaytay Dining 2', role: 'Dining', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-26', plainName: '[TEST] Tagaytay Dining 3', role: 'Dining', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAG-27', plainName: '[TEST] Tagaytay Dining 4', role: 'Dining', secondary_roles: ['Counter'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Thursday' },
  { emp_id: 'TEST-TAG-28', plainName: '[TEST] Tagaytay Dining 5', role: 'Dining', secondary_roles: [], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-29', plainName: '[TEST] Tagaytay Dining 6', role: 'Dining', secondary_roles: [], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-30', plainName: '[TEST] Tagaytay Dining 7', role: 'Dining', secondary_roles: [], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Wednesday' },
  { emp_id: 'TEST-TAG-31', plainName: '[TEST] Tagaytay Maint 1', role: 'Maintenance', secondary_roles: ['Dining'], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Thursday' },
  { emp_id: 'TEST-TAG-32', plainName: '[TEST] Tagaytay Park 1', role: 'Parking Attendant', secondary_roles: [], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Monday' },
  { emp_id: 'TEST-TAG-33', plainName: '[TEST] Tagaytay Park 2', role: 'Parking Attendant', secondary_roles: [], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Tuesday' },
  { emp_id: 'TEST-TAG-34', plainName: '[TEST] Tagaytay Park 3', role: 'Parking Attendant', secondary_roles: [], branch: 'Calle Tagaytay', type: 'Regular', rate: 65, restriction: 'Wednesday' }
];

export function getTestRosterSpecsForBranch(branch: string, baseRate = 80.63): TestRosterSpec[] {
  if (branch === 'Calle Taft') return TAFT_SPECS;
  if (branch === 'Calle Dapitan') return DAPITAN_SPECS;
  if (branch === 'Calle Tagaytay') return TAGAYTAY_SPECS;

  const slug = branch.replace(/^Calle\s+/i, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'BR';
  return [
    { emp_id: `TEST-${slug}-01`, plainName: `[TEST] ${branch} Manager`, role: 'Manager', secondary_roles: ['Barista', 'Counter'], branch, type: 'Regular', rate: Math.max(baseRate + 25, 95), restriction: 'Tuesday' },
    { emp_id: `TEST-${slug}-02`, plainName: `[TEST] ${branch} Barista 1`, role: 'Barista', secondary_roles: ['Counter'], branch, type: 'Regular', rate: baseRate, restriction: 'Wednesday' },
    { emp_id: `TEST-${slug}-03`, plainName: `[TEST] ${branch} Barista 2`, role: 'Barista', secondary_roles: ['Dining'], branch, type: 'Regular', rate: baseRate, restriction: 'Thursday' },
    { emp_id: `TEST-${slug}-04`, plainName: `[TEST] ${branch} Kitchen 1`, role: 'Kitchen', secondary_roles: ['Dining'], branch, type: 'Regular', rate: baseRate, restriction: 'Monday' },
    { emp_id: `TEST-${slug}-05`, plainName: `[TEST] ${branch} Kitchen 2`, role: 'Kitchen', secondary_roles: [], branch, type: 'Regular', rate: baseRate, restriction: 'Friday' },
    { emp_id: `TEST-${slug}-06`, plainName: `[TEST] ${branch} Counter 1`, role: 'Counter', secondary_roles: ['Barista'], branch, type: 'Regular', rate: baseRate, restriction: 'Tuesday' }
  ];
}

/**
 * Builds real removable Staff rows prefixed with TEST-.
 * Intentionally carries no Auth login or password hash so it can test live
 * auto-scheduling without creating usable login accounts.
 */
export async function buildTestStaffRows(
  branch: string,
  baseRate: number,
  encryptName: (plain: string) => Promise<string>,
  options?: { includeDemoHashFields?: boolean }
): Promise<Staff[]> {
  const specs = getTestRosterSpecsForBranch(branch, baseRate);
  const hireDate = new Date().toISOString().slice(0, 10);
  const rows: Staff[] = [];
  for (const spec of specs) {
    const encryptedName = await encryptName(spec.plainName);
    const baseRow: Staff = {
      emp_id: spec.emp_id,
      name: encryptedName,
      role: spec.role,
      secondary_roles: spec.secondary_roles,
      branch: spec.branch,
      pay_type: 'Hourly',
      rate: spec.rate,
      allowance: 0,
      type: spec.type,
      availability: spec.availability ?? {},
      pto_balance: 5,
      manager_id: null,
      restriction: spec.restriction,
      hire_date: hireDate,
      reference_photo: null,
      security_question: null,
      trusted_devices: [],
      is_setup_complete: false,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    };
    if (options?.includeDemoHashFields) {
      baseRow.password_hash = '';
      baseRow.security_answer_hash = '';
    }
    rows.push(baseRow);
  }
  return rows;
}
