import type {
  ApprovalRecord, BranchShiftTemplate, Delivery, Grievance, Holiday, JobOrder,
  LeaveRequest, Location, LoginEvent, Memo, Recipe, SalesRecord, Shift, ShiftLog, Staff,
  SupplyRequest, Timesheet
} from '../../types/database.types';
import type { ICryptoService } from '../interfaces/IDataIO';

export interface CalleDatabase {
  locations: Location[];
  branch_shift_templates: BranchShiftTemplate[];
  staff: Staff[];
  shifts: Shift[];
  shift_logs: ShiftLog[];
  timesheets: Timesheet[];
  hr_approvals: ApprovalRecord[];
  holidays: Holiday[];
  leaves: LeaveRequest[];
  sales_data: SalesRecord[];
  grievances: Grievance[];
  memos: Memo[];
  supply_requests: SupplyRequest[];
  deliveries: Delivery[];
  job_orders: JobOrder[];
  recipes: Recipe[];
  login_events: LoginEvent[];
}

export const todayIso = (): string => new Date().toISOString().slice(0, 10);

const mkTpl = (
  id: string, branch: string, shift_name: string, start_time: string, end_time: string,
  day_mode: 'REGULAR' | 'PEAK' | 'LOW_TRAFFIC', critical_roles: Record<string, number>, buffer_roles: Record<string, number> = {}
): BranchShiftTemplate => ({ id, branch, shift_name, start_time, end_time, day_mode, critical_roles, buffer_roles, is_active: true });

