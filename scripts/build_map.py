"""
Builds the map of the whole country from one OpenStreetMap file.

    pip install osmium shapely
    curl -LO https://download.geofabrik.de/asia/philippines-latest.osm.pbf
    python scripts/build_map.py philippines-latest.osm.pbf

Writes public/data/:
    cells/<x>-<y>.json   streets and water of one square, 0.1 degrees (about 11 km) wide
    index.json           which squares exist and how big they are
    land.json            rough outline of the islands, for the zoomed-out map
    restrooms.json       every public restroom
    places.json          cities, towns, districts and well-known places, for the search

The GitHub workflow in .github/workflows/map.yml does all of this by itself.
"""
import argparse, json, math, os, re, shutil, sys
from collections import defaultdict

import osmium
import shapely.wkb
from shapely import make_valid
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, polygonize, unary_union
from shapely.strtree import STRtree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data")
STEP = 0.1                       # size of a square
FIRST = (12_100_000, 1_458_000)  # where the first line starts from, also in lib/roads.ts
PIECE_M = 300                    # long streets are cut, so an area can be loaded by itself

# 0 expressway (never walked on), 1 main road ... 4 small street, 5 footpath
CLASS = {"motorway": 0, "motorway_link": 0, "trunk": 1, "trunk_link": 1, "primary": 1, "primary_link": 1,
         "secondary": 2, "secondary_link": 2, "tertiary": 3, "tertiary_link": 3,
         "residential": 4, "unclassified": 4, "living_street": 4, "service": 4, "road": 4, "track": 4,
         "pedestrian": 5, "footway": 5, "path": 5, "steps": 5}


def cell_of(lon, lat): return math.floor(lon / STEP + 1e-9), math.floor(lat / STEP + 1e-9)
def key_of(c): return f"{c[0]}-{c[1]}"
def box_of(c): return box(c[0] * STEP, c[1] * STEP, (c[0] + 1) * STEP, (c[1] + 1) * STEP)


def meters(a, b):
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * 111_320 * k, (a[1] - b[1]) * 110_640)


# ---------- writing ----------
def number(v, out):
    v = ~(v << 1) if v < 0 else v << 1
    while v >= 32:
        out.append(chr((v & 31 | 32) + 63))
        v >>= 5
    out.append(chr(v + 63))


def encode(roads):
    """roads: list of (class, name, [(lon, lat) * 1e5 as whole numbers])"""
    names, ids, cls, name, lines = [""], {"": 0}, [], [], []
    first = FIRST
    for c, n, pts in roads:
        if n not in ids:
            ids[n] = len(names)
            names.append(n)
        out, last = [], first
        for p in pts:
            number(p[0] - last[0], out)
            number(p[1] - last[1], out)
            last = p
        first = pts[0]
        cls.append(str(c))
        name.append(ids[n])
        lines.append("".join(out))
    return {"names": names, "cls": "".join(cls), "name": name, "lines": "\n".join(lines)}


def polygons(shape):
    parts = [g for g in getattr(shape, "geoms", [shape]) if isinstance(g, (Polygon, MultiPolygon))]
    return [q for g in parts for q in getattr(g, "geoms", [g]) if not q.is_empty]


def rings(shape, digits=5):
    """Polygons as lists of rings, the way the app draws them."""
    return [[[[round(x, digits), round(y, digits)] for x, y in r.coords] for r in [q.exterior, *q.interiors]] for q in map(orient, polygons(shape))]


def write_cells(roads, water, date, out=OUT):
    """roads: {cell: [...]}, water: {cell: shape}"""
    folder = os.path.join(out, "cells")
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)
    cells = {}
    for c in sorted(roads):
        body = {"roads": encode(roads[c]), "water": rings(water[c]) if c in water else []}
        text = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
        with open(os.path.join(folder, key_of(c) + ".json"), "w", encoding="utf8") as f:
            f.write(text)
        cells[key_of(c)] = len(text.encode()) // 1024 + 1
    with open(os.path.join(out, "index.json"), "w") as f:
        json.dump({"step": STEP, "updated": date, "cells": cells}, f, separators=(",", ":"))
    return cells


