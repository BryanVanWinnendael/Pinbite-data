# Pinbite-data

Restaurants, cafes, fast food places and bars per country, for the Pinbite app.

A GitHub job renews every list weekly, a few countries at a time, from [OpenStreetMap](https://www.openstreetmap.org) and publishes them:

- [index.json](https://bryanvanwinnendael.github.io/Pinbite-data/index.json): the countries, with the date and size of each list
- one list per country in Europe, named after its country code, such as `BE.json`
- [privacy.html](https://bryanvanwinnendael.github.io/Pinbite-data/privacy.html): the privacy policy of the app

## Build it yourself

Needs Node 22 or newer. The lists end up in `site/`.

```
node scripts/build-places.mjs        # every country, takes a while
node scripts/build-places.mjs BE LU  # only these
```

To add a country, add it to `COUNTRIES` in `scripts/build-places.mjs`.

`world.json` has every country and city in the world, for the search in the app. It is made by hand with
`npm install` and `node scripts/build-world.mjs`.

## Licence

The lists are made from OpenStreetMap data, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
and are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
