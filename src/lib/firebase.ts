import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export interface SessionUser {
  uid: string;
  email: string;
  name: string;
  authMethod: 'password' | 'firebase';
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

  let initialized = false;
  const unsubFirebase = onAuthStateChanged(auth, (fbUser) => {
    if (memorySessionUser && memorySessionToken) {
      if (!initialized) {
        initialized = true;
        listener(memorySessionUser);
      }
      return;
    }
    initialized = true;
    if (fbUser) {
      listener({
        uid: fbUser.uid,
        email: fbUser.email || '',
        name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Admin',
        authMethod: 'firebase',
      });
    } else {
      listener(null);
    }
  });

  if (memorySessionUser && memorySessionToken) {
    listener(memorySessionUser);
  }

  return () => {
    authListeners.delete(listener);
    unsubFirebase();
  };
}

export async function loginWithEmailPassword(email: string, password: string): Promise<SessionUser> {
  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = (await resp.json()) as {
    token?: string;
    user?: { uid: string; email: string; name: string };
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
  planId?: 'starter' | 'growth' | 'enterprise';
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
    user?: { uid: string; email: string; name: string };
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
    authMethod: 'password',
  };
  emitAuthState(memorySessionUser);
  return memorySessionUser;
}

export const signInWithGoogle = async () => {
  memorySessionToken = null;
  memorySessionUser = null;
  return signInWithPopup(auth, googleAuthProvider);
};

export async function completeCommercialOnboarding(payload: {
  businessName: string;
  legalName?: string;
  gstin?: string;
  city?: string;
  phone?: string;
  upiVpa?: string;
  planId: 'starter' | 'growth' | 'enterprise';
  billingCycle: 'monthly' | 'annual';
  includeDemoData?: boolean;
}): Promise<void> {
  const resp = await authFetch('/api/onboarding/complete', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const data = (await resp.json()) as { error?: string };
    throw new Error(data.error || 'Failed to save business onboarding profile');
  }
}

export const logOut = async () => {
  memorySessionToken = null;
  memorySessionUser = null;
  emitAuthState(null);
  try {
    await signOut(auth);
  } catch {
    // ignore if signed in purely via password session
  }
};

export async function authFetch(input: string, init: RequestInit & { orgId?: number } = {}): Promise<Response> {
  const headers = new Headers(init.headers);

  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  } else {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Please sign in first.');
    }
    const token = await user.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (init.orgId) {
    headers.set('X-Org-Id', String(init.orgId));
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