def write_rows(name, rows, out=OUT):
    with open(os.path.join(out, name), "w", encoding="utf8") as f:
        f.write("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]\n")


# ---------- reading ----------
def cut(points):
    """Splits a street into pieces of about PIECE_M metres that share their end points."""
    part, length = [points[0]], 0
    for a, b in zip(points, points[1:]):
        part.append(b)
        length += meters((a[0] / 1e5, a[1] / 1e5), (b[0] / 1e5, b[1] / 1e5))
        if length > PIECE_M:
            yield part
            part, length = [b], 0
    if len(part) > 1:
        yield part


GENERIC = re.compile(r"^(public |pay |male |female |men'?s? |women'?s? )*(cr|c\.r\.|toilets?|restrooms?|comfort rooms?|wash ?rooms?|urinals?|men|women|men/women|\d+f)( rooms?)?$", re.I)


# Who looks after a toilet is not a name that helps anyone to find it
OFFICE = re.compile(r"authority|mmda|miaa|corporation|government|railways|department|barangay|municipal|^city of|city (hall|gov)|lgu|^sm$", re.I)


def restroom(kind, number_, lon, lat, t):
    """One OpenStreetMap toilet in the app's form, or None when the public cannot use it."""
    if t.get("access") in ("private", "no", "permit", "residents", "employees") or t.get("airside") == "yes":
        return None
    yes = lambda k: t.get(k) in ("yes", "designated")
    fee = t.get("fee") or t.get("toilets:fee")
    wash = t.get("toilets:wash", "") + t.get("toilets:hygienic_cleansing", "")
    has = [k for k, ok in {
        "bidet": yes("bidet") or re.search(r"bidet|washlet", wash),
        "tissue": yes("toilets:paper_supplied") or "toilet_paper" in wash,
        "soap": yes("handwashing:soap"),
        "wheelchair": yes("wheelchair") or yes("toilets:wheelchair"),
        "baby": yes("changing_table"),
        "aircon": yes("air_conditioning"),
    }.items() if ok]
    men = t.get("male") in ("yes", "only", "designated") and t.get("female") not in ("yes", "only") and t.get("unisex") != "yes"
    women = t.get("female") in ("yes", "only", "designated") and t.get("male") not in ("yes", "only") and t.get("unisex") != "yes"
    own = t.get("name", "").strip()
    r = {"id": f"{kind}{number_}", "name": "" if GENERIC.match(own) else own, "place": t.get("addr:housename") or ("" if OFFICE.search(t.get("operator", "")) else t.get("operator", "")), "area": "",
         "lat": round(lat, 5), "lon": round(lon, 5), "fee": "unknown" if not fee or fee == "unknown" else "free" if fee == "no" else "paid", "amenities": has}
    if t.get("access") == "customers":
        r["customers"] = True
    if t.get("opening_hours") == "24/7":
        r["open24"] = True
    if t.get("toilets:position") == "urinal":
        r["urinal"] = True
        r["only"] = "men"
    elif men:
        r["only"] = "men"
    elif women:
        r["only"] = "women"
    r["source"] = "osm"
    return r


