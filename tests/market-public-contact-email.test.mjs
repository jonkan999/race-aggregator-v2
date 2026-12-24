import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  BANNED_PUBLIC_EMAILS,
  apexDomainFromProductionDomain,
  bannedEmailLeaksOutsideSupabaseAuth,
  joelEmailForMarket,
  loadEnabledDeployMarkets,
  loadMarketYaml,
  readContactPageEmail,
  readPrivacyContactEmail,
} from '../scripts/lib/market-public-contact-email.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const countriesRoot = path.join(REPO_ROOT, 'data/countries');

test('enabled deploy markets define apex domains and public Joel contact emails', () => {
  const markets = loadEnabledDeployMarkets();
  assert.equal(markets.length, 27);

  const se = markets.find((m) => m.marketCode === 'se');
  assert.ok(se);
  assert.equal(apexDomainFromProductionDomain(se.productionDomain), 'loppkartan.se');

  for (const market of markets) {
    const apex = apexDomainFromProductionDomain(market.productionDomain);
    assert.ok(apex.length > 0, market.marketCode);
    const { joelEmail } = joelEmailForMarket(market.marketCode);
    assert.equal(joelEmail, `joel@${apex}`);
  }
});

test('non-SE enabled markets use Joel apex emails for native and English contact + privacy', () => {
  const markets = loadEnabledDeployMarkets();
  const failures = [];

  for (const market of markets) {
    const code = market.marketCode;
    if (code === 'se') continue;

    const expected = joelEmailForMarket(code)?.joelEmail;
    assert.ok(expected, code);

    for (const file of ['index.yaml', 'merged_index_int.yaml']) {
      const filePath = path.join(countriesRoot, code, file);
      if (!existsSync(filePath)) {
        failures.push(`${code}: missing ${file}`);
        continue;
      }
      const text = readFileSync(filePath, 'utf8');
      const doc = loadMarketYaml(filePath);

      const contactEmail = readContactPageEmail(doc);
      if (contactEmail !== expected) {
        failures.push(
          `${code}/${file}: contact.content.email.address is ${contactEmail ?? '(missing)'}, expected ${expected}`,
        );
      }

      const privacyEmail = readPrivacyContactEmail(doc);
      if (privacyEmail !== expected) {
        failures.push(
          `${code}/${file}: privacy_page.contact_email is ${privacyEmail ?? '(missing)'}, expected ${expected}`,
        );
      }

      const footer = doc?.footer;
      if (footer && typeof footer === 'object' && 'contact_email' in footer) {
        const footerEmail = footer.contact_email;
        if (footerEmail !== expected) {
          failures.push(
            `${code}/${file}: footer.contact_email is ${footerEmail ?? '(missing)'}, expected ${expected}`,
          );
        }
      }

      const leaks = bannedEmailLeaksOutsideSupabaseAuth(text);
      if (leaks.length > 0) {
        failures.push(`${code}/${file}: banned public email leak -> ${leaks.join(', ')}`);
      }
    }
  }

  assert.equal(failures.length, 0, failures.join('\n'));
});

test('Sweden retains loppkartan@gmail.com for public contact and privacy', () => {
  const expected = 'loppkartan@gmail.com';
  for (const file of ['index.yaml', 'merged_index_int.yaml']) {
    const filePath = path.join(countriesRoot, 'se', file);
    const doc = loadMarketYaml(filePath);
    assert.equal(readContactPageEmail(doc), expected, file);
    assert.equal(readPrivacyContactEmail(doc), expected, file);
  }
});

test('banned email list stays stable for contract tests', () => {
  assert.deepEqual(BANNED_PUBLIC_EMAILS, [
    'loppkartan@gmail.com',
    'laufbewerbe@gmail.com',
    'laufrennen@gmail.com',
  ]);
});