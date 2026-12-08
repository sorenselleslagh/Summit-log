#!/usr/bin/env python3
"""Build one mountain-range dataset from OpenStreetMap and Camptocamp.

The range outline lives in scripts/ranges/<id>.json. Alps is the first range.
Peaks are OSM natural=peak nodes that have a name. Routes are Camptocamp
collaborative documents (CC BY-SA), with an English title when that locale exists.
The app only reads the JSON this script writes.
"""
import json
import math
import os
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = 'SummitLog-data-build/1.0 (static extract of named peaks and collaborative routes)'
OVERPASS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
]
C2C = 'https://api.camptocamp.org'
CACHE = '/tmp/summitlog-range-cache'
SNOW = {'snow_ice_mixed', 'mountain_climbing', 'ice_climbing'}
ROCK = {'rock_climbing'}
EDGE = {'nord', 'sud', 'north', 'south', 'est', 'ouest', 'east', 'west', 'orientale', 'occidental', 'occidentale'}


def mercator(x, y):
    lng = x / 20037508.342789244 * 180.0
    lat = y / 20037508.342789244 * 180.0
    lat = 180.0 / math.pi * (2 * math.atan(math.exp(lat * math.pi / 180.0)) - math.pi / 2.0)
    return lat, lng


def hav(a, b):
    x = math.radians(a[1] - b[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    y = math.radians(a[0] - b[0])
    return 6371.0 * math.hypot(x, y)


def fold(value):
    text = unicodedata.normalize('NFD', str(value or '').lower())
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Mn')
    text = text.replace('ß', 'ss')
    return re.sub(r'[^a-z0-9]+', ' ', text).strip()


def inside(ring, lng, lat):
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if ((yi > lat) != (yj > lat)) and (lng < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            hit = not hit
        j = i
    return hit


def http_json(url, data=None, attempts=4):
    os.makedirs(CACHE, exist_ok=True)
    key = re.sub(r'[^a-z0-9]+', '-', url.lower())[:180]
    if data:
        key += '-' + re.sub(r'[^a-z0-9]+', '-', data.lower())[:80]
    path = os.path.join(CACHE, key + '.json')
    if os.path.exists(path) and os.path.getsize(path) > 2:
        with open(path) as handle:
            return json.load(handle)
    last = None
    for attempt in range(attempts):
        try:
            body = data.encode() if isinstance(data, str) else data
            req = urllib.request.Request(url, data=body, headers={'User-Agent': UA, 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=120) as response:
                payload = json.load(response)
            with open(path, 'w') as handle:
                json.dump(payload, handle)
            return payload
        except Exception as err:
            last = err
            time.sleep(2 + attempt * 3)
    raise last


def elevation(value):
    if value is None or value == '':
        return None
    match = re.search(r'-?\d+(?:\.\d+)?', str(value).replace(',', '.'))
    if not match:
        return None
    number = float(match.group(0))
    if number < 0 or number > 5000:
        return None
    if abs(number - round(number)) < 0.05:
        return int(round(number))
    return round(number, 1)


def aliases_of(tags, name):
    keys = ('alt_name', 'official_name', 'short_name', 'loc_name', 'old_name',
            'name:fr', 'name:de', 'name:it', 'name:en', 'name:rm', 'name:sl')
    found = []
    seen = {fold(name)}
    for key in keys:
        raw = tags.get(key) or ''
        for part in re.split(r'[;|]', raw):
            text = re.sub(r'\s+', ' ', part).strip()
            if not text or fold(text) in seen:
                continue
            seen.add(fold(text))
            found.append(text)
    return found


def tiles_for(ring):
    min_lng = math.floor(min(point[0] for point in ring))
    max_lng = math.ceil(max(point[0] for point in ring))
    min_lat = math.floor(min(point[1] for point in ring))
    max_lat = math.ceil(max(point[1] for point in ring))
    boxes = []
    lat = min_lat
    while lat < max_lat:
        lng = min_lng
        while lng < max_lng:
            box = (lat, lng, min(lat + 1, max_lat), min(lng + 1, max_lng))
            corners = [(box[1], box[0]), (box[3], box[0]), (box[1], box[2]), (box[3], box[2])]
            center = ((box[1] + box[3]) / 2, (box[0] + box[2]) / 2)
            if inside(ring, center[0], center[1]) or any(inside(ring, x, y) for x, y in corners):
                boxes.append(box)
            lng += 1
        lat += 1
    return boxes


def fetch_box(box, depth=0):
    south, west, north, east = box
    query = '[out:json][timeout:90];node["natural"="peak"]["name"](%s,%s,%s,%s);out body;' % (
        round(south, 4), round(west, 4), round(north, 4), round(east, 4)
    )
    last = None
    for endpoint in OVERPASS:
        try:
            data = http_json(endpoint, 'data=' + query)
            if 'elements' in data:
                return data['elements']
            last = data.get('remark') or 'no elements'
        except Exception as err:
            last = err
        time.sleep(1)
    if depth < 1:
        mid_lat = (south + north) / 2
        mid_lng = (west + east) / 2
        parts = [
            (south, west, mid_lat, mid_lng),
            (south, mid_lng, mid_lat, east),
            (mid_lat, west, north, mid_lng),
            (mid_lat, mid_lng, north, east),
        ]
        rows = []
        for part in parts:
            rows.extend(fetch_box(part, depth + 1))
        return rows
    print('tile failed', box, last, flush=True)
    return []


def peak_from(element, ring):
    tags = element.get('tags') or {}
    name = re.sub(r'\s+', ' ', str(tags.get('name') or '')).strip()
    if not name or element.get('type') != 'node':
        return None
    lat = element.get('lat')
    lng = element.get('lon')
    if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
        return None
    if not inside(ring, lng, lat):
        return None
    osm_id = element.get('id')
    return osm_id, {
        'id': 'osm-%s' % osm_id,
        'osm': osm_id,
        'name': name,
        'elevation': elevation(tags.get('ele')),
        'lat': round(lat, 5),
        'lng': round(lng, 5),
        'aliases': aliases_of(tags, name),
        'wikidata': tags.get('wikidata') or '',
        'prominence': elevation(tags.get('prominence')),
        'prominenceSource': 'osm' if elevation(tags.get('prominence')) is not None else '',
        'subrange': '',
        'countries': [],
        'routes': [],
    }


def collect_peaks(ring):
    peaks = {}
    boxes = tiles_for(ring)
    print('tiles', len(boxes), flush=True)
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {pool.submit(fetch_box, box): box for box in boxes}
        done = 0
        for future in as_completed(futures):
            box = futures[future]
            try:
                elements = future.result()
            except Exception as err:
                print('tile error', box, err, flush=True)
                elements = []
            done += 1
            print('tile', done, '/', len(boxes), box, 'nodes', len(elements), flush=True)
            for element in elements:
                parsed = peak_from(element, ring)
                if parsed:
                    peaks[parsed[0]] = parsed[1]
    return list(peaks.values())


def subranges(peaks):
    path = os.path.join(ROOT, 'data/collections/uiaa-alps-4000.json')
    with open(path) as handle:
        classic = json.load(handle)['collections'][0]['peaks']
    groups = {}
    for peak in classic:
        groups.setdefault(peak.get('subrange') or 'Alps', []).append(peak)
    centres = []
    for name, rows in groups.items():
        lat = sum(row['lat'] for row in rows) / len(rows)
        lng = sum(row['lng'] for row in rows) / len(rows)
        radius = max(hav((lat, lng), (row['lat'], row['lng'])) for row in rows)
        centres.append((name, lat, lng, max(radius, 12) + 15))
    for peak in peaks:
        best = None
        for name, lat, lng, limit in centres:
            dist = hav((peak['lat'], peak['lng']), (lat, lng))
            if dist <= limit and (best is None or dist < best[0]):
                best = (dist, name)
        if best:
            peak['subrange'] = best[1]


def countries(peaks):
    url = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson'
    try:
        data = http_json(url)
    except Exception as err:
        print('countries unavailable', err, flush=True)
        return
    wanted = {
        'France': 'France', 'Italy': 'Italy', 'Switzerland': 'Switzerland', 'Austria': 'Austria',
        'Germany': 'Germany', 'Slovenia': 'Slovenia', 'Liechtenstein': 'Liechtenstein', 'Croatia': 'Croatia'
    }
    shapes = []
    for feature in data.get('features') or []:
        props = feature.get('properties') or {}
        label = props.get('ADMIN') or props.get('NAME')
        if label not in wanted:
            continue
        geom = feature.get('geometry') or {}
        polygons = []
        if geom.get('type') == 'Polygon':
            polygons = [geom.get('coordinates') or []]
        elif geom.get('type') == 'MultiPolygon':
            polygons = geom.get('coordinates') or []
        rings = [polygon[0] for polygon in polygons if polygon]
        shapes.append((wanted[label], rings))
    for peak in peaks:
        found = []
        for label, rings in shapes:
            if any(inside([(point[0], point[1]) for point in ring], peak['lng'], peak['lat']) for ring in rings):
                found.append(label)
        peak['countries'] = found[:1]


def point_of(doc):
    geom = doc.get('geometry') or {}
    raw = geom.get('geom')
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            return None
    if not raw or raw.get('type') != 'Point':
        return None
    coords = raw.get('coordinates') or []
    if len(coords) < 2:
        return None
    if abs(coords[0]) > 180:
        return mercator(coords[0], coords[1])
    return coords[1], coords[0]


def titles(doc):
    return [re.sub(r'\s+', ' ', (item.get('title') or '')).strip() for item in doc.get('locales') or []]


def preferred_title(doc):
    locales = doc.get('locales') or []
    for item in locales:
        if item.get('lang') == 'en' and (item.get('title') or '').strip():
            return re.sub(r'\s+', ' ', item['title']).strip()
    for item in locales:
        if (item.get('title') or '').strip():
            return re.sub(r'\s+', ' ', item['title']).strip()
    return ''


def activity_of(values):
    acts = set(values or [])
    if acts & SNOW and not (acts & ROCK):
        return 'snow-ice-mixed'
    if acts & ROCK and not (acts & SNOW):
        return 'rock'
    if acts & SNOW:
        return 'snow-ice-mixed'
    return None


def glacier_of(value):
    if value is None or value == '':
        return None
    text = str(value)
    if text == 'no':
        return False
    if text.startswith('glacier'):
        return True
    return None


def name_close(peak, doc):
    left = [fold(peak['name'])] + [fold(name) for name in peak['aliases']]
    right = [fold(name) for name in titles(doc) if fold(name)]
    for a in left:
        for b in right:
            if not a or not b:
                continue
            if a == b:
                return True
            short, long = (a, b) if len(a) <= len(b) else (b, a)
            if len(short) < 8 or not long.startswith(short + ' '):
                continue
            extra = [word for word in long[len(short):].split() if word]
            if extra and all(word in EDGE for word in extra):
                return True
    return False


def confident_waypoint(peak, docs):
    hits = []
    for doc in docs or []:
        if doc.get('waypoint_type') not in (None, 'summit', 'peak'):
            continue
        point = point_of(doc)
        if not point or not name_close(peak, doc):
            continue
        dist = hav((peak['lat'], peak['lng']), point)
        elev = doc.get('elevation')
        if isinstance(elev, (int, float)) and isinstance(peak.get('elevation'), (int, float)):
            if abs(elev - peak['elevation']) > 160:
                continue
        if dist > 2.0:
            continue
        hits.append((dist, doc))
    if not hits:
        return None
    hits.sort(key=lambda item: item[0])
    if len(hits) > 1 and hits[1][0] < hits[0][0] + 0.15 and hits[0][0] > 0.4:
        return None
    return hits[0][1]


def route_record(doc):
    name = preferred_title(doc)
    if not name or not doc.get('document_id'):
        return None
    activity = activity_of(doc.get('activities'))
    if activity not in ('snow-ice-mixed', 'rock'):
        return None
    return {
        'name': name,
        'grade': doc.get('global_rating') or None,
        'glacier': glacier_of(doc.get('glacier_gear')),
        'activity': activity,
        'url': 'https://www.camptocamp.org/routes/' + str(doc.get('document_id')),
    }


def add_alias(peak, text):
    text = re.sub(r'\s+', ' ', str(text or '')).strip()
    if not text or fold(text) == fold(peak['name']):
        return
    if any(fold(name) == fold(text) for name in peak['aliases']):
        return
    peak['aliases'].append(text)


def routes_for(peak):
    found = http_json(C2C + '/waypoints?wt=summit&limit=8&q=' + urllib.parse.quote(peak['name']))
    waypoint = confident_waypoint(peak, found.get('documents') or [])
    if not waypoint:
        stripped = re.sub(r'\b(nord|sud|north|south|est|ouest|east|west)\b', ' ', peak['name'], flags=re.I)
        stripped = re.sub(r'\s+', ' ', stripped).strip()
        if fold(stripped) and fold(stripped) != fold(peak['name']):
            found = http_json(C2C + '/waypoints?wt=summit&limit=8&q=' + urllib.parse.quote(stripped))
            waypoint = confident_waypoint(peak, found.get('documents') or [])
    if waypoint:
        for title in titles(waypoint):
            add_alias(peak, title)
    routes = []
    if not waypoint:
        return routes
    listed = http_json(C2C + '/routes?limit=30&w=' + str(waypoint['document_id']))
    seen = set()
    for doc in listed.get('documents') or []:
        record = route_record(doc)
        if not record or record['url'] in seen:
            continue
        seen.add(record['url'])
        routes.append(record)
        if len(routes) >= 8:
            break
    return routes


def attach_routes(peaks):
    targets = [peak for peak in peaks if isinstance(peak.get('elevation'), (int, float)) and peak['elevation'] >= 3000]
    print('route targets', len(targets), flush=True)
    matched = 0
    route_count = 0
    done = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {pool.submit(routes_for, peak): peak for peak in targets}
        for future in as_completed(futures):
            peak = futures[future]
            done += 1
            try:
                routes = future.result()
            except Exception as err:
                print('route fail', peak['name'], err, flush=True)
                routes = []
            if routes:
                peak['routes'] = routes
                matched += 1
                route_count += len(routes)
            if done % 40 == 0:
                print('routes', done, '/', len(targets), 'matched', matched, flush=True)
            time.sleep(0.05)
    return matched, route_count


def write_outputs(range_id, range_name, peaks, matched, route_count):
    out_dir = os.path.join(ROOT, 'data/ranges', range_id)
    os.makedirs(out_dir, exist_ok=True)
    peaks.sort(key=lambda peak: (-(peak['elevation'] or -1), peak['name']))
    search_peaks = []
    search_routes = []
    display = []
    for peak in peaks:
        alias_text = '|'.join(peak['aliases'])
        search_peaks.append([
            peak['id'], peak['name'], peak['elevation'], peak['lat'], peak['lng'],
            alias_text, peak['subrange'], ' / '.join(peak['countries']),
            fold(peak['name']), '|'.join(fold(alias) for alias in peak['aliases'] if alias),
        ])
        for route in peak['routes']:
            search_routes.append([peak['id'], route['name'], route.get('grade') or '', route['url'], fold(route['name'])])
        if isinstance(peak.get('elevation'), (int, float)) and peak['elevation'] >= 3000:
            display.append({
                'id': peak['id'],
                'name': peak['name'],
                'elevation': peak['elevation'],
                'lat': peak['lat'],
                'lng': peak['lng'],
                'aliases': peak['aliases'],
                'subrange': peak['subrange'],
                'countries': peak['countries'],
                'wikidata': peak['wikidata'],
                'osm': peak['osm'],
                'routes': peak['routes'],
                'prominence': peak.get('prominence'),
                'prominenceSource': peak.get('prominenceSource') or '',
            })
    import importlib.util
    spec = importlib.util.spec_from_file_location(
        'classify_peaks', os.path.join(ROOT, 'scripts/classify_peaks.py'))
    classifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(classifier)
    prom_path = os.path.join(out_dir, 'prominence.json')
    classifier.annotate(display, classifier.load_wikidata(prom_path))
    licence = 'Peaks: OpenStreetMap contributors, ODbL. Routes: Camptocamp contributors, CC BY-SA. Empty route lists mean no confident match.'
    with open(os.path.join(out_dir, 'search.json'), 'w') as handle:
        json.dump({
            'range': range_id,
            'name': range_name,
            'licence': licence,
            'peaks': search_peaks,
            'routes': search_routes,
        }, handle, ensure_ascii=False, separators=(',', ':'))
        handle.write('\n')
    with open(os.path.join(out_dir, 'display.json'), 'w') as handle:
        json.dump({
            'range': range_id,
            'name': range_name,
            'licence': licence,
            'peaks': display,
        }, handle, ensure_ascii=False, separators=(',', ':'))
        handle.write('\n')
    counts = {
        'range': range_id,
        'indexed': len(search_peaks),
        'display': len(display),
        'withRoutes': matched,
        'routes': route_count,
    }
    with open(os.path.join(out_dir, 'counts.json'), 'w') as handle:
        json.dump(counts, handle, indent=2)
        handle.write('\n')
    index_path = os.path.join(ROOT, 'data/ranges/index.json')
    index = {'ranges': []}
    if os.path.exists(index_path):
        with open(index_path) as handle:
            index = json.load(handle)
    entry = {
        'id': range_id,
        'name': range_name,
        'search': 'data/ranges/%s/search.json' % range_id,
        'display': 'data/ranges/%s/display.json' % range_id,
    }
    index['ranges'] = [row for row in index.get('ranges') or [] if row.get('id') != range_id]
    index['ranges'].append(entry)
    os.makedirs(os.path.dirname(index_path), exist_ok=True)
    with open(index_path, 'w') as handle:
        json.dump(index, handle, indent=2)
        handle.write('\n')
    print(json.dumps(counts), flush=True)


def main():
    import sys
    range_id = sys.argv[1] if len(sys.argv) > 1 else 'alps'
    with open(os.path.join(ROOT, 'scripts/ranges', range_id + '.json')) as handle:
        spec = json.load(handle)
    ring = [(point[0], point[1]) for point in spec['ring']]
    for label, lng, lat in (
        ('marbree', 6.94098, 45.85137),
        ('fourche', 7.02219, 45.9806),
        ('blanc', 6.865, 45.83278),
    ):
        if not inside(ring, lng, lat):
            raise SystemExit('range outline misses ' + label)
    peaks = collect_peaks(ring)
    print('named peaks', len(peaks), flush=True)
    subranges(peaks)
    countries(peaks)
    matched, route_count = attach_routes(peaks)
    write_outputs(spec['id'], spec['name'], peaks, matched, route_count)


if __name__ == '__main__':
    main()
