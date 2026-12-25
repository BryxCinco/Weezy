import { fact, KINDS, NEED_KEYS, NEED_LABEL, NO_NEEDS, type Result } from "./restrooms.ts";
import { showMeters } from "./geo.ts";
import type { Check, Kind, NeedKey, Needs, Place, Restroom } from "./types";

/**
 * Ask Weezy. It reads a question in English, Tagalog or Taglish, picks out what
 * the person needs, and answers only from the restroom list. No AI service and
 * nothing is sent anywhere, so it also cannot make a restroom up.
 */
export interface Question {
  kind: "find" | "trip" | "hello" | "unclear";
  needs: Partial<Record<NeedKey, boolean>>;
  /** "cr sa gas station", "mall restroom" */
  kinds: Kind[];
  /** Minutes the person can wait, or null when not said */
  hold: number | null;
  urgent: boolean;
  open24: boolean;
  /** "another one", "yung iba" */
  next: boolean;
  /** Words after "near", "sa", "malapit sa" that may name a place */
  near: string | null;
  here: boolean;
  from: string | null;
  to: string | null;
}

export const plain = (s: string): string =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const NEED_WORDS: Record<NeedKey, RegExp> = {
  free: /\b(free|libre(?:ng)?|walang bayad|wala(?:ng)? bayad|no fee|hindi bayad|di bayad)\b/,
  bidet: /\b(bidets?|tabo|hugas(?:an)?|washlet)\b/,
  tissue: /\b(tissues?|toilet paper|tisyu)\b/,
  soap: /\b(soap|sabon)\b/,
  wheelchair: /\b(wheel ?chairs?|pwd|accessible|disabled|naka ?wheelchair|step free)\b/,
  baby: /\b(baby|diapers?|lampin|sanggol|changing table|nappy)\b/,
  aircon: /\b(aircon(?:ditioned)?|air ?con(?:ditioned)?|air conditioning|malamig)\b/,
  open24: /\b(24 ?hours?|24 ?7|24 ?hrs?|24 oras|madaling araw|all night|magdamag)\b/,
};
const KIND_WORDS: Partial<Record<Kind, string>> = {
  gas: "gas(?:oline)? stations?|gasolinahan|gas(?:oline)?", mall: "(?:shopping )?malls?|supermarkets?", food: "fast ?foods?|restaurants?|resto|kainan|cafes?|coffee shops?", station: "(?:train |bus |lrt |mrt )?stations?|(?:bus )?terminals?",
  park: "parks?|parke", market: "markets?|palengke", church: "church(?:es)?|simbahan", school: "schools?|universit(?:y|ies)|eskwelahan|paaralan", hospital: "hospitals?|ospital",
};
const NUMBER: Record<string, number> = {
  one: 1, isang: 1, isa: 1, two: 2, dalawang: 2, dalawa: 2, dos: 2, three: 3, tatlong: 3, tatlo: 3, tres: 3, four: 4, apat: 4, "apat na": 4, five: 5, limang: 5, lima: 5, singko: 5,
  six: 6, seven: 7, pitong: 7, eight: 8, walong: 8, ten: 10, sampung: 10, sampu: 10, diyes: 10, fifteen: 15, kinse: 15, twenty: 20, bente: 20, thirty: 30, trenta: 30,
};
const URGENT = /\b(urgent|emergency|asap|now na|ngayon na|agad|bilis|bilisan|cant hold|can not hold|cannot hold|about to|natatae|natata ?e|najejebs|jebs|naiihi|nawiwiwi|sasabog|lalabas na|di ko na kaya|hindi ko na kaya|di na kaya|hindi na kaya|di ko na mapigil(?:an)?|hindi ko na mapigil(?:an)?|gotta go|diarrhea|lbm|nagtatae|masakit tiyan)\b/;
const TOPIC = /\b(cr|crs|c r|toilets?|rest ?rooms?|comfort rooms?|bath ?rooms?|wash ?rooms?|banyo|palikuran|kubeta|loo|pee|poop|umihi|ihi|tae|dumumi|malapit|pinakamalapit|nearest|closest|near|nearby)\b/;
const HERE = /\b(near me|near here|around here|dito|malapit sa akin|malapit sakin|sa akin|sakin|nearby|my location|location ko|kung nasaan ako)\b/;
const STOP = /\b(?:na|ako|saan|ano|where|now|ngayon|lang|naman|ba|is|are|any|may|with|that|which|kasi|because|within|in under|kaya|please|pls|po|pero|but|and|at|tapos|yung|ung|ang|for|para|in \d+|\d+|free|libre|libreng|open|bukas|meron|mayroon|cr|toilet|restroom|banyo)\b/;

const clean = (s: string | undefined): string | null => {
  if (!s) return null;
  const cut = s.split(STOP)[0].replace(/\b(the|area|ng)\b/g, " ").replace(/\s+/g, " ").trim();
  return cut.length >= 2 ? cut : null;
};

