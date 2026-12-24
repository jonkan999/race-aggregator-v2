#!/usr/bin/env node
/**
 * One-shot maintenance: align public contact + privacy emails with deploy apex domains.
 * Run after editing market YAML sources (not for routine builds).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import {
  BANNED_PUBLIC_EMAILS,
  joelEmailForMarket,
  loadEnabledDeployMarkets,
} from './lib/market-public-contact-email.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const countriesRoot = path.join(REPO_ROOT, 'data/countries');

/**
 * @param {string} line
 * @param {string} joelEmail
 */
function patchContactOrPrivacyLine(line, joelEmail) {
  if (/^\s+address:\s/.test(line)) {
    return line.replace(/^\s+address:\s*.+$/, `      address: ${joelEmail}`);
  }
  if (/^\s+contact_email:\s/.test(line)) {
    return line.replace(/^\s+contact_email:\s*.+$/, `  contact_email: ${joelEmail}`);
  }
  return line;
}

/**
 * @param {string} filePath
 * @param {string} joelEmail
 */
function updateMarketYamlFile(filePath, joelEmail) {
  const lines = readFileSync(filePath, 'utf8').split('\n');
  const out = lines.map((line) => {
    if (/^\s*supabase_auth_email:/.test(line)) return line;
    if (/^\s+address:\s/.test(line) || /^\s+contact_email:\s/.test(line)) {
      return patchContactOrPrivacyLine(line, joelEmail);
    }
    if (/^\s*organizer_mail_placeholder:\s/.test(line)) {
      const value = line.split(':').slice(1).join(':').trim();
      const isBanned = BANNED_PUBLIC_EMAILS.includes(value);
      const isLegacyGmail =
        value.endsWith('@gmail.com') && value !== 'loppkartan@gmail.com';
      if (isBanned || value === 'loppkartan@gmail.com' || isLegacyGmail) {
        return 'organizer_mail_placeholder: info@organizer.com';
      }
    }
    return line;
  });
  writeFileSync(filePath, `${out.join('\n')}\n`, 'utf8');
}

let updated = 0;
for (const market of loadEnabledDeployMarkets()) {
  if (market.marketCode === 'se') continue;
  const joel = joelEmailForMarket(market.marketCode)?.joelEmail;
  if (!joel) {
    console.error(`Skip ${market.marketCode}: no joel email`);
    continue;
  }
  for (const file of ['index.yaml', 'merged_index_int.yaml']) {
    const filePath = path.join(countriesRoot, market.marketCode, file);
    if (!existsSync(filePath)) {
      console.error(`Missing ${filePath}`);
      continue;
    }
    updateMarketYamlFile(filePath, joel);
    updated += 1;
  }
}

console.log(`Updated ${updated} market YAML files.`);