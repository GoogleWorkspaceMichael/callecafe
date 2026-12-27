import { describe, expect, it } from 'vitest';
import { CipherService } from '../src/core/crypto/CipherService';
import { CompositeDataWriter } from '../src/core/writers/CompositeDataWriter';
import type { IDataWriter, WriteResult } from '../src/core/interfaces/IDataIO';
import { RegionalWageResolver } from '../src/domain/payroll/RegionalWageResolver';
import { PayrollCalculator } from '../src/domain/payroll/PayrollCalculator';
import { ShiftRuleValidator } from '../src/domain/scheduling/ShiftRuleValidator';
import { ContingencySolver } from '../src/domain/scheduling/ContingencySolver';
import { GatekeeperService } from '../src/domain/attendance/GatekeeperService';
import { DisciplinarySweeper } from '../src/domain/attendance/DisciplinarySweeper';
import { ApprovalExecutorRegistry } from '../src/domain/approvals/ApprovalExecutorRegistry';
import type { Location, Staff } from '../src/types/database.types';
import { formatManilaTime } from '../src/core/utils/timeFormat';
import {
  DEFAULT_GEOFENCE_RADIUS_M,
  evaluateGeofence,
  haversineDistanceMeters,
  validateCoordinates
} from '../src/domain/attendance/GeofenceHelper';
import { AutoScheduleEngine, resolveDayMode } from '../src/domain/scheduling/AutoScheduleEngine';
import { createSeedDatabase } from '../src/core/data/DemoDataStore';
import { canManageAndLaunchKiosk } from '../src/config/constants';
import { parseDeviceInfo, todayManilaIso } from '../src/core/utils/deviceInfo';
import { buildTestStaffRows, isTestStaffId } from '../src/domain/scheduling/TestRosterSeed';
import type { BranchShiftTemplate, Holiday } from '../src/types/database.types';

const ncr = { name: 'Calle Taft', region_code: 'NCR' as const, base_rate: 80.63, out_of_region_per_diem: 350 };
const tagaytay = { name: 'Calle Tagaytay', region_code: 'IVA_CAVITE' as const, base_rate: 65, out_of_region_per_diem: 350 };

