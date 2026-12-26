import React, { useState } from 'react';
import { Camera, Coffee, KeyRound, Lock, ShieldCheck, Tablet } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth, type SessionUser } from '../../context/AuthContext';
import { SECURITY_QUESTIONS } from '../../config/constants';
import { ENV } from '../../config/env';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { InstallPwaBanner } from '../../components/InstallPwaBanner';

const DEMO_ACCOUNTS = [
  { id: 'CC-001', label: 'Admin' },
  { id: 'CC-002', label: 'HR' },
  { id: 'CC-003', label: 'Finance' },
  { id: 'CC-005', label: 'Manager (Taft)' },
  { id: 'CC-101', label: 'Barista' },
  { id: 'CC-004', label: 'Logistics' }
];

export const AuthScreen: React.FC<{ onOpenKiosk: () => void }> = ({ onOpenKiosk }) => {
  const { login, verifyDevice, completeFirstTimeSetup } = useAuth();
  const [mode, setMode] = useState<'login' | 'setup' | 'device' | 'forgot'>('login');
  const [empId, setEmpId] = useState('CC-001');
  const [password, setPassword] = useState('calle123');
  const [pendingUser, setPendingUser] = useState<SessionUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Setup & verify state
  const [newPassword, setNewPassword] = useState('');
  const [question, setQuestion] = useState<string>(SECURITY_QUESTIONS[0]);
  const [answer, setAnswer] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [camOpen, setCamOpen] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await login(empId, password);
    setLoading(false);

    if (res.status === 'NEEDS_SETUP') {
      setPendingUser(res.user);
      setMode('setup');
    } else if (res.status === 'NEEDS_DEVICE_VERIFY') {
      setPendingUser(res.user);
      setMode('device');
    } else if (res.status !== 'OK') {
      setError(res.message);
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUser) return;
    if (!photo) return setError('Please capture your master reference photo first.');
    if (newPassword.length < 6) return setError('Password must be at least 6 characters.');
    setError(null);
    await completeFirstTimeSetup(pendingUser.emp_id, newPassword, question, answer, photo);
    await Swal.fire({ icon: 'success', title: 'Setup Complete', text: 'Your Calle Cafe account is now secured.', confirmButtonColor: '#1C0F0A' });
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

  return (
    <div className="min-h-screen bg-canvasLight flex flex-col lg:flex-row">
      {/* Left Brand Showcase */}
      <div className="relative lg:w-[48%] bg-espresso text-latte p-8 lg:p-14 flex flex-col justify-between overflow-hidden safe-pt">
        <div className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-caramel/20 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 left-0 h-72 w-72 rounded-full bg-roast/70 blur-2xl" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-caramel/20 border border-caramel/40 text-caramel">
            <Coffee className="h-6 w-6" />
          </div>
          <div>
            <p className="font-heading text-2xl font-black tracking-tight leading-none">Calle Cafe</p>
            <p className="mt-1 text-[11px] font-semibold tracking-[0.3em] text-caramel">BY DON GABRIEL</p>
          </div>
        </div>

        <div className="relative my-10 lg:my-0 max-w-md">
          <span className="inline-flex items-center gap-2 rounded-full bg-roast/90 border border-caramel/30 px-3.5 py-1.5 text-xs font-semibold text-caramel">
            V7.0 · Pure TypeScript ERP
          </span>
          <h1 className="mt-5 font-heading text-4xl lg:text-5xl font-black leading-[1.08] tracking-tight">
            Crafted for every branch, brewed on precision.
          </h1>
          <p className="mt-4 text-sm lg:text-base text-latte/75 leading-relaxed">
            Unified workforce scheduling, DOLE-protected regional payroll, multi-auth approvals, and supply-chain operations across all 10 Calle Cafe branches.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <button type="button" onClick={onOpenKiosk} className="btn-caramel">
              <Tablet className="h-4 w-4" /> Launch Store Kiosk
            </button>
          </div>
        </div>

        <div className="relative flex items-center justify-between text-xs text-latte/55">
          <span>10 Branches · NCR · Cavite · Rizal · Baguio</span>
          <span>{ENV.IS_DEMO_MODE ? 'Demo Mode Active' : 'Supabase Connected'}</span>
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
                  <p className="mt-1 text-sm text-roast/70">Sign in with your Calle Cafe Employee ID.</p>
                </div>

                {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">{error}</div>}

                <div>
                  <label htmlFor="emp-id" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1.5">Employee ID</label>
                  <input id="emp-id" value={empId} onChange={(e) => setEmpId(e.target.value)} className="input-field" placeholder="e.g. CC-001" required />
                </div>

                <div>
                  <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wider text-roast mb-1.5">Password</label>
                  <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-field" placeholder="••••••••" required />
                </div>

                <button type="submit" disabled={loading} className="btn-primary w-full">
                  <Lock className="h-4 w-4" /> {loading ? 'Signing in...' : 'Sign In'}
                </button>

                <div className="flex items-center justify-between text-xs">
                  <button type="button" onClick={() => setMode('forgot')} className="text-caramel font-semibold hover:underline">
                    Forgot password?
                  </button>
                  <span className="text-stone-400">Default demo pass: calle123</span>
                </div>

                {ENV.IS_DEMO_MODE && (
                  <div className="pt-4 border-t border-stone-200/80">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60 mb-2">Quick Demo Role Switch</p>
                    <div className="flex flex-wrap gap-1.5">
                      {DEMO_ACCOUNTS.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => { setEmpId(a.id); setPassword('calle123'); setError(null); }}
                          className="rounded-xl bg-latte/80 hover:bg-caramel hover:text-white px-2.5 py-1.5 text-xs font-semibold text-espresso transition-colors"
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
                  <span className="text-xs font-bold uppercase tracking-wider">First-Time Setup</span>
                </div>
                <h2 className="font-heading text-xl font-black text-espresso">Welcome, {pendingUser.displayName}</h2>
                {error && <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">{error}</div>}
                <button type="button" onClick={() => setCamOpen(true)} className="btn-ghost w-full">
                  <Camera className="h-4 w-4" /> {photo ? 'Reference Photo Captured ✓' : 'Capture Reference Photo'}
                </button>
                <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password (min 6 chars)" className="input-field" required />
                <select value={question} onChange={(e) => setQuestion(e.target.value)} className="input-field">
                  {SECURITY_QUESTIONS.map((q) => <option key={q} value={q}>{q}</option>)}
                </select>
                <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Security answer" className="input-field" required />
                <button type="submit" className="btn-primary w-full">Complete Account Setup</button>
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
                <h2 className="font-heading text-xl font-black text-espresso">Account Recovery</h2>
                <p className="text-sm text-roast/75 leading-relaxed">
                  For security, password resets and locked accounts require an HR <strong>SECURITY_UNLOCK</strong> multi-authorization request (2 unique Sub-Admin signatures).
                </p>
                <button type="button" onClick={() => setMode('login')} className="btn-primary w-full">Back to Login</button>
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
