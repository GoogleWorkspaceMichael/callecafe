import React, { useEffect, useMemo, useState } from 'react';
import { BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { Banknote, Calculator, CheckCircle2, FileText } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { cipherService, payrollCalculator, regionalWageResolver, repos } from '../../di/container';
import {
  excludeInvalidatedTimesheets,
  isEarlyOutFullPayApproved
} from '../../domain/attendance/ShiftLogHelper';
import { checkDoleHolidayEntitlement, findHolidayForDate } from '../../domain/payroll/PhilippineHolidayCalendar';
import { toMinutes } from '../../domain/payroll/PayrollCalculator';
import { formatManilaTime } from '../../core/utils/timeFormat';
import type { Holiday, LeaveRequest, Location, SalesRecord, Shift, ShiftLog, Staff, Timesheet } from '../../types/database.types';
import { PayslipModal } from '../../components/PayslipModal';
import { HolidayCalendarPanel } from '../../components/HolidayCalendarPanel';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { ActivitySummaryStrip } from '../../components/ActivitySummaryStrip';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const nextIsoDate = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + 1)).toISOString().slice(0, 10);
};

export const FinanceHubView: React.FC<{ onOpenMonitor?: () => void }> = ({ onOpenMonitor }) => {
  const { user } = useAuth();
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [sales, setSales] = useState<SalesRecord[]>([]);
  const [selectedSlip, setSelectedSlip] = useState<Timesheet | null>(null);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const load = async () => {
    const [tsRes, sRes, logRes, holRes, shRes, lvRes, stRes, locRes] = await Promise.allSettled([
      repos.timesheets.list(),
      repos.sales.list(),
      repos.shiftLogs.list(),
      repos.holidays.list(),
      repos.shifts.list(),
      repos.leaves.list(),
      repos.staff.list(),
      repos.locations.list()
    ]);
    const errors: string[] = [];
    if (tsRes.status === 'fulfilled') setTimesheets(tsRes.value);
    else errors.push(extractLoadErrorMessage('timesheets', tsRes.reason));
    if (sRes.status === 'fulfilled') setSales(sRes.value);
    else errors.push(extractLoadErrorMessage('sales_data', sRes.reason));
    if (logRes.status === 'fulfilled') setShiftLogs(logRes.value);
    if (holRes.status === 'fulfilled') setHolidays(holRes.value);
    if (shRes.status === 'fulfilled') setShifts(shRes.value);
    if (lvRes.status === 'fulfilled') setLeaves(lvRes.value);
    if (stRes.status === 'fulfilled') setStaff(stRes.value);
    if (locRes.status === 'fulfilled') setLocations(locRes.value);
    setLoadErrors(errors);
  };

  useEffect(() => { load(); }, []);

  const { eligible: payrollTimesheets, excluded: excludedTimesheets } = useMemo(
    () => excludeInvalidatedTimesheets(timesheets, shiftLogs),
    [timesheets, shiftLogs]
  );
  const invalidatedLogCount = useMemo(
    () => shiftLogs.filter((l) => l.is_invalidated).length,
    [shiftLogs]
  );

  // Live DOLE Holiday & Graveyard (GY) computation preview on recent completed shift logs
  const doleAuditRows = useMemo(() => {
    const staffMap = new Map(staff.map((s) => [s.emp_id, s]));
    const locMap = new Map(locations.map((l) => [l.name, l]));
    const completed = shiftLogs
      .filter((l) => Boolean(l.time_in && l.time_out))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 12);

    return completed.map((log) => {
      const emp = staffMap.get(log.emp_id);
      const homeLoc = locMap.get(emp?.branch ?? log.branch);
      const workedLoc = locMap.get(log.punched_in_branch ?? log.branch);
      const resolvedWage =
        homeLoc && workedLoc
          ? regionalWageResolver.resolve(emp?.rate ?? workedLoc.base_rate, homeLoc, workedLoc)
          : { effectiveBaseRate: emp?.rate ?? 80.63, deploymentAllowance: 0 };

      const dayHoliday = findHolidayForDate(log.date, holidays);
      const entitlement = checkDoleHolidayEntitlement({
        empId: log.emp_id,
        holidayDate: log.date,
        holidayType: dayHoliday?.type ?? null,
        shifts,
        shiftLogs,
        approvedLeaves: leaves,
        holidays,
        staffRestriction: emp?.restriction
      });

      const crossesMidnight =
        Boolean(log.time_in && log.time_out) && toMinutes(log.time_out!) <= toMinutes(log.time_in!);
      const nextDate = crossesMidnight ? nextIsoDate(log.date) : null;
      const nextHoliday = nextDate ? findHolidayForDate(nextDate, holidays) : null;
      const nextEntitlement = nextDate
        ? checkDoleHolidayEntitlement({
            empId: log.emp_id,
            holidayDate: nextDate,
            holidayType: nextHoliday?.type ?? null,
            shifts,
            shiftLogs,
            approvedLeaves: leaves,
            holidays,
            staffRestriction: emp?.restriction
          })
        : null;

      const earlyOutApproved = isEarlyOutFullPayApproved(log);
      const computed = payrollCalculator.calculateShift({
        timeIn: log.time_in!,
        timeOut: log.time_out!,
        breakStart: log.break_start,
        breakEnd: log.break_end,
        baseRate: resolvedWage.effectiveBaseRate,
        payType: emp?.pay_type ?? 'Hourly',
        deploymentAllowance: resolvedWage.deploymentAllowance,
        undertimeForgiven: earlyOutApproved,
        holidayType: dayHoliday?.type ?? null,
        absentBeforeHoliday: dayHoliday?.type === 'Regular' ? !entitlement.entitled : false,
        nextDayHolidayType: nextHoliday?.type ?? null,
        absentBeforeNextDayHoliday:
          nextHoliday?.type === 'Regular' && nextEntitlement ? !nextEntitlement.entitled : false,
        isInvalidated: log.is_invalidated
      });

      return {
        log,
        employeeName: cipherService.decryptName(log.employee_name),
        dayHoliday,
        entitlement,
        nextHoliday,
        earlyOutApproved,
        computed
      };
    });
  }, [shiftLogs, staff, locations, holidays, shifts, leaves]);

  const totalRevenue = sales.reduce((a, b) => a + Number(b.revenue ?? 0), 0);
  const totalPayroll = payrollTimesheets.reduce((a, b) => a + Number(b.gross_pay ?? 0), 0);
  const totalPerDiem = payrollTimesheets.reduce((a, b) => a + Number(b.deployment_allowance ?? 0), 0);
  const pendingCount = payrollTimesheets.filter((t) => !t.is_paid).length;

  // True Cost-Center P&L grouped by worked_branch (fallback for legacy rows with null branch)
  const branchKey = (value?: string | null) => value?.trim() || 'Unassigned';
  const branchSet = Array.from(new Set([...sales.map((s) => branchKey(s.branch)), ...payrollTimesheets.map((t) => branchKey(t.worked_branch))]));
  const salesByBranch = branchSet.map((b) => sales.filter((s) => branchKey(s.branch) === b).reduce((a, x) => a + Number(x.revenue ?? 0), 0));
  const laborByBranch = branchSet.map((b) => payrollTimesheets.filter((t) => branchKey(t.worked_branch) === b).reduce((a, x) => a + Number(x.gross_pay ?? 0), 0));

  const requestCutoff = async () => {
    const requesterId = user?.emp_id ?? 'CC-003';
    const requesterName = user?.displayName ?? 'Finance Hub';
    const res = await repos.approvals.insert({
      id: `APR-${Date.now()}`,
      action_type: 'PAYROLL_CUTOFF',
      target_info: `Payroll Cutoff Request (${pendingCount} pending timesheets)`,
      payload: { pendingCount },
      requested_by: requesterId,
      requested_by_name: requesterName,
      approved_by: [requesterId],
      status: 'Pending',
      created_at: new Date().toISOString()
    });
    if (!res.success) {
      await Swal.fire({ icon: 'error', title: 'Could Not Submit Cutoff', text: res.error ?? 'Permission denied.', confirmButtonColor: '#1C0F0A' });
      return;
    }
    await Swal.fire({ icon: 'success', title: 'Routed to Finance Approvals (1/2)', text: 'Requires 1 other Finance signature in Approvals → Finance. HR-invalidated days are automatically excluded.', confirmButtonColor: '#1C0F0A' });
  };

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />
      <ActivitySummaryStrip onOpenMonitor={onOpenMonitor} title="Today’s Login & Branch Activity" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">POS Revenue</p><p className="mt-1 font-heading text-2xl font-black tabular-nums">₱{totalRevenue.toLocaleString('en-PH')}</p></div>
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Labor Cost (worked_branch)</p><p className="mt-1 font-heading text-2xl font-black tabular-nums">₱{totalPayroll.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</p></div>
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Travel Per Diem (Non-Tax)</p><p className="mt-1 font-heading text-2xl font-black text-caramel tabular-nums">₱{totalPerDiem.toLocaleString('en-PH')}</p></div>
        <div className="coffee-card p-5 flex items-center justify-between gap-2">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Pending Cutoff</p><p className="mt-1 font-heading text-2xl font-black tabular-nums">{pendingCount}</p></div>
          <button type="button" onClick={requestCutoff} className="btn-caramel text-xs px-3 py-2 shrink-0"><CheckCircle2 className="h-3.5 w-3.5" /> Cutoff</button>
        </div>
      </div>

      <section className="coffee-card p-6">
        <h2 className="font-heading text-lg font-bold mb-4">True Cost-Center P&L: Sales vs Labor Burn by Worked Branch</h2>
        <div className="h-72">
          <Bar
            data={{
              labels: branchSet.map((b) => b.replace(/^Calle\s+/i, '')),
              datasets: [
                { label: 'POS Revenue (₱)', data: salesByBranch, backgroundColor: '#1C0F0A', borderRadius: 10 },
                { label: 'Labor Cost (₱)', data: laborByBranch, backgroundColor: '#C67C4E', borderRadius: 10 }
              ]
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { position: 'top' } }
            }}
          />
        </div>
      </section>

      {/* Philippine Holiday Calendar (Auto PH + Finance/HR Custom Holidays) */}
      <HolidayCalendarPanel holidays={holidays} onRefresh={load} />

      {/* Live DOLE Holiday Entitlement & Graveyard (GY) Computation Audit */}
      {doleAuditRows.length > 0 && (
        <section className="coffee-card p-6">
          <div className="mb-4">
            <h2 className="font-heading text-lg font-bold flex items-center gap-2">
              <Calculator className="h-5 w-5 text-caramel" /> DOLE Holiday &amp; Graveyard (GY) Shift Audit
            </h2>
            <p className="text-xs text-roast/70 mt-0.5">
              Live calculation from completed attendance logs — enforces DOLE preceding-workday Regular Holiday entitlement (with rest-day lookback), break-adjusted GY Night Diff (10PM–6AM), and midnight-crossing splits.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
                <tr>
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Employee</th>
                  <th className="py-2 pr-4">Shift</th>
                  <th className="py-2 pr-4">Holiday / DOLE Rule</th>
                  <th className="py-2 pr-4">GY ND Hrs</th>
                  <th className="py-2 pr-4">ND Pay</th>
                  <th className="py-2 text-right">Computed Net</th>
                </tr>
              </thead>
              <tbody>
                {doleAuditRows.map(({ log, employeeName, dayHoliday, entitlement, nextHoliday, earlyOutApproved, computed }) => (
                  <tr key={log.id} className="border-b border-stone-100 last:border-none">
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{log.date}</td>
                    <td className="py-2.5 pr-4 font-semibold whitespace-nowrap">{employeeName}</td>
                    <td className="py-2.5 pr-4 text-xs tabular-nums whitespace-nowrap text-roast/80">
                      {formatManilaTime(log.time_in)} – {formatManilaTime(log.time_out)}
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      {log.is_invalidated ? (
                        <span className="font-semibold text-red-700">HR-Invalidated (₱0)</span>
                      ) : dayHoliday ? (
                        <div>
                          <span className={`font-semibold ${dayHoliday.type === 'Regular' && !entitlement.entitled ? 'text-red-700' : 'text-espresso'}`}>
                            {dayHoliday.name} ({dayHoliday.type})
                          </span>
                          <p className="text-[11px] text-roast/65">{entitlement.reason}</p>
                        </div>
                      ) : nextHoliday ? (
                        <div>
                          <span className="font-semibold text-caramel">Crosses into {nextHoliday.name}</span>
                          <p className="text-[11px] text-roast/65">Midnight GY split applied</p>
                        </div>
                      ) : (
                        <span className="text-roast/60">Ordinary Day</span>
                      )}
                      {earlyOutApproved ? (
                        <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                          Early Out · Full Pay Approved (8h)
                        </p>
                      ) : log.early_out_reason ? (
                        <p className="text-[11px] font-semibold text-amber-800 mt-0.5">
                          Early Out · Rendered Hours Only ({computed.regHrs.toFixed(2)}h)
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{computed.ndHrs.toFixed(2)}h</td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap text-caramel font-semibold">₱{computed.ndPay.toFixed(2)}</td>
                    <td className="py-2.5 text-right font-bold tabular-nums whitespace-nowrap">₱{computed.netPay.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="coffee-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="font-heading text-lg font-bold flex items-center gap-2"><Banknote className="h-5 w-5 text-caramel" /> Timesheets &amp; Official Payslips</h2>
          {(invalidatedLogCount > 0 || excludedTimesheets.length > 0) && (
            <p className="text-xs font-semibold text-red-700 tabular-nums">
              {Math.max(invalidatedLogCount, excludedTimesheets.length)} HR-invalidated shift day(s) excluded from payroll
            </p>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
              <tr>
                <th className="py-2 pr-4">Date</th><th className="py-2 pr-4">Employee</th><th className="py-2 pr-4">Worked Branch</th>
                <th className="py-2 pr-4">Eff. Rate</th><th className="py-2 pr-4">Per Diem</th><th className="py-2 pr-4">Net Pay</th><th className="py-2">Payslip</th>
              </tr>
            </thead>
            <tbody>
              {payrollTimesheets.map((ts) => (
                <tr key={ts.id} className="border-b border-stone-100 last:border-none">
                  <td className="py-3 pr-4 tabular-nums">{ts.date}</td>
                  <td className="py-3 pr-4 font-semibold">{cipherService.decryptName(ts.employee_name)}</td>
                  <td className="py-3 pr-4">{branchKey(ts.worked_branch)}</td>
                  <td className="py-3 pr-4 tabular-nums">₱{Number(ts.base_rate ?? 0).toFixed(2)}</td>
                  <td className="py-3 pr-4 tabular-nums text-caramel font-semibold">₱{Number(ts.deployment_allowance ?? 0).toFixed(2)}</td>
                  <td className="py-3 pr-4 font-bold tabular-nums">₱{Number(ts.net_pay ?? 0).toFixed(2)}</td>
                  <td className="py-3">
                    <button type="button" onClick={() => setSelectedSlip(ts)} className="inline-flex items-center gap-1 rounded-xl bg-latte px-3 py-1.5 text-xs font-semibold text-espresso hover:bg-caramel hover:text-white transition-colors">
                      <FileText className="h-3.5 w-3.5" /> PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <PayslipModal timesheet={selectedSlip} onClose={() => setSelectedSlip(null)} />
    </div>
  );
};
