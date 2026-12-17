/**
 * Fail the build when the first race-card photo on a list page is lazy-loaded.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const IMG_RE = /<img\b[^>]*>/gi;
function walkHtmlFiles(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtmlFiles(full, out);
    else if (entry.name.endsWith('.html')) out.push(full);
  }
}

function attr(tag, name) {
  const match = new RegExp(`\\b${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, 'i').exec(tag);
  return match?.[2] ?? '';
}

function fetchPriorityValue(tag) {
  return attr(tag, 'fetchpriority') || attr(tag, 'fetchPriority');
}

function classList(tag) {
  return attr(tag, 'class')
    .split(/\s+/)
    .filter(Boolean);
}

export function firstListCardImageTag(html) {
  if (!html.includes('id="race-cards-container"')) return null;
  IMG_RE.lastIndex = 0;
  let match;
  while ((match = IMG_RE.exec(html))) {
    const tag = match[0];
    const classes = classList(tag);
    if (classes.includes('background-img') && !classes.includes('selected-race-card-img')) {
      return tag;
    }
  }
  return null;
}

export function checkLcpCardImages(distDir) {
  const files = [];
  walkHtmlFiles(distDir, files);
  const offenders = [];
  for (const file of files) {
    const html = readFileSync(file, 'utf8');
    const tag = firstListCardImageTag(html);
    if (!tag) continue;
    const reasons = [];
    if (attr(tag, 'loading').toLowerCase() === 'lazy') {
      reasons.push('first card image is loading=lazy');
    }
    if (fetchPriorityValue(tag).toLowerCase() !== 'high') {
      reasons.push('first card image is missing fetchpriority=high');
    }
    if (reasons.length) offenders.push({ file, reasons });
  }
  return { files: files.length, offenders };
}

function isCli() {
  const invoked = process.argv[1];
  return invoked && import.meta.url === pathToFileURL(invoked).href;
}

if (isCli()) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const distDir = path.resolve(process.argv[2] ?? path.join(root, 'dist'));
  try {
    statSync(distDir);
  } catch {
    console.error(`LCP card image: dist not found at ${distDir}`);
    process.exit(1);
  }
  const result = checkLcpCardImages(distDir);
  console.log(`LCP card image: scanned ${result.files} HTML file(s)`);
  if (result.offenders.length) {
    for (const o of result.offenders) {
      console.error(`  ${path.relative(root, o.file)}: ${o.reasons.join('; ')}`);
    }
    process.exit(1);
  }
}