// Scores the Alps index off the main thread. Names are pre-folded in the file.
var peaks = [];
var routes = [];
var byId = {};

function fold(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
}

function scoreOne(query, name) {
  if (!query || !name || name.indexOf(query) < 0) return 0;
  if (name === query) return 1000;
  if (name.indexOf(query) === 0) return 800;
  var words = name.split(' ');
  var i;
  for (i = 0; i < words.length; i++) if (words[i].indexOf(query) === 0) return 700;
  return query.length >= 3 ? 600 : 0;
}

function scorePeak(query, row) {
  var name = row.length > 8 ? row[8] : fold(row[1]);
  var aliases = row.length > 9 ? row[9] : fold(String(row[5] || '').replace(/\|/g, ' '));
  if (name.indexOf(query) < 0 && String(aliases).indexOf(query) < 0) return 0;
  var best = scoreOne(query, name);
  var parts = String(aliases || '').split('|');
  var i;
  for (i = 0; i < parts.length; i++) {
    var score = scoreOne(query, parts[i]);
    if (score > best) best = score;
  }
  return best;
}

function takeTop(list, limit) {
  list.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return (b.elevation || 0) - (a.elevation || 0);
  });
  return list.slice(0, limit);
}

function query(id, text) {
  var hits = [];
  var i;
  for (i = 0; i < peaks.length; i++) {
    var row = peaks[i];
    var score = scorePeak(text, row);
    if (score < 600) continue;
    hits.push({
      type: 'peak', id: row[0], name: row[1], elevation: row[2], lat: row[3], lng: row[4],
      subrange: row[6] || '', country: row[7] || '', score: score, bucket: score >= 1000 ? 3 : score >= 700 ? 2 : 1
    });
  }
  var routesOut = [];
  for (i = 0; i < routes.length; i++) {
    var route = routes[i];
    var folded = route.length > 4 ? route[4] : fold(route[1]);
    var routeScore = scoreOne(text, folded);
    if (routeScore < 600) continue;
    var peak = byId[route[0]] || [];
    routesOut.push({
      type: 'route', peakId: route[0], name: route[1], grade: route[2] || '', url: route[3] || '',
      peakName: peak[1] || '', elevation: peak[2], lat: peak[3], lng: peak[4],
      subrange: peak[6] || '', country: peak[7] || '', score: routeScore,
      bucket: routeScore >= 1000 ? 3 : routeScore >= 700 ? 2 : 1
    });
  }
  self.postMessage({ type: 'hits', id: id, hits: takeTop(hits, 48).concat(takeTop(routesOut, 24)) });
}

function load() {
  fetch('data/ranges/index.json').then(function (response) {
    if (!response.ok) throw new Error('index');
    return response.json();
  }).then(function (manifest) {
    var ranges = (manifest && manifest.ranges) || [];
    return Promise.all(ranges.map(function (range) {
      return fetch(range.search).then(function (response) {
        if (!response.ok) throw new Error(range.search);
        return response.json();
      });
    }));
  }).then(function (docs) {
    docs.forEach(function (doc) {
      (doc.peaks || []).forEach(function (row) {
        peaks.push(row);
        byId[row[0]] = row;
      });
      (doc.routes || []).forEach(function (row) { routes.push(row); });
    });
    self.postMessage({ type: 'ready', count: peaks.length });
  }).catch(function (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err) });
  });
}

self.onmessage = function (event) {
  var data = event.data || {};
  if (data.type === 'load') load();
  else if (data.type === 'query') query(data.id, data.query || '');
};
