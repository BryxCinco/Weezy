import type { ReactNode } from "react";

const Page = ({ title, children }: { title: string; children: ReactNode }) => <article className="flex max-w-2xl flex-col gap-4 leading-relaxed [&_h2]:mt-3 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:leading-tight"><h1 className="h-title">{title}</h1>{children}</article>;
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a className="link" href={href} target="_blank" rel="noreferrer">{children}</a>;

export function Privacy() {
  return (
    <Page title="Privacy">
      <p>Weezy has no account, no ads, no tracking and no server of its own. Your saved places, notes, trips and settings stay in this browser.</p>
      <h2>Your location</h2>
      <p>It is used on your device to measure the walk, and only after you allow it. Weezy never sends it anywhere and does not keep a history.</p>
      <h2>Ask Weezy</h2>
      <p>Your questions are read on your device. They are not sent to an AI service or to anyone else.</p>
      <h2>What does leave your device</h2>
      <p>Weezy draws its own street map on your device. If you turn on Detailed online map in Settings, or look at a place whose streets Weezy does not have, map pictures come from CARTO or OpenStreetMap. Like any website, they receive your internet address and the part of the map you look at.</p>
      <p>The website is hosted by Vercel, which receives the usual request details when the page opens. If you open directions in Google Maps, Waze or Apple Maps, that app gets the destination.</p>
      <h2>Shared links</h2>
      <p>A link you copy holds the places and notes you chose. Anyone with the link can read them.</p>
      <h2>Deleting</h2>
      <p>Use Delete everything in Settings, or clear this site’s data in your browser.</p>
      <p className="text-soft">Last changed 25 December 2026.</p>
    </Page>
  );
}
export function Help() {
  return (
    <Page title="Help and support">
      <h2>It cannot find me</h2>
      <p>Allow location for this site in your browser settings and turn on location on your phone. Inside malls GPS can be wrong, so type the place instead.</p>
      <h2>A restroom is closed or wrong</h2>
      <p>Open it and press Closed or gone. You will not see it for 12 hours. To fix it for everyone, use Tell OpenStreetMap on the same page.</p>
      <h2>What can I ask?</h2>
      <p>What you need, how long you can wait, and where. For example “libreng CR na may bidet malapit sa Cubao” or “from Lawton to Intramuros”. Then “another one” or “kahit may bayad” to change it.</p>
      <h2>Does it work offline?</h2>
      <p>Yes, for areas you have opened before. Going somewhere without signal? Use Save this area in Settings first. Put Weezy on your home screen so it is easy to find.</p>
      <h2>Contact</h2>
      <p>Message the maker on <Out href="https://github.com/BryxCinco">GitHub</Out>.</p>
    </Page>
  );
}
export function About({ count, updated }: { count: number; updated: string }) {
  return (
    <Page title="About the map and data">
      <p>Weezy knows {count ? count.toLocaleString("en-PH") : "many"} restrooms in the Philippines. Most come from OpenStreetMap, as listed {updated ? `on ${updated}` : "there"}. A few were picked by hand.</p>
      <p>The people who list restrooms are volunteers, so some may be closed or in a slightly different spot. Provinces have fewer listed restrooms than Metro Manila. When nobody has said if a place is free or has a bidet, Weezy says it is unknown.</p>
      <p>Routes follow the streets of OpenStreetMap at a walking pace. They do not know about closed gates, floods or footbridges. Look around while you walk.</p>
      <h2>Credits</h2>
      <p>Map data © <Out href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</Out>, under the Open Database License. Detailed map pictures © <Out href="https://carto.com/attributions">CARTO</Out>.</p>
    </Page>
  );
}
