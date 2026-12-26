const LETTERS = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ı: 'i' };
/**
 * Makes text comparable: "Café d'Anvers" becomes "cafe danvers". The app has the same function in
 * src/data/text.ts, and both have to stay equal: searches are compared with this text.
 * Only plain letters are kept, which halves the memory the search text takes on a phone.
 */
export const simplify = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .replace(/[ßæœøłđı]/g, (c) => LETTERS[c])
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const N = 2 ** 14;

/** The square a place is in. Same as in the app's src/data/tiles.ts. */
export const tileKey = (lat, lon) => {
  const r = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * N);
  const y = Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * N);
  return `${x}/${y}`;
};

/** A bigger square (8 by 8 areas, about 12 km) used to tell which countries are on the map. */
export const cellOf = (tile) =>
  tile
    .split('/')
    .map((n) => +n >> 3)
    .join('/');
