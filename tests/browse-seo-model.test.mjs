import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveOpenAiModel } from '../scripts/build-browse-seo-cache.mjs';

test('resolveOpenAiModel maps deprecated gpt-5-mini to a supported default', () => {
  assert.equal(
    resolveOpenAiModel({ seo_generation: { browse_model: 'gpt-5-mini' } }, ''),
    'gpt-4.1-mini',
  );
  assert.equal(resolveOpenAiModel({}, 'gpt-5-mini'), 'gpt-4.1-mini');
});

test('resolveOpenAiModel honors explicit override and env-style defaults', () => {
  assert.equal(resolveOpenAiModel({}, 'gpt-4o-mini'), 'gpt-4o-mini');
  assert.equal(resolveOpenAiModel({}, ''), 'gpt-4.1-mini');
});