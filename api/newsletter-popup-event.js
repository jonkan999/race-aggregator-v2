/**
 * Server-side gate for newsletter popup analytics before Supabase RPC.
 * Filters bots by User-Agent and common crawler headers; uses service role server-side.
 */

import { requestLooksLikeBot } from '../src/lib/botDetection.mjs';

const ALLOWED_EVENT_TYPES = new Set(['eligible_session', 'impression', 'dismiss', 'subscribe']);

function rpcBody(payload) {
  return {
    p_session_id: payload.sessionId ?? null,
    p_impression_id: payload.impressionId ?? null,
    p_event_type: payload.eventType,
    p_popup_variant: payload.popupVariant,
    p_popup_surface: payload.popupSurface,
    p_popup_context: payload.popupContext,
    p_trigger_type: payload.triggerType,
    p_site_key: payload.siteKey,
    p_site_name: payload.siteName,
    p_country_code: payload.countryCode,
    p_locale: payload.localeCode,
    p_page_path: payload.pagePath ?? null,
    p_page_url: payload.pageUrl ?? null,
    p_referrer: payload.referrer ?? null,
    p_context_data: payload.contextData ?? {},
    p_meta: payload.meta ?? {},
  };
}

export async function postNewsletterPopupEvent(
  { headers, body },
  { supabaseUrl, serviceKey, fetchImpl = fetch } = {},
) {
  if (requestLooksLikeBot(headers)) {
    return { ok: true, filtered: true, status: 204 };
  }

  const payload = body && typeof body === 'object' ? body : null;
  if (!payload || !ALLOWED_EVENT_TYPES.has(String(payload.eventType ?? ''))) {
    return { ok: false, status: 400, error: 'invalid_event' };
  }
  if (!String(payload.siteKey ?? '').trim() || !String(payload.popupVariant ?? '').trim()) {
    return { ok: false, status: 400, error: 'invalid_payload' };
  }

  const url = String(supabaseUrl ?? '').trim();
  const key = String(serviceKey ?? '').trim();
  if (!url || !key) {
    return { ok: false, status: 500, error: 'supabase_unconfigured' };
  }

  const endpoint = `${url.replace(/\/$/, '')}/rest/v1/rpc/record_newsletter_popup_event`;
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

  const result = await postNewsletterPopupEvent(req, {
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