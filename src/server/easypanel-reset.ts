import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { eq, sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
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
import { hashPassword } from './crypto-utils.ts';
import { ensureUserSeeded } from './seed.ts';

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
        const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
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

/**
 * Activates the single Master Admin account when MASTER_ADMIN_EMAIL and
 * MASTER_ADMIN_PASSWORD are configured in environment variables and no Platform Admin exists.
 */
export async function ensureMasterAdminFromEnv(): Promise<{
  configured: boolean;
  created: boolean;
  email?: string;
}> {
  const rawEmail = process.env['MASTER_ADMIN_EMAIL']?.trim().toLowerCase() || '';
  const rawPassword = process.env['MASTER_ADMIN_PASSWORD'] || '';
  const masterName = process.env['MASTER_ADMIN_NAME']?.trim() || 'Master Admin';
  const masterBusiness = process.env['MASTER_BUSINESS_NAME']?.trim() || 'Master Workspace';

  if (!rawEmail || !rawPassword || !rawEmail.includes('@') || rawPassword.length < 6) {
    return { configured: false, created: false };
  }

  const existingAdmins = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.isPlatformAdmin, true))
    .limit(1);

  if (existingAdmins.length > 0) {
    return { configured: true, created: false, email: existingAdmins[0]!.email };
  }

  const passHash = hashPassword(rawPassword);
  const [existingUser] = await db.select().from(users).where(eq(users.email, rawEmail)).limit(1);

  let masterRow = existingUser;
  if (existingUser) {
    const [updated] = await db
      .update(users)
      .set({
        name: masterName,
        passwordHash: passHash,
        isPlatformAdmin: true,
        isActive: true,
      })
      .where(eq(users.id, existingUser.id))
      .returning();
    masterRow = updated;
  } else {
    const [inserted] = await db
      .insert(users)
      .values({
        uid: `adm_${crypto.randomBytes(10).toString('hex')}`,
        email: rawEmail,
        name: masterName,
        passwordHash: passHash,
        isPlatformAdmin: true,
        isActive: true,
      })
      .returning();
    masterRow = inserted;
  }

  if (masterRow) {
    await ensureUserSeeded(masterRow.id, masterRow.email, masterRow.name, {
      businessName: masterBusiness,
      planId: 'enterprise',
      billingCycle: 'annual',
      isPlatformAdmin: true,
    });
    return { configured: true, created: true, email: masterRow.email };
  }

  return { configured: true, created: false };
}

/**
 * Executed on server startup (local & EasyPanel hosted server):
 * 1. Runs a one-time full clean wipe ('easypanel_clean_wipe_v2') — or forced wipe
 *    whenever EASYPANEL_RESET_DB=true — removing all legacy admin & demo data.
 * 2. Seeds the single Master Admin account if MASTER_ADMIN_EMAIL & MASTER_ADMIN_PASSWORD are set.
 * Resilient to cold Postgres startups (3 retries) and restricted DB permissions (42501/42P01).
 */
export async function runStartupResetAndMasterBootstrap(options?: { forceWipe?: boolean }): Promise<void> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const forceEnv = process.env['EASYPANEL_RESET_DB']?.trim().toLowerCase() === 'true';
      const forceWipe = Boolean(options?.forceWipe || forceEnv);

      let canTrackInDb = true;
      let alreadyWiped = false;

      try {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS system_bootstrap_runs (
            migration_key TEXT PRIMARY KEY,
            executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);
        const existingRun = await pool.query<{ migration_key: string }>(
          'SELECT migration_key FROM system_bootstrap_runs WHERE migration_key = $1 LIMIT 1',
          [WIPE_MIGRATION_KEY],
        );
        alreadyWiped = (existingRun.rowCount ?? 0) > 0;
      } catch (err) {
        const pgCode = (err as { code?: string })?.code;
        if (pgCode === '42501' || pgCode === '42P01') {
          canTrackInDb = false;
        } else {
          throw err;
        }
      }

      if (forceWipe || (canTrackInDb && !alreadyWiped)) {
        await wipeAllDatabaseData();
        if (canTrackInDb) {
          await pool.query(
            `INSERT INTO system_bootstrap_runs (migration_key, executed_at)
             VALUES ($1, NOW())
             ON CONFLICT (migration_key) DO UPDATE SET executed_at = NOW()`,
            [WIPE_MIGRATION_KEY],
          );
        }
        console.log(
          `[EasyPanel Reset] Database wiped clean (${forceWipe ? 'forced' : 'one-time hosted reset ' + WIPE_MIGRATION_KEY}).`,
        );
      }

      const masterResult = await ensureMasterAdminFromEnv();
      if (masterResult.created && masterResult.email) {
        console.log(`[Master Bootstrap] Master Admin activated for ${masterResult.email}.`);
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

const isCliEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  const force = process.argv.includes('--force');
  runStartupResetAndMasterBootstrap({ forceWipe: force })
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
