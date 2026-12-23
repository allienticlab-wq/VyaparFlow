import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { eq, sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import { hashPassword, verifyPassword } from './crypto-utils.ts';
import { ensureUserSeeded } from './seed.ts';
import {
  auditLogs,
  branches,
  creditDebitNotes,
  emailJobs,
  emailLogs,
  emailTemplates,
  expenses,
  invoiceItems,
  invoices,
  items,
  notifications,
  numberSeries,
  orgIntegrations,
  orgMembers,
  organizations,
  parties,
  paymentLinks,
  payments,
  projects,
  purchases,
  quotes,
  recurringRules,
  shareLinks,
  stockMovements,
  storeOrders,
  subscriptionInvoices,
  subscriptions,
  timeEntries,
  users,
  warehouses,
} from '../db/schema.ts';

dotenv.config();

const WIPE_MIGRATION_KEY = 'easypanel_clean_wipe_v2';

const TABLES_IN_DELETE_ORDER = [
  { name: 'subscription_invoices', table: subscriptionInvoices },
  { name: 'subscriptions', table: subscriptions },
  { name: 'org_integrations', table: orgIntegrations },
  { name: 'audit_logs', table: auditLogs },
  { name: 'notifications', table: notifications },
  { name: 'email_jobs', table: emailJobs },
  { name: 'email_logs', table: emailLogs },
  { name: 'email_templates', table: emailTemplates },
  { name: 'share_links', table: shareLinks },
  { name: 'store_orders', table: storeOrders },
  { name: 'time_entries', table: timeEntries },
  { name: 'projects', table: projects },
  { name: 'expenses', table: expenses },
  { name: 'purchases', table: purchases },
  { name: 'credit_debit_notes', table: creditDebitNotes },
  { name: 'payment_links', table: paymentLinks },
  { name: 'payments', table: payments },
  { name: 'recurring_rules', table: recurringRules },
  { name: 'quotes', table: quotes },
  { name: 'invoice_items', table: invoiceItems },
  { name: 'invoices', table: invoices },
  { name: 'stock_movements', table: stockMovements },
  { name: 'items', table: items },
  { name: 'parties', table: parties },
  { name: 'number_series', table: numberSeries },
  { name: 'warehouses', table: warehouses },
  { name: 'branches', table: branches },
  { name: 'org_members', table: orgMembers },
  { name: 'organizations', table: organizations },
  { name: 'users', table: users },
] as const;

/**
 * Deletes every record across all 30 application tables inside a single transaction
 * in foreign-key-safe child-to-parent order (uses SAVEPOINT per table so missing
 * optional tables like 42P01 never abort the wipe transaction).
 */
export async function wipeAllDatabaseData(): Promise<void> {
  await db.transaction(async (tx) => {
    for (let i = 0; i < TABLES_IN_DELETE_ORDER.length; i++) {
      const entry = TABLES_IN_DELETE_ORDER[i]!;
      const sp = `sp_wipe_${i}`;
      await tx.execute(sql.raw(`SAVEPOINT ${sp}`));
      try {
        await tx.delete(entry.table);
        await tx.execute(sql.raw(`RELEASE SAVEPOINT ${sp}`));
      } catch (err) {
        const pgCode =
          (err as { code?: string; cause?: { code?: string } })?.code ||
          (err as { cause?: { code?: string } })?.cause?.code;
        if (pgCode === '42P01') {
          await tx.execute(sql.raw(`ROLLBACK TO SAVEPOINT ${sp}`));
        } else {
          throw err;
        }
      }
    }
  });
}

export interface StartupBootstrapOptions {
  forceWipe?: boolean;
  skipAdminSync?: boolean;
}

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  let val = raw.trim();
  if (
    val.length >= 2 &&
    ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

/**
 * Executed on server startup (local & EasyPanel hosted server):
 * - Only wipes database data when EASYPANEL_RESET_DB=true (or CLI --force) is explicitly set.
 * - Optionally syncs the Platform Admin account when ADMIN_EMAIL & ADMIN_PASSWORD are provided.
 */
export async function runStartupResetAndMasterBootstrap(options?: StartupBootstrapOptions): Promise<void> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const forceEnv = cleanEnvValue(process.env['EASYPANEL_RESET_DB']).toLowerCase() === 'true';
      const forceWipe = Boolean(options?.forceWipe || forceEnv);

      if (forceWipe) {
        let canTrackInDb = true;
        try {
          await pool.query(`
            CREATE TABLE IF NOT EXISTS system_bootstrap_runs (
              migration_key TEXT PRIMARY KEY,
              executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
          `);
        } catch (err) {
          const pgCode = (err as { code?: string })?.code;
          if (pgCode === '42501' || pgCode === '42P01') {
            canTrackInDb = false;
          } else {
            throw err;
          }
        }

        await wipeAllDatabaseData();
        if (canTrackInDb) {
          await pool.query(
            `INSERT INTO system_bootstrap_runs (migration_key, executed_at)
             VALUES ($1, NOW())
             ON CONFLICT (migration_key) DO UPDATE SET executed_at = NOW()`,
            [WIPE_MIGRATION_KEY],
          );
        }
        console.log('[EasyPanel Reset] Database wiped clean (explicit EASYPANEL_RESET_DB=true / --force).');
      }

      if (!options?.skipAdminSync) {
        await ensureAdminFromEnv();
      }
      return;
    } catch (err) {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
        continue;
      }
      throw err;
    }
  }
}

