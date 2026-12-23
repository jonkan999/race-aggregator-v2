import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  trainingPlansProcessedLocaleCode,
  trainingPlansProcessedLocaleFallbacks,
} from '../src/lib/trainingPlansLocale.shared.mjs';
import { readTrainingPlansJson, trainingPlansLocaleCode } from '../src/lib/trainingPlans.ts';

test('trainingPlansProcessedLocaleCode resolves native English regional tags to en', () => {
  const gbNative = { primary_language: 'en', country_language_code: 'en-GB' };
  assert.equal(
    trainingPlansProcessedLocaleCode({ countryCode: 'gb', nativeContent: gbNative, locale: 'native' }),
    'en',
  );
  assert.equal(
    trainingPlansProcessedLocaleCode({ countryCode: 'gb', nativeContent: gbNative, locale: 'en' }),
    'en',
  );

  const ieNative = { primary_language: 'en', country_language_code: 'en-IE' };
  assert.equal(
    trainingPlansProcessedLocaleCode({ countryCode: 'ie', nativeContent: ieNative, locale: 'native' }),
    'en',
  );

  const enRegionalWithoutFlag = { country_language_code: 'en-GB' };
  assert.equal(
    trainingPlansProcessedLocaleCode({
      countryCode: 'gb',
      nativeContent: enRegionalWithoutFlag,
      locale: 'native',
    }),
    'en',
  );
});

test('trainingPlansProcessedLocaleCode keeps non-English language codes intact', () => {
  const pl = { country_language_code: 'pl', primary_language: 'pl' };
  assert.equal(
    trainingPlansProcessedLocaleCode({ countryCode: 'pl', nativeContent: pl, locale: 'native' }),
    'pl',
  );
  const cs = { country_language_code: 'cs' };
  assert.equal(
    trainingPlansProcessedLocaleCode({ countryCode: 'cz', nativeContent: cs, locale: 'native' }),
    'cs',
  );
});

test('content contract validation passes for native English gb', () => {
  const script = path.join(process.cwd(), 'scripts', 'validate-content-contract.mjs');
  const result = spawnSync(process.execPath, [script, 'gb'], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('runtime loader resolves gb and ie to training_plans_processed_en.json', () => {
  assert.equal(trainingPlansLocaleCode('gb', 'native'), 'en');
  assert.equal(trainingPlansLocaleCode('ie', 'native'), 'en');
  assert.ok(readTrainingPlansJson('gb', 'native'));
  assert.ok(readTrainingPlansJson('ie', 'native'));
});

test('trainingPlansProcessedLocaleFallbacks includes base language for regional codes', () => {
  const fallbacks = trainingPlansProcessedLocaleFallbacks({
    countryCode: 'gb',
    nativeContent: { country_language_code: 'en-GB' },
    locale: 'native',
  });
  assert.deepEqual(fallbacks, ['en']);
});