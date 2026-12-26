import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ENV } from '../config/env';
import { cipherService, photoStorage, repos, supabaseClient } from '../di/container';
import type { Staff } from '../types/database.types';

export interface SessionUser extends Staff {
  displayName: string;
}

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
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const getOrCreateDeviceId = (): string => {
  if (typeof localStorage === 'undefined') return 'DEMO-DEVICE-LOCAL';
  const existing = localStorage.getItem('calle_device_id');
  if (existing) return existing;
  const created = 'DEMO-DEVICE-LOCAL';
  localStorage.setItem('calle_device_id', created);
  return created;
};

const isSubAdminRole = (role: string): boolean =>
  ['Admin', 'HR', 'Finance', 'Head Finance', 'Logistics', 'Supervisor', 'Manager', 'Floor Manager'].includes(role);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [deviceId] = useState<string>(getOrCreateDeviceId);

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
        if (found && !found.is_locked) setUser(found);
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
    // PRODUCTION: Authenticate via Supabase Auth (JWT) — never read password_hash from staff table!
    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      const email = identifier.includes('@') ? identifier.trim() : `${identifier.trim().toLowerCase()}@callecafe.local`;
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error || !data.user) {
        return { status: 'INVALID', message: error?.message ?? 'Invalid credentials.' };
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
      return { status: 'OK', user: hydrated };
    }

    // DEMO MODE (no Supabase env configured)
    const cleanId = identifier.trim().toUpperCase();
    const all = await repos.staff.list();
    const found = all.find((s) => s.emp_id.toUpperCase() === cleanId);
    if (!found) return { status: 'INVALID', message: 'Employee ID not found.' };
    if (found.is_locked) return { status: 'LOCKED', message: 'Account locked after failed verification. HR multi-auth unlock required.' };

    const expectedHash = found.password_hash || await cipherService.hashSecret('calle123');
    const providedHash = await cipherService.hashSecret(password);
    if (providedHash !== expectedHash) {
      return { status: 'INVALID', message: 'Incorrect password. (Demo default: calle123)' };
    }

    const hydrated = await hydrate(found);
    if (!found.is_setup_complete) return { status: 'NEEDS_SETUP', user: hydrated };
    if (!found.trusted_devices.includes(deviceId)) return { status: 'NEEDS_DEVICE_VERIFY', user: hydrated };

    if (found.account_status === 'Suspended' && !isSubAdminRole(found.role)) {
      return { status: 'SUSPENDED_BLOCKED', message: 'Web Portal access is suspended (3+ strikes). You may still punch in at a physical Store Kiosk.' };
    }

    setUser(hydrated);
    sessionStorage.setItem('calle_session_emp', hydrated.emp_id);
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
    return { ok: true };
  };

  const completeFirstTimeSetup: AuthContextValue['completeFirstTimeSetup'] = async (empId, newPassword, question, answer, photoDataUrl) => {
    if (!ENV.IS_DEMO_MODE && supabaseClient && photoStorage) {
      await supabaseClient.auth.updateUser({ password: newPassword });
      const photoPath = await photoStorage.uploadDataUrl(
        'verification_photos',
        `${empId}-reference.jpg`,
        photoDataUrl
      );
      await cipherService.completeSecuritySetup(question, answer);
      await repos.staff.update('emp_id', empId, { reference_photo: photoPath });
      await refreshUser();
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
    const all = await repos.staff.list();
    const found = all.find((s) => s.emp_id === empId);
    if (found) {
      const next = await hydrate(found);
      setUser(next);
      sessionStorage.setItem('calle_session_emp', next.emp_id);
    }
  };

  const logout = () => {
    setUser(null);
    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      supabaseClient.auth.signOut().catch(() => {});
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
