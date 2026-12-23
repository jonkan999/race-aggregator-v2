import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveMarketDataRoot } from './market';
import { loadIndexYaml, type Locale } from './content';
import {
  trainingPlansProcessedLocaleCode,
  trainingPlansProcessedLocaleFallbacks,
} from './trainingPlansLocale.shared.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function countriesRoot(): string {
  return resolveMarketDataRoot(path.join(repoRoot, 'data', 'countries'));
}

export function trainingPlansLocaleCode(countryCode: string, locale: Locale): string {
  const nativeContent = loadIndexYaml(countryCode, 'native') as Record<string, unknown>;
  return trainingPlansProcessedLocaleCode({ countryCode, nativeContent, locale });
}

export function trainingPlansFilename(countryCode: string, locale: Locale): string {
  return `training_plans_processed_${trainingPlansLocaleCode(countryCode, locale)}.json`;
}

export function resolveTrainingPlansPath(countryCode: string, locale: Locale): string {
  return path.join(countriesRoot(), countryCode, 'json', trainingPlansFilename(countryCode, locale));
}

export function trainingPlansDataUrl(locale: Locale): string {
  return `/json/training-plans/${locale}.json`;
}

function resolveExistingTrainingPlansPath(countryCode: string, locale: Locale): string | null {
  const nativeContent = loadIndexYaml(countryCode, 'native') as Record<string, unknown>;
  const dir = path.join(countriesRoot(), countryCode, 'json');
  for (const suffix of trainingPlansProcessedLocaleFallbacks({ countryCode, nativeContent, locale })) {
    const filePath = path.join(dir, `training_plans_processed_${suffix}.json`);
    if (fs.existsSync(filePath)) return filePath;
  }
  return null;
}

export function readTrainingPlansJson(countryCode: string, locale: Locale): string | null {
  const filePath = resolveExistingTrainingPlansPath(countryCode, locale);
  if (filePath == null) return null;
  return fs.readFileSync(filePath, 'utf8');
}