export function read(text: string): Question {
  const q = plain(text);
  const needs: Question["needs"] = {};
  for (const k of NEED_KEYS) if (NEED_WORDS[k].test(q)) needs[k] = true;
  // "kahit walang bidet", "even without soap", "kahit may bayad": not needed any more
  for (const k of NEED_KEYS) {
    const word = NEED_WORDS[k].source.replace(/^\\b|\\b$/g, "");
    if (k !== "free" && new RegExp(`\\b(kahit wala(?:ng)?|without|no|dont need|di kailangan ng|hindi kailangan ng) (?:a )?${word}`).test(q)) needs[k] = false;
  }
  if (/\b(kahit may bayad|kahit bayad|kahit hindi libre|kahit di libre|ok(?:ay)? lang may bayad|even if paid|paid is (?:ok|okay|fine)|can be paid|i can pay|willing to pay)\b/.test(q)) needs.free = false;

  let hold: number | null = null;
  const words = Object.keys(NUMBER).sort((a, b) => b.length - a.length).join("|");
  const time = new RegExp(`\\b(\\d{1,3}|${words})\\s*(?:minutes?|mins?|minuto(?:ng)?|min|m)\\b`).exec(q);
  if (time) hold = NUMBER[time[1]] ?? Number(time[1]);
  else if (/\b(half an hour|half hour|kalahating oras)\b/.test(q)) hold = 30;
  if (hold !== null) hold = Math.max(1, Math.min(60, hold));
  const urgent = URGENT.test(q);

  const base: Question = {
    kind: "find", needs, kinds: [], hold, urgent, next: /\b(another|next|other one|iba|iba pa|yung iba|ibang|something else|wala na bang iba)\b/.test(q),
    open24: needs.open24 === true,
    near: null, here: HERE.test(q), from: null, to: null,
  };

  const trip = /\b(?:from|galing(?: sa| ng)?|mula(?: sa)?)\s+(.+?)\s+(?:to|hanggang(?: sa)?|papunta(?:ng)?(?: sa)?|going to|punta(?: sa)?)\s+(.+)$/.exec(q)
    ?? /\b()(?:papunta(?:ng)?(?: ako)?(?: sa)?|pupunta(?: ako)?(?: sa)?|walk(?:ing)? to|going to|on (?:the|my) way to)\s+(.+)$/.exec(q);
  if (trip) {
    const to = clean(trip[2]);
    if (to) return { ...base, kind: "trip", from: clean(trip[1]), to };
  }
  const near = /\b(?:malapit sa|malapit dito sa|near|nearest to|closest to|close to|beside|around|sa may|sa loob ng|dito sa|nandito ako sa|andito ako sa|nasa|im at|i am at|im in|i am in|at|in|sa|along)\s+(?!akin\b|me\b|here\b|dito\b|my\b|under\b|\d)(.+)$/.exec(q);
  if (near) base.near = clean(near[1]);
  // "sa gas station" is a sort of place, "sa Cubao station" is one certain place
  for (const [kind, words] of Object.entries(KIND_WORDS) as [Kind, string][]) {
    const alone = base.near !== null && new RegExp(`^(?:a |an |any |mga |isang )?(?:${words})$`).test(base.near);
    if (alone) base.near = null;
    if (alone || new RegExp(`^(?:(?:any|nearest|closest|pinakamalapit na|malapit na|find|find a|show|hanap) )?(?:${words}) (?:na )?(?:may )?(?:cr|crs|toilets?|rest ?rooms?|banyo)\\b`).test(q)) base.kinds = [kind];
  }

  const asked = base.kinds.length > 0 || TOPIC.test(q) || Object.keys(needs).length > 0 || hold !== null || urgent || base.next || base.open24 || base.near !== null || base.here;
  if (!asked) base.kind = /^(hi|hello|hey|helo|kumusta|kamusta|good (?:morning|afternoon|evening)|thanks?|thank you|salamat|ty)\b/.test(q) ? "hello" : "unclear";
  return base;
}

/** Finds the place a person named: areas first, then restrooms, then streets. */
export function locate(name: string, places: Place[], crs: Restroom[], streets: (q: string) => Place[]): Place | null {
  const q = plain(name);
  if (q.length < 2) return null;
  // "Cebu" and "Cebu City", and "Bangar, La Union" by its first part
  const names = places.map((p) => {
    const full = plain(p.name), first = plain(p.name.split(",")[0]);
    return { p, all: [...new Set([full, first, first.replace(/ city$/, ""), first.replace(/^city of /, ""), ...(p.also ?? []).map(plain)])] };
  });
  const exact = names.find((n) => n.all.includes(q));
  if (exact) return exact.p;
  // "SM Seaside" for "SM Seaside City Cebu": every word asked for is in the name
  const words = q.split(" ");
  if (q.length >= 4) {
    const longer = names.filter((n) => n.all.some((a) => words.every((w) => ` ${a} `.includes(` ${w} `)))).sort((a, b) => a.p.name.length - b.p.name.length)[0] ?? names.find((n) => n.all.some((a) => a.startsWith(q)));
    if (longer) return longer.p;
  }
  // "Cubao station" for "Cubao". Unknown extra words can mean a very different
  // place, so only well-known names match on a small part of the question.
  const inside = names.flatMap((n) => n.all.filter((a) => a.length > (n.p.also ? 1 : 3) && ` ${q} `.includes(` ${a} `) && (n.p.also || (n.p.o ?? 2) === 0 || a.length >= q.length * 0.75)).map((a) => ({ p: n.p, size: a.length }))).sort((a, b) => b.size - a.size)[0];
  if (inside) return inside.p;
  if (q.length < 4) return null;
  const cr = crs.find((c) => !c.name.startsWith("Restroom") && plain(c.name).includes(q));
  if (cr) return { name: cr.name, lat: cr.lat, lon: cr.lon };
  return streets(q)[0] ?? null;
}