def read(path, area):
    west, south, east, north = area
    inside = lambda lon, lat: west <= lon <= east and south <= lat <= north
    roads, toilets, places, coast, lakes, sites, grounds, pumps = defaultdict(list), [], [], [], [], [], [], []

    print("Streets", flush=True)
    ways = osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY).with_locations() \
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("highway", "natural", "amenity"))
    for w in ways:
        t = w.tags
        spots = lambda: [(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if t.get("amenity") == "toilets":
            pts = spots()
            if pts:
                r = restroom("w", w.id, sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), dict(t))
                if r and inside(r["lon"], r["lat"]):
                    toilets.append(r)
        if t.get("natural") == "coastline":
            coast.append(spots())
        c = CLASS.get(t.get("highway", ""))
        closed = t.get("access") in ("private", "no") and t.get("foot") not in ("yes", "designated", "permissive") or t.get("foot") in ("private", "no") and c != 0
        if c is None or closed or t.get("area") == "yes" or t.get("indoor") == "yes" or t.get("footway") == "sidewalk" or t.get("service") in ("driveway", "parking_aisle", "drive-through"):
            continue
        pts = []
        for lon, lat in spots():
            p = (round(lon * 1e5), round(lat * 1e5))
            if not pts or pts[-1] != p:
                pts.append(p)
        if len(pts) < 2 or not inside(pts[0][0] / 1e5, pts[0][1] / 1e5):
            continue
        name = " ".join((t.get("name") or t.get("ref") or "").split())
        for part in cut(pts):
            roads[cell_of(part[0][0] / 1e5, part[0][1] / 1e5)].append((c, name, part))

    print("Restrooms and places", flush=True)
    rank = {"city": 0, "town": 1, "suburb": 2, "quarter": 3, "village": 4, "neighbourhood": 4}
    known = {"tourism": {"attraction", "museum", "viewpoint", "zoo", "theme_park"}, "shop": {"mall"}, "railway": {"station"}, "aeroway": {"aerodrome"},
             "amenity": {"bus_station", "ferry_terminal", "university", "marketplace"}}
    for n in osmium.FileProcessor(path, osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("amenity", "place", *known)):
        if not n.location.valid() or not inside(n.lon, n.lat):
            continue
        t = n.tags
        if t.get("amenity") == "toilets":
            r = restroom("n", n.id, n.lon, n.lat, dict(t))
            if r:
                toilets.append(r)
            continue
        if t.get("amenity") == "fuel":
            pumps.append((n.lon, n.lat))
        name = t.get("name")
        order = rank.get(t.get("place")) if "place" in t else 2 if any(t.get(k) in v for k, v in known.items()) else None
        if name and order is not None:
            places.append((order, name.strip(), round(n.lat, 4), round(n.lon, 4)))

    print("Water", flush=True)
    wkb = osmium.geom.WKBFactory()
    building = [("shop", "mall"), ("amenity", "university"), ("amenity", "college"), ("amenity", "school"), ("amenity", "hospital"), ("amenity", "place_of_worship"),
                ("amenity", "marketplace"), ("amenity", "bus_station"), ("aeroway", "terminal"), ("leisure", "park"), ("shop", "supermarket"), ("shop", "department_store")]
    sort = {("shop", "mall"): "mall", ("shop", "supermarket"): "mall", ("shop", "department_store"): "mall", ("amenity", "university"): "school", ("amenity", "college"): "school", ("amenity", "school"): "school",
            ("amenity", "hospital"): "hospital", ("amenity", "place_of_worship"): "church", ("amenity", "marketplace"): "market", ("amenity", "bus_station"): "station", ("aeroway", "terminal"): "station",
            ("public_transport", "station"): "station", ("railway", "station"): "station", ("leisure", "park"): "park", ("leisure", "garden"): "park", ("tourism", "museum"): "park", ("tourism", "zoo"): "park",
            ("amenity", "fuel"): "gas", ("amenity", "fast_food"): "food", ("amenity", "restaurant"): "food", ("amenity", "cafe"): "food", ("amenity", "food_court"): "food"}
    wet = osmium.filter.TagFilter(("natural", "water"), ("waterway", "riverbank"), ("aeroway", "aerodrome"), *building, *sort)
    for a in osmium.FileProcessor(path).with_areas(wet).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)).with_filter(wet):
        try:
            shape = shapely.wkb.loads(wkb.create_multipolygon(a), hex=True)
        except RuntimeError:
            continue
        ground = next((kind for (k, v), kind in sort.items() if a.tags.get(k) == v), None)
        if ground:
            grounds.append((ground, make_valid(shape)))
        if a.tags.get("natural") == "water" or a.tags.get("waterway") == "riverbank":
            if shape.area > 1.2e-6:  # about 15,000 square metres
                lakes.append(make_valid(shape.simplify(0.00004)))
        elif a.tags.get("name") and any(a.tags.get(k) == v for k, v in [*building, ("aeroway", "aerodrome")]):
            p = shape.representative_point()
            if inside(p.x, p.y):
                name = " ".join(a.tags["name"].split())
                if a.tags.get("aeroway") != "aerodrome":
                    sites.append((name, make_valid(shape)))
                if a.tags.get("shop") == "mall" or a.tags.get("aeroway") or a.tags.get("amenity") in ("university", "hospital", "bus_station"):
                    places.append((2, name, round(p.y, 4), round(p.x, 4)))
    return roads, toilets, places, coast, lakes, sites, grounds, pumps


