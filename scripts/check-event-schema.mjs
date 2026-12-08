/**
 * Fail the build when a race page with an estimated date emits an Event,
 * or when any Event on a race page lacks eventStatus.
 *
 * Race pages carry `data-date-status` from the builder. Calendar ItemList
 * SportsEvent nodes are a different contract and are not part of this check.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EVENT_STATUS = new Set([
  'https://schema.org/EventScheduled',
  'https://schema.org/EventCancelled',
  'https://schema.org/EventPostponed',
  'https://schema.org/EventRescheduled',
  'http://schema.org/EventScheduled',
  'http://schema.org/EventCancelled',
  'http://schema.org/EventPostponed',
  'http://schema.org/EventRescheduled',
]);

function walkHtmlFiles(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkHtmlFiles(full, out);
      continue;
    }
    if (entry.isFile() && entry.name.endsWith('.html')) out.push(full);
  }
}

export function collectHtmlFiles(distDir) {
  const files = [];
  walkHtmlFiles(distDir, files);
  files.sort();
  return files;
}

function typeNames(value) {
  const list = Array.isArray(value) ? value : [value];
  return list
    .filter((entry) => typeof entry === 'string' && entry.trim())
    .map((entry) => entry.trim().replace(/^https?:\/\/schema\.org\//, ''));
}

export function isEventTypeName(name) {
  return name === 'Event' || /Event$/.test(name);
}

function statusValues(value) {
  const list = Array.isArray(value) ? value : [value];
  return list.filter((entry) => typeof entry === 'string' && entry.trim()).map((entry) => entry.trim());
}

function walkNodes(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const entry of node) walkNodes(entry, visit);
    return;
  }
  visit(node);
  for (const value of Object.values(node)) walkNodes(value, visit);
}

export function extractJsonLd(html) {
  const blocks = [];
  const pattern = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) {
    const raw = match[1].trim();
    if (!raw) continue;
    try {
      blocks.push({ ok: true, value: JSON.parse(raw) });
    } catch (error) {
      blocks.push({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return blocks;
}

export function readDateStatus(html) {
  const match = html.match(/data-date-status=["']([a-z]+)["']/i);
  return match ? match[1].toLowerCase() : null;
}

export function isRaceDetailHtml(html) {
  return html.includes('race-detail-shell');
}

/**
 * @returns {{ file?: string, dateStatus: string | null, failures: string[] }}
 */
export function auditRaceDetailHtml(html) {
  const failures = [];
  if (!isRaceDetailHtml(html)) return { dateStatus: null, failures };
  const dateStatus = readDateStatus(html);
  if (!dateStatus) {
    failures.push('race detail page is missing data-date-status');
    return { dateStatus, failures };
  }

  const blocks = extractJsonLd(html);
  const events = [];
  for (const block of blocks) {
    if (!block.ok) {
      failures.push(`JSON-LD failed to parse: ${block.error}`);
      continue;
    }
    walkNodes(block.value, (node) => {
      const names = typeNames(node['@type']).filter(isEventTypeName);
      if (names.length === 0) return;
      events.push({ types: names, status: statusValues(node.eventStatus) });
    });
  }

  if (dateStatus === 'estimated' && events.length > 0) {
    const types = [...new Set(events.flatMap((event) => event.types))].join(', ');
    failures.push(`estimated-date page contains ${types}`);
  }

  for (const event of events) {
    const valid = event.status.filter((status) => EVENT_STATUS.has(status));
    if (valid.length === 0) {
      failures.push(`${event.types.join('/')} is missing eventStatus`);
    }
  }

  return { dateStatus, failures };
}

/**
 * Local stand-in for the Rich Results Test required properties.
 * Missing recommended fields are warnings. Required-property gaps are errors.
 */
