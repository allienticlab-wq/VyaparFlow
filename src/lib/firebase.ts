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
  error?: boolean;
}

// Active user metadata held in JS memory; persistent auth lives in an HttpOnly cookie set by the server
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
  listener(memorySessionUser);
  return () => {
    authListeners.delete(listener);
  };
}

export async function restoreSession(): Promise<SessionUser | null> {
  try {
    const resp = await fetch('/api/auth/me', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'X-Requested-With': 'VyaparFlow' },
    });
    if (!resp.ok) {
      memorySessionUser = null;
      memorySessionToken = null;
      emitAuthState(null);
      return null;
    }
    const data = await readJsonSafe<{
      user?: { uid: string; email: string; name: string; isPlatformAdmin?: boolean };
    }>(resp);
    if (!data?.user) {
      memorySessionUser = null;
      emitAuthState(null);
      return null;
    }
    memorySessionUser = {
      uid: data.user.uid,
      email: data.user.email,
      name: data.user.name,
      isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
      authMethod: 'password',
    };
    emitAuthState(memorySessionUser);
    return memorySessionUser;
  } catch {
    return null;
  }
}

export async function fetchSetupStatus(): Promise<SetupStatusResponse> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await fetch(`/api/auth/setup-status?t=${Date.now()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (resp.ok) {
        return (await resp.json()) as SetupStatusResponse;
      }
      if (resp.status >= 500 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      return { setupRequired: false, adminExists: true, error: true };
    } catch {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
    }
  }
  return { setupRequired: false, adminExists: true, error: true };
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

async function readJsonSafe<T>(resp: Response): Promise<T | null> {
  try {
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

async function fetchAuthEndpoint(url: string, init: RequestInit): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(url, init);
      if ((resp.status === 502 || resp.status === 503 || resp.status === 504) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      return resp;
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
    }
  }
  throw lastError instanceof Error
    ? new Error('Server is temporarily unavailable. Please try again in a moment.')
    : new Error('Unable to reach server. Please try again in a moment.');
}

export async function setupFirstAdmin(payload: AdminSetupPayload): Promise<SessionUser> {
  const resp = await fetchAuthEndpoint('/api/auth/setup-admin', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VyaparFlow' },
    body: JSON.stringify({
      ...payload,
      email: payload.email.trim(),
    }),
  });
  const data = await readJsonSafe<{
    token?: string;
    user?: { uid: string; email: string; name: string; isPlatformAdmin?: boolean };
    error?: string;
  }>(resp);
  if (!resp.ok || !data?.token || !data?.user) {
    throw new Error(
      data?.error ||
        (resp.status >= 500
          ? 'Server is temporarily unavailable. Please try again in a moment.'
          : 'Failed to create admin account'),
    );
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

export async function updateAccountCredentials(payload: {
  currentPassword?: string;
  newEmail: string;
  newPassword?: string;
}): Promise<SessionUser> {
  const resp = await authFetch('/api/auth/change-credentials', {
    method: 'POST',
    body: JSON.stringify({
      currentPassword: payload.currentPassword || undefined,
      newEmail: payload.newEmail.trim(),
      newPassword: payload.newPassword?.trim() || undefined,
    }),
  });
  const data = await readJsonSafe<{
    ok?: boolean;
    token?: string;
    user?: { uid: string; email: string; name: string; isPlatformAdmin?: boolean };
    error?: string;
  }>(resp);
  if (!resp.ok || !data?.user) {
    throw new Error(data?.error || 'Failed to update login credentials');
  }
  if (data.token) {
    memorySessionToken = data.token;
  }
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
  const resp = await fetchAuthEndpoint('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VyaparFlow' },
    body: JSON.stringify({ email: email.trim(), password }),
  });
  const data = await readJsonSafe<{
    token?: string;
    user?: { uid: string; email: string; name: string; isPlatformAdmin?: boolean };
    error?: string;
  }>(resp);
  if (!resp.ok || !data?.token || !data?.user) {
    throw new Error(
      data?.error ||
        (resp.status >= 500
          ? 'Server is temporarily unavailable. Please try again in a moment.'
          : 'Invalid email ID or password'),
    );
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
}

export async function registerWithEmailPassword(payload: CommercialRegisterPayload): Promise<SessionUser> {
  const resp = await fetchAuthEndpoint('/api/auth/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VyaparFlow' },
    body: JSON.stringify({ ...payload, email: payload.email.trim() }),
  });
  const data = await readJsonSafe<{
    token?: string;
    user?: { uid: string; email: string; name: string; isPlatformAdmin?: boolean };
    error?: string;
  }>(resp);
  if (!resp.ok || !data?.token || !data?.user) {
    throw new Error(
      data?.error ||
        (resp.status >= 500
          ? 'Server is temporarily unavailable. Please try again in a moment.'
          : 'Failed to create account'),
    );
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
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VyaparFlow' },
    body: JSON.stringify({ email: email.trim() }),
  });
  const data = await readJsonSafe<{ ok?: boolean; message?: string; error?: string }>(resp);
  if (!resp.ok) {
    throw new Error(data?.error || 'Unable to send password reset link');
  }
  return { ok: true, message: data?.message || 'Check your email for the password reset link.' };
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<{ ok: boolean; message: string }> {
  const resp = await fetch('/api/auth/reset-password', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VyaparFlow' },
    body: JSON.stringify({ token, newPassword }),
  });
  const data = await readJsonSafe<{ ok?: boolean; message?: string; error?: string }>(resp);
  if (!resp.ok) {
    throw new Error(data?.error || 'Failed to reset password');
  }
  return { ok: true, message: data?.message || 'Password reset successfully.' };
}

export const logOut = async () => {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'VyaparFlow' },
    });
  } catch {
    // Best-effort cookie clearing
  }
  memorySessionToken = null;
  memorySessionUser = null;
  emitAuthState(null);
};

export async function authFetch(input: string, init: RequestInit & { orgId?: number } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'VyaparFlow');

  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  } else if (!memorySessionUser) {
    throw new Error('Please sign in first.');
  }

  if (init.orgId) {
    headers.set('X-Org-Id', String(init.orgId));
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(input, { ...init, headers, credentials: 'same-origin' });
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
