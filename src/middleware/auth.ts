import type { NextFunction, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { orgMembers, users } from '../db/schema.ts';
import { verifySessionToken } from '../server/crypto-utils.ts';

export type OrgRole = 'Admin' | 'Accountant' | 'Sales' | 'Staff' | 'Viewer';

export interface AuthUser {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
  authMethod: 'password' | 'firebase';
}

export interface AuthRequest extends Request {
  user?: AuthUser;
  dbUserId?: number;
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

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    // 1. Check server-signed Email/Password session token first
    if (token.startsWith('vf1.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
        return;
      }
      const [dbUser] = await db.select().from(users).where(eq(users.id, payload.userId));
      if (!dbUser || !dbUser.isActive) {
        res.status(403).json({ error: 'Account is disabled or not found.' });
        return;
      }
      req.user = {
        uid: dbUser.uid,
        email: dbUser.email,
        name: dbUser.name,
        picture: dbUser.avatarUrl,
        authMethod: 'password',
      };
      req.dbUserId = dbUser.id;
      next();
      return;
    }

    // 2. Otherwise verify Firebase ID token (Google Sign-In)
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? '';
    const name = decoded.name ?? email.split('@')[0] ?? 'User';

    const upserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        name,
        avatarUrl: decoded.picture ?? '',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, name },
      })
      .returning();

    const dbUser = upserted[0];
    if (!dbUser || !dbUser.isActive) {
      res.status(403).json({ error: 'Account has been deactivated by an administrator.' });
      return;
    }

    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name,
      picture: decoded.picture,
      authMethod: 'firebase',
    };
    req.dbUserId = dbUser.id;
    next();
  } catch (error) {
    console.error('Error verifying auth token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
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