def seas(coast, lakes, cells):
    """What is not inside a closed coastline is sea. Lakes and rivers are added on top."""
    islands = [make_valid(p) for p in polygonize(linemerge([LineString(c) for c in coast if len(c) > 1]))] if coast else []
    land_tree, lake_tree = STRtree(islands), STRtree(lakes)
    water = {}
    for c in cells:
        b = box_of(c)
        land = unary_union([islands[i].intersection(b) for i in land_tree.query(b)]) if islands else Polygon()
        # A square without any known island shape is drawn as land, never as sea
        sea = b.difference(land.simplify(0.00003)) if not land.is_empty else Polygon()
        wet = unary_union([sea, *[lakes[i].intersection(b) for i in lake_tree.query(b)]])
        if not wet.is_empty:
            water[c] = wet
    big = unary_union([i.simplify(0.002) for i in islands if i.area > 0.0002])
    # Lakes of about 10 square km and up (Laguna de Bay, Taal, Lanao) are cut out of the rough outline
    big = make_valid(big).difference(unary_union([make_valid(i.simplify(0.002)) for i in lakes if i.area > 0.0008]))
    return water, MultiPolygon(polygons(big))


KINDS = [(kind, re.compile(rf"\b({words})\b", re.I)) for kind, words in {
    "station": r"[lm]rt(-?\d)?|station|terminal|airport|pitx|pier|port|pnr",
    "gas": r"gas station|gasoline|petron|shell|caltex|sea ?oil|uni ?oil|clean ?fuel|phoenix|jetti|flying v|ptt|metro oil",
    "mall": r"mall|sm|robinsons?|gaisano|shopping|shoppers|supermarket|hypermarket|puregold|savemore|department store|glorietta|greenbelt|landmark|trinoma|gateway",
    "market": r"market|palengke|divisoria|talipapa",
    "hospital": r"hospital|medical|clinic|health center|infirmary",
    "school": r"university|college|school|institute|academy|campus",
    "church": r"church|cathedral|chapel|basilica|shrine|parish|mosque|masjid|temple",
    "food": r"jollibee|mcdonald'?s?|kfc|chowking|mang inasal|greenwich|burger king|starbucks|restaurant|cafe|coffee|food court|foodcourt|eatery|grill|bakery|pizza",
    "park": r"park|plaza|garden|beach|circle|zoo|falls|playground|luneta|museum|resort|viewpoint|view deck|baywalk",
}.items()]


def kind_of(name, inside, near_fuel):
    """What sort of place it is: by its name, then by the place around it on the map. None when unknown."""
    for kind, words in KINDS:
        if not name.startswith("Restroom ") and words.search(name):
            return kind
    return inside or ("gas" if near_fuel else None)


FUEL = re.compile(r"petron|shell|caltex|sea ?oil|uni ?oil|clean ?fuel|phoenix|jetti|flying v|ptt|uno|total|metro oil", re.I)


