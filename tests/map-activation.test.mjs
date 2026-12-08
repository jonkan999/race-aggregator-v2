import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { shouldActivateCalendarMap } from '../src/lib/mapActivation.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('calendar map stays idle on narrow layouts until the mobile toggle', () => {
  assert.equal(
    shouldActivateCalendarMap({ narrowLayout: true, mobileMapOpen: false, desktopMapOpen: true }),
    false,
  );
  assert.equal(
    shouldActivateCalendarMap({ narrowLayout: true, mobileMapOpen: true, desktopMapOpen: true }),
    true,
  );
});

test('calendar map follows the desktop toggle on wide layouts', () => {
  assert.equal(
    shouldActivateCalendarMap({ narrowLayout: false, mobileMapOpen: false, desktopMapOpen: true }),
    true,
  );
  assert.equal(
    shouldActivateCalendarMap({ narrowLayout: false, mobileMapOpen: false, desktopMapOpen: false }),
    false,
  );
});

test('an unmanaged map island still loads', () => {
  assert.equal(shouldActivateCalendarMap({ narrowLayout: true }), true);
  assert.equal(shouldActivateCalendarMap({ narrowLayout: false }), true);
});

test('map islands do not statically import mapbox-gl', () => {
  for (const relativePath of ['src/components/RaceDetailMapIsland.tsx', 'src/components/RaceMapIsland.tsx']) {
    const source = fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
    assert.match(source, /loadMapbox\(/);
    assert.doesNotMatch(source, /^import mapboxgl from ['"]mapbox-gl['"]/m);
    assert.doesNotMatch(source, /^import ['"]mapbox-gl\/dist\/mapbox-gl\.css['"]/m);
  }
});

test('every market has a show-map label for the race-page placeholder', () => {
  const countriesRoot = path.join(repoRoot, 'data', 'countries');
  const codes = fs.readdirSync(countriesRoot).filter((entry) =>
    fs.existsSync(path.join(countriesRoot, entry, 'index.yaml')),
  );
  assert.ok(codes.length >= 17);
  for (const code of codes) {
    for (const fileName of ['index.yaml', 'merged_index_int.yaml']) {
      const filePath = path.join(countriesRoot, code, fileName);
      if (!fs.existsSync(filePath)) continue;
      const content = yaml.load(fs.readFileSync(filePath, 'utf8'));
      const label = content?.map?.show_map;
      assert.equal(typeof label, 'string', `${code}/${fileName} map.show_map`);
      assert.ok(String(label).trim(), `${code}/${fileName} map.show_map is empty`);
    }
  }
});
