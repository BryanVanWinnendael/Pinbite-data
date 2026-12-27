// Builds a list of restaurants per country from OpenStreetMap, and writes them to the site folder.
import fs from 'node:fs';
import path from 'node:path';
import { FEATURES, parseElement } from './osm.mjs';
import { CutOff, download } from './overpass.mjs';
import { cellOf, simplify, tileKey } from './shared.mjs';

/** The app ignores files with another number: raise it when the layout changes. */
const FORMAT = 2;
const KINDS = ['restaurant', 'cafe', 'fast_food', 'bar'];
/** Built in this order when several are due. */
const COUNTRIES = {
  BE: 'Belgium',
  NL: 'Netherlands',
  LU: 'Luxembourg',
  FR: 'France',
  DE: 'Germany',
  ES: 'Spain',
  IT: 'Italy',
  GB: 'United Kingdom',
  PT: 'Portugal',
  GR: 'Greece',
  AT: 'Austria',
  CH: 'Switzerland',
  HR: 'Croatia',
  TR: 'Turkey',
  IE: 'Ireland',
  DK: 'Denmark',
  PL: 'Poland',
  CZ: 'Czechia',
  SE: 'Sweden',
  NO: 'Norway',
  HU: 'Hungary',
  CY: 'Cyprus',
  MT: 'Malta',
  SI: 'Slovenia',
  SK: 'Slovakia',
  RO: 'Romania',
  BG: 'Bulgaria',
  IS: 'Iceland',
  FI: 'Finland',
  EE: 'Estonia',
  LV: 'Latvia',
  LT: 'Lithuania',
  AL: 'Albania',
  ME: 'Montenegro',
  RS: 'Serbia',
  BA: 'Bosnia and Herzegovina',
  MK: 'North Macedonia',
  XK: 'Kosovo',
  AD: 'Andorra',
  MC: 'Monaco',
  SM: 'San Marino',
  VA: 'Vatican City',
  LI: 'Liechtenstein',
  GI: 'Gibraltar',
  JE: 'Jersey',
  GG: 'Guernsey',
  IM: 'Isle of Man',
  FO: 'Faroe Islands',
  MD: 'Moldova',
  UA: 'Ukraine',
  BY: 'Belarus',
};
/** A list is renewed when it is this many days old. */
const RENEW_AFTER = 7;
/** Countries per run. The job runs a few times a day, so every country gets its turn within a week. */
const PER_RUN = Number(process.env.PER_RUN ?? 13);
/** Belgium is the home country of the app, so it gets exact borders. */
const HOME = 'BE';
/** For trying something out: `node scripts/build-places.mjs MC GR` builds only those countries. */
const only = process.argv.slice(2);

const SITE = path.join(import.meta.dirname, '../site');
/** Where the lists are online now, used when a country can't be rebuilt. */
const published = process.env.LIST_URL;

const round = (n) => Math.round(n * 1e5) / 1e5;
const clean = (s) => s.replace(/[\t\n\r]+/g, ' ');

/** Finds the municipality from its exact borders. */
function byBorders(municipalities) {
  const areas = municipalities.elements.map((rel) => ({
    name: rel.tags.name,
    box: rel.bounds,
    lines: rel.members.filter((m) => m.type === 'way' && m.geometry).map((m) => m.geometry),
  }));
  return (lat, lon) =>
    areas.find(({ box, lines }) => {
      if (lat < box.minlat || lat > box.maxlat || lon < box.minlon || lon > box.maxlon) return false;
      // Counts how often a line to the east crosses the border: an odd number means inside.
      let inside = false;
      for (const line of lines)
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1];
          const b = line[i];
          if (a.lat > lat !== b.lat > lat && lon < ((b.lon - a.lon) * (lat - a.lat)) / (b.lat - a.lat) + a.lon)
            inside = !inside;
        }
      return inside;
    })?.name;
}

const km = (a, b, c, d) => 111.2 * Math.hypot((d - b) * Math.cos(((a + c) * Math.PI) / 360), c - a);

