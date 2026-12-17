import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cardImageAttrs } from '../src/lib/raceCardImage.ts';
import { checkLcpCardImages, firstListCardImageTag } from '../scripts/check-lcp-card-image.mjs';

const eager = `<img src="/common_images/road-1-optimized.webp" class="background-img" width="800" height="533" loading="eager" fetchpriority="high">`;
const page = (body) =>
  `<html><body><div id="race-cards-container">${body}</div></body></html>`;

test('first list card is eager with fetchpriority high only on index 0', () => {
  assert.equal(cardImageAttrs('/common_images/road-1-optimized.webp', 0).loading, 'eager');
  assert.equal(cardImageAttrs('/common_images/road-1-optimized.webp', 0).fetchPriority, 'high');
  assert.equal(cardImageAttrs('/common_images/road-1-optimized.webp', 1).loading, 'eager');
  assert.equal(cardImageAttrs('/common_images/road-1-optimized.webp', 1).fetchPriority, undefined);
  assert.equal(cardImageAttrs('/common_images/road-1-optimized.webp', 2).loading, 'lazy');
});

test('lcp card build check rejects lazy first image', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lcp-'));
  writeFileSync(
    path.join(dir, 'index.html'),
    page(`<img class="background-img" src="/common_images/road-1-optimized.webp" loading="lazy" width="600" height="400">`),
  );
  assert.equal(checkLcpCardImages(dir).offenders.length, 1);
  writeFileSync(path.join(dir, 'index.html'), page(eager));
  assert.equal(checkLcpCardImages(dir).offenders.length, 0);

  const reactDir = mkdtempSync(path.join(tmpdir(), 'lcp-react-'));
  writeFileSync(
    path.join(reactDir, 'index.html'),
    page(
      `<img class="background-img" src="/common_images/road-1-optimized.webp" loading="eager" fetchPriority="high" width="800" height="533">`,
    ),
  );
  assert.equal(checkLcpCardImages(reactDir).offenders.length, 0);
});