export const DEFAULT_BRANCH_SHIFT_TEMPLATES: BranchShiftTemplate[] = [
  // Calle Taft (PDF: Mon–Thu Regular 15–17, Fri–Sun Peak 17 incl. Mid Shift)
  mkTpl('t-reg-1', 'Calle Taft', 'Opening', '08:00', '17:00', 'REGULAR', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('t-reg-2', 'Calle Taft', 'Mid-Morning', '10:00', '19:00', 'REGULAR', { Manager: 1, Kitchen: 1, Barista: 1 }),
  mkTpl('t-reg-3', 'Calle Taft', 'Mid-Closing', '15:00', '00:00', 'REGULAR', { Barista: 1, Kitchen: 1, Housekeeper: 1 }),
  mkTpl('t-reg-4', 'Calle Taft', 'Closing', '17:00', '02:00', 'REGULAR', { Manager: 1, Barista: 1, Kitchen: 1, Counter: 1, Dining: 1 }),
  mkTpl('t-pk-1', 'Calle Taft', 'Opening', '08:00', '17:00', 'PEAK', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('t-pk-2', 'Calle Taft', 'Mid-Morning', '10:00', '19:00', 'PEAK', { Manager: 1, Kitchen: 1, Barista: 1 }),
  mkTpl('t-pk-3', 'Calle Taft', 'Mid Shift', '12:00', '21:00', 'PEAK', { Barista: 1, Kitchen: 1 }),
  mkTpl('t-pk-4', 'Calle Taft', 'Mid-Closing', '15:00', '00:00', 'PEAK', { Barista: 1, Kitchen: 1, Housekeeper: 1 }),
  mkTpl('t-pk-5', 'Calle Taft', 'Closing', '17:00', '02:00', 'PEAK', { Manager: 1, Barista: 1, Kitchen: 1, Counter: 1, Dining: 1 }),

  // Calle Tagaytay 24/7 (PDF: 3h staggered starts — Regular 20–25, Peak 30–35 incl. 3 Parking)
  mkTpl('tg-reg-1', 'Calle Tagaytay', 'Opening', '06:00', '15:00', 'REGULAR', { Manager: 1, Barista: 1, Kitchen: 1, Maintenance: 1 }, { Counter: 1 }),
  mkTpl('tg-reg-2', 'Calle Tagaytay', 'Morning', '09:00', '18:00', 'REGULAR', { 'Floor Manager': 1, Kitchen: 1, Dining: 1 }, { Barista: 1 }),
  mkTpl('tg-reg-3', 'Calle Tagaytay', 'Midshift', '12:00', '21:00', 'REGULAR', { Counter: 1, Barista: 1 }, { Dining: 1 }),
  mkTpl('tg-reg-4', 'Calle Tagaytay', 'Afternoon', '15:00', '00:00', 'REGULAR', { Manager: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('tg-reg-5', 'Calle Tagaytay', 'Evening', '18:00', '03:00', 'REGULAR', { 'Floor Manager': 1, Counter: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('tg-reg-6', 'Calle Tagaytay', 'Night', '21:00', '06:00', 'REGULAR', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('tg-reg-7', 'Calle Tagaytay', 'Overnight', '00:00', '09:00', 'REGULAR', { 'Floor Manager': 1 }),
  mkTpl('tg-pk-1', 'Calle Tagaytay', 'Opening', '06:00', '15:00', 'PEAK', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('tg-pk-2', 'Calle Tagaytay', 'Morning', '09:00', '18:00', 'PEAK', { 'Floor Manager': 1, Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('tg-pk-3', 'Calle Tagaytay', 'Midshift', '12:00', '21:00', 'PEAK', { Manager: 1, Counter: 1, Barista: 1, Dining: 1 }),
  mkTpl('tg-pk-4', 'Calle Tagaytay', 'Afternoon', '15:00', '00:00', 'PEAK', { Manager: 1, Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('tg-pk-5', 'Calle Tagaytay', 'Evening', '18:00', '03:00', 'PEAK', { 'Floor Manager': 1, Counter: 1, Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('tg-pk-6', 'Calle Tagaytay', 'Night', '21:00', '06:00', 'PEAK', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('tg-pk-7', 'Calle Tagaytay', 'Overnight', '00:00', '09:00', 'PEAK', { 'Floor Manager': 1, Kitchen: 1, Dining: 1 }),
  mkTpl('tg-pk-8', 'Calle Tagaytay', 'Parking', '12:00', '21:00', 'PEAK', { 'Parking Attendant': 3 }),

  // Calle Dapitan (PDF: Mon–Sun Regular 8, Holidays/No-class Low-Traffic 6–7)
  mkTpl('d-reg-1', 'Calle Dapitan', 'Opening', '08:00', '17:00', 'REGULAR', { Manager: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('d-reg-2', 'Calle Dapitan', 'Mid Shift 1', '12:00', '21:00', 'REGULAR', { Counter: 1 }),
  mkTpl('d-reg-3', 'Calle Dapitan', 'Mid Shift 2', '15:00', '00:00', 'REGULAR', {}, { Any: 1 }),
  mkTpl('d-reg-4', 'Calle Dapitan', 'Closing', '17:00', '02:00', 'REGULAR', { Counter: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('d-low-1', 'Calle Dapitan', 'Opening', '08:00', '17:00', 'LOW_TRAFFIC', { Manager: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('d-low-2', 'Calle Dapitan', 'Mid Shift 1', '12:00', '21:00', 'LOW_TRAFFIC', {}, { Counter: 1 }),
  mkTpl('d-low-3', 'Calle Dapitan', 'Closing', '17:00', '02:00', 'LOW_TRAFFIC', { Counter: 1, Barista: 1, Kitchen: 1 }),

  // Calle España (Real staggered 8-slot blueprint: 8AM-5PM through 5PM-2AM)
  mkTpl('e-reg-1', 'Calle España', 'Opening (8AM–5PM)', '08:00', '17:00', 'REGULAR', { Manager: 1, Barista: 1, Counter: 1, Kitchen: 1 }),
  mkTpl('e-reg-2', 'Calle España', 'Early Mid (9AM–6PM)', '09:00', '18:00', 'REGULAR', { Barista: 1, Kitchen: 1 }),
  mkTpl('e-reg-3', 'Calle España', 'Mid-Morning (10AM–7PM)', '10:00', '19:00', 'REGULAR', { Counter: 1 }),
  mkTpl('e-reg-4', 'Calle España', 'Mid-Day (11AM–8PM)', '11:00', '20:00', 'REGULAR', { Barista: 1 }),
  mkTpl('e-reg-5', 'Calle España', 'Noon Mid (12NN–9PM)', '12:00', '21:00', 'REGULAR', { Counter: 1 }),
  mkTpl('e-reg-6', 'Calle España', 'Afternoon Mid (1PM–10PM)', '13:00', '22:00', 'REGULAR', { Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('e-reg-7', 'Calle España', 'Late Mid (3PM–12MN)', '15:00', '00:00', 'REGULAR', { Barista: 1, Kitchen: 1 }),
  mkTpl('e-reg-8', 'Calle España', 'Closing (5PM–2AM)', '17:00', '02:00', 'REGULAR', { Manager: 1, Barista: 1, Counter: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('e-pk-1', 'Calle España', 'Opening (8AM–5PM)', '08:00', '17:00', 'PEAK', { Manager: 1, Barista: 1, Counter: 1, Kitchen: 1 }),
  mkTpl('e-pk-2', 'Calle España', 'Early Mid (9AM–6PM)', '09:00', '18:00', 'PEAK', { Barista: 1, Kitchen: 1 }),
  mkTpl('e-pk-3', 'Calle España', 'Mid-Morning (10AM–7PM)', '10:00', '19:00', 'PEAK', { Counter: 1, Dining: 1 }),
  mkTpl('e-pk-4', 'Calle España', 'Mid-Day (11AM–8PM)', '11:00', '20:00', 'PEAK', { Barista: 1 }),
  mkTpl('e-pk-5', 'Calle España', 'Noon Mid (12NN–9PM)', '12:00', '21:00', 'PEAK', { Counter: 1 }),
  mkTpl('e-pk-6', 'Calle España', 'Afternoon Mid (1PM–10PM)', '13:00', '22:00', 'PEAK', { Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('e-pk-7', 'Calle España', 'Late Mid (3PM–12MN)', '15:00', '00:00', 'PEAK', { Barista: 1, Kitchen: 1 }),
  mkTpl('e-pk-8', 'Calle España', 'Closing (5PM–2AM)', '17:00', '02:00', 'PEAK', { Manager: 1, Barista: 1, Counter: 1, Kitchen: 1, Dining: 1 }),

  // Calle Intramuros (Real 5-slot role-specific blueprint: 8AM-5PM, 11AM-8PM, 1PM-10PM OIC, 3PM-12MN, 5PM-2AM)
  mkTpl('i-reg-1', 'Calle Intramuros', 'Opening (8AM–5PM)', '08:00', '17:00', 'REGULAR', { Manager: 1, Barista: 1, Counter: 1, Kitchen: 1 }),
  mkTpl('i-reg-2', 'Calle Intramuros', 'Mid-Day (11AM–8PM)', '11:00', '20:00', 'REGULAR', { Kitchen: 1, Barista: 1 }),
  mkTpl('i-reg-3', 'Calle Intramuros', 'OIC Mid (1PM–10PM)', '13:00', '22:00', 'REGULAR', { OIC: 1 }),
  mkTpl('i-reg-4', 'Calle Intramuros', 'Late Mid (3PM–12MN)', '15:00', '00:00', 'REGULAR', { Kitchen: 1, Barista: 1 }),
  mkTpl('i-reg-5', 'Calle Intramuros', 'Closing (5PM–2AM)', '17:00', '02:00', 'REGULAR', { Manager: 1, Counter: 1, 'Head Barista': 1, Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('i-pk-1', 'Calle Intramuros', 'Opening (8AM–5PM)', '08:00', '17:00', 'PEAK', { Manager: 1, Barista: 1, Counter: 1, Kitchen: 1 }),
  mkTpl('i-pk-2', 'Calle Intramuros', 'Mid-Day (11AM–8PM)', '11:00', '20:00', 'PEAK', { Kitchen: 1, Barista: 1 }),
  mkTpl('i-pk-3', 'Calle Intramuros', 'OIC Mid (1PM–10PM)', '13:00', '22:00', 'PEAK', { OIC: 1 }),
  mkTpl('i-pk-4', 'Calle Intramuros', 'Late Mid (3PM–12MN)', '15:00', '00:00', 'PEAK', { Kitchen: 1, Barista: 1 }),
  mkTpl('i-pk-5', 'Calle Intramuros', 'Closing (5PM–2AM)', '17:00', '02:00', 'PEAK', { Manager: 1, Counter: 1, 'Head Barista': 1, Barista: 1, Kitchen: 1, Dining: 1 }),

  mkTpl('s1', 'Calle SM North', 'Opening', '10:00', '19:00', 'REGULAR', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('s2', 'Calle SM North', 'Closing', '13:00', '22:00', 'REGULAR', { Counter: 1, Barista: 1, Kitchen: 1 }, { Dining: 1 }),
  mkTpl('s-pk-1', 'Calle SM North', 'Opening', '10:00', '19:00', 'PEAK', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('s-pk-2', 'Calle SM North', 'Mid Shift', '12:00', '21:00', 'PEAK', { Barista: 1, Dining: 1 }),
  mkTpl('s-pk-3', 'Calle SM North', 'Closing', '13:00', '22:00', 'PEAK', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1 }),

  mkTpl('p1', 'Calle Pastry', 'Early Bake', '04:00', '13:00', 'REGULAR', { Manager: 1, Kitchen: 2 }),
  mkTpl('p2', 'Calle Pastry', 'Afternoon Bake', '11:00', '20:00', 'REGULAR', { Kitchen: 2, Logistics: 1 }),
  mkTpl('p-pk-1', 'Calle Pastry', 'Early Bake', '04:00', '13:00', 'PEAK', { Manager: 1, Kitchen: 3 }),
  mkTpl('p-pk-2', 'Calle Pastry', 'Afternoon Bake', '11:00', '20:00', 'PEAK', { Kitchen: 3, Logistics: 1 }),

  mkTpl('m1', 'Calle Montalban', 'Opening', '10:00', '19:00', 'REGULAR', { Manager: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('m2', 'Calle Montalban', 'Mid Shift', '14:00', '23:00', 'REGULAR', { Counter: 1, Barista: 1 }),
  mkTpl('m3', 'Calle Montalban', 'Closing', '18:00', '03:00', 'REGULAR', { Manager: 1, Barista: 1, Kitchen: 1 }),

  // Calle Baguio 24/7 (4-band cycle including 9PM-6AM and 11PM-8AM Graveyard shifts)
  mkTpl('b1', 'Calle Baguio', 'Morning (8AM–5PM)', '08:00', '17:00', 'REGULAR', { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1 }),
  mkTpl('b2', 'Calle Baguio', 'Mid (12NN–9PM)', '12:00', '21:00', 'REGULAR', { Counter: 1, Barista: 1, Kitchen: 1, Dining: 1 }),
  mkTpl('b3', 'Calle Baguio', 'Evening (5PM–2AM)', '17:00', '02:00', 'REGULAR', { Manager: 1, Barista: 1, Kitchen: 1, Counter: 1 }),
  mkTpl('b4', 'Calle Baguio', 'Graveyard 1 (9PM–6AM)', '21:00', '06:00', 'REGULAR', { 'Floor Manager': 1, Barista: 1, Kitchen: 1 }),
  mkTpl('b5', 'Calle Baguio', 'Graveyard 2 (11PM–8AM)', '23:00', '08:00', 'REGULAR', { Barista: 1, Counter: 1 }),

  mkTpl('a1', 'Calle Admin', 'HQ Standard', '08:00', '17:00', 'REGULAR', { HR: 1, Finance: 1 })
];

export function createSeedDatabase(crypto: ICryptoService): CalleDatabase {
  const today = todayIso();
  const daysAgo = (n: number): string => {
    const [y, m, d] = today.split('-').map(Number);
    return new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) - n)).toISOString().slice(0, 10);
  };
  const enc = (name: string) => crypto.encryptName(name);

  const locations: Location[] = [
    { id: 1, name: 'Calle España', location_type: 'Store', open_time: '08:00', close_time: '02:00', is_24_hours: false, region_code: 'NCR', cluster_zone: 'MANILA_U_BELT', base_rate: 80.63, out_of_region_per_diem: 350, reg_min_staff: 8, reg_max_staff: 15, peak_min_staff: 10, peak_max_staff: 17, peak_days: ['Friday', 'Saturday', 'Sunday'], latitude: 14.6091, longitude: 120.9896, geofence_radius_m: 20, status: 'Active' },
    { id: 2, name: 'Calle Taft', location_type: 'Store', open_time: '08:00', close_time: '02:00', is_24_hours: false, region_code: 'NCR', cluster_zone: 'MANILA_U_BELT', base_rate: 80.63, out_of_region_per_diem: 350, reg_min_staff: 15, reg_max_staff: 17, peak_min_staff: 17, peak_max_staff: 17, peak_days: ['Friday', 'Saturday', 'Sunday'], latitude: 14.5648, longitude: 120.9932, geofence_radius_m: 20, status: 'Active' },
    { id: 3, name: 'Calle Intramuros', location_type: 'Store', open_time: '08:00', close_time: '02:00', is_24_hours: false, region_code: 'NCR', cluster_zone: 'MANILA_U_BELT', base_rate: 80.63, out_of_region_per_diem: 350, reg_min_staff: 8, reg_max_staff: 14, peak_min_staff: 10, peak_max_staff: 16, peak_days: ['Friday', 'Saturday', 'Sunday'], latitude: 14.5896, longitude: 120.9747, geofence_radius_m: 20, status: 'Active' },
    { id: 4, name: 'Calle Dapitan', location_type: 'Store', open_time: '08:00', close_time: '02:00', is_24_hours: false, region_code: 'NCR', cluster_zone: 'MANILA_U_BELT', base_rate: 80.63, out_of_region_per_diem: 350, reg_min_staff: 8, reg_max_staff: 8, peak_min_staff: 8, peak_max_staff: 8, peak_days: ['Friday', 'Saturday', 'Sunday'], latitude: 14.6143, longitude: 120.9888, geofence_radius_m: 20, status: 'Active' },
    { id: 5, name: 'Calle SM North', location_type: 'Mall', open_time: '10:00', close_time: '22:00', is_24_hours: false, region_code: 'NCR', cluster_zone: 'NORTH_MALL', base_rate: 80.63, out_of_region_per_diem: 350, reg_min_staff: 6, reg_max_staff: 10, peak_min_staff: 8, peak_max_staff: 12, peak_days: ['Friday', 'Saturday', 'Sunday'], latitude: 14.6565, longitude: 121.0298, geofence_radius_m: 25, status: 'Active' },
    { id: 6, name: 'Calle Admin', location_type: 'HQ', open_time: '08:00', close_time: '17:00', is_24_hours: false, region_code: 'NCR', cluster_zone: 'HQ', base_rate: 95.00, out_of_region_per_diem: 350, reg_min_staff: 4, reg_max_staff: 8, peak_min_staff: 4, peak_max_staff: 8, peak_days: ['Friday'], latitude: 14.6095, longitude: 120.9901, geofence_radius_m: 20, status: 'Active' },
    { id: 7, name: 'Calle Pastry', location_type: 'Commissary', open_time: '04:00', close_time: '20:00', is_24_hours: false, region_code: 'NCR', cluster_zone: 'COMMISSARY', base_rate: 80.63, out_of_region_per_diem: 350, reg_min_staff: 6, reg_max_staff: 10, peak_min_staff: 8, peak_max_staff: 12, peak_days: ['Friday', 'Saturday'], latitude: 14.6200, longitude: 121.0005, geofence_radius_m: 25, status: 'Active' },
    { id: 8, name: 'Calle Tagaytay', location_type: '24_7', open_time: null, close_time: null, is_24_hours: true, region_code: 'IVA_CAVITE', cluster_zone: 'SOUTH_CAVITE', base_rate: 65.00, out_of_region_per_diem: 350, reg_min_staff: 20, reg_max_staff: 25, peak_min_staff: 30, peak_max_staff: 35, peak_days: ['Friday', 'Saturday', 'Sunday'], latitude: 14.1153, longitude: 120.9621, geofence_radius_m: 25, status: 'Active' },
    { id: 9, name: 'Calle Montalban', location_type: 'Store', open_time: '10:00', close_time: '03:00', is_24_hours: false, region_code: 'IVA_RIZAL', cluster_zone: 'EAST_RIZAL', base_rate: 65.00, out_of_region_per_diem: 350, reg_min_staff: 6, reg_max_staff: 10, peak_min_staff: 8, peak_max_staff: 12, peak_days: ['Friday', 'Saturday', 'Sunday'], latitude: 14.7294, longitude: 121.1422, geofence_radius_m: 20, status: 'Active' },
    { id: 10, name: 'Calle Baguio', location_type: '24_7', open_time: null, close_time: null, is_24_hours: true, region_code: 'CAR_BAGUIO', cluster_zone: 'NORTH_LUZON', base_rate: 58.75, out_of_region_per_diem: 450, reg_min_staff: 14, reg_max_staff: 20, peak_min_staff: 20, peak_max_staff: 26, peak_days: ['Friday', 'Saturday', 'Sunday'], latitude: 16.4023, longitude: 120.5960, geofence_radius_m: 25, status: 'Active' }
  ];

  const branch_shift_templates: BranchShiftTemplate[] = DEFAULT_BRANCH_SHIFT_TEMPLATES.map((t) => ({ ...t }));

  // Demo password hash computed lazily via AuthService on login; '' triggers demo default "calle123"
  const mkStaff = (
    over: Partial<Staff> & Pick<Staff, 'emp_id' | 'name' | 'role' | 'branch'> & {
      raw_first_name?: string;
      raw_middle_name?: string;
      raw_last_name?: string;
      raw_contact?: string;
      raw_email?: string;
      raw_ice_phone?: string;
    }
  ): Staff => {
    const {
      raw_first_name,
      raw_middle_name,
      raw_last_name,
      raw_contact,
      raw_email,
      raw_ice_phone,
      ...rest
    } = over;
    const derivedFull =
      raw_first_name && raw_last_name
        ? [raw_first_name, raw_middle_name, raw_last_name].filter(Boolean).join(' ')
        : rest.name;
    return {
      secondary_roles: [],
      pay_type: 'Hourly',
      rate: 80.63,
      allowance: 0,
      type: 'Regular',
      availability: {},
      pto_balance: 5,
      manager_id: 'CC-001',
      restriction: 'None',
      hire_date: '2025-03-10',
      birthdate: null,
      sss_number: null,
      philhealth_number: null,
      pagibig_number: null,
      tin_number:
        'tin_number' in rest
          ? rest.tin_number
          : rest.sss_number && rest.philhealth_number && rest.pagibig_number
          ? `410-${rest.emp_id.replace(/\D/g, '').padStart(3, '0').slice(-3)}-882-000`
          : null,
      password_hash: '',
      reference_photo: null,
      security_question: 'What is your favorite coffee origin or drink?',
      security_answer_hash: '',
      trusted_devices: ['DEMO-DEVICE-LOCAL'],
      is_setup_complete: true,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active',
      ...rest,
      name: enc(derivedFull),
      first_name: raw_first_name ? enc(raw_first_name) : null,
      middle_name: raw_middle_name ? enc(raw_middle_name) : null,
      last_name: raw_last_name ? enc(raw_last_name) : null,
      contact_number: raw_contact ? enc(raw_contact) : null,
      personal_email: raw_email ? enc(raw_email) : null,
      emergency_contact_phone: raw_ice_phone ? enc(raw_ice_phone) : null
    };
  };

  const todayMonth = today.slice(5, 7);
  const todayDayNum = Number(today.slice(8, 10)) || 15;
  const pad2 = (n: number) => String(Math.max(1, Math.min(28, n))).padStart(2, '0');
  const bdayToday = `1996-${todayMonth}-${String(todayDayNum).padStart(2, '0')}`;
  const bdaySoon = `1998-${todayMonth}-${pad2(todayDayNum < 26 ? todayDayNum + 2 : 2)}`;
  const bdayLater = `1994-${todayMonth}-${pad2(todayDayNum < 23 ? todayDayNum + 5 : 6)}`;

  const staff: Staff[] = [
    mkStaff({
      emp_id: 'CC-000',
      name: 'Don Gabriel Soriano',
      raw_first_name: 'Don Gabriel',
      raw_middle_name: 'Alvarez',
      raw_last_name: 'Soriano',
      role: 'Owner',
      branch: 'Calle Admin',
      pay_type: 'Fixed',
      rate: 250,
      allowance: 1000,
      hustle_badges: 5,
      birthdate: '1985-06-14',
      raw_contact: '0917-100-0001',
      raw_email: 'owner@callecafe.ph',
      emergency_contact_name: 'Elena Soriano',
      emergency_contact_relation: 'Spouse',
      raw_ice_phone: '0917-100-0002',
      sss_number: '34-1000001-0',
      philhealth_number: '12-010000001-0',
      pagibig_number: '1210-0001-0001'
    }),
    mkStaff({
      emp_id: 'CC-001',
      name: 'Gabriel Soriano',
      raw_first_name: 'Gabriel',
      raw_middle_name: 'Alvarez',
      raw_last_name: 'Soriano',
      role: 'Admin',
      branch: 'Calle Admin',
      pay_type: 'Fixed',
      rate: 185,
      allowance: 500,
      hustle_badges: 4,
      birthdate: '1990-08-19',
      raw_contact: '0917-201-4411',
      raw_email: 'admin@callecafe.ph',
      emergency_contact_name: 'Marco Soriano',
      emergency_contact_relation: 'Brother',
      raw_ice_phone: '0917-201-9988',
      sss_number: '34-1204891-2',
      philhealth_number: '12-025194810-4',
      pagibig_number: '1210-4482-9910'
    }),
    mkStaff({
      emp_id: 'CC-002',
      name: 'Clarisse Rivera Santos',
      raw_first_name: 'Clarisse',
      raw_middle_name: 'Rivera',
      raw_last_name: 'Santos',
      role: 'HR',
      branch: 'Calle Admin',
      pay_type: 'Fixed',
      rate: 120,
      allowance: 250,
      restriction: 'Sunday',
      hustle_badges: 2,
      birthdate: bdaySoon,
      raw_contact: '0917-342-8190',
      raw_email: 'clarisse.santos@callecafe.ph',
      emergency_contact_name: 'Lourdes Santos',
      emergency_contact_relation: 'Mother',
      raw_ice_phone: '0917-342-1122',
      sss_number: '34-5591024-8',
      philhealth_number: '12-084210551-9',
      pagibig_number: '1211-8834-1029'
    }),
    mkStaff({
      emp_id: 'CC-003',
      name: 'Rafael Cruz Mendoza',
      raw_first_name: 'Rafael',
      raw_middle_name: 'Cruz',
      raw_last_name: 'Mendoza',
      role: 'Head Finance',
      branch: 'Calle Admin',
      pay_type: 'Fixed',
      rate: 145,
      allowance: 350,
      restriction: 'Sunday',
      hustle_badges: 3,
      birthdate: '1991-04-08',
      raw_contact: '0917-488-2201',
      raw_email: 'rafael.mendoza@callecafe.ph',
      emergency_contact_name: 'Ana Mendoza',
      emergency_contact_relation: 'Spouse',
      raw_ice_phone: '0917-488-2209',
      sss_number: '34-7782310-1',
      philhealth_number: '12-093481202-3',
      pagibig_number: '1212-3004-7715'
    }),
    mkStaff({
      emp_id: 'CC-004',
      name: 'Bianca Morales Reyes',
      raw_first_name: 'Bianca',
      raw_middle_name: 'Morales',
      raw_last_name: 'Reyes',
      role: 'Logistics',
      branch: 'Calle Pastry',
      pay_type: 'Fixed',
      rate: 105,
      allowance: 200,
      birthdate: '1995-07-22',
      raw_contact: '0917-512-3344',
      raw_email: 'bianca.reyes@callecafe.ph',
      emergency_contact_name: 'Danilo Reyes',
      emergency_contact_relation: 'Father',
      raw_ice_phone: '0917-512-7788',
      sss_number: '34-6120987-4',
      philhealth_number: '12-071209445-2',
      pagibig_number: '1212-9081-4432'
    }),
    mkStaff({
      emp_id: 'CC-005',
      name: 'Marco Dizon Villanueva',
      raw_first_name: 'Marco',
      raw_middle_name: 'Dizon',
      raw_last_name: 'Villanueva',
      role: 'Manager',
      secondary_roles: ['Barista', 'Counter'],
      branch: 'Calle Taft',
      pay_type: 'Fixed',
      rate: 115,
      allowance: 200,
      restriction: 'Tuesday',
      hustle_badges: 5,
      birthdate: bdayLater,
      raw_contact: '0917-621-9045',
      raw_email: 'marco.villanueva@callecafe.ph',
      emergency_contact_name: 'Teresa Villanueva',
      emergency_contact_relation: 'Mother',
      raw_ice_phone: '0917-621-0012',
      sss_number: '34-9021455-6',
      philhealth_number: '12-054129883-7',
      pagibig_number: '1213-6520-8411'
    }),
    mkStaff({
      emp_id: 'CC-006',
      name: 'Trisha Uy Lim',
      raw_first_name: 'Trisha',
      raw_middle_name: 'Uy',
      raw_last_name: 'Lim',
      role: 'Floor Manager',
      secondary_roles: ['Barista', 'Dining'],
      branch: 'Calle Tagaytay',
      pay_type: 'Fixed',
      rate: 92,
      allowance: 150,
      restriction: 'Wednesday',
      birthdate: '1993-11-11',
      raw_contact: '0917-703-1180',
      raw_email: 'trisha.lim@callecafe.ph',
      emergency_contact_name: 'Henry Lim',
      emergency_contact_relation: 'Brother',
      raw_ice_phone: '0917-703-1181',
      sss_number: '34-8045123-5',
      philhealth_number: '12-048891230-6',
      pagibig_number: '1213-9902-1174'
    }),
    mkStaff({
      emp_id: 'CC-101',
      name: 'Paolo Navarro Cruz',
      raw_first_name: 'Paolo',
      raw_middle_name: 'Navarro',
      raw_last_name: 'Cruz',
      role: 'Barista',
      secondary_roles: ['Counter', 'Dining'],
      branch: 'Calle Taft',
      rate: 84,
      hustle_badges: 6,
      restriction: 'Wednesday',
      birthdate: bdayToday,
      raw_contact: '0917-845-6102',
      raw_email: 'paolo.cruz@callecafe.ph',
      emergency_contact_name: 'Rosa Cruz',
      emergency_contact_relation: 'Mother',
      raw_ice_phone: '0917-845-6103',
      sss_number: '34-6612098-3',
      philhealth_number: '12-061182940-1',
      pagibig_number: '1214-2190-5503'
    }),
    mkStaff({
      emp_id: 'CC-102',
      name: 'Mikaela Gomez Tan',
      raw_first_name: 'Mikaela',
      raw_middle_name: 'Gomez',
      raw_last_name: 'Tan',
      role: 'Kitchen',
      secondary_roles: ['Barista'],
      branch: 'Calle Taft',
      rate: 82,
      hustle_badges: 2,
      restriction: 'Thursday',
      birthdate: '1997-02-18',
      raw_contact: '0918-412-9077',
      raw_email: 'mikaela.tan@callecafe.ph',
      emergency_contact_name: 'Ramon Tan',
      emergency_contact_relation: 'Father',
      raw_ice_phone: '0918-412-9078',
      sss_number: '34-5102938-7',
      philhealth_number: '12-033412987-5',
      pagibig_number: '1214-7781-3302'
    }),
    mkStaff({
      emp_id: 'CC-103',
      name: 'Jared Castro Aquino',
      raw_first_name: 'Jared',
      raw_middle_name: 'Castro',
      raw_last_name: 'Aquino',
      role: 'Dining',
      secondary_roles: ['Barista', 'Counter'],
      branch: 'Calle Taft',
      rate: 80.63,
      type: 'Part-Time',
      availability: { Monday: ['12:00-22:00'], Wednesday: ['12:00-22:00'], Friday: ['12:00-02:00'], Saturday: ['08:00-02:00'] },
      restriction: 'Sunday',
      birthdate: '2001-05-03',
      raw_contact: '0919-200-5511',
      raw_email: 'jared.aquino@callecafe.ph',
      emergency_contact_name: 'Grace Aquino',
      emergency_contact_relation: 'Mother',
      raw_ice_phone: '0919-200-5512',
      sss_number: '34-7120491-9',
      philhealth_number: '12-091284751-8',
      pagibig_number: '1215-4410-8821'
    }),
    mkStaff({
      emp_id: 'CC-104',
      name: 'Hanna Ramos Bautista',
      raw_first_name: 'Hanna',
      raw_middle_name: 'Ramos',
      raw_last_name: 'Bautista',
      role: 'Counter',
      secondary_roles: ['Barista'],
      branch: 'Calle España',
      rate: 80.63,
      restriction: 'Monday',
      hire_date: daysAgo(12),
      statutory_grace_started_at: daysAgo(12),
      birthdate: '2000-09-14',
      raw_contact: '0917-990-1245',
      raw_email: 'hanna.bautista@callecafe.ph',
      emergency_contact_name: 'Noel Bautista',
      emergency_contact_relation: 'Father',
      raw_ice_phone: '0917-990-1246',
      sss_number: '34-8910244-1',
      philhealth_number: '12-081234990-2',
      pagibig_number: null // Within 30-day first-time hire grace (18 days remaining)
    }),
    mkStaff({
      emp_id: 'CC-105',
      name: 'Nico Delgado Flores',
      raw_first_name: 'Nico',
      raw_middle_name: 'Delgado',
      raw_last_name: 'Flores',
      role: 'Barista',
      secondary_roles: ['Counter'],
      branch: 'Calle Dapitan',
      rate: 80.63,
      strikes: 2,
      restriction: 'Friday',
      hire_date: daysAgo(45),
      statutory_grace_started_at: daysAgo(45),
      birthdate: '1999-03-27',
      raw_contact: '0920-611-4090',
      raw_email: 'nico.flores@callecafe.ph',
      emergency_contact_name: 'Marites Flores',
      emergency_contact_relation: 'Mother',
      raw_ice_phone: '0920-611-4091',
      sss_number: '34-4190822-6',
      philhealth_number: null,
      pagibig_number: null // Over 30 days -> Statutory Hold demo case!
    }),
    mkStaff({
      emp_id: 'CC-106',
      name: 'Bea Pascual Navarro',
      raw_first_name: 'Bea',
      raw_middle_name: 'Pascual',
      raw_last_name: 'Navarro',
      role: 'Barista',
      secondary_roles: ['Dining'],
      branch: 'Calle Tagaytay',
      rate: 65,
      restriction: 'Tuesday',
      birthdate: '1998-01-19',
      raw_contact: '0917-331-8092',
      raw_email: 'bea.navarro@callecafe.ph',
      emergency_contact_name: 'Liza Navarro',
      emergency_contact_relation: 'Sister',
      raw_ice_phone: '0917-331-8093',
      sss_number: '34-6091823-0',
      philhealth_number: '12-066123984-7',
      pagibig_number: '1216-3091-7745'
    }),
    mkStaff({
      emp_id: 'CC-107',
      name: 'Kevin Torres Garcia',
      raw_first_name: 'Kevin',
      raw_middle_name: 'Torres',
      raw_last_name: 'Garcia',
      role: 'Barista',
      secondary_roles: ['Kitchen'],
      branch: 'Calle Baguio',
      rate: 58.75,
      strikes: 3,
      account_status: 'Suspended',
      restriction: 'Thursday',
      birthdate: '1997-10-05',
      raw_contact: '0917-554-2280',
      raw_email: 'kevin.garcia@callecafe.ph',
      emergency_contact_name: 'Rico Garcia',
      emergency_contact_relation: 'Brother',
      raw_ice_phone: '0917-554-2281',
      sss_number: '34-3120981-4',
      philhealth_number: '12-044198220-1',
      pagibig_number: '1216-8821-0093'
    }),
    mkStaff({
      emp_id: 'CC-108',
      name: 'Lara Mendoza Ramos',
      raw_first_name: 'Lara',
      raw_middle_name: 'Mendoza',
      raw_last_name: 'Ramos',
      role: 'Barista',
      secondary_roles: ['Counter'],
      branch: 'Calle Montalban',
      rate: 65,
      hire_date: today,
      is_setup_complete: false,
      restriction: 'Sunday'
    }),
    mkStaff({
      emp_id: 'CC-109',
      name: 'Enzo Perez Dizon',
      raw_first_name: 'Enzo',
      raw_middle_name: 'Perez',
      raw_last_name: 'Dizon',
      role: 'Supervisor',
      secondary_roles: ['Maintenance'],
      branch: 'Calle Admin',
      pay_type: 'Fixed',
      rate: 112,
      allowance: 250,
      birthdate: '1989-08-30',
      raw_contact: '0917-772-9910',
      raw_email: 'enzo.dizon@callecafe.ph',
      emergency_contact_name: 'Carla Dizon',
      emergency_contact_relation: 'Spouse',
      raw_ice_phone: '0917-772-9911',
      sss_number: '34-2190844-5',
      philhealth_number: '12-022984102-9',
      pagibig_number: '1217-1029-4481'
    }),
    mkStaff({
      emp_id: 'CC-110',
      name: 'Carlo Mercado Bautista',
      raw_first_name: 'Carlo',
      raw_middle_name: 'Mercado',
      raw_last_name: 'Bautista',
      role: 'Pastry',
      secondary_roles: ['Logistics'],
      branch: 'Calle Pastry',
      rate: 88,
      allowance: 150,
      restriction: 'Monday',
      birthdate: '1995-04-21',
      raw_contact: '0917-409-3318',
      raw_email: 'carlo.bautista@callecafe.ph',
      emergency_contact_name: 'Mina Bautista',
      emergency_contact_relation: 'Spouse',
      raw_ice_phone: '0917-409-3319',
      sss_number: '34-7789012-3',
      philhealth_number: '12-077891234-5',
      pagibig_number: '1218-5541-2209'
    })
  ];

  const shifts: Shift[] = [
    { id: 'SHF-1', emp_id: 'CC-005', barista: enc('Marco Dizon Villanueva'), branch: 'Calle Taft', date: today, start_time: '08:00', end_time: '17:00', role: 'Manager', is_standby: false },
    { id: 'SHF-2', emp_id: 'CC-101', barista: enc('Paolo Navarro Cruz'), branch: 'Calle Taft', date: today, start_time: '08:00', end_time: '17:00', role: 'Barista', is_standby: false },
    { id: 'SHF-3', emp_id: 'CC-102', barista: enc('Mikaela Gomez Tan'), branch: 'Calle Taft', date: today, start_time: '08:00', end_time: '17:00', role: 'Kitchen', is_standby: false },
    { id: 'SHF-4', emp_id: 'CC-103', barista: enc('Jared Castro Aquino'), branch: 'Calle Taft', date: today, start_time: '15:00', end_time: '00:00', role: 'Dining', is_standby: false },
    { id: 'SHF-5', emp_id: 'CC-104', barista: enc('Hanna Ramos Bautista'), branch: 'Calle España', date: today, start_time: '08:00', end_time: '17:00', role: 'Counter', is_standby: true },
    { id: 'SHF-6', emp_id: 'CC-006', barista: enc('Trisha Uy Lim'), branch: 'Calle Tagaytay', date: today, start_time: '09:00', end_time: '18:00', role: 'Floor Manager', is_standby: false },
    { id: 'SHF-7', emp_id: 'CC-106', barista: enc('Bea Pascual Navarro'), branch: 'Calle Tagaytay', date: today, start_time: '09:00', end_time: '18:00', role: 'Barista', is_standby: false }
  ];

  const shift_logs: ShiftLog[] = [
    { id: 'LOG-1', emp_id: 'CC-005', employee_name: enc('Marco Dizon Villanueva'), branch: 'Calle Taft', date: today, time_in: '07:54', time_in_photo: null, punched_in_branch: 'Calle Taft', break_start: '12:00', break_end: '13:00', time_out: null, time_out_photo: null, punched_out_branch: null, gps_data: '14.5648, 120.9932', early_out_reason: null, hr_note: 'Valid', is_invalidated: false },
    { id: 'LOG-2', emp_id: 'CC-101', employee_name: enc('Paolo Navarro Cruz'), branch: 'Calle Taft', date: today, time_in: '08:02', time_in_photo: null, punched_in_branch: 'Calle Taft', break_start: null, break_end: null, time_out: null, time_out_photo: null, punched_out_branch: null, gps_data: '14.5648, 120.9932', early_out_reason: null, hr_note: 'Valid', is_invalidated: false },
    { id: 'LOG-3', emp_id: 'CC-106', employee_name: enc('Bea Pascual Navarro'), branch: 'Calle Tagaytay', date: today, time_in: '09:00', time_in_photo: null, punched_in_branch: 'Calle Taft', break_start: null, break_end: null, time_out: null, time_out_photo: null, punched_out_branch: null, gps_data: '14.5648, 120.9932', early_out_reason: null, hr_note: 'Cross-Region Deployed (NCR Top-Up)', is_invalidated: false }
  ];

  const timesheets: Timesheet[] = [
    { id: 'TS-1', emp_id: 'CC-101', employee_name: enc('Paolo Navarro Cruz'), role: 'Barista', worked_branch: 'Calle Taft', date: '2026-12-19', time_in: '08:00', time_out: '17:00', reg_hrs: 8, ot_hrs: 0, base_rate: 84, allowance: 50, deployment_allowance: 0, nd_pay: 0, late_deduct: 0, undertime_deduct: 0, gross_pay: 722, sss_deduct: 32.49, phic_deduct: 18.05, hdmf_deduct: 5, net_pay: 666.46, note: 'Regular Shift', early_out_reason: null, ot_approved: false, is_paid: false },
    { id: 'TS-2', emp_id: 'CC-106', employee_name: enc('Bea Pascual Navarro'), role: 'Barista', worked_branch: 'Calle Taft', date: '2026-12-19', time_in: '15:00', time_out: '00:00', reg_hrs: 8, ot_hrs: 0, base_rate: 80.63, allowance: 0, deployment_allowance: 350, nd_pay: 16.13, late_deduct: 0, undertime_deduct: 0, gross_pay: 1011.17, sss_deduct: 29.75, phic_deduct: 16.53, hdmf_deduct: 5, net_pay: 959.89, note: 'Cross-Region Deployment (NCR Top-Up + Per Diem)', early_out_reason: null, ot_approved: false, is_paid: false },
    { id: 'TS-3', emp_id: 'CC-005', employee_name: enc('Marco Dizon Villanueva'), role: 'Manager', worked_branch: 'Calle Tagaytay', date: '2026-12-18', time_in: '09:00', time_out: '18:00', reg_hrs: 8, ot_hrs: 1, base_rate: 115, allowance: 200, deployment_allowance: 350, nd_pay: 0, late_deduct: 0, undertime_deduct: 0, gross_pay: 1613.75, sss_deduct: 56.87, phic_deduct: 31.59, hdmf_deduct: 5, net_pay: 1520.29, note: 'DOLE Home Rate Protected + Cavite Per Diem', early_out_reason: null, ot_approved: true, is_paid: true },
    { id: 'TS-4', emp_id: 'CC-102', employee_name: enc('Mikaela Gomez Tan'), role: 'Kitchen', worked_branch: 'Calle Taft', date: '2026-12-19', time_in: '17:00', time_out: '02:00', reg_hrs: 8, ot_hrs: 0, base_rate: 82, allowance: 0, deployment_allowance: 0, nd_pay: 32.8, late_deduct: 0, undertime_deduct: 0, gross_pay: 688.8, sss_deduct: 31.0, phic_deduct: 17.22, hdmf_deduct: 5, net_pay: 635.58, note: 'Regular Shift (Night Diff)', early_out_reason: null, ot_approved: false, is_paid: false }
  ];

  const hr_approvals: ApprovalRecord[] = [
    { id: 'APR-101', action_type: 'OT_APPROVE', target_info: 'CC-101 Paolo Cruz (+1.5h OT @ Calle Taft)', payload: { timesheet_id: 'TS-1', ot_hrs: 1.5 }, requested_by: 'CC-005', requested_by_name: 'Marco Villanueva', approved_by: ['CC-002'], status: 'Pending', created_at: today },
    { id: 'APR-102', action_type: 'PAYROLL_CUTOFF', target_info: 'Dec 16–31 Payroll Cutoff (All 10 Branches)', payload: { period: '2026-12-16 to 2026-12-31' }, requested_by: 'CC-003', requested_by_name: 'Rafael Mendoza', approved_by: ['CC-003'], status: 'Pending', created_at: today },
    {
      id: 'APR-103',
      action_type: 'PUBLISH_SCHEDULE',
      target_info: `Calle Taft Schedule (${today} · 3 shifts)`,
      payload: {
        branch: 'Calle Taft',
        start_date: today,
        end_date: today,
        num_days: 1,
        dates: [today],
        shift_count: 3,
        unfilled_count: 0,
        shifts: [
          { id: `SHF-DEMO-${today}-1`, emp_id: 'CC-005', barista: enc('Marco Dizon Villanueva'), branch: 'Calle Taft', date: today, start_time: '08:00', end_time: '17:00', role: 'Manager', is_standby: false },
          { id: `SHF-DEMO-${today}-2`, emp_id: 'CC-101', barista: enc('Paolo Navarro Cruz'), branch: 'Calle Taft', date: today, start_time: '08:00', end_time: '17:00', role: 'Barista', is_standby: false },
          { id: `SHF-DEMO-${today}-3`, emp_id: 'CC-102', barista: enc('Mikaela Gomez Tan'), branch: 'Calle Taft', date: today, start_time: '12:00', end_time: '21:00', role: 'Kitchen', is_standby: false }
        ]
      },
      requested_by: 'CC-005',
      requested_by_name: 'Marco Villanueva',
      approved_by: ['CC-005'],
      status: 'Pending',
      created_at: today
    },
    { id: 'APR-104', action_type: 'SECURITY_UNLOCK', target_info: 'Unlock CC-108 Lara Ramos (device mismatch)', payload: { emp_id: 'CC-108' }, requested_by: 'CC-002', requested_by_name: 'Clarisse Santos', approved_by: [], status: 'Pending', created_at: today }
  ];

  const holidays: Holiday[] = [
    { id: 'H1', date: '2026-12-25', name: 'Christmas Day', type: 'Regular' },
    { id: 'H2', date: '2026-12-30', name: 'Rizal Day', type: 'Regular' },
    { id: 'H3', date: '2026-12-31', name: 'Last Day of the Year', type: 'Special' }
  ];

  const leaves: LeaveRequest[] = [
    { id: 'LV-1', emp_id: 'CC-105', type: 'Sick', start_date: today, end_date: today, duration: 'Full', reason: 'Fever and migraine', status: 'Pending Med Cert', hr_note: 'Awaiting medical certificate upload', is_paid: false, med_cert_url: null, created_at: today },
    { id: 'LV-2', emp_id: 'CC-002', type: 'Flexi-Shift', start_date: today, end_date: today, duration: 'Full', reason: 'Year-end HR reconciliation WFH', status: 'Pending', hr_note: null, is_paid: true, med_cert_url: null, created_at: today },
    { id: 'LV-3', emp_id: 'CC-103', type: 'Vacation', start_date: today, end_date: today, duration: 'Full', reason: 'Approved family trip', status: 'Approved', hr_note: 'Approved by HR', is_paid: true, med_cert_url: null, created_at: daysAgo(4) }
  ];

  const sales_data: SalesRecord[] = [
    { id: 'S1', date: '2026-12-18', branch: 'Calle Taft', product_name: 'Spanish Latte', category: 'Espresso', qty_sold: 142, revenue: 24140 },
    { id: 'S2', date: '2026-12-18', branch: 'Calle Tagaytay', product_name: 'Don Gabriel Signature', category: 'Signature', qty_sold: 238, revenue: 46410 },
    { id: 'S3', date: '2026-12-18', branch: 'Calle Baguio', product_name: 'Hot Caramel Macchiato', category: 'Espresso', qty_sold: 185, revenue: 31450 },
    { id: 'S4', date: '2026-12-19', branch: 'Calle Dapitan', product_name: 'Iced Americano', category: 'Espresso', qty_sold: 96, revenue: 12480 },
    { id: 'S5', date: '2026-12-19', branch: 'Calle España', product_name: 'Matcha Oat Latte', category: 'Non-Coffee', qty_sold: 118, revenue: 21830 },
    { id: 'S6', date: '2026-12-19', branch: 'Calle SM North', product_name: 'Burnt Basque Cheesecake', category: 'Pastry', qty_sold: 74, revenue: 16280 },
    { id: 'S7', date: '2026-12-19', branch: 'Calle Montalban', product_name: 'Sea Salt Cold Brew', category: 'Cold Brew', qty_sold: 109, revenue: 19075 }
  ];

  const grievances: Grievance[] = [
    { id: 'GR-1', encrypted_emp_id: crypto.doubleEncryptId('CC-101'), alias: 'Silent Falcon', category: 'Workload', message: 'Peak Friday closing rush at Taft could use one extra dining support after 19:00.', branch: 'Calle Taft', status: 'Unread', created_at: today }
  ];

  const memos: Memo[] = [
    { id: 'MEM-1', emp_id: 'CC-101', type: 'Shift Coverage', message: 'Thank you for covering the extra espresso rush at Calle Taft. +1 Hustle Badge awarded!', issued_by: 'Marco Villanueva', status: 'Unread', created_at: today },
    { id: 'MEM-2', emp_id: 'CC-105', type: 'Verbal Warning', message: 'Reminder: Please upload your Medical Certificate within 48 hours for your Sick Leave.', issued_by: 'Clarisse Santos', status: 'Unread', created_at: today }
  ];

  const supply_requests: SupplyRequest[] = [
    // Historical verified deliveries for Branch Supply Monitor (Taft Fresh Milk -> learned ~3 L/day -> ~1d remaining!)
    {
      id: 'SUP-HIST-1',
      item: 'Fresh Barista Milk (12 L) + 1 more item',
      qty: 16,
      unit: 'L',
      reason: 'Regular weekly milk & syrup replenishment',
      requested_by: 'Marco Villanueva',
      branch: 'Calle Taft',
      req_type: 'Dairy',
      status: 'Verified',
      assigned_driver: 'Carlo Bautista (Van #1)',
      verified_qty: 16,
      verification_note: 'All sealed and chilled at 4°C.',
      verified_by: 'Marco Villanueva',
      dispatched_at: daysAgo(7),
      dispatched_by: 'Bianca Reyes',
      delivered_at: daysAgo(7),
      delivered_by: 'Carlo Bautista',
      verified_at: daysAgo(7),
      items: [
        { id: 'SH1-1', name: 'Fresh Barista Milk', flavor: null, category: 'Dairy', unit: 'L', requested_qty: 12, received_qty: 12 },
        { id: 'SH1-2', name: 'Vanilla Syrup', flavor: null, category: 'Syrup', unit: 'L', requested_qty: 4, received_qty: 4 }
      ],
      created_at: daysAgo(7)
    },
    {
      id: 'SUP-HIST-2',
      item: 'Fresh Barista Milk (12 L)',
      qty: 12,
      unit: 'L',
      reason: 'Mid-week dairy restock',
      requested_by: 'Marco Villanueva',
      branch: 'Calle Taft',
      req_type: 'Dairy',
      status: 'Verified',
      assigned_driver: 'Carlo Bautista (Van #1)',
      verified_qty: 12,
      verification_note: 'Exact Match.',
      verified_by: 'Marco Villanueva',
      dispatched_at: daysAgo(3),
      dispatched_by: 'Bianca Reyes',
      delivered_at: daysAgo(3),
      delivered_by: 'Carlo Bautista',
      verified_at: daysAgo(3),
      items: [
        { id: 'SH2-1', name: 'Fresh Barista Milk', flavor: null, category: 'Dairy', unit: 'L', requested_qty: 12, received_qty: 12 }
      ],
      created_at: daysAgo(3)
    },
    // Tagaytay Almond Croissant baseline (15 pcs every 2d) followed by a 2x weekend surge (30 pcs)
    {
      id: 'SUP-HIST-3',
      item: 'Croissant · Almond (15 pcs)',
      qty: 15,
      unit: 'pcs',
      reason: 'Regular bake allocation',
      requested_by: 'Trisha Lim',
      branch: 'Calle Tagaytay',
      req_type: 'Pastry',
      status: 'Verified',
      assigned_driver: 'Rodel (Van #2)',
      verified_qty: 15,
      verification_note: 'Fresh and crisp.',
      verified_by: 'Trisha Lim',
      dispatched_at: daysAgo(5),
      dispatched_by: 'Bianca Reyes',
      delivered_at: daysAgo(5),
      delivered_by: 'Rodel (Van #2)',
      verified_at: daysAgo(5),
      items: [
        { id: 'SH3-1', name: 'Croissant', flavor: 'Almond', category: 'Pastry', unit: 'pcs', requested_qty: 15, received_qty: 15 }
      ],
      created_at: daysAgo(5)
    },
    {
      id: 'SUP-HIST-4',
      item: 'Croissant · Almond (15 pcs)',
      qty: 15,
      unit: 'pcs',
      reason: 'Regular bake allocation',
      requested_by: 'Trisha Lim',
      branch: 'Calle Tagaytay',
      req_type: 'Pastry',
      status: 'Verified',
      assigned_driver: 'Rodel (Van #2)',
      verified_qty: 15,
      verification_note: 'Exact Match.',
      verified_by: 'Trisha Lim',
      dispatched_at: daysAgo(3),
      dispatched_by: 'Bianca Reyes',
      delivered_at: daysAgo(3),
      delivered_by: 'Rodel (Van #2)',
      verified_at: daysAgo(3),
      items: [
        { id: 'SH4-1', name: 'Croissant', flavor: 'Almond', category: 'Pastry', unit: 'pcs', requested_qty: 15, received_qty: 15 }
      ],
      created_at: daysAgo(3)
    },
    {
      id: 'SUP-HIST-5',
      item: 'Croissant · Almond (30 pcs)',
      qty: 30,
      unit: 'pcs',
      reason: 'Long weekend tourist rush',
      surge_reason: 'Weekend / Holiday Rush',
      requested_by: 'Trisha Lim',
      branch: 'Calle Tagaytay',
      req_type: 'Pastry',
      status: 'Verified',
      assigned_driver: 'Rodel (Van #2)',
      verified_qty: 30,
      verification_note: 'All 30 pcs received intact.',
      verified_by: 'Trisha Lim',
      dispatched_at: daysAgo(1),
      dispatched_by: 'Bianca Reyes',
      delivered_at: daysAgo(1),
      delivered_by: 'Rodel (Van #2)',
      verified_at: daysAgo(1),
      items: [
        { id: 'SH5-1', name: 'Croissant', flavor: 'Almond', category: 'Pastry', unit: 'pcs', requested_qty: 30, received_qty: 30, tray_count: 3, pcs_per_tray: 10 }
      ],
      created_at: daysAgo(1)
    },
    // Active Shopee-style stage 1: To Ship (waiting for Calle Pastry dispatch)
    {
      id: 'SUP-1',
      item: 'Croissant (3 flavors · 50 pcs) + 2 more items',
      qty: 66,
      unit: 'pcs',
      reason: 'Morning pastry display & syrup replenishment',
      requested_by: 'Marco Villanueva',
      branch: 'Calle Taft',
      req_type: 'Pastry',
      status: 'Pending',
      assigned_driver: null,
      verified_qty: null,
      verification_note: null,
      verified_by: null,
      items: [
        { id: 'S1-1', name: 'Croissant', flavor: 'Plain Butter', category: 'Pastry', unit: 'pcs', requested_qty: 20, received_qty: null, tray_count: 2, pcs_per_tray: 10 },
        { id: 'S1-2', name: 'Croissant', flavor: 'Almond', category: 'Pastry', unit: 'pcs', requested_qty: 15, received_qty: null },
        { id: 'S1-3', name: 'Croissant', flavor: 'Pain au Chocolat', category: 'Pastry', unit: 'pcs', requested_qty: 15, received_qty: null },
        { id: 'S1-4', name: 'Caramel Syrup', flavor: null, category: 'Syrup', unit: 'L', requested_qty: 4, received_qty: null },
        { id: 'S1-5', name: 'Don Gabriel Espresso Beans', flavor: null, category: 'Beans', unit: 'kg', requested_qty: 12, received_qty: null }
      ],
      created_at: today
    },
    // Active Shopee-style stage 2: To Receive (In Transit — waiting for Calle Pastry arrival photo)
    {
      id: 'SUP-2',
      item: 'Croissant · Matcha Cream + 2 more items',
      qty: 42,
      unit: 'pcs',
      reason: 'Morning bake & barista milk dispatch',
      requested_by: 'Trisha Lim',
      branch: 'Calle Tagaytay',
      req_type: 'Pastry',
      status: 'In Transit',
      assigned_driver: 'Carlo Bautista (Van #2)',
      dispatched_at: today,
      dispatched_by: 'Bianca Reyes',
      verified_qty: null,
      verification_note: null,
      verified_by: null,
      items: [
        { id: 'S2-1', name: 'Croissant', flavor: 'Matcha Cream', category: 'Pastry', unit: 'pcs', requested_qty: 18, received_qty: null },
        { id: 'S2-2', name: 'Croissant', flavor: 'Ham & Cheese', category: 'Pastry', unit: 'pcs', requested_qty: 12, received_qty: null },
        { id: 'S2-3', name: 'Fresh Barista Milk', flavor: null, category: 'Dairy', unit: 'L', requested_qty: 12, received_qty: null }
      ],
      created_at: today
    },
    // Active Shopee-style stage 3: Arrived / To Confirm (waiting for Manager quantity verification)
    {
      id: 'SUP-3',
      item: 'Barista Oat Milk (8 L) + 1 more item',
      qty: 11,
      unit: 'L',
      reason: 'Mid-day barista bar top-up',
      requested_by: 'Marco Villanueva',
      branch: 'Calle Taft',
      req_type: 'Dairy',
      status: 'Delivered',
      assigned_driver: 'Carlo Bautista (Van #1)',
      dispatched_at: today,
      dispatched_by: 'Bianca Reyes',
      delivered_at: today,
      delivered_by: 'Carlo Bautista',
      delivery_note: 'Dropped off at Taft back counter chilled storage.',
      verified_qty: null,
      verification_note: null,
      verified_by: null,
      items: [
        { id: 'S3-1', name: 'Barista Oat Milk', flavor: null, category: 'Dairy', unit: 'L', requested_qty: 8, received_qty: null },
        { id: 'S3-2', name: 'Hazelnut Syrup', flavor: null, category: 'Syrup', unit: 'L', requested_qty: 3, received_qty: null }
      ],
      created_at: today
    }
  ];

  const deliveries: Delivery[] = [
    { id: 'DEL-1', item: 'Barista Oat Milk (1L)', qty: 48, unit: 'cartons', cost: 7680, logged_by: 'Bianca Reyes', branch: 'Calle Taft', receipt_photo: null, created_at: today }
  ];

  const job_orders: JobOrder[] = [
    { id: 'JO-1', branch: 'Calle Tagaytay', reported_by: 'Trisha Lim', issue_type: 'Espresso Machine', description: 'Grouphead 2 steam pressure dips during peak pulls.', priority: 'High', before_photo_url: null, status: 'In Progress', assigned_tech: 'Enzo Dizon', update_logs: [{ at: today, by: 'Enzo Dizon', note: 'Gasket kit ordered; testing valve tonight.' }], supervisor_note: null, created_at: today },
    { id: 'JO-2', branch: 'Calle Dapitan', reported_by: 'Nico Flores', issue_type: 'AC / Cooling', description: 'Rear dining split-type dripping near outlet.', priority: 'Medium', before_photo_url: null, status: 'Pending', assigned_tech: null, update_logs: [], supervisor_note: null, created_at: today }
  ];

  const recipes: Recipe[] = [
    {
      id: 'REC-1',
      name: 'Spanish Latte',
      category: 'SIGNATURE ESPRESSO',
      yield_note: '16 oz Iced Glass',
      prep_time: '3 mins',
      serving_note: 'Present with clean crema marbling and strawless sip lid; advise guest to stir gently if preferred sweeter.',
      ingredients: '• 18g Don Gabriel House Blend (Fine)\n• 38g Double Espresso Yield\n• 30g Sweetened Condensed Milk\n• 140ml Whole Barista Milk (cold)\n• 160g Crystal Ice\n• Pinch of Ceylon Cinnamon (optional)',
      instructions: '1. Add 30g sweetened condensed milk directly to chilled serving glass.\n2. Pull 38g double shot espresso over 27–29s directly onto condensed milk and swirl to emulsify.\n3. Pack glass with 160g clear cube ice.\n4. Slowly pour 140ml cold barista milk down the side for clean crema marbling.\n5. Present with strawless sip lid and tasting card.',
      photo_b64: null,
      version: 'v1.0',
      version_history: [
        {
          version: 'v1.0',
          previous_version: null,
          change_type: 'initial',
          what_changed: 'Initial Calle Cafe Spanish Latte standard published (30g condensed milk, 18g espresso).',
          why_changed: 'Baseline flagship iced espresso specification across all branches.',
          diff_summary: ['Baseline ingredients & preparation method'],
          proposed_by: 'CC-001',
          proposed_by_name: 'Gabriel Soriano',
          hr_approved_by: 'Clarisse Rivera Santos (HR)',
          finance_approved_by: 'Rafael Cruz Mendoza (Head Finance)',
          approved_at: daysAgo(14)
        }
      ],
      created_at: daysAgo(14)
    },
    {
      id: 'REC-2',
      name: 'Sea Salt Cold Brew',
      category: 'SLOW-STEEP RESERVE',
      yield_note: '16 oz Highball',
      prep_time: '2 mins (18h steep)',
      serving_note: 'Serve immediately while salted microfoam stays buoyant — invite guests to sip through the foam without stirring.',
      ingredients: '• 180ml 18-hour Single-Origin Cold Brew\n• 15ml Muscovado Simple Syrup\n• 45ml Heavy Cream + Milk Foam\n• 1.2g Flaked Sea Salt\n• 140g Crystal Ice',
      instructions: '1. Stir muscovado syrup into chilled cold brew concentrate.\n2. Fill highball glass with ice and pour sweetened brew to 1.5cm below rim.\n3. Whip cream, milk, and flaked sea salt for 12s to velvety microfoam.\n4. Float salted cream gently over the back of a bar spoon.\n5. Serve immediately — advise guests to sip without mixing first.',
      photo_b64: null,
      version: 'v1.0',
      version_history: [
        {
          version: 'v1.0',
          previous_version: null,
          change_type: 'initial',
          what_changed: 'Initial Sea Salt Cold Brew standard published.',
          why_changed: 'Baseline cold brew specification.',
          diff_summary: ['Baseline ingredients & preparation method'],
          proposed_by: 'CC-001',
          proposed_by_name: 'Gabriel Soriano',
          hr_approved_by: 'Clarisse Rivera Santos (HR)',
          finance_approved_by: 'Rafael Cruz Mendoza (Head Finance)',
          approved_at: daysAgo(14)
        }
      ],
      created_at: daysAgo(14)
    },
    {
      id: 'REC-3',
      name: 'Almond Butter Croissant',
      category: 'ARTISAN PASTRY',
      yield_note: '12 pcs (1 Full Tray)',
      prep_time: '22 mins bake',
      serving_note: 'Cool on perforated rack for 15 minutes before boxing for branch dispatch so toasted almond crust stays crisp.',
      ingredients: '• 12 pcs Laminated Butter Croissant Shells (Calle Pastry)\n• 180g Toasted Almond Frangipane Cream\n• 60ml Dark Rum Vanilla Soaking Syrup\n• 90g Sliced Blanched Almonds\n• 20g Snow Icing Sugar (dusting)',
      instructions: '1. Slice baked plain butter croissants horizontally and brush interior lightly with vanilla soaking syrup.\n2. Pipe 15g almond frangipane evenly inside each croissant and close gently.\n3. Spread a thin ribbon of frangipane along the top ridge and press sliced almonds firmly.\n4. Bake at 175°C convection for 14–16 minutes until deep golden amber.\n5. Cool 15 minutes on wire rack, dust lightly with snow icing sugar, and log count by flavor before dispatch.',
      photo_b64: null,
      version: 'v1.0',
      version_history: [
        {
          version: 'v1.0',
          previous_version: null,
          change_type: 'initial',
          what_changed: 'Initial Calle Pastry Almond Butter Croissant batch specification.',
          why_changed: 'Baseline commissary bake standard.',
          diff_summary: ['Baseline ingredients & bake steps'],
          proposed_by: 'CC-001',
          proposed_by_name: 'Gabriel Soriano',
          hr_approved_by: 'Clarisse Rivera Santos (HR)',
          finance_approved_by: 'Rafael Cruz Mendoza (Head Finance)',
          approved_at: daysAgo(14)
        }
      ],
      created_at: daysAgo(14)
    },
    {
      id: 'REC-4',
      name: 'Uji Matcha Oat Cream Latte',
      category: 'SEASONAL & NON-COFFEE',
      yield_note: '16 oz Iced Glass',
      prep_time: '3 mins',
      serving_note: 'Ensure zero matcha clumps before pouring so vibrant emerald gradient floats cleanly atop chilled oat milk.',
      ingredients: '• 4g Ceremonial Uji Matcha (sifted)\n• 40ml Filtered Water (78°C)\n• 15ml Pure Cane Syrup\n• 150ml Barista Oat Milk (chilled)\n• 150g Crystal Ice',
      instructions: '1. Sift 4g Uji matcha into chawan bowl and whisk briskly in W-motion with 40ml 78°C water until micro-froth forms.\n2. Pour 15ml cane syrup and 150ml chilled oat milk over crystal ice in serving glass.\n3. Gently pour whisked matcha over ice cubes to create a distinct two-tone emerald layer.\n4. Wipe rim clean and serve chilled immediately.',
      photo_b64: null,
      version: 'v1.0',
      version_history: [
        {
          version: 'v1.0',
          previous_version: null,
          change_type: 'initial',
          what_changed: 'Initial Uji Matcha Oat Cream Latte standard published.',
          why_changed: 'Baseline non-coffee matcha specification.',
          diff_summary: ['Baseline ingredients & whisking method'],
          proposed_by: 'CC-001',
          proposed_by_name: 'Gabriel Soriano',
          hr_approved_by: 'Clarisse Rivera Santos (HR)',
          finance_approved_by: 'Rafael Cruz Mendoza (Head Finance)',
          approved_at: daysAgo(14)
        }
      ],
      created_at: daysAgo(14)
    }
  ];

  const nowIso = new Date().toISOString();
  const login_events: LoginEvent[] = [
    { id: 'LGN-DEMO-1', emp_id: 'CC-003', employee_name: enc('Rafael Mendoza'), role: 'Head Finance', branch: 'Calle Admin', event_type: 'LOGIN', device_label: 'Chromebook · Chrome', device_id: 'DEV-FIN-01', user_agent: 'Demo Seed', event_date: today, created_at: nowIso },
    { id: 'LGN-DEMO-2', emp_id: 'CC-005', employee_name: enc('Marco Villanueva'), role: 'Manager', branch: 'Calle Taft', event_type: 'LOGIN', device_label: 'Android · Chrome', device_id: 'DEV-TAFT-01', user_agent: 'Demo Seed', event_date: today, created_at: nowIso },
    { id: 'LGN-DEMO-3', emp_id: 'CC-101', employee_name: enc('Paolo Cruz'), role: 'Barista', branch: 'Calle Taft', event_type: 'LOGIN', device_label: 'Android · Chrome', device_id: 'DEV-BAR-01', user_agent: 'Demo Seed', event_date: today, created_at: nowIso },
    { id: 'LGN-DEMO-4', emp_id: 'CC-006', employee_name: enc('Trisha Lim'), role: 'Floor Manager', branch: 'Calle Tagaytay', event_type: 'LOGIN', device_label: 'iPad · Safari', device_id: 'DEV-TAG-01', user_agent: 'Demo Seed', event_date: today, created_at: nowIso }
  ];

  return {
    locations, branch_shift_templates, staff, shifts, shift_logs, timesheets,
    hr_approvals, holidays, leaves, sales_data, grievances, memos,
    supply_requests, deliveries, job_orders, recipes, login_events
  };
}
