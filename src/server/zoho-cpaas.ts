export type ZohoCpaasRegion = 'in' | 'com' | 'zeptomail_com' | 'eu' | 'au' | 'ca' | 'jp';

export interface ZohoCpaasRegionInfo {
  id: ZohoCpaasRegion;
  label: string;
  endpoint: string;
}

/**
 * Strict allowlist of official Zoho CPaaS / ZeptoMail v1.1 send endpoints.
 * Prevents SSRF by never fetching arbitrary user-supplied URLs.
 */
export const ZOHO_CPAAS_REGIONS: ReadonlyArray<ZohoCpaasRegionInfo> = [
  { id: 'in', label: 'India (api.zeptomail.in)', endpoint: 'https://api.zeptomail.in/v1.1/email' },
  { id: 'com', label: 'Global CPaaS (cpaas.zoho.com)', endpoint: 'https://cpaas.zoho.com/v1.1/email' },
  { id: 'zeptomail_com', label: 'US ZeptoMail (api.zeptomail.com)', endpoint: 'https://api.zeptomail.com/v1.1/email' },
  { id: 'eu', label: 'Europe (api.zeptomail.eu)', endpoint: 'https://api.zeptomail.eu/v1.1/email' },
  { id: 'au', label: 'Australia (api.zeptomail.com.au)', endpoint: 'https://api.zeptomail.com.au/v1.1/email' },
  { id: 'ca', label: 'Canada (api.zeptomail.ca)', endpoint: 'https://api.zeptomail.ca/v1.1/email' },
  { id: 'jp', label: 'Japan (api.zeptomail.jp)', endpoint: 'https://api.zeptomail.jp/v1.1/email' },
] as const;

const REGION_ENDPOINT_MAP: Record<ZohoCpaasRegion, string> = Object.fromEntries(
  ZOHO_CPAAS_REGIONS.map((r) => [r.id, r.endpoint]),
) as Record<ZohoCpaasRegion, string>;

export function normalizeZohoCpaasRegion(raw: unknown): ZohoCpaasRegion {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().toLowerCase();
    if (cleaned in REGION_ENDPOINT_MAP) {
      return cleaned as ZohoCpaasRegion;
    }
    if (cleaned === 'us' || cleaned === 'zeptomail.com') return 'zeptomail_com';
    if (cleaned === 'cpaas.zoho.com' || cleaned === 'global') return 'com';
    if (cleaned === 'zeptomail.in' || cleaned === 'india') return 'in';
    if (cleaned === 'zeptomail.eu' || cleaned === 'europe') return 'eu';
    if (cleaned === 'zeptomail.com.au' || cleaned === 'australia') return 'au';
    if (cleaned === 'zeptomail.ca' || cleaned === 'canada') return 'ca';
    if (cleaned === 'zeptomail.jp' || cleaned === 'japan') return 'jp';
  }
  return 'in';
}

export function getZohoCpaasEndpoint(region: unknown): string {
  return REGION_ENDPOINT_MAP[normalizeZohoCpaasRegion(region)];
}

/**
 * Accepts tokens pasted with or without the "Zoho-enczapikey " prefix and strips surrounding quotes/whitespace.
 */
export function normalizeZohoCpaasAuthHeader(rawApiKey: string): string {
  let token = rawApiKey.trim();
  if (
    token.length >= 2 &&
    ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'")))
  ) {
    token = token.slice(1, -1).trim();
  }
  token = token.replace(/^Zoho-enczapikey\s+/i, '').trim();
  if (!token) return '';
  return `Zoho-enczapikey ${token}`;
}

export function parseSenderIdentity(
  rawFrom: string,
  fallbackName = 'VyaparFlow GST',
): { address: string; name: string } {
  const cleaned = rawFrom.replace(/[\r\n]+/g, ' ').trim();
  const angleMatch = cleaned.match(/^(?:"?([^"<]+?)"?\s*)?<([^>\s]+@[^>\s]+)>$/);
  if (angleMatch) {
    return {
      name: (angleMatch[1] || fallbackName).trim(),
      address: angleMatch[2]!.trim(),
    };
  }
  return {
    address: cleaned,
    name: fallbackName.replace(/[\r\n]+/g, ' ').trim() || 'VyaparFlow GST',
  };
}

function parseAddressList(raw: string | undefined): Array<{ email_address: { address: string } }> {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => parseSenderIdentity(entry, '').address)
    .filter((addr) => addr.includes('@') && !addr.includes(' '))
    .map((address) => ({ email_address: { address } }));
}

export interface ZohoCpaasSendParams {
  region?: unknown;
  apiKey: string;
  fromEmail: string;
  fromName?: string;
  to: string;
  cc?: string;
  bcc?: string;
  replyTo?: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
  clientReference?: string;
  timeoutMs?: number;
}

