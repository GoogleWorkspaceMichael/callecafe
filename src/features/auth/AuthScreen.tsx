import React, { useState } from 'react';
import { ArrowLeft, Camera, KeyRound, Lock, ShieldCheck, Upload } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth, type SessionUser } from '../../context/AuthContext';
import { SECURITY_QUESTIONS } from '../../config/constants';
import { ENV } from '../../config/env';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { InstallPwaBanner } from '../../components/InstallPwaBanner';
import { CalleCafeLogo } from '../../components/CalleCafeLogo';

const DEMO_ACCOUNTS = [
  { id: 'CC-001', label: 'Admin' },
  { id: 'CC-002', label: 'HR' },
  { id: 'CC-003', label: 'Finance' },
  { id: 'CC-005', label: 'Manager (Taft)' },
  { id: 'CC-101', label: 'Barista' },
  { id: 'CC-004', label: 'Logistics' },
  { id: 'CC-108', label: 'New Staff (No Pass)' }
];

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
  const [pendingUser, setPendingUser] = useState<SessionUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Setup & verify state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [question, setQuestion] = useState<string>(SECURITY_QUESTIONS[0]);
  const [answer, setAnswer] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [camOpen, setCamOpen] = useState(false);

  // Forgot password recovery state
  const [forgotStep, setForgotStep] = useState<'lookup' | 'verify' | 'locked'>('lookup');
  const [forgotEmpId, setForgotEmpId] = useState('');
  const [recoveryTarget, setRecoveryTarget] = useState<RecoveryTarget | null>(null);
  const [recoveryAnswer, setRecoveryAnswer] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');

  const resetSetupFields = () => {
    setNewPassword('');
    setConfirmPassword('');
    setQuestion(SECURITY_QUESTIONS[0]);
    setAnswer('');
    setPhoto(null);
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
      if (typeof reader.result === 'string') setPhoto(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUser) return;
    if (!photo) return setError('Please take or upload your master reference photo first.');
    if (newPassword.length < 6) return setError('Password must be at least 6 characters.');
    if (newPassword !== confirmPassword) return setError('Passwords do not match.');
    if (!answer.trim()) return setError('Please provide an answer to your security question.');
    setError(null);
    setLoading(true);
    try {
      await completeFirstTimeSetup(pendingUser.emp_id, newPassword, question, answer.trim(), photo);
      await Swal.fire({ icon: 'success', title: 'Setup Complete', text: 'Your password, security question, and reference photo are saved.', confirmButtonColor: '#1C0F0A' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete setup.');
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
      setNotice('This Employee ID has no registered password yet. Complete your first-time setup below.');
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
    <div className="min-h-screen bg-canvasLight flex flex-col lg:flex-row">
      {/* Left Brand Showcase */}
      <div className="relative lg:w-[48%] bg-espresso text-latte p-8 lg:p-14 flex flex-col justify-between overflow-hidden safe-pt">
        <div className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-caramel/20 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 left-0 h-72 w-72 rounded-full bg-roast/70 blur-2xl" />

        <div className="relative flex justify-center sm:justify-start">
          <CalleCafeLogo variant="hero" tone="light" className="sm:items-start sm:text-left" />
        </div>

        <div className="relative my-8 lg:my-0 max-w-md">
          <h1 className="font-heading text-4xl lg:text-5xl font-black leading-[1.08] tracking-tight" style={{ textWrap: 'balance' }}>
            Crafted for every branch, brewed on precision.
          </h1>
          <p className="mt-4 text-sm lg:text-base text-latte/75 leading-relaxed">
            Unified workforce scheduling, DOLE-protected regional payroll, multi-auth approvals, and supply-chain operations across all Calle Cafe branches.
          </p>
        </div>

        <div className="relative flex items-center justify-between text-xs text-latte/55">
          <span>All Branches · NCR · Cavite · Rizal · Baguio</span>
          {ENV.IS_DEMO_MODE && <span>Demo Mode</span>}
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-12 safe-pb">
        <div className="w-full max-w-md">
          <div className="coffee-card p-6 lg:p-8">
            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <h2 className="font-heading text-2xl font-black text-espresso">Welcome back</h2>
                  <p className="mt-1 text-sm text-roast/70">
                    Sign in with your Calle Cafe Employee ID. New staff without a registered password can enter any password to start setup.
                  </p>
                </div>

                {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">{error}</div>}

                <div>
                  <label htmlFor="emp-id" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1.5">Employee ID</label>
                  <input id="emp-id" value={empId} onChange={(e) => setEmpId(e.target.value)} className="input-field" placeholder="e.g. CC-001" required />
                </div>

                <div>
                  <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1.5">Password</label>
                  <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-field" placeholder="Enter password (or any text if first time)" />
                </div>

                <button type="submit" disabled={loading} className="btn-primary w-full">
                  <Lock className="h-4 w-4" /> {loading ? 'Signing in...' : 'Sign In'}
                </button>

                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => { resetForgotState(); setMode('forgot'); }}
                    className="text-caramel font-semibold hover:underline"
                  >
                    Forgot password?
                  </button>
                  {ENV.IS_DEMO_MODE && <span className="text-stone-400">Default demo pass: calle123</span>}
                </div>

                {ENV.IS_DEMO_MODE && (
                  <div className="pt-4 border-t border-stone-200/80">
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
                <div className="flex items-center gap-2 text-caramel">
                  <ShieldCheck className="h-5 w-5" />
                  <span className="text-xs font-bold uppercase tracking-wider">First-Time Account Setup</span>
                </div>
                <div>
                  <h2 className="font-heading text-xl font-black text-espresso">Welcome, {pendingUser.displayName}</h2>
                  <p className="mt-1 text-xs text-roast/70">
                    Register a password, choose a security question, and upload or capture your reference photo for {pendingUser.emp_id}.
                  </p>
                </div>

                {notice && <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">{notice}</div>}
                {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">{error}</div>}

                {/* Reference photo preview + Take/Upload options */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-roast">Reference Photo</label>
                  {photo && (
                    <div className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-latte/40 p-2.5">
                      <img src={photo} alt="Reference preview" className="h-14 w-14 rounded-xl object-cover border border-stone-200" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-espresso">Photo ready</p>
                        <p className="text-[11px] text-roast/60">Used for branch kiosk verification</p>
                      </div>
                      <button type="button" onClick={() => setPhoto(null)} className="text-xs font-semibold text-red-600 hover:underline px-2">
                        Remove
                      </button>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setCamOpen(true)} className="btn-ghost w-full text-xs">
                      <Camera className="h-4 w-4" /> Take Photo
                    </button>
                    <label className="btn-ghost w-full cursor-pointer text-xs">
                      <Upload className="h-4 w-4" /> Upload Image
                      <input type="file" accept="image/*" onChange={handleDirectImageUpload} className="sr-only" />
                    </label>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <label htmlFor="setup-pass" className="block text-xs font-semibold uppercase tracking-wider text-roast">Create Password</label>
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

                <div className="space-y-2.5">
                  <label htmlFor="setup-question" className="block text-xs font-semibold uppercase tracking-wider text-roast">Security Question</label>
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

                <button type="submit" disabled={loading} className="btn-primary w-full">
                  {loading ? 'Saving Setup...' : 'Complete Account Setup'}
                </button>
                <button
                  type="button"
                  onClick={() => { setError(null); setNotice(null); setPendingUser(null); setMode('login'); }}
                  className="btn-ghost w-full"
                >
                  <ArrowLeft className="h-4 w-4" /> Back to Login
                </button>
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

          <div className="mt-4">
            <InstallPwaBanner compact />
          </div>
        </div>
      </div>

      <CameraCaptureModal
        open={camOpen}
        title="Master Reference Photo"
        onCapture={(d) => { setPhoto(d); setCamOpen(false); }}
        onClose={() => setCamOpen(false)}
      />
    </div>
  );
};
