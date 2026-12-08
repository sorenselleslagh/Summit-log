# Classify Alps summits for the map.
# Prominence comes from Wikidata P2660 (topographic prominence, CC0) when a
# peak has a Q-id, and from the OpenStreetMap prominence tag when a build
# captured one. Peaks with neither value use a key-col isolation check against
# the other summits in this index: a top within 1.6 km and 250 m of a higher
# neighbour is a ridge objective; a 3800 m summit with no higher neighbour
# inside 8 km is a major summit.
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAJOR_M = 300
RIDGE_M = 150
RIDGE_KM = 1.6
RIDGE_DROP_M = 250
ISOLATED_KM = 8
ISOLATED_ELE = 3800


def distance_km(a, b):
    mean = math.radians((a['lat'] + b['lat']) / 2)
    x = math.radians(a['lng'] - b['lng']) * math.cos(mean)
    y = math.radians(a['lat'] - b['lat'])
    return 6371.0 * math.hypot(x, y)


def nearest_higher(peaks):
    parents = []
    for peak in peaks:
        best = None
        elev = peak.get('elevation') or 0
        for other in peaks:
            if other is peak:
                continue
            if (other.get('elevation') or 0) <= elev:
                continue
            gap = distance_km(peak, other)
            if best is None or gap < best[0]:
                best = (gap, (other.get('elevation') or 0) - elev)
        parents.append(best)
    return parents


def rank_of(peak, parent):
    prom = peak.get('prominence')
    if isinstance(prom, (int, float)):
        if prom >= MAJOR_M:
            return 'major'
        if prom < RIDGE_M:
            return 'ridge'
        return 'secondary'
    elev = peak.get('elevation') or 0
    if parent is None:
        return 'major' if elev >= 3500 else 'secondary'
    dist, drop = parent
    if dist <= RIDGE_KM and drop < RIDGE_DROP_M:
        return 'ridge'
    if dist >= ISOLATED_KM and elev >= ISOLATED_ELE:
        return 'major'
    if elev >= 3000:
        return 'secondary'
    return 'low'


def annotate(peaks, wikidata_prominence=None):
    known = wikidata_prominence or {}
    for peak in peaks:
        if peak.get('prominenceSource') == 'osm' and isinstance(peak.get('prominence'), (int, float)):
            continue
        qid = peak.get('wikidata') or ''
        metres = known.get(qid)
        if isinstance(metres, (int, float)):
            peak['prominence'] = round(float(metres))
            peak['prominenceSource'] = 'wikidata'
        else:
            peak.pop('prominence', None)
            peak['prominenceSource'] = ''
    parents = nearest_higher(peaks)
    counts = {'major': 0, 'ridge': 0, 'secondary': 0, 'low': 0}
    sources = {'wikidata': 0, 'osm': 0, 'keycol': 0}
    for peak, parent in zip(peaks, parents):
        rank = rank_of(peak, parent)
        peak['rank'] = rank
        if not peak.get('prominenceSource'):
            peak['prominenceSource'] = 'keycol'
        counts[rank] = counts.get(rank, 0) + 1
        sources[peak['prominenceSource']] = sources.get(peak['prominenceSource'], 0) + 1
    return {'counts': counts, 'sources': sources}


def load_wikidata(path):
    if not os.path.exists(path):
        return {}
    doc = json.load(open(path))
    if isinstance(doc, dict) and isinstance(doc.get('metres'), dict):
        return {key: float(value) for key, value in doc['metres'].items()}
    if isinstance(doc, dict):
        return {key: float(value) for key, value in doc.items() if key.startswith('Q')}
    return {}


def main():
    display_path = os.path.join(ROOT, 'data/ranges/alps/display.json')
    prom_path = os.path.join(ROOT, 'data/ranges/alps/prominence.json')
    doc = json.load(open(display_path))
    known = load_wikidata(prom_path)
    summary = annotate(doc.get('peaks') or [], known)
    with open(display_path, 'w') as handle:
        json.dump(doc, handle, ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(summary))
    names = {
        'Mont Blanc / Monte Bianco': 'major',
        'Matterhorn': 'major',
        'Dent Blanche': 'major',
        'Gran Paradiso': 'major',
        'Eiger': 'major',
        'Aiguilles Marbrées Nord': 'ridge',
        'Aiguilles Marbrées Sud': 'ridge',
        'Petite Fourche': 'ridge',
    }
    by_name = {peak['name']: peak for peak in doc['peaks']}
    for name, expect in names.items():
        peak = by_name[name]
        print(name, peak['rank'], peak.get('prominence'), peak.get('prominenceSource'), 'OK' if peak['rank'] == expect else 'MISMATCH')


if __name__ == '__main__':
    main()
