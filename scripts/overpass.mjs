// Downloads the raw OpenStreetMap data of a country. Only used while building, never by the app.
import fs from 'node:fs';
import path from 'node:path';

const CACHE = path.join(import.meta.dirname, '../.cache');
const SERVER = process.env.OVERPASS ?? 'https://overpass-api.de/api';
const HEADERS = { 'User-Agent': 'Pinbite-data/1.0 (+https://github.com/BryanVanWinnendael/Pinbite-data)' };
/** Seconds between two requests: the server is free and shared, and cuts off who asks too much at once. */
const PAUSE = Number(process.env.PAUSE ?? 15);

const QUERIES = {
  places: 'nwr["amenity"~"^(restaurant|cafe|fast_food|bar|pub)$"]["name"](area.c);out center tags;',
  towns: 'node["place"~"^(city|town|village)$"]["name"](area.c);out tags center;',
  municipalities: 'rel["boundary"="administrative"]["admin_level"="8"](area.c);out geom;',
};

async function request(name, ql) {
  const res = await fetch(`${SERVER}/interpreter`, {
    method: 'POST',
    headers: HEADERS,
    body: new URLSearchParams({ data: `[out:json][timeout:170][maxsize:1000000000];${ql}` }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`${name}: the server answered ${res.status}`);
  const json = await res.json();
  // A query that ran out of time still answers 200, with a remark and partial data.
  if (json.remark) throw new Error(`${name}: ${json.remark}`);
  return json;
}

const sleep = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

/** Asks the server how many seconds it takes until our next turn. */
async function nextTurn() {
  try {
    const res = await fetch(`${SERVER}/status`, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
    const waits = [...(await res.text()).matchAll(/in (-?\d+) seconds/g)].map((m) => +m[1]);
    if (waits.length) return Math.min(300, Math.max(0, ...waits) + 5);
  } catch {
    // Not answering: use the normal wait.
  }
  return 60;
}

/** Thrown when the server no longer lets us in: the caller should stop and come back another time. */
export class CutOff extends Error {}

let lastRequest = 0;

async function politely(run, tries = 4) {
  for (let i = 1; ; i++) {
    await sleep(Math.max(0, PAUSE - (Date.now() - lastRequest) / 1000));
    try {
      return await run();
    } catch (e) {
      // Without an answer the connection itself was refused.
      if (e instanceof TypeError)
        throw new CutOff(`The server refused the connection (${e.cause?.code ?? e.message}).`);
      if (i === tries) throw e;
      const wait = (await nextTurn()) * i;
      console.log(`${e.message}. Trying again in ${wait} seconds.`);
      if (PAUSE) await sleep(wait);
    } finally {
      lastRequest = Date.now();
    }
  }
}

/** Answers are kept for a day, so building again doesn't bother the free server. */
export async function query(name, ql) {
  const file = path.join(CACHE, `${name.replace(' ', '-')}.json`);
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 24 * 3600 * 1000)
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(`Downloading ${name}…`);
  const json = await politely(() => request(name, ql));
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json));
  return json;
}

export const download = (country, name) =>
  query(`${country} ${name}`, `area["ISO3166-1"="${country}"]["admin_level"="2"]->.c;${QUERIES[name]}`);