function grid(points, size) {
  const cells = new Map();
  const key = (lat, lon) => `${Math.floor(lat / size)}/${Math.floor(lon / size)}`;
  for (const p of points) {
    const k = key(p.lat, p.lon);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(p);
  }
  return (lat, lon) => {
    const found = [];
    for (const i of [-size, 0, size])
      for (const j of [-size, 0, size])
        for (const p of cells.get(key(lat + i, lon + j)) ?? [])
          found.push({ d: km(lat, lon, p.lat, p.lon), name: p.name });
    return found.sort((a, b) => a.d - b.d);
  };
}

/** Takes the city of the nearest places with an address (right about 95% of the time), or else the nearest town. */
function byNeighbours(places, towns) {
  const addressed = grid(
    places.filter((p) => p.city).map((p) => ({ lat: p.lat, lon: p.lon, name: p.city })),
    0.02,
  );
  const nearestTown = grid(towns, 0.1);
  return (lat, lon) => {
    const votes = {};
    for (const { d, name } of addressed(lat, lon)
      .filter((p) => p.d < 1.5)
      .slice(0, 5))
      votes[name] = (votes[name] ?? 0) + 1 / (d + 0.05);
    const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
    return best?.[0] ?? nearestTown(lat, lon)[0]?.name;
  };
}

/** The name in letters most people in Europe can read, when there is one. */
const latinName = (tags) =>
  /[\u0370-\u05ff]/.test(tags.name) ? (tags['name:en'] ?? tags.int_name ?? tags.name) : tags.name;

async function build(code, previous) {
  const country = COUNTRIES[code];
  const raw = await download(code, 'places');
  const places = raw.elements.map(parseElement).filter(Boolean);
  const townNodes = (await download(code, 'towns')).elements;
  // Far fewer places than last time means something went wrong.
  if (!places.length || places.length < (previous?.count ?? 0) * 0.8)
    throw new Error(`${code}: only ${places.length} places found.`);

  const municipality = code === HOME && byBorders(await download(code, 'municipalities'));
  const cityAt =
    municipality ||
    byNeighbours(
      places,
      townNodes.map((t) => ({ lat: t.lat, lon: t.lon, name: latinName(t.tags) })),
    );

  const tiles = {};
  const search = [];
  for (const p of places) {
    const lat = round(p.lat);
    const lon = round(p.lon);
    const city = p.city ?? cityAt(p.lat, p.lon);
    const key = tileKey(lat, lon);
    const rows = (tiles[key] ??= []);
    const row = [
      p.id,
      p.name,
      KINDS.indexOf(p.kind),
      lat,
      lon,
      p.cuisine,
      p.street,
      city,
      p.website,
      p.phone,
      p.hours,
      p.features?.map((f) => FEATURES.findIndex(([, , label]) => label === f)),
      // Added later: older versions of the app leave these out.
      p.menu,
      p.booking,
    ];
    while (row.at(-1) == null) row.pop();
    // One line per place: " name", " cuisine", " street city", latitude, longitude, area, position in the area.
    search.push(
      `\n ${simplify([p.name, p.otherName].filter(Boolean).join(' '))}\t ${simplify(p.cuisine ?? '')}\t ${simplify([p.street, city].filter(Boolean).join(' '))}\t${lat.toFixed(3)}\t${lon.toFixed(3)}\t${key}\t${rows.length}`,
    );
    rows.push(row);
  }

  const RANK = { city: 0, town: 1, village: 2 };
  // Capitals of small countries are often mapped as a town.
  const rankOf = (tags) => (tags.capital === 'yes' ? 0 : RANK[tags.place]);
  const towns = townNodes
    .map(({ id, lat, lon, tags }) => {
      const names = [tags.name, tags.int_name, tags['name:nl'], tags['name:fr'], tags['name:en'], tags['name:de']];
      const part = municipality && municipality(lat, lon);
      const detail = part && part !== tags.name ? `${part}, ${country}` : country;
      const aliases = [...new Set(names.filter(Boolean).map(simplify))].filter(Boolean);
      const fields = [aliases.map((a) => `^${a}`).join(''), rankOf(tags), round(lat), round(lon), `n${id}`];
      return { rank: rankOf(tags), line: `\n${[...fields, clean(latinName(tags)), clean(detail)].join('\t')}` };
    })
    .sort((a, b) => a.rank - b.rank);

  const date = raw.osm3s.timestamp_osm_base.slice(0, 10);
  const text = JSON.stringify({
    format: FORMAT,
    country: code,
    date,
    kinds: KINDS,
    features: FEATURES.map(([, , label]) => label),
    // Every area is kept as text, so the app only unpacks the ones it shows.
    tiles: Object.fromEntries(Object.entries(tiles).map(([key, rows]) => [key, JSON.stringify(rows)])),
    search: search.join(''),
    towns: towns.map((t) => t.line).join(''),
  });
  const entry = {
    name: country,
    date,
    count: places.length,
    /** Rounded download size in MB; the website sends it compressed. */
    mb: Math.max(1, Math.round((await compressedSize(text)) / 1e6)),
    /** The areas this country has restaurants in. */
    cells: [...new Set(Object.keys(tiles).map(cellOf))].join(' '),
    /** Big cities can be found before the country is downloaded. */
    cities: towns
      .filter((t) => t.rank === 0)
      .map((t) => t.line)
      .join(''),
  };
  console.log(
    `${code}: ${places.length} places, ${towns.length} towns, ${(text.length / 1e6).toFixed(1)} MB, download ${entry.mb} MB`,
  );
  return { text, entry };
}

async function compressedSize(text) {
  const { gzipSync } = await import('node:zlib');
  return gzipSync(text).length;
}

/** Reads a file that is online now. Any trouble stops the run, so what is online is never replaced by less. */
async function online(name) {
  for (let i = 1; ; i++) {
    const res = await fetch(`${published}/${name}.json?${Date.now()}`).catch(() => null);
    if (res?.ok) return res.text();
    if (res?.status === 404 && name === 'index') return null;
    if (i === 4) throw new Error(`${name}.json can't be read from the website (${res?.status ?? 'no answer'}).`);
    await new Promise((done) => setTimeout(done, 5000 * i));
  }
}

const text = published ? await online('index') : null;
const old = text && JSON.parse(text).format === FORMAT ? JSON.parse(text).countries : {};
const age = (code) => (old[code] ? (Date.now() - Date.parse(old[code].date)) / 86_400_000 : Infinity);

const due = only.length
  ? only
  : Object.keys(COUNTRIES)
      .filter((code) => age(code) >= RENEW_AFTER)
      // New countries first, then the oldest.
      .sort((a, b) => (age(a) === age(b) ? 0 : age(b) - age(a)))
      .slice(0, PER_RUN);
console.log(due.length ? `To do now: ${due.join(' ')}` : 'Every list is up to date.');

fs.rmSync(SITE, { recursive: true, force: true });
fs.mkdirSync(SITE, { recursive: true });
const write = (name, content) => fs.writeFileSync(path.join(SITE, `${name}.json`), content);

const fresh = {};
for (const code of due) {
  try {
    const { text, entry } = await build(code, old[code]);
    write(code, text);
    fresh[code] = entry;
  } catch (e) {
    console.log(`::warning::${e.message}`);
    if (e instanceof CutOff) {
      console.log('Stopping here. The next run continues with the rest.');
      break;
    }
  }
}

const done = Object.keys(fresh).length;
if (done || process.env.PUBLISH_ANYWAY === 'true') {
  // The website is replaced as a whole, so the other lists come along unchanged.
  const countries = {};
  for (const code of Object.keys(COUNTRIES)) {
    if (!fresh[code] && old[code]) write(code, await online(code));
    if (fresh[code] ?? old[code]) countries[code] = fresh[code] ?? old[code];
  }
  write('index', JSON.stringify({ format: FORMAT, countries }));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'publish=true\n');
  const missing = Object.keys(COUNTRIES).filter((code) => !countries[code]);
  console.log(
    `${done} new, ${Object.keys(countries).length} countries in total. Still to come: ${missing.join(' ') || 'none'}`,
  );
}
