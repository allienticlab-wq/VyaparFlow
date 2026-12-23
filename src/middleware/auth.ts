import type { NextFunction, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { orgMembers, organizations, userSessions, users } from '../db/schema.ts';
import { verifySessionToken } from '../server/crypto-utils.ts';

export type OrgRole = 'Admin' | 'Accountant' | 'Sales' | 'Staff' | 'Viewer';

export interface AuthUser {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
  isPlatformAdmin: boolean;
  authMethod: 'password';
}

export interface AuthRequest extends Request {
  user?: AuthUser;
  dbUserId?: number;
  isPlatformAdmin?: boolean;
  sessionId?: string;
  impersonatedBy?: number;
  orgId?: number;
  orgRole?: OrgRole;
}

export const ROLE_HIERARCHY: Record<OrgRole, number> = {
  Viewer: 1,
  Staff: 2,
  Sales: 3,
  Accountant: 4,
  Admin: 5,
};

export const SESSION_COOKIE_NAME = 'vf_session';
const SESSION_TTL_SECONDS = 60 * 60 * 12;

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0]?.trim().toLowerCase();
  if (proto === 'https') return true;
  const fwdSsl = String(req.headers['x-forwarded-ssl'] || '').trim().toLowerCase();
  if (fwdSsl === 'on') return true;
  const cfVisitor = String(req.headers['cf-visitor'] || '');
  if (cfVisitor.includes('"https"')) return true;
  return false;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const encoded = encodeURIComponent(token);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encoded}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isSecureRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function isTrustedCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0]?.trim().toLowerCase();
    const host = String(req.headers.host || '').trim().toLowerCase();
    return Boolean(originHost && (originHost === forwardedHost || originHost === host));
  } catch {
    return false;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  let token = '';
  let usedCookie = false;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME]!;
      usedCookie = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Missing session' });
    return;
  }
  if (!token.startsWith('vf1.')) {
    res.status(401).json({ error: 'Unauthorized: Invalid session token. Please sign in with Email and Password.' });
    return;
  }
  if (usedCookie && !isTrustedCookieMutation(req)) {
    res.status(403).json({ error: 'Forbidden: Invalid request origin.' });
    return;
  }

  try {
    const payload = verifySessionToken(token);
    if (!payload) {
      if (usedCookie) clearSessionCookie(req, res);
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    if (payload.sid) {
      const [sessionRow] = await db
        .select()
        .from(userSessions)
        .where(eq(userSessions.sessionId, payload.sid));
      if (!sessionRow || sessionRow.revokedAt || new Date(sessionRow.expiresAt).getTime() <= Date.now()) {
        if (usedCookie) clearSessionCookie(req, res);
        res.status(401).json({ error: 'Your session was revoked or expired. Please sign in again.' });
        return;
      }
      // Best-effort lastSeenAt heartbeat (do not block request)
      void db
        .update(userSessions)
        .set({ lastSeenAt: new Date() })
        .where(eq(userSessions.id, sessionRow.id))
        .catch(() => {});
    }

    const [dbUser] = await db.select().from(users).where(eq(users.id, payload.userId));
    if (!dbUser || !dbUser.isActive) {
      if (usedCookie) clearSessionCookie(req, res);
      res.status(401).json({ error: 'Account is disabled or not found. Please sign in.' });
      return;
    }
    req.user = {
      uid: dbUser.uid,
      email: dbUser.email,
      name: dbUser.name,
      picture: dbUser.avatarUrl,
      isPlatformAdmin: Boolean(dbUser.isPlatformAdmin),
      authMethod: 'password',
    };
    req.dbUserId = dbUser.id;
    req.isPlatformAdmin = Boolean(dbUser.isPlatformAdmin);
    req.sessionId = payload.sid;
    req.impersonatedBy = payload.impersonatedBy;
    next();
  } catch (error) {
    console.error('Error verifying auth token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

export const requirePlatformAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.isPlatformAdmin || req.impersonatedBy) {
    res.status(403).json({
      error: 'Forbidden: Platform administration settings are restricted to authenticated Platform Admins.',
    });
    return;
  }
  next();
};

export const requireOrgAccess = (minRole: OrgRole = 'Viewer') => {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const orgIdRaw = req.headers['x-org-id'] ?? req.query['orgId'] ?? req.body?.orgId;
      const orgId = Number(orgIdRaw);
      if (!orgId || Number.isNaN(orgId) || !req.dbUserId) {
        res.status(400).json({ error: 'Missing or invalid organization context' });
        return;
      }

      const [orgRow] = await db
        .select({ id: organizations.id, status: organizations.status, suspendedReason: organizations.suspendedReason })
        .from(organizations)
        .where(eq(organizations.id, orgId));
      if (!orgRow) {
        res.status(404).json({ error: 'Business workspace not found' });
        return;
      }

      const isSupportSession = Boolean(req.impersonatedBy);
      const isReadOrSupportPath =
        req.path.startsWith('/saas/entitlements') ||
        req.path.startsWith('/saas/tickets') ||
        req.path.startsWith('/saas/announcements') ||
        req.path.startsWith('/subscription');

      if (!req.isPlatformAdmin && !isSupportSession && !isReadOrSupportPath) {
        if (orgRow.status === 'suspended' || orgRow.status === 'blocked') {
          res.status(403).json({
            error: `This business workspace is ${orgRow.status}${orgRow.suspendedReason ? `: ${orgRow.suspendedReason}` : '. Please contact support.'}`,
            code: 'WORKSPACE_SUSPENDED',
          });
          return;
        }
        if (orgRow.status === 'archived' || orgRow.status === 'deleted') {
          res.status(403).json({
            error: 'This business workspace has been archived.',
            code: 'WORKSPACE_ARCHIVED',
          });
          return;
        }
      }

      const memberships = await db
        .select()
        .from(orgMembers)
        .where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.userId, req.dbUserId)));

      let member = memberships[0];
      if (!member && req.user?.email) {
        const byEmail = await db
          .select()
          .from(orgMembers)
          .where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.email, req.user.email.toLowerCase())));
        member = byEmail[0];
        if (member) {
          await db
            .update(orgMembers)
            .set({ userId: req.dbUserId })
            .where(eq(orgMembers.id, member.id));
        }
      }

      if (!member || member.status !== 'active') {
        res.status(403).json({ error: 'Forbidden: No access to this business workspace' });
        return;
      }

      const role = (member.role as OrgRole) || 'Viewer';
      if ((ROLE_HIERARCHY[role] ?? 0) < ROLE_HIERARCHY[minRole]) {
        res.status(403).json({ error: `Forbidden: Requires ${minRole} role or higher` });
        return;
      }

      req.orgId = orgId;
      req.orgRole = role;
      next();
    } catch (error) {
      console.error('Org RBAC check failed:', error);
      res.status(500).json({ error: 'Failed to verify workspace permissions' });
    }
  };
};