export async function ensureAdminFromEnv(): Promise<'created' | 'updated' | 'unchanged' | 'skipped'> {
  const adminEmail = cleanEnvValue(process.env['ADMIN_EMAIL']).toLowerCase();
  const adminPassword = cleanEnvValue(process.env['ADMIN_PASSWORD']);

  if (!adminEmail && !adminPassword) {
    return 'skipped';
  }
  if (!adminEmail || !adminPassword) {
    console.warn(
      '[Startup Bootstrap] Both ADMIN_EMAIL and ADMIN_PASSWORD must be set to configure the Platform Admin from environment variables.',
    );
    return 'skipped';
  }
  if (adminPassword.length < 6) {
    console.warn(
      '[Startup Bootstrap] ADMIN_PASSWORD must be at least 6 characters; skipping env admin configuration.',
    );
    return 'skipped';
  }

  const adminName = cleanEnvValue(process.env['ADMIN_NAME']) || 'Platform Admin';
  const businessName = cleanEnvValue(process.env['ADMIN_BUSINESS_NAME']) || 'VyaparFlow Admin';

  const [existingUser] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${adminEmail}`)
    .limit(1);

  if (existingUser) {
    const passwordMatches = Boolean(
      existingUser.passwordHash && verifyPassword(adminPassword, existingUser.passwordHash),
    );
    const needsRoleOrStatus = !existingUser.isPlatformAdmin || !existingUser.isActive;
    const needsEmailNormalize = existingUser.email !== adminEmail;

    if (!passwordMatches || needsRoleOrStatus || needsEmailNormalize) {
      const patch: Partial<typeof users.$inferInsert> = {
        email: adminEmail,
        isPlatformAdmin: true,
        isActive: true,
      };
      if (!passwordMatches) {
        patch.passwordHash = hashPassword(adminPassword);
      }
      if (!existingUser.name) {
        patch.name = adminName;
      }

      await db.update(users).set(patch).where(eq(users.id, existingUser.id));

      if (!passwordMatches) {
        await pool
          .query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
            existingUser.id,
          ])
          .catch(() => {});
      }

      await ensureUserSeeded(existingUser.id, adminEmail, existingUser.name || adminName, {
        businessName,
        planId: 'enterprise',
        billingCycle: 'annual',
        isPlatformAdmin: true,
      });

      console.log(`[Startup Bootstrap] Platform Admin synced from env for ${adminEmail}`);
      return 'updated';
    }

    await ensureUserSeeded(existingUser.id, adminEmail, existingUser.name || adminName, {
      businessName,
      planId: 'enterprise',
      billingCycle: 'annual',
      isPlatformAdmin: true,
    });
    console.log(`[Startup Bootstrap] Platform Admin already matches env for ${adminEmail}`);
    return 'unchanged';
  }

  const passHash = hashPassword(adminPassword);
  const [adminUser] = await db
    .insert(users)
    .values({
      uid: `adm_${crypto.randomBytes(10).toString('hex')}`,
      email: adminEmail,
      name: adminName,
      passwordHash: passHash,
      isPlatformAdmin: true,
      isActive: true,
    })
    .returning();

  await ensureUserSeeded(adminUser!.id, adminUser!.email, adminUser!.name, {
    businessName,
    planId: 'enterprise',
    billingCycle: 'annual',
    isPlatformAdmin: true,
  });
  console.log(`[Startup Bootstrap] Platform Admin created from env for ${adminUser!.email}`);
  return 'created';
}

const isCliEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  const syncAdminOnly = process.argv.includes('--sync-admin');
  const force = process.argv.includes('--force');
  const job = syncAdminOnly
    ? ensureAdminFromEnv().then((result) => {
        console.log('[Admin Sync] Result:', result);
      })
    : runStartupResetAndMasterBootstrap({ forceWipe: force });

  job
    .then(async () => {
      const [uCount, orgCount, invCount] = await Promise.all([
        pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users'),
        pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM organizations'),
        pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM invoices'),
      ]);
      console.log('[EasyPanel Reset] Done:', {
        users: Number(uCount.rows[0]?.count ?? 0),
        organizations: Number(orgCount.rows[0]?.count ?? 0),
        invoices: Number(invCount.rows[0]?.count ?? 0),
      });
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[EasyPanel Reset] Failed:', err);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}
