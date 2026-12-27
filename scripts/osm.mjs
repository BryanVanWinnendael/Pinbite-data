// Reads raw OpenStreetMap data.

export function toKind(amenity) {
  switch (amenity) {
    case 'restaurant':
    case 'cafe':
    case 'fast_food':
    case 'bar':
      return amenity;
    case 'pub':
      return 'bar';
    default:
      return null;
  }
}
function prettyCuisine(raw) {
  if (!raw) return undefined;
  return raw
    .split(';')
    .map((c) => c.trim().replace(/_/g, ' '))
    .filter(Boolean)
    .slice(0, 3)
    .map((c) => c[0].toUpperCase() + c.slice(1))
    .join(', ');
}
/** Only http(s) links are kept: this is public data that anyone can edit. */
export function safeUrl(raw) {
  if (!raw) return undefined;
  const url = raw.split(';')[0].trim();
  if (/^https?:\/\//i.test(url)) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return undefined;
  return /^[^\s/]+\.[^\s]+$/.test(url) ? `https://${url}` : undefined;
}
export const FEATURES = [
  ['outdoor_seating', /^(?!no$)/, 'Outdoor seating'],
  ['takeaway', /^(yes|only)$/, 'Takeaway'],
  ['delivery', /^(yes|only)$/, 'Delivery'],
  ['reservation', /^(yes|recommended|required)$/, 'Takes reservations'],
  ['diet:vegetarian', /^(yes|only)$/, 'Vegetarian options'],
  ['diet:vegan', /^(yes|only)$/, 'Vegan options'],
  ['diet:halal', /^(yes|only)$/, 'Halal options'],
  ['diet:gluten_free', /^(yes|only)$/, 'Gluten-free options'],
  ['wheelchair', /^(yes|designated)$/, 'Wheelchair accessible'],
  ['internet_access', /^(yes|wlan)$/, 'Wi-Fi'],
];
function features(t) {
  const found = FEATURES.filter(([tag, values]) => t[tag] && values.test(t[tag])).map(([, , label]) => label);
  return found.length ? found : undefined;
}
const joinStreet = (street, number) => (street ? [street, number].filter(Boolean).join(' ') : undefined);
export function parseElement(el) {
  const t = el.tags ?? {};
  const kind = toKind(t.amenity);
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (!kind || !t.name || lat == null || lon == null) return null;
  return {
    id: `${el.type[0]}${el.id}`,
    name: t.name,
    // Finds "Ταβέρνα" by its English name too.
    otherName: [t['name:en'], t.int_name].find((n) => n && n !== t.name),
    kind,
    lat,
    lon,
    cuisine: prettyCuisine(t.cuisine),
    street: joinStreet(t['addr:street'], t['addr:housenumber']),
    city: t['addr:city'],
    website: safeUrl(t.website ?? t['contact:website']),
    phone: (t.phone ?? t['contact:phone'])?.split(';')[0].trim(),
    hours: t.opening_hours,
    features: features(t),
    menu: safeUrl(t['website:menu'] ?? t['menu:url']),
    booking: safeUrl(t['reservation:website'] ?? t['website:booking'] ?? t['website:reservation']),
  };
}
