// Journey titles and collection progress.
// Earned from the kind of days in one person's own log, never from a score,
// a level number, or anyone else's book.
//
// A done entry can contribute only what it already stores, plus a catalog
// match by name:
//   activity type / kind, elevation, date, stages, discipline,
//   route grade, collection id.
// A UIAA 4000er match adds that peak's elevation, subrange, normal-route
// grade, and terrain (ridge or glacier) when the record has them.
// A known trek name (Tour du Mont Blanc, Haute Route Pyrénées, Alta Via 1,
// and the other multi-day lines in the trek catalog) counts as a hut-to-hut
// journey. Day hikes in that catalog do not.
//
// Left out, because the log and catalogs do not carry them:
//   a separate "Dolomites classics" list beyond the Alta Via lines,
//   Fontainebleau circuit ids (entries do not store one; areas are used),
//   a stage count that is not on the entry.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SummitJourney = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TITLES = [
    {
      id: 'hiker', num: '01', name: 'hiker',
      about: 'A day out that made it into the book.',
      earns: 'Log a hike, a trek, or any done day.'
    },
    {
      id: 'beginner', num: '02', name: 'beginner alpinist',
      about: 'High ground, up where the air thins.',
      earns: 'A done summit of 3000 m or more.'
    },
    {
      id: 'alpinist', num: '03', name: 'alpinist',
      about: 'Glacier country and the 4000ers.',
      earns: 'Two different UIAA 4000ers, or summits whose catalog terrain is glacier.'
    },
    {
      id: 'experienced', num: '04', name: 'experienced alpinist',
      about: 'A ridge, and more than one massif.',
      earns: 'A ridge or an AD route, and summits in two massifs.'
    },
    {
      id: 'mountaineer', num: '05', name: 'mountaineer',
      about: 'A long journey, and serious alpine ground.',
      earns: 'A hut-to-hut trek, and a multipitch or a route graded D or harder.'
    }
  ];

  var HARD = { D: true, TD: true, ED: true };
  var RIDGE_GRADE = { AD: true, D: true, TD: true, ED: true };

  function fold(value) {
    return String(value || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function gradeFamily(value) {
    var text = fold(value).toUpperCase().replace(/\s/g, '');
    var match = text.match(/^(ED|TD|AD|PD|D|F)([+-])?/);
    return match ? match[1] : '';
  }

  function elevationOf(entry) {
    if (entry && typeof entry.elevation === 'number' && entry.elevation > 0) return entry.elevation;
    var detail = String(entry && entry.detail || '');
    var match = detail.match(/(\d{3,4})\s*m/i);
    return match ? Number(match[1]) : 0;
  }

  function indexCatalog(catalog) {
    var peaks = {};
    var treks = {};
    ((catalog && catalog.peaks) || []).forEach(function (peak) {
      if (!peak || !peak.name) return;
      peaks[fold(peak.name)] = peak;
    });
    ((catalog && catalog.treks) || []).forEach(function (trek) {
      if (!trek || !trek.name || trek.kind === 'day') return;
      treks[fold(trek.name)] = trek;
      (trek.aliases || []).forEach(function (alias) {
        var key = fold(alias);
        if (key && !treks[key]) treks[key] = trek;
      });
    });
    return { peaks: peaks, treks: treks };
  }

  function matchPeak(name, index) {
    var key = fold(name);
    if (!key) return null;
    if (index.peaks[key]) return index.peaks[key];
    var found = null;
    Object.keys(index.peaks).forEach(function (peakName) {
      if (!found && key.indexOf(peakName + ' ') === 0) found = index.peaks[peakName];
    });
    return found;
  }

  function doneEntries(entries) {
    return (entries || []).filter(function (entry) {
      return entry && entry.status !== 'planned' && (entry.name || entry.detail);
    });
  }

  function factsOf(entries, catalog) {
    var index = indexCatalog(catalog);
    var facts = {
      days: 0,
      hikes: 0,
      treks: [],
      summits3000: [],
      high: [],
      ridges: [],
      massifs: [],
      multipitch: 0,
      hard: 0
    };
    var seen = { trek: {}, s3: {}, high: {}, ridge: {}, massif: {} };
    doneEntries(entries).forEach(function (entry) {
      facts.days += 1;
      var peak = matchPeak(entry.name, index);
      var elevation = elevationOf(entry) || (peak && peak.elevation) || 0;
      var grade = gradeFamily(entry.grade || entry.routeGrade || (peak && peak.grade));
      var terrain = peak && Array.isArray(peak.terrain) ? peak.terrain : [];
      var hiking = entry.kind === 'hike' || entry.activityType === 'hiking';
      var trek = index.treks[fold(entry.name)];
      if (hiking || trek) facts.hikes += 1;
      if (trek && !seen.trek[trek.name]) {
        seen.trek[trek.name] = true;
        facts.treks.push(trek.name);
      }
      if (elevation >= 3000 && !seen.s3[fold(entry.name)]) {
        seen.s3[fold(entry.name)] = true;
        facts.summits3000.push(entry.name);
      }
      var high = (peak && String(peak.id || '').indexOf('uiaa-') === 0) ||
        entry.collectionId === 'uiaa-alps-4000' ||
        terrain.indexOf('glacier') >= 0 ||
        elevation >= 4000;
      if (high && !seen.high[fold(entry.name)]) {
        seen.high[fold(entry.name)] = true;
        facts.high.push(entry.name);
      }
      if ((terrain.indexOf('ridge') >= 0 || RIDGE_GRADE[grade]) && !seen.ridge[fold(entry.name)]) {
        seen.ridge[fold(entry.name)] = true;
        facts.ridges.push(entry.name);
      }
      if (peak && peak.subrange && !seen.massif[peak.subrange]) {
        seen.massif[peak.subrange] = true;
        facts.massifs.push(peak.subrange);
      }
      if (entry.discipline === 'multipitch' || entry.activity === 'multipitch') facts.multipitch += 1;
      if (HARD[grade]) facts.hard += 1;
      if (Array.isArray(entry.stages) && entry.stages.length >= 2 && facts.treks.indexOf(entry.name) < 0) {
        if (!seen.trek[entry.name]) {
          seen.trek[entry.name] = true;
          facts.treks.push(entry.name);
        }
      }
    });
    return facts;
  }

  function earnedMap(facts) {
    var hiker = facts.days > 0;
    var beginner = hiker && facts.summits3000.length >= 1;
    var alpinist = beginner && facts.high.length >= 2;
    var experienced = alpinist && facts.ridges.length >= 1 && facts.massifs.length >= 2;
    var mountaineer = experienced && facts.treks.length >= 1 && (facts.multipitch > 0 || facts.hard > 0);
    return {
      hiker: hiker,
      beginner: beginner,
      alpinist: alpinist,
      experienced: experienced,
      mountaineer: mountaineer
    };
  }

  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many);
  }

  function hintFor(id, facts) {
    if (id === 'hiker') return 'log a day out to hiker';
    if (id === 'beginner') {
      return facts.summits3000.length ? '' : 'one summit over 3000 m to beginner alpinist';
    }
    if (id === 'alpinist') {
      var left = Math.max(0, 2 - facts.high.length);
      if (!left) return '';
      return plural(left, 'more glacier summit', 'more glacier summits') + ' to alpinist';
    }
    if (id === 'experienced') {
      var bits = [];
      if (!facts.ridges.length) bits.push('a ridge');
      if (facts.massifs.length < 2) bits.push(facts.massifs.length ? 'another massif' : 'two massifs');
      return bits.join(' and ') + ' to experienced alpinist';
    }
    var need = [];
    if (!facts.treks.length) need.push('a hut-to-hut trek');
    if (!(facts.multipitch > 0 || facts.hard > 0)) need.push('a multipitch or a D route');
    return need.join(' and ') + ' to mountaineer';
  }

  function evaluate(entries, catalog) {
    var facts = factsOf(entries, catalog);
    var earned = earnedMap(facts);
    var current = null;
    var next = null;
    TITLES.forEach(function (title) {
      if (earned[title.id]) current = title;
      else if (!next) next = title;
    });
    return {
      facts: facts,
      earned: earned,
      title: current,
      next: next,
      hint: next ? hintFor(next.id, facts) : '',
      titles: TITLES.map(function (title) {
        return {
          id: title.id,
          num: title.num,
          name: title.name,
          about: title.about,
          earns: title.earns,
          earned: !!earned[title.id],
          current: !!(current && current.id === title.id)
        };
      })
    };
  }

  function nameHit(entryName, itemName) {
    var a = fold(entryName);
    var b = fold(itemName);
    if (!a || !b) return false;
    return a === b || a.indexOf(b + ' ') === 0;
  }

  function filledIds(entries, items) {
    var done = doneEntries(entries);
    var ids = [];
    (items || []).forEach(function (item) {
      if (!item) return;
      var hit = done.some(function (entry) { return nameHit(entry.name, item.name); });
      if (hit) ids.push(item.id);
    });
    return ids;
  }

  function onThisDay(entries, now) {
    var when = now ? new Date(now) : new Date();
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit'
    }).formatToParts(when);
    var day = '';
    var month = '';
    parts.forEach(function (part) {
      if (part.type === 'day') day = part.value;
      if (part.type === 'month') month = part.value;
    });
    var want = month + '-' + day;
    var found = null;
    doneEntries(entries).forEach(function (entry) {
      var date = String(entry.date || '');
      if (date.length >= 10 && date.slice(5, 10) === want) found = entry;
    });
    if (!found) return null;
    return { name: found.name, date: String(found.date).slice(0, 10), year: String(found.date).slice(0, 4) };
  }

  function fromShared(rows) {
    return (rows || []).map(function (row) {
      var elevation = elevationOf(row);
      return {
        name: row.name,
        kind: row.kind || '',
        status: row.status || 'done',
        elevation: elevation,
        grade: row.grade || row.route_grade || row.routeGrade || '',
        detail: row.detail || '',
        activityType: row.activityType || (row.kind === 'hike' ? 'hiking' : row.kind === 'route' ? 'rock' : 'mountaineering'),
        discipline: row.discipline || '',
        activity: row.activity || '',
        collectionId: row.collectionId || '',
        stages: row.stages || [],
        date: row.date || row.fixed_date || ''
      };
    });
  }

  return {
    titles: TITLES,
    fold: fold,
    evaluate: evaluate,
    filledIds: filledIds,
    onThisDay: onThisDay,
    fromShared: fromShared,
    elevationOf: elevationOf
  };
});
