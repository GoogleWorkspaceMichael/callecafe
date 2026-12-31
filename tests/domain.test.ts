import { describe, expect, it } from 'vitest';
import { CipherService } from '../src/core/crypto/CipherService';
import { CompositeDataWriter } from '../src/core/writers/CompositeDataWriter';
import type { IDataWriter, WriteResult } from '../src/core/interfaces/IDataIO';
import { RegionalWageResolver } from '../src/domain/payroll/RegionalWageResolver';
import { PayrollCalculator } from '../src/domain/payroll/PayrollCalculator';
import {
  ShiftRuleValidator,
  classifyShiftBand,
  formatShiftBandLabel
} from '../src/domain/scheduling/ShiftRuleValidator';
import {
  checkDoleHolidayEntitlement,
  computeEasterSundayIso,
  computeNationalHeroesDayIso,
  getPhilippineHolidaysForYear,
  mergeWithPhilippineHolidays
} from '../src/domain/payroll/PhilippineHolidayCalendar';
import {
  countStatutoryIds,
  formatPagIbigInput,
  formatPhilHealthInput,
  formatSssInput,
  formatTinInput,
  isValidPagIbigNumber,
  isValidPhilHealthNumber,
  isValidSssNumber,
  isValidTinNumber
} from '../src/core/utils/statutoryIds';
import {
  buildBulkStaffTemplateCsv,
  buildCredentialsExportCsv,
  escapeCsvCell,
  getNextEmployeeId,
  parseAndValidateBulkStaffRows,
  parseDelimitedText
} from '../src/domain/hr/BulkStaffImportHelper';
import { ContingencySolver } from '../src/domain/scheduling/ContingencySolver';
import { GatekeeperService } from '../src/domain/attendance/GatekeeperService';
import { DisciplinarySweeper } from '../src/domain/attendance/DisciplinarySweeper';
import {
  buildCalendarMonthGrid,
  buildDailyBranchFloorStatus,
  buildKioskPriorityBoard,
  evaluateEarlyTimeOut,
  evaluateTimeInCutoff,
  expandLeaveDatesInMonth,
  filterKioskOperationalRows,
  prevIsoDate
} from '../src/domain/attendance/DailyFloorStatusHelper';
import {
  BRANCH_QR_GRACE_MS,
  BRANCH_QR_WINDOW_MS,
  buildBranchQrPayload,
  buildEmployeeQrPayload,
  formatQrCountdown,
  verifyBranchQrPayload,
  verifyEmployeeQrPayload
} from '../src/domain/attendance/QrAttendanceHelper';
import { ApprovalExecutorRegistry } from '../src/domain/approvals/ApprovalExecutorRegistry';
import type { LeaveRequest, Location, Shift, Staff } from '../src/types/database.types';
import { formatManilaTime } from '../src/core/utils/timeFormat';
import {
  DEFAULT_GEOFENCE_RADIUS_M,
  evaluateGeofence,
  haversineDistanceMeters,
  validateCoordinates
} from '../src/domain/attendance/GeofenceHelper';
import { AutoScheduleEngine, resolveDayMode } from '../src/domain/scheduling/AutoScheduleEngine';
import { createSeedDatabase } from '../src/core/data/DemoDataStore';
import {
  approvalLaneForAction,
  approvalLanesForAction,
  canAuthorizeRecipePdfDownload,
  canManageAndLaunchKiosk,
  canManagePayslipNotices,
  canProposeRecipeUpdate,
  canRoleViewApproval,
  canViewDeviceLogins,
  getAccessibleApprovalLanes,
  requiredSignaturesFor
} from '../src/config/constants';
import {
  applyEmployeePayslipResponse,
  applyPayslipIssueResolution,
  applyPayslipReminder,
  buildPayslipNoticeMemo,
  buildPayslipNoticesAuditCsv,
  collectPayoutPeriodsForNotices,
  isPayslipReceiptMemo,
  parsePayslipNoticeMemo
} from '../src/domain/payroll/PayslipNoticeEngine';
import {
  buildScheduleApprovalRecord,
  parseSchedulePublishPayload
} from '../src/domain/approvals/ScheduleApprovalHelper';
import { generateUuid, nowManilaHHMM, parseDeviceInfo, todayManilaIso } from '../src/core/utils/deviceInfo';
import {
  buildDailyPunchPlan,
  buildEarlyOutFullPayApprovalRecord,
  findActiveOrTodayShiftLog,
  buildShiftInvalidateApprovalRecord,
  checkStorePunchGeofence,
  EARLY_OUT_APPROVED_NOTE,
  excludeInvalidatedTimesheets,
  findDailyShiftLog,
  formatKioskHrNote,
  isEarlyOutFullPayApproved,
  parseEarlyOutFullPayPayload,
  parseShiftInvalidatePayload,
  punchRequiresGps,
  punchRequiresPhoto,
  resolvePunchPhotoUrl
} from '../src/domain/attendance/ShiftLogHelper';
import {
  aggregateProcessedPayrollByBranch,
  aggregateProcessedPayrollByRole,
  buildPayrollCutoffPayload,
  buildProcessedPayrollCsv,
  buildTimesheetFromUnprocessedRow,
  classifyUnprocessedShiftLogs,
  getActiveCutoffWindow,
  getCutoffDatePresetRange,
  parsePayrollCutoffPayload
} from '../src/domain/payroll/FinancePayrollHelper';
import {
  applyPtoDeduction,
  calculateLeaveDurationDays,
  calculateLeavePtoDeduction,
  computeTenurePtoProfile,
  previewLeavePtoImpact,
  resolveAnnualPtoEntitlement
} from '../src/domain/hr/TenurePtoEngine';
import {
  buildThirteenthMonthCsv,
  buildThirteenthMonthPayoutApprovalRecord,
  buildThirteenthMonthPayoutTimesheets,
  computeThirteenthMonthReport,
  extractBasicPayFromTimesheet,
  isThirteenthMonthPayoutTimesheet,
  parseThirteenthMonthPayoutNote,
  parseThirteenthMonthPayoutPayload
} from '../src/domain/payroll/ThirteenthMonthEngine';
import {
  groupPaidTimesheetsIntoCutoffPayslips,
  resolveCutoffWindowForDate
} from '../src/domain/payroll/CutoffPayslipHelper';
import {
  buildSupplyItemKey,
  calculateOrderDiscrepancies,
  canAccessSupplyChain,
  canConfirmBranchReceipt,
  canDispatchSupply,
  computeBranchSupplyAnalytics,
  computePastryPieces,
  evaluateProposedLineItem,
  normalizeSupplyItems
} from '../src/domain/logistics/SupplyChainEngine';
import { BrowserGeolocationService } from '../src/core/adapters/BrowserAdapters';
import { canAuthorizeKioskOverride } from '../src/components/KioskManagerOverrideModal';
import { buildTestStaffRows, isTestStaffId } from '../src/domain/scheduling/TestRosterSeed';
import {
  canExportOfficialRecipePdf,
  computeOwnerSiteSnapshots,
  evaluateStatutoryCompliance,
  formatCompanyIdName,
  getMonthlyBirthdayCelebrants,
  splitLegacyFullName
} from '../src/domain/hr/EmployeeIdentityEngine';
import {
  applyRecipeUpdateSignoff,
  buildApprovedRecipePatch,
  buildRecipeUpdateApprovalRecord,
  bumpRecipeVersion,
  computeRecipeDiff,
  evaluateRecipeUpdateSignoff,
  extractRecipeSnapshot,
  normalizeRecipeVersion,
  parseRecipeUpdatePayload,
  resolveEffectiveRecipeVersioning
} from '../src/domain/recipes/RecipeVersionEngine';
import type { BranchShiftTemplate, Holiday, Recipe, ShiftLog, SupplyRequest, Timesheet } from '../src/types/database.types';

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
    const baguio = seed.locations.find((l) => l.name === 'Calle Baguio')!;
    const holidays: Holiday[] = [{ id: 'H1', date: '2026-12-25', name: 'Christmas Day', type: 'Regular' }];

    expect(resolveDayMode({ location: taft, date: '2026-12-21', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('REGULAR'); // Mon
    expect(resolveDayMode({ location: taft, date: '2026-12-25', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('PEAK'); // Fri (no LOW_TRAFFIC tpl)
    expect(resolveDayMode({ location: dapitan, date: '2026-12-25', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('LOW_TRAFFIC');
    expect(resolveDayMode({ location: dapitan, date: '2026-12-26', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('REGULAR');
    expect(resolveDayMode({ location: espana, date: '2026-12-26', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('PEAK');
    expect(resolveDayMode({ location: baguio, date: '2026-12-26', holidays, templates: seed.branch_shift_templates }).dayMode).toBe('REGULAR');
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

describe('Single-row daily shift_logs, strict 20m geofence & Admin-only login monitoring', () => {
  it('blocks store punches outside 20m geofence, without GPS, or without branch coordinates (no role bypass)', () => {
    const taft = { name: 'Calle Taft', latitude: 14.5648, longitude: 120.9932, geofence_radius_m: 20 };

    // Outside store (>100m away)
    const far = checkStorePunchGeofence({
      branchName: 'Calle Taft',
      location: taft,
      coords: { lat: 14.5665, lng: 120.9932, accuracy: 5 }
    });
    expect(far.allowed).toBe(false);
    expect(far.errorMessage).toContain('within 20m');

    // Missing GPS
    const noGps = checkStorePunchGeofence({
      branchName: 'Calle Taft',
      location: taft,
      coords: null,
      geoError: 'Location permission was denied.'
    });
    expect(noGps.allowed).toBe(false);
    expect(noGps.errorMessage).toContain('Location permission was denied');

    // Missing branch coordinates
    const noBranchCoords = checkStorePunchGeofence({
      branchName: 'Calle Taft',
      location: { name: 'Calle Taft', latitude: null, longitude: null, geofence_radius_m: 20 },
      coords: { lat: 14.5648, lng: 120.9932, accuracy: 5 }
    });
    expect(noBranchCoords.allowed).toBe(false);

    // Within 20m
    const ok = checkStorePunchGeofence({
      branchName: 'Calle Taft',
      location: taft,
      coords: { lat: 14.56485, lng: 120.9932, accuracy: 8 }
    });
    expect(ok.allowed).toBe(true);
    expect(ok.gpsLabel).toContain('14.56485');
  });

  it('maintains 1 single daily shift_logs row updated across Time In -> Break Start -> Break End -> Time Out', () => {
    const logs: ShiftLog[] = [];
    const base = {
      empId: 'CC-101',
      employeeName: 'Paolo Cruz',
      homeBranch: 'Calle Taft',
      workedBranch: 'Calle Taft',
      manilaDate: '2026-12-28',
      photo: 'data:image/jpeg;base64,abc',
      gpsLabel: '14.56480, 120.99320 (4m)'
    };

    // 1. Time In inserts 1 row with a valid PostgreSQL UUID
    const timeInPlan = buildDailyPunchPlan({ ...base, action: 'TIME_IN', existingLog: null, manilaTime: '08:02' });
    expect(timeInPlan.ok).toBe(true);
    if (!timeInPlan.ok || timeInPlan.mode !== 'insert') throw new Error('expected insert');
    expect(timeInPlan.record.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    logs.push(timeInPlan.record);

    // Duplicate Time In on same day is blocked (no second row)
    const dupTimeIn = buildDailyPunchPlan({
      ...base,
      action: 'TIME_IN',
      existingLog: findDailyShiftLog(logs, 'CC-101', '2026-12-28'),
      manilaTime: '08:15'
    });
    expect(dupTimeIn.ok).toBe(false);

    // 2. Break Start updates the SAME row
    const brkStart = buildDailyPunchPlan({
      ...base,
      action: 'BREAK_START',
      existingLog: findDailyShiftLog(logs, 'CC-101', '2026-12-28'),
      manilaTime: '12:00'
    });
    expect(brkStart.ok).toBe(true);
    if (!brkStart.ok || brkStart.mode !== 'update') throw new Error('expected update');
    expect(brkStart.logId).toBe(logs[0].id);
    Object.assign(logs[0], brkStart.patch);

    // 3. Break End updates the SAME row
    const brkEnd = buildDailyPunchPlan({
      ...base,
      action: 'BREAK_END',
      existingLog: findDailyShiftLog(logs, 'CC-101', '2026-12-28'),
      manilaTime: '13:00'
    });
    expect(brkEnd.ok).toBe(true);
    if (!brkEnd.ok || brkEnd.mode !== 'update') throw new Error('expected update');
    expect(brkEnd.logId).toBe(logs[0].id);
    Object.assign(logs[0], brkEnd.patch);

    // 4. Time Out updates the SAME row
    const timeOut = buildDailyPunchPlan({
      ...base,
      action: 'TIME_OUT',
      existingLog: findDailyShiftLog(logs, 'CC-101', '2026-12-28'),
      manilaTime: '17:05'
    });
    expect(timeOut.ok).toBe(true);
    if (!timeOut.ok || timeOut.mode !== 'update') throw new Error('expected update');
    expect(timeOut.logId).toBe(logs[0].id);
    Object.assign(logs[0], timeOut.patch);

    expect(logs).toHaveLength(1);
    expect(logs[0].time_in).toBe('08:02');
    expect(logs[0].break_start).toBe('12:00');
    expect(logs[0].break_end).toBe('13:00');
    expect(logs[0].time_out).toBe('17:05');

    // Manila HH:mm & UUID generator sanity + photo requirement (only Time In & Time Out)
    expect(nowManilaHHMM(new Date('2026-12-25T05:30:00.000Z'))).toBe('13:30');
    expect(generateUuid()).toMatch(/^[0-9a-f-]{36}$/i);
    expect(punchRequiresPhoto('TIME_IN')).toBe(true);
    expect(punchRequiresPhoto('TIME_OUT')).toBe(true);
    expect(punchRequiresPhoto('BREAK_START')).toBe(false);
    expect(punchRequiresPhoto('BREAK_END')).toBe(false);
  });

  it('restricts device login/logout monitoring strictly to Admin and surfaces primary DB write failures', async () => {
    expect(canViewDeviceLogins('Admin')).toBe(true);
    for (const role of ['HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor', 'Barista', '']) {
      expect(canViewDeviceLogins(role)).toBe(false);
    }

    const failPrimary: IDataWriter = { name: 'SupabaseWriter', async write(): Promise<WriteResult> { return { success: false, source: 'SupabaseWriter', error: 'RLS denied' }; } };
    const okAudit: IDataWriter = { name: 'AuditMirrorWriter', async write(): Promise<WriteResult> { return { success: true, source: 'AuditMirrorWriter' }; } };
    const strictDual = new CompositeDataWriter([failPrimary, okAudit], { requirePrimarySuccess: true });
    const res = await strictDual.write({ action: 'POST', supabaseTable: 'shift_logs', auditTable: 'shift_logs', payload: {} });
    expect(res.success).toBe(false);
    expect(res.error).toContain('RLS denied');
  });
});

describe('Smart Auto-Scheduler: cooldown, no backward jump, Regular 6d / Part-Time 5d caps & approved requests', () => {
  const validator = new ShiftRuleValidator();
  const engine = new AutoScheduleEngine(validator);

  const mkEmployee = (emp_id: string, role: string, over: Partial<Staff> = {}): Staff => ({
    emp_id, name: emp_id, role, secondary_roles: [], branch: 'Calle Taft',
    pay_type: 'Hourly', rate: 80.63, allowance: 0, type: 'Regular',
    availability: {}, pto_balance: 5, manager_id: null, restriction: 'None',
    hire_date: null, reference_photo: null, security_question: null,
    trusted_devices: [], is_setup_complete: true, is_locked: false,
    strikes: 0, hustle_badges: 0, account_status: 'Active',
    ...over
  });

  it('blocks backward jump to Morning after Mid or Closing shift even when clock gap >= 10h', () => {
    const barista = mkEmployee('SM-1', 'Barista');
    // Yesterday worked Mid Shift 12:00-21:00; today Morning 08:00-17:00 has 11h gap, must STILL be blocked!
    const midToMorning = validator.validateAssignment({
      staff: barista,
      date: '2026-12-22',
      startTime: '08:00',
      endTime: '17:00',
      existingShifts: [
        { id: 'S1', emp_id: 'SM-1', barista: 'SM-1', branch: 'Calle Taft', date: '2026-12-21', start_time: '12:00', end_time: '21:00', role: 'Barista', is_standby: false }
      ],
      approvedLeaves: []
    });
    expect(midToMorning.valid).toBe(false);
    expect(midToMorning.reasons.some((r) => r.includes('No backward jump to Morning'))).toBe(true);

    // Continuing on Mid Shift the next day IS valid (15h cooldown + same shift band)
    const midToMid = validator.validateAssignment({
      staff: barista,
      date: '2026-12-22',
      startTime: '12:00',
      endTime: '21:00',
      existingShifts: [
        { id: 'S1', emp_id: 'SM-1', barista: 'SM-1', branch: 'Calle Taft', date: '2026-12-21', start_time: '12:00', end_time: '21:00', role: 'Barista', is_standby: false }
      ],
      approvedLeaves: []
    });
    expect(midToMid.valid).toBe(true);

    // After a rest day (2026-12-22 off), Morning on 2026-12-23 IS allowed!
    const afterRest = validator.validateAssignment({
      staff: barista,
      date: '2026-12-23',
      startTime: '08:00',
      endTime: '17:00',
      existingShifts: [
        { id: 'S1', emp_id: 'SM-1', barista: 'SM-1', branch: 'Calle Taft', date: '2026-12-21', start_time: '12:00', end_time: '21:00', role: 'Barista', is_standby: false }
      ],
      approvedLeaves: []
    });
    expect(afterRest.valid).toBe(true);
  });

  it('caps Regular staff at max 6 working days/week (1 auto-staggered rest day) and Part-Time at strictly max 5 working days/week', () => {
    const tpls: BranchShiftTemplate[] = [
      {
        id: 'cap-open', branch: 'Calle Taft', shift_name: 'Opening',
        start_time: '08:00', end_time: '17:00', day_mode: 'REGULAR',
        critical_roles: { Barista: 2 }, buffer_roles: {}, is_active: true
      }
    ];
    const pool: Staff[] = [
      mkEmployee('REG-1', 'Barista', { type: 'Regular', restriction: 'None' }),
      mkEmployee('PT-1', 'Barista', { type: 'Part-Time', restriction: 'None' })
    ];
    const taftLoc = { name: 'Calle Taft', peak_days: ['Friday', 'Saturday', 'Sunday'] };

    const week = engine.generateRange({
      location: taftLoc,
      startDate: '2026-12-21',
      numDays: 7,
      templates: tpls,
      staffPool: pool,
      existingShifts: [],
      approvedLeaves: [],
      holidays: []
    });

    const regDays = week.shifts.filter((s) => s.emp_id === 'REG-1').length;
    const ptDays = week.shifts.filter((s) => s.emp_id === 'PT-1').length;
    expect(regDays).toBeLessThanOrEqual(6);
    expect(regDays).toBe(6); // Gets 1 auto-staggered rest day out of 7
    expect(ptDays).toBeLessThanOrEqual(5);
    expect(ptDays).toBe(5); // Part-Time strictly gets 5 working days & 2 rest days
  });

  it('does not falsely block normal Closing (17:00-02:00) shifts across consecutive days', () => {
    const closer = mkEmployee('CL-1', 'Barista', { restriction: 'Sunday' });
    const closingTpl: BranchShiftTemplate[] = [
      {
        id: 'close-only', branch: 'Calle Taft', shift_name: 'Closing',
        start_time: '17:00', end_time: '02:00', day_mode: 'REGULAR',
        critical_roles: { Barista: 1 }, buffer_roles: {}, is_active: true
      }
    ];
    const week = engine.generateRange({
      location: { name: 'Calle Taft', peak_days: ['Friday', 'Saturday', 'Sunday'] },
      startDate: '2026-12-21', // Mon..Sun
      numDays: 7,
      templates: closingTpl,
      staffPool: [closer],
      existingShifts: [],
      approvedLeaves: [],
      holidays: []
    });
    // Works Mon-Sat (6 days), rests Sunday (fixed rest day) — never falsely blocked on Wed/Thu!
    expect(week.shifts).toHaveLength(6);
    expect(week.days[6].shifts).toHaveLength(0);
    expect(week.days[6].restingStaff.some((r) => r.emp_id === 'CL-1')).toBe(true);
  });

  it('honors Manager-Approved Schedule Requests first (requested shift & requested day off) while ignoring Pending requests', () => {
    const tpls: BranchShiftTemplate[] = [
      {
        id: 'sr-open', branch: 'Calle Taft', shift_name: 'Opening',
        start_time: '08:00', end_time: '17:00', day_mode: 'REGULAR',
        critical_roles: { Barista: 1 }, buffer_roles: {}, is_active: true
      },
      {
        id: 'sr-mid', branch: 'Calle Taft', shift_name: 'Mid Shift',
        start_time: '12:00', end_time: '21:00', day_mode: 'REGULAR',
        critical_roles: { Barista: 1 }, buffer_roles: {}, is_active: true
      }
    ];
    const pool: Staff[] = [
      mkEmployee('A1', 'Barista', { restriction: 'Sunday' }),
      mkEmployee('A2', 'Barista', { restriction: 'Sunday' }),
      mkEmployee('A3', 'Barista', { restriction: 'Sunday' })
    ];

    const day = engine.generateDay({
      branch: 'Calle Taft',
      date: '2026-12-21',
      dayMode: 'REGULAR',
      templates: tpls,
      staffPool: pool,
      existingShifts: [],
      approvedLeaves: [
        // Approved Mid shift request for A3 (normally sorted after A1/A2!)
        {
          id: 'REQ-1', emp_id: 'A3', type: 'Schedule Request',
          start_date: '2026-12-21', end_date: '2026-12-21', duration: 'Mid',
          reason: 'Morning class', status: 'Approved', hr_note: null, is_paid: false, med_cert_url: null
        },
        // Approved Rest Day request for A1
        {
          id: 'REQ-2', emp_id: 'A1', type: 'Schedule Request',
          start_date: '2026-12-21', end_date: '2026-12-21', duration: 'Rest Day',
          reason: 'Family errand', status: 'Approved', hr_note: null, is_paid: false, med_cert_url: null
        },
        // Pending request for A2 (must be ignored until approved!)
        {
          id: 'REQ-3', emp_id: 'A2', type: 'Schedule Request',
          start_date: '2026-12-21', end_date: '2026-12-21', duration: 'Rest Day',
          reason: 'Not yet approved', status: 'Pending', hr_note: null, is_paid: false, med_cert_url: null
        }
      ]
    });

    // A3 MUST get the Mid Shift (12:00-21:00) and be tagged in requestedShiftIds
    const a3Shift = day.shifts.find((s) => s.emp_id === 'A3');
    expect(a3Shift?.start_time).toBe('12:00');
    expect(day.requestedShiftIds).toContain(a3Shift?.id);

    // A1 MUST be off (Approved Day Off) and listed in restingStaff
    expect(day.shifts.some((s) => s.emp_id === 'A1')).toBe(false);
    expect(day.restingStaff.some((r) => r.emp_id === 'A1' && r.reason === 'Approved Day Off')).toBe(true);

    // A2's Pending request is ignored so A2 fills Opening (08:00-17:00)
    const a2Shift = day.shifts.find((s) => s.emp_id === 'A2');
    expect(a2Shift?.start_time).toBe('08:00');
  });
});

describe('Separated 4-Lane Approvals & 2-Signature Schedule Co-Sign', () => {
  it('enforces strict role-per-lane visibility for Finance, HR, Managers & Admin', () => {
    // Lane accessibility per role
    expect(getAccessibleApprovalLanes('Admin')).toEqual(['scheduling', 'finance', 'hr', 'general']);
    expect(getAccessibleApprovalLanes('Finance')).toEqual(['finance', 'scheduling']);
    expect(getAccessibleApprovalLanes('Head Finance')).toEqual(['finance', 'scheduling']);
    expect(getAccessibleApprovalLanes('HR')).toEqual(['hr', 'scheduling']);
    expect(getAccessibleApprovalLanes('Manager')).toEqual(['scheduling']);
    expect(getAccessibleApprovalLanes('Floor Manager')).toEqual(['scheduling']);
    expect(getAccessibleApprovalLanes('Supervisor')).toEqual(['scheduling']);
    expect(getAccessibleApprovalLanes('Logistics')).toEqual([]);
    expect(getAccessibleApprovalLanes('Barista')).toEqual([]);

    // Finance concerns ONLY visible to Finance / Head Finance / Admin
    for (const action of ['PAYROLL_CUTOFF', 'OT_APPROVE', 'FORGIVE_UNDERTIME']) {
      expect(approvalLaneForAction(action)).toBe('finance');
      expect(canRoleViewApproval('Finance', action)).toBe(true);
      expect(canRoleViewApproval('Head Finance', action)).toBe(true);
      expect(canRoleViewApproval('Admin', action)).toBe(true);
      expect(canRoleViewApproval('HR', action)).toBe(false);
      expect(canRoleViewApproval('Manager', action)).toBe(false);
      expect(canRoleViewApproval('Floor Manager', action)).toBe(false);
      expect(canRoleViewApproval('Supervisor', action)).toBe(false);
      expect(canRoleViewApproval('Logistics', action)).toBe(false);
    }

    // HR concerns ONLY visible to HR / Admin
    for (const action of ['STAFF_EDIT', 'STAFF_TERMINATE', 'SECURITY_UNLOCK', 'LEAVE_ACTION', 'ADD_HOLIDAY']) {
      expect(approvalLaneForAction(action)).toBe('hr');
      expect(canRoleViewApproval('HR', action)).toBe(true);
      expect(canRoleViewApproval('Admin', action)).toBe(true);
      expect(canRoleViewApproval('Finance', action)).toBe(false);
      expect(canRoleViewApproval('Head Finance', action)).toBe(false);
      expect(canRoleViewApproval('Manager', action)).toBe(false);
      expect(canRoleViewApproval('Supervisor', action)).toBe(false);
    }

    // PUBLISH_SCHEDULE visible & co-signable by all Managers and above, blocked for Barista/Logistics
    expect(approvalLaneForAction('PUBLISH_SCHEDULE')).toBe('scheduling');
    expect(requiredSignaturesFor('PUBLISH_SCHEDULE')).toBe(2);
    for (const mgrPlus of ['Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor']) {
      expect(canRoleViewApproval(mgrPlus, 'PUBLISH_SCHEDULE')).toBe(true);
    }
    expect(canRoleViewApproval('Barista', 'PUBLISH_SCHEDULE')).toBe(false);
    expect(canRoleViewApproval('Logistics', 'PUBLISH_SCHEDULE')).toBe(false);
  });

  it('builds a 1/2 signed schedule draft record and round-trips payload shifts cleanly', () => {
    const rec = buildScheduleApprovalRecord({
      branch: 'Calle Taft',
      dates: ['2026-12-29', '2026-12-28'],
      shifts: [
        {
          id: 'SHF-1',
          emp_id: 'CC-101',
          barista: 'ENC-test',
          branch: 'Calle Taft',
          date: '2026-12-28',
          start_time: '08:00',
          end_time: '17:00',
          role: 'Barista',
          is_standby: false
        }
      ],
      unfilledCount: 1,
      submitterEmpId: 'CC-005',
      submitterName: 'Marco Reyes',
      batchId: 'BATCH-1'
    });

    expect(rec.action_type).toBe('PUBLISH_SCHEDULE');
    expect(rec.status).toBe('Pending');
    expect(rec.requested_by).toBe('CC-005');
    expect(rec.approved_by).toEqual(['CC-005']);

    const parsed = parseSchedulePublishPayload(rec.payload);
    expect(parsed).not.toBeNull();
    expect(parsed?.branch).toBe('Calle Taft');
    expect(parsed?.start_date).toBe('2026-12-28');
    expect(parsed?.end_date).toBe('2026-12-29');
    expect(parsed?.num_days).toBe(2);
    expect(parsed?.shift_count).toBe(1);
    expect(parsed?.unfilled_count).toBe(1);
    expect(parsed?.batch_id).toBe('BATCH-1');
    expect(parsed?.shifts).toHaveLength(1);
  });

  it('enforces HR-only 2-signature SHIFT_INVALIDATE, safe punch photo URLs, and payroll exclusion', async () => {
    // SHIFT_INVALIDATE must be strictly in HR lane and require 2 signatures
    expect(approvalLaneForAction('SHIFT_INVALIDATE')).toBe('hr');
    expect(requiredSignaturesFor('SHIFT_INVALIDATE')).toBe(2);
    expect(canRoleViewApproval('HR', 'SHIFT_INVALIDATE')).toBe(true);
    expect(canRoleViewApproval('Admin', 'SHIFT_INVALIDATE')).toBe(true);
    for (const blocked of ['Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor', 'Logistics', 'Barista']) {
      expect(canRoleViewApproval(blocked, 'SHIFT_INVALIDATE')).toBe(false);
    }

    // Safe punch photo URL validation blocks XSS & traversal while allowing JPEG/HTTPS/signed paths
    expect(await resolvePunchPhotoUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
    expect(await resolvePunchPhotoUrl('javascript:alert(1)')).toBeNull();
    expect(await resolvePunchPhotoUrl('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
    expect(await resolvePunchPhotoUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(await resolvePunchPhotoUrl('../escape/secret.jpg', async (p) => `https://cdn.example/${p}`)).toBeNull();
    expect(await resolvePunchPhotoUrl('uid-123/punch-in.jpg', async (p) => `https://cdn.example/${p}?sig=1`)).toBe(
      'https://cdn.example/uid-123/punch-in.jpg?sig=1'
    );

    // Build 1/2 HR invalidation approval record
    const log: ShiftLog = {
      id: 'LOG-AUDIT-1',
      emp_id: 'CC-101',
      employee_name: 'ENC-paolo',
      branch: 'Calle Taft',
      date: '2026-12-28',
      time_in: '08:00',
      time_in_photo: 'data:image/jpeg;base64,/9j/4AAQ==',
      punched_in_branch: 'Calle Taft',
      break_start: '12:00',
      break_end: '13:00',
      time_out: '17:00',
      time_out_photo: 'data:image/jpeg;base64,/9j/4AAQ==',
      punched_out_branch: 'Calle Taft',
      gps_data: '14.5648, 120.9932',
      early_out_reason: null,
      hr_note: 'Valid',
      is_invalidated: false
    };
    const invRec = buildShiftInvalidateApprovalRecord({
      log,
      employeeDisplayName: 'Paolo Cruz',
      reason: 'Photo mismatch / Buddy punching',
      submitterEmpId: 'CC-002',
      submitterName: 'Clarisse Santos'
    });
    expect(invRec.action_type).toBe('SHIFT_INVALIDATE');
    expect(invRec.status).toBe('Pending');
    expect(invRec.approved_by).toEqual(['CC-002']);
    const parsedInv = parseShiftInvalidatePayload(invRec.payload);
    expect(parsedInv?.shift_log_id).toBe('LOG-AUDIT-1');
    expect(parsedInv?.reason).toBe('Photo mismatch / Buddy punching');

    // Invalidated shifts produce 0 pay and are excluded from payroll timesheets
    const calc = new PayrollCalculator();
    const zeroPay = calc.calculateShift({
      timeIn: '08:00',
      timeOut: '17:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      baseRate: 85,
      payType: 'Hourly',
      isInvalidated: true
    });
    expect(zeroPay.grossPay).toBe(0);
    expect(zeroPay.netPay).toBe(0);
    expect(zeroPay.regHrs).toBe(0);

    const { eligible, excluded } = excludeInvalidatedTimesheets(
      [
        { emp_id: 'CC-101', date: '2026-12-28', gross_pay: 700 },
        { emp_id: 'CC-102', date: '2026-12-28', gross_pay: 680 }
      ],
      [
        { emp_id: 'CC-101', date: '2026-12-28', is_invalidated: true },
        { emp_id: 'CC-102', date: '2026-12-28', is_invalidated: false }
      ]
    );
    expect(eligible).toHaveLength(1);
    expect(eligible[0].emp_id).toBe('CC-102');
    expect(excluded).toHaveLength(1);
    expect(excluded[0].emp_id).toBe('CC-101');
  });
});

describe('Dynamic Standard vs 24-Hour Shift Bands & Real Branch Blueprints', () => {
  it('classifies Standard branch shifts dynamically relative to open_time and close_time', () => {
    const standardBranch = { is_24_hours: false, open_time: '08:00', close_time: '02:00' };

    expect(classifyShiftBand('08:00', '17:00', standardBranch)).toBe('MORNING');
    expect(formatShiftBandLabel('MORNING', standardBranch)).toBe('Opening');

    expect(classifyShiftBand('10:00', '19:00', standardBranch)).toBe('MID');
    expect(classifyShiftBand('12:00', '21:00', standardBranch)).toBe('MID');
    expect(classifyShiftBand('15:00', '00:00', standardBranch)).toBe('MID');
    expect(formatShiftBandLabel('MID', standardBranch)).toBe('Mid Shift');

    expect(classifyShiftBand('17:00', '02:00', standardBranch)).toBe('CLOSING');
    expect(formatShiftBandLabel('CLOSING', standardBranch)).toBe('Closing');
  });

  it('uses continuous 4-band cycle (Morning / Mid / Evening / Graveyard) for 24-hour branches', () => {
    const branch24h = { is_24_hours: true, open_time: null, close_time: null };

    expect(classifyShiftBand('08:00', '17:00', branch24h)).toBe('MORNING');
    expect(formatShiftBandLabel('MORNING', branch24h)).toBe('Morning');

    expect(classifyShiftBand('12:00', '21:00', branch24h)).toBe('MID');
    expect(formatShiftBandLabel('MID', branch24h)).toBe('Mid');

    expect(classifyShiftBand('17:00', '02:00', branch24h)).toBe('CLOSING');
    expect(formatShiftBandLabel('CLOSING', branch24h)).toBe('Evening');

    expect(classifyShiftBand('21:00', '06:00', branch24h)).toBe('OVERNIGHT');
    expect(classifyShiftBand('23:00', '08:00', branch24h)).toBe('OVERNIGHT');
    expect(formatShiftBandLabel('OVERNIGHT', branch24h)).toBe('Graveyard');
  });

  it('ships updated España, Intramuros, and 24-hour Baguio blueprints with expanded roles', () => {
    const cipher = new CipherService('bp-key');
    const seed = createSeedDatabase(cipher);

    const espanaSlots = seed.branch_shift_templates.filter(
      (t) => t.branch === 'Calle España' && t.day_mode === 'REGULAR'
    );
    expect(espanaSlots.length).toBeGreaterThanOrEqual(8);
    expect(espanaSlots.some((t) => t.start_time === '08:00' && t.end_time === '17:00')).toBe(true);
    expect(espanaSlots.some((t) => t.start_time === '17:00' && t.end_time === '02:00')).toBe(true);

    const intramurosSlots = seed.branch_shift_templates.filter(
      (t) => t.branch === 'Calle Intramuros' && t.day_mode === 'REGULAR'
    );
    expect(intramurosSlots.some((t) => (t.critical_roles['OIC'] ?? 0) >= 1)).toBe(true);
    expect(intramurosSlots.some((t) => (t.critical_roles['Head Barista'] ?? 0) >= 1)).toBe(true);

    const baguioSlots = seed.branch_shift_templates.filter(
      (t) => t.branch === 'Calle Baguio' && t.day_mode === 'REGULAR'
    );
    expect(baguioSlots.some((t) => t.start_time === '21:00' && t.end_time === '06:00')).toBe(true);
    expect(baguioSlots.some((t) => t.start_time === '23:00' && t.end_time === '08:00')).toBe(true);
  });
});

describe('Philippine Holiday Calendar & DOLE Preceding-Workday Entitlement (with Rest-Day Lookback)', () => {
  it('auto-generates official Philippine holidays including Easter/Good Friday & National Heroes Day', () => {
    expect(computeEasterSundayIso(2026)).toBe('2026-04-05');
    expect(computeNationalHeroesDayIso(2026)).toBe('2026-08-31');

    const hols2026 = getPhilippineHolidaysForYear(2026);
    expect(hols2026.some((h) => h.date === '2026-04-03' && h.name === 'Good Friday' && h.type === 'Regular')).toBe(true);
    expect(hols2026.some((h) => h.date === '2026-08-31' && h.name === 'National Heroes Day')).toBe(true);
    expect(hols2026.some((h) => h.date === '2026-12-25' && h.type === 'Regular')).toBe(true);
    expect(hols2026.some((h) => h.date === '2026-12-30' && h.name === 'Rizal Day')).toBe(true);

    const merged = mergeWithPhilippineHolidays(
      [{ id: 'custom-1', date: '2026-06-24', name: 'Manila Day', type: 'Special' }],
      [2026]
    );
    expect(merged.some((h) => h.date === '2026-06-24' && h.source === 'CUSTOM')).toBe(true);
  });

  const mkShift = (date: string) => ({
    id: `SH-${date}`,
    emp_id: 'CC-101',
    barista: 'Paolo',
    branch: 'Calle Taft',
    date,
    start_time: '08:00',
    end_time: '17:00',
    role: 'Barista',
    is_standby: false
  });

  const mkLog = (date: string, isInvalidated = false): ShiftLog => ({
    id: `LG-${date}`,
    emp_id: 'CC-101',
    employee_name: 'Paolo',
    branch: 'Calle Taft',
    date,
    time_in: '08:00',
    time_in_photo: null,
    punched_in_branch: 'Calle Taft',
    break_start: '12:00',
    break_end: '13:00',
    time_out: '17:00',
    time_out_photo: null,
    punched_out_branch: 'Calle Taft',
    gps_data: null,
    early_out_reason: null,
    hr_note: isInvalidated ? 'Invalidated by HR' : 'Valid',
    is_invalidated: isInvalidated
  });

  it('enforces DOLE preceding-workday attendance AND rest-day lookback for Regular Holidays', () => {
    // Holiday = 2026-06-12 (Independence Day, Regular Holiday)
    // Case 1: Scheduled yesterday (06-11) & Present -> Entitled
    const presentYesterday = checkDoleHolidayEntitlement({
      empId: 'CC-101',
      holidayDate: '2026-06-12',
      holidayType: 'Regular',
      shifts: [mkShift('2026-06-11')],
      shiftLogs: [mkLog('2026-06-11')],
      approvedLeaves: []
    });
    expect(presentYesterday.entitled).toBe(true);
    expect(presentYesterday.checkedDate).toBe('2026-06-11');

    // Case 2: Scheduled yesterday (06-11) & Absent -> Forfeited
    const absentYesterday = checkDoleHolidayEntitlement({
      empId: 'CC-101',
      holidayDate: '2026-06-12',
      holidayType: 'Regular',
      shifts: [mkShift('2026-06-11')],
      shiftLogs: [],
      approvedLeaves: []
    });
    expect(absentYesterday.entitled).toBe(false);
    expect(absentYesterday.checkedDate).toBe('2026-06-11');

    // Case 3: Yesterday (06-11) was Rest Day, present on 06-10 (day before rest day) -> Entitled
    const presentBeforeRestDay = checkDoleHolidayEntitlement({
      empId: 'CC-101',
      holidayDate: '2026-06-12',
      holidayType: 'Regular',
      shifts: [mkShift('2026-06-10')],
      shiftLogs: [mkLog('2026-06-10')],
      approvedLeaves: [],
      staffRestriction: 'Thursday'
    });
    expect(presentBeforeRestDay.entitled).toBe(true);
    expect(presentBeforeRestDay.checkedDate).toBe('2026-06-10');
    expect(presentBeforeRestDay.lookedPastRestDays).toBe(1);

    // Case 4: Yesterday (06-11) was Rest Day, ABSENT on 06-10 -> Forfeited
    const absentBeforeRestDay = checkDoleHolidayEntitlement({
      empId: 'CC-101',
      holidayDate: '2026-06-12',
      holidayType: 'Regular',
      shifts: [mkShift('2026-06-10')],
      shiftLogs: [],
      approvedLeaves: [],
      staffRestriction: 'Thursday'
    });
    expect(absentBeforeRestDay.entitled).toBe(false);
    expect(absentBeforeRestDay.checkedDate).toBe('2026-06-10');
    expect(absentBeforeRestDay.lookedPastRestDays).toBe(1);

    // Case 5: Preceding shift was invalidated by HR -> Forfeited
    const invalidatedBeforeHoliday = checkDoleHolidayEntitlement({
      empId: 'CC-101',
      holidayDate: '2026-06-12',
      holidayType: 'Regular',
      shifts: [mkShift('2026-06-11')],
      shiftLogs: [mkLog('2026-06-11', true)],
      approvedLeaves: []
    });
    expect(invalidatedBeforeHoliday.entitled).toBe(false);
  });
});

describe('Upgraded DOLE Graveyard (GY) & Holiday Payroll Computations + Statutory ID Formatters', () => {
  const calc = new PayrollCalculator();

  it('excludes unpaid break inside 22:00-06:00 from Graveyard Night Diff hours', () => {
    const gy = calc.calculateShift({
      timeIn: '21:00',
      timeOut: '06:00',
      breakStart: '01:00',
      breakEnd: '02:00',
      baseRate: 100,
      payType: 'Hourly'
    });
    expect(gy.regHrs).toBe(8);
    expect(gy.ndHrs).toBe(7); // 22:00-06:00 is 8h minus 1h break = 7.0h ND
    expect(gy.ndPay).toBe(70); // 7 * 100 * 10%
  });

  it('computes DOLE Regular Holiday OT (260%), Special Holiday OT (169%), and Holiday GY Night Diff (+20%)', () => {
    const regHol = calc.calculateShift({
      timeIn: '08:00',
      timeOut: '19:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      baseRate: 100,
      payType: 'Hourly',
      otApproved: true,
      holidayType: 'Regular'
    });
    expect(regHol.basePay).toBe(1600); // 8h * 100 * 2.0
    expect(regHol.otHrs).toBe(2);
    expect(regHol.otPay).toBe(520); // 2h * 100 * 2.60

    const specHol = calc.calculateShift({
      timeIn: '08:00',
      timeOut: '18:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      baseRate: 100,
      payType: 'Hourly',
      otApproved: true,
      holidayType: 'Special'
    });
    expect(specHol.basePay).toBe(1040); // 8h * 100 * 1.30
    expect(specHol.otHrs).toBe(1);
    expect(specHol.otPay).toBe(169); // 1h * 100 * 1.69

    const regHolGy = calc.calculateShift({
      timeIn: '21:00',
      timeOut: '06:00',
      breakStart: '01:00',
      breakEnd: '02:00',
      baseRate: 100,
      payType: 'Hourly',
      holidayType: 'Regular',
      nextDayHolidayType: 'Regular'
    });
    expect(regHolGy.ndHrs).toBe(7);
    expect(regHolGy.ndPay).toBe(140); // 7h * 100 * 2.0 * 0.10 (+20% of basic)
  });

  it('splits midnight-crossing GY shifts accurately when crossing from Ordinary Day into a Regular Holiday', () => {
    // 21:00-06:00 with 1h break 01:00-02:00:
    // Ordinary day portion: 21:00-00:00 = 3h worked (2h ND: 22:00-00:00)
    // Regular Holiday portion: 00:00-06:00 minus 1h break = 5h worked (5h ND at 200% * 10%)
    const split = calc.calculateShift({
      timeIn: '21:00',
      timeOut: '06:00',
      breakStart: '01:00',
      breakEnd: '02:00',
      baseRate: 100,
      payType: 'Hourly',
      holidayType: null,
      nextDayHolidayType: 'Regular'
    });
    expect(split.regHrs).toBe(8);
    expect(split.basePay).toBe(1300); // 3*100*1.0 + 5*100*2.0
    expect(split.ndHrs).toBe(7);
    expect(split.ndPay).toBe(120); // 2*100*0.10 + 5*100*2.0*0.10 = 20 + 100
  });

  it('formats Philippine statutory IDs cleanly (SSS, PhilHealth, Pag-IBIG)', () => {
    expect(formatSssInput('3412345678')).toBe('34-1234567-8');
    expect(formatPhilHealthInput('121234567890')).toBe('12-123456789-0');
    expect(formatPagIbigInput('123456789012')).toBe('1234-5678-9012');
    expect(countStatutoryIds({ sss_number: '34-1234567-8', philhealth_number: null, pagibig_number: '1234-5678-9012' })).toBe(2);
  });
});

describe('BulkStaffImportHelper (072026XXXX sequential IDs, CSV/TSV/Excel parsing & safe export)', () => {
  it('generates sequential collision-safe 072026XXXX Employee IDs', () => {
    expect(getNextEmployeeId([])).toBe('0720260001');
    expect(getNextEmployeeId(['CC-001', 'CC-002'])).toBe('0720260001');
    expect(getNextEmployeeId(['0720260001', '0720260002', '0720260009'])).toBe('0720260010');
    expect(getNextEmployeeId(['0720260012'])).toBe('0720260013');
  });

  it('parses both CSV and tab-separated Google Sheets/Excel pastes and validates rows accurately', () => {
    const locations = [
      { name: 'Manila - Taft', base_rate: 80.63 },
      { name: 'Calle España', base_rate: 80.63 },
      { name: 'Calle Tagaytay', base_rate: 65.0 }
    ];
    const existingStaff = [{ emp_id: '0720260001' }, { emp_id: '0720260002' }];

    // Tab-separated paste (Google Sheets / Excel)
    const tsv = [
      'emp_id\tFull Name\tRole\tBranch\tType\tRest Day\tRate\tSSS',
      '\tJuan Dela Cruz\tbarista\tTaft\tRegular\tMon\t\t3412345678',
      '0720260099\tMaria Santos\tHead Barista\tEspana\tPart-Time\tNone\t95\t',
      '0720260002\tDuplicate User\tBarista\tTaft\tRegular\tNone\t80.63\t',
      '\tBad Role User\tAstronaut\tUnknown Branch\tRegular\tNone\t-5\t'
    ].join('\n');

    const matrix = parseDelimitedText(tsv);
    const rows = parseAndValidateBulkStaffRows(matrix, { existingStaff, locations });
    expect(rows).toHaveLength(4);

    // Row 1: auto-assigned 0720260003, matched branch "Manila - Taft", default branch rate, formatted SSS
    expect(rows[0].valid).toBe(true);
    expect(rows[0].emp_id).toBe('0720260003');
    expect(rows[0].empIdAutoGenerated).toBe(true);
    expect(rows[0].role).toBe('Barista');
    expect(rows[0].branch).toBe('Manila - Taft');
    expect(rows[0].restriction).toBe('Monday');
    expect(rows[0].rate).toBe(80.63);
    expect(rows[0].sss_number).toBe('34-1234567-8');

    // Row 2: preserved custom emp_id 0720260099, diacritic-insensitive match for España
    expect(rows[1].valid).toBe(true);
    expect(rows[1].emp_id).toBe('0720260099');
    expect(rows[1].empIdAutoGenerated).toBe(false);
    expect(rows[1].role).toBe('Head Barista');
    expect(rows[1].branch).toBe('Calle España');
    expect(rows[1].type).toBe('Part-Time');
    expect(rows[1].rate).toBe(95);

    // Row 3: duplicate Employee ID caught
    expect(rows[2].valid).toBe(false);
    expect(rows[2].errors.some((e) => e.includes('Duplicate Employee ID'))).toBe(true);

    // Row 4: invalid role, branch, and negative rate caught
    expect(rows[3].valid).toBe(false);
    expect(rows[3].errors.some((e) => e.includes('Unknown role'))).toBe(true);
    expect(rows[3].errors.some((e) => e.includes('Unknown branch'))).toBe(true);
    expect(rows[3].errors.some((e) => e.includes('Invalid rate'))).toBe(true);
  });

  it('escapes spreadsheet formulas on template & credentials CSV exports', () => {
    expect(escapeCsvCell('=CMD|calc')).toBe("'=CMD|calc");
    expect(escapeCsvCell('+1234')).toBe("'+1234");
    expect(escapeCsvCell('Normal, Name')).toBe('"Normal, Name"');

    const tpl = buildBulkStaffTemplateCsv([{ name: 'Manila - Taft', base_rate: 80.63 }]);
    expect(tpl).toContain('emp_id,first_name,middle_name,last_name,role,branch');
    expect(tpl).toContain('Manila - Taft');

    const creds = buildCredentialsExportCsv([
      {
        rowNumber: 2,
        emp_id: '0720260003',
        name: '=HYPERLINK("evil")',
        role: 'Barista',
        branch: 'Manila - Taft',
        email: '0720260003@callecafe.local',
        temporary_password: 'TempPass123',
        status: 'Created'
      }
    ]);
    expect(creds).toContain("'=HYPERLINK");
    expect(creds).toContain('0720260003@callecafe.local');
  });
});

describe('DailyFloorStatusHelper (15m Late Grace, 30m Hard Cutoff, Kiosk Privacy Split & Calendar Grid)', () => {
  it('enforces 15-minute late grace period and 30-minute hard No-Show login block (including overnight wrap)', () => {
    expect(evaluateTimeInCutoff('08:00', '07:55')).toMatchObject({ allowed: true, status: 'ON_TIME', lateMinutes: 0 });
    expect(evaluateTimeInCutoff('08:00', '08:15')).toMatchObject({ allowed: true, status: 'ON_TIME', lateMinutes: 15 });
    expect(evaluateTimeInCutoff('08:00', '08:16')).toMatchObject({ allowed: true, status: 'LATE', lateMinutes: 16, hrNote: 'Late (+16m)' });
    expect(evaluateTimeInCutoff('08:00', '08:30')).toMatchObject({ allowed: true, status: 'LATE', lateMinutes: 30, hrNote: 'Late (+30m)' });
    expect(evaluateTimeInCutoff('08:00', '08:31')).toMatchObject({ allowed: false, status: 'NO_SHOW_BLOCKED', lateMinutes: 31, hrNote: 'SHIFT_FORFEITED' });

    // Overnight shift wrap-around checks
    expect(evaluateTimeInCutoff('23:00', '23:20')).toMatchObject({ allowed: true, status: 'LATE', lateMinutes: 20 });
    expect(evaluateTimeInCutoff('23:00', '00:05')).toMatchObject({ allowed: false, status: 'NO_SHOW_BLOCKED', lateMinutes: 65 });
    expect(evaluateTimeInCutoff('00:00', '23:52')).toMatchObject({ allowed: true, status: 'ON_TIME', lateMinutes: 0 });
  });

  it('classifies every daily branch floor status and hides VL/SL on Store Kiosk operational view', () => {
    const mkStaff = (empId: string, name: string, restriction = 'None'): Staff => ({
      emp_id: empId,
      name,
      role: 'Barista',
      secondary_roles: [],
      branch: 'Calle Taft',
      pay_type: 'Hourly',
      rate: 85,
      allowance: 0,
      type: 'Regular',
      availability: {},
      pto_balance: 5,
      manager_id: null,
      restriction,
      hire_date: '2026-01-01',
      reference_photo: null,
      security_question: null,
      trusted_devices: [],
      is_setup_complete: true,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    });

    const staffList: Staff[] = [
      mkStaff('0720260001', 'OnTime Barista'),
      mkStaff('0720260002', 'Late Barista'),
      mkStaff('0720260003', 'Break Barista'),
      mkStaff('0720260004', 'BreakIn Barista'),
      mkStaff('0720260005', 'Out Barista'),
      mkStaff('0720260006', 'NoShow Barista'),
      mkStaff('0720260007', 'Upcoming Barista'),
      mkStaff('0720260008', 'VL Barista'),
      mkStaff('0720260009', 'SL Barista'),
      mkStaff('0720260010', 'RestDay Barista', 'Monday')
    ];

    const date = '2026-12-28'; // Monday
    const mkShift = (empId: string, start: string, end: string): Shift => ({
      id: `SH-${empId}`,
      emp_id: empId,
      barista: empId,
      branch: 'Calle Taft',
      date,
      start_time: start,
      end_time: end,
      role: 'Barista',
      is_standby: false
    });

    const shiftsList: Shift[] = [
      mkShift('0720260001', '08:00', '17:00'),
      mkShift('0720260002', '08:00', '17:00'),
      mkShift('0720260003', '08:00', '17:00'),
      mkShift('0720260004', '08:00', '17:00'),
      mkShift('0720260005', '06:00', '15:00'),
      mkShift('0720260006', '08:00', '17:00'), // No punch at 09:00 -> No-Show (>30m)
      mkShift('0720260007', '12:00', '21:00')  // Upcoming at 09:00
    ];

    const mkLog = (empId: string, patch: Partial<ShiftLog>): ShiftLog => ({
      id: `LG-${empId}`,
      emp_id: empId,
      employee_name: empId,
      branch: 'Calle Taft',
      date,
      time_in: '08:05',
      time_in_photo: null,
      punched_in_branch: 'Calle Taft',
      break_start: null,
      break_end: null,
      time_out: null,
      time_out_photo: null,
      punched_out_branch: null,
      gps_data: null,
      early_out_reason: null,
      hr_note: 'Valid',
      is_invalidated: false,
      ...patch
    });

    const logsList: ShiftLog[] = [
      mkLog('0720260001', { time_in: '08:10' }),
      mkLog('0720260002', { time_in: '08:22', hr_note: 'Late (+22m)' }),
      mkLog('0720260003', { time_in: '08:00', break_start: '08:45' }),
      mkLog('0720260004', { time_in: '08:00', break_start: '08:30', break_end: '08:55' }),
      mkLog('0720260005', { time_in: '06:00', time_out: '08:50' })
    ];

    const leavesList: LeaveRequest[] = [
      {
        id: 'LV-VL', emp_id: '0720260008', type: 'Vacation', start_date: '2026-12-27', end_date: '2026-12-29',
        duration: 'Full', reason: 'Holiday trip', status: 'Approved', hr_note: null, is_paid: true, med_cert_url: null
      },
      {
        id: 'LV-SL', emp_id: '0720260009', type: 'Sick', start_date: '2026-12-28', end_date: '2026-12-28',
        duration: 'Full', reason: 'Flu', status: 'Approved', hr_note: null, is_paid: false, med_cert_url: null
      }
    ];

    const { rows, summary } = buildDailyBranchFloorStatus({
      date,
      nowHHMM: '09:00',
      todayIso: date,
      staff: staffList,
      shifts: shiftsList,
      shiftLogs: logsList,
      leaves: leavesList,
      branchFilter: 'Calle Taft'
    });

    const byId = new Map(rows.map((r) => [r.emp_id, r]));
    expect(byId.get('0720260001')?.status).toBe('ON_TIME');
    expect(byId.get('0720260002')?.status).toBe('LATE');
    expect(byId.get('0720260002')?.late_minutes).toBe(22);
    expect(byId.get('0720260003')?.status).toBe('ON_BREAK');
    expect(byId.get('0720260004')?.status).toBe('BREAK_IN');
    expect(byId.get('0720260005')?.status).toBe('TIMED_OUT');
    expect(byId.get('0720260006')?.status).toBe('NO_SHOW');
    expect(byId.get('0720260007')?.status).toBe('UPCOMING');
    expect(byId.get('0720260008')?.status).toBe('ON_LEAVE');
    expect(byId.get('0720260008')?.status_label).toBe('On Leave (VL)');
    expect(byId.get('0720260009')?.status).toBe('ON_LEAVE');
    expect(byId.get('0720260009')?.status_label).toBe('On Leave (SL)');
    expect(byId.get('0720260010')?.status).toBe('REST_DAY');

    expect(summary.onLeave).toBe(2);
    expect(summary.onLeaveVl).toBe(1);
    expect(summary.onLeaveSl).toBe(1);
    expect(summary.noShow).toBe(1);
    expect(summary.late).toBe(1);
    expect(summary.restDay).toBe(1);

    // Store Kiosk privacy filter: ONLY On Break, Break In, Timed Out, Late, No-Show, Rest Day (ZERO VL/SL)
    const kioskRows = filterKioskOperationalRows(rows);
    expect(kioskRows.map((r) => r.status).sort()).toEqual([
      'BREAK_IN',
      'LATE',
      'NO_SHOW',
      'ON_BREAK',
      'REST_DAY',
      'TIMED_OUT'
    ]);
    expect(kioskRows.some((r) => r.emp_id === '0720260008' || r.emp_id === '0720260009')).toBe(false);
  });

  it('builds exact Sun-Sat calendar grids and expands multi-day leave ranges cleanly within month bounds', () => {
    const dec2026 = buildCalendarMonthGrid(2026, 11); // December 2026 starts Tuesday (31 days -> 35 cells)
    expect(dec2026).toHaveLength(35);
    expect(dec2026[0].date).toBe('2026-11-29'); // Sunday
    expect(dec2026[0].inMonth).toBe(false);
    expect(dec2026[2].date).toBe('2026-12-01');
    expect(dec2026[2].inMonth).toBe(true);

    // Multi-day leave crossing from Nov 30 into Dec 3
    const expanded = expandLeaveDatesInMonth({ start_date: '2026-11-30', end_date: '2026-12-03' }, 2026, 11);
    expect(expanded).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });
});

describe('Early Shift Logout Prompt, 2-Signature Finance/HR Full-Pay Waiver & GPS-Free Breaks', () => {
  it('triggers early logout prompt only at 15+ minutes remaining (including overnight shifts)', () => {
    // 14m early -> not early
    expect(evaluateEarlyTimeOut('08:00', '17:00', '16:46')).toMatchObject({
      isEarly: false,
      remainingMinutes: 14,
      formattedRemaining: '14m'
    });
    // 15m early -> triggers
    expect(evaluateEarlyTimeOut('08:00', '17:00', '16:45')).toMatchObject({
      isEarly: true,
      remainingMinutes: 15,
      formattedRemaining: '15m'
    });
    // 1h 05m early
    expect(evaluateEarlyTimeOut('08:00', '17:00', '15:55')).toMatchObject({
      isEarly: true,
      remainingMinutes: 65,
      formattedRemaining: '1h 05m'
    });
    // Overnight shift 22:00 - 07:00, leaving at 05:30 -> 1h 30m early
    expect(evaluateEarlyTimeOut('22:00', '07:00', '05:30')).toMatchObject({
      isEarly: true,
      remainingMinutes: 90,
      formattedRemaining: '1h 30m'
    });
    // Overnight shift completed at 07:05 -> not early
    expect(evaluateEarlyTimeOut('22:00', '07:00', '07:05')).toMatchObject({
      isEarly: false,
      remainingMinutes: 0
    });
  });

  it('pays rendered hours when unapproved, and grants full 8h day pay for BOTH Hourly and Fixed when approved', () => {
    const calc = new PayrollCalculator();

    // Worked 6h (08:00-15:00 with 1h break 12:00-13:00), rate 100/hr
    const hourlyPending = calc.calculateShift({
      timeIn: '08:00',
      timeOut: '15:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      baseRate: 100,
      payType: 'Hourly',
      undertimeForgiven: false
    });
    expect(hourlyPending.regHrs).toBe(6);
    expect(hourlyPending.basePay).toBe(600);

    const hourlyApproved = calc.calculateShift({
      timeIn: '08:00',
      timeOut: '15:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      baseRate: 100,
      payType: 'Hourly',
      undertimeForgiven: true
    });
    expect(hourlyApproved.regHrs).toBe(8);
    expect(hourlyApproved.basePay).toBe(800);
    expect(hourlyApproved.undertimeDeduct).toBe(0);
    expect(hourlyApproved.note).toContain('Early Out Full Pay Approved');

    const fixedPending = calc.calculateShift({
      timeIn: '08:00',
      timeOut: '15:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      baseRate: 100,
      payType: 'Fixed',
      undertimeForgiven: false
    });
    expect(fixedPending.undertimeDeduct).toBe(200);

    const fixedApproved = calc.calculateShift({
      timeIn: '08:00',
      timeOut: '15:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      baseRate: 100,
      payType: 'Fixed',
      undertimeForgiven: true
    });
    expect(fixedApproved.regHrs).toBe(8);
    expect(fixedApproved.basePay).toBe(800);
    expect(fixedApproved.undertimeDeduct).toBe(0);
  });

  it('skips GPS on breaks while preserving Time In gps_data and saves early_out_reason on Time Out', () => {
    expect(punchRequiresGps('TIME_IN')).toBe(true);
    expect(punchRequiresGps('TIME_OUT')).toBe(true);
    expect(punchRequiresGps('BREAK_START')).toBe(false);
    expect(punchRequiresGps('BREAK_END')).toBe(false);

    const openLog: ShiftLog = {
      id: 'LG-1',
      emp_id: '0720260001',
      employee_name: 'ENC-test',
      branch: 'Calle Taft',
      date: '2026-12-28',
      time_in: '08:00',
      time_in_photo: 'data:image/jpeg;base64,abc',
      punched_in_branch: 'Calle Taft',
      break_start: null,
      break_end: null,
      time_out: null,
      time_out_photo: null,
      punched_out_branch: null,
      gps_data: '14.56490, 120.99320 (4m)',
      early_out_reason: null,
      hr_note: 'Valid',
      is_invalidated: false
    };

    const brkStart = buildDailyPunchPlan({
      action: 'BREAK_START',
      existingLog: openLog,
      empId: openLog.emp_id,
      employeeName: openLog.employee_name,
      homeBranch: 'Calle Taft',
      workedBranch: 'Calle Taft',
      manilaDate: openLog.date,
      manilaTime: '12:00',
      gpsLabel: null
    });
    expect(brkStart.ok).toBe(true);
    if (brkStart.ok && brkStart.mode === 'update') {
      expect(brkStart.patch.break_start).toBe('12:00');
      expect(brkStart.patch.gps_data).toBeUndefined();
    }

    const earlyOut = buildDailyPunchPlan({
      action: 'TIME_OUT',
      existingLog: openLog,
      empId: openLog.emp_id,
      employeeName: openLog.employee_name,
      homeBranch: 'Calle Taft',
      workedBranch: 'Calle Taft',
      manilaDate: openLog.date,
      manilaTime: '15:30',
      photo: 'data:image/jpeg;base64,def',
      gpsLabel: '14.56490, 120.99320 (5m)',
      earlyOutReason: 'Family emergency'
    });
    expect(earlyOut.ok).toBe(true);
    if (earlyOut.ok && earlyOut.mode === 'update') {
      expect(earlyOut.patch.early_out_reason).toBe('Family emergency');
      expect(earlyOut.patch.hr_note).toContain('Early Out');
    }
  });

  it('routes EARLY_OUT_FULL_PAY to BOTH Finance & HR lanes with 0/2 initial signatures and full employee name', () => {
    const rec = buildEarlyOutFullPayApprovalRecord({
      shiftLogId: 'LG-1',
      empId: '0720260001',
      employeeDisplayName: 'Clarisse Santos',
      encryptedEmployeeName: 'ENC-clarisse',
      branch: 'Calle Taft',
      date: '2026-12-28',
      scheduledStart: '08:00',
      scheduledEnd: '17:00',
      actualTimeIn: '08:00',
      actualTimeOut: '15:30',
      remainingMinutes: 90,
      reason: 'Doctor appointment'
    });

    expect(rec.action_type).toBe('EARLY_OUT_FULL_PAY');
    expect(rec.approved_by).toEqual([]);
    expect(rec.target_info).toContain('Clarisse Santos');
    expect(rec.target_info).not.toContain('0720260001');

    const parsed = parseEarlyOutFullPayPayload(rec.payload);
    expect(parsed?.remaining_minutes).toBe(90);
    expect(parsed?.reason).toBe('Doctor appointment');

    expect(approvalLanesForAction('EARLY_OUT_FULL_PAY')).toEqual(['finance', 'hr']);
    expect(canRoleViewApproval('Finance', 'EARLY_OUT_FULL_PAY')).toBe(true);
    expect(canRoleViewApproval('Head Finance', 'EARLY_OUT_FULL_PAY')).toBe(true);
    expect(canRoleViewApproval('HR', 'EARLY_OUT_FULL_PAY')).toBe(true);
    expect(canRoleViewApproval('Admin', 'EARLY_OUT_FULL_PAY')).toBe(true);
    expect(canRoleViewApproval('Barista', 'EARLY_OUT_FULL_PAY')).toBe(false);
    expect(isEarlyOutFullPayApproved({ hr_note: EARLY_OUT_APPROVED_NOTE })).toBe(true);
    expect(isEarlyOutFullPayApproved({ hr_note: 'Early Out (Pending Full-Pay Approval)' })).toBe(false);
  });
});

describe('Hybrid QR Attendance Engine (60-sec Rotating Branch QR & Employee Identity QR)', () => {
  it('validates 60-second rotating Branch QR in current slot, 15-second grace window, and rejects expired or tampered codes', () => {
    expect(BRANCH_QR_WINDOW_MS).toBe(60_000);
    expect(BRANCH_QR_GRACE_MS).toBe(15_000);
    const baseWindowStart = 1000 * BRANCH_QR_WINDOW_MS;
    const payload = buildBranchQrPayload('Calle Taft', baseWindowStart + 5_000);

    // Valid within same 60-sec slot
    const okCurrent = verifyBranchQrPayload(payload, { nowMs: baseWindowStart + 30_000 });
    expect(okCurrent.valid).toBe(true);
    expect(okCurrent.code).toBe('OK');
    expect(okCurrent.branch).toBe('Calle Taft');

    // Valid inside 15-sec rollover grace period right after next slot starts
    const okGrace = verifyBranchQrPayload(payload, {
      nowMs: baseWindowStart + BRANCH_QR_WINDOW_MS + BRANCH_QR_GRACE_MS - 3_000
    });
    expect(okGrace.valid).toBe(true);
    expect(okGrace.code).toBe('OK_GRACE');

    // Rejected once past 15-sec rollover grace period (expired)
    const expired = verifyBranchQrPayload(payload, {
      nowMs: baseWindowStart + BRANCH_QR_WINDOW_MS + BRANCH_QR_GRACE_MS + 3_000
    });
    expect(expired.valid).toBe(false);
    expect(expired.code).toBe('EXPIRED');

    // Rejected if tampered with
    const tampered = payload.replace('Calle%20Taft', 'Calle%20Tagaytay');
    const badSig = verifyBranchQrPayload(tampered, { nowMs: baseWindowStart + 10_000 });
    expect(badSig.valid).toBe(false);
    expect(badSig.code).toBe('BAD_SIGNATURE');

    expect(formatQrCountdown(45)).toBe('00:45');
  });

  it('validates signed Employee Identity QR badges and rejects forged IDs', () => {
    const empQr = buildEmployeeQrPayload('0720260007');
    const ok = verifyEmployeeQrPayload(empQr);
    expect(ok.valid).toBe(true);
    expect(ok.empId).toBe('0720260007');

    const forged = empQr.replace('0720260007', '0720260001');
    const rejected = verifyEmployeeQrPayload(forged);
    expect(rejected.valid).toBe(false);
  });
});

describe('Pure QR Kiosk Manager Override & Background GPS Warm-Up', () => {
  it('formats Manager Override hr_note while preserving Valid and Late prefixes and gates override roles', () => {
    expect(formatKioskHrNote('Valid')).toBe('Valid');
    expect(formatKioskHrNote('Valid', 'Marco Reyes')).toBe('Valid · Mgr Override (Marco Reyes)');
    expect(formatKioskHrNote('Late (+18m)', 'Marco Reyes')).toBe('Late (+18m) · Mgr Override (Marco Reyes)');
    expect(formatKioskHrNote('Late (+18m)', 'Marco Reyes').startsWith('Late')).toBe(true);

    // Manager Override authorization allows Manager+, HR, Finance, Admin, and on-duty OIC — blocks Barista/Kitchen/Counter
    for (const allowed of ['Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager', 'Supervisor', 'OIC']) {
      expect(canAuthorizeKioskOverride(allowed)).toBe(true);
    }
    for (const blocked of ['Barista', 'Head Barista', 'Kitchen', 'Counter', 'Dining', 'Logistics', '']) {
      expect(canAuthorizeKioskOverride(blocked)).toBe(false);
    }
  });

  it('pre-warms GPS via watchPosition, serves instant first-punch cache, upgrades accuracy, and cleans up on unmount', async () => {
    const originalNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    let watchCallback: ((pos: GeolocationPosition) => void) | null = null;
    let clearWatchCalls = 0;
    let getCurrentCalls = 0;

    const mkPos = (lat: number, lng: number, accuracy: number): GeolocationPosition =>
      ({
        coords: {
          latitude: lat,
          longitude: lng,
          accuracy,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({})
        },
        timestamp: Date.now(),
        toJSON: () => ({})
      }) as GeolocationPosition;

    const mockGeolocation = {
      getCurrentPosition: (
        success: PositionCallback,
        error?: PositionErrorCallback | null,
        opts?: PositionOptions
      ) => {
        getCurrentCalls += 1;
        // Simulate indoor high-accuracy timeout, standard-accuracy success
        if (opts?.enableHighAccuracy) {
          error?.({ code: 3, message: 'Timeout' } as GeolocationPositionError);
        } else {
          success(mkPos(14.56485, 120.99315, 38));
        }
      },
      watchPosition: (success: PositionCallback) => {
        watchCallback = success;
        return 42;
      },
      clearWatch: () => {
        clearWatchCalls += 1;
      }
    };

    Object.defineProperty(globalThis, 'navigator', {
      value: { geolocation: mockGeolocation },
      configurable: true
    });

    try {
      const geo = new BrowserGeolocationService();
      const stopA = geo.startWarmUp();
      const stopB = geo.startWarmUp();

      // Immediate prime landed a warm indoor fix (38m accuracy)
      const firstPunch = await geo.getCurrentPositionDetailed();
      expect(firstPunch.error).toBeNull();
      expect(firstPunch.coords?.accuracy).toBe(38);
      const callsAfterFirst = getCurrentCalls;

      // Background watchPosition upgrades to tighter 9m GPS fix
      expect(watchCallback).not.toBeNull();
      watchCallback!(mkPos(14.5649, 120.9932, 9));

      // Noisy 60m update seconds later must NOT downgrade the crisp 9m fix
      watchCallback!(mkPos(14.565, 120.9935, 60));

      const secondPunch = await geo.getCurrentPositionDetailed();
      expect(secondPunch.coords?.accuracy).toBe(9);
      expect(secondPunch.coords?.lat).toBe(14.5649);
      expect(getCurrentCalls).toBe(callsAfterFirst); // Served straight from warm cache

      // Bypassing cache falls back cleanly from high-accuracy timeout (code 3) to indoor standard-accuracy (10s)
      const freshFallback = await geo.getCurrentPositionDetailed({ bypassCache: true });
      expect(freshFallback.error).toBeNull();
      expect(freshFallback.coords).not.toBeNull();

      // Reference-counted teardown only clears watch when last consumer unmounts
      stopA();
      expect(clearWatchCalls).toBe(0);
      stopB();
      expect(clearWatchCalls).toBe(1);
    } finally {
      if (originalNavDesc) {
        Object.defineProperty(globalThis, 'navigator', originalNavDesc);
      } else {
        delete (globalThis as Record<string, unknown>).navigator;
      }
    }
  });
});

describe('24/7 Kiosk Priority Floor Board & 1-Hour Pre-Shift Window', () => {
  const mkStaff = (emp_id: string, name: string, role = 'Barista'): Staff => ({
    emp_id,
    name,
    role,
    secondary_roles: [],
    branch: 'Calle Taft',
    pay_type: 'Hourly',
    rate: 85,
    allowance: 0,
    type: 'Regular',
    availability: {},
    pto_balance: 5,
    manager_id: 'CC-001',
    restriction: 'None',
    hire_date: '2026-01-01',
    reference_photo: null,
    security_question: null,
    security_answer_hash: null,
    trusted_devices: [],
    is_setup_complete: true,
    is_locked: false,
    strikes: 0,
    hustle_badges: 0,
    account_status: 'Active'
  });

  it('prioritizes On Duty first, shows No Login Yet only within 60 mins before shift start, carries overnight shifts past midnight, and hides VL/SL', () => {
    const staff: Staff[] = [
      mkStaff('E-ON', 'Anna OnDuty'),
      mkStaff('E-7PM', 'Ben Evening'),
      mkStaff('E-VL', 'Cara OnLeave'),
      mkStaff('E-GY', 'Dan Overnight')
    ];

    const shifts: Shift[] = [
      {
        id: 'S-1',
        date: '2026-07-10',
        branch: 'Calle Taft',
        emp_id: 'E-ON',
        barista: 'Anna OnDuty',
        role: 'Barista',
        start_time: '14:00',
        end_time: '23:00',
        is_standby: false
      },
      {
        id: 'S-2',
        date: '2026-07-10',
        branch: 'Calle Taft',
        emp_id: 'E-7PM',
        barista: 'Ben Evening',
        role: 'Barista',
        start_time: '19:00',
        end_time: '04:00',
        is_standby: false
      }
    ];

    const leaves: LeaveRequest[] = [
      {
        id: 'L-1',
        emp_id: 'E-VL',
        type: 'Vacation',
        start_date: '2026-07-10',
        end_date: '2026-07-10',
        duration: 'Full',
        reason: 'Personal',
        status: 'Approved',
        hr_note: null,
        is_paid: true,
        med_cert_url: null,
        created_at: '2026-07-01'
      }
    ];

    const logs = [
      {
        id: 'LOG-1',
        emp_id: 'E-ON',
        employee_name: 'Anna OnDuty',
        branch: 'Calle Taft',
        punched_in_branch: 'Calle Taft',
        punched_out_branch: null,
        date: '2026-07-10',
        time_in: '13:55',
        break_start: null,
        break_end: null,
        time_out: null,
        time_in_photo: null,
        time_out_photo: null,
        gps_data: 'Kiosk',
        early_out_reason: null,
        hr_note: 'Valid',
        is_invalidated: false
      },
      // Active overnight shift started yesterday 2026-07-09 at 22:00, still open past midnight
      {
        id: 'LOG-GY',
        emp_id: 'E-GY',
        employee_name: 'Dan Overnight',
        branch: 'Calle Taft',
        punched_in_branch: 'Calle Taft',
        punched_out_branch: null,
        date: '2026-07-09',
        time_in: '22:00',
        break_start: null,
        break_end: null,
        time_out: null,
        time_in_photo: null,
        time_out_photo: null,
        gps_data: 'Kiosk',
        early_out_reason: null,
        hr_note: 'Valid',
        is_invalidated: false
      }
    ];

    // At 17:59 (61 mins before 19:00 shift), Ben Evening must NOT appear as No Login Yet
    const at559 = buildKioskPriorityBoard({
      branchFilter: 'Calle Taft',
      date: '2026-07-10',
      todayIso: '2026-07-10',
      nowHHMM: '17:59',
      staff,
      shifts,
      shiftLogs: logs,
      leaves
    });
    expect(at559.some((r) => r.emp_id === 'E-7PM')).toBe(false);
    expect(at559.some((r) => r.emp_id === 'E-VL')).toBe(false); // Private VL strictly hidden
    // Both Anna OnDuty and Dan Overnight (yesterday's open shift) appear at the very top as ON_DUTY
    expect(at559.slice(0, 2).every((r) => r.kiosk_status === 'ON_DUTY')).toBe(true);
    expect(at559.find((r) => r.emp_id === 'E-GY')?.is_overnight_carryover).toBe(true);

    // At 18:00 (exactly 60 mins before 19:00 shift), Ben Evening appears as NO_LOGIN_YET below ON_DUTY
    const at600 = buildKioskPriorityBoard({
      branchFilter: 'Calle Taft',
      date: '2026-07-10',
      todayIso: '2026-07-10',
      nowHHMM: '18:00',
      staff,
      shifts,
      shiftLogs: logs,
      leaves
    });
    const benRow = at600.find((r) => r.emp_id === 'E-7PM');
    expect(benRow?.kiosk_status).toBe('NO_LOGIN_YET');
    expect(at600[0].kiosk_status).toBe('ON_DUTY');

    // Once Ben clocks in at 18:50, he flips straight into ON_DUTY
    const at650 = buildKioskPriorityBoard({
      branchFilter: 'Calle Taft',
      date: '2026-07-10',
      todayIso: '2026-07-10',
      nowHHMM: '18:50',
      staff,
      shifts,
      shiftLogs: [
        ...logs,
        {
          id: 'LOG-2',
          emp_id: 'E-7PM',
          employee_name: 'Ben Evening',
          branch: 'Calle Taft',
          punched_in_branch: 'Calle Taft',
          punched_out_branch: null,
          date: '2026-07-10',
          time_in: '18:50',
          break_start: null,
          break_end: null,
          time_out: null,
          time_in_photo: null,
          time_out_photo: null,
          gps_data: 'Kiosk',
          early_out_reason: null,
          hr_note: 'Valid',
          is_invalidated: false
        }
      ],
      leaves
    });
    expect(at650.find((r) => r.emp_id === 'E-7PM')?.kiosk_status).toBe('ON_DUTY');

    // prevIsoDate & findActiveOrTodayShiftLog keep Dan's open overnight shift punchable past midnight
    expect(prevIsoDate('2026-07-10')).toBe('2026-07-09');
    const overnightActive = findActiveOrTodayShiftLog(logs, 'E-GY', '2026-07-10');
    expect(overnightActive?.id).toBe('LOG-GY');
  });
});

describe('Two-Part Finance Hub (Unprocessed Logins & Processed Payroll by Branch/Role)', () => {
  const locations: Location[] = [
    {
      id: 1,
      name: 'Calle Taft',
      location_type: '24_7',
      open_time: '00:00',
      close_time: '23:59',
      is_24_hours: true,
      region_code: 'NCR',
      cluster_zone: 'Manila',
      base_rate: 80.63,
      out_of_region_per_diem: 200,
      reg_min_staff: 4,
      reg_max_staff: 8,
      peak_min_staff: 6,
      peak_max_staff: 10,
      peak_days: ['Friday', 'Saturday'],
      allowed_wifi_ips: ['203.177.12.45'],
      status: 'Active'
    },
    {
      id: 2,
      name: 'Calle Cavite',
      location_type: 'Store',
      open_time: '07:00',
      close_time: '22:00',
      is_24_hours: false,
      region_code: 'IVA_CAVITE',
      cluster_zone: 'South',
      base_rate: 65,
      out_of_region_per_diem: 200,
      reg_min_staff: 3,
      reg_max_staff: 6,
      peak_min_staff: 4,
      peak_max_staff: 8,
      peak_days: ['Saturday', 'Sunday'],
      allowed_wifi_ips: [],
      status: 'Active'
    }
  ];

  const staff: Staff[] = [
    {
      emp_id: 'E1',
      name: 'Alice Barista',
      role: 'Barista',
      secondary_roles: [],
      branch: 'Calle Taft',
      pay_type: 'Hourly',
      rate: 85,
      allowance: 0,
      type: 'Regular',
      availability: {},
      pto_balance: 5,
      manager_id: 'CC-001',
      restriction: 'None',
      hire_date: '2026-01-01',
      reference_photo: null,
      security_question: null,
      security_answer_hash: null,
      trusted_devices: [],
      is_setup_complete: true,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    },
    {
      emp_id: 'E2',
      name: 'Bob Kitchen',
      role: 'Kitchen',
      secondary_roles: [],
      branch: 'Calle Cavite',
      pay_type: 'Hourly',
      rate: 70,
      allowance: 0,
      type: 'Regular',
      availability: {},
      pto_balance: 5,
      manager_id: 'CC-001',
      restriction: 'None',
      hire_date: '2026-01-01',
      reference_photo: null,
      security_question: null,
      security_answer_hash: null,
      trusted_devices: [],
      is_setup_complete: true,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    }
  ];

  it('classifies unprocessed logins, materializes cutoff Timesheets, aggregates Processed Payroll by Branch & Role, and escapes CSV formulas', () => {
    const shiftLogs = [
      // Completed ready login (not yet in timesheets)
      {
        id: 'LOG-READY',
        emp_id: 'E1',
        employee_name: 'Alice Barista',
        branch: 'Calle Taft',
        punched_in_branch: 'Calle Taft',
        punched_out_branch: 'Calle Taft',
        date: '2026-07-05',
        time_in: '08:00',
        break_start: '12:00',
        break_end: '13:00',
        time_out: '17:00',
        time_in_photo: null,
        time_out_photo: null,
        gps_data: 'OK',
        early_out_reason: null,
        hr_note: 'Valid',
        is_invalidated: false
      },
      // Missing Time Out
      {
        id: 'LOG-OPEN',
        emp_id: 'E2',
        employee_name: 'Bob Kitchen',
        branch: 'Calle Cavite',
        punched_in_branch: 'Calle Cavite',
        punched_out_branch: null,
        date: '2026-07-06',
        time_in: '07:00',
        break_start: null,
        break_end: null,
        time_out: null,
        time_in_photo: null,
        time_out_photo: null,
        gps_data: 'OK',
        early_out_reason: null,
        hr_note: 'Valid',
        is_invalidated: false
      },
      // Already paid login (should NOT appear in unprocessed)
      {
        id: 'LOG-PAID',
        emp_id: 'E1',
        employee_name: 'Alice Barista',
        branch: 'Calle Taft',
        punched_in_branch: 'Calle Taft',
        punched_out_branch: 'Calle Taft',
        date: '2026-07-01',
        time_in: '08:00',
        break_start: '12:00',
        break_end: '13:00',
        time_out: '17:00',
        time_in_photo: null,
        time_out_photo: null,
        gps_data: 'OK',
        early_out_reason: null,
        hr_note: 'Valid',
        is_invalidated: false
      },
      // HR-Invalidated shift
      {
        id: 'LOG-INV',
        emp_id: 'E2',
        employee_name: 'Bob Kitchen',
        branch: 'Calle Cavite',
        punched_in_branch: 'Calle Cavite',
        punched_out_branch: 'Calle Cavite',
        date: '2026-07-04',
        time_in: '08:00',
        break_start: null,
        break_end: null,
        time_out: '17:00',
        time_in_photo: null,
        time_out_photo: null,
        gps_data: 'OK',
        early_out_reason: null,
        hr_note: 'INVALIDATED: Mismatch',
        is_invalidated: true
      }
    ];

    const existingPaidTs = [
      {
        id: '00000000-0000-4000-8000-000000000001',
        emp_id: 'E1',
        employee_name: '=Alice Barista',
        role: 'Barista',
        worked_branch: 'Calle Taft',
        date: '2026-07-01',
        time_in: '08:00',
        time_out: '17:00',
        reg_hrs: 8,
        ot_hrs: 0,
        base_rate: 85,
        allowance: 0,
        deployment_allowance: 0,
        nd_pay: 0,
        late_deduct: 0,
        undertime_deduct: 0,
        gross_pay: 680,
        sss_deduct: 30.6,
        phic_deduct: 17,
        hdmf_deduct: 5,
        net_pay: 627.4,
        note: 'Regular Shift',
        early_out_reason: null,
        ot_approved: false,
        is_paid: true
      }
    ];

    const unprocessed = classifyUnprocessedShiftLogs({
      shiftLogs,
      timesheets: existingPaidTs,
      staff,
      locations,
      shifts: [],
      leaves: [],
      holidays: [],
      decryptName: (n) => n
    });

    // LOG-PAID is excluded because it already has a paid Timesheet
    expect(unprocessed.map((r) => r.log.id).sort()).toEqual(['LOG-INV', 'LOG-OPEN', 'LOG-READY']);
    const readyRow = unprocessed.find((r) => r.log.id === 'LOG-READY')!;
    expect(readyRow.readiness).toBe('READY');
    expect(readyRow.canCutoff).toBe(true);
    expect(readyRow.estimatedNetPay).toBeCloseTo(627.4, 1);

    expect(unprocessed.find((r) => r.log.id === 'LOG-OPEN')?.readiness).toBe('MISSING_TIME_OUT');
    expect(unprocessed.find((r) => r.log.id === 'LOG-INV')?.readiness).toBe('INVALIDATED');
    expect(unprocessed.find((r) => r.log.id === 'LOG-INV')?.canCutoff).toBe(false);

    // Converting readyRow produces a valid paid Timesheet with UUID
    const materialized = buildTimesheetFromUnprocessedRow(readyRow);
    expect(materialized).not.toBeNull();
    expect(materialized?.is_paid).toBe(true);
    expect(materialized?.worked_branch).toBe('Calle Taft');
    expect(materialized?.role).toBe('Barista');
    expect(materialized?.id).toMatch(/^[0-9a-f-]{36}$/i);

    // Aggregate Processed Payroll by Branch & by Role
    const paidList = [...existingPaidTs, materialized!];
    const byBranch = aggregateProcessedPayrollByBranch(paidList);
    expect(byBranch).toHaveLength(1);
    expect(byBranch[0].key).toBe('Calle Taft');
    expect(byBranch[0].shiftCount).toBe(2);
    expect(byBranch[0].headcount).toBe(1);
    expect(byBranch[0].netPay).toBeCloseTo(1254.8, 1);

    const byRole = aggregateProcessedPayrollByRole(paidList);
    expect(byRole).toHaveLength(1);
    expect(byRole[0].key).toBe('Barista');
    expect(byRole[0].netPay).toBeCloseTo(1254.8, 1);

    // Cutoff date presets (every 8th & 23rd) & active cutoff window resolver
    expect(getCutoffDatePresetRange('FIRST_HALF', '2026-07-12')).toEqual({
      start: '2026-06-24',
      end: '2026-07-08'
    });
    expect(getCutoffDatePresetRange('SECOND_HALF', '2026-07-12')).toEqual({
      start: '2026-07-09',
      end: '2026-07-23'
    });
    expect(getActiveCutoffWindow('2026-07-05')).toEqual({
      preset: 'FIRST_HALF',
      label: 'Cutoff 1 (24th–8th)',
      start: '2026-06-24',
      end: '2026-07-08',
      cutoffDate: '2026-07-08'
    });
    expect(getActiveCutoffWindow('2026-07-15')).toEqual({
      preset: 'SECOND_HALF',
      label: 'Cutoff 2 (9th–23rd)',
      start: '2026-07-09',
      end: '2026-07-23',
      cutoffDate: '2026-07-23'
    });
    expect(getActiveCutoffWindow('2026-12-26')).toEqual({
      preset: 'FIRST_HALF',
      label: 'Cutoff 1 (24th–8th)',
      start: '2026-12-24',
      end: '2027-01-08',
      cutoffDate: '2027-01-08'
    });

    const batch = buildPayrollCutoffPayload({
      readyLogIds: ['LOG-READY'],
      unpaidTimesheetIds: [],
      branchFilter: 'Calle Taft',
      roleFilter: 'Barista',
      dateStart: '2026-06-24',
      dateEnd: '2026-07-08',
      estimatedNetPay: 627.4
    });
    const parsedBatch = parsePayrollCutoffPayload(batch as unknown as Record<string, unknown>);
    expect(parsedBatch?.branch_filter).toBe('Calle Taft');
    expect(parsedBatch?.ready_log_ids).toEqual(['LOG-READY']);

    // Formula-injection safety on CSV export
    const csv = buildProcessedPayrollCsv(existingPaidTs, (n) => n);
    expect(csv).toContain("'=Alice Barista");
  });
});

describe('TenurePtoEngine (DOLE SIL Tenure Tiers, Half-Day Leave & Atomic PTO Deduction)', () => {
  const makeStaff = (empId: string, hireDate: string | null, ptoBalance: number): Staff => ({
    emp_id: empId,
    name: `Staff ${empId}`,
    role: 'Barista',
    secondary_roles: [],
    branch: 'Calle Taft',
    pay_type: 'Hourly',
    rate: 80.63,
    allowance: 0,
    type: 'Regular',
    availability: {},
    pto_balance: ptoBalance,
    manager_id: null,
    restriction: 'None',
    hire_date: hireDate,
    reference_photo: null,
    security_question: null,
    trusted_devices: [],
    is_setup_complete: true,
    is_locked: false,
    strikes: 0,
    hustle_badges: 0,
    account_status: 'Active'
  });

  it('resolves Philippine DOLE Art. 95 SIL and Calle Cafe loyalty entitlement tiers', () => {
    expect(resolveAnnualPtoEntitlement(0)).toEqual({ days: 0, tierLabel: 'Accruing (< 1 yr)' });
    expect(resolveAnnualPtoEntitlement(1)).toEqual({ days: 5, tierLabel: 'DOLE SIL (5d/yr)' });
    expect(resolveAnnualPtoEntitlement(2)).toEqual({ days: 5, tierLabel: 'DOLE SIL (5d/yr)' });
    expect(resolveAnnualPtoEntitlement(3)).toEqual({ days: 7, tierLabel: 'Tenure 3+ yrs (7d/yr)' });
    expect(resolveAnnualPtoEntitlement(5)).toEqual({ days: 10, tierLabel: 'Senior 5+ yrs (10d/yr)' });
  });

  it('calculates inclusive multi-day, half-day, unpaid, and Schedule Request deductions accurately', () => {
    expect(calculateLeaveDurationDays('2026-07-10', '2026-07-10', 'Full')).toBe(1);
    expect(calculateLeaveDurationDays('2026-07-10', '2026-07-12', 'Full')).toBe(3);
    expect(calculateLeaveDurationDays('2026-07-10', '2026-07-10', 'Half')).toBe(0.5);
    expect(calculateLeaveDurationDays('2026-07-10', '2026-07-11', 'Half')).toBe(1);
    expect(calculateLeaveDurationDays('2026-07-12', '2026-07-10', 'Full')).toBe(0);

    expect(
      calculateLeavePtoDeduction({
        type: 'Vacation',
        is_paid: true,
        start_date: '2026-07-10',
        end_date: '2026-07-11',
        duration: 'Full'
      })
    ).toBe(2);
    expect(
      calculateLeavePtoDeduction({
        type: 'Sick',
        is_paid: false,
        start_date: '2026-07-10',
        end_date: '2026-07-11',
        duration: 'Full'
      })
    ).toBe(0);
    expect(
      calculateLeavePtoDeduction({
        type: 'Schedule Request',
        is_paid: true,
        start_date: '2026-07-10',
        end_date: '2026-07-10',
        duration: 'Full'
      })
    ).toBe(0);
  });

  it('detects PTO overdrafts cleanly and clamps atomic deductions at zero', () => {
    const impactOk = previewLeavePtoImpact(3.5, {
      type: 'Vacation',
      is_paid: true,
      start_date: '2026-07-10',
      end_date: '2026-07-10',
      duration: 'Half'
    });
    expect(impactOk.deductDays).toBe(0.5);
    expect(impactOk.projectedBalance).toBe(3);
    expect(impactOk.wouldOverdraft).toBe(false);
    expect(impactOk.shortfallDays).toBe(0);

    const impactOverdraft = previewLeavePtoImpact(1, {
      type: 'Vacation',
      is_paid: true,
      start_date: '2026-07-10',
      end_date: '2026-07-12',
      duration: 'Full'
    });
    expect(impactOverdraft.deductDays).toBe(3);
    expect(impactOverdraft.wouldOverdraft).toBe(true);
    expect(impactOverdraft.shortfallDays).toBe(2);
    expect(impactOverdraft.projectedBalance).toBe(0);

    expect(applyPtoDeduction(5, 1.5)).toBe(3.5);
    expect(applyPtoDeduction(1, 3)).toBe(0);
  });

  it('computes tenure, SIL unlock countdown, YTD approved usage, and pending requests', () => {
    const probationary = makeStaff('CC-NEW', '2026-02-15', 0);
    const veteran = makeStaff('CC-VET', '2022-05-01', 5.5);

    const leaves: LeaveRequest[] = [
      {
        id: 'L1',
        emp_id: 'CC-VET',
        type: 'Vacation',
        start_date: '2026-03-10',
        end_date: '2026-03-11',
        duration: 'Full',
        is_paid: true,
        reason: 'Family trip',
        status: 'Approved',
        hr_note: null,
        med_cert_url: null
      },
      {
        id: 'L2',
        emp_id: 'CC-VET',
        type: 'Sick',
        start_date: '2026-07-20',
        end_date: '2026-07-20',
        duration: 'Half',
        is_paid: true,
        reason: 'Checkup',
        status: 'Pending',
        hr_note: null,
        med_cert_url: null
      },
      {
        id: 'L3',
        emp_id: 'CC-VET',
        type: 'Schedule Request',
        start_date: '2026-07-22',
        end_date: '2026-07-22',
        duration: 'Full',
        is_paid: true,
        reason: 'Swap shift',
        status: 'Approved',
        hr_note: null,
        med_cert_url: null
      }
    ];

    const probProfile = computeTenurePtoProfile(probationary, leaves, '2026-07-15');
    expect(probProfile.totalMonths).toBe(5);
    expect(probProfile.isSilEligible).toBe(false);
    expect(probProfile.monthsUntilSilUnlock).toBe(7);
    expect(probProfile.silUnlockDate).toBe('2027-02-15');
    expect(probProfile.annualEntitlementDays).toBe(0);

    const vetProfile = computeTenurePtoProfile(veteran, leaves, '2026-07-15');
    expect(vetProfile.yearsOfService).toBe(4);
    expect(vetProfile.monthsRemainder).toBe(2);
    expect(vetProfile.isSilEligible).toBe(true);
    expect(vetProfile.annualEntitlementDays).toBe(7);
    expect(vetProfile.usedPaidLeaveDaysYtd).toBe(2);
    expect(vetProfile.pendingPaidLeaveDays).toBe(0.5);
  });
});

describe('ThirteenthMonthEngine (Philippine DOLE PD 851 Basic-Pay Isolation & Branch/Role Liability)', () => {
  const staff: Staff[] = [
    {
      emp_id: 'E1',
      name: '=Alice Barista',
      role: 'Barista',
      secondary_roles: [],
      branch: 'Calle Taft',
      pay_type: 'Hourly',
      rate: 100,
      allowance: 50,
      type: 'Regular',
      availability: {},
      pto_balance: 5,
      manager_id: null,
      restriction: 'None',
      hire_date: '2024-01-15',
      reference_photo: null,
      security_question: null,
      trusted_devices: [],
      is_setup_complete: true,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    },
    {
      emp_id: 'E2',
      name: 'Ben Kitchen',
      role: 'Kitchen',
      secondary_roles: [],
      branch: 'Calle Cavite',
      pay_type: 'Hourly',
      rate: 80,
      allowance: 0,
      type: 'Regular',
      availability: {},
      pto_balance: 0,
      manager_id: null,
      restriction: 'None',
      hire_date: '2026-12-20',
      reference_photo: null,
      security_question: null,
      trusted_devices: [],
      is_setup_complete: true,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    }
  ];

  const holidayShiftWithExtras: Timesheet = {
    id: 'TS-1',
    emp_id: 'E1',
    employee_name: '=Alice Barista',
    role: 'Barista',
    worked_branch: 'Calle Taft',
    date: '2026-06-12',
    time_in: '08:00',
    time_out: '19:00',
    reg_hrs: 8,
    ot_hrs: 2,
    base_rate: 100,
    allowance: 50,
    deployment_allowance: 350,
    nd_pay: 20,
    late_deduct: 50,
    undertime_deduct: 0,
    gross_pay: 2295,
    sss_deduct: 50,
    phic_deduct: 25,
    hdmf_deduct: 10,
    net_pay: 2210,
    note: 'Independence Day Regular Holiday',
    early_out_reason: null,
    ot_approved: true,
    is_paid: true
  };

  const newHireShift: Timesheet = {
    id: 'TS-2',
    emp_id: 'E2',
    employee_name: 'Ben Kitchen',
    role: 'Kitchen',
    worked_branch: 'Calle Cavite',
    date: '2026-12-21',
    time_in: '08:00',
    time_out: '17:00',
    reg_hrs: 8,
    ot_hrs: 0,
    base_rate: 80,
    allowance: 0,
    deployment_allowance: 0,
    nd_pay: 0,
    late_deduct: 0,
    undertime_deduct: 0,
    gross_pay: 640,
    sss_deduct: 0,
    phic_deduct: 0,
    hdmf_deduct: 0,
    net_pay: 640,
    note: 'Regular Shift',
    early_out_reason: null,
    ot_approved: false,
    is_paid: true
  };

  it('isolates strict 1.0x basic salary minus late/undertime and excludes OT, ND, holiday premiums, allowances, and per diem', () => {
    const extracted = extractBasicPayFromTimesheet(holidayShiftWithExtras);
    expect(extracted.basicPay).toBe(750);
    expect(extracted.excludedEarnings).toBe(1545);
  });

  it('enforces >= 1 month PD 851 eligibility, aggregates by Branch & Role, and neutralizes CSV formula injection', () => {
    const report = computeThirteenthMonthReport({
      year: 2026,
      staff,
      timesheets: [holidayShiftWithExtras, newHireShift],
      decryptName: (n) => n,
      referenceDateIso: '2026-12-31'
    });

    const alice = report.rows.find((r) => r.empId === 'E1')!;
    const ben = report.rows.find((r) => r.empId === 'E2')!;

    expect(alice.isEligible).toBe(true);
    expect(alice.totalBasicPayYtd).toBe(750);
    expect(alice.excludedEarningsYtd).toBe(1545);
    expect(alice.accruedThirteenthMonth).toBe(62.5);

    expect(ben.isEligible).toBe(false);
    expect(ben.serviceDaysInYear).toBe(12);
    expect(ben.accruedThirteenthMonth).toBe(0);

    expect(report.totals.eligibleCount).toBe(1);
    expect(report.totals.totalAccruedLiability).toBe(62.5);
    expect(report.byBranch.find((b) => b.key === 'Calle Taft')?.accruedLiability).toBe(62.5);
    expect(report.byRole.find((r) => r.key === 'Barista')?.accruedLiability).toBe(62.5);

    const csv = buildThirteenthMonthCsv(report);
    expect(csv).toContain("'=Alice Barista");
    expect(csv).toContain('62.50');
  });
});

describe('SupplyChainEngine (Calle Pastry Dispatch, Flavored Pastries, Early Carryover & 2x Capacity Analytics)', () => {
  it('enforces Calle Pastry branch / Pastry role dispatch permissions and branch Manager receiving rights', () => {
    const pastryBranchKitchen = { role: 'Kitchen', branch: 'Calle Pastry', secondary_roles: [] };
    const pastryRoleElsewhere = { role: 'Pastry', branch: 'Calle Taft', secondary_roles: [] };
    const taftManager = { role: 'Manager', branch: 'Calle Taft', secondary_roles: [] };
    const taftBarista = { role: 'Barista', branch: 'Calle Taft', secondary_roles: [] };

    expect(canAccessSupplyChain(pastryBranchKitchen)).toBe(true);
    expect(canDispatchSupply(pastryBranchKitchen)).toBe(true);
    expect(canDispatchSupply(pastryRoleElsewhere)).toBe(true);
    expect(canDispatchSupply(taftManager)).toBe(false);
    expect(canAccessSupplyChain(taftManager)).toBe(true);
    expect(canAccessSupplyChain(taftBarista)).toBe(false);

    expect(canConfirmBranchReceipt(taftManager, 'Calle Taft')).toBe(true);
    expect(canConfirmBranchReceipt(taftManager, 'Calle Tagaytay')).toBe(false);
  });

  it('normalizes legacy single-item orders, converts pastry trays to pieces, and computes per-flavor receiving discrepancies', () => {
    expect(computePastryPieces(3, 12)).toBe(36);

    const legacyReq: SupplyRequest = {
      id: 'SUP-LEGACY',
      item: 'Fresh Barista Milk',
      qty: 12,
      unit: 'L',
      reason: 'Restock',
      requested_by: 'Marco',
      branch: 'Calle Taft',
      req_type: 'Dairy',
      status: 'Verified',
      assigned_driver: 'Carlo',
      verified_qty: 10,
      verification_note: null,
      verified_by: 'Marco',
      created_at: '2026-07-01'
    };
    const normalized = normalizeSupplyItems(legacyReq);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].requested_qty).toBe(12);
    expect(normalized[0].received_qty).toBe(10);

    const disc = calculateOrderDiscrepancies([
      { id: '1', name: 'Croissant', flavor: 'Almond', category: 'Pastry', unit: 'pcs', requested_qty: 15, received_qty: 14 },
      { id: '2', name: 'Fresh Barista Milk', flavor: null, category: 'Dairy', unit: 'L', requested_qty: 12, received_qty: 12 }
    ]);
    expect(disc.isExactMatch).toBe(false);
    expect(disc.hasShortage).toBe(true);
    expect(disc.lineVariances[0].diff).toBe(-1);
    expect(disc.lineVariances[1].diff).toBe(0);
  });

  it('learns daily usage rate, computes 1-day-left alerts, carries over early restocks, and supports active-order suppression & ignore', () => {
    const mkVerified = (id: string, date: string, qty: number): SupplyRequest => ({
      id,
      item: 'Fresh Barista Milk',
      qty,
      unit: 'L',
      reason: 'Dairy restock',
      requested_by: 'Marco',
      branch: 'Calle Taft',
      req_type: 'Dairy',
      status: 'Verified',
      assigned_driver: 'Carlo',
      verified_qty: qty,
      verification_note: null,
      verified_by: 'Marco',
      verified_at: date,
      items: [{ id: `${id}-1`, name: 'Fresh Barista Milk', flavor: null, category: 'Dairy', unit: 'L', requested_qty: qty, received_qty: qty }],
      created_at: date
    });

    // Delivered 12 L on Jul 01 and 12 L on Jul 05 (4 days later => learned rate = 3 L/day => lasts 4 days)
    const baseHistory = [mkVerified('S1', '2026-07-01', 12), mkVerified('S2', '2026-07-05', 12)];
    const rowsDay3 = computeBranchSupplyAnalytics({
      requests: baseHistory,
      referenceDateIso: '2026-07-08' // 3 days elapsed -> 1 day left!
    });
    expect(rowsDay3).toHaveLength(1);
    expect(rowsDay3[0].learnedDailyRate).toBe(3);
    expect(rowsDay3[0].estimatedDaysRemaining).toBe(1);
    expect(rowsDay3[0].status).toBe('CRITICAL');

    // Early restock on Jul 08 (1 day early with ~1 day carryover -> total runway becomes ~5 days)
    const earlyHistory = [...baseHistory, mkVerified('S3', '2026-07-08', 12)];
    const rowsEarly = computeBranchSupplyAnalytics({
      requests: earlyHistory,
      referenceDateIso: '2026-07-08'
    });
    expect(rowsEarly[0].isEarlyRestock).toBe(true);
    expect(rowsEarly[0].carryoverDays).toBeGreaterThan(0);
    expect(rowsEarly[0].totalRunwayDays).toBeGreaterThan(rowsEarly[0].batchUsageDays);

    // Ignore/Dismiss silences alert strictly for that delivery ID
    const milkKey = buildSupplyItemKey('Calle Taft', 'Fresh Barista Milk', null);
    const ignored = computeBranchSupplyAnalytics({
      requests: baseHistory,
      prefs: { [milkKey]: { dismissedForDeliveryId: 'S2' } },
      referenceDateIso: '2026-07-08'
    });
    expect(ignored[0].status).toBe('IGNORED');

    // Active Pending/In Transit order automatically suppresses CRITICAL alert -> RESTORING
    const withPending: SupplyRequest[] = [
      ...baseHistory,
      {
        ...mkVerified('S-PEND', '2026-07-08', 12),
        status: 'Pending',
        verified_qty: null,
        verified_at: null
      }
    ];
    const suppressed = computeBranchSupplyAnalytics({
      requests: withPending,
      referenceDateIso: '2026-07-08'
    });
    expect(suppressed[0].status).toBe('RESTORING');
  });

  it('flags 2x over-capacity surges and perishable pastry spoilage risk without skewing the median baseline', () => {
    const mkCroissant = (id: string, date: string, qty: number, surgeReason?: string): SupplyRequest => ({
      id,
      item: 'Croissant · Almond',
      qty,
      unit: 'pcs',
      reason: 'Bake allocation',
      surge_reason: surgeReason ?? null,
      requested_by: 'Trisha',
      branch: 'Calle Tagaytay',
      req_type: 'Pastry',
      status: 'Verified',
      assigned_driver: 'Rodel',
      verified_qty: qty,
      verification_note: null,
      verified_by: 'Trisha',
      verified_at: date,
      items: [{ id: `${id}-1`, name: 'Croissant', flavor: 'Almond', category: 'Pastry', unit: 'pcs', requested_qty: qty, received_qty: qty }],
      created_at: date
    });

    // Normal orders: 15 pcs every 2 days (7.5 pcs/day), then a 2x surge order of 30 pcs
    const history = [
      mkCroissant('P1', '2026-07-01', 15),
      mkCroissant('P2', '2026-07-03', 15),
      mkCroissant('P3', '2026-07-05', 30, 'Weekend / Holiday Rush')
    ];

    const rows = computeBranchSupplyAnalytics({
      requests: history,
      referenceDateIso: '2026-07-05'
    });
    expect(rows).toHaveLength(1);
    const almond = rows[0];
    expect(almond.normalOrderQty).toBe(15); // Median baseline unaffected by 2x spike
    expect(almond.orderRatio).toBe(2);
    expect(almond.surgeLevel).toBe('OVER_CAPACITY');
    expect(almond.hasSpoilageRisk).toBe(true); // 4d usage > 2d pastry freshness limit
    expect(almond.projectedSurplusQty).toBeGreaterThan(0);

    // Pre-submit evaluation warns immediately when requesting 30 pcs (or exceeding a custom branch cap)
    const preCheck = evaluateProposedLineItem({
      branch: 'Calle Tagaytay',
      item: { name: 'Croissant', flavor: 'Almond', category: 'Pastry', unit: 'pcs', requested_qty: 30 },
      monitorRows: rows
    });
    expect(preCheck.surgeLevel).toBe('OVER_CAPACITY');
    expect(preCheck.hasSpoilageRisk).toBe(true);
    expect(preCheck.summaryNote).toContain('Spoilage risk');
  });
});

describe('EmployeeIdentityEngine (Company ID, 30-Day Statutory Hold, Birthdays, Recipe Governance & Owner Overview)', () => {
  const mkStaff = (emp_id: string, over: Partial<Staff> = {}): Staff => ({
    emp_id,
    name: 'Test Employee',
    first_name: 'Test',
    middle_name: 'Santos',
    last_name: 'Employee',
    role: 'Barista',
    secondary_roles: [],
    branch: 'Calle Taft',
    pay_type: 'Hourly',
    rate: 80.63,
    allowance: 0,
    type: 'Regular',
    availability: {},
    pto_balance: 5,
    manager_id: null,
    restriction: 'Sunday',
    hire_date: '2026-11-01',
    password_hash: '',
    reference_photo: null,
    security_question: null,
    security_answer_hash: null,
    trusted_devices: [],
    is_setup_complete: true,
    is_locked: false,
    strikes: 0,
    hustle_badges: 0,
    account_status: 'Active',
    sss_number: '34-1234567-8',
    philhealth_number: '12-345678901-2',
    pagibig_number: '1234-5678-9012',
    ...over
  });

  it('formats Company ID names with middle initial and preserves compound Filipino surnames', () => {
    expect(
      formatCompanyIdName({
        firstName: 'Juan',
        middleName: 'Dizon',
        lastName: 'Dela Cruz'
      })
    ).toBe('Juan D. Dela Cruz');

    expect(
      formatCompanyIdName({
        firstName: 'Maria Clara',
        middleName: '',
        lastName: 'Reyes'
      })
    ).toBe('Maria Clara Reyes');

    expect(splitLegacyFullName('Juan Dizon Dela Cruz')).toEqual({
      firstName: 'Juan',
      middleName: 'Dizon',
      lastName: 'Dela Cruz'
    });

    expect(splitLegacyFullName('Paolo Dela Cruz')).toEqual({
      firstName: 'Paolo',
      middleName: '',
      lastName: 'Dela Cruz'
    });

    expect(formatCompanyIdName({ fallbackFullName: 'Ana Reyes Mendoza' })).toBe('Ana R. Mendoza');
  });

  it('evaluates 2-ID exception, hire_date-anchored 30-day grace, undated immediate hold, and every-login reminder', () => {
    const completeAll4 = evaluateStatutoryCompliance(
      mkStaff('CC-101', { tin_number: '123-456-789-000' }),
      '2026-12-29'
    );
    expect(completeAll4.isComplete).toBe(true);
    expect(completeAll4.isAllFourComplete).toBe(true);
    expect(completeAll4.isOverdueHold).toBe(false);
    expect(completeAll4.needsLoginReminder).toBe(false);
    expect(completeAll4.blockMessage).toBeNull();

    // 3/3 core IDs without TIN -> punching active, TIN never blocks, login reminder active for TIN
    const coreOnlyNoTin = evaluateStatutoryCompliance(
      mkStaff('CC-101B', { hire_date: '2025-01-01', tin_number: null }),
      '2026-12-29'
    );
    expect(coreOnlyNoTin.isComplete).toBe(true);
    expect(coreOnlyNoTin.isAllFourComplete).toBe(false);
    expect(coreOnlyNoTin.isOverdueHold).toBe(false);
    expect(coreOnlyNoTin.needsLoginReminder).toBe(true);
    expect(coreOnlyNoTin.missingIds).toEqual(['TIN']);

    // 2 valid IDs on file (2-ID Exception) -> punching allowed even past 30 days & triggers every-login reminder
    const twoIdException = evaluateStatutoryCompliance(
      mkStaff('CC-101C', {
        hire_date: '2025-06-01',
        sss_number: '34-1234567-8',
        philhealth_number: '12-345678901-2',
        pagibig_number: null,
        tin_number: null
      }),
      '2026-12-29'
    );
    expect(twoIdException.isComplete).toBe(false);
    expect(twoIdException.isExceptionAllowed).toBe(true);
    expect(twoIdException.isOverdueHold).toBe(false);
    expect(twoIdException.needsLoginReminder).toBe(true);
    expect(twoIdException.validCount).toBe(2);
    expect(twoIdException.missingIds).toEqual(['Pag-IBIG', 'TIN']);

    // Verified new hire within 30-day grace (Day 20, 0 IDs) -> allowed within grace
    const withinGrace = evaluateStatutoryCompliance(
      mkStaff('CC-102', {
        hire_date: '2026-12-09',
        statutory_grace_started_at: '2026-12-09',
        sss_number: null,
        philhealth_number: null,
        pagibig_number: null,
        tin_number: null
      }),
      '2026-12-29'
    );
    expect(withinGrace.isComplete).toBe(false);
    expect(withinGrace.isWithinGrace).toBe(true);
    expect(withinGrace.isOverdueHold).toBe(false);
    expect(withinGrace.needsLoginReminder).toBe(false);
    expect(withinGrace.daysRemaining).toBe(10);
    expect(withinGrace.coreMissingIds).toEqual(['SSS', 'PhilHealth', 'Pag-IBIG']);

    // Exact Day 30 boundary with <2 IDs is still within grace
    const boundaryDay30 = evaluateStatutoryCompliance(
      mkStaff('CC-103', {
        hire_date: '2026-11-29',
        sss_number: '34-1234567-8',
        philhealth_number: null,
        pagibig_number: null,
        tin_number: null
      }),
      '2026-12-29'
    );
    expect(boundaryDay30.daysElapsed).toBe(30);
    expect(boundaryDay30.isOverdueHold).toBe(false);

    // Day 31 with <2 IDs triggers Statutory Hold even if statutory_grace_started_at was stamped today
    const overdue = evaluateStatutoryCompliance(
      mkStaff('CC-104', {
        hire_date: '2026-11-28',
        statutory_grace_started_at: '2026-12-29', // newer activation date must NOT reset hire_date!
        sss_number: '34-1234567-8',
        philhealth_number: null,
        pagibig_number: null,
        tin_number: null
      }),
      '2026-12-29'
    );
    expect(overdue.daysElapsed).toBe(31);
    expect(overdue.isOverdueHold).toBe(true);
    expect(overdue.coreMissingIds).toEqual(['PhilHealth', 'Pag-IBIG']);
    expect(overdue.blockMessage).toContain('Statutory Hold');

    // Undated existing account (hire_date: null) with <2 IDs triggers immediate Statutory Hold
    const undatedHold = evaluateStatutoryCompliance(
      mkStaff('CC-105U', {
        hire_date: null,
        statutory_grace_started_at: null,
        sss_number: null,
        philhealth_number: null,
        pagibig_number: null,
        tin_number: null
      }),
      '2026-12-29'
    );
    expect(undatedHold.missingHireDate).toBe(true);
    expect(undatedHold.isOverdueHold).toBe(true);
    expect(undatedHold.isWithinGrace).toBe(false);

    // Owner role is exempt from statutory hold
    const owner = evaluateStatutoryCompliance(
      mkStaff('CC-000', { role: 'Owner', hire_date: null, sss_number: null, philhealth_number: null, pagibig_number: null, tin_number: null }),
      '2026-12-29'
    );
    expect(owner.isComplete).toBe(true);
    expect(owner.isOverdueHold).toBe(false);
    expect(owner.needsLoginReminder).toBe(false);
  });

  it('enforces exact 10/12/12/9-12 Philippine statutory ID digit counts and rejects malformed placeholder strings', () => {
    expect(isValidSssNumber('34-1234567-8')).toBe(true);
    expect(isValidSssNumber('34-12345')).toBe(false);
    expect(isValidSssNumber('N/A')).toBe(false);

    expect(isValidPhilHealthNumber('12-345678901-2')).toBe(true);
    expect(isValidPhilHealthNumber('12-345678901')).toBe(false);
    expect(isValidPhilHealthNumber('PENDING')).toBe(false);

    expect(isValidPagIbigNumber('1234-5678-9012')).toBe(true);
    expect(isValidPagIbigNumber('1234-5678-901')).toBe(false);
    expect(isValidPagIbigNumber('TBD')).toBe(false);

    expect(formatTinInput('123456789000')).toBe('123-456-789-000');
    expect(isValidTinNumber('123-456-789')).toBe(true);
    expect(isValidTinNumber('123-456-789-000')).toBe(true);
    expect(isValidTinNumber('123-456-78')).toBe(false);
    expect(isValidTinNumber('PENDING')).toBe(false);

    expect(
      countStatutoryIds({
        sss_number: 'N/A',
        philhealth_number: '12-345678901-2',
        pagibig_number: '12345',
        tin_number: '123-456-789'
      })
    ).toBe(2);

    // Dummy / partial strings past Day 30 (only 1 truly valid ID) must NOT bypass Statutory Hold
    const malformedOverdue = evaluateStatutoryCompliance(
      mkStaff('CC-199', {
        hire_date: '2026-11-10',
        sss_number: 'N/A',
        philhealth_number: '12345',
        pagibig_number: '1234-5678-9012',
        tin_number: 'TBD'
      }),
      '2026-12-29'
    );
    expect(malformedOverdue.validCount).toBe(1);
    expect(malformedOverdue.isComplete).toBe(false);
    expect(malformedOverdue.isOverdueHold).toBe(true);
    expect(malformedOverdue.coreMissingIds).toEqual(['SSS', 'PhilHealth']);
    expect(malformedOverdue.blockMessage).toContain('Statutory Hold');
  });

  it('returns privacy-safe monthly birthday celebrants ordered Today -> Upcoming -> Earlier and excludes Suspended', () => {
    const roster: Staff[] = [
      mkStaff('B-EARLY', { birthdate: '1997-12-05' }),
      mkStaff('B-TODAY', { birthdate: '1999-12-29' }),
      mkStaff('B-NEXT', { birthdate: '2001-12-30' }),
      mkStaff('B-OTHER-MO', { birthdate: '1998-04-12' }),
      mkStaff('B-SUSP', { birthdate: '1996-12-29', account_status: 'Suspended' })
    ];

    const list = getMonthlyBirthdayCelebrants(roster, '2026-12-29');
    expect(list.map((c) => c.staff.emp_id)).toEqual(['B-TODAY', 'B-NEXT', 'B-EARLY']);
    expect(list[0].isToday).toBe(true);
    expect(list[0].dateLabel).toBe('Dec 29');
    expect(list[0].dateLabel).not.toContain('1999');
    expect(list[1].relativeLabel).toBe('Tomorrow');
  });

  it('enforces role-gated Official Copy Recipe PDF export strictly for Owner, Admin, HR, Finance, Head Finance, Manager, and Floor Manager', () => {
    for (const allowed of ['Owner', 'Admin', 'HR', 'Finance', 'Head Finance', 'Manager', 'Floor Manager']) {
      expect(canExportOfficialRecipePdf(allowed)).toBe(true);
    }
    for (const viewOnly of ['Barista', 'Pastry', 'Counter', 'Kitchen', 'Dining', 'Logistics', 'OIC', 'Supervisor', '']) {
      expect(canExportOfficialRecipePdf(viewOnly)).toBe(false);
    }
  });

  it('computes Owner per-site snapshots with Manager-in-Charge priority, live status counts, and payroll totals', () => {
    const locs: Location[] = [
      {
        id: 1, name: 'Calle Taft', location_type: 'Store', open_time: '07:00', close_time: '02:00',
        is_24_hours: false, region_code: 'NCR', cluster_zone: 'MANILA_U_BELT', base_rate: 80.63,
        out_of_region_per_diem: 350, reg_min_staff: 10, reg_max_staff: 15, peak_min_staff: 15, peak_max_staff: 20,
        peak_days: ['Friday', 'Saturday', 'Sunday'], status: 'Active'
      }
    ];
    const staff: Staff[] = [
      mkStaff('CC-000', { role: 'Owner', branch: 'Calle Taft' }),
      mkStaff('MGR-1', { role: 'Manager', branch: 'Calle Taft' }),
      mkStaff('OIC-1', { role: 'OIC', branch: 'Calle Taft' }),
      mkStaff('BAR-1', { role: 'Barista', branch: 'Calle Taft' }),
      mkStaff('BAR-2', { role: 'Barista', branch: 'Calle Taft', hire_date: '2026-10-01', sss_number: null, philhealth_number: null, pagibig_number: null, tin_number: null })
    ];
    const shiftLogs: ShiftLog[] = [
      {
        id: 'L1', emp_id: 'OIC-1', employee_name: 'OIC-1', branch: 'Calle Taft', date: '2026-12-29',
        time_in: '08:00', time_in_photo: null, punched_in_branch: 'Calle Taft',
        break_start: null, break_end: null, time_out: null, time_out_photo: null, punched_out_branch: null,
        gps_data: '14.5648, 120.9932', early_out_reason: null, hr_note: 'Valid', is_invalidated: false
      }
    ];
    const leaves: LeaveRequest[] = [
      {
        id: 'LV1', emp_id: 'BAR-1', type: 'Sick', start_date: '2026-12-28', end_date: '2026-12-30',
        duration: 'Full', reason: 'Flu', status: 'Approved', hr_note: null, is_paid: true, med_cert_url: null
      }
    ];
    const timesheets: Timesheet[] = [
      {
        id: 'T1', emp_id: 'OIC-1', employee_name: 'OIC-1', role: 'OIC', worked_branch: 'Calle Taft',
        date: '2026-12-28', time_in: '08:00', time_out: '17:00', reg_hrs: 8, ot_hrs: 0, base_rate: 100,
        allowance: 0, deployment_allowance: 0, nd_pay: 0, late_deduct: 0, undertime_deduct: 0,
        gross_pay: 800, sss_deduct: 36, phic_deduct: 20, hdmf_deduct: 16, net_pay: 728,
        note: null, early_out_reason: null, ot_approved: false, is_paid: false
      }
    ];

    const snaps = computeOwnerSiteSnapshots({
      locations: locs,
      staff,
      shifts: [],
      shiftLogs,
      timesheets,
      leaves,
      todayIso: '2026-12-29'
    });

    expect(snaps).toHaveLength(1);
    const taft = snaps[0];
    expect(taft.totalStaff).toBe(4); // Excludes Owner account
    expect(taft.managerInCharge?.staff.emp_id).toBe('OIC-1'); // On-duty OIC prioritized over off-duty Manager
    expect(taft.onDutyCount).toBe(1);
    expect(taft.onLeaveCount).toBe(1);
    expect(taft.statutoryHoldCount).toBe(1);
    expect(taft.grossPayroll).toBe(800);
    expect(taft.unpaidPayroll).toBe(728);
  });
});

describe('Recipe Versioning, Verified Official PDF Auth & Dual HR + Finance Co-Sign', () => {
  const baseRecipe: Recipe = {
    id: 'REC-SPANISH-1',
    name: 'Spanish Latte',
    category: 'COFFEE',
    ingredients: '36g double espresso\n30g condensed milk\n140ml full cream milk\n10g brown sugar syrup',
    instructions: '1. Pull double espresso.\n2. Swirl condensed milk & brown sugar.\n3. Pour steamed milk.',
    yield_note: '16 oz Cup',
    prep_time: '3 mins',
    serving_note: 'Serve with microfoam art.',
    photo_b64: null,
    version: 'v1.0',
    version_history: [
      {
        version: 'v1.0',
        previous_version: null,
        change_type: 'initial',
        what_changed: 'Initial Calle Cafe standard recipe published.',
        why_changed: 'Baseline branch production specification.',
        diff_summary: ['Published baseline ingredients & preparation standard'],
        proposed_by: 'CC-001',
        proposed_by_name: 'Admin User',
        hr_approved_by: null,
        finance_approved_by: null,
        approved_at: '2026-11-01T08:00:00Z'
      }
    ],
    created_at: '2026-11-01T08:00:00Z'
  };

  it('normalizes versions and computes minor (v1.0 -> v1.1) and major (v1.2 -> v2.0) bumps accurately', () => {
    expect(normalizeRecipeVersion(undefined)).toBe('v1.0');
    expect(normalizeRecipeVersion('1.0')).toBe('v1.0');
    expect(normalizeRecipeVersion('V2.3')).toBe('v2.3');
    expect(normalizeRecipeVersion('invalid')).toBe('v1.0');

    expect(bumpRecipeVersion('v1.0', 'minor')).toBe('v1.1');
    expect(bumpRecipeVersion('v1.1', 'minor')).toBe('v1.2');
    expect(bumpRecipeVersion('v1.2', 'major')).toBe('v2.0');
    expect(bumpRecipeVersion('v2.0', 'minor')).toBe('v2.1');
  });

  it('computes structured diffs for ingredient, yield, and prep changes', () => {
    const before = extractRecipeSnapshot(baseRecipe);
    const after = extractRecipeSnapshot({
      ...baseRecipe,
      ingredients: '36g double espresso\n30g condensed milk\n140ml full cream milk\n6g brown sugar syrup',
      yield_note: '16 oz Iced Cup'
    });
    const diff = computeRecipeDiff(before, after);
    expect(diff.map((d) => d.field)).toEqual(['Yield', 'Ingredients']);
    expect(diff[1].before).toContain('10g brown sugar syrup');
    expect(diff[1].after).toContain('6g brown sugar syrup');
  });

  it('enforces strict role gates for Official PDF verification, recipe update proposals, and dual HR+Finance routing', () => {
    // Official PDF download verifier: HR, Finance, Head Finance, Admin, Owner ONLY
    for (const verifier of ['HR', 'Finance', 'Head Finance', 'Admin', 'Owner']) {
      expect(canAuthorizeRecipePdfDownload(verifier)).toBe(true);
    }
    for (const blocked of ['Manager', 'Floor Manager', 'Supervisor', 'OIC', 'Barista', 'Pastry', 'Kitchen', '']) {
      expect(canAuthorizeRecipePdfDownload(blocked)).toBe(false);
    }

    // Propose Recipe Update: Manager, Floor Manager, Admin, Owner
    for (const proposer of ['Manager', 'Floor Manager', 'Admin', 'Owner']) {
      expect(canProposeRecipeUpdate(proposer)).toBe(true);
    }
    for (const blocked of ['Barista', 'Pastry', 'Counter', 'Kitchen', 'Logistics', 'HR', 'Finance', '']) {
      expect(canProposeRecipeUpdate(blocked)).toBe(false);
    }

    // Dual-lane approval routing for RECIPE_UPDATE -> BOTH finance and hr
    expect(approvalLanesForAction('RECIPE_UPDATE')).toEqual(['finance', 'hr']);
    expect(requiredSignaturesFor('RECIPE_UPDATE')).toBe(2);
    expect(canRoleViewApproval('HR', 'RECIPE_UPDATE')).toBe(true);
    expect(canRoleViewApproval('Finance', 'RECIPE_UPDATE')).toBe(true);
    expect(canRoleViewApproval('Head Finance', 'RECIPE_UPDATE')).toBe(true);
    expect(canRoleViewApproval('Admin', 'RECIPE_UPDATE')).toBe(true);
    expect(canRoleViewApproval('Owner', 'RECIPE_UPDATE')).toBe(true);
    expect(canRoleViewApproval('Manager', 'RECIPE_UPDATE')).toBe(false);
    expect(canRoleViewApproval('Barista', 'RECIPE_UPDATE')).toBe(false);
  });

  it('enforces cross-department HR + Finance co-sign, blocks self-approval and same-department bypass, and bumps version atomically', () => {
    const proposedFields = extractRecipeSnapshot({
      ...baseRecipe,
      ingredients: '36g double espresso\n30g condensed milk\n140ml full cream milk\n6g brown sugar syrup'
    });
    const record = buildRecipeUpdateApprovalRecord({
      recipe: baseRecipe,
      proposedFields,
      changeType: 'minor',
      whatChanged: 'Reduced brown sugar syrup from 10g to 6g',
      whyChanged: 'Customer sweetness balance & syrup cost standardization',
      proposedByEmpId: 'CC-MGR-1',
      proposedByName: 'Marco Manager',
      createdAtIso: '2026-12-30T09:00:00Z'
    });

    expect(record.action_type).toBe('RECIPE_UPDATE');
    expect(record.status).toBe('Pending');
    const parsed0 = parseRecipeUpdatePayload(record.payload)!;
    expect(parsed0.current_version).toBe('v1.0');
    expect(parsed0.proposed_version).toBe('v1.1');
    expect(parsed0.diff_lines).toHaveLength(1);

    // 1. Proposer cannot self-approve even if role were elevated
    const selfAttempt = evaluateRecipeUpdateSignoff({
      record,
      payload: parsed0,
      signerEmpId: 'CC-MGR-1',
      signerRole: 'Admin'
    });
    expect(selfAttempt.allowed).toBe(false);
    expect(selfAttempt.reason).toContain('cannot approve their own');

    // 2. Manager cannot approve recipe updates
    const mgrAttempt = evaluateRecipeUpdateSignoff({
      record,
      payload: parsed0,
      signerEmpId: 'CC-MGR-2',
      signerRole: 'Manager'
    });
    expect(mgrAttempt.allowed).toBe(false);

    // 3. First sign-off by HR fills HR slot only (NOT fully approved yet)
    const hrEval = evaluateRecipeUpdateSignoff({
      record,
      payload: parsed0,
      signerEmpId: 'CC-HR-1',
      signerRole: 'HR'
    });
    expect(hrEval).toEqual({ allowed: true, slot: 'hr' });
    const afterHr = applyRecipeUpdateSignoff({
      payload: parsed0,
      slot: 'hr',
      empId: 'CC-HR-1',
      name: 'Elena HR',
      role: 'HR',
      signedAtIso: '2026-12-30T10:00:00Z'
    });
    expect(afterHr.isFullyApproved).toBe(false);
    const recordAfterHr = {
      ...record,
      approved_by: ['CC-HR-1'],
      payload: afterHr.nextPayload as unknown as Record<string, unknown>
    };

    // 4. Second HR user CANNOT bypass Finance!
    const secondHrAttempt = evaluateRecipeUpdateSignoff({
      record: recordAfterHr,
      payload: afterHr.nextPayload,
      signerEmpId: 'CC-HR-2',
      signerRole: 'HR'
    });
    expect(secondHrAttempt.allowed).toBe(false);
    expect(secondHrAttempt.reason).toContain('Waiting for Finance');

    // 5. Same HR user cannot sign twice even as Admin
    const duplicateSignerAttempt = evaluateRecipeUpdateSignoff({
      record: recordAfterHr,
      payload: afterHr.nextPayload,
      signerEmpId: 'CC-HR-1',
      signerRole: 'Admin'
    });
    expect(duplicateSignerAttempt.allowed).toBe(false);

    // 6. Finance user signs -> fills Finance slot -> fully approved!
    const finEval = evaluateRecipeUpdateSignoff({
      record: recordAfterHr,
      payload: afterHr.nextPayload,
      signerEmpId: 'CC-FIN-1',
      signerRole: 'Head Finance'
    });
    expect(finEval).toEqual({ allowed: true, slot: 'finance' });
    const afterFin = applyRecipeUpdateSignoff({
      payload: afterHr.nextPayload,
      slot: 'finance',
      empId: 'CC-FIN-1',
      name: 'Carlos Finance',
      role: 'Head Finance',
      signedAtIso: '2026-12-30T10:30:00Z'
    });
    expect(afterFin.isFullyApproved).toBe(true);

    // 7. Build approved recipe patch -> v1.1 + immutable version history with both approvers
    const { versionedPatch, newEntry } = buildApprovedRecipePatch({
      currentRecipe: baseRecipe,
      record: recordAfterHr,
      payload: afterFin.nextPayload,
      approvedAtIso: '2026-12-30T10:30:00Z'
    });
    expect(versionedPatch.version).toBe('v1.1');
    expect(versionedPatch.ingredients).toContain('6g brown sugar syrup');
    expect(versionedPatch.version_history).toHaveLength(2);
    expect(newEntry.version).toBe('v1.1');
    expect(newEntry.previous_version).toBe('v1.0');
    expect(newEntry.hr_approved_by).toBe('Elena HR (HR)');
    expect(newEntry.finance_approved_by).toBe('Carlos Finance (Head Finance)');

    // 8. Fallback resolver reconstructs v1.1 from approved hr_approvals even if DB row lacks version_history column
    const legacyDbRecipe: Recipe = {
      ...baseRecipe,
      ingredients: versionedPatch.ingredients!,
      version: undefined,
      version_history: undefined
    };
    const approvedRecord = {
      ...recordAfterHr,
      status: 'Approved' as const,
      approved_by: ['CC-HR-1', 'CC-FIN-1'],
      payload: afterFin.nextPayload as unknown as Record<string, unknown>
    };
    const resolved = resolveEffectiveRecipeVersioning(legacyDbRecipe, [approvedRecord]);
    expect(resolved.version).toBe('v1.1');
    expect(resolved.latestEntry?.what_changed).toBe('Reduced brown sugar syrup from 10g to 6g');
    expect(resolved.latestEntry?.why_changed).toBe('Customer sweetness balance & syrup cost standardization');
    expect(resolved.latestEntry?.hr_approved_by).toBe('Elena HR (HR)');
    expect(resolved.latestEntry?.finance_approved_by).toBe('Carlos Finance (Head Finance)');
  });
});

describe('CutoffPayslipHelper & 13th Month Pay Dual Finance Distribution', () => {
  it('resolves semi-monthly cutoffs accurately across month and year boundaries', () => {
    const decEnd = resolveCutoffWindowForDate('2026-12-26');
    expect(decEnd.cutoffNumber).toBe(1);
    expect(decEnd.periodStart).toBe('2026-12-24');
    expect(decEnd.periodEnd).toBe('2027-01-08');
    expect(decEnd.key).toBe('C1-2027-01');

    const janEarly = resolveCutoffWindowForDate('2027-01-05');
    expect(janEarly.cutoffNumber).toBe(1);
    expect(janEarly.periodStart).toBe('2026-12-24');
    expect(janEarly.periodEnd).toBe('2027-01-08');
    expect(janEarly.key).toBe(decEnd.key);

    const midApril = resolveCutoffWindowForDate('2026-04-15');
    expect(midApril.cutoffNumber).toBe(2);
    expect(midApril.periodStart).toBe('2026-04-09');
    expect(midApril.periodEnd).toBe('2026-04-23');
    expect(midApril.key).toBe('C2-2026-04');
  });

  it('groups paid shift timesheets into semi-monthly cutoff slips and keeps 13th month payouts standalone', () => {
    const baseTs = (over: Partial<Timesheet>): Timesheet => ({
      id: 'TS-1',
      emp_id: 'CC-201',
      employee_name: 'Ana Barista',
      role: 'Barista',
      worked_branch: 'Calle Taft',
      date: '2026-04-10',
      time_in: '08:00',
      time_out: '17:00',
      reg_hrs: 8,
      ot_hrs: 0,
      base_rate: 100,
      allowance: 0,
      deployment_allowance: 0,
      nd_pay: 0,
      late_deduct: 0,
      undertime_deduct: 0,
      gross_pay: 800,
      sss_deduct: 36,
      phic_deduct: 20,
      hdmf_deduct: 16,
      net_pay: 728,
      note: null,
      early_out_reason: null,
      ot_approved: false,
      is_paid: true,
      ...over
    });

    const rows: Timesheet[] = [
      baseTs({ id: 'TS-1', date: '2026-04-10', gross_pay: 800, net_pay: 728 }),
      baseTs({ id: 'TS-2', date: '2026-04-12', gross_pay: 800, net_pay: 728, deployment_allowance: 350 }),
      baseTs({ id: 'TS-UNPAID', date: '2026-04-14', is_paid: false, gross_pay: 800, net_pay: 728 }),
      baseTs({
        id: '13M-2026-CC-201-1',
        date: '2026-12-15',
        reg_hrs: 0,
        base_rate: 0,
        gross_pay: 6500,
        sss_deduct: 0,
        phic_deduct: 0,
        hdmf_deduct: 0,
        net_pay: 6500,
        note: '13TH_MONTH_PAY::2026::December Full Release'
      })
    ];

    const slips = groupPaidTimesheetsIntoCutoffPayslips(rows, { empId: 'CC-201' });
    expect(slips).toHaveLength(2);
    expect(slips[0].kind).toBe('THIRTEENTH_MONTH');
    expect(slips[0].netPay).toBe(6500);
    expect(slips[0].releaseNote).toBe('December Full Release');

    expect(slips[1].kind).toBe('CUTOFF');
    expect(slips[1].shiftCount).toBe(2);
    expect(slips[1].regHrs).toBe(16);
    expect(slips[1].netPay).toBe(1456);
    expect(slips[1].deploymentAllowance).toBe(350);
  });

  it('routes THIRTEENTH_MONTH_PAYOUT strictly to Finance dual-approval and tracks PENDING -> PARTIAL -> DISTRIBUTED without inflating basic pay', () => {
    expect(approvalLaneForAction('THIRTEENTH_MONTH_PAYOUT')).toBe('finance');
    expect(requiredSignaturesFor('THIRTEENTH_MONTH_PAYOUT')).toBe(2);
    expect(canRoleViewApproval('Finance', 'THIRTEENTH_MONTH_PAYOUT')).toBe(true);
    expect(canRoleViewApproval('Head Finance', 'THIRTEENTH_MONTH_PAYOUT')).toBe(true);
    expect(canRoleViewApproval('Admin', 'THIRTEENTH_MONTH_PAYOUT')).toBe(true);
    expect(canRoleViewApproval('HR', 'THIRTEENTH_MONTH_PAYOUT')).toBe(false);
    expect(canRoleViewApproval('Manager', 'THIRTEENTH_MONTH_PAYOUT')).toBe(false);

    const emp: Staff = {
      emp_id: 'CC-301',
      name: 'Bea Counter',
      role: 'Counter',
      secondary_roles: [],
      branch: 'Calle Taft',
      pay_type: 'Hourly',
      rate: 100,
      allowance: 0,
      type: 'Regular',
      availability: {},
      pto_balance: 5,
      manager_id: null,
      restriction: 'None',
      hire_date: '2025-01-10',
      reference_photo: null,
      security_question: null,
      trusted_devices: [],
      is_setup_complete: true,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    };

    const shiftTs: Timesheet = {
      id: 'TS-301-1',
      emp_id: 'CC-301',
      employee_name: 'Bea Counter',
      role: 'Counter',
      worked_branch: 'Calle Taft',
      date: '2026-06-15',
      time_in: '08:00',
      time_out: '17:00',
      reg_hrs: 120,
      ot_hrs: 0,
      base_rate: 100,
      allowance: 0,
      deployment_allowance: 0,
      nd_pay: 0,
      late_deduct: 0,
      undertime_deduct: 0,
      gross_pay: 12000,
      sss_deduct: 0,
      phic_deduct: 0,
      hdmf_deduct: 0,
      net_pay: 12000,
      note: null,
      early_out_reason: null,
      ot_approved: false,
      is_paid: true
    };

    // Initial state: Basic Pay = 12,000 => Accrued 13th Month = 1,000, status = NONE
    const repNone = computeThirteenthMonthReport({
      year: 2026,
      staff: [emp],
      timesheets: [shiftTs],
      decryptName: (s) => s,
      referenceDateIso: '2026-12-20'
    });
    expect(repNone.rows[0].accruedThirteenthMonth).toBe(1000);
    expect(repNone.rows[0].distributionStatus).toBe('NONE');

    // Step 1: Finance submits partial payout (PHP 400) -> PENDING
    const pendingApr = buildThirteenthMonthPayoutApprovalRecord({
      id: 'APR-13M-TEST1',
      year: 2026,
      note: 'Mid-Year Advance',
      releaseDateIso: '2026-06-30',
      items: [
        {
          emp_id: 'CC-301',
          employee_name: 'Bea Counter',
          role: 'Counter',
          branch: 'Calle Taft',
          computed_accrual: 1000,
          amount: 400
        }
      ],
      requestedBy: 'CC-003',
      requestedByName: 'Finance A'
    });
    const parsedPayload = parseThirteenthMonthPayoutPayload(pendingApr.payload)!;
    expect(parsedPayload.total_amount).toBe(400);
    expect(parsedPayload.items).toHaveLength(1);

    const repPending = computeThirteenthMonthReport({
      year: 2026,
      staff: [emp],
      timesheets: [shiftTs],
      approvals: [pendingApr],
      decryptName: (s) => s,
      referenceDateIso: '2026-12-20'
    });
    expect(repPending.rows[0].distributionStatus).toBe('PENDING');
    expect(repPending.rows[0].pendingDistributionAmount).toBe(400);

    // Step 2: 2/2 Finance co-sign materializes paid payout row -> PARTIAL (400 / 1000), basic pay stays 12,000!
    const partialRows = buildThirteenthMonthPayoutTimesheets(parsedPayload, pendingApr.id);
    expect(partialRows).toHaveLength(1);
    expect(isThirteenthMonthPayoutTimesheet(partialRows[0])).toBe(true);
    expect(parseThirteenthMonthPayoutNote(partialRows[0].note)).toEqual({
      year: 2026,
      label: 'Mid-Year Advance'
    });
    expect(extractBasicPayFromTimesheet(partialRows[0]).basicPay).toBe(0);

    const repPartial = computeThirteenthMonthReport({
      year: 2026,
      staff: [emp],
      timesheets: [shiftTs, ...partialRows],
      approvals: [{ ...pendingApr, status: 'Approved' }],
      decryptName: (s) => s,
      referenceDateIso: '2026-12-20'
    });
    expect(repPartial.rows[0].totalBasicPayYtd).toBe(12000);
    expect(repPartial.rows[0].distributedAmount).toBe(400);
    expect(repPartial.rows[0].remainingAccrued).toBe(600);
    expect(repPartial.rows[0].distributionStatus).toBe('PARTIAL');

    // Step 3: Remaining PHP 600 released -> DISTRIBUTED
    const finalApr = buildThirteenthMonthPayoutApprovalRecord({
      id: 'APR-13M-TEST2',
      year: 2026,
      note: 'December Balance',
      releaseDateIso: '2026-12-15',
      items: [
        {
          emp_id: 'CC-301',
          employee_name: 'Bea Counter',
          role: 'Counter',
          branch: 'Calle Taft',
          computed_accrual: 1000,
          amount: 600
        }
      ],
      requestedBy: 'CC-003',
      requestedByName: 'Finance A'
    });
    const finalRows = buildThirteenthMonthPayoutTimesheets(
      parseThirteenthMonthPayoutPayload(finalApr.payload)!,
      finalApr.id
    );
    const repDone = computeThirteenthMonthReport({
      year: 2026,
      staff: [emp],
      timesheets: [shiftTs, ...partialRows, ...finalRows],
      decryptName: (s) => s,
      referenceDateIso: '2026-12-20'
    });
    expect(repDone.rows[0].distributedAmount).toBe(1000);
    expect(repDone.rows[0].remainingAccrued).toBe(0);
    expect(repDone.rows[0].distributionStatus).toBe('DISTRIBUTED');
    expect(repDone.totals.totalDistributed).toBe(1000);
    expect(buildThirteenthMonthCsv(repDone)).toContain('DISTRIBUTED');
  });
});

describe('PayslipNoticeEngine (Finance/HR/Admin Payslip Receipt Notices & Employee Acknowledgement)', () => {
  it('enforces role gating strictly for Finance, Head Finance, HR, Admin, and Owner', () => {
    for (const allowed of ['Finance', 'Head Finance', 'HR', 'Admin', 'Owner']) {
      expect(canManagePayslipNotices(allowed)).toBe(true);
    }
    for (const denied of ['Barista', 'Head Barista', 'Manager', 'Floor Manager', 'Kitchen', 'Logistics', '']) {
      expect(canManagePayslipNotices(denied)).toBe(false);
    }
  });

  it('serializes, parses, reminds, flags reported issues, resolves, and acknowledges payslip receipt notices', () => {
    const memo = buildPayslipNoticeMemo({
      id: 'PSN-TEST-001',
      empId: '0720260005',
      periodKey: 'C2-2026-04',
      periodLabel: 'Apr 9 – Apr 23, 2026 · Cutoff 2',
      payoutKind: 'CUTOFF',
      netPay: 8450.5,
      memoText: 'Please confirm receipt of your Cutoff 2 payslip.',
      issuedByEmpId: 'CC-003',
      issuedByName: 'Carla Finance',
      issuedByRole: 'Finance',
      nowIso: '2026-04-24T09:00:00.000Z'
    });

    expect(isPayslipReceiptMemo(memo)).toBe(true);
    expect(memo.status).toBe('Unread');

    const parsed = parsePayslipNoticeMemo(memo)!;
    expect(parsed).not.toBeNull();
    expect(parsed.responseState).toBe('PENDING');
    expect(parsed.netPay).toBe(8450.5);
    expect(parsed.reminderCount).toBe(0);

    // Reminder increments count while staying Unread / PENDING
    const reminded = applyPayslipReminder(memo, '2026-04-25T10:00:00.000Z');
    expect(reminded.status).toBe('Unread');
    expect(reminded.payload.reminderCount).toBe(1);
    expect(reminded.payload.lastRemindedAt).toBe('2026-04-25T10:00:00.000Z');

    // Employee reports an issue (non-empty note required)
    expect(() =>
      applyEmployeePayslipResponse({ ...memo, message: reminded.message }, 'REPORT_ISSUE', { issueNote: '   ' })
    ).toThrow();

    const issueRes = applyEmployeePayslipResponse(
      { ...memo, message: reminded.message },
      'REPORT_ISSUE',
      { issueNote: 'Bank transfer has not reflected yet.', nowIso: '2026-04-25T11:30:00.000Z' }
    );
    expect(issueRes.status).toBe('Unread');
    expect(issueRes.payload.responseState).toBe('ISSUE_REPORTED');
    expect(issueRes.payload.issueNote).toBe('Bank transfer has not reflected yet.');

    // Finance/HR resolves issue -> returns to PENDING with resolution note
    const resolved = applyPayslipIssueResolution(
      { ...memo, status: issueRes.status, message: issueRes.message },
      {
        resolutionNote: 'Re-sent via InstaPay ref #99210.',
        resolvedByName: 'Carla Finance',
        nowIso: '2026-04-25T14:00:00.000Z'
      }
    );
    expect(resolved.status).toBe('Unread');
    expect(resolved.payload.responseState).toBe('PENDING');
    expect(resolved.payload.resolutionNote).toBe('Re-sent via InstaPay ref #99210.');

    // Employee confirms receipt -> Acknowledged with timestamp
    const ack = applyEmployeePayslipResponse(
      { ...memo, status: resolved.status, message: resolved.message },
      'ACKNOWLEDGE',
      { nowIso: '2026-04-25T15:10:00.000Z' }
    );
    expect(ack.status).toBe('Acknowledged');
    expect(ack.payload.responseState).toBe('ACKNOWLEDGED');
    expect(ack.payload.acknowledgedAt).toBe('2026-04-25T15:10:00.000Z');
  });

  it('collects finalized cutoff & 13th Month payout periods and exports formula-safe audit CSV', () => {
    const periods = collectPayoutPeriodsForNotices([
      {
        id: 'TS-1',
        emp_id: '0720260005',
        employee_name: '=EvilName',
        role: 'Barista',
        worked_branch: 'Calle Taft',
        date: '2026-04-12',
        time_in: '08:00',
        time_out: '17:00',
        reg_hrs: 8,
        ot_hrs: 0,
        base_rate: 85,
        allowance: 0,
        deployment_allowance: 0,
        nd_pay: 0,
        late_deduct: 0,
        undertime_deduct: 0,
        gross_pay: 680,
        sss_deduct: 30,
        phic_deduct: 17,
        hdmf_deduct: 5,
        net_pay: 628,
        note: 'Paid',
        early_out_reason: null,
        ot_approved: false,
        is_paid: true
      }
    ]);

    expect(periods).toHaveLength(1);
    expect(periods[0].periodKey).toBe('C2-2026-04');
    expect(periods[0].recipients[0].netPay).toBe(628);

    const notice = parsePayslipNoticeMemo(
      buildPayslipNoticeMemo({
        empId: '0720260005',
        periodKey: 'C2-2026-04',
        periodLabel: 'Apr 9 – Apr 23, 2026 · Cutoff 2',
        payoutKind: 'CUTOFF',
        netPay: 628,
        memoText: 'Please confirm.',
        issuedByEmpId: 'CC-003',
        issuedByName: 'Carla Finance',
        issuedByRole: 'Finance'
      })
    )!;

    const csv = buildPayslipNoticesAuditCsv(
      [notice],
      new Map([
        ['0720260005', { emp_id: '0720260005', branch: 'Calle Taft', role: 'Barista', displayName: '=EvilName' }]
      ])
    );
    expect(csv).toContain("'=EvilName");
    expect(csv).toContain('Not Yet Received');
  });
});