def name_restrooms(toilets, roads, places, seeds, sites=(), known=None, grounds=(), pumps=()):
    """Most toilets have no name on the map, so they get the street or place next to them."""
    streets, towns = defaultdict(list), defaultdict(list)
    size = 500  # 0.005 degrees
    for pieces in roads.values():
        for c, n, pts in pieces:
            if len(n) < 2 or c == 0:
                continue
            for a, b in zip(pts, pts[1:]):
                for gx in range(min(a[0], b[0]) // size, max(a[0], b[0]) // size + 1):
                    for gy in range(min(a[1], b[1]) // size, max(a[1], b[1]) // size + 1):
                        streets[gx, gy].append((n, a, b))
    for o, n, lat, lon in places:
        towns[int(lon * 10), int(lat * 10)].append((o, n, lon, lat))

    tree = STRtree([s for _, s in sites])

    def inside_of(r):
        """The mall, church, school or park that the restroom is in. The smallest one wins."""
        p = Point(r["lon"], r["lat"])
        return min(((sites[i][1].area, sites[i][0]) for i in tree.query(p, predicate="intersects")), default=(0, ""))[1] if len(sites) else ""

    ground_tree, pump_grid = STRtree([s for _, s in grounds]), defaultdict(list)
    for lon, lat in pumps:
        pump_grid[int(lon * 1000), int(lat * 1000)].append((lon, lat))

    def sort_of(r):
        p = Point(r["lon"], r["lat"])
        ground = min(((grounds[i][1].area, grounds[i][0]) for i in ground_tree.query(p, predicate="intersects")), default=(0, None))[1] if len(grounds) else None
        gx, gy = int(r["lon"] * 1000), int(r["lat"] * 1000)
        fuel = any(meters(q, (r["lon"], r["lat"])) < 45 for dx in (-1, 0, 1) for dy in (-1, 0, 1) for q in pump_grid.get((gx + dx, gy + dy), ()))
        return kind_of(r["name"], ground, fuel)

    def street(r):
        x, y = r["lon"] * 1e5, r["lat"] * 1e5
        k = math.cos(math.radians(r["lat"])) * 1.1132
        best = (400, "")
        for gx in (-1, 0, 1):
            for gy in (-1, 0, 1):
                for n, a, b in streets.get((int(x) // size + gx, int(y) // size + gy), ()):
                    ax, ay, dx, dy = (a[0] - x) * k, (a[1] - y) * 1.1064, (b[0] - a[0]) * k, (b[1] - a[1]) * 1.1064
                    f = max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy or 1)))
                    best = min(best, (math.hypot(ax + f * dx, ay + f * dy), n))
        return best

    def near(r, orders, limit):
        gx, gy, found = int(r["lon"] * 10), int(r["lat"] * 10), []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                found += [(meters((lon, lat), (r["lon"], r["lat"])), n) for o, n, lon, lat in towns.get((gx + dx, gy + dy), ()) if o in orders]
        found = [f for f in found if f[0] < limit]
        return min(found)[1] if found else ""

    out, grid, used = [], defaultdict(list), {}
    for r in seeds + sorted(toilets, key=lambda r: (-bool(r["name"] or r["place"]), -len(r["amenities"]), r["id"])):
        gx, gy = int(r["lon"] * 1000), int(r["lat"] * 1000)
        if r["source"] == "osm":
            # Hand-picked entries win within 30 m; doors 14 m apart are the same restroom
            around = [o for dx in (-1, 0, 1) for dy in (-1, 0, 1) for o in grid.get((gx + dx, gy + dy), ())]
            same = next((o for o in around if meters((o["lon"], o["lat"]), (r["lon"], r["lat"])) < (30 if o["source"] == "seed" else 14)), None)
            if same:
                # A men's door next to a women's door: the place is for both
                if same.get("only") != r.get("only") and not r.get("urinal"):
                    same.pop("only", None)
                    same.pop("urinal", None)
                continue
            far, st = street(r)
            town = near(r, (0, 1), 15_000)
            place = r.pop("place")
            r["name"] = (known or {}).get(r["id"]) or r["name"]
            if not r["name"]:
                place = place or inside_of(r)
                if place:
                    r["name"] = f"{place}, {st}" if FUEL.search(place) and st else place
                elif st and far < 60:
                    r["name"] = f"Restroom on {st}"
                else:
                    by = near(r, (2,), 250) or st or near(r, (2, 3, 4), 3000) or town
                    r["name"] = f"Restroom near {by}" if by else "Public restroom"
            r["area"] = ", ".join(x for x in (st if far < 60 else "", town) if x)
        # The town tells apart the same name in two provinces; a number does the rest
        full = r["name"]
        town = r["area"].split(", ")[-1]
        if full in used and town and used[full] != town:
            full = f"{full}, {town}"
        base, n = full, 1
        while full in used:
            n += 1
            full = f"{base} ({n})"
        used[full] = town
        r["name"] = full
        kind = sort_of(r)
        if kind:
            r["kind"] = kind
        grid[gx, gy].append(r)
        out.append(r)
    return out


def name_places(places):
    """Cities first. The same name in two provinces gets the closest city or town behind it."""
    towns = [(n, lon, lat) for o, n, lat, lon in places if o <= 1]
    count, rows, taken = defaultdict(int), [], set()
    for _, n, _, _ in places:
        count[n.lower()] += 1
    for o, n, lat, lon in sorted(places):
        if o == 4 or o == 3 and count[n.lower()] > 25:  # barangays only help to name restrooms
            continue
        if count[n.lower()] > 1 and o > 0 and towns:
            t = min((t for t in towns if t[0].lower() != n.lower()), key=lambda t: (t[1] - lon) ** 2 + (t[2] - lat) ** 2, default=None)
            if t:
                n = f"{n}, {t[0]}"
        if n in taken:
            continue
        taken.add(n)
        rows.append({"name": n, "lat": lat, "lon": lon, "o": o})
    return rows


def main():
    p = argparse.ArgumentParser()
    p.add_argument("pbf")
    p.add_argument("--box", default="116.7,4.4,126.8,21.3", help="west,south,east,north")
    p.add_argument("--out", default=OUT)
    a = p.parse_args()
    date = (osmium.io.Reader(a.pbf, osmium.osm.NOTHING).header().get("osmosis_replication_timestamp") or "")[:10]
    roads, toilets, places, coast, lakes, sites, grounds, pumps = read(a.pbf, tuple(map(float, a.box.split(","))))
    if not roads:
        sys.exit("No streets in that file. Nothing was changed.")
    water, land = seas(coast, lakes, roads)
    with open(os.path.join(ROOT, "data", "seeds.json"), encoding="utf8") as f:
        seeds = [{**s, "name": re.sub(r" CR\b", "", s["name"], count=1), "amenities": ["aircon" if x == "air-conditioned" else x for x in s["amenities"]]} for s in json.load(f)]
    os.makedirs(a.out, exist_ok=True)
    cells = write_cells(roads, water, date, a.out)
    with open(os.path.join(ROOT, "data", "names.json"), encoding="utf8") as f:
        known = json.load(f)
    crs = name_restrooms(toilets, roads, places, seeds, sites, known, grounds, pumps)
    write_rows("restrooms.json", crs, a.out)
    rows = name_places(places)
    write_rows("places.json", rows, a.out)
    if not land.is_empty:
        with open(os.path.join(a.out, "land.json"), "w") as f:
            json.dump(rings(land, 3), f, separators=(",", ":"))
    print(f"{len(cells)} squares, {sum(cells.values()) / 1024:.1f} MB, {sum(map(len, roads.values()))} streets, {len(crs)} restrooms, {len(rows)} places, largest square {max(cells.values())} KB, map of {date or 'unknown date'}")


if __name__ == "__main__":
    main()
