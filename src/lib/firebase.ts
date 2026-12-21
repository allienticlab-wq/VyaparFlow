export interface SessionUser {
  uid: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
  authMethod: 'password';
}

export interface SetupStatusResponse {
  setupRequired: boolean;
  adminExists: boolean;
}

// Held strictly in JS memory (never written to localStorage or sessionStorage)
let memorySessionToken: string | null = null;
let memorySessionUser: SessionUser | null = null;
const authListeners = new Set<(user: SessionUser | null) => void>();

function emitAuthState(user: SessionUser | null) {
  for (const listener of authListeners) {
    listener(user);
  }
}

export function subscribeAuthState(listener: (user: SessionUser | null) => void): () => void {
  authListeners.add(listener);
  listener(memorySessionUser && memorySessionToken ? memorySessionUser : null);
  return () => {
    authListeners.delete(listener);
  };
}

export async function fetchSetupStatus(): Promise<SetupStatusResponse> {
  const resp = await fetch('/api/auth/setup-status');
  if (!resp.ok) {
    return { setupRequired: false, adminExists: true };
  }
  return (await resp.json()) as SetupStatusResponse;
}

export interface AdminSetupPayload {
  name: string;
  email: string;
  password: string;
  businessName: string;
  legalName?: string;
  gstin?: string;
  city?: string;
  phone?: string;
}

export async function setupFirstAdmin(payload: AdminSetupPayload): Promise<SessionUser> {
  const resp = await fetch('/api/auth/setup-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as {
    token?: string;
    user?: { uid: string; email: string; name: string; isPlatformAdmin?: boolean };
    error?: string;
  };
  if (!resp.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Failed to complete first-time admin setup');
  }
  memorySessionToken = data.token;
  memorySessionUser = {
    uid: data.user.uid,
    email: data.user.email,
    name: data.user.name,
    isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    authMethod: 'password',
  };
  emitAuthState(memorySessionUser);
  return memorySessionUser;
}

export async function loginWithEmailPassword(email: string, password: string): Promise<SessionUser> {
  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = (await resp.json()) as {
    token?: string;
    user?: { uid: string; email: string; name: string; isPlatformAdmin?: boolean };
    error?: string;
  };
  if (!resp.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Invalid email ID or password');
  }
  memorySessionToken = data.token;
  memorySessionUser = {
    uid: data.user.uid,
    email: data.user.email,
    name: data.user.name,
    isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    authMethod: 'password',
  };
  emitAuthState(memorySessionUser);
  return memorySessionUser;
}

export interface CommercialRegisterPayload {
  name: string;
  email: string;
  password: string;
  phone?: string;
  businessName?: string;
  legalName?: string;
  gstin?: string;
  city?: string;
  upiVpa?: string;
  upiPayeeName?: string;
  bankDetails?: {
    bankName?: string;
    accountNo?: string;
    ifsc?: string;
    branch?: string;
  };
  planId?: 'free' | 'starter' | 'growth' | 'enterprise';
  billingCycle?: 'monthly' | 'annual';
  includeDemoData?: boolean;
}

export async function registerWithEmailPassword(payload: CommercialRegisterPayload): Promise<SessionUser> {
  const resp = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as {
    token?: string;
    user?: { uid: string; email: string; name: string; isPlatformAdmin?: boolean };
    error?: string;
  };
  if (!resp.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Failed to create account');
  }
  memorySessionToken = data.token;
  memorySessionUser = {
    uid: data.user.uid,
    email: data.user.email,
    name: data.user.name,
    isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    authMethod: 'password',
  };
  emitAuthState(memorySessionUser);
  return memorySessionUser;
}

export async function requestPasswordReset(email: string): Promise<{ ok: boolean; message: string }> {
  const resp = await fetch('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = (await resp.json()) as { ok?: boolean; message?: string; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Unable to send password reset link');
  }
  return { ok: true, message: data.message || 'Check your email for the password reset link.' };
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<{ ok: boolean; message: string }> {
  const resp = await fetch('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, newPassword }),
  });
  const data = (await resp.json()) as { ok?: boolean; message?: string; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Failed to reset password');
  }
  return { ok: true, message: data.message || 'Password reset successfully.' };
}

export const logOut = async () => {
  memorySessionToken = null;
  memorySessionUser = null;
  emitAuthState(null);
};

export async function authFetch(input: string, init: RequestInit & { orgId?: number } = {}): Promise<Response> {
  const headers = new Headers(init.headers);

  if (!memorySessionToken) {
    throw new Error('Please sign in first.');
  }
  headers.set('Authorization', `Bearer ${memorySessionToken}`);

  if (init.orgId) {
    headers.set('X-Org-Id', String(init.orgId));
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(input, { ...init, headers });
  if (resp.status === 403) {
    void resp
      .clone()
      .json()
      .then((data: { code?: string; error?: string; limitInfo?: unknown }) => {
        if (data?.code === 'PLAN_LIMIT_REACHED') {
          window.dispatchEvent(
            new CustomEvent('vf:plan-limit', {
              detail: { message: data.error || 'Plan limit reached. Upgrade to continue.', limitInfo: data.limitInfo },
            }),
          );
        }
      })
      .catch(() => {
        // Non-JSON 403 response
      });
  }
  return resp;
}
