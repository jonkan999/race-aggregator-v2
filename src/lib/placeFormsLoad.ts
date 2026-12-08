/**
 * Server-only loader for `place_forms.yaml`. Do not import this from client islands.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { resolveMarketDataRoot } from './market';
import type { PlaceForms } from './placePhrases';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cache = new Map<string, PlaceForms | null>();

function countriesDir(): string {
  return resolveMarketDataRoot(path.join(repoRoot, 'data', 'countries'));
}

export function loadPlaceForms(countryCode: string): PlaceForms | null {
  const code = countryCode.trim().toLowerCase();
  if (cache.has(code)) return cache.get(code) ?? null;
  const file = path.join(countriesDir(), code, 'place_forms.yaml');
  if (!fs.existsSync(file)) {
    cache.set(code, null);
    return null;
  }
  const parsed = yaml.load(fs.readFileSync(file, 'utf8')) as PlaceForms | null;
  const forms = parsed && typeof parsed === 'object' ? parsed : null;
  cache.set(code, forms);
  return forms;
}
