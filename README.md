# Weezy

Find a restroom you can reach in time. A website for the Philippines with no backend, no account and no AI service.

Next.js 14 (App Router), TypeScript strict, Tailwind CSS and Leaflet, the same base as Poopipoo.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # routing, Ask Weezy, trips, sharing
npm run build      # plain files in /out
```

## Publish on Vercel

1. Put this folder in a new GitHub repository.
2. On vercel.com choose Add New, Project, and import it. No settings need to change.
3. Optional: add `NEXT_PUBLIC_CARTO_API_KEY` for the detailed online map. The normal street map needs no key.

Location and offline use need https, which Vercel gives you.

## Map of the whole country

The country is stored in squares of about 11 km, and the app only loads the ones around you.
This folder starts with Metro Manila. The rest is built on GitHub, by itself, after the first upload:

1. Open **Actions** to follow **Build the map of the Philippines**.
2. It downloads the free OpenStreetMap file of the country, builds the squares, tests them and saves them here.
3. Vercel publishes the new map by itself.

Press **Run workflow** there whenever you want newer data. To do it on your own computer, see the top of `scripts/build_map.py`.

## How it works

| Part | File |
|---|---|
| Ask Weezy: reads English, Tagalog and Taglish questions | `lib/ask.ts` |
| Walking routes and turns on stored streets | `lib/roads.ts` |
| Which squares of the map to load | `lib/areas.ts` |
| Which restroom comes first | `lib/restrooms.ts` |
| Trip: the longest part of a walk without a restroom | `lib/trip.ts` |
| Links that carry a list inside them | `lib/share.ts` |
| Live navigation | `hooks/use-walk.ts` |
| The street map, drawn on the device | `components/map/` |
| Offline copy | `public/sw.js` |

What people save stays in `localStorage`, under keys that start with `weezy.`.

## Restrooms picked by hand

They are in `data/seeds.json`, and better names for single restrooms are in `data/names.json`. Both are added the next time the map is built.

## Credits

Streets, water and most restrooms: © OpenStreetMap contributors, ODbL 1.0.
Fonts: Albert Sans and Bagel Fat One, SIL Open Font License.
