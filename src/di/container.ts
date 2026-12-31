import { createClient } from '@supabase/supabase-js';
import { DEMO_CIPHER_KEY, ENV } from '../config/env';
import { PrivatePhotoStorage } from '../core/adapters/PrivatePhotoStorage';
import { requiredSignaturesFor, APPROVAL_ACTIONS } from '../config/constants';
import { CipherService } from '../core/crypto/CipherService';
import { BrowserGeolocationService } from '../core/adapters/BrowserAdapters';
import { AuditMirrorWriter } from '../core/writers/AuditMirrorWriter';
import { CompositeDataWriter } from '../core/writers/CompositeDataWriter';
import { OfflineQueueDecorator } from '../core/writers/OfflineQueueDecorator';
import { SupabaseReader, SupabaseWriter } from '../core/writers/SupabaseWriter';
import { createSeedDatabase, type CalleDatabase } from '../core/data/DemoDataStore';
import { DataRepository, DemoDataAdapter } from '../core/repositories/DataRepository';
import { RegionalWageResolver } from '../domain/payroll/RegionalWageResolver';
import { PayrollCalculator } from '../domain/payroll/PayrollCalculator';
import { ShiftRuleValidator } from '../domain/scheduling/ShiftRuleValidator';
import { DemandForecaster } from '../domain/scheduling/DemandForecaster';
import { AutoScheduleEngine } from '../domain/scheduling/AutoScheduleEngine';
import { ContingencySolver } from '../domain/scheduling/ContingencySolver';
import { GatekeeperService } from '../domain/attendance/GatekeeperService';
import { DisciplinarySweeper } from '../domain/attendance/DisciplinarySweeper';
import { ApprovalExecutorRegistry } from '../domain/approvals/ApprovalExecutorRegistry';
import { parseSchedulePublishPayload, sanitizeShiftForPayload } from '../domain/approvals/ScheduleApprovalHelper';
import {
  EARLY_OUT_APPROVED_NOTE,
  parseEarlyOutFullPayPayload,
  parseShiftInvalidatePayload
} from '../domain/attendance/ShiftLogHelper';
import {
  buildTimesheetFromUnprocessedRow,
  classifyUnprocessedShiftLogs,
  parsePayrollCutoffPayload
} from '../domain/payroll/FinancePayrollHelper';
import {
  buildThirteenthMonthPayoutTimesheets,
  parseThirteenthMonthPayoutPayload
} from '../domain/payroll/ThirteenthMonthEngine';
import {
  applyPtoDeduction,
  calculateLeavePtoDeduction
} from '../domain/hr/TenurePtoEngine';
import {
  buildApprovedRecipePatch,
  parseRecipeUpdatePayload
} from '../domain/recipes/RecipeVersionEngine';
import type { IDataReader, IDataWriter } from '../core/interfaces/IDataIO';
import type {
  ApprovalRecord, BranchShiftTemplate, Delivery, Grievance, Holiday, JobOrder,
  LeaveRequest, Location, LoginEvent, Memo, Recipe, SalesRecord, Shift, ShiftLog, Staff,
  SupplyRequest, Timesheet
} from '../types/database.types';

export const supabaseClient = ENV.IS_DEMO_MODE
  ? null
  : createClient(ENV.SUPABASE_URL, ENV.SUPABASE_ANON_KEY);

export const cipherService = new CipherService(
  ENV.IS_DEMO_MODE ? DEMO_CIPHER_KEY : '',
  supabaseClient
);
export const photoStorage = supabaseClient ? new PrivatePhotoStorage(supabaseClient) : null;
export const geolocationService = new BrowserGeolocationService();
export const auditMirrorWriter = new AuditMirrorWriter(cipherService);

// Seed data is only needed in demo mode. Live mode would fail encrypting names here.
const demoDb = ENV.IS_DEMO_MODE ? createSeedDatabase(cipherService) : ({} as CalleDatabase);
const demoAdapter = new DemoDataAdapter(demoDb);

let primaryReader: IDataReader = demoAdapter;
let primaryWriter: IDataWriter = demoAdapter;

if (supabaseClient) {
  primaryReader = new SupabaseReader(supabaseClient);
  primaryWriter = new SupabaseWriter(supabaseClient);
}

