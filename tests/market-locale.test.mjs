import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  hasEnglishLocaleMirror,
  isNativeEnglishMarket,
} from '../src/lib/marketLocale.shared.mjs';

test('native English markets skip the /en/ locale mirror', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-locale-'));
  const gbDir = path.join(root, 'gb');
  fs.mkdirSync(gbDir, { recursive: true });
  fs.writeFileSync(
    path.join(gbDir, 'index.yaml'),
    'primary_language: en\ncountry_code: gb\ncountry_language_code: en-GB\n',
  );
  fs.writeFileSync(path.join(gbDir, 'merged_index_int.yaml'), 'country_code: gb\n');
  assert.equal(isNativeEnglishMarket(root, 'gb'), true);
  assert.equal(hasEnglishLocaleMirror(root, 'gb'), false);
});

test('bilingual markets keep merged_index_int as the English mirror', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-locale-'));
  const ptDir = path.join(root, 'pt');
  fs.mkdirSync(ptDir, { recursive: true });
  fs.writeFileSync(path.join(ptDir, 'index.yaml'), 'country_code: pt\ncountry_language_code: pt\n');
  fs.writeFileSync(path.join(ptDir, 'merged_index_int.yaml'), 'country_code: pt\n');
  assert.equal(isNativeEnglishMarket(root, 'pt'), false);
  assert.equal(hasEnglishLocaleMirror(root, 'pt'), true);
});