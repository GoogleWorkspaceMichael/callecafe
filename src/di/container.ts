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

/** Composite Dual-Write Orchestrator — pure TypeScript (Supabase/Demo + AuditMirrorWriter). */
export const dualWriter = new CompositeDataWriter([primaryOfflineWriter, auditOfflineWriter]);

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
        const list = await repos.timesheets.list();
        for (const ts of list.filter((t) => !t.is_paid)) {
          await repos.timesheets.update('id', ts.id, { is_paid: true });
        }
      } else if (actionType === 'LEAVE_ACTION' && typeof record.payload.leave_id === 'string') {
        await repos.leaves.update('id', record.payload.leave_id, {
          status: (record.payload.status as LeaveRequest['status']) ?? 'Approved'
        });
      } else if (actionType === 'STAFF_TERMINATE' && typeof record.payload.emp_id === 'string') {
        await repos.staff.update('emp_id', record.payload.emp_id, { account_status: 'Suspended' });
      } else if (actionType === 'FORGIVE_UNDERTIME' && typeof record.payload.timesheet_id === 'string') {
        await repos.timesheets.update('id', record.payload.timesheet_id, { undertime_deduct: 0 });
      }
      await repos.approvals.update('id', record.id, { status: 'Approved' });
    }
  });
}