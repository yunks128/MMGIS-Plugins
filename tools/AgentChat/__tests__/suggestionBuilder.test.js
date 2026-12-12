import {
  describeLayers,
  buildSuggestionPool,
  buildDemoQueries,
  buildContextualSuggestions,
  thresholdFor,
  niceNumber,
  isReadableLabel,
} from '../suggestionBuilder';

const CONFIGS = [
  { name: 'Group', type: 'header' },
  { name: 'sst-raw-id', type: 'tile', cogTransform: true, cogMin: 0, cogMax: 30, cogUnits: '°C', time: { enabled: true } },
  { name: 'Sea Surface Temp', type: 'tile', cogTransform: true, cogMin: -2, cogMax: 30, cogUnits: '°C', time: { enabled: true } },
  { name: 'Air Temp', type: 'tile', cogTransform: true, cogMin: -40, cogMax: 10, cogUnits: '°C' },
  { name: 'Basemap', type: 'tile' },
  { name: 'Stations', type: 'vector' },
];
const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

describe('suggestionBuilder', () => {
  const layers = describeLayers(CONFIGS, { visible: ['Air Temp'] });

  test('skips headers and reads range, units and time support', () => {
    expect(layers.map((l) => l.label)).not.toContain('Group');
    const sst = layers.find((l) => l.label === 'Sea Surface Temp');
    expect(sst).toMatchObject({ analyzable: true, units: '°C', timeEnabled: true });
    expect(layers.find((l) => l.label === 'Basemap').analyzable).toBe(false);
    expect(layers.find((l) => l.label === 'Air Temp').visible).toBe(true);
  });

  test('thresholds come from each layer range, not a fixed value', () => {
    expect(thresholdFor(layers.find((l) => l.label === 'Sea Surface Temp'))).toBe(17);
    expect(niceNumber(0.0912)).toBe(0.091);
  });

  test('pool names only layers the mission has, visible ones first', () => {
    const pool = buildSuggestionPool({ layers, rng: seq([0.1, 0.5, 0.9]) });
    const names = CONFIGS.map((c) => c.name);
    const layerChips = pool.filter((s) => /Turn on|statistics|Highlight|Compare|Zoom to/.test(s));
    expect(layerChips.length).toBeGreaterThan(0);
    for (const chip of layerChips) expect(names.some((n) => chip.includes(n))).toBe(true);
    expect(pool.join('|')).toMatch(/Air Temp/);
    expect(pool.join('|')).not.toMatch(/SWOT|ICESat|Beaufort|0\.1m/);
  });

  test('demo tour prefers readable, time-enabled analyzable layers', () => {
    const demo = buildDemoQueries({ layers });
    expect(demo[0]).toBe('List layers');
    expect(demo).toContain('Turn on Sea Surface Temp');
    expect(demo).toContain('Highlight areas where Sea Surface Temp exceeds 17°C');
    expect(demo).toContain('Zoom to Stations');
    expect(demo.join('|')).not.toMatch(/sst-raw-id/);
    expect(isReadableLabel('sst-raw-id')).toBe(false);
  });

  test('mission overrides win over generated lists', () => {
    expect(buildSuggestionPool({ layers, overrides: ['A', ' ', 'B'] })).toEqual(['A', 'B']);
    expect(buildDemoQueries({ layers, overrides: 'one\ntwo' })).toEqual(['one', 'two']);
  });

  test('follow-ups focus on the layer just discussed', () => {
    const s = buildContextualSuggestions({ layers, lastUser: 'show statistics for sea surface temp', lastAssistant: 'Mean is 4 °C' });
    expect(s).toContain('Highlight areas where Sea Surface Temp exceeds 17°C');
    expect(s.some((x) => x.startsWith('Compare Sea Surface Temp and'))).toBe(true);
  });
});
