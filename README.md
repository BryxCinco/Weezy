# Weezy

Find a restroom you can reach in time. A website for Metro Manila with no backend, no account and no AI service.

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

## How it works

| Part | File |
|---|---|
| Ask Weezy: reads English, Tagalog and Taglish questions | `lib/ask.ts` |
| Walking routes and turns on 82,000 stored street pieces | `lib/roads.ts` |
| Which restroom comes first | `lib/restrooms.ts` |
| Trip: the longest part of a walk without a restroom | `lib/trip.ts` |
| Links that carry a list inside them | `lib/share.ts` |
| Live navigation | `hooks/use-walk.ts` |
| The street map, drawn on the device | `components/map/` |
| Offline copy | `public/sw.js` |

What people save stays in `localStorage`, under keys that start with `weezy.`.

## Update the restrooms

Edit `data/osm-toilets.txt` or `data/seeds.json`, then run `npm run data`.
After changing files in `public/data`, raise the number in `CACHE` in `public/sw.js`.

## Credits

Streets, water and most restrooms: © OpenStreetMap contributors, ODbL 1.0.
Fonts: Albert Sans and Bagel Fat One, SIL Open Font License.