/** A follow-up like "yung may bidet naman" keeps what was asked before. */
export function merge(before: Question | null, now: Question): Question {
  if (!before || before.kind !== "find" || now.kind !== "find") return now;
  const follow = now.next || (now.near === null && !now.here && (Object.keys(now.needs).length > 0 || now.kinds.length > 0 || now.hold !== null));
  if (!follow) return now;
  return { ...now, needs: { ...before.needs, ...now.needs }, kinds: now.kinds.length ? now.kinds : before.kinds, hold: now.hold ?? before.hold, urgent: now.urgent || (before.urgent && now.hold === null), open24: now.open24 || before.open24, near: now.near ?? (now.here ? null : before.near) };
}
export const needsOf = (q: Question): Needs => ({ ...NO_NEEDS, ...q.needs, kinds: q.kinds });
export const holdOf = (q: Question): number => q.hold ?? (q.urgent ? 5 : 60);

/** What was understood, shown back so a wrong reading is easy to spot. */
export function understood(q: Question, place: string | null): string[] {
  const out = NEED_KEYS.filter((k) => q.needs[k]).map((k) => NEED_LABEL[k]);
  if (q.urgent) out.unshift("Urgent");
  if (q.hold !== null) out.push(`Within ${q.hold} min`);
  out.push(...KINDS.filter((k) => q.kinds.includes(k.kind)).map((k) => k.label));
  if (place) out.push(`Near ${place}`);
  return out;
}

export interface Answer { text: string; pick: Result | null; more: Result[] }

export interface Far { cr: Restroom; meters: number }
export function answer(q: Question, found: { within: Result[]; beyond: Result[] }, everyone: Result[], checks: Record<string, Check>, skip: string[], far: Far[] = []): Answer {
  const fresh = (r: Result) => !skip.includes(r.cr.id) && (!q.open24 || !!r.cr.open24);
  const urgentFirst = (list: Result[]) => (q.urgent ? [...list].sort((a, b) => a.minutes - b.minutes) : list);
  const within = urgentFirst(found.within.filter(fresh));
  const asked = NEED_KEYS.filter((k) => q.needs[k]);
  const doubt = (r: Result) => asked.filter((k) => fact(r.cr, k, checks[r.cr.id]) === null).map((k) => NEED_LABEL[k].toLowerCase());
  const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

  // Certain matches come before maybes, unless waiting is not an option
  const sure = within.filter((r) => r.fit === "yes");
  const pick = q.urgent ? within[0] : sure[0] ?? within[0];
  if (pick) {
    const unknown = doubt(pick);
    const text = unknown.length
      ? `${pick.cr.name} is ${pick.minutes} min away. Nobody has confirmed ${list(unknown)} there yet, so ask first.`
      : `${pick.cr.name} is ${pick.minutes} min away${asked.length ? " and has everything you asked for" : ""}.`;
    // When the pick is only a maybe, also name the closest one that is certain
    const certain = unknown.length && !q.urgent ? found.beyond.filter(fresh).find((r) => r.fit === "yes") : undefined;
    const rest = within.filter((r) => r !== pick).slice(0, 2);
    return {
      text: q.urgent ? `Go now. ${text}` : certain ? `${text} The closest one that is listed with all of that is ${certain.cr.name}, ${certain.minutes} min away.` : text,
      pick, more: (certain ? [...rest.slice(0, 1), certain] : rest).sort((a, b) => a.minutes - b.minutes),
    };
  }
  const later = found.beyond.filter(fresh)[0];
  if (later) return { text: `Nothing fits within ${holdOf(q)} min. The closest match is ${later.cr.name}, ${later.minutes} min away.`, pick: later, more: found.beyond.filter(fresh).slice(1, 3) };
  const any = everyone.filter((r) => !skip.includes(r.cr.id))[0];
  if (any) {
    const why = q.open24 ? "No restroom around here is known to be open 24 hours." : skip.length ? "There are no more matches around here." : "Nothing around here matches all of that.";
    return { text: `${why} The nearest one is ${any.cr.name}, ${any.minutes} min away.`, pick: any, more: [] };
  }
  if (skip.length) return { text: "That was the last one I know around here.", pick: null, more: [] };
  const next = far[0];
  return { text: `No restroom is listed within walking distance. ${next ? `The closest one I know is ${next.cr.name}, about ${showMeters(next.meters)} away. ` : ""}Gas stations, malls and fast food places usually have one.`, pick: null, more: [] };
}
