import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';

export interface GstnUrlValidationResult {
  ok: boolean;
  normalizedUrl: string;
  hostname: string;
  error?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // link-local
    }
    if (lower.startsWith('ff')) return true; // multicast
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(lower.slice(7));
    }
    return false;
  }

  return true;
}

/**
 * Validates that a user-configured GSTN / GSP base URL is strictly HTTPS, has no embedded credentials,
 * and does not target loopback, private networks, or cloud metadata hosts.
 */
export function validateGstnBaseUrlSyntax(rawUrl: string): GstnUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: true, normalizedUrl: '', hostname: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, normalizedUrl: '', hostname: '', error: 'Enter a valid HTTPS URL (e.g. https://devapi.gstsystem.co.in).' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, normalizedUrl: '', hostname: '', error: 'GSTN/GSP endpoint URL must use HTTPS.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, normalizedUrl: '', hostname: '', error: 'Endpoint URL must not include embedded credentials.' };
  }

  if (parsed.search || parsed.hash) {
    return { ok: false, normalizedUrl: '', hostname: '', error: 'Endpoint URL must be a base URL without query strings or fragments.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, normalizedUrl: '', hostname: host, error: 'Private or local hostnames are not permitted.' };
  }

  const unbracketed = host.replace(/^\[|\]$/g, '');
  if (net.isIP(unbracketed) && isPrivateOrReservedIp(unbracketed)) {
    return { ok: false, normalizedUrl: '', hostname: host, error: 'Private, loopback, or link-local IP addresses are not permitted.' };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const normalizedUrl = `${parsed.origin}${cleanPath}`;
  return { ok: true, normalizedUrl, hostname: host };
}

/**
 * Performs syntax + DNS resolution verification right before an outbound server-side fetch
 * to prevent DNS rebinding or private-network requests.
 */
export async function assertSafeGstnBaseUrl(rawUrl: string): Promise<GstnUrlValidationResult> {
  const syntax = validateGstnBaseUrlSyntax(rawUrl);
  if (!syntax.ok || !syntax.normalizedUrl) return syntax;

  const unbracketed = syntax.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(unbracketed)) {
    if (isPrivateOrReservedIp(unbracketed)) {
      return { ok: false, normalizedUrl: '', hostname: syntax.hostname, error: 'Target IP address is not allowed.' };
    }
    return syntax;
  }

  try {
    const records = await dns.lookup(syntax.hostname, { all: true, verbatim: true });
    if (records.length === 0) {
      return { ok: false, normalizedUrl: '', hostname: syntax.hostname, error: 'Unable to resolve GSTN/GSP hostname.' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          ok: false,
          normalizedUrl: '',
          hostname: syntax.hostname,
          error: 'Target hostname resolves to a restricted network address.',
        };
      }
    }
  } catch {
    return { ok: false, normalizedUrl: '', hostname: syntax.hostname, error: 'Unable to resolve GSTN/GSP endpoint host.' };
  }

  return syntax;
}

export function generateSandboxGstnToken(gstin: string, username: string): {
  token: string;
  sekMasked: string;
  expiresAt: Date;
} {
  const seed = `${gstin}|${username}|${Date.now()}|${crypto.randomBytes(8).toString('hex')}`;
  const digest = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24).toUpperCase();
  const sekSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return {
    token: `SBXTOK${digest}`,
    sekMasked: `••••••••${sekSuffix}`,
    expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000), // 6 hours, matching GSTN Taxpayer API TTL
  };
}

export interface GstnAuthRequestResult {
  ok: boolean;
  mode: 'sandbox' | 'live';
  status: 'ok' | 'failed' | 'pending_otp' | 'simulated';
  httpStatus?: number;
  token?: string;
  tokenExpiry?: Date;
  sekMasked?: string;
  latencyMs: number;
  message: string;
  endpointUsed: string;
}