export const primaryOfflineWriter = new OfflineQueueDecorator(primaryWriter, 'calle_primary_offline_queue');
export const auditOfflineWriter = new OfflineQueueDecorator(auditMirrorWriter, 'calle_audit_offline_queue');

/** Composite Dual-Write Orchestrator — primary DB must succeed; audit mirror runs alongside. */
export const dualWriter = new CompositeDataWriter([primaryOfflineWriter, auditOfflineWriter], {
  requirePrimarySuccess: true
});

export const repos = {
  locations: new DataRepository<Location>('locations', primaryReader, dualWriter),
  templates: new DataRepository<BranchShiftTemplate>('branch_shift_templates', primaryReader, dualWriter),
  staff: new DataRepository<Staff>('staff', primaryReader, dualWriter),
  shifts: new DataRepository<Shift>('shifts', primaryReader, dualWriter),
  shiftLogs: new DataRepository<ShiftLog>('shift_logs', primaryReader, dualWriter),
  timesheets: new DataRepository<Timesheet>('timesheets', primaryReader, dualWriter),
  approvals: new DataRepository<ApprovalRecord>('hr_approvals', primaryReader, dualWriter),
  holidays: new DataRepository<Holiday>('holidays', primaryReader, dualWriter),
  leaves: new DataRepository<LeaveRequest>('leaves', primaryReader, dualWriter),
  sales: new DataRepository<SalesRecord>('sales_data', primaryReader, dualWriter),
  grievances: new DataRepository<Grievance>('grievances', primaryReader, dualWriter),
  memos: new DataRepository<Memo>('memos', primaryReader, dualWriter),
  supplies: new DataRepository<SupplyRequest>('supply_requests', primaryReader, dualWriter),
  deliveries: new DataRepository<Delivery>('deliveries', primaryReader, dualWriter),
  jobOrders: new DataRepository<JobOrder>('job_orders', primaryReader, dualWriter),
  recipes: new DataRepository<Recipe>('recipes', primaryReader, dualWriter),
  loginEvents: new DataRepository<LoginEvent>('login_events', primaryReader, dualWriter)
};

export const regionalWageResolver = new RegionalWageResolver();
export const payrollCalculator = new PayrollCalculator();
export const shiftRuleValidator = new ShiftRuleValidator();
export const demandForecaster = new DemandForecaster();
export const autoScheduleEngine = new AutoScheduleEngine(shiftRuleValidator);
export const contingencySolver = new ContingencySolver();
export const gatekeeperService = new GatekeeperService();
export const disciplinarySweeper = new DisciplinarySweeper();
export const approvalRegistry = new ApprovalExecutorRegistry();

