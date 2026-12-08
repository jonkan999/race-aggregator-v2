/**
 * Compare a calendar scope's race ids to real <a href> links in its HTML.
 * A race counts only when a visible anchor has both the race id and the href
 * the scope index rendered for it.
 */

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export function decodeHtml(value) {
  return String(value ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
  });
}

export function extractRaceAnchors(html) {
  const anchors = [];
  const pattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of String(html ?? '').matchAll(pattern)) {
    const attrs = match[1] ?? '';
    const hrefMatch = attrs.match(/\bhref\s*=\s*"([^"]*)"/i);
    if (!hrefMatch) continue;
    const idMatch = attrs.match(/\bdata-race-id\s*=\s*"([^"]*)"/i);
    const text = decodeHtml(match[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    anchors.push({
      href: decodeHtml(hrefMatch[1]),
      id: idMatch ? decodeHtml(idMatch[1]) : '',
      text,
    });
  }
  return anchors;
}

/**
 * @param {{ id: string, href: string }[]} expected
 * @param {string} html
 * @returns {string[]} race ids that have no visible anchor with that href
 */
export function missingScopeRaceLinks(expected, html) {
  const anchors = extractRaceAnchors(html).filter((anchor) => anchor.text.length > 0 && anchor.href);
  const byId = new Map();
  for (const anchor of anchors) {
    if (!anchor.id || byId.has(anchor.id)) continue;
    byId.set(anchor.id, anchor.href);
  }
  const missing = [];
  for (const item of expected) {
    if (!item?.id) continue;
    if (byId.get(item.id) !== item.href) missing.push(item.id);
  }
  return missing;
}
