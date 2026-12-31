import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth, type SessionUser } from '../../context/AuthContext';
import { SECURITY_QUESTIONS } from '../../config/constants';
import { ENV } from '../../config/env';
import { todayManilaIso } from '../../core/utils/deviceInfo';
import {
  formatPagIbigInput,
  formatPhilHealthInput,
  formatSssInput,
  formatTinInput,
  isValidPagIbigNumber,
  isValidPhilHealthNumber,
  isValidSssNumber,
  isValidTinNumber,
  sanitizeGovId
} from '../../core/utils/statutoryIds';
import {
  isValidBirthdate,
  isValidContactNumber,
  isValidEmailAddress
} from '../../domain/hr/EmployeeIdentityEngine';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { SquarePhotoCropperModal } from '../../components/SquarePhotoCropperModal';
import { InstallPwaBanner } from '../../components/InstallPwaBanner';
import { CalleCafeLogo } from '../../components/CalleCafeLogo';

const DEMO_ACCOUNTS = [
  { id: 'CC-001', label: 'Admin' },
  { id: 'CC-002', label: 'HR' },
  { id: 'CC-003', label: 'Finance' },
  { id: 'CC-005', label: 'Manager (Taft)' },
  { id: 'CC-101', label: 'Barista' },
  { id: 'CC-004', label: 'Logistics' },
  { id: 'CC-105', label: 'Statutory Hold' },
  { id: 'CC-108', label: 'New Staff (Activate)' }
];

const ICE_RELATIONS = ['Mother', 'Father', 'Spouse', 'Partner', 'Sibling', 'Guardian', 'Friend', 'Other'];

const SETUP_STEPS = [
  { step: 1, label: 'Security' },
  { step: 2, label: 'Contact' },
  { step: 3, label: '1×1 Photo' },
  { step: 4, label: 'ICE & IDs' }
] as const;

interface RecoveryTarget {
  emp_id: string;
  displayName: string;
  securityQuestion: string;
  usesDemoDefaultAnswer: boolean;
}

