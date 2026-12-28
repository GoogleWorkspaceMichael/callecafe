import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { SECURITY_QUESTIONS } from '../config/constants';
import { ENV } from '../config/env';
import { cipherService, photoStorage, repos, supabaseClient } from '../di/container';
import { todayIso } from '../core/data/DemoDataStore';
import { parseDeviceInfo, todayManilaIso } from '../core/utils/deviceInfo';
import type { LoginEvent, Staff } from '../types/database.types';

export interface SessionUser extends Staff {
  displayName: string;
}

export type RecoveryLookupResult =
  | { status: 'OK'; emp_id: string; displayName: string; securityQuestion: string; usesDemoDefaultAnswer: boolean }
  | { status: 'NEEDS_SETUP'; user: SessionUser }
  | { status: 'LOCKED'; emp_id: string; message: string }
  | { status: 'INVALID'; message: string };

interface AuthContextValue {
  user: SessionUser | null;
  deviceId: string;
  isDisciplinaryBannerVisible: boolean;
  login: (identifier: string, password: string) => Promise<
    | { status: 'OK'; user: SessionUser }
    | { status: 'NEEDS_SETUP'; user: SessionUser }
    | { status: 'NEEDS_DEVICE_VERIFY'; user: SessionUser }
    | { status: 'LOCKED' | 'SUSPENDED_BLOCKED' | 'INVALID'; message: string }
  >;
  verifyDevice: (empId: string, answer: string) => Promise<{ ok: boolean; message?: string }>;
  completeFirstTimeSetup: (empId: string, newPassword: string, question: string, answer: string, photoDataUrl: string) => Promise<void>;
  lookupRecoveryAccount: (identifier: string) => Promise<RecoveryLookupResult>;
  resetPasswordWithSecurityAnswer: (empId: string, answer: string, newPassword: string) => Promise<{ ok: boolean; locked?: boolean; remainingAttempts?: number; message?: string }>;
  requestSecurityUnlock: (empId: string) => Promise<{ ok: boolean; message: string }>;
  updateReferencePhoto: (photoDataUrl: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const getOrCreateDeviceId = (): string => {
  if (typeof localStorage === 'undefined') return 'DEMO-DEVICE-LOCAL';
  const existing = localStorage.getItem('calle_device_id');
  if (existing && (ENV.IS_DEMO_MODE || existing !== 'DEMO-DEVICE-LOCAL')) return existing;
  const created = ENV.IS_DEMO_MODE
    ? 'DEMO-DEVICE-LOCAL'
    : `DEV-${(typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
        : Math.random().toString(36).slice(2, 12)).toUpperCase()}`;
  localStorage.setItem('calle_device_id', created);
  return created;
};

const isSubAdminRole = (role: string): boolean =>
  ['Admin', 'HR', 'Finance', 'Head Finance', 'Logistics', 'Supervisor', 'Manager', 'Floor Manager'].includes(role);

const MAX_RECOVERY_ATTEMPTS = 3;

const makePendingSetupPlaceholder = (empId: string): SessionUser => ({
  emp_id: empId,
  name: empId,
  displayName: empId,
  role: 'Barista',
  secondary_roles: [],
  branch: '',
  pay_type: 'Hourly',
  rate: 0,
  allowance: 0,
  type: 'Regular',
  availability: {},
  pto_balance: 0,
  manager_id: null,
  restriction: 'None',
  hire_date: null,
  reference_photo: null,
  security_question: null,
  trusted_devices: [],
  is_setup_complete: false,
  is_locked: false,
  strikes: 0,
  hustle_badges: 0,
  account_status: 'Active'
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [deviceId] = useState<string>(getOrCreateDeviceId);
  const [recoveryAttempts, setRecoveryAttempts] = useState<Record<string, number>>({});

  const recordLoginEvent = useCallback(async (staffMember: Staff, eventType: 'LOGIN' | 'LOGOUT') => {
    try {
      const info = parseDeviceInfo();
      const evt: LoginEvent = {
        id: `LGN-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        emp_id: staffMember.emp_id,
        employee_name: staffMember.name,
        role: staffMember.role,
        branch: staffMember.branch,
        event_type: eventType,
        device_label: info.deviceLabel,
        device_id: deviceId,
        user_agent: info.rawUserAgent || null,
        event_date: todayManilaIso(),
        created_at: new Date().toISOString()
      };
      await repos.loginEvents.insert(evt);
    } catch {
      // Never block sign-in/out if login_events SQL migration has not been run yet.
    }
  }, [deviceId]);

  const hydrate = useCallback(async (staff: Staff): Promise<SessionUser> => ({
    ...staff,
    displayName: await cipherService.resolvePlain(staff.name)
  }), []);

  const loadLiveStaffForAuthUid = useCallback(async (authUid: string): Promise<SessionUser | null> => {
    if (!supabaseClient) return null;
    const { data, error } = await supabaseClient
      .from('staff_directory')
      .select('*')
      .eq('auth_user_id', authUid)
      .maybeSingle();
    if (error || !data) return null;
    return hydrate(data as Staff);
  }, [hydrate]);

  const refreshUser = useCallback(async () => {
    if (!user) return;
    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      const { data } = await supabaseClient.auth.getUser();
      if (data.user) {
        const fresh = await loadLiveStaffForAuthUid(data.user.id);
        if (fresh) setUser(fresh);
      }
      return;
    }
    const all = await repos.staff.list();
    const fresh = all.find((s) => s.emp_id === user.emp_id);
        if (fresh) setUser(await hydrate(fresh));
  }, [hydrate, loadLiveStaffForAuthUid, user]);

  useEffect(() => {
    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      supabaseClient.auth.getSession().then(async ({ data }) => {
        if (data.session?.user) {
          const found = await loadLiveStaffForAuthUid(data.session.user.id);
          if (found && !found.is_locked) setUser(found);
        }
      });
      const { data: sub } = supabaseClient.auth.onAuthStateChange(async (_evt, session) => {
        if (!session?.user) {
          setUser(null);
          return;
        }
        const found = await loadLiveStaffForAuthUid(session.user.id);
        if (found && !found.is_locked && found.is_setup_complete) setUser(found);
      });
      return () => sub.subscription.unsubscribe();
    }

    const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('calle_session_emp') : null;
    if (saved) {
      repos.staff.list().then(async (all) => {
        const found = all.find((s) => s.emp_id === saved);
        if (found && !found.is_locked) setUser(await hydrate(found));
      });
    }
  }, [hydrate, loadLiveStaffForAuthUid]);

  const login: AuthContextValue['login'] = async (identifier, password) => {
    // PRODUCTION: Authenticate via Supabase Auth (JWT) — with safe pre-auth check for unregistered accounts!
    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      const cleanRaw = identifier.trim();
      if (!cleanRaw) return { status: 'INVALID', message: 'Please enter your Employee ID.' };

      if (!cleanRaw.includes('@')) {
        try {
          const check = await cipherService.checkFirstTimeStatus(cleanRaw);
          if (check.status === 'LOCKED') {
            return { status: 'LOCKED', message: 'Account locked. HR multi-auth SECURITY_UNLOCK required.' };
          }
          if (check.status === 'NEEDS_SETUP') {
            return { status: 'NEEDS_SETUP', user: makePendingSetupPlaceholder(check.emp_id ?? cleanRaw.toUpperCase()) };
          }
          if (check.status === 'NOT_FOUND') {
            return { status: 'INVALID', message: `Employee ID ${cleanRaw.toUpperCase()} was not found in Supabase.` };
          }
          if (check.status === 'ERROR' && check.error) {
            return { status: 'INVALID', message: check.error };
          }
        } catch {
          // If server route is unreachable, fall through to standard Supabase Auth login.
        }
      }

      if (!password) {
        return { status: 'INVALID', message: 'Please enter your password.' };
      }

      const email = cleanRaw.includes('@') ? cleanRaw : `${cleanRaw.toLowerCase()}@callecafe.local`;
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error || !data.user) {
        return {
          status: 'INVALID',
          message: error?.message ?? 'Invalid login credentials.'
        };
      }
      const hydrated = await loadLiveStaffForAuthUid(data.user.id);
      if (!hydrated) return { status: 'INVALID', message: 'Auth user is not linked to a staff record yet.' };
      if (hydrated.is_locked) {
        await supabaseClient.auth.signOut();
        return { status: 'LOCKED', message: 'Account locked. HR multi-auth SECURITY_UNLOCK required.' };
      }
      if (!hydrated.is_setup_complete) return { status: 'NEEDS_SETUP', user: hydrated };
      if (hydrated.account_status === 'Suspended' && !isSubAdminRole(hydrated.role)) {
        await supabaseClient.auth.signOut();
        return { status: 'SUSPENDED_BLOCKED', message: 'Web Portal access is suspended (3+ strikes).' };
      }
      setUser(hydrated);
      void recordLoginEvent(hydrated, 'LOGIN');
      return { status: 'OK', user: hydrated };
    }

    // DEMO MODE (no Supabase env configured)
    const cleanId = identifier.trim().toUpperCase();
    const all = await repos.staff.list();
    const found = all.find((s) => s.emp_id.toUpperCase() === cleanId);
    if (!found) return { status: 'INVALID', message: 'Employee ID not found.' };
    if (found.is_locked) return { status: 'LOCKED', message: 'Account locked after failed verification. HR multi-auth unlock required.' };

    const hydrated = await hydrate(found);
    // Unregistered account (no password / setup created yet): allow sign-in with any password and proceed to First-Time Setup.
    if (!found.is_setup_complete) return { status: 'NEEDS_SETUP', user: hydrated };

    if (!password) {
      return { status: 'INVALID', message: 'Please enter your password.' };
    }

    const expectedHash = found.password_hash || await cipherService.hashSecret('calle123');
    const providedHash = await cipherService.hashSecret(password);
    if (providedHash !== expectedHash) {
      return {
        status: 'INVALID',
        message: found.password_hash
          ? 'Incorrect password. Use Forgot password? to reset it.'
          : 'Incorrect password. (Demo default: calle123)'
      };
    }

    if (!found.trusted_devices.includes(deviceId)) return { status: 'NEEDS_DEVICE_VERIFY', user: hydrated };

    if (found.account_status === 'Suspended' && !isSubAdminRole(found.role)) {
      return { status: 'SUSPENDED_BLOCKED', message: 'Web Portal access is suspended (3+ strikes). You may still punch in at a physical Store Kiosk.' };
    }

    setUser(hydrated);
    sessionStorage.setItem('calle_session_emp', hydrated.emp_id);
    void recordLoginEvent(hydrated, 'LOGIN');
    return { status: 'OK', user: hydrated };
  };

  const verifyDevice: AuthContextValue['verifyDevice'] = async (empId, answer) => {
    const all = await repos.staff.list();
    const found = all.find((s) => s.emp_id === empId);
    if (!found) return { ok: false, message: 'Account not found.' };
    const expected = found.security_answer_hash || await cipherService.hashSecret('espresso');
    const provided = await cipherService.hashSecret(answer.trim().toLowerCase());
    if (provided !== expected) {
      await repos.staff.update('emp_id', empId, { is_locked: true });
      return { ok: false, message: 'Incorrect answer. Account locked — HR SECURITY_UNLOCK required.' };
    }
    const updatedDevices = Array.from(new Set([...found.trusted_devices, deviceId]));
    await repos.staff.update('emp_id', empId, { trusted_devices: updatedDevices });
    const next = await hydrate({ ...found, trusted_devices: updatedDevices });
    setUser(next);
    sessionStorage.setItem('calle_session_emp', next.emp_id);
    void recordLoginEvent(next, 'LOGIN');
    return { ok: true };
  };

  const completeFirstTimeSetup: AuthContextValue['completeFirstTimeSetup'] = async (empId, newPassword, question, answer, photoDataUrl) => {
    if (!ENV.IS_DEMO_MODE && supabaseClient && photoStorage) {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      if (sessionData.session?.user) {
        await supabaseClient.auth.updateUser({ password: newPassword });
        const photoPath = await photoStorage.uploadDataUrl(
          'verification_photos',
          `${empId}-reference.jpg`,
          photoDataUrl
        );
        await cipherService.completeSecuritySetup(question, answer);
        await cipherService.saveReferencePhoto(photoPath);
        const fresh = await loadLiveStaffForAuthUid(sessionData.session.user.id);
        if (fresh) setUser(fresh);
        return;
      }

      // Unauthenticated first-time claim via crypto-proxy -> sign in -> upload photo
      const claimed = await cipherService.claimFirstTimeAccount({
        emp_id: empId,
        password: newPassword,
        question,
        answer
      });
      const { data: signedIn, error: signInError } = await supabaseClient.auth.signInWithPassword({
        email: claimed.email,
        password: newPassword
      });
      if (signInError || !signedIn.user) {
        throw new Error(signInError?.message ?? 'Account activated, please sign in with your new password.');
      }
      const photoPath = await photoStorage.uploadDataUrl(
        'verification_photos',
        `${claimed.emp_id}-reference.jpg`,
        photoDataUrl
      );
      await cipherService.saveReferencePhoto(photoPath);
      const fresh = await loadLiveStaffForAuthUid(signedIn.user.id);
      if (fresh) {
        setUser(fresh);
        void recordLoginEvent(fresh, 'LOGIN');
      }
      return;
    }

    const password_hash = await cipherService.hashSecret(newPassword);
    const security_answer_hash = await cipherService.hashSecret(answer.trim().toLowerCase());
    await repos.staff.update('emp_id', empId, {
      password_hash,
      security_question: question,
      security_answer_hash,
      reference_photo: photoDataUrl,
      trusted_devices: [deviceId],
      is_setup_complete: true
    });
    setRecoveryAttempts((prev) => {
      const next = { ...prev };
      delete next[empId];
      return next;
    });
    const all = await repos.staff.list();
    const found = all.find((s) => s.emp_id === empId);
    if (found) {
      const next = await hydrate(found);
      setUser(next);
      sessionStorage.setItem('calle_session_emp', next.emp_id);
      void recordLoginEvent(next, 'LOGIN');
    }
  };

  const updateReferencePhoto: AuthContextValue['updateReferencePhoto'] = async (photoDataUrl) => {
    if (!user) throw new Error('You must be signed in to update your reference photo.');
    if (!photoDataUrl.startsWith('data:image/')) {
      throw new Error('Please capture or upload a valid image.');
    }

    if (!ENV.IS_DEMO_MODE && supabaseClient && photoStorage) {
      const photoPath = await photoStorage.uploadDataUrl(
        'verification_photos',
        `${user.emp_id}-reference-${Date.now()}.jpg`,
        photoDataUrl
      );
      await cipherService.saveReferencePhoto(photoPath);
      await refreshUser();
      return;
    }

    const res = await repos.staff.update('emp_id', user.emp_id, {
      reference_photo: photoDataUrl
    });
    if (!res.success) {
      throw new Error(res.error ?? 'Could not save reference photo.');
    }
    setUser((prev) => (prev ? { ...prev, reference_photo: photoDataUrl } : prev));
  };

  const requestSecurityUnlock: AuthContextValue['requestSecurityUnlock'] = async (empId) => {
    const cleanId = empId.trim().toUpperCase();
    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      return cipherService.requestSecurityUnlock(cleanId);
    }
    const [allStaff, approvals] = await Promise.all([repos.staff.list(), repos.approvals.list()]);
    const found = allStaff.find((s) => s.emp_id.toUpperCase() === cleanId);
    if (!found) return { ok: false, message: 'Employee ID not found.' };
    const existing = approvals.find(
      (a) => a.action_type === 'SECURITY_UNLOCK' && a.status === 'Pending' && a.payload.emp_id === found.emp_id
    );
    if (existing) {
      return { ok: true, message: `An HR unlock request (${existing.id}) is already pending review.` };
    }
    const displayName = await cipherService.resolvePlain(found.name);
    await repos.approvals.insert({
      id: `APR-${Date.now()}`,
      action_type: 'SECURITY_UNLOCK',
      target_info: `Unlock ${found.emp_id} ${displayName} (password recovery lock)`,
      payload: { emp_id: found.emp_id },
      requested_by: found.emp_id,
      requested_by_name: displayName,
      approved_by: [],
      status: 'Pending',
      created_at: todayIso()
    });
    return { ok: true, message: 'Unlock request submitted to HR (requires 2 unique Sub-Admin signatures).' };
  };

  const lookupRecoveryAccount: AuthContextValue['lookupRecoveryAccount'] = async (identifier) => {
    const cleanId = identifier.trim().toUpperCase();
    if (!cleanId) return { status: 'INVALID', message: 'Please enter your Employee ID.' };

    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      try {
        const res = await cipherService.lookupRecoveryQuestion(cleanId);
        if (res.status === 'NEEDS_SETUP') {
          return { status: 'NEEDS_SETUP', user: makePendingSetupPlaceholder(res.emp_id) };
        }
        if (res.status === 'LOCKED') {
          return { status: 'LOCKED', emp_id: res.emp_id, message: res.message };
        }
        if (res.status === 'INVALID') {
          return { status: 'INVALID', message: res.message };
        }
        return {
          status: 'OK',
          emp_id: res.emp_id,
          displayName: res.emp_id,
          securityQuestion: res.securityQuestion,
          usesDemoDefaultAnswer: false
        };
      } catch (err) {
        return {
          status: 'INVALID',
          message: err instanceof Error ? err.message : 'Unable to reach recovery server.'
        };
      }
    }

    const all = await repos.staff.list();
    const found = all.find((s) => s.emp_id.toUpperCase() === cleanId);
    if (!found) return { status: 'INVALID', message: 'Employee ID not found.' };
    if (found.is_locked) {
      return {
        status: 'LOCKED',
        emp_id: found.emp_id,
        message: 'This account is locked. Submit an HR SECURITY_UNLOCK request (2 unique Sub-Admin signatures required).'
      };
    }
    const hydrated = await hydrate(found);
    if (!found.is_setup_complete) return { status: 'NEEDS_SETUP', user: hydrated };
    return {
      status: 'OK',
      emp_id: found.emp_id,
      displayName: hydrated.displayName,
      securityQuestion: found.security_question || SECURITY_QUESTIONS[0],
      usesDemoDefaultAnswer: !found.security_answer_hash
    };
  };

  const resetPasswordWithSecurityAnswer: AuthContextValue['resetPasswordWithSecurityAnswer'] = async (empId, answer, newPassword) => {
    if (newPassword.length < 6) {
      return { ok: false, message: 'New password must be at least 6 characters.' };
    }
    const cleanAnswer = answer.trim().toLowerCase();
    if (!cleanAnswer) {
      return { ok: false, message: 'Please enter your security answer.' };
    }

    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      return cipherService.resetPasswordWithAnswer({
        emp_id: empId,
        answer: cleanAnswer,
        new_password: newPassword
      });
    }
    const all = await repos.staff.list();
    const found = all.find((s) => s.emp_id === empId);
    if (!found) return { ok: false, message: 'Account not found.' };
    if (found.is_locked) {
      return { ok: false, locked: true, message: 'Account is locked. HR SECURITY_UNLOCK is required.' };
    }

    const expected = found.security_answer_hash || await cipherService.hashSecret('espresso');
    const provided = await cipherService.hashSecret(cleanAnswer);
    if (provided !== expected) {
      const nextCount = (recoveryAttempts[empId] ?? 0) + 1;
      setRecoveryAttempts((prev) => ({ ...prev, [empId]: nextCount }));
      if (nextCount >= MAX_RECOVERY_ATTEMPTS) {
        await repos.staff.update('emp_id', empId, { is_locked: true });
        await requestSecurityUnlock(empId);
        return {
          ok: false,
          locked: true,
          remainingAttempts: 0,
          message: 'Too many incorrect answers. Account locked and an HR SECURITY_UNLOCK request has been submitted.'
        };
      }
      const remaining = MAX_RECOVERY_ATTEMPTS - nextCount;
      return {
        ok: false,
        remainingAttempts: remaining,
        message: `Incorrect security answer. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before account lock.`
      };
    }

    const password_hash = await cipherService.hashSecret(newPassword);
    await repos.staff.update('emp_id', empId, {
      password_hash,
      trusted_devices: Array.from(new Set([...found.trusted_devices, deviceId]))
    });
    setRecoveryAttempts((prev) => {
      const next = { ...prev };
      delete next[empId];
      return next;
    });
    return { ok: true };
  };

  const logout = () => {
    const current = user;
    if (current) {
      void recordLoginEvent(current, 'LOGOUT').finally(() => {
        setUser(null);
        if (!ENV.IS_DEMO_MODE && supabaseClient) {
          supabaseClient.auth.signOut().catch(() => {});
        }
      });
    } else {
      setUser(null);
      if (!ENV.IS_DEMO_MODE && supabaseClient) {
        supabaseClient.auth.signOut().catch(() => {});
      }
    }
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('calle_session_emp');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        deviceId,
        isDisciplinaryBannerVisible: Boolean(user && user.account_status === 'Suspended' && isSubAdminRole(user.role)),
        login,
        verifyDevice,
        completeFirstTimeSetup,
        lookupRecoveryAccount,
        resetPasswordWithSecurityAnswer,
        requestSecurityUnlock,
        updateReferencePhoto,
        refreshUser,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
