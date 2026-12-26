// Builds world.json: every country and city in the world, so the app's search can go anywhere.
// This hardly changes, so it isn't part of the weekly job. Run `npm install` and `node scripts/build-world.mjs`.
import fs from 'node:fs';
import path from 'node:path';
import { feature } from '@rapideditor/country-coder';
import { query } from './overpass.mjs';
import { simplify } from './shared.mjs';

const LANGUAGES = ['en', 'nl', 'fr', 'de'];
const regionNames = LANGUAGES.map((l) => new Intl.DisplayNames([l], { type: 'region' }));
const ALSO = {
  US: ['USA', 'VS', 'America', 'Amerika'],
  GB: ['UK', 'England', 'Engeland', 'Angleterre', 'Great Britain'],
  NL: ['Holland'],
  AE: ['UAE'],
  PS: ['Palestine', 'Palestina'],
};
/** Width of the map in degrees, for countries whose borders include far-away islands. */
const SPAN = {
  AU: 42,
  CL: 36,
  CR: 5,
  DK: 6,
  EC: 7,
  ES: 12,
  FJ: 5,
  FR: 12,
  GB: 12,
  GQ: 4,
  IN: 32,
  KI: 8,
  NL: 4,
  NO: 18,
  NZ: 14,
  PT: 6,
  RU: 45,
  US: 45,
  ZA: 18,
};

const cities = await query('cities', 'node["place"="city"]["name"];out;');
const countries = await query(
  'countries',
  'rel["boundary"="administrative"]["admin_level"="2"]["ISO3166-1"];out tags bb;node["place"="country"]["name"];out;',
);

const clean = (s) => s.replace(/[\t\n\r]+/g, ' ');
const round = (n) => Math.round(n * 1e4) / 1e4;
const names = (list) =>
  [...new Set(list.filter(Boolean).map(simplify))]
    .filter(Boolean)
    .map((n) => `^${n}`)
    .join('');
const codeAt = (lat, lon) => feature([lon, lat], { level: 'country' })?.properties;

const labels = new Map();
for (const n of countries.elements.filter((e) => e.type === 'node')) {
  const code = n.tags['country_code_iso3166_1_alpha_2'] ?? n.tags['ISO3166-1'] ?? codeAt(n.lat, n.lon)?.iso1A2;
  if (code && !labels.has(code)) labels.set(code, n);
}

// One line per country and city: names, order (-1 for countries), latitude, longitude, id, name, detail,
// and the width of the map in degrees or the number of inhabitants.
const lines = [];
const borders = countries.elements.filter((e) => e.type === 'relation');
// A few have a label on the map, but no border with a country code.
const bordered = new Set(borders.map((e) => e.tags['ISO3166-1']));
for (const [code, { id, lat, lon, tags }] of labels)
  if (!bordered.has(code) && (tags['country_code_iso3166_1_alpha_2'] ?? tags['ISO3166-1']))
    borders.push({
      id: `n${id}`,
      tags: { ...tags, 'ISO3166-1': code },
      bounds: { minlat: lat - 0.7, maxlat: lat + 0.7, minlon: lon - 0.7, maxlon: lon + 0.7 },
    });
for (const { id, tags, bounds: b } of borders) {
  const code = tags['ISO3166-1'];
  if (!/^[A-Z]{2}$/.test(code)) continue;
  const label = labels.get(code);
  const size = Math.max(b.maxlon - b.minlon, b.maxlat - b.minlat) * 1.15;
  const span = SPAN[code] ?? Math.min(45, Math.max(0.05, size));
  const lat = label?.lat ?? (b.minlat + b.maxlat) / 2;
  const lon = label?.lon ?? (b.minlon + b.maxlon) / 2;
  const all = [
    ...regionNames.map((r) => r.of(code)),
    tags.name,
    ...LANGUAGES.map((l) => tags[`name:${l}`]),
    ...(ALSO[code] ?? []),
  ];
  lines.push([names(all), -1, round(lat), round(lon), `r${id}`, regionNames[0].of(code), 'Country', round(span)]);
}
const count = lines.length;
for (const { id, lat, lon, tags } of cities.elements) {
  const country = codeAt(lat, lon);
  const name = /[^\u0000-\u024f\u1e00-\u1eff]/.test(tags.name) ? (tags['name:en'] ?? tags.int_name) : tags.name;
  if (!name || !country) continue;
  const all = [tags.name, tags.int_name, ...LANGUAGES.map((l) => tags[`name:${l}`])];
  const people = Math.round(+String(tags.population ?? '').replace(/[ ,.]/g, '')) || 0;
  const detail = country.iso1A2 ? regionNames[0].of(country.iso1A2) : country.nameEn;
  lines.push([names(all), 0, round(lat), round(lon), `n${id}`, clean(name), detail, people]);
}
const text = JSON.stringify({ places: lines.map((l) => `\n${l.join('\t')}`).join('') });
fs.writeFileSync(path.join(import.meta.dirname, '../world.json'), text);
console.log(`${count} countries and ${lines.length - count} cities, ${(text.length / 1e6).toFixed(1)} MB`);
