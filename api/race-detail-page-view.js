/**
 * Server-side gate for race detail page-view analytics (bot filtering).
 */

import { requestLooksLikeBot } from '../src/lib/botDetection.mjs';

function rpcBody(payload) {
  return {
    p_site_key: payload.siteKey,
    p_site_name: payload.siteName,
    p_country_code: payload.countryCode,
    p_locale: payload.localeCode,
    p_domain_name: payload.domainName,
    p_page_path: payload.pagePath ?? null,
    p_page_url: payload.pageUrl ?? null,
    p_referrer: payload.referrer ?? null,
  };
}

export async function postRaceDetailPageView(
  { headers, body },
  { supabaseUrl, serviceKey, fetchImpl = fetch } = {},
) {
  if (requestLooksLikeBot(headers)) {
    return { ok: true, filtered: true, status: 204 };
  }

  const payload = body && typeof body === 'object' ? body : null;
  if (
    !payload ||
    !String(payload.siteKey ?? '').trim() ||
    !String(payload.countryCode ?? '').trim() ||
    !String(payload.domainName ?? '').trim()
  ) {
    return { ok: false, status: 400, error: 'invalid_payload' };
  }

  const url = String(supabaseUrl ?? '').trim();
  const key = String(serviceKey ?? '').trim();
  if (!url || !key) {
    return { ok: false, status: 500, error: 'supabase_unconfigured' };
  }

  const endpoint = `${url.replace(/\/$/, '')}/rest/v1/rpc/record_race_detail_page_view`;
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      apikey: key,
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(rpcBody(payload)),
  });

  if (response.ok) {
    return { ok: true, filtered: false, status: 204 };
  }

  return { ok: false, status: 502, error: 'rpc_failed' };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const result = await postRaceDetailPageView(req, {
    supabaseUrl: process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL,
    serviceKey:
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY,
  });

  if (result.filtered) {
    return res.status(204).end();
  }
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error ?? 'request_failed' });
  }
  return res.status(204).end();
}