export const AuthScreen: React.FC = () => {
  const {
    login,
    verifyDevice,
    completeFirstTimeSetup,
    lookupRecoveryAccount,
    resetPasswordWithSecurityAnswer,
    requestSecurityUnlock
  } = useAuth();
  const [mode, setMode] = useState<'login' | 'setup' | 'device' | 'forgot'>('login');
  const [empId, setEmpId] = useState('CC-001');
  const [password, setPassword] = useState('calle123');
  const [showPassword, setShowPassword] = useState(false);
  const [pendingUser, setPendingUser] = useState<SessionUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // 4-step first-time activation state
  const [setupStep, setSetupStep] = useState<1 | 2 | 3 | 4>(1);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [question, setQuestion] = useState<string>(SECURITY_QUESTIONS[0]);
  const [answer, setAnswer] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [personalEmail, setPersonalEmail] = useState('');
  const [birthdate, setBirthdate] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [rawCropSource, setRawCropSource] = useState<string | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [iceName, setIceName] = useState('');
  const [iceRelation, setIceRelation] = useState('Mother');
  const [icePhone, setIcePhone] = useState('');
  const [sssNumber, setSssNumber] = useState('');
  const [philHealthNumber, setPhilHealthNumber] = useState('');
  const [pagIbigNumber, setPagIbigNumber] = useState('');
  const [tinNumber, setTinNumber] = useState('');
  const [tinNotYetIssued, setTinNotYetIssued] = useState(false);
  const [notYetIssued, setNotYetIssued] = useState(false);

  // Forgot password recovery state
  const [forgotStep, setForgotStep] = useState<'lookup' | 'verify' | 'locked'>('lookup');
  const [forgotEmpId, setForgotEmpId] = useState('');
  const [recoveryTarget, setRecoveryTarget] = useState<RecoveryTarget | null>(null);
  const [recoveryAnswer, setRecoveryAnswer] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');

  const resetSetupFields = () => {
    setSetupStep(1);
    setNewPassword('');
    setConfirmPassword('');
    setQuestion(SECURITY_QUESTIONS[0]);
    setAnswer('');
    setContactNumber('');
    setPersonalEmail('');
    setBirthdate('');
    setPhoto(null);
    setRawCropSource(null);
    setIceName('');
    setIceRelation('Mother');
    setIcePhone('');
    setSssNumber('');
    setPhilHealthNumber('');
    setPagIbigNumber('');
    setTinNumber('');
    setTinNotYetIssued(false);
    setNotYetIssued(false);
  };

  const resetForgotState = (prefillId?: string) => {
    setForgotStep('lookup');
    setForgotEmpId(prefillId ?? empId);
    setRecoveryTarget(null);
    setRecoveryAnswer('');
    setRecoveryPassword('');
    setRecoveryConfirm('');
    setError(null);
    setNotice(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    const res = await login(empId, password);
    setLoading(false);

    if (res.status === 'NEEDS_SETUP') {
      setPendingUser(res.user);
      resetSetupFields();
      setMode('setup');
    } else if (res.status === 'NEEDS_DEVICE_VERIFY') {
      setPendingUser(res.user);
      setAnswer('');
      setMode('device');
    } else if (res.status !== 'OK') {
      setError(res.message);
    }
  };

  const handleDirectImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please upload a valid image file (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be smaller than 5 MB.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setRawCropSource(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const validateAndAdvanceSetup = (targetStep: 1 | 2 | 3 | 4) => {
    setError(null);
    if (targetStep <= setupStep) {
      setSetupStep(targetStep);
      return;
    }
    if (setupStep === 1) {
      if (newPassword.length < 6) return setError('Password must be at least 6 characters.');
      if (newPassword !== confirmPassword) return setError('Passwords do not match.');
      if (!answer.trim()) return setError('Please provide an answer to your security question.');
    }
    if (setupStep === 2) {
      if (!isValidContactNumber(contactNumber)) {
        return setError('Please enter a valid 10–13 digit mobile contact number.');
      }
      if (!isValidEmailAddress(personalEmail)) {
        return setError('Please enter a valid personal email address.');
      }
      if (!isValidBirthdate(birthdate, todayManilaIso())) {
        return setError('Please enter a valid birthdate.');
      }
    }
    if (setupStep === 3) {
      if (!photo) {
        return setError('A cropped 1×1 Company ID portrait is required to proceed.');
      }
    }
    setSetupStep(targetStep);
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUser) return;
    if (setupStep < 4) {
      validateAndAdvanceSetup((setupStep + 1) as 2 | 3 | 4);
      return;
    }

    if (!photo) return setError('A 1×1 Company ID portrait is required.');
    if (newPassword.length < 6) return setError('Password must be at least 6 characters.');
    if (newPassword !== confirmPassword) return setError('Passwords do not match.');
    if (!answer.trim()) return setError('Please provide an answer to your security question.');
    if (!isValidContactNumber(contactNumber)) return setError('Please enter a valid mobile contact number.');
    if (!isValidEmailAddress(personalEmail)) return setError('Please enter a valid personal email address.');
    if (!isValidBirthdate(birthdate, todayManilaIso())) return setError('Please enter a valid birthdate.');
    if (!iceName.trim()) return setError('Emergency contact full name is required.');
    if (!isValidContactNumber(icePhone)) return setError('Please enter a valid emergency contact phone number.');

    const cleanSss = notYetIssued ? null : sanitizeGovId(sssNumber);
    const cleanPhil = notYetIssued ? null : sanitizeGovId(philHealthNumber);
    const cleanPag = notYetIssued ? null : sanitizeGovId(pagIbigNumber);
    const cleanTin = notYetIssued || tinNotYetIssued ? null : sanitizeGovId(tinNumber);

    if (!notYetIssued) {
      if (!isValidSssNumber(cleanSss)) {
        return setError('SSS No. must be a valid 10-digit number (XX-XXXXXXX-X), or check "Not Yet Issued (30-Day Grace)".');
      }
      if (!isValidPhilHealthNumber(cleanPhil)) {
        return setError('PhilHealth No. must be a valid 12-digit number (XX-XXXXXXXXX-X), or check "Not Yet Issued (30-Day Grace)".');
      }
      if (!isValidPagIbigNumber(cleanPag)) {
        return setError('Pag-IBIG / HDMF No. must be a valid 12-digit number (XXXX-XXXX-XXXX), or check "Not Yet Issued (30-Day Grace)".');
      }
      if (!tinNotYetIssued && !isValidTinNumber(cleanTin)) {
        return setError('TIN must be a valid 9- or 12-digit BIR number (XXX-XXX-XXX or XXX-XXX-XXX-XXX), or check "TIN Not Yet Issued (Pending BIR)".');
      }
    }

    setError(null);
    setLoading(true);
    try {
      await completeFirstTimeSetup(
        pendingUser.emp_id,
        newPassword,
        question,
        answer.trim(),
        photo,
        {
          contact_number: contactNumber.trim(),
          personal_email: personalEmail.trim(),
          birthdate,
          emergency_contact_name: iceName.trim(),
          emergency_contact_relation: iceRelation,
          emergency_contact_phone: icePhone.trim(),
          sss_number: cleanSss,
          philhealth_number: cleanPhil,
          pagibig_number: cleanPag,
          tin_number: cleanTin
        }
      );
      await Swal.fire({
        icon: 'success',
        title: 'Account Activated',
        text: notYetIssued
          ? 'Your encrypted profile and 1×1 Company ID are active. Submit at least 2 valid government IDs (SSS, PhilHealth, Pag-IBIG, or TIN) within 30 days of your hire date to keep time-clock access active.'
          : tinNotYetIssued
          ? 'Your encrypted profile, core government IDs, and 1×1 Company ID are active. Remember to add your BIR TIN in the Staff Portal once issued.'
          : 'Your encrypted profile, emergency contact, government IDs (including TIN), and 1×1 Company ID are now active.',
        confirmButtonColor: '#1C0F0A'
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete activation.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeviceVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUser) return;
    const res = await verifyDevice(pendingUser.emp_id, answer);
    if (!res.ok) {
      setError(res.message ?? 'Verification failed.');
      setMode('login');
    }
  };

  const handleForgotLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    const res = await lookupRecoveryAccount(forgotEmpId);
    setLoading(false);

    if (res.status === 'NEEDS_SETUP') {
      setPendingUser(res.user);
      resetSetupFields();
      setNotice('This Employee ID has not been activated yet. Complete your activation below.');
      setMode('setup');
      return;
    }
    if (res.status === 'LOCKED') {
      setRecoveryTarget({ emp_id: res.emp_id, displayName: res.emp_id, securityQuestion: '', usesDemoDefaultAnswer: false });
      setError(res.message);
      setForgotStep('locked');
      return;
    }
    if (res.status === 'INVALID') {
      setError(res.message);
      return;
    }
    setRecoveryTarget({
      emp_id: res.emp_id,
      displayName: res.displayName,
      securityQuestion: res.securityQuestion,
      usesDemoDefaultAnswer: res.usesDemoDefaultAnswer
    });
    setRecoveryAnswer('');
    setRecoveryPassword('');
    setRecoveryConfirm('');
    setForgotStep('verify');
  };

  const handleForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryTarget) return;
    if (recoveryPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setError('New passwords do not match.');
      return;
    }
    setError(null);
    setLoading(true);
    const res = await resetPasswordWithSecurityAnswer(recoveryTarget.emp_id, recoveryAnswer, recoveryPassword);
    setLoading(false);

    if (!res.ok) {
      setError(res.message ?? 'Could not reset password.');
      if (res.locked) setForgotStep('locked');
      return;
    }

    await Swal.fire({
      icon: 'success',
      title: 'Password Updated',
      text: `You can now sign in to ${recoveryTarget.emp_id} with your new password.`,
      confirmButtonColor: '#1C0F0A'
    });
    setEmpId(recoveryTarget.emp_id);
    setPassword('');
    resetForgotState(recoveryTarget.emp_id);
    setMode('login');
  };

  const handleRequestUnlock = async () => {
    if (!recoveryTarget) return;
    setLoading(true);
    const res = await requestSecurityUnlock(recoveryTarget.emp_id);
    setLoading(false);
    if (res.ok) {
      setError(null);
      setNotice(res.message);
    } else {
      setError(res.message);
    }
  };

  return (
    <div className="relative min-h-dvh bg-canvasLight flex flex-col overflow-x-hidden">
      {/* Seamless Full-Bleed Espresso-to-Cream Blended Backdrop (Original Banner Palette) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[400px] sm:h-[490px] overflow-hidden bg-[linear-gradient(180deg,#1C0F0A_0%,#1C0F0A_42%,#2E1910_62%,rgba(74,42,26,0.30)_80%,rgba(245,236,224,0.65)_92%,#FAF8F5_100%)]"
      >
        <div className="absolute -top-24 -right-24 h-96 w-96 rounded-full bg-caramel/20 blur-3xl" />
        <div className="absolute top-12 -left-20 h-72 w-72 rounded-full bg-roast/70 blur-3xl" />
        <div className="absolute top-16 left-1/2 -translate-x-1/2 h-56 w-[30rem] max-w-none rounded-full bg-caramel/15 blur-3xl" />
      </div>

      {/* Compact Brand Header */}
      <header className="relative z-10 w-full text-latte safe-pt">
        <div className="mx-auto max-w-3xl px-5 pt-4 pb-5 sm:pt-8 sm:pb-7 text-center flex flex-col items-center">
          <CalleCafeLogo variant="hero" tone="light" compact />
          <h1
            className="mt-2.5 sm:mt-4 max-w-xl font-heading text-[1.18rem] sm:text-[1.9rem] lg:text-[2.15rem] font-black leading-[1.16] tracking-tight text-latte"
            style={{ textWrap: 'balance' }}
          >
            Crafted for every branch, brewed on precision.
          </h1>
        </div>
      </header>

      {/* Blended Warm-White Auth Card & Integrated Brand Footer */}
      <main className="relative z-10 flex-1 w-full flex flex-col items-center px-4 sm:px-6 safe-pb">
        <div className="w-full max-w-[440px] sm:max-w-[464px]">
          <div className="bg-[#FFFEFC]/95 backdrop-blur-md rounded-3xl border border-caramel/20 ring-1 ring-white/80 shadow-[0_22px_54px_-12px_rgba(28,15,10,0.20),0_4px_18px_rgba(198,124,78,0.10)] p-5 sm:p-7">
            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-3 sm:space-y-4">
                <div>
                  <h2 className="font-heading text-xl sm:text-2xl font-black text-espresso tracking-tight">Welcome back</h2>
                  <p className="mt-0.5 text-xs sm:text-sm text-roast/70 leading-snug">
                    Sign in with your Calle Cafe Employee ID. Newly onboarded staff can enter their Employee ID to activate their account.
                  </p>
                </div>

                {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-2.5 text-sm text-red-800">{error}</div>}

                <div>
                  <label htmlFor="emp-id" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1">Employee ID</label>
                  <input
                    id="emp-id"
                    value={empId}
                    onChange={(e) => setEmpId(e.target.value)}
                    autoComplete="username"
                    className="input-field"
                    placeholder="e.g. CC-001"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1">Password</label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      className="input-field pr-11"
                      placeholder="Enter password (leave blank if first time)"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-xl text-roast/55 hover:text-espresso hover:bg-latte/60 transition-colors"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button type="submit" disabled={loading} className="btn-primary w-full min-h-[48px] text-[15px]">
                  <Lock className="h-4 w-4" /> {loading ? 'Signing in...' : 'Sign In'}
                </button>

                <div className="flex items-center justify-between text-xs pt-0.5">
                  <button
                    type="button"
                    onClick={() => { resetForgotState(); setMode('forgot'); }}
                    className="text-caramel font-semibold hover:underline py-1"
                  >
                    Forgot password?
                  </button>
                  {ENV.IS_DEMO_MODE && <span className="text-stone-400">Demo pass: calle123</span>}
                </div>

                {ENV.IS_DEMO_MODE && (
                  <div className="pt-3.5 border-t border-stone-200/80">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60 mb-2">Quick Demo Role Switch</p>
                    <div className="flex flex-wrap gap-1.5">
                      {DEMO_ACCOUNTS.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            setEmpId(a.id);
                            setPassword(a.id === 'CC-108' ? '' : 'calle123');
                            setError(null);
                          }}
                          className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                            a.id === 'CC-108'
                              ? 'bg-caramel/15 text-caramel hover:bg-caramel hover:text-white border border-caramel/30'
                              : a.id === 'CC-105'
                              ? 'bg-red-50 text-red-700 hover:bg-red-600 hover:text-white border border-red-200'
                              : 'bg-latte/80 hover:bg-caramel hover:text-white text-espresso'
                          }`}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            )}

            {mode === 'setup' && pendingUser && (
              <form onSubmit={handleSetup} className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-caramel">
                    <ShieldCheck className="h-5 w-5" />
                    <span className="text-xs font-bold uppercase tracking-wider">Account Activation</span>
                  </div>
                  <span className="text-xs font-semibold text-roast/65 tabular-nums">
                    Step {setupStep} of 4
                  </span>
                </div>

                <div>
                  <h2 className="font-heading text-xl font-black text-espresso">Welcome, {pendingUser.displayName}</h2>
                  <p className="mt-0.5 text-xs text-roast/70">
                    Complete your encrypted profile and 1×1 portrait to activate <strong>{pendingUser.emp_id}</strong> and issue your Company ID.
                  </p>
                </div>

                {/* Compact 4-Step Progress Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {SETUP_STEPS.map((item) => {
                    const active = item.step === setupStep;
                    const done = item.step < setupStep;
                    return (
                      <button
                        key={item.step}
                        type="button"
                        onClick={() => {
                          if (item.step < setupStep) setSetupStep(item.step);
                        }}
                        disabled={item.step > setupStep}
                        className={`rounded-xl px-2 py-1.5 text-left border transition-colors ${
                          active
                            ? 'border-espresso bg-espresso text-latte'
                            : done
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800 cursor-pointer'
                            : 'border-stone-200 bg-stone-50 text-roast/50 cursor-default'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-bold">
                          <span>0{item.step}</span>
                          {done && <Check className="h-3 w-3" />}
                        </div>
                        <p className="text-[11px] font-semibold truncate">{item.label}</p>
                      </button>
                    );
                  })}
                </div>

                {notice && <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">{notice}</div>}
                {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-red-800">{error}</div>}

                {/* Step 1: Security */}
                {setupStep === 1 && (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <label htmlFor="setup-pass" className="block text-xs font-semibold uppercase tracking-wider text-roast">Create Password *</label>
                      <input
                        id="setup-pass"
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password (min 6 chars)"
                        className="input-field"
                        required
                      />
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm new password"
                        className="input-field"
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <label htmlFor="setup-question" className="block text-xs font-semibold uppercase tracking-wider text-roast">Security Question *</label>
                      <select id="setup-question" value={question} onChange={(e) => setQuestion(e.target.value)} className="input-field">
                        {SECURITY_QUESTIONS.map((q) => <option key={q} value={q}>{q}</option>)}
                      </select>
                      <input
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                        placeholder="Your security answer"
                        className="input-field"
                        required
                      />
                    </div>
                  </div>
                )}

                {/* Step 2: Encrypted Contact, Email & Birthdate */}
                {setupStep === 2 && (
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="setup-contact" className="text-xs font-semibold uppercase tracking-wider text-roast">
                          Mobile Contact Number *
                        </label>
                        <span className="text-[11px] font-semibold text-emerald-700">Encrypted at rest</span>
                      </div>
                      <input
                        id="setup-contact"
                        type="tel"
                        value={contactNumber}
                        onChange={(e) => setContactNumber(e.target.value)}
                        placeholder="e.g. +63 917 555 0199"
                        className="input-field tabular-nums"
                        required
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="setup-email" className="text-xs font-semibold uppercase tracking-wider text-roast">
                          Personal Email *
                        </label>
                        <span className="text-[11px] font-semibold text-emerald-700">Encrypted at rest</span>
                      </div>
                      <input
                        id="setup-email"
                        type="email"
                        value={personalEmail}
                        onChange={(e) => setPersonalEmail(e.target.value)}
                        placeholder="e.g. juan.delacruz@email.com"
                        className="input-field"
                        required
                      />
                    </div>

                    <div>
                      <label htmlFor="setup-birthdate" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1">
                        Birthdate *
                      </label>
                      <input
                        id="setup-birthdate"
                        type="date"
                        value={birthdate}
                        onChange={(e) => setBirthdate(e.target.value)}
                        max={todayManilaIso()}
                        className="input-field tabular-nums"
                        required
                      />
                      <p className="mt-1 text-[11px] text-roast/60">
                        Only your birthday month & day are celebrated on the monthly staff birthday board — your birth year stays private.
                      </p>
                    </div>
                  </div>
                )}

                {/* Step 3: Required 1x1 Company ID Portrait */}
                {setupStep === 3 && (
                  <div className="space-y-3">
                    <div className="rounded-2xl border border-stone-200 bg-latte/40 p-4 text-center">
                      {photo ? (
                        <div className="space-y-3">
                          <img
                            src={photo}
                            alt="1x1 Company ID preview"
                            className="mx-auto h-36 w-36 rounded-2xl object-cover border-2 border-espresso shadow-md aspect-square"
                          />
                          <div>
                            <p className="text-xs font-bold text-emerald-700">1×1 Company ID Portrait Ready</p>
                            <p className="text-[11px] text-roast/65 mt-0.5">
                              Used on your official Calle Cafe Company ID and branch kiosk verification.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPhoto(null)}
                            className="text-xs font-semibold text-red-600 hover:underline"
                          >
                            Remove & Choose Another
                          </button>
                        </div>
                      ) : (
                        <div className="py-4 space-y-2">
                          <div className="mx-auto h-24 w-24 rounded-2xl border-2 border-dashed border-stone-300 bg-white flex flex-col items-center justify-center text-roast/45">
                            <Camera className="h-6 w-6 mb-1" />
                            <span className="text-[10px] font-bold uppercase tracking-wider">1×1 Required</span>
                          </div>
                          <p className="text-xs font-semibold text-espresso">Upload or Capture a 1×1 Portrait</p>
                          <p className="text-[11px] text-roast/65 max-w-xs mx-auto">
                            Required before your Company ID can be issued. You will frame it cleanly into a 1×1 square.
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setCamOpen(true)} className="btn-ghost w-full text-xs whitespace-nowrap">
                        <Camera className="h-4 w-4" /> Take Photo
                      </button>
                      <label className="btn-ghost w-full cursor-pointer text-xs whitespace-nowrap">
                        <Upload className="h-4 w-4" /> Upload Image
                        <input type="file" accept="image/*" onChange={handleDirectImageUpload} className="sr-only" />
                      </label>
                    </div>
                  </div>
                )}

                {/* Step 4: Emergency Contact (ICE) + Statutory IDs */}
                {setupStep === 4 && (
                  <div className="space-y-4">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold uppercase tracking-wider text-roast">
                          In Case of Emergency (ICE) *
                        </label>
                        <span className="text-[11px] text-roast/60">Shown on ID Back</span>
                      </div>
                      <input
                        value={iceName}
                        onChange={(e) => setIceName(e.target.value)}
                        placeholder="Emergency contact full name *"
                        className="input-field"
                        required
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          aria-label="Emergency contact relationship"
                          value={iceRelation}
                          onChange={(e) => setIceRelation(e.target.value)}
                          className="input-field"
                        >
                          {ICE_RELATIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <input
                          type="tel"
                          value={icePhone}
                          onChange={(e) => setIcePhone(e.target.value)}
                          placeholder="ICE Phone (Encrypted) *"
                          className="input-field tabular-nums"
                          required
                        />
                      </div>
                    </div>

                    <div className="border-t border-stone-200 pt-3.5 space-y-2.5">
                      <label className="block text-xs font-semibold uppercase tracking-wider text-roast">
                        Government Statutory IDs
                      </label>

                      <label className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={notYetIssued}
                          onChange={(e) => setNotYetIssued(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-caramel"
                        />
                        <span className="text-xs text-amber-950 leading-snug">
                          <strong>Not Yet Issued (First-Time Hire — 30-Day Grace)</strong>
                          <span className="block text-[11px] text-amber-900/80 mt-0.5">
                            If still incomplete after 30 days, your account enters Statutory Hold and time-clock punching is paused until submitted.
                          </span>
                        </span>
                      </label>

                      {!notYetIssued ? (
                        <div className="space-y-2">
                          <input
                            value={sssNumber}
                            onChange={(e) => setSssNumber(formatSssInput(e.target.value))}
                            placeholder="SSS No. * (10 digits · e.g. 34-1234567-8)"
                            className="input-field font-mono text-xs tabular-nums"
                          />
                          <input
                            value={philHealthNumber}
                            onChange={(e) => setPhilHealthNumber(formatPhilHealthInput(e.target.value))}
                            placeholder="PhilHealth No. * (12 digits · e.g. 12-123456789-0)"
                            className="input-field font-mono text-xs tabular-nums"
                          />
                          <input
                            value={pagIbigNumber}
                            onChange={(e) => setPagIbigNumber(formatPagIbigInput(e.target.value))}
                            placeholder="Pag-IBIG / HDMF No. * (12 digits · e.g. 1234-5678-9012)"
                            className="input-field font-mono text-xs tabular-nums"
                          />
                          <div className="pt-1 space-y-1.5">
                            <input
                              value={tinNumber}
                              onChange={(e) => setTinNumber(formatTinInput(e.target.value))}
                              disabled={tinNotYetIssued}
                              placeholder="TIN * (9 or 12 digits · e.g. 123-456-789-000)"
                              className="input-field font-mono text-xs tabular-nums disabled:opacity-50"
                            />
                            <label className="flex items-center gap-2 text-[11px] text-roast/75 cursor-pointer select-none px-1">
                              <input
                                type="checkbox"
                                checked={tinNotYetIssued}
                                onChange={(e) => {
                                  setTinNotYetIssued(e.target.checked);
                                  if (e.target.checked) setTinNumber('');
                                }}
                                className="h-3.5 w-3.5 accent-caramel"
                              />
                              <span>
                                <strong>TIN Not Yet Issued (Pending BIR)</strong> — TIN does not block time-clock punching
                              </span>
                            </label>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-[11px] text-roast/75">
                          <AlertTriangle className="h-3.5 w-3.5 text-caramel shrink-0 mt-0.5" />
                          <span>
                            You can submit your SSS, PhilHealth, and Pag-IBIG numbers anytime in your Staff Portal before the 30-day deadline.
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  {setupStep > 1 ? (
                    <button
                      type="button"
                      onClick={() => { setError(null); setSetupStep((setupStep - 1) as 1 | 2 | 3); }}
                      className="btn-ghost whitespace-nowrap shrink-0"
                    >
                      <ArrowLeft className="h-4 w-4" /> Back
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setError(null); setNotice(null); setPendingUser(null); setMode('login'); }}
                      className="btn-ghost whitespace-nowrap shrink-0"
                    >
                      <ArrowLeft className="h-4 w-4" /> Cancel
                    </button>
                  )}

                  {setupStep < 4 ? (
                    <button
                      type="button"
                      onClick={() => validateAndAdvanceSetup((setupStep + 1) as 2 | 3 | 4)}
                      className="btn-primary flex-1"
                    >
                      Continue <ArrowRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <button type="submit" disabled={loading} className="btn-primary flex-1">
                      {loading ? 'Activating Account…' : 'Activate Account & Issue ID'}
                    </button>
                  )}
                </div>
              </form>
            )}

            {mode === 'device' && pendingUser && (
              <form onSubmit={handleDeviceVerify} className="space-y-4">
                <div className="flex items-center gap-2 text-caramel">
                  <KeyRound className="h-5 w-5" />
                  <span className="text-xs font-bold uppercase tracking-wider">New Device Detected</span>
                </div>
                <h2 className="font-heading text-xl font-black text-espresso">Verify Identity</h2>
                <p className="text-sm text-roast/75">{pendingUser.security_question ?? SECURITY_QUESTIONS[0]}</p>
                <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your security answer (wrong locks account)" className="input-field" required />
                <button type="submit" className="btn-primary w-full">Verify & Trust Device</button>
                <button type="button" onClick={() => setMode('login')} className="btn-ghost w-full">Back to Login</button>
              </form>
            )}

            {mode === 'forgot' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-caramel">
                  <KeyRound className="h-5 w-5" />
                  <span className="text-xs font-bold uppercase tracking-wider">Account Recovery</span>
                </div>

                {forgotStep === 'lookup' && (
                  <form onSubmit={handleForgotLookup} className="space-y-4">
                    <div>
                      <h2 className="font-heading text-xl font-black text-espresso">Forgot Password</h2>
                      <p className="mt-1 text-sm text-roast/75">
                        Enter your Employee ID to answer your registered security question and reset your password.
                      </p>
                    </div>
                    {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">{error}</div>}
                    <div>
                      <label htmlFor="forgot-emp-id" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1.5">Employee ID</label>
                      <input
                        id="forgot-emp-id"
                        value={forgotEmpId}
                        onChange={(e) => setForgotEmpId(e.target.value)}
                        className="input-field"
                        placeholder="e.g. CC-101"
                        required
                      />
                    </div>
                    <button type="submit" disabled={loading} className="btn-primary w-full">
                      {loading ? 'Checking...' : 'Find Account'}
                    </button>
                  </form>
                )}

                {forgotStep === 'verify' && recoveryTarget && (
                  <form onSubmit={handleForgotReset} className="space-y-4">
                    <div>
                      <h2 className="font-heading text-xl font-black text-espresso">Reset Password</h2>
                      <p className="mt-1 text-xs text-roast/70">
                        Account: <strong>{recoveryTarget.emp_id}</strong> ({recoveryTarget.displayName})
                      </p>
                    </div>
                    {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">{error}</div>}

                    <div className="rounded-2xl bg-latte/60 border border-stone-200/80 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">Security Question</p>
                      <p className="mt-1 text-sm font-semibold text-espresso">{recoveryTarget.securityQuestion}</p>
                    </div>

                    <div>
                      <label htmlFor="recovery-answer" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1.5">Your Answer</label>
                      <input
                        id="recovery-answer"
                        value={recoveryAnswer}
                        onChange={(e) => setRecoveryAnswer(e.target.value)}
                        placeholder="Enter your registered answer"
                        className="input-field"
                        required
                      />
                      {ENV.IS_DEMO_MODE && recoveryTarget.usesDemoDefaultAnswer && (
                        <p className="mt-1 text-[11px] text-stone-400">Demo default answer: espresso</p>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <label htmlFor="recovery-pass" className="block text-xs font-semibold uppercase tracking-wider text-roast">New Password</label>
                      <input
                        id="recovery-pass"
                        type="password"
                        value={recoveryPassword}
                        onChange={(e) => setRecoveryPassword(e.target.value)}
                        placeholder="New password (min 6 chars)"
                        className="input-field"
                        required
                      />
                      <input
                        type="password"
                        value={recoveryConfirm}
                        onChange={(e) => setRecoveryConfirm(e.target.value)}
                        placeholder="Confirm new password"
                        className="input-field"
                        required
                      />
                    </div>

                    <button type="submit" disabled={loading} className="btn-primary w-full">
                      {loading ? 'Verifying...' : 'Verify & Reset Password'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setError(null); setForgotStep('lookup'); }}
                      className="btn-ghost w-full"
                    >
                      Try Another ID
                    </button>
                  </form>
                )}

                {forgotStep === 'locked' && recoveryTarget && (
                  <div className="space-y-4">
                    <h2 className="font-heading text-xl font-black text-espresso">Account Locked</h2>
                    {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">{error}</div>}
                    {notice && <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
                    {!notice && (
                      <button type="button" disabled={loading} onClick={handleRequestUnlock} className="btn-caramel w-full">
                        {loading ? 'Submitting...' : 'Request HR Unlock'}
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => { setError(null); setNotice(null); setMode('login'); }}
                  className="btn-ghost w-full"
                >
                  <ArrowLeft className="h-4 w-4" /> Back to Login
                </button>
              </div>
            )}
          </div>

          <div className="mt-3.5">
            <InstallPwaBanner compact />
          </div>
        </div>

        {/* Integrated Brand Overview & Regional Coverage Footer */}
        <footer className="mt-5 sm:mt-7 w-full max-w-xl px-2 pb-6 text-center">
          <p className="text-xs sm:text-[13px] text-roast/70 leading-relaxed">
            Unified workforce scheduling, DOLE-protected regional payroll, digital Company IDs, and executive branch visibility across every Calle Cafe site.
          </p>
          <div className="mx-auto my-3 h-px w-12 bg-stone-300/80" aria-hidden="true" />
          <p className="text-[11px] sm:text-xs font-medium tracking-wide text-roast/55">
            <span>All Branches · NCR · Cavite · Rizal · Baguio</span>
            {ENV.IS_DEMO_MODE && (
              <>
                <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                <span className="font-semibold text-caramel">Demo Mode</span>
              </>
            )}
          </p>
        </footer>
      </main>

      <CameraCaptureModal
        open={camOpen}
        title="Capture 1×1 Company ID Photo"
        onCapture={(d) => {
          setCamOpen(false);
          setRawCropSource(d);
        }}
        onClose={() => setCamOpen(false)}
      />

      <SquarePhotoCropperModal
        open={Boolean(rawCropSource)}
        sourceDataUrl={rawCropSource}
        title="Frame Your 1×1 Company ID Photo"
        onCancel={() => setRawCropSource(null)}
        onConfirm={(cropped) => {
          setPhoto(cropped);
          setRawCropSource(null);
          setError(null);
        }}
      />
    </div>
  );
};