// Register concrete OCP strategy handlers for every approval action
for (const actionType of APPROVAL_ACTIONS) {
  approvalRegistry.register({
    actionType,
    requiredSignatures: requiredSignaturesFor(actionType),
    async execute(record) {
      if (actionType === 'SECURITY_UNLOCK' && typeof record.payload.emp_id === 'string') {
        await repos.staff.update('emp_id', record.payload.emp_id, { is_locked: false });
      } else if (actionType === 'OT_APPROVE' && typeof record.payload.timesheet_id === 'string') {
        await repos.timesheets.update('id', record.payload.timesheet_id, {
          ot_approved: true,
          ot_hrs: Number(record.payload.ot_hrs ?? 0)
        });
      } else if (actionType === 'PAYROLL_CUTOFF') {
        const [allTimesheets, allLogs, allStaff, allLocations, allShifts, allLeaves, allHolidays] =
          await Promise.all([
            repos.timesheets.list(),
            repos.shiftLogs.list(),
            repos.staff.list(),
            repos.locations.list(),
            repos.shifts.list(),
            repos.leaves.list(),
            repos.holidays.list()
          ]);
        const invalidatedKeys = new Set(
          allLogs.filter((l) => l.is_invalidated).map((l) => `${l.emp_id}::${l.date}`)
        );
        const batch = parsePayrollCutoffPayload(record.payload);
        const hasScopedBatch = Boolean(
          batch && (batch.ready_log_ids.length > 0 || batch.unpaid_timesheet_ids.length > 0)
        );
        const scopedTsIds = new Set(batch?.unpaid_timesheet_ids ?? []);
        const scopedLogIds = new Set(batch?.ready_log_ids ?? []);

        // 1) Mark eligible unpaid Timesheets as paid
        const existingTsKeys = new Set(allTimesheets.map((t) => `${t.emp_id}::${t.date}`));
        for (const ts of allTimesheets) {
          if (ts.is_paid) continue;
          if (invalidatedKeys.has(`${ts.emp_id}::${ts.date}`)) continue;
          if (hasScopedBatch && !scopedTsIds.has(ts.id)) continue;
          await repos.timesheets.update('id', ts.id, { is_paid: true });
        }

        // 2) Materialize finalized paid Timesheets from completed ready ShiftLogs not yet in timesheets
        const unprocessedRows = classifyUnprocessedShiftLogs({
          shiftLogs: allLogs,
          timesheets: allTimesheets,
          staff: allStaff,
          locations: allLocations,
          shifts: allShifts,
          leaves: allLeaves,
          holidays: allHolidays,
          decryptName: (raw) => cipherService.decryptName(raw),
          payrollCalculator,
          regionalWageResolver
        });

        for (const row of unprocessedRows) {
          if (!row.canCutoff) continue;
          if (hasScopedBatch && !scopedLogIds.has(row.log.id)) continue;
          const dayKey = `${row.empId}::${row.log.date}`;
          if (invalidatedKeys.has(dayKey) || existingTsKeys.has(dayKey)) continue;
          const nextTs = buildTimesheetFromUnprocessedRow(row);
          if (nextTs) {
            await repos.timesheets.insert(nextTs);
            existingTsKeys.add(dayKey);
          }
        }
      } else if (actionType === 'THIRTEENTH_MONTH_PAYOUT') {
        const parsed = parseThirteenthMonthPayoutPayload(record.payload);
        if (parsed) {
          const [allStaff, existingTimesheets] = await Promise.all([
            repos.staff.list(),
            repos.timesheets.list()
          ]);
          const staffLookup = new Map(allStaff.map((s) => [s.emp_id, s]));
          const existingIds = new Set(existingTimesheets.map((t) => t.id));
          const payoutRows = buildThirteenthMonthPayoutTimesheets(parsed, record.id, staffLookup);
          for (const row of payoutRows) {
            if (existingIds.has(row.id)) continue;
            await repos.timesheets.insert(row);
            existingIds.add(row.id);
          }
        }
      } else if (actionType === 'SHIFT_INVALIDATE') {
        const parsed = parseShiftInvalidatePayload(record.payload);
        if (parsed) {
          const note = `INVALIDATED: ${parsed.reason || 'Tagged invalid by HR'}`;
          await repos.shiftLogs.update('id', parsed.shift_log_id, {
            is_invalidated: true,
            hr_note: note
          });
          // Exclude any unpaid timesheet for that invalidated employee/day from payroll
          const allTs = await repos.timesheets.list();
          const matchingUnpaid = allTs.filter(
            (t) => t.emp_id === parsed.emp_id && t.date === parsed.date && !t.is_paid
          );
          for (const ts of matchingUnpaid) {
            await repos.timesheets.remove('id', ts.id);
          }
        }
      } else if (actionType === 'LEAVE_ACTION' && typeof record.payload.leave_id === 'string') {
        const nextStatus = (record.payload.status as LeaveRequest['status']) ?? 'Approved';
        const allLeaves = await repos.leaves.list();
        const targetLeave = allLeaves.find((l) => l.id === record.payload.leave_id);
        await repos.leaves.update('id', record.payload.leave_id, {
          status: nextStatus
        });
        if (targetLeave && targetLeave.status !== 'Approved' && nextStatus === 'Approved') {
          const deductDays = calculateLeavePtoDeduction(targetLeave);
          if (deductDays > 0) {
            const allStaff = await repos.staff.list();
            const emp = allStaff.find((s) => s.emp_id === targetLeave.emp_id);
            if (emp) {
              const nextBalance = applyPtoDeduction(emp.pto_balance, deductDays);
              await repos.staff.update('emp_id', emp.emp_id, { pto_balance: nextBalance });
            }
          }
        }
      } else if (actionType === 'STAFF_TERMINATE' && typeof record.payload.emp_id === 'string') {
        await repos.staff.update('emp_id', record.payload.emp_id, { account_status: 'Suspended' });
      } else if (actionType === 'FORGIVE_UNDERTIME' && typeof record.payload.timesheet_id === 'string') {
        await repos.timesheets.update('id', record.payload.timesheet_id, { undertime_deduct: 0 });
      } else if (actionType === 'EARLY_OUT_FULL_PAY') {
        const parsed = parseEarlyOutFullPayPayload(record.payload);
        if (parsed) {
          await repos.shiftLogs.update('id', parsed.shift_log_id, {
            hr_note: EARLY_OUT_APPROVED_NOTE
          });
          // Upgrade any matching unpaid timesheet for that employee/date to full 8-hour shift pay
          const allTs = await repos.timesheets.list();
          const matchingUnpaid = allTs.filter(
            (t) => t.emp_id === parsed.emp_id && t.date === parsed.date && !t.is_paid
          );
          for (const ts of matchingUnpaid) {
            const fullRegHrs = 8;
            const rate = Number(ts.base_rate ?? 0);
            const fullBasePay = Math.round(fullRegHrs * rate * 100) / 100;
            const otPay = ts.ot_approved ? Math.round(Number(ts.ot_hrs ?? 0) * rate * 1.25 * 100) / 100 : 0;
            const ndPay = Number(ts.nd_pay ?? 0);
            const allowance = Number(ts.allowance ?? 0);
            const deployAllow = Number(ts.deployment_allowance ?? 0);
            const taxableGross = fullBasePay + otPay + ndPay + allowance;
            const sss = Math.round(taxableGross * 0.045 * 100) / 100;
            const phic = Math.round(taxableGross * 0.025 * 100) / 100;
            const hdmf = Number(ts.hdmf_deduct ?? 5);
            const lateDeduct = Number(ts.late_deduct ?? 0);
            const grossPay = Math.round((taxableGross + deployAllow) * 100) / 100;
            const netPay = Math.max(0, Math.round((grossPay - (sss + phic + hdmf + lateDeduct)) * 100) / 100);
            await repos.timesheets.update('id', ts.id, {
              reg_hrs: fullRegHrs,
              undertime_deduct: 0,
              gross_pay: grossPay,
              sss_deduct: sss,
              phic_deduct: phic,
              net_pay: netPay,
              note: EARLY_OUT_APPROVED_NOTE
            });
          }
        }
      } else if (actionType === 'PUBLISH_SCHEDULE') {
        const parsed = parseSchedulePublishPayload(record.payload);
        if (parsed && parsed.branch) {
          const existingShifts = await repos.shifts.list();
          const dateSet = new Set(parsed.dates);
          const toReplace = existingShifts.filter(
            (s) => s.branch === parsed.branch && dateSet.has(s.date)
          );
          for (const oldShift of toReplace) {
            await repos.shifts.remove('id', oldShift.id);
          }
          for (const nextShift of parsed.shifts) {
            await repos.shifts.insert(sanitizeShiftForPayload(nextShift));
          }
        }
      } else if (actionType === 'RECIPE_UPDATE') {
        const parsed = parseRecipeUpdatePayload(record.payload);
        if (parsed) {
          const allRecipes = await repos.recipes.list();
          const currentRecipe = allRecipes.find((r) => r.id === parsed.recipe_id) ?? null;
          const approvedAtIso = new Date().toISOString();
          const { corePatch, versionedPatch } = buildApprovedRecipePatch({
            currentRecipe,
            record,
            payload: parsed,
            approvedAtIso
          });
          const fullRes = await repos.recipes.update('id', parsed.recipe_id, versionedPatch);
          if (!fullRes.success) {
            // Fallback for older live schemas without version/version_history/yield columns
            await repos.recipes.update('id', parsed.recipe_id, corePatch);
          }
        }
      }
      await repos.approvals.update('id', record.id, { status: 'Approved' });
    }
  });
}