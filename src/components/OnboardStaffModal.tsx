import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileSpreadsheet,
  Loader2,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { readSheet } from 'read-excel-file/browser';
import { ALL_ROLES, WEEKDAYS } from '../config/constants';
import { ENV } from '../config/env';
import { cipherService, repos } from '../di/container';
import { downloadCsv } from '../core/adapters/BrowserAdapters';
import {
  formatPagIbigInput,
  formatPhilHealthInput,
  formatSssInput,
  sanitizeGovId
} from '../core/utils/statutoryIds';
import {
  buildBulkStaffTemplateCsv,
  buildCredentialsExportCsv,
  getNextEmployeeId,
  isValidEmployeeId,
  parseAndValidateBulkStaffRows,
  parseDelimitedText,
  type BulkProvisionResultRow,
  type ParsedBulkStaffRow
} from '../domain/hr/BulkStaffImportHelper';
import { composeLegalName, formatCompanyIdName } from '../domain/hr/EmployeeIdentityEngine';
import type { Location, Staff } from '../types/database.types';

export interface OnboardStaffModalProps {
  open: boolean;
  locations: Location[];
  existingStaff: Staff[];
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

type ModalTab = 'single' | 'bulk';

const formatFileDate = () => new Date().toISOString().slice(0, 10);

export const OnboardStaffModal: React.FC<OnboardStaffModalProps> = ({
  open,
  locations,
  existingStaff,
  onClose,
  onSuccess
}) => {
  const [tab, setTab] = useState<ModalTab>('single');

  // Single Employee state (streamlined name-first onboarding)
  const defaultLoc = locations[0];
  const [empIdOverride, setEmpIdOverride] = useState('');
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [role, setRole] = useState('Barista');
  const [branch, setBranch] = useState(defaultLoc?.name ?? 'Calle Taft');
  const [empType, setEmpType] = useState<'Regular' | 'Part-Time'>('Regular');
  const [restriction, setRestriction] = useState('None');
  const [rate, setRate] = useState(String(defaultLoc?.base_rate ?? 80.63));
  const [rateTouched, setRateTouched] = useState(false);
  const [showOptionalGovIds, setShowOptionalGovIds] = useState(false);
  const [sss, setSss] = useState('');
  const [philHealth, setPhilHealth] = useState('');
  const [pagIbig, setPagIbig] = useState('');
  const [singleSubmitting, setSingleSubmitting] = useState(false);
  const [singleError, setSingleError] = useState<string | null>(null);
  const [singleCreated, setSingleCreated] = useState<BulkProvisionResultRow | null>(null);

  // Bulk Import state
  const [rawPaste, setRawPaste] = useState('');
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedBulkStaffRow[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ current: 0, total: 0 });
  const [bulkResults, setBulkResults] = useState<BulkProvisionResultRow[] | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const nextAutoEmpId = useMemo(
    () => getNextEmployeeId(existingStaff.map((s) => s.emp_id)),
    [existingStaff]
  );

  const companyIdPreviewName = useMemo(
    () =>
      formatCompanyIdName({
        firstName,
        middleName,
        lastName
      }),
    [firstName, middleName, lastName]
  );

  // Sync default branch when modal opens or locations load
  useEffect(() => {
    if (!open) return;
    if (locations.length > 0 && !locations.some((l) => l.name === branch)) {
      setBranch(locations[0].name);
      if (!rateTouched) setRate(String(locations[0].base_rate ?? 80.63));
    }
  }, [open, locations, branch, rateTouched]);

