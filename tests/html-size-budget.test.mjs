import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  HTML_SIZE_BUDGET_BYTES,
  checkHtmlSizeBudget,
  formatHtmlBytes,
} from '../scripts/check-html-size-budget.mjs';

test('html size budget fails closed above 1.5 MB and ignores non-html files', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'html-budget-'));
  mkdirSync(path.join(dir, 'neighbors', 'pl'), { recursive: true });
  mkdirSync(path.join(dir, 'race-list-data'), { recursive: true });
  writeFileSync(path.join(dir, 'neighbors', 'pl', 'index.html'), 'x'.repeat(1_500_001));
  writeFileSync(path.join(dir, 'index.html'), '<html>ok</html>');
  writeFileSync(path.join(dir, 'race-list-data', 'deadbeef.json'), 'y'.repeat(2_000_000));

  const result = checkHtmlSizeBudget(dir);
  assert.equal(result.budgetBytes, HTML_SIZE_BUDGET_BYTES);
  assert.equal(result.budgetBytes, 1_500_000);
  assert.equal(result.offenders.length, 1);
  assert.match(result.offenders[0].file, /neighbors\/pl\/index\.html$/);
  assert.equal(result.files.length, 2);
  assert.equal(formatHtmlBytes(1_500_000), '1.50 MB');
});
