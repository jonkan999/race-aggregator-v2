import assert from 'node:assert/strict';
import test from 'node:test';
import { postNewsletterPopupEvent } from '../api/newsletter-popup-event.js';

const basePayload = {
  eventType: 'eligible_session',
  popupVariant: 'standard',
  popupSurface: 'race-list',
  popupContext: 'race-list',
  triggerType: 'session_eligible',
  siteKey: 'se-test',
  siteName: 'Test',
  countryCode: 'se',
  localeCode: 'sv',
};

test('newsletter popup API returns 204 for Meta crawler without calling Supabase', async () => {
  let rpcCalls = 0;
  const result = await postNewsletterPopupEvent(
    {
      headers: { 'user-agent': 'meta-externalagent/1.1' },
      body: basePayload,
    },
    {
      supabaseUrl: 'https://example.supabase.co',
      serviceKey: 'service-key',
      fetchImpl: async () => {
        rpcCalls += 1;
        return new Response('{}', { status: 200 });
      },
    },
  );

  assert.equal(result.filtered, true);
  assert.equal(result.status, 204);
  assert.equal(rpcCalls, 0);
});

test('newsletter popup API forwards a normal browser user agent to Supabase', async () => {
  let seenBody = null;
  const result = await postNewsletterPopupEvent(
    {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      },
      body: basePayload,
    },
    {
      supabaseUrl: 'https://example.supabase.co',
      serviceKey: 'service-key',
      fetchImpl: async (_url, init) => {
        seenBody = JSON.parse(init.body);
        return new Response('null', { status: 200 });
      },
    },
  );

  assert.equal(result.filtered, false);
  assert.equal(result.status, 204);
  assert.equal(seenBody.p_event_type, 'eligible_session');
  assert.equal(seenBody.p_site_key, 'se-test');
});