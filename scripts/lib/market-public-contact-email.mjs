import { readFileSync } from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const DEPLOY_CONFIG_PATH = path.join(REPO_ROOT, 'config/deploy-markets.json');

/** @typedef {{ marketCode: string; enabled: boolean; productionDomain: string }} DeployMarket */

export const BANNED_PUBLIC_EMAILS = [
  'loppkartan@gmail.com',
  'laufbewerbe@gmail.com',
  'laufrennen@gmail.com',
];

/**
 * @param {string} productionDomain
 * @returns {string}
 */
export function apexDomainFromProductionDomain(productionDomain) {
  return String(productionDomain ?? '')
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '');
}

/**
 * @returns {DeployMarket[]}
 */
export function loadEnabledDeployMarkets() {
  const doc = JSON.parse(readFileSync(DEPLOY_CONFIG_PATH, 'utf8'));
  return /** @type {DeployMarket[]} */ (
    doc.markets.filter((m) => m.enabled)
  );
}

/**
 * @param {string} marketCode
 * @returns {{ apex: string; joelEmail: string } | null}
 */
export function joelEmailForMarket(marketCode) {
  const market = loadEnabledDeployMarkets().find(
    (m) => m.marketCode === marketCode,
  );
  if (!market) return null;
  const apex = apexDomainFromProductionDomain(market.productionDomain);
  return { apex, joelEmail: `joel@${apex}` };
}

/**
 * @param {string} filePath
 * @returns {import('js-yaml').Document.Parsed}
 */
export function loadMarketYaml(filePath) {
  const text = readFileSync(filePath, 'utf8');
  return yaml.load(text);
}

/**
 * @param {unknown} doc
 * @returns {string | undefined}
 */
export function readContactPageEmail(doc) {
  const d = /** @type {Record<string, unknown>} */ (doc);
  const contact = d.contact;
  if (!contact || typeof contact !== 'object') return undefined;
  const content = /** @type {Record<string, unknown>} */ (contact).content;
  if (!content || typeof content !== 'object') return undefined;
  const email = /** @type {Record<string, unknown>} */ (content).email;
  if (!email || typeof email !== 'object') return undefined;
  const address = /** @type {Record<string, unknown>} */ (email).address;
  return typeof address === 'string' ? address : undefined;
}

/**
 * @param {unknown} doc
 * @returns {string | undefined}
 */
export function readPrivacyContactEmail(doc) {
  const d = /** @type {Record<string, unknown>} */ (doc);
  const privacy = d.privacy_page;
  if (!privacy || typeof privacy !== 'object') return undefined;
  const email = /** @type {Record<string, unknown>} */ (privacy).contact_email;
  return typeof email === 'string' ? email : undefined;
}

/**
 * @param {string} text
 * @returns {string[]}
 */
export function bannedEmailLeaksOutsideSupabaseAuth(text) {
  const leaks = [];
  for (const line of text.split('\n')) {
    if (/^\s*supabase_auth_email:/.test(line)) continue;
    for (const banned of BANNED_PUBLIC_EMAILS) {
      if (line.includes(banned)) {
        leaks.push(banned);
      }
    }
  }
  return [...new Set(leaks)];
}