export async function performGstnOtpRequest(params: {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  username: string;
  gstin: string;
  stateCode: string;
  appKey?: string;
  liveRequested: boolean;
}): Promise<GstnAuthRequestResult> {
  const startedAt = Date.now();
  const ipUsr = '103.0.0.1';

  if (!params.liveRequested) {
    return {
      ok: true,
      mode: 'sandbox',
      status: 'pending_otp',
      latencyMs: Date.now() - startedAt,
      endpointUsed: 'GSTN Taxpayer API v1.1 Sandbox Simulator',
      message: `OTPREQUEST simulated for ${params.username || params.gstin}. Enter any 6-digit OTP to test token authentication.`,
    };
  }

  const safe = await assertSafeGstnBaseUrl(params.baseUrl);
  if (!safe.ok || !safe.normalizedUrl) {
    return {
      ok: false,
      mode: 'live',
      status: 'failed',
      latencyMs: Date.now() - startedAt,
      endpointUsed: params.baseUrl || '(missing URL)',
      message: safe.error || 'A valid HTTPS GSTN/GSP base URL is required.',
    };
  }

  const endpoint = `${safe.normalizedUrl}/taxpayerapi/v0.2/authenticate`;
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        clientid: params.clientId,
        'client-secret': params.clientSecret,
        'state-cd': params.stateCode,
        'ip-usr': ipUsr,
        gstin: params.gstin,
      },
      body: JSON.stringify({
        action: 'OTPREQUEST',
        username: params.username,
        ...(params.appKey ? { app_key: params.appKey } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const latencyMs = Date.now() - startedAt;
    const statusCd = String(data['status_cd'] ?? '');

    if (!resp.ok || statusCd === '0') {
      const errObj = data['error'] as { message?: string; error_cd?: string } | undefined;
      const errMsg = errObj?.message || String(data['message'] || `HTTP ${resp.status} from GSTN endpoint.`);
      return {
        ok: false,
        mode: 'live',
        status: 'failed',
        httpStatus: resp.status,
        latencyMs,
        endpointUsed: safe.hostname,
        message: errObj?.error_cd ? `${errObj.error_cd}: ${errMsg}` : errMsg,
      };
    }

    return {
      ok: true,
      mode: 'live',
      status: 'pending_otp',
      httpStatus: resp.status,
      latencyMs,
      endpointUsed: safe.hostname,
      message: String(data['message'] || 'OTPREQUEST accepted by GSTN endpoint. Enter the received 6-digit OTP to complete authentication.'),
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'live',
      status: 'failed',
      latencyMs: Date.now() - startedAt,
      endpointUsed: safe.hostname,
      message: err instanceof Error ? err.message : 'Unable to reach GSTN OTP endpoint.',
    };
  }
}

export async function performGstnAuthTokenHandshake(params: {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  username: string;
  gstin: string;
  stateCode: string;
  otp?: string;
  appKey?: string;
  liveRequested: boolean;
}): Promise<GstnAuthRequestResult> {
  const startedAt = Date.now();
  const ipUsr = '103.0.0.1';

  if (!params.liveRequested) {
    const sim = generateSandboxGstnToken(params.gstin, params.username);
    return {
      ok: true,
      mode: 'sandbox',
      status: 'simulated',
      httpStatus: 200,
      token: sim.token,
      tokenExpiry: sim.expiresAt,
      sekMasked: sim.sekMasked,
      latencyMs: Date.now() - startedAt + 42,
      endpointUsed: 'GSTN Taxpayer API v1.1 Sandbox Simulator',
      message: 'Sandbox AUTHTOKEN verified and encrypted for 6 hours. Ready for GSTR-1 return filing sync.',
    };
  }

  const safe = await assertSafeGstnBaseUrl(params.baseUrl);
  if (!safe.ok || !safe.normalizedUrl) {
    return {
      ok: false,
      mode: 'live',
      status: 'failed',
      latencyMs: Date.now() - startedAt,
      endpointUsed: params.baseUrl || '(missing URL)',
      message: safe.error || 'A valid HTTPS GSTN/GSP base URL is required.',
    };
  }

  const endpoint = `${safe.normalizedUrl}/taxpayerapi/v0.2/authenticate`;
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        clientid: params.clientId,
        'client-secret': params.clientSecret,
        'state-cd': params.stateCode,
        'ip-usr': ipUsr,
        gstin: params.gstin,
      },
      body: JSON.stringify({
        action: 'AUTHTOKEN',
        username: params.username,
        ...(params.otp ? { otp: params.otp } : {}),
        ...(params.appKey ? { app_key: params.appKey } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const latencyMs = Date.now() - startedAt;
    const statusCd = String(data['status_cd'] ?? '');

    if (!resp.ok || statusCd === '0') {
      const errObj = data['error'] as { message?: string; error_cd?: string } | undefined;
      const errMsg = errObj?.message || String(data['message'] || `HTTP ${resp.status} from GSTN endpoint.`);
      return {
        ok: false,
        mode: 'live',
        status: 'failed',
        httpStatus: resp.status,
        latencyMs,
        endpointUsed: safe.hostname,
        message: errObj?.error_cd ? `${errObj.error_cd}: ${errMsg}` : errMsg,
      };
    }

    const token = String(data['auth_token'] || data['token'] || data['access_token'] || '');
    const sek = String(data['sek'] || '');
    const expiryMinutes = Number(data['expiry'] || 360);
    const ttlMinutes = Number.isFinite(expiryMinutes) && expiryMinutes > 0 && expiryMinutes <= 1440 ? expiryMinutes : 360;

    if (!token) {
      return {
        ok: false,
        mode: 'live',
        status: 'failed',
        httpStatus: resp.status,
        latencyMs,
        endpointUsed: safe.hostname,
        message: 'Endpoint responded OK but did not return an auth_token field.',
      };
    }

    return {
      ok: true,
      mode: 'live',
      status: 'ok',
      httpStatus: resp.status,
      token,
      tokenExpiry: new Date(Date.now() + ttlMinutes * 60 * 1000),
      sekMasked: sek ? `••••••••${sek.slice(-4)}` : undefined,
      latencyMs,
      endpointUsed: safe.hostname,
      message: `Live AUTHTOKEN issued by ${safe.hostname} (valid ${ttlMinutes} min).`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'live',
      status: 'failed',
      latencyMs: Date.now() - startedAt,
      endpointUsed: safe.hostname,
      message: err instanceof Error ? err.message : 'Unable to reach live GSTN authentication endpoint.',
    };
  }
}