describe('CipherService', () => {
  const cipher = new CipherService('unit-test-secret');

  it('round-trips ENC- encrypted names and double-encrypts safe-space IDs', () => {
    const encrypted = cipher.encryptName('Paolo Cruz');
    expect(encrypted.startsWith('ENC-')).toBe(true);
    expect(cipher.decryptName(encrypted)).toBe('Paolo Cruz');
    expect(cipher.doubleEncryptId('CC-101')).not.toBe(cipher.encryptName('CC-101'));
  });

  it('hashes secrets deterministically via SHA-256', async () => {
    const a = await cipher.hashSecret('calle123');
    const b = await cipher.hashSecret('calle123');
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it('decodes legacy callecafe.txt ENC- format including UTF-8 characters', () => {
    const legacyEncode = (text: string, key: string) =>
      `ENC-${Buffer.from(text + key, 'utf8').toString('base64').split('').reverse().join('')}`;
    const legacyCipher = legacyEncode('Señor España', 'unit-test-secret');
    expect(cipher.decryptName(legacyCipher)).toBe('Señor España');
  });

  it('unwraps double-encrypted IDs and safely rejects mismatched keys', () => {
    const dbl = cipher.doubleEncryptId('EMP-101');
    expect(cipher.decryptName(dbl)).toBe('EMP-101');

    const wrongKeyCipher = new CipherService('different-secret');
    expect(wrongKeyCipher.decryptName(dbl)).toBe('[Protected Name]');
  });
});

describe('CompositeDataWriter', () => {
  it('succeeds when at least one writer succeeds and reports partial warning', async () => {
    const ok: IDataWriter = { name: 'Ok', async write(): Promise<WriteResult> { return { success: true, source: 'Ok' }; } };
    const fail: IDataWriter = { name: 'Fail', async write(): Promise<WriteResult> { return { success: false, source: 'Fail', error: 'boom' }; } };
    const composite = new CompositeDataWriter([ok, fail]);
    const res = await composite.write({ action: 'POST', supabaseTable: 'staff', auditTable: 'staff', payload: {} });
    expect(res.success).toBe(true);
    expect(res.error).toContain('Fail');
  });
});

describe('RegionalWageResolver (DOLE Art. 100)', () => {
  const resolver = new RegionalWageResolver();

  it('protects higher NCR rate when deployed to Tagaytay and grants cross-region per diem', () => {
    const res = resolver.resolve(115, ncr, tagaytay);
    expect(res.effectiveBaseRate).toBe(115);
    expect(res.rateSource).toBe('HOME_PROTECTED');
    expect(res.isCrossRegion).toBe(true);
    expect(res.deploymentAllowance).toBe(350);
  });

  it('tops up Tagaytay staff to NCR prevailing wage when deployed to Taft', () => {
    const res = resolver.resolve(65, tagaytay, ncr);
    expect(res.effectiveBaseRate).toBe(80.63);
    expect(res.rateSource).toBe('WORKED_BRANCH_TOPUP');
    expect(res.deploymentAllowance).toBe(350);
  });
});

describe('PayrollCalculator', () => {
  const calc = new PayrollCalculator();

  it('treats 9h block with 1h break as exact 8.0 regular hours (no false OT or early-out)', () => {
    const res = calc.calculateShift({
      timeIn: '08:00', timeOut: '17:00', breakStart: '12:00', breakEnd: '13:00', baseRate: 80, payType: 'Hourly'
    });
    expect(res.regHrs).toBe(8);
    expect(res.otHrs).toBe(0);
    expect(res.isEarlyOut).toBe(false);
    expect(res.earnsHustleBadge).toBe(false);
    expect(Number.isFinite(res.netPay)).toBe(true);
  });

  it('awards hustle badge for >=8h with zero break log and computes ND between 22:00 and 06:00', () => {
    const res = calc.calculateShift({
      timeIn: '17:00', timeOut: '02:00', baseRate: 100, payType: 'Hourly'
    });
    expect(res.earnsHustleBadge).toBe(true);
    expect(res.ndHrs).toBe(4);
    expect(res.ndPay).toBe(40);
  });

  it('forfeits holiday pay multiplier when absent before holiday and caps OT at 2.0h', () => {
    const res = calc.calculateShift({
      timeIn: '08:00', timeOut: '20:00', breakStart: '12:00', breakEnd: '13:00',
      baseRate: 100, payType: 'Hourly', otApproved: true, holidayType: 'Regular', absentBeforeHoliday: true
    });
    expect(res.holidayMultiplier).toBe(1);
    expect(res.otHrs).toBe(2);
  });

  it('keeps deployment allowance non-taxable (excluded from SSS/PHIC base)', () => {
    const res = calc.calculateShift({
      timeIn: '08:00', timeOut: '17:00', breakStart: '12:00', breakEnd: '13:00',
      baseRate: 100, payType: 'Hourly', deploymentAllowance: 350
    });
    expect(res.sssDeduct).toBe(36); // 4.5% of 800, not 1150
    expect(res.phicDeduct).toBe(20); // 2.5% of 800
    expect(res.grossPay).toBe(1150);
  });
});

describe('ShiftRuleValidator', () => {
  const validator = new ShiftRuleValidator();
  const baseStaff: Staff = {
    emp_id: 'CC-1', name: 'Test', role: 'Barista', secondary_roles: [], branch: 'Calle Taft',
    pay_type: 'Hourly', rate: 80.63, allowance: 0, type: 'Part-Time',
    availability: { Monday: ['12:00-22:00'] }, pto_balance: 0, manager_id: null,
    restriction: 'Sunday', hire_date: null, password_hash: '', reference_photo: null,
    security_question: null, security_answer_hash: null, trusted_devices: [],
    is_setup_complete: true, is_locked: false, strikes: 0, hustle_badges: 0, account_status: 'Active'
  };

  it('blocks mandatory rest day unless corporate flexi-shift', () => {
    const blocked = validator.validateAssignment({
      staff: baseStaff, date: '2026-12-20', startTime: '08:00', endTime: '17:00', existingShifts: [], approvedLeaves: []
    });
    expect(blocked.valid).toBe(false);
    const flexi = validator.validateAssignment({
      staff: baseStaff, date: '2026-12-20', startTime: '08:00', endTime: '17:00', existingShifts: [], approvedLeaves: [], isCorporateFlexi: true
    });
    expect(flexi.valid).toBe(true);
  });

  it('enforces 10h rest gap and student availability window', () => {
    const res = validator.validateAssignment({
      staff: baseStaff, date: '2026-12-21', startTime: '08:00', endTime: '17:00', existingShifts: [], approvedLeaves: []
    });
    expect(res.valid).toBe(false);
    expect(res.reasons.some((r) => r.includes('student availability'))).toBe(true);
  });
});

describe('ContingencySolver', () => {
  it('ranks Tier 1 internal reshuffle (0 cost) ahead of Tier 2-4', () => {
    const solver = new ContingencySolver();
    const recs = solver.solveGap({
      date: '2026-12-21', missingRole: 'Barista', shiftStart: '17:00', shiftEnd: '02:00',
      branch: 'Calle Taft', clusterZone: 'MANILA_U_BELT',
      onFloorBufferStaff: [{ emp_id: 'B1', name: 'Jared', secondary_roles: ['Barista'] }],
      eligibleOffDutySameBranch: [{ emp_id: 'S1', name: 'Paolo', role: 'Barista', is_part_time: false }],
      eligibleClusterFloaters: [{ emp_id: 'F1', name: 'Hanna', branch: 'Calle España', role: 'Barista' }],
      shiftManagers: [{ emp_id: 'M1', name: 'Marco' }]
    });
    expect(recs.map((r) => r.tier)).toEqual([
      'TIER_1_INTERNAL_RESHUFFLE',
      'TIER_2_SAME_BRANCH_STANDBY',
      'TIER_3_CLUSTER_FLOATER',
      'TIER_4_MANAGER_OR_OT_BRIDGE'
    ]);
    expect(recs[0].estimatedExtraCost).toBe(0);
  });
});

describe('GatekeeperService & DisciplinarySweeper', () => {
  const gate = new GatekeeperService();
  const sweeper = new DisciplinarySweeper();

  it('bypasses clear-out for 24/7 branches and triggers open/close gates accurately', () => {
    const loc24: Location = { id: 8, name: 'Calle Tagaytay', location_type: '24_7', open_time: null, close_time: null, is_24_hours: true, region_code: 'IVA_CAVITE', cluster_zone: 'SOUTH_CAVITE', base_rate: 65, out_of_region_per_diem: 350, reg_min_staff: 20, reg_max_staff: 25, peak_min_staff: 30, peak_max_staff: 35, peak_days: [], status: 'Active' };
    expect(gate.evaluate(loc24, '21:00', '06:00').requiresStaffClearOut).toBe(false);

    const locPastry: Location = { ...loc24, name: 'Calle Pastry', is_24_hours: false, open_time: '04:00', close_time: '20:00' };
    expect(gate.evaluate(locPastry, '04:00', '13:00').requiresOpeningSop).toBe(true);
    expect(gate.evaluate(locPastry, '11:00', '20:00').requiresClosingGatekeeper).toBe(true);
  });

  it('forfeits shifts >30m late, issues idempotent strike, and auto-suspends at 3 strikes', () => {
    const first = sweeper.evaluateLatePunch('08:00', '08:35', false);
    expect(first.isForfeited).toBe(true);
    expect(first.strikeIssued).toBe(true);
    const second = sweeper.evaluateLatePunch('08:00', '08:40', true);
    expect(second.strikeIssued).toBe(false);
    expect(sweeper.applyStrikes(2, 1).newStatus).toBe('Suspended');
  });
});

describe('ApprovalExecutorRegistry', () => {
  it('dispatches registered handlers and throws for unknown action', async () => {
    const reg = new ApprovalExecutorRegistry();
    let ran = false;
    reg.register({ actionType: 'TEST', requiredSignatures: 2, async execute() { ran = true; } });
    await reg.getHandler('TEST').execute(
      { id: '1', action_type: 'TEST', target_info: '', payload: {}, requested_by: 'A', requested_by_name: 'A', approved_by: [], status: 'Pending' },
      { approverEmpId: 'B', approverName: 'B' }
    );
    expect(ran).toBe(true);
    expect(() => reg.getHandler('MISSING')).toThrow();
  });
});

describe('formatManilaTime', () => {
  it('converts legacy UTC ISO timestamps into 12-hour Asia/Manila time', () => {
    expect(formatManilaTime('2026-07-23T05:30:50.750Z')).toBe('1:30 PM');
    expect(formatManilaTime('2026-07-23T05:39:23.307Z')).toBe('1:39 PM');
    expect(formatManilaTime('2026-07-23T16:00:00.000Z')).toBe('12:00 AM');
  });

  it('formats plain 24-hour punch strings without shifting timezones', () => {
    expect(formatManilaTime('08:00')).toBe('8:00 AM');
    expect(formatManilaTime('17:00')).toBe('5:00 PM');
    expect(formatManilaTime('00:00')).toBe('12:00 AM');
    expect(formatManilaTime('12:15')).toBe('12:15 PM');
  });

  it('handles blank values and already-formatted strings safely', () => {
    expect(formatManilaTime(null)).toBe('—');
    expect(formatManilaTime('')).toBe('—');
    expect(formatManilaTime('1:30 pm')).toBe('1:30 PM');
  });
});

describe('canManageAndLaunchKiosk', () => {
  it('allows Manager and above including Finance and Head Finance', () => {
    for (const role of ['Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor']) {
      expect(canManageAndLaunchKiosk(role)).toBe(true);
    }
    for (const role of ['Barista', 'Counter', 'Kitchen', 'Dining', 'Housekeeper', 'Logistics']) {
      expect(canManageAndLaunchKiosk(role)).toBe(false);
    }
  });
});

describe('GeofenceHelper', () => {
  it('validates lat, lng, and radius bounds', () => {
    expect(validateCoordinates(14.5648, 120.9932, DEFAULT_GEOFENCE_RADIUS_M).valid).toBe(true);
    expect(validateCoordinates(95, 120.9932, 20).valid).toBe(false);
    expect(validateCoordinates(14.5648, 200, 20).valid).toBe(false);
    expect(validateCoordinates(14.5648, 120.9932, 2).valid).toBe(false);
  });

  it('computes distance and caps GPS accuracy buffer at 30m', () => {
    expect(haversineDistanceMeters(14.5648, 120.9932, 14.5648, 120.9932)).toBe(0);

    const inside = evaluateGeofence({
      branchLat: 14.5648, branchLng: 120.9932, baseRadiusMeters: 20,
      userLat: 14.5649, userLng: 120.9932, accuracyMeters: 10
    });
    expect(inside.inside).toBe(true);
    expect(inside.effectiveRadiusMeters).toBe(30);

    const capped = evaluateGeofence({
      branchLat: 14.5648, branchLng: 120.9932, baseRadiusMeters: 20,
      userLat: 14.566, userLng: 120.9932, accuracyMeters: 200
    });
    expect(capped.effectiveRadiusMeters).toBe(50);
    expect(capped.inside).toBe(false);
  });
});

describe('AutoScheduleEngine & PDF blueprints', () => {
  const cipher = new CipherService('blueprint-test-key');
  const seed = createSeedDatabase(cipher);
  const engine = new AutoScheduleEngine(new ShiftRuleValidator());

  const mkStaff = (emp_id: string, role: string, over: Partial<Staff> = {}): Staff => ({
    emp_id, name: emp_id, role, secondary_roles: [], branch: 'Calle Taft',
    pay_type: 'Hourly', rate: 80.63, allowance: 0, type: 'Regular',
    availability: {}, pto_balance: 5, manager_id: null, restriction: 'None',
    hire_date: null, reference_photo: null, security_question: null,
    trusted_devices: [], is_setup_complete: true, is_locked: false,
    strikes: 0, hustle_badges: 0, account_status: 'Active',
    ...over
  });

  it('ships complete PDF shift blueprints for Taft, Tagaytay, and Dapitan', () => {
    const count = (branch: string, mode: 'REGULAR' | 'PEAK' | 'LOW_TRAFFIC') =>
      seed.branch_shift_templates.filter((t) => t.branch === branch && t.day_mode === mode).length;

    expect(count('Calle Taft', 'REGULAR')).toBe(4);
    expect(count('Calle Taft', 'PEAK')).toBe(5);
    expect(count('Calle Tagaytay', 'REGULAR')).toBe(7);
    expect(count('Calle Tagaytay', 'PEAK')).toBe(8);
    expect(count('Calle Dapitan', 'REGULAR')).toBe(4);
    expect(count('Calle Dapitan', 'LOW_TRAFFIC')).toBe(3);

    const parking = seed.branch_shift_templates.find(
      (t) => t.branch === 'Calle Tagaytay' && t.day_mode === 'PEAK' && t.shift_name === 'Parking'
    );
    expect(parking?.critical_roles['Parking Attendant']).toBe(3);
  });

  it('auto-resolves REGULAR, PEAK, and LOW_TRAFFIC modes with safe REGULAR fallback', () => {
    const taft = seed.locations.find((l) => l.name === 'Calle Taft')!;
    const dapitan = seed.locations.find((l) => l.name === 'Calle Dapitan')!;
    const espana = seed.locations.find((l) => l.name === 'Calle España')!;
    const holidays: Holiday[] = [{ id: 'H1', date: '2026-12-25', name: 'Christmas Day', type: 'Regular' }];

    expect(resolveDayMode({ location: taft, date: '2026-12-21', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('REGULAR'); // Mon
    expect(resolveDayMode({ location: taft, date: '2026-12-25', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('PEAK'); // Fri (no LOW_TRAFFIC tpl)
    expect(resolveDayMode({ location: dapitan, date: '2026-12-25', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('LOW_TRAFFIC');
    expect(resolveDayMode({ location: dapitan, date: '2026-12-26', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('REGULAR');
    expect(resolveDayMode({ location: espana, date: '2026-12-26', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('REGULAR');
  });

  it('supports 7-day and 30-day ranges, modeOverrides, exclusion rules, primary preference, and fairness', () => {
    const singleTpl: BranchShiftTemplate[] = [
      {
        id: 'test-reg', branch: 'Calle Taft', shift_name: 'Opening',
        start_time: '08:00', end_time: '17:00', day_mode: 'REGULAR',
        critical_roles: { Barista: 1 }, buffer_roles: { Any: 1 }, is_active: true
      },
      {
        id: 'test-peak', branch: 'Calle Taft', shift_name: 'Peak Open',
        start_time: '08:00', end_time: '17:00', day_mode: 'PEAK',
        critical_roles: { Barista: 2 }, buffer_roles: {}, is_active: true
      }
    ];
    const pool: Staff[] = [
      mkStaff('B1', 'Barista'),
      mkStaff('B2', 'Barista'),
      mkStaff('B3', 'Barista', { account_status: 'Suspended' }),
      mkStaff('B4', 'Barista', { is_locked: true }),
      mkStaff('C1', 'Counter', { secondary_roles: ['Barista'] })
    ];
    const taft = seed.locations.find((l) => l.name === 'Calle Taft')!;

    const week = engine.generateRange({
      location: taft,
      startDate: '2026-12-21',
      numDays: 7,
      templates: singleTpl,
      staffPool: pool,
      existingShifts: [],
      approvedLeaves: [],
      holidays: [],
      modeOverrides: { '2026-12-21': 'PEAK' }
    });

    expect(week.days).toHaveLength(7);
    expect(week.days[0].dayMode).toBe('PEAK');
    expect(week.days[1].dayMode).toBe('REGULAR');
    expect(week.shifts.some((s) => s.emp_id === 'B3' || s.emp_id === 'B4')).toBe(false);

    // Primary Barista shifts must go to B1/B2 before secondary-role C1
    const day0Baristas = week.days[0].shifts.filter((s) => s.role === 'Barista').map((s) => s.emp_id);
    expect(day0Baristas).toEqual(['B1', 'B2']);

    // Flexible 'Any' buffer slot on regular days picks C1
    expect(week.days[1].shifts.some((s) => s.emp_id === 'C1')).toBe(true);

    // 30-day generation returns 30 days cleanly and balances shifts across B1 and B2
    const month = engine.generateRange({
      location: taft,
      startDate: '2026-12-01',
      numDays: 30,
      templates: singleTpl,
      staffPool: pool,
      existingShifts: [],
      approvedLeaves: [],
      holidays: []
    });
    expect(month.days).toHaveLength(30);
    const b1Count = month.shifts.filter((s) => s.emp_id === 'B1').length;
    const b2Count = month.shifts.filter((s) => s.emp_id === 'B2').length;
    expect(Math.abs(b1Count - b2Count)).toBeLessThanOrEqual(2);
  });

  it('fills Dapitan flexible Any slot and excludes missing roles with clear reasons', () => {
    const dapitan = seed.locations.find((l) => l.name === 'Calle Dapitan')!;
    const pool: Staff[] = [
      mkStaff('DM1', 'Manager', { branch: 'Calle Dapitan' }),
      mkStaff('DB1', 'Barista', { branch: 'Calle Dapitan' }),
      mkStaff('DK1', 'Kitchen', { branch: 'Calle Dapitan' }),
      mkStaff('DC1', 'Counter', { branch: 'Calle Dapitan' }),
      mkStaff('DF1', 'Dining', { branch: 'Calle Dapitan' })
    ];
    const day = engine.generateDay({
      branch: dapitan.name,
      date: '2026-12-21',
      dayMode: 'REGULAR',
      templates: seed.branch_shift_templates,
      staffPool: pool,
      existingShifts: [],
      approvedLeaves: []
    });
    expect(day.shifts.some((s) => s.emp_id === 'DF1' && s.start_time === '15:00')).toBe(true);
    expect(day.unfilledSlots.length).toBeGreaterThan(0);
    expect(day.unfilledSlots[0].reason.length).toBeGreaterThan(5);
  });
});

describe('Device info parser & login_events seed', () => {
  it('parses Android Chrome, iPad Safari, and Chromebook user agents cleanly', () => {
    expect(parseDeviceInfo('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36').deviceLabel).toBe('Android · Chrome');
    expect(parseDeviceInfo('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari/604.1').deviceLabel).toBe('iPad · Safari');
    expect(parseDeviceInfo('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36').deviceLabel).toBe('Chromebook · Chrome');
    expect(todayManilaIso(new Date('2026-12-25T16:30:00.000Z'))).toBe('2026-12-26');
  });

  it('seeds demo login_events covering Finance, Manager, and Store staff', () => {
    const cipher = new CipherService('login-seed-key');
    const seed = createSeedDatabase(cipher);
    expect(seed.login_events.length).toBeGreaterThanOrEqual(4);
    expect(seed.login_events.some((e) => e.role === 'Head Finance')).toBe(true);
  });
});

describe('TestRosterSeed & live-scale auto-scheduling', () => {
  it('builds prefixed TEST- rosters with no auth credentials and schedules Taft/Dapitan/Tagaytay PDF patterns', async () => {
    const cipher = new CipherService('roster-test-key');
    const seed = createSeedDatabase(cipher);
    const engine = new AutoScheduleEngine(new ShiftRuleValidator());
    const enc = async (plain: string) => cipher.encryptName(plain);

    const taftRoster = await buildTestStaffRows('Calle Taft', 80.63, enc);
    expect(taftRoster.length).toBe(19);
    expect(taftRoster.every((s) => isTestStaffId(s.emp_id) && !s.is_setup_complete)).toBe(true);

    const dapitanRoster = await buildTestStaffRows('Calle Dapitan', 80.63, enc);
    const tagaytayRoster = await buildTestStaffRows('Calle Tagaytay', 65, enc);

    const taftLoc = seed.locations.find((l) => l.name === 'Calle Taft')!;
    const dapLoc = seed.locations.find((l) => l.name === 'Calle Dapitan')!;
    const tagLoc = seed.locations.find((l) => l.name === 'Calle Tagaytay')!;

    const taftPeak = engine.generateRange({
      location: taftLoc, startDate: '2026-12-25', numDays: 1,
      templates: seed.branch_shift_templates, staffPool: taftRoster,
      existingShifts: [], approvedLeaves: [], holidays: []
    });
    expect(taftPeak.days[0].dayMode).toBe('PEAK');
    expect(taftPeak.shifts.length).toBe(17);

    const dapReg = engine.generateRange({
      location: dapLoc, startDate: '2026-12-21', numDays: 1,
      templates: seed.branch_shift_templates, staffPool: dapitanRoster,
      existingShifts: [], approvedLeaves: [], holidays: []
    });
    expect(dapReg.shifts.length).toBe(8);

    const tagPeak = engine.generateRange({
      location: tagLoc, startDate: '2026-12-26', numDays: 1,
      templates: seed.branch_shift_templates, staffPool: tagaytayRoster,
      existingShifts: [], approvedLeaves: [], holidays: []
    });
    expect(tagPeak.days[0].dayMode).toBe('PEAK');
    expect(tagPeak.shifts.filter((s) => s.role === 'Parking Attendant')).toHaveLength(3);
  });
});
