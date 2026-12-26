// Downloads the raw OpenStreetMap data of a country. Only used while building, never by the app.
import fs from 'node:fs';
import path from 'node:path';

const CACHE = path.join(import.meta.dirname, '../.cache');
const SERVER = 'https://overpass-api.de/api/interpreter';

const QUERIES = {
  places: 'nwr["amenity"~"^(restaurant|cafe|fast_food|bar|pub)$"]["name"](area.c);out center tags;',
  towns: 'node["place"~"^(city|town|village)$"]["name"](area.c);out tags center;',
  municipalities: 'rel["boundary"="administrative"]["admin_level"="8"](area.c);out geom;',
};

async function request(country, name) {
  const res = await fetch(SERVER, {
    method: 'POST',
    headers: { 'User-Agent': 'Pinbite-data/1.0' },
    body: new URLSearchParams({
      data: `[out:json][timeout:170][maxsize:1000000000];area["ISO3166-1"="${country}"]["admin_level"="2"]->.c;${QUERIES[name]}`,
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`${country} ${name}: the server answered ${res.status}`);
  const json = await res.json();
  // A query that ran out of time still answers 200, with a remark and partial data.
  if (json.remark) throw new Error(`${country} ${name}: ${json.remark}`);
  return json;
}

/** The free server is sometimes busy: wait a minute between tries. */
async function withRetries(run, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      return await run();
    } catch (e) {
      if (i === tries) throw e;
      console.log(`${e.message}. Trying again in a minute.`);
      await new Promise((done) => setTimeout(done, 60_000));
    }
  }
}

/** Kept for a day, so building again doesn't bother the free server. */
export async function download(country, name) {
  const file = path.join(CACHE, `${country}-${name}.json`);
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 24 * 3600 * 1000)
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(`Downloading ${country} ${name}…`);
  const json = await withRetries(() => request(country, name));
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json));
  return json;
}