export function lintEventForRichResults(schema) {
  const errors = [];
  const warnings = [];
  if (!schema || typeof schema !== 'object') {
    return { errors: ['missing Event object'], warnings };
  }
  const types = typeNames(schema['@type']);
  if (!types.some(isEventTypeName)) errors.push('@type is not an Event');
  if (typeof schema.name !== 'string' || !schema.name.trim()) errors.push('name is required');
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(String(schema.startDate ?? ''))) {
    errors.push('startDate must be an ISO date or date-time');
  }
  if (schema.location?.['@type'] !== 'Place') errors.push('location must be a Place');
  const address = schema.location?.address;
  if (address?.['@type'] !== 'PostalAddress') errors.push('location.address must be a PostalAddress');
  else if (!address.streetAddress && !address.addressLocality && !address.addressRegion && !address.addressCountry && !address.name) {
    errors.push('location.address needs a locality, region, street, or country');
  }
  const statuses = statusValues(schema.eventStatus);
  if (!statuses.some((status) => EVENT_STATUS.has(status))) errors.push('eventStatus is required');
  if (!schema.description) warnings.push('description is recommended');
  if (!schema.image) warnings.push('image is recommended');
  const offers = schema.offers == null ? [] : Array.isArray(schema.offers) ? schema.offers : [schema.offers];
  for (const offer of offers) {
    if (offer?.['@type'] !== 'Offer' && offer?.['@type'] !== 'AggregateOffer') errors.push('offers must be an Offer');
    if (offer?.price != null) {
      if (typeof offer.price !== 'number' || !Number.isFinite(offer.price) || offer.price < 0) {
        errors.push('offers.price must be a non-negative number taken from real data');
      }
      if (!/^[A-Z]{3}$/.test(String(offer.priceCurrency ?? ''))) errors.push('offers.priceCurrency is required with price');
    }
    if (offer?.url != null && !/^https?:\/\/\S+$/i.test(String(offer.url))) errors.push('offers.url must be an http(s) URL');
    if (offer?.price == null) warnings.push('offers.price is recommended when an offer is present');
  }
  const images = schema.image == null ? [] : Array.isArray(schema.image) ? schema.image : [schema.image];
  for (const image of images) {
    if (typeof image !== 'string' || !/^https?:\/\/\S+$/i.test(image)) errors.push('image must be an absolute URL');
    else if (image.includes('/common_images/')) errors.push('image must be an organizer image, not a stock fallback');
  }
  return { errors, warnings };
}

export function auditEventSchema(distDir) {
  const files = collectHtmlFiles(distDir);
  const offenders = [];
  let racePages = 0;
  let estimatedPages = 0;
  let events = 0;
  for (const file of files) {
    const html = readFileSync(file, 'utf8');
    if (!isRaceDetailHtml(html)) continue;
    racePages += 1;
    const result = auditRaceDetailHtml(html);
    if (result.dateStatus === 'estimated') estimatedPages += 1;
    const blocks = extractJsonLd(html);
    for (const block of blocks) {
      if (!block.ok) continue;
      walkNodes(block.value, (node) => {
        if (typeNames(node['@type']).some(isEventTypeName)) events += 1;
      });
    }
    if (result.failures.length > 0) {
      offenders.push({ file, dateStatus: result.dateStatus, failures: result.failures });
    }
  }
  return { files: files.length, racePages, estimatedPages, events, offenders };
}

export function reportEventSchema(distDir) {
  const result = auditEventSchema(distDir);
  const root = path.resolve(distDir);
  console.log(
    `Event schema: ${result.racePages} race page(s), ${result.estimatedPages} estimated, ${result.events} Event node(s)`,
  );
  if (result.racePages === 0) {
    console.error(`Event schema: no race detail pages under ${distDir}`);
  }
  if (result.offenders.length > 0) {
    console.error(`Event schema check failed (${result.offenders.length} page(s)):`);
    for (const offender of result.offenders.slice(0, 30)) {
      console.error(`  ${path.relative(root, offender.file)} [${offender.dateStatus ?? 'missing'}]`);
      for (const failure of offender.failures) console.error(`    ${failure}`);
    }
    if (result.offenders.length > 30) {
      console.error(`  … ${result.offenders.length - 30} more page(s)`);
    }
  }
  return result;
}

function isCli() {
  const invoked = process.argv[1];
  if (!invoked) return false;
  return import.meta.url === pathToFileURL(invoked).href;
}

if (isCli()) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const distDir = path.resolve(process.argv[2] ?? path.join(root, 'dist'));
  try {
    statSync(distDir);
  } catch {
    console.error(`Event schema: dist directory not found at ${distDir}`);
    process.exit(1);
  }
  const result = reportEventSchema(distDir);
  if (result.racePages === 0 || result.offenders.length > 0) process.exit(1);
}
