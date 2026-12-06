// Lazy mountain-range search. The compact index loads on the first query.
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SummitRanges = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var manifest = null;
  var manifestLoading = false;
  var manifestWait = [];
  var searchDocs = null;
  var searchLoading = false;
  var searchWait = [];
  var displayPeaks = null;
  var displayLoading = false;
  var displayWait = [];
  var byId = {};
  var problemsOpen = false;
  var problemsQuery = '';

  function partners() {
    return root.SummitPartners || null;
  }

  function fold(value) {
    var lib = partners();
    if (lib && lib.fold) return lib.fold(value);
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function scoreText(query, text) {
    var lib = partners();
    if (lib && lib.scoreText) return lib.scoreText(query, text);
    var q = fold(query);
    var n = fold(text);
    if (!q || !n) return 0;
    if (n === q) return 1000;
    if (n.indexOf(q) === 0) return 800;
    var words = n.split(' ');
    var i;
    for (i = 0; i < words.length; i++) if (words[i].indexOf(q) === 0) return 700;
    if (q.length >= 3 && n.indexOf(q) >= 0) return 600;
    return 0;
  }

  function scoreNames(query, name, aliases) {
    var best = scoreText(query, name);
    String(aliases || '').split('|').forEach(function (alias) {
      var score = scoreText(query, alias);
      if (score > best) best = score;
    });
    return best;
  }

  function bucket(score) {
    if (score >= 1000) return 3;
    if (score >= 700) return 2;
    return score ? 1 : 0;
  }

  function remember(peaks) {
    (peaks || []).forEach(function (peak) {
      if (peak && peak.id) byId[peak.id] = peak;
    });
  }

  function loadJson(url, done) {
    if (typeof fetch !== 'function') {
      done(null);
      return;
    }
    fetch(url).then(function (response) {
      if (!response.ok) throw new Error(url);
      return response.json();
    }).then(function (data) { done(data); }).catch(function () { done(null); });
  }

  function ensureManifest(done) {
    if (manifest) {
      if (done) done(manifest);
      return;
    }
    if (done) manifestWait.push(done);
    if (manifestLoading) return;
    manifestLoading = true;
    loadJson('data/ranges/index.json', function (data) {
      manifest = data || { ranges: [] };
      manifestLoading = false;
      var wait = manifestWait.slice();
      manifestWait = [];
      wait.forEach(function (fn) { fn(manifest); });
    });
  }

  function finishWait(list, value) {
    var wait = list.slice();
    list.length = 0;
    wait.forEach(function (fn) { fn(value); });
  }

  function ensureSearch(done) {
    if (searchDocs) {
      if (done) done(searchDocs);
      return;
    }
    if (done) searchWait.push(done);
    if (searchLoading) return;
    searchLoading = true;
    ensureManifest(function (doc) {
      var ranges = (doc && doc.ranges) || [];
      if (!ranges.length) {
        searchDocs = [];
        searchLoading = false;
        finishWait(searchWait, searchDocs);
        return;
      }
      var pending = ranges.length;
      var docs = [];
      ranges.forEach(function (range, index) {
        loadJson(range.search, function (data) {
          docs[index] = data || { peaks: [], routes: [] };
          pending -= 1;
          if (pending) return;
          searchDocs = docs;
          searchLoading = false;
          finishWait(searchWait, searchDocs);
        });
      });
    });
  }

  function ensureDisplay(done) {
    if (displayPeaks) {
      if (done) done(displayPeaks);
      return;
    }
    if (done) displayWait.push(done);
    if (displayLoading) return;
    displayLoading = true;
    ensureManifest(function (doc) {
      var ranges = (doc && doc.ranges) || [];
      if (!ranges.length) {
        displayPeaks = [];
        displayLoading = false;
        finishWait(displayWait, displayPeaks);
        return;
      }
      var pending = ranges.length;
      var rows = [];
      ranges.forEach(function (range) {
        loadJson(range.display, function (data) {
          ((data && data.peaks) || []).forEach(function (peak) { rows.push(peak); });
          pending -= 1;
          if (pending) return;
          displayPeaks = rows;
          remember(rows);
          displayLoading = false;
          finishWait(displayWait, displayPeaks);
        });
      });
    });
  }

  function scorePrepared(query, foldedName, foldedAliases) {
    var best = 0;
    function take(n) {
      if (!n) return;
      var score = 0;
      if (n === query) score = 1000;
      else if (n.indexOf(query) === 0) score = 800;
      else {
        var words = n.split(' ');
        var i;
        for (i = 0; i < words.length; i++) {
          if (words[i].indexOf(query) === 0) { score = 700; break; }
        }
        if (!score && query.length >= 3 && n.indexOf(query) >= 0) score = 600;
      }
      if (score > best) best = score;
    }
    take(foldedName);
    String(foldedAliases || '').split('|').forEach(take);
    return best;
  }

  function search(query) {
    var q = fold(query);
    if (q.length < 2) return [];
    if (!searchDocs) {
      ensureSearch(function () {
        if (typeof root.renderMapSuggestions === 'function') root.renderMapSuggestions();
        if (typeof root.renderSuggestions === 'function') root.renderSuggestions();
        if (typeof root.renderClimbSuggestions === 'function') root.renderClimbSuggestions();
      });
      return [];
    }
    var hits = [];
    searchDocs.forEach(function (doc) {
      var rows = {};
      (doc.peaks || []).forEach(function (row) {
        rows[row[0]] = row;
        var score = row.length > 8 ? scorePrepared(q, row[8], row[9]) : scoreNames(q, row[1], row[5]);
        if (score < 600) return;
        hits.push({
          type: 'peak', id: row[0], name: row[1], elevation: row[2], lat: row[3], lng: row[4],
          subrange: row[6] || '', country: row[7] || '', score: score, bucket: bucket(score)
        });
      });
      (doc.routes || []).forEach(function (row) {
        var foldedRoute = row.length > 4 ? row[4] : '';
        var score = foldedRoute ? scorePrepared(q, foldedRoute, '') : scoreText(q, row[1]);
        if (score < 600) return;
        var peak = rows[row[0]] || [];
        hits.push({
          type: 'route', peakId: row[0], name: row[1], grade: row[2] || '', url: row[3] || '',
          peakName: peak[1] || '', elevation: peak[2], lat: peak[3], lng: peak[4],
          subrange: peak[6] || '', country: peak[7] || '', score: score, bucket: bucket(score)
        });
      });
    });
    return hits;
  }

  var worker = null;
  var workerReady = false;
  var workerBroken = false;
  var workerWait = [];
  var querySeq = 0;
  var queryWait = {};

  function startWorker() {
    if (worker || workerBroken || typeof Worker === 'undefined') return;
    try {
      worker = new Worker('search-worker.js');
    } catch (err) {
      workerBroken = true;
      return;
    }
    worker.onmessage = function (event) {
      var data = event.data || {};
      if (data.type === 'ready') {
        workerReady = true;
        var wait = workerWait.slice();
        workerWait = [];
        wait.forEach(function (fn) { fn(); });
        return;
      }
      if (data.type === 'error') {
        workerBroken = true;
        workerReady = false;
        var failed = workerWait.slice();
        workerWait = [];
        failed.forEach(function (fn) { fn(); });
        return;
      }
      if (data.type === 'hits' && queryWait[data.id]) {
        var done = queryWait[data.id];
        delete queryWait[data.id];
        done(data.hits || []);
      }
    };
    worker.onerror = function () {
      workerBroken = true;
      var failed = workerWait.slice();
      workerWait = [];
      failed.forEach(function (fn) { fn(); });
    };
    worker.postMessage({ type: 'load' });
  }

  function warm() { startWorker(); }

  function searchAsync(query, done) {
    var q = fold(query);
    if (q.length < 2) {
      done([]);
      return;
    }
    startWorker();
    if (!worker || workerBroken) {
      ensureSearch(function () { done(search(query)); });
      return;
    }
    function run() {
      if (workerBroken) {
        ensureSearch(function () { done(search(query)); });
        return;
      }
      var id = ++querySeq;
      queryWait[id] = done;
      worker.postMessage({ type: 'query', id: id, query: q });
    }
    if (workerReady) run();
    else workerWait.push(run);
  }

  function allows(activity, type) {
    if (!activity || activity === 'all') return true;
    if (activity === 'mountaineering') return type === 'peak' || type === 'route';
    if (activity === 'climbing') return type === 'area' || type === 'circuit' || type === 'problem';
    if (activity === 'hiking') return type === 'trek' || type === 'hut';
    return true;
  }

  function group(hits, activity, query) {
    var q = fold(query || '');
    if (q !== problemsQuery) {
      problemsQuery = q;
      problemsOpen = false;
    }
    var buckets = { peak: [], route: [], area: [], trek: [], hut: [], circuit: [], problem: [] };
    var seen = {};
    (hits || []).forEach(function (hit) {
      if (!hit || !allows(activity, hit.type) || !buckets[hit.type]) return;
      var key = hit.type === 'peak' || hit.type === 'route'
        ? hit.type + ':' + fold(hit.name)
        : hit.type + ':' + fold(hit.name) + ':' + (hit.id || hit.peakId || hit.areaName || '');
      var previous = seen[key];
      if (previous) {
        if (!previous.subrange && hit.subrange) previous.subrange = hit.subrange;
        if (!previous.elevation && hit.elevation) previous.elevation = hit.elevation;
        if (!hit.subrange && previous.subrange) hit.subrange = previous.subrange;
        if (!hit.elevation && previous.elevation) hit.elevation = previous.elevation;
        if (previous.objective && !hit.objective) return;
        var better = !!hit.objective && !previous.objective;
        if (!better && !previous.objective && (hit.score || 0) > (previous.score || 0)) better = true;
        if (!better && (hit.elevation || 0) > (previous.elevation || 0) && (hit.score || 0) === (previous.score || 0)) better = true;
        if (!better) return;
        var index = buckets[hit.type].indexOf(previous);
        if (index >= 0) buckets[hit.type][index] = hit;
        seen[key] = hit;
        return;
      }
      seen[key] = hit;
      buckets[hit.type].push(hit);
    });
    function byRank(a, b) {
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      var elev = (b.elevation || 0) - (a.elevation || 0);
      if (elev) return elev;
      return String(a.name).localeCompare(String(b.name));
    }
    Object.keys(buckets).forEach(function (type) { buckets[type].sort(byRank); });
    var plan = [
      ['peak', 'Peaks', 8],
      ['route', 'Routes', 5],
      ['area', 'Areas', 5],
      ['trek', 'Treks', 4],
      ['hut', 'Huts', 4],
      ['circuit', 'Circuits', 4],
      ['problem', 'Problems', problemsOpen ? 30 : 3]
    ];
    var rows = [];
    plan.forEach(function (item) {
      var list = buckets[item[0]];
      if (!list.length) return;
      var shown = list.slice(0, item[2]);
      rows.push({ kind: 'label', text: item[1] });
      shown.forEach(function (hit) { rows.push({ kind: 'hit', hit: hit }); });
      if (item[0] === 'problem' && list.length > shown.length) rows.push({ kind: 'more', count: list.length - shown.length });
    });
    return rows;
  }

  function readySearch() { return !!searchDocs; }

  function mark(text, query) {
    var source = String(text || '');
    var q = fold(query);
    if (!q || !source) return [{ text: source, match: false }];
    var folded = '';
    var map = [];
    var i;
    for (i = 0; i < source.length; i++) {
      var piece = fold(source.charAt(i));
      var n;
      for (n = 0; n < piece.length; n++) {
        folded += piece.charAt(n);
        map.push(i);
      }
    }
    var at = folded.indexOf(q);
    if (at < 0) return [{ text: source, match: false }];
    var start = map[at];
    var end = map[at + q.length - 1] + 1;
    var parts = [];
    if (start > 0) parts.push({ text: source.slice(0, start), match: false });
    parts.push({ text: source.slice(start, end), match: true });
    if (end < source.length) parts.push({ text: source.slice(end), match: false });
    return parts;
  }

  function byRank(a, b) {
    if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
    var elev = (b.elevation || 0) - (a.elevation || 0);
    if (elev) return elev;
    return String(a.name).localeCompare(String(b.name));
  }

  function nest(hits) {
    var peaks = [];
    var routes = [];
    var areas = [];
    var treks = [];
    var seenPeak = {};
    (hits || []).forEach(function (hit) {
      if (!hit) return;
      if (hit.type === 'peak') {
        if (hit.id && seenPeak[hit.id]) return;
        if (hit.id) seenPeak[hit.id] = hit;
        peaks.push(hit);
      } else if (hit.type === 'route') routes.push(hit);
      else if (hit.type === 'area') areas.push(hit);
      else if (hit.type === 'trek') treks.push(hit);
    });
    var named = {};
    var uniquePeaks = [];
    peaks.forEach(function (peak) {
      var key = fold(peak.name);
      var previous = named[key];
      if (!previous) {
        named[key] = peak;
        uniquePeaks.push(peak);
        return;
      }
      var keep = previous;
      if ((peak.subrange && !previous.subrange) || ((peak.score || 0) > (previous.score || 0) && !!peak.subrange === !!previous.subrange)) keep = peak;
      named[key] = keep;
      uniquePeaks[uniquePeaks.indexOf(previous)] = keep;
    });
    peaks = uniquePeaks;
    peaks.sort(byRank);
    routes.sort(byRank);
    areas.sort(byRank);
    treks.sort(byRank);
    var rows = [];
    var used = {};
    function pushPeak(peak) {
      rows.push({ kind: 'hit', hit: peak });
      var added = 0;
      routes.forEach(function (route) {
        if (added >= 4) return;
        if (!peak.id || route.peakId !== peak.id || used[route.peakId + ':' + route.name]) return;
        used[route.peakId + ':' + route.name] = true;
        added += 1;
        rows.push({ kind: 'hit', hit: route, nested: true });
      });
    }
    if (peaks.length || routes.length) rows.push({ kind: 'label', text: 'Peaks' });
    peaks.slice(0, 6).forEach(pushPeak);
    routes.forEach(function (route) {
      if (used[route.peakId + ':' + route.name]) return;
      if (route.peakId && !seenPeak[route.peakId]) {
        var parent = {
          type: 'peak', id: route.peakId, name: route.peakName || 'Peak',
          elevation: route.elevation, subrange: route.subrange, score: route.score, context: true
        };
        seenPeak[route.peakId] = parent;
        if (peaks.length >= 6) rows.push({ kind: 'hit', hit: parent });
        else pushPeak(parent);
      }
      if (!used[route.peakId + ':' + route.name]) {
        used[route.peakId + ':' + route.name] = true;
        rows.push({ kind: 'hit', hit: route, nested: true });
      }
    });
    if (areas.length) {
      rows.push({ kind: 'label', text: 'Areas' });
      areas.slice(0, 4).forEach(function (area) { rows.push({ kind: 'hit', hit: area }); });
    }
    if (treks.length) {
      rows.push({ kind: 'label', text: 'Treks' });
      treks.slice(0, 4).forEach(function (trek) { rows.push({ kind: 'hit', hit: trek }); });
    }
    return rows;
  }

  function materialize(hit) {
    if (!hit) return null;
    var id = hit.type === 'route' ? hit.peakId : hit.id;
    if (id && byId[id]) return byId[id];
    if (hit.peak) return hit.peak;
    if (hit.type !== 'peak' && hit.type !== 'route') return null;
    return {
      id: id || '',
      name: hit.type === 'peak' ? hit.name : (hit.peakName || ''),
      elevation: hit.elevation || null,
      lat: hit.lat,
      lng: hit.lng,
      subrange: hit.subrange || '',
      countries: hit.country ? String(hit.country).split(' / ').filter(Boolean) : [],
      routes: hit.url ? [{ name: hit.name, grade: hit.grade || '', url: hit.url }] : []
    };
  }

  return {
    ensureSearch: ensureSearch,
    ensureDisplay: ensureDisplay,
    ready: function () { return !!displayPeaks; },
    peaks: function () { return displayPeaks ? displayPeaks.slice() : []; },
    search: search,
    searchAsync: searchAsync,
    warm: warm,
    readySearch: readySearch,
    mark: mark,
    nest: nest,
    group: group,
    setProblemsOpen: function (open) { problemsOpen = !!open; },
    materialize: materialize,
    scoreNames: scoreNames
  };
});
