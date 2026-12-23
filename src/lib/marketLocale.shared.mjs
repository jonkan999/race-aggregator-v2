import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

export function readIndexYamlDoc(countriesRoot, countryCode) {
  const file = path.join(countriesRoot, countryCode, 'index.yaml');
  if (!fs.existsSync(file)) return null;
  const doc = yaml.load(fs.readFileSync(file, 'utf8'));
  return doc && typeof doc === 'object' ? doc : null;
}

/** Markets whose only public locale is English at `/` (no `/en/` mirror). */
export function isNativeEnglishMarket(countriesRoot, countryCode) {
  const doc = readIndexYamlDoc(countriesRoot, countryCode);
  return String(doc?.primary_language ?? '').trim().toLowerCase() === 'en';
}

/** Whether this market ships a separate English site under `/en/`. */
export function hasEnglishLocaleMirror(countriesRoot, countryCode) {
  const code = String(countryCode ?? '').trim().toLowerCase();
  if (!code) return false;
  if (isNativeEnglishMarket(countriesRoot, code)) return false;
  return fs.existsSync(path.join(countriesRoot, code, 'merged_index_int.yaml'));
}