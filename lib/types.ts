export type Fee = "free" | "paid" | "unknown";
export type Amenity = "bidet" | "tissue" | "soap" | "wheelchair" | "baby" | "aircon";
/** The sort of place a restroom is in */
export type Kind = "gas" | "mall" | "food" | "station" | "park" | "market" | "church" | "school" | "hospital" | "other";
export interface LatLon { lat: number; lon: number }

export interface Restroom extends LatLon {
  id: string;
  name: string;
  area: string;
  fee: Fee;
  /** Only what is known to be there. A missing one means nobody has said. */
  amenities: Amenity[];
  kind?: Kind;
  /** For customers of the place only */
  customers?: boolean;
  only?: "men" | "women";
  urinal?: boolean;
  open24?: boolean;
  /** seed = hand-picked for Poopipoo, osm = OpenStreetMap, me = added on this device */
  source: "seed" | "osm" | "me";
}

/** What the person noted about a restroom. It never leaves the device by itself. */
export interface Check {
  at: number;
  here?: boolean;
  free?: boolean;
  water?: boolean;
  bidet?: boolean;
  tissue?: boolean;
  soap?: boolean;
  wheelchair?: boolean;
  baby?: boolean;
  aircon?: boolean;
  open24?: boolean;
  stars?: number;
  note?: string;
}

export interface Needs {
  free: boolean; bidet: boolean; tissue: boolean; soap: boolean; wheelchair: boolean; baby: boolean; aircon: boolean; open24: boolean;
  /** Only these sorts of places. None chosen means all of them. */
  kinds: Kind[];
  /** Also show places where nobody has said yes or no */
  unknown: boolean;
}
export type NeedKey = Exclude<keyof Needs, "unknown" | "kinds">;

export interface Place extends LatLon { name: string; also?: string[]; /** 0 city, 1 town, 2 district or landmark, 3 quarter */ o?: number }
export interface SavedTrip { from: Place; to: Place; minutes: number; advice: string }
export interface Settings {
  pace: "slow" | "normal" | "fast";
  directions: "weezy" | "google" | "waze" | "apple";
  look: "light" | "dark" | "auto";
  buzz: boolean;
  voice: boolean;
  /** Photo-like online map, or the street map that is stored on the device */
  onlineMap: boolean;
}
export interface RoadFile { names: string[]; cls: string; name: number[]; lines: string }
