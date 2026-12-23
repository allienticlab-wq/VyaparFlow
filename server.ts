import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { db, pool } from './src/db/index.ts';
import { errorLogs } from './src/db/schema.ts';
import { startEmailScheduler, stopEmailScheduler } from './src/server/mailer.ts';
import { startRecurringScheduler, stopRecurringScheduler } from './src/server/recurring-scheduler.ts';
import { startRenewalScheduler, stopRenewalScheduler } from './src/server/saas-mailer.ts';
import { ensureAdminFromEnv, runStartupResetAndMasterBootstrap } from './src/server/easypanel-reset.ts';
import { ensureSaasSchemaAndSeed } from './src/server/saas-migrations.ts';
import { createSaasRouter, startSaasLifecycleScheduler, stopSaasLifecycleScheduler } from './src/server/saas-routes.ts';
import { createApiRouter } from './src/server/routes.ts';

dotenv.config();

interface RateBucket {
  count: number;
  resetAt: number;
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();

  // Periodic cleanup to prevent unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, windowMs);
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.baseUrl}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }

    existing.count += 1;
    next();
  };
}

async function bootstrapServer() {
  const bootstrapReady = runStartupResetAndMasterBootstrap({ skipAdminSync: true })
    .catch((err) => {
      console.error('[Startup Bootstrap Warning] Reset skipped or deferred:', err);
    })
    .then(() =>
      ensureSaasSchemaAndSeed().catch((err) => {
        console.error('[SaaS Schema & Seed Warning] Deferred:', err);
      }),
    )
    .then(() =>
      ensureAdminFromEnv().catch((err) => {
        console.error('[Startup Bootstrap Warning] Env admin sync skipped or deferred:', err);
      }),
    );

  const app = express();
  const isProd = process.env['NODE_ENV'] === 'production';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers compatible with iframe previews and PWA
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        const url = req.url || '';
        if (url.includes('/webhooks/')) {
          (req as typeof req & { rawBody?: string }).rawBody = buf.toString('utf8');
        }
      },
    }),
  );
  app.use(
    express.urlencoded({
      extended: true,
      limit: '2mb',
      verify: (req, _res, buf) => {
        const url = req.url || '';
        if (url.includes('/webhooks/')) {
          (req as typeof req & { rawBody?: string }).rawBody = buf.toString('utf8');
        }
      },
    }),
  );

  // Never cache authentication or initial setup status responses
  app.use('/api/auth', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Sliding-window rate limiters for auth, public, & webhook endpoints
  app.use('/api/auth', createRateLimiter(30, 60_000));
  app.use('/api/public', createRateLimiter(90, 60_000));
  app.use('/api/webhooks', createRateLimiter(120, 60_000));

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({
        status: 'ok',
        database: 'connected',
        environment: isProd ? 'production' : 'development',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Healthcheck DB failure:', err);
      res.status(503).json({
        status: 'degraded',
        database: 'disconnected',
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.use('/api', async (_req, _res, next) => {
    await bootstrapReady;
    next();
  });

  app.use('/api', createSaasRouter());
  app.use('/api', createApiRouter());

  // Fallback for unknown API routes so they never fall through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (!isProd) {
    // Self-unregister any stale dev service worker so fresh bundles always load cleanly
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
  })());
});
`);
    });

    // Serve a WebSocket-free /@vite/client shim when HMR is disabled so browsers
    // inside Cloud Run / iframe proxies never emit "[vite] Error: WebSocket closed without opened."
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const styleSheets = new Map();
export function updateStyle(id, content) {
  let style = styleSheets.get(id) || document.querySelector('style[data-vite-dev-id="' + id + '"]');
  if (!style) {
    style = document.createElement('style');
    style.type = 'text/css';
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
  styleSheets.set(id, style);
}
export function removeStyle(id) {
  const style = styleSheets.get(id) || document.querySelector('style[data-vite-dev-id="' + id + '"]');
  if (style) {
    style.remove();
    styleSheets.delete(id);
  }
}
export function injectQuery(url) { return url; }
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {
  close() { this.remove(); }
}
if (typeof customElements !== 'undefined' && !customElements.get('vite-error-overlay')) {
  customElements.define('vite-error-overlay', ErrorOverlay);
}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (!fs.existsSync(path.join(distPath, 'index.html'))) {
      console.warn('Warning: dist/index.html not found. Run "npm run build" before starting production server.');
    }
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js') || filePath.endsWith('registerSW.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Global Express error handler (never expose internal stack traces to clients)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    const message = err instanceof Error ? err.message.slice(0, 500) : 'Unhandled server error';
    void db
      .insert(errorLogs)
      .values({
        level: 'error',
        source: 'api',
        method: req.method,
        path: req.originalUrl?.split('?')[0] || req.path || '',
        statusCode: 500,
        message,
      })
      .catch(() => {});
    if (res.headersSent) return;
    res.status(500).json({ error: 'Internal server error. Please try again.' });
  });

  const port = Number(process.env['PORT'] || 3000);
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`VyaparFlow GST server running (${isProd ? 'production' : 'dev'}) on http://0.0.0.0:${port}`);
    startEmailScheduler();
    startRenewalScheduler();
    startRecurringScheduler();
    startSaasLifecycleScheduler();
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down gracefully...`);
    stopEmailScheduler();
    stopRenewalScheduler();
    stopRecurringScheduler();
    stopSaasLifecycleScheduler();
    server.close(async () => {
      try {
        await pool.end();
      } catch (err) {
        console.error('Error closing DB pool:', err);
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

bootstrapServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
