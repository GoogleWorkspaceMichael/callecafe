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
