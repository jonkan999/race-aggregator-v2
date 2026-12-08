/**
 * Fail the build when any generated HTML file exceeds the uncompressed size
 * budget. Googlebot reads the first 2 MB of a response, headers included, so
 * the HTML itself stays under 1.5 MB.
 */
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HTML_SIZE_BUDGET_BYTES = 1_500_000;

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
    if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
    const bytes = statSync(full).size;
    out.push({ file: full, bytes });
  }
}

export function collectHtmlFiles(distDir) {
  const files = [];
  walkHtmlFiles(distDir, files);
  files.sort((left, right) => right.bytes - left.bytes || left.file.localeCompare(right.file));
  return files;
}

export function formatHtmlBytes(bytes) {
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

/**
 * @returns {{ files: {file: string, bytes: number}[], offenders: {file: string, bytes: number}[], budgetBytes: number }}
 */
export function checkHtmlSizeBudget(distDir, budgetBytes = HTML_SIZE_BUDGET_BYTES) {
  const files = collectHtmlFiles(distDir);
  return {
    files,
    offenders: files.filter((entry) => entry.bytes > budgetBytes),
    budgetBytes,
  };
}

export function reportHtmlSizeBudget(distDir, budgetBytes = HTML_SIZE_BUDGET_BYTES) {
  const result = checkHtmlSizeBudget(distDir, budgetBytes);
  const root = path.resolve(distDir);
  console.log(
    `HTML size budget: ${result.files.length} file(s), fail above ${formatHtmlBytes(result.budgetBytes)} uncompressed`,
  );
  const shown = result.files.slice(0, 15);
  for (const entry of shown) {
    const relative = path.relative(root, entry.file);
    console.log(`  ${formatHtmlBytes(entry.bytes).padStart(9)}  ${relative}`);
  }
  if (result.files.length > shown.length) {
    console.log(`  … ${result.files.length - shown.length} more HTML file(s)`);
  }
  if (result.offenders.length > 0) {
    console.error(
      `HTML size budget exceeded (${result.offenders.length} file(s) over ${formatHtmlBytes(result.budgetBytes)}):`,
    );
    for (const entry of result.offenders) {
      console.error(`  ${formatHtmlBytes(entry.bytes).padStart(9)}  ${path.relative(root, entry.file)}`);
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
    console.error(`HTML size budget: dist directory not found at ${distDir}`);
    process.exit(1);
  }
  const result = reportHtmlSizeBudget(distDir);
  if (result.files.length === 0) {
    console.error(`HTML size budget: no HTML files under ${distDir}`);
    process.exit(1);
  }
  if (result.offenders.length > 0) process.exit(1);
}