export interface ZohoCpaasSendResult {
  ok: boolean;
  statusCode: number;
  endpoint: string;
  messageId: string;
  requestId: string;
  error?: string;
}

export function buildZohoCpaasPayload(params: ZohoCpaasSendParams): Record<string, unknown> {
  const sender = parseSenderIdentity(params.fromEmail, params.fromName || 'VyaparFlow GST');
  const toList = parseAddressList(params.to);
  const ccList = parseAddressList(params.cc);
  const bccList = parseAddressList(params.bcc);
  const replyToList = parseAddressList(params.replyTo).map((item) => ({
    address: item.email_address.address,
  }));

  const payload: Record<string, unknown> = {
    from: {
      address: sender.address,
      name: sender.name,
    },
    to: toList,
    subject: params.subject.replace(/[\r\n]+/g, ' ').trim(),
    htmlbody: params.htmlBody,
  };

  if (params.textBody && params.textBody.trim()) {
    payload['textbody'] = params.textBody;
  }
  if (ccList.length > 0) {
    payload['cc'] = ccList;
  }
  if (bccList.length > 0) {
    payload['bcc'] = bccList;
  }
  if (replyToList.length > 0) {
    payload['reply_to'] = replyToList;
  }
  if (params.clientReference && params.clientReference.trim()) {
    payload['client_reference'] = params.clientReference.trim().slice(0, 64);
  }

  return payload;
}

function extractZohoErrorMessage(bodyText: string, statusCode: number): string {
  try {
    const json = JSON.parse(bodyText) as {
      error?: { message?: string; details?: Array<{ message?: string; target?: string }> };
      message?: string;
    };
    const detail = json.error?.details?.[0]?.message;
    const baseMsg = json.error?.message || json.message;
    if (baseMsg && detail) return `Zoho CPaaS HTTP ${statusCode}: ${baseMsg} (${detail})`;
    if (baseMsg) return `Zoho CPaaS HTTP ${statusCode}: ${baseMsg}`;
    if (detail) return `Zoho CPaaS HTTP ${statusCode}: ${detail}`;
  } catch {
    // Non-JSON error response
  }
  const snippet = bodyText.replace(/\s+/g, ' ').trim().slice(0, 200);
  return snippet ? `Zoho CPaaS HTTP ${statusCode}: ${snippet}` : `Zoho CPaaS HTTP ${statusCode}`;
}

export async function sendZohoCpaasEmail(
  params: ZohoCpaasSendParams,
  fetchImpl: typeof fetch = fetch,
): Promise<ZohoCpaasSendResult> {
  const endpoint = getZohoCpaasEndpoint(params.region);
  const authHeader = normalizeZohoCpaasAuthHeader(params.apiKey);

  if (!authHeader) {
    return {
      ok: false,
      statusCode: 0,
      endpoint,
      messageId: '',
      requestId: '',
      error: 'Zoho CPaaS Mail Agent Token is missing.',
    };
  }

  const payload = buildZohoCpaasPayload(params);
  const fromAddr = (payload['from'] as { address?: string })?.address || '';
  if (!fromAddr || !fromAddr.includes('@')) {
    return {
      ok: false,
      statusCode: 0,
      endpoint,
      messageId: '',
      requestId: '',
      error: 'Verified Zoho CPaaS From Email address is required.',
    };
  }
  if ((payload['to'] as unknown[]).length === 0) {
    return {
      ok: false,
      statusCode: 0,
      endpoint,
      messageId: '',
      requestId: '',
      error: 'Valid recipient email address is required.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 15_000);

  try {
    const resp = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const rawText = await resp.text();
    if (!resp.ok) {
      return {
        ok: false,
        statusCode: resp.status,
        endpoint,
        messageId: '',
        requestId: '',
        error: extractZohoErrorMessage(rawText, resp.status),
      };
    }

    let requestId = '';
    let messageId = '';
    try {
      const parsed = JSON.parse(rawText) as {
        request_id?: string;
        data?: Array<{ code?: string; message?: string; additional_info?: unknown[] }>;
      };
      requestId = String(parsed.request_id || '');
      messageId = requestId || `zcpaas_${Date.now()}`;
    } catch {
      messageId = `zcpaas_${Date.now()}`;
    }

    return {
      ok: true,
      statusCode: resp.status,
      endpoint,
      messageId,
      requestId,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Zoho CPaaS API request timed out.'
        : err instanceof Error
          ? err.message
          : 'Zoho CPaaS API request failed.';
    return {
      ok: false,
      statusCode: 0,
      endpoint,
      messageId: '',
      requestId: '',
      error: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}
