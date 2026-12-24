import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isBotUserAgent,
  requestLooksLikeBot,
} from '../src/lib/botDetection.mjs';

test('filters Meta and common crawler user agents', () => {
  assert.equal(isBotUserAgent('meta-externalagent/1.1'), true);
  assert.equal(isBotUserAgent('facebookexternalhit/1.1'), true);
  assert.equal(isBotUserAgent('facebot/1.0'), true);
  assert.equal(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.equal(isBotUserAgent('Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36'), false);
});

test('requestLooksLikeBot checks headers beyond user-agent', () => {
  assert.equal(
    requestLooksLikeBot({
      'user-agent': 'Mozilla/5.0 Chrome/120.0.0.0',
      'x-purpose': 'preview',
    }),
    true,
  );
  assert.equal(
    requestLooksLikeBot({
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    }),
    false,
  );
  assert.equal(
    requestLooksLikeBot({
      'user-agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
      'x-fb-http-engine': 'Liger',
    }),
    false,
    'Facebook in-app browser must not be treated as a bot',
  );
});