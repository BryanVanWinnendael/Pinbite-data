// Builds a list of restaurants per country from OpenStreetMap, and writes them to the site folder.
import fs from 'node:fs';
import path from 'node:path';
import { FEATURES, parseElement } from './osm.mjs';
import { download } from './overpass.mjs';
import { cellOf, simplify, tileKey } from './shared.mjs';

/** The app ignores files with another number: raise it when the layout changes. */
const FORMAT = 2;
const KINDS = ['restaurant', 'cafe', 'fast_food', 'bar'];
/** `min` is a safety check: with fewer places something went wrong and nothing is replaced. */
const COUNTRIES = {
  BE: { name: 'Belgium', min: 20_000, borders: true },
  NL: { name: 'Netherlands', min: 25_000 },
  LU: { name: 'Luxembourg', min: 1_500 },
  FR: { name: 'France', min: 110_000 },
  DE: { name: 'Germany', min: 140_000 },
};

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

async function build(code) {
  const { name: country, min, borders } = COUNTRIES[code];
  const raw = await download(code, 'places');
  const places = raw.elements.map(parseElement).filter(Boolean);
  const townNodes = (await download(code, 'towns')).elements;
  if (places.length < min) throw new Error(`${code}: only ${places.length} places found.`);

  const municipality = borders && byBorders(await download(code, 'municipalities'));
  const cityAt =
    municipality ||
    byNeighbours(
      places,
      townNodes.map((t) => ({ lat: t.lat, lon: t.lon, name: t.tags.name })),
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
    ];
    while (row.at(-1) == null) row.pop();
    // One line per place: " name", " cuisine", " street city", latitude, longitude, area, position in the area.
    search.push(
      `\n ${simplify(p.name)}\t ${simplify(p.cuisine ?? '')}\t ${simplify([p.street, city].filter(Boolean).join(' '))}\t${lat.toFixed(3)}\t${lon.toFixed(3)}\t${key}\t${rows.length}`,
    );
    rows.push(row);
  }

  const RANK = { city: 0, town: 1, village: 2 };
  const towns = townNodes
    .map(({ id, lat, lon, tags }) => {
      const names = [tags.name, tags['name:nl'], tags['name:fr'], tags['name:en'], tags['name:de']];
      const part = municipality && municipality(lat, lon);
      const detail = part && part !== tags.name ? `${part}, ${country}` : country;
      const aliases = [...new Set(names.filter(Boolean).map(simplify))].filter(Boolean);
      const fields = [aliases.map((a) => `^${a}`).join(''), RANK[tags.place], round(lat), round(lon), `n${id}`];
      return { rank: RANK[tags.place], line: `\n${[...fields, clean(tags.name), clean(detail)].join('\t')}` };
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

/** The list that is online now, unless it can't be used. */
async function fromWebsite(index, code) {
  const entry = index?.countries[code];
  if (!entry) return null;
  const res = await fetch(`${published}/${code}.json`);
  return res.ok ? { text: await res.text(), entry } : null;
}

async function websiteIndex() {
  if (!published) return null;
  const res = await fetch(`${published}/index.json`).catch(() => null);
  const index = res?.ok ? await res.json() : null;
  return index?.format === FORMAT ? index : null;
}

const online = await websiteIndex();
const index = { format: FORMAT, countries: {} };
const lists = {};
for (const code of Object.keys(COUNTRIES)) {
  let result;
  try {
    result = await build(code);
  } catch (e) {
    // One country failing shouldn't stop the others: its previous list stays online.
    result = await fromWebsite(online, code);
    if (!result) throw e;
    console.log(`${e.message} Kept the list of ${result.entry.date}.`);
  }
  index.countries[code] = result.entry;
  lists[code] = result.text;
}

fs.mkdirSync(SITE, { recursive: true });
const write = (name, text) => fs.writeFileSync(path.join(SITE, `${name}.json`), text);
write('index', JSON.stringify(index));
for (const [code, text] of Object.entries(lists)) write(code, text);
