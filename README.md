# Pinbite-data

Restaurants, cafes, fast food places and bars per country, for the Pinbite app.

A GitHub job rebuilds the lists every week from [OpenStreetMap](https://www.openstreetmap.org) and publishes them:

- [index.json](https://bryanvanwinnendael.github.io/Pinbite-data/index.json): the countries, with the date and size of each list
- `BE.json`, `NL.json`, `LU.json`, `FR.json`, `DE.json`: the lists
- [privacy.html](https://bryanvanwinnendael.github.io/Pinbite-data/privacy.html): the privacy policy of the app

## Build it yourself

Needs Node 22 or newer. The lists end up in `site/`.

```
node scripts/build-places.mjs
```

To add a country, add it to `COUNTRIES` in `scripts/build-places.mjs`.

## Licence

The lists are made from OpenStreetMap data, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
and are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
