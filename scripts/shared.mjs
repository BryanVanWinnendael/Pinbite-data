/** Letters that aren't a plain letter with an accent, including the Greek and Cyrillic alphabets. */
const LETTERS = {
  α: 'a',
  β: 'v',
  γ: 'g',
  δ: 'd',
  ε: 'e',
  ζ: 'z',
  η: 'i',
  θ: 'th',
  ι: 'i',
  κ: 'k',
  λ: 'l',
  μ: 'm',
  ν: 'n',
  ξ: 'x',
  ο: 'o',
  π: 'p',
  ρ: 'r',
  σ: 's',
  ς: 's',
  τ: 't',
  υ: 'y',
  φ: 'f',
  χ: 'ch',
  ψ: 'ps',
  ω: 'o',
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sht',
  ы: 'y',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  і: 'i',
  є: 'ye',
  ґ: 'g',
  ђ: 'dj',
  ј: 'j',
  љ: 'lj',
  њ: 'nj',
  ћ: 'c',
  џ: 'dz',
  ѕ: 'dz',
  ъ: 'a',
  ь: '',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ı: 'i',
  þ: 'th',
  ð: 'd',
};

/**
 * Makes text comparable: "Café d'Anvers" becomes "cafe danvers", and "Ταβέρνα" becomes "taverna". The app has the same function in
 * src/data/text.ts, and both have to stay equal: searches are compared with this text.
 * Only plain letters are kept, which halves the memory the search text takes on a phone.
 */
export const simplify = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .replace(/ου/g, 'ou')
    .replace(/μπ/g, 'b')
    .replace(/[^\x00-\x7f]/g, (c) => LETTERS[c] ?? ' ')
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