  // Escape key closes modal when idle
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !singleSubmitting && !bulkBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, singleSubmitting, bulkBusy, onClose]);

  if (!open) return null;

  const isBusy = singleSubmitting || bulkBusy;

  const resetSingleForm = () => {
    setEmpIdOverride('');
    setFirstName('');
    setMiddleName('');
    setLastName('');
    setRole('Barista');
    setEmpType('Regular');
    setRestriction('None');
    setShowOptionalGovIds(false);
    setSss('');
    setPhilHealth('');
    setPagIbig('');
    setRateTouched(false);
    const loc = locations.find((l) => l.name === branch) ?? locations[0];
    setRate(String(loc?.base_rate ?? 80.63));
    setSingleError(null);
    setSingleCreated(null);
  };

  const handleBranchChange = (nextBranch: string) => {
    setBranch(nextBranch);
    if (!rateTouched) {
      const loc = locations.find((l) => l.name === nextBranch);
      if (loc) setRate(String(loc.base_rate));
    }
  };

  const provisionOneRow = async (input: {
    rowNumber: number;
    emp_id: string;
    name: string;
    first_name?: string | null;
    middle_name?: string | null;
    last_name?: string | null;
    role: string;
    branch: string;
    rate: number;
    type: 'Regular' | 'Part-Time';
    restriction: string;
    sss_number: string | null;
    philhealth_number: string | null;
    pagibig_number: string | null;
  }): Promise<BulkProvisionResultRow> => {
    const cleanFirst = input.first_name?.trim() || null;
    const cleanMiddle = input.middle_name?.trim() || null;
    const cleanLast = input.last_name?.trim() || null;

    if (!ENV.IS_DEMO_MODE) {
      try {
        const created = await cipherService.provisionStaff({
          emp_id: input.emp_id,
          name: input.name,
          first_name: cleanFirst,
          middle_name: cleanMiddle,
          last_name: cleanLast,
          role: input.role,
          branch: input.branch,
          rate: input.rate,
          type: input.type,
          restriction: input.restriction,
          sss_number: input.sss_number,
          philhealth_number: input.philhealth_number,
          pagibig_number: input.pagibig_number
        });
        return {
          rowNumber: input.rowNumber,
          emp_id: input.emp_id,
          name: input.name,
          role: input.role,
          branch: input.branch,
          email: created.email,
          temporary_password: created.temporary_password,
          status: 'Created'
        };
      } catch (err) {
        return {
          rowNumber: input.rowNumber,
          emp_id: input.emp_id,
          name: input.name,
          role: input.role,
          branch: input.branch,
          email: `${input.emp_id.toLowerCase()}@callecafe.local`,
          temporary_password: '',
          status: 'Failed',
          error: err instanceof Error ? err.message : 'Unable to create account.'
        };
      }
    }

    const res = await repos.staff.insert({
      emp_id: input.emp_id,
      name: await cipherService.encryptForStorage(input.name),
      first_name: cleanFirst ? await cipherService.encryptForStorage(cleanFirst) : null,
      middle_name: cleanMiddle ? await cipherService.encryptForStorage(cleanMiddle) : null,
      last_name: cleanLast ? await cipherService.encryptForStorage(cleanLast) : null,
      role: input.role,
      secondary_roles: [],
      branch: input.branch,
      pay_type: 'Hourly',
      rate: input.rate,
      allowance: 0,
      type: input.type,
      availability: {},
      pto_balance: 5,
      manager_id: 'CC-001',
      restriction: input.restriction,
      hire_date: formatFileDate(),
      statutory_grace_started_at: formatFileDate(),
      password_hash: '',
      reference_photo: null,
      security_question: null,
      security_answer_hash: null,
      trusted_devices: [],
      is_setup_complete: false,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active',
      sss_number: input.sss_number,
      philhealth_number: input.philhealth_number,
      pagibig_number: input.pagibig_number
    });

    if (!res.success) {
      return {
        rowNumber: input.rowNumber,
        emp_id: input.emp_id,
        name: input.name,
        role: input.role,
        branch: input.branch,
        email: `${input.emp_id.toLowerCase()}@callecafe.local`,
        temporary_password: '',
        status: 'Failed',
        error: res.error ?? 'Database error.'
      };
    }

    return {
      rowNumber: input.rowNumber,
      emp_id: input.emp_id,
      name: input.name,
      role: input.role,
      branch: input.branch,
      email: `${input.emp_id.toLowerCase()}@callecafe.local`,
      temporary_password: 'First-login activation (Demo)',
      status: 'Created'
    };
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSingleError(null);

    const chosenId = (empIdOverride.trim() || nextAutoEmpId).toUpperCase();
    if (!isValidEmployeeId(chosenId)) {
      setSingleError('Employee ID must be 2–40 characters using letters, digits, hyphens, or underscores.');
      return;
    }
    if (existingStaff.some((s) => s.emp_id.trim().toUpperCase() === chosenId)) {
      setSingleError(`Employee ID "${chosenId}" already exists.`);
      return;
    }
    const cleanFirst = firstName.trim();
    const cleanMiddle = middleName.trim();
    const cleanLast = lastName.trim();
    if (!cleanFirst || !cleanLast) {
      setSingleError('First Name and Last Name are required.');
      return;
    }
    const cleanName = composeLegalName(cleanFirst, cleanMiddle, cleanLast);
    const numericRate = Number(rate);
    if (!Number.isFinite(numericRate) || numericRate <= 0) {
      setSingleError('Please enter a valid hourly rate.');
      return;
    }

    setSingleSubmitting(true);
    try {
      const result = await provisionOneRow({
        rowNumber: 1,
        emp_id: chosenId,
        name: cleanName,
        first_name: cleanFirst,
        middle_name: cleanMiddle || null,
        last_name: cleanLast,
        role,
        branch,
        rate: numericRate,
        type: empType,
        restriction,
        sss_number: sanitizeGovId(sss),
        philhealth_number: sanitizeGovId(philHealth),
        pagibig_number: sanitizeGovId(pagIbig)
      });

      if (result.status === 'Failed') {
        setSingleError(result.error ?? 'Unable to create employee account.');
        return;
      }

      setSingleCreated(result);
      await onSuccess();
    } finally {
      setSingleSubmitting(false);
    }
  };

  const applyParsedMatrix = (matrix: unknown[][], label: string) => {
    setParseError(null);
    setBulkResults(null);
    setSourceLabel(label);
    const rows = parseAndValidateBulkStaffRows(matrix, {
      existingStaff,
      locations,
      defaultBranch: locations[0]?.name
    });
    if (rows.length === 0) {
      setParsedRows([]);
      setParseError('No employee rows detected. Include a header row or paste columns like Name, Role, Branch.');
      return;
    }
    setParsedRows(rows);
  };

  const handlePasteChange = (value: string) => {
    setRawPaste(value);
    if (!value.trim()) {
      setParsedRows([]);
      setParseError(null);
      setSourceLabel(null);
      return;
    }
    const matrix = parseDelimitedText(value);
    applyParsedMatrix(matrix, 'Pasted spreadsheet data');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParseError(null);
    setBulkResults(null);

    if (file.size > 5 * 1024 * 1024) {
      setParseError('File is too large (max 5 MB).');
      return;
    }

    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.xlsx')) {
        const sheetRows = await readSheet(file);
        setRawPaste('');
        applyParsedMatrix(sheetRows as unknown[][], file.name);
      } else if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const text = await file.text();
        setRawPaste(text);
        const matrix = parseDelimitedText(text);
        applyParsedMatrix(matrix, file.name);
      } else {
        setParseError('Unsupported file type. Please upload an Excel (.xlsx) or CSV (.csv) file.');
      }
    } catch (err) {
      setParseError(
        err instanceof Error
          ? `Could not read "${file.name}": ${err.message}`
          : `Could not read "${file.name}". Please check the file format.`
      );
    }
  };

  const removeParsedRow = (rowNumber: number) => {
    setParsedRows((prev) => prev.filter((r) => r.rowNumber !== rowNumber));
  };

  const clearBulkState = () => {
    setRawPaste('');
    setSourceLabel(null);
    setParseError(null);
    setParsedRows([]);
    setBulkResults(null);
    setBulkProgress({ current: 0, total: 0 });
  };

  const validRows = parsedRows.filter((r) => r.valid);
  const invalidRows = parsedRows.filter((r) => !r.valid);

  const runBulkImport = async () => {
    if (validRows.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    setBulkProgress({ current: 0, total: validRows.length });

    const results: BulkProvisionResultRow[] = [];
    try {
      for (let i = 0; i < validRows.length; i += 1) {
        const row = validRows[i];
        setBulkProgress({ current: i + 1, total: validRows.length });
        const result = await provisionOneRow({
          rowNumber: row.rowNumber,
          emp_id: row.emp_id,
          name: row.name,
          first_name: row.first_name,
          middle_name: row.middle_name,
          last_name: row.last_name,
          role: row.role,
          branch: row.branch,
          rate: row.rate,
          type: row.type,
          restriction: row.restriction,
          sss_number: row.sss_number,
          philhealth_number: row.philhealth_number,
          pagibig_number: row.pagibig_number
        });
        results.push(result);
      }
      setBulkResults(results);
      if (results.some((r) => r.status === 'Created')) {
        await onSuccess();
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const copyCredentialsToClipboard = async (rows: BulkProvisionResultRow[]) => {
    const header = 'Emp ID\tFull Name\tRole\tBranch\tLogin Email\tTemporary Password\tStatus';
    const lines = rows.map(
      (r) => `${r.emp_id}\t${r.name}\t${r.role}\t${r.branch}\t${r.email}\t${r.temporary_password}\t${r.status}`
    );
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2200);
    } catch {
      // Fallback ignored if clipboard permission unavailable
    }
  };

  const createdCount = bulkResults ? bulkResults.filter((r) => r.status === 'Created').length : 0;
  const failedCount = bulkResults ? bulkResults.filter((r) => r.status === 'Failed').length : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboard-staff-modal-title"
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-3xl bg-white border border-stone-200 shadow-2xl overflow-hidden"
      >
        {/* Sticky Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-6 py-4 bg-white shrink-0">
          <div>
            <h2 id="onboard-staff-modal-title" className="font-heading text-lg font-bold text-espresso">
              Onboard Staff
            </h2>
            <p className="text-xs text-roast/70 mt-0.5">
              Streamlined onboarding — enter name & role to issue the Employee ID. Staff complete their 1×1 ID photo, encrypted contact, emergency contact, and government IDs on first login.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-latte/70 p-1 border border-stone-200">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setTab('single')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'single' ? 'bg-espresso text-latte' : 'text-roast hover:text-espresso'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" /> Single Employee
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setTab('bulk')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'bulk' ? 'bg-espresso text-latte' : 'text-roast hover:text-espresso'
                }`}
              >
                <Users className="h-3.5 w-3.5" /> Bulk Import (CSV / Excel)
              </button>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              aria-label="Close onboard staff modal"
              className="rounded-xl p-2 text-roast/60 hover:bg-stone-100 hover:text-espresso disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {tab === 'single' ? (
            singleCreated ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
                  <div className="flex items-center gap-2 text-emerald-800 font-heading text-base font-bold">
                    <CheckCircle2 className="h-5 w-5" /> Account Created Successfully
                  </div>
                  <p className="mt-1 text-xs text-emerald-900/80">
                    Share these one-time login details with the employee. They will set their password and upload their reference photo on first login.
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                    <div className="rounded-xl border border-emerald-200/80 bg-white px-3 py-2.5">
                      <p className="text-[11px] text-roast/60">Employee ID</p>
                      <p className="mt-0.5 font-mono font-bold text-espresso tabular-nums">{singleCreated.emp_id}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-200/80 bg-white px-3 py-2.5">
                      <p className="text-[11px] text-roast/60">Full Name</p>
                      <p className="mt-0.5 font-semibold text-espresso truncate">{singleCreated.name}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-200/80 bg-white px-3 py-2.5">
                      <p className="text-[11px] text-roast/60">Login Email</p>
                      <p className="mt-0.5 font-mono text-espresso truncate">{singleCreated.email}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-200/80 bg-white px-3 py-2.5">
                      <p className="text-[11px] text-roast/60">One-Time Password</p>
                      <p className="mt-0.5 font-mono font-bold text-caramel tabular-nums select-all">
                        {singleCreated.temporary_password}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => copyCredentialsToClipboard([singleCreated])}
                      className="btn-ghost text-xs whitespace-nowrap shrink-0"
                    >
                      <ClipboardCopy className="h-3.5 w-3.5" /> {copiedNotice ? 'Copied!' : 'Copy Login Details'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadCsv(
                          `calle-cafe-login-${singleCreated.emp_id}.csv`,
                          buildCredentialsExportCsv([singleCreated])
                        )
                      }
                      className="btn-ghost text-xs whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" /> Download CSV
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={resetSingleForm}
                      className="btn-caramel text-xs whitespace-nowrap shrink-0"
                    >
                      <UserPlus className="h-3.5 w-3.5" /> Add Another Employee
                    </button>
                    <button type="button" onClick={onClose} className="btn-primary text-xs whitespace-nowrap shrink-0">
                      Done
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form id="single-onboard-form" onSubmit={handleSingleSubmit} className="space-y-5">
                {singleError && (
                  <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                    {singleError}
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">First Name *</label>
                    <input
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="e.g. Juan"
                      className="input-field"
                      required
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">
                      Middle Name <span className="font-normal text-roast/55">(ID middle initial)</span>
                    </label>
                    <input
                      value={middleName}
                      onChange={(e) => setMiddleName(e.target.value)}
                      placeholder="e.g. Dizon"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">Last Name *</label>
                    <input
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="e.g. Dela Cruz"
                      className="input-field"
                      required
                    />
                  </div>

                  {companyIdPreviewName && (
                    <div className="sm:col-span-2 lg:col-span-3 rounded-2xl border border-stone-200 bg-latte/45 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-roast/70">Company ID Display Name</span>
                      <span className="font-heading font-bold text-espresso tracking-tight">{companyIdPreviewName}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">
                      Employee ID <span className="font-normal text-roast/55">(auto: {nextAutoEmpId})</span>
                    </label>
                    <input
                      value={empIdOverride}
                      onChange={(e) => setEmpIdOverride(e.target.value.toUpperCase())}
                      placeholder={nextAutoEmpId}
                      className="input-field font-mono text-sm tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">Role *</label>
                    <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} className="input-field">
                      {ALL_ROLES.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">Home Branch *</label>
                    <select
                      aria-label="Home branch"
                      value={branch}
                      onChange={(e) => handleBranchChange(e.target.value)}
                      className="input-field"
                    >
                      {locations.map((l) => (
                        <option key={l.id} value={l.name}>{l.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">Hourly Rate (₱) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={rate}
                      onChange={(e) => {
                        setRateTouched(true);
                        setRate(e.target.value);
                      }}
                      className="input-field tabular-nums"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">Employment Type</label>
                    <select
                      aria-label="Employment type"
                      value={empType}
                      onChange={(e) => setEmpType(e.target.value as 'Regular' | 'Part-Time')}
                      className="input-field"
                    >
                      <option value="Regular">Regular (max 6 days/wk)</option>
                      <option value="Part-Time">Part-Time (max 5 days/wk)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-roast/75 mb-1">Fixed Rest Day</label>
                    <select
                      aria-label="Fixed rest day"
                      value={restriction}
                      onChange={(e) => setRestriction(e.target.value)}
                      className="input-field"
                    >
                      <option value="None">Auto-Stagger (Scheduler picks rest day)</option>
                      {WEEKDAYS.map((day) => (
                        <option key={day} value={day}>{day}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="border-t border-stone-200 pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-roast/75">
                      Employees will submit their encrypted contact, email, birthdate, emergency contact, 1×1 portrait, and government IDs on first login.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowOptionalGovIds((prev) => !prev)}
                      className="text-xs font-semibold text-caramel hover:underline whitespace-nowrap shrink-0"
                    >
                      {showOptionalGovIds ? 'Hide Optional Gov IDs' : 'Pre-fill Gov IDs (Optional)'}
                    </button>
                  </div>
                  {showOptionalGovIds && (
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-roast/70 mb-1">SSS No.</label>
                        <input
                          value={sss}
                          onChange={(e) => setSss(formatSssInput(e.target.value))}
                          placeholder="34-1234567-8"
                          className="input-field font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-roast/70 mb-1">PhilHealth No.</label>
                        <input
                          value={philHealth}
                          onChange={(e) => setPhilHealth(formatPhilHealthInput(e.target.value))}
                          placeholder="12-123456789-0"
                          className="input-field font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-roast/70 mb-1">Pag-IBIG (HDMF) No.</label>
                        <input
                          value={pagIbig}
                          onChange={(e) => setPagIbig(formatPagIbigInput(e.target.value))}
                          placeholder="1234-5678-9012"
                          className="input-field font-mono text-xs tabular-nums"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </form>
            )
          ) : bulkResults ? (
            /* Post-Import Results & Downloadable Credentials Table */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-latte/40 px-4 py-3.5">
                <div className="text-sm text-espresso">
                  <span className="font-heading font-bold">Bulk Import Complete</span>
                  <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                  <span className="font-semibold text-emerald-700 tabular-nums">{createdCount} Created</span>
                  {failedCount > 0 && (
                    <>
                      <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                      <span className="font-semibold text-red-700 tabular-nums">{failedCount} Failed</span>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyCredentialsToClipboard(bulkResults)}
                    className="btn-ghost text-xs whitespace-nowrap shrink-0"
                  >
                    <ClipboardCopy className="h-3.5 w-3.5" /> {copiedNotice ? 'Copied!' : 'Copy Table'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        `calle-cafe-login-credentials-${formatFileDate()}.csv`,
                        buildCredentialsExportCsv(bulkResults)
                      )
                    }
                    className="btn-caramel text-xs whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Credentials CSV
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-stone-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-200 bg-stone-50 text-[11px] uppercase tracking-wider text-roast/65">
                    <tr>
                      <th className="py-2.5 px-3">Emp ID</th>
                      <th className="py-2.5 px-3">Full Name</th>
                      <th className="py-2.5 px-3">Role / Branch</th>
                      <th className="py-2.5 px-3">Login Email</th>
                      <th className="py-2.5 px-3">Temporary Password</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bulkResults.map((r) => (
                      <tr key={`${r.rowNumber}-${r.emp_id}`} className="border-b border-stone-100 last:border-none">
                        <td className="py-2.5 px-3 font-mono font-semibold text-espresso tabular-nums whitespace-nowrap">
                          {r.emp_id}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-espresso whitespace-nowrap">{r.name}</td>
                        <td className="py-2.5 px-3 text-roast/80 whitespace-nowrap">
                          {r.role} · {r.branch}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-roast/80 whitespace-nowrap">{r.email}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-caramel select-all whitespace-nowrap">
                          {r.temporary_password || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {r.status === 'Created' ? (
                            <span className="font-semibold text-emerald-700">Created</span>
                          ) : (
                            <span className="font-semibold text-red-700" title={r.error}>
                              Failed: {r.error}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-roast/65">
                Temporary passwords are only displayed in this session — download the Credentials CSV before closing so HR can distribute logins.
              </p>
            </div>
          ) : (
            /* Bulk Import Input + Live Validation Preview */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-latte/35 p-4">
                <div>
                  <p className="text-sm font-semibold text-espresso flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-caramel" /> Upload Spreadsheet or Paste from Google Sheets / Excel
                  </p>
                  <p className="text-xs text-roast/70 mt-0.5">
                    Leave <span className="font-mono">emp_id</span> blank to auto-assign sequential IDs starting at{' '}
                    <span className="font-mono font-semibold text-espresso">{nextAutoEmpId}</span>. Blank rates use the branch base rate.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        'calle-cafe-staff-import-template.csv',
                        buildBulkStaffTemplateCsv(locations)
                      )
                    }
                    className="btn-ghost text-xs whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" /> Template CSV
                  </button>
                  <label className="btn-caramel text-xs whitespace-nowrap shrink-0 cursor-pointer">
                    <Upload className="h-3.5 w-3.5" /> Upload .CSV / .XLSX
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt,.xlsx"
                      onChange={handleFileUpload}
                      disabled={bulkBusy}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-roast/75">
                    Or Paste Rows Directly (Excel / Google Sheets / CSV)
                  </label>
                  {(rawPaste || parsedRows.length > 0) && (
                    <button
                      type="button"
                      onClick={clearBulkState}
                      disabled={bulkBusy}
                      className="text-xs font-semibold text-roast/65 hover:text-red-700"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={rawPaste}
                  onChange={(e) => handlePasteChange(e.target.value)}
                  disabled={bulkBusy}
                  placeholder={`name,role,branch,type,restriction,rate,sss_number,philhealth_number,pagibig_number\nJuan Dela Cruz,Barista,${locations[0]?.name ?? 'Calle Taft'},Regular,Monday,${(locations[0]?.base_rate ?? 80.63).toFixed(2)},34-1234567-8,,`}
                  className="input-field font-mono text-xs py-2.5 leading-relaxed"
                />
              </div>

              {parseError && (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                  {parseError}
                </div>
              )}

              {bulkBusy && (
                <div className="rounded-2xl border border-caramel/40 bg-amber-50/70 px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-espresso tabular-nums">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-caramel" />
                      Creating account {bulkProgress.current} of {bulkProgress.total}…
                    </span>
                    <span>
                      {bulkProgress.total > 0
                        ? Math.round((bulkProgress.current / bulkProgress.total) * 100)
                        : 0}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-stone-200 overflow-hidden">
                    <div
                      className="h-full bg-caramel transition-all duration-150"
                      style={{
                        width: `${
                          bulkProgress.total > 0
                            ? Math.round((bulkProgress.current / bulkProgress.total) * 100)
                            : 0
                        }%`
                      }}
                    />
                  </div>
                </div>
              )}

              {parsedRows.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-roast/75 tabular-nums">
                      <span className="font-semibold text-espresso">{sourceLabel ?? 'Preview'}</span>
                      <span className="mx-1.5 text-stone-300" aria-hidden="true">·</span>
                      <span className="font-semibold text-emerald-700">{validRows.length} Ready</span>
                      {invalidRows.length > 0 && (
                        <>
                          <span className="mx-1.5 text-stone-300" aria-hidden="true">·</span>
                          <span className="font-semibold text-red-700">{invalidRows.length} Needs Fix</span>
                        </>
                      )}
                    </div>
                    {invalidRows.length > 0 && (
                      <span className="text-[11px] text-roast/65">
                        Only Ready rows will be created (or fix/remove flagged rows first).
                      </span>
                    )}
                  </div>

                  <div className="overflow-x-auto max-h-64 rounded-2xl border border-stone-200">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 border-b border-stone-200 bg-stone-50 text-[11px] uppercase tracking-wider text-roast/65">
                        <tr>
                          <th className="py-2 px-3">#</th>
                          <th className="py-2 px-3">Emp ID</th>
                          <th className="py-2 px-3">Full Name</th>
                          <th className="py-2 px-3">Role</th>
                          <th className="py-2 px-3">Branch</th>
                          <th className="py-2 px-3">Type / Rest</th>
                          <th className="py-2 px-3 text-right">Rate</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-2 text-right"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedRows.map((row) => (
                          <tr
                            key={`${row.rowNumber}-${row.emp_id}`}
                            className={`border-b border-stone-100 last:border-none ${
                              row.valid ? 'bg-white' : 'bg-red-50/50'
                            }`}
                          >
                            <td className="py-2 px-3 tabular-nums text-roast/60">{row.rowNumber}</td>
                            <td className="py-2 px-3 font-mono font-semibold text-espresso tabular-nums whitespace-nowrap">
                              {row.emp_id}
                              {row.empIdAutoGenerated && (
                                <span className="ml-1 font-sans text-[10px] font-normal text-roast/55">(auto)</span>
                              )}
                            </td>
                            <td className="py-2 px-3 font-semibold text-espresso whitespace-nowrap">
                              {row.name || <span className="text-red-600 italic">Missing</span>}
                            </td>
                            <td className="py-2 px-3 text-roast/80 whitespace-nowrap">{row.role}</td>
                            <td className="py-2 px-3 text-roast/80 whitespace-nowrap">{row.branch || '—'}</td>
                            <td className="py-2 px-3 text-roast/75 whitespace-nowrap">
                              {row.type === 'Part-Time' ? 'Part-Time' : 'Regular'} · {row.restriction}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                              ₱{row.rate.toFixed(2)}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {row.valid ? (
                                <span className="font-semibold text-emerald-700">Ready</span>
                              ) : (
                                <span className="font-semibold text-red-700">{row.errors.join('; ')}</span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <button
                                type="button"
                                disabled={bulkBusy}
                                onClick={() => removeParsedRow(row.rowNumber)}
                                aria-label={`Remove row ${row.rowNumber}`}
                                className="rounded-lg p-1 text-roast/50 hover:bg-stone-100 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        {!(tab === 'single' && singleCreated) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 px-6 py-3.5 bg-stone-50/70 shrink-0">
            <p className="text-[11px] text-roast/65">
              {tab === 'single'
                ? `Next auto Employee ID: ${nextAutoEmpId} · Login email is generated automatically.`
                : bulkResults
                ? `${createdCount} of ${bulkResults.length} account(s) added to Staff Directory.`
                : 'Supports .xlsx, .csv, or copy-paste directly from Google Sheets & Excel.'}
            </p>
            <div className="flex items-center gap-2">
              {tab === 'bulk' && bulkResults ? (
                <>
                  <button
                    type="button"
                    onClick={clearBulkState}
                    className="btn-ghost text-xs whitespace-nowrap shrink-0"
                  >
                    Import Another Batch
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn-primary text-xs whitespace-nowrap shrink-0"
                  >
                    Done
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onClose}
                    className="btn-ghost text-xs whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                  {tab === 'single' ? (
                    <button
                      type="submit"
                      form="single-onboard-form"
                      disabled={singleSubmitting}
                      className="btn-caramel text-xs whitespace-nowrap shrink-0"
                    >
                      {singleSubmitting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Creating…
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-3.5 w-3.5" /> Create Account
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={runBulkImport}
                      disabled={bulkBusy || validRows.length === 0}
                      className="btn-caramel text-xs whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {bulkBusy ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Creating {bulkProgress.current}/{bulkProgress.total}…
                        </>
                      ) : (
                        <>
                          <Users className="h-3.5 w-3.5" /> Create {validRows.length} Account{validRows.length === 1 ? '' : 's'}
                        </>
                      )}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
