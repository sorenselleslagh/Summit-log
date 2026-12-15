// Local plan sentence parser. No network, no model. Callers pass the catalog.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SummitPlanParse = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MONTHS = [
    ['january', 'jan', 'januari', 'janvier', 'gennaio', 'januar'],
    ['february', 'feb', 'februari', 'fevrier', 'febbraio', 'februar'],
    ['march', 'mar', 'maart', 'mars', 'marzo', 'marz'],
    ['april', 'apr', 'avril', 'aprile'],
    ['may', 'mei', 'mai', 'maggio'],
    ['june', 'jun', 'juni', 'juin', 'giugno'],
    ['july', 'jul', 'juli', 'juillet', 'luglio'],
    ['august', 'aug', 'augustus', 'aout', 'agosto'],
    ['september', 'sep', 'sept', 'septembre', 'settembre'],
    ['october', 'oct', 'oktober', 'octobre', 'ottobre'],
    ['november', 'nov', 'novembre'],
    ['december', 'dec', 'decembre', 'dicembre', 'dezember']
  ];
  var WEEKDAYS = [
    ['sunday', 'zondag'],
    ['monday', 'maandag'],
    ['tuesday', 'dinsdag'],
    ['wednesday', 'woensdag'],
    ['thursday', 'donderdag'],
    ['friday', 'vrijdag'],
    ['saturday', 'zaterdag']
  ];
  var WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function fold(value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function brusselsParts(date) {
    var fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Brussels',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short'
    });
    var out = {};
    fmt.formatToParts(date).forEach(function (part) {
      if (part.type !== 'literal') out[part.type] = part.value;
    });
    return {
      year: Number(out.year),
      month: Number(out.month),
      day: Number(out.day),
      weekday: WEEKDAY_EN.indexOf(out.weekday)
    };
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function iso(parts) { return parts.year + '-' + pad(parts.month) + '-' + pad(parts.day); }

  function addDays(parts, days) {
    var date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
    date.setUTCDate(date.getUTCDate() + days);
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
  }

  function monthIndex(word) {
    var name = fold(word);
    var i;
    for (i = 0; i < MONTHS.length; i++) {
      if (MONTHS[i].indexOf(name) >= 0) return i + 1;
    }
    return 0;
  }

  function weekdayIndex(word) {
    var name = fold(word);
    var i;
    for (i = 0; i < WEEKDAYS.length; i++) {
      if (WEEKDAYS[i].indexOf(name) >= 0) return i;
    }
    return -1;
  }

  function monthName(index) {
    var names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return names[index - 1] || '';
  }

  function dayLabel(parts) {
    return parts.day + ' ' + monthName(parts.month).slice(0, 3) + ' ' + parts.year;
  }

  function rollDay(today, month, day, year) {
    var full = year ? Number(year) : today.year;
    if (year && full < 100) full += 2000;
    if (!year) {
      var candidate = { year: today.year, month: month, day: day };
      if (candidate.year < today.year || (candidate.year === today.year && (month < today.month || (month === today.month && day < today.day)))) {
        candidate.year += 1;
      }
      return candidate;
    }
    return { year: full, month: month, day: day };
  }

  function rollMonth(today, month) {
    var year = today.year;
    if (month < today.month) year += 1;
    return { kind: 'month', month: month, year: year, iso: '', label: monthName(month) + ' ' + year };
  }

  function parseDate(text, now) {
    var today = brusselsParts(now || new Date());
    var source = ' ' + fold(text) + ' ';
    var match;
    function dated(parts, span) {
      return { kind: 'day', iso: iso(parts), month: parts.month, year: parts.year, day: parts.day, label: dayLabel(parts), span: fold(span) };
    }
    match = source.match(/\b(?:tomorrow|morgen)\b/);
    if (match) return dated(addDays(today, 1), match[0]);
    match = source.match(/\b(?:next|volgende)\s+([a-z]+)\b/);
    if (match && weekdayIndex(match[1]) >= 0) {
      var target = weekdayIndex(match[1]);
      var delta = (target - today.weekday + 7) % 7;
      if (delta === 0) delta = 7;
      return dated(addDays(today, delta), match[0]);
    }
    match = source.match(/\b(?:this weekend|dit weekend)\b/);
    if (match) {
      var toSat = (6 - today.weekday + 7) % 7;
      return dated(addDays(today, today.weekday === 0 ? 0 : toSat), match[0]);
    }
    match = source.match(/\b(?:in de maand|in)\s+([a-z]+)\b/);
    if (match && monthIndex(match[1])) {
      var monthOnly = rollMonth(today, monthIndex(match[1]));
      monthOnly.span = fold(match[0]);
      return monthOnly;
    }
    match = source.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?\b/);
    if (match && monthIndex(match[2]) && Number(match[1]) >= 1 && Number(match[1]) <= 31) {
      return dated(rollDay(today, monthIndex(match[2]), Number(match[1]), match[3]), match[0]);
    }
    match = source.match(/\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?\b/);
    if (match && monthIndex(match[1]) && Number(match[2]) >= 1 && Number(match[2]) <= 31) {
      return dated(rollDay(today, monthIndex(match[1]), Number(match[2]), match[3]), match[0]);
    }
    match = String(text || '').match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (match && Number(match[2]) >= 1 && Number(match[2]) <= 12 && Number(match[1]) >= 1 && Number(match[1]) <= 31) {
      return dated(rollDay(today, Number(match[2]), Number(match[1]), match[3]), match[0]);
    }
    return null;
  }

  function parseActivity(text) {
    var source = fold(text);
    var rules = [
      { re: /\bski ?tours?\b|\bskitour\b|\bskitocht\b|\bski de randonnee\b/, id: 'ski', label: 'Ski tour', activityType: 'hiking' },
      { re: /\bbeklimmen\b|\bbeklim\b|\bclimb(?:ing)?\b|\bmountaineering\b|\balpinisme\b/, id: 'mountaineering', label: 'Mountaineering', activityType: 'mountaineering' },
      { re: /\bwandelen\b|\bwandeling\b|\bhik(?:e|ing)\b|\btreks?\b|\btrekking\b|\bwalks?\b/, id: 'hiking', label: 'Hiking', activityType: 'hiking' },
      { re: /\bruns?\b|\blopen\b|\bhardlopen\b/, id: 'run', label: 'Run', activityType: 'hiking' }
    ];
    var i;
    for (i = 0; i < rules.length; i++) {
      if (rules[i].re.test(source)) return { id: rules[i].id, label: rules[i].label, activityType: rules[i].activityType, explicit: true };
    }
    return null;
  }

  function stripKnown(text, date) {
    var source = fold(text);
    if (date && date.span) source = source.replace(date.span, ' ');
    return source
      .replace(/\b(?:ski tours?|skitour|skitocht|beklimmen|beklim|climbing|climb|mountaineering|alpinisme|wandelen|wandeling|hiking|hike|trekking|trek|walks?|runs?|lopen|hardlopen)\b/g, ' ')
      .replace(/\b(?:i|want|to|the|a|an|on|in|of|my|plan|please|ik|wil|de|het|een|op|naar|graag|voor)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function scoreName(query, name) {
    var q = fold(query);
    var n = fold(name);
    if (!q || !n) return 0;
    if (n === q) return 1000;
    if (n.indexOf(q) === 0) return 800;
    var words = n.split(' ');
    var i;
    for (i = 0; i < words.length; i++) if (words[i].indexOf(q) === 0) return 700;
    if (q.length >= 4 && n.indexOf(q) >= 0) return 600;
    return 0;
  }

  function scoreItem(query, item) {
    var names = [item && item.name].concat((item && item.aliases) || []);
    var best = 0;
    names.forEach(function (name) {
      var score = scoreName(query, name);
      if (score > best) best = score;
    });
    return best;
  }

  function matchPlaces(query, catalog) {
    var q = fold(query);
    if (q.length < 3) return [];
    return (catalog || []).map(function (item) {
      return { item: item, score: scoreItem(q, item) };
    }).filter(function (row) {
      return row.score >= 700;
    }).sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return (b.item.elevation || 0) - (a.item.elevation || 0);
    });
  }

  function defaultActivity(item) {
    if (item && (item.kind === 'hike' || item.kind === 'trek')) return { id: 'hiking', label: 'Hiking', activityType: 'hiking', explicit: false };
    return { id: 'mountaineering', label: 'Mountaineering', activityType: 'mountaineering', explicit: false };
  }

  function prepare(text, now) {
    var when = parseDate(text, now);
    return {
      text: String(text || '').trim(),
      query: stripKnown(text, when),
      date: when,
      activity: parseActivity(text)
    };
  }

  function interpret(prepared, matches) {
    var ranked = (matches || []).filter(function (row) { return row && row.score >= 700; });
    if (!prepared || !prepared.query || !ranked.length) return { mode: 'none', prepared: prepared, matches: [] };
    var query = fold(prepared.query);
    var exact = null;
    ranked.forEach(function (row) {
      if (!exact && fold(row.item && row.item.name) === query) exact = row;
    });
    if (!exact) ranked.forEach(function (row) { if (!exact && row.score >= 1000) exact = row; });
    var extensions = ranked.filter(function (row) {
      var original = String(row.item && row.item.name || '');
      var name = fold(original);
      if (name.indexOf(query + ' ') !== 0) return false;
      var head = original.split('/')[0];
      if (original.indexOf('/') >= 0 && fold(head) === query) return false;
      return true;
    }).sort(function (a, b) {
      var height = (b.item.elevation || 0) - (a.item.elevation || 0);
      if (height) return height;
      return String(a.item.name || '').length - String(b.item.name || '').length;
    });
    var bare = !(prepared.date || (prepared.activity && prepared.activity.explicit));
    if (exact && extensions.length && bare) return { mode: 'choices', prepared: prepared, matches: [exact].concat(extensions).slice(0, 3) };
    var top = ranked.slice().sort(function (a, b) { return b.score - a.score; });
    if (exact) return { mode: 'draft', prepared: prepared, match: exact, matches: top.slice(0, 3) };
    if (top.length > 1 && top[0].score - top[1].score < 150) return { mode: 'choices', prepared: prepared, matches: top.slice(0, 3) };
    return { mode: 'draft', prepared: prepared, match: top[0], matches: top.slice(0, 3) };
  }

  return {
    fold: fold,
    parseDate: parseDate,
    parseActivity: parseActivity,
    stripKnown: stripKnown,
    matchPlaces: matchPlaces,
    prepare: prepare,
    interpret: interpret,
    defaultActivity: defaultActivity,
    brusselsParts: brusselsParts
  };
});
