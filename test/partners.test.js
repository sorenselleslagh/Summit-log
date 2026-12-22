'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var logic = require('../logic.js');
var partners = require('../partners.js');
var storageApi = require('../storage.js');
var doc = require('../data/collections/uiaa-alps-4000.json');

var NOW = '2026-10-29T12:00:00.000Z';

function sequenceMint() {
  var n = 0;
  return function () {
    n += 1;
    var tail = n.toString(16).padStart(12, '0');
    return '00000000-0000-4000-8000-' + tail;
  };
}

function memoryStorage(initial) {
  var data = Object.assign({}, initial || {});
  return {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem: function (key, value) { data[key] = String(value); },
    removeItem: function (key) { delete data[key]; }
  };
}

var catalog = partners.buildCatalog({
  peaks: doc.collections[0].peaks,
  famous: logic.FAMOUS,
  logs: [{ id: '00000000-0000-4000-8000-0000000000aa', name: 'Font 7A', kind: 'route', grade: '7A', crag: 'Fontainebleau' }],
  backlog: [{ id: '00000000-0000-4000-8000-0000000000bb', name: 'Matterhorn', kind: 'peak', elevation: 4478 }]
});

assert.strictEqual(catalog.filter(function (item) { return partners.fold(item.name) === 'matterhorn'; }).length, 1);
assert.strictEqual(catalog.filter(function (item) { return item.name === 'Mont Blanc'; }).length, 1);
assert.ok(catalog.some(function (item) { return item.name === 'Tour du Mont Blanc' && item.kind === 'hike'; }));
assert.ok(catalog.some(function (item) { return item.name === 'Font 7A' && item.range === 'Fontainebleau'; }));

var withLog = partners.buildCatalog({
  peaks: doc.collections[0].peaks,
  famous: logic.FAMOUS,
  logs: [{ id: '00000000-0000-4000-8000-0000000000cc', name: 'Matterhorn (Hörnli)', kind: 'peak', elevation: 4478 }],
  backlog: []
});
assert.strictEqual(withLog.filter(function (item) { return /matterhorn/i.test(item.name); }).length, 1);
assert.strictEqual(partners.searchObjectives(withLog, 'hornli', 4)[0].name, 'Matterhorn');
assert.strictEqual(partners.searchObjectives(withLog, 'ecrins', 8).filter(function (item) { return item.name.indexOf('Écrins') >= 0; }).length, 2);

var ma = partners.searchObjectives(catalog, 'Ma', 8);
assert.ok(ma.length > 0);
assert.strictEqual(ma[0].name, 'Matterhorn');
assert.strictEqual(ma[0].kind, 'peak');
assert.strictEqual(ma[0].elevation, 4478);
assert.ok(ma[0].grade);
assert.ok(ma[0].range);
ma.forEach(function (item) {
  var folded = partners.fold(item.name);
  var words = folded.split(' ');
  var prefix = folded.indexOf('ma') === 0 || words.some(function (word) { return word.indexOf('ma') === 0; });
  assert.ok(prefix, item.name);
});

assert.strictEqual(partners.searchObjectives(catalog, 'dom', 8)[0].name, 'Dom');
assert.strictEqual(partners.searchObjectives(catalog, 'ecrins', 8)[0].name, 'Barre des Écrins');
assert.strictEqual(partners.searchObjectives(catalog, 'materhorn', 8)[0].name, 'Matterhorn');
assert.strictEqual(partners.searchObjectives(catalog, 'hrp', 8)[0].name, 'Haute Randonnée Pyrénéenne');
assert.strictEqual(partners.searchObjectives(catalog, 'tmb', 8)[0].name, 'Tour du Mont Blanc');
assert.deepStrictEqual(partners.searchObjectives(catalog, '   ', 8), []);

var backlogItem = { id: '00000000-0000-4000-8000-0000000000bb', name: 'Matterhorn', kind: 'peak' };
var resolved = partners.resolveObjective(catalog, backlogItem);
assert.strictEqual(resolved.name, 'Matterhorn');
assert.ok(resolved.id.indexOf('collection:') === 0);

var queue = partners.demoQueue(resolved);
assert.ok(queue.length >= 3);
queue.forEach(function (person) {
  assert.strictEqual(person.demo, true);
  assert.ok(person.name);
  assert.ok(person.level);
});
assert.ok(queue.some(function (person) { return person.logs.length === 0; }));
assert.ok(queue.some(function (person) { return person.logs.length > 0; }));
assert.strictEqual(partners.demoQueue({ name: 'Font 7A' }).length, 0);

var ctx = { now: NOW, mint: sequenceMint() };
var joined = partners.upsertMembership([], {
  objectiveId: resolved.id,
  objectiveName: 'Matterhorn',
  dates: 'next weekend',
  note: 'hope the rock is dry',
  attachedIds: []
}, ctx);
assert.strictEqual(joined.length, 1);
assert.strictEqual(joined[0].attachedIds.length, 0);
assert.strictEqual(joined[0].dates, 'next weekend');
assert.ok(logic.isUuid(joined[0].id));
var edited = partners.upsertMembership(joined, {
  objectiveId: resolved.id,
  objectiveName: 'Matterhorn',
  dates: 'August',
  note: '',
  attachedIds: ['00000000-0000-4000-8000-0000000000aa', '<bad>', '00000000-0000-4000-8000-0000000000aa']
}, ctx);
assert.strictEqual(edited.length, 1);
assert.strictEqual(edited[0].id, joined[0].id);
assert.deepStrictEqual(edited[0].attachedIds, ['00000000-0000-4000-8000-0000000000aa']);
assert.strictEqual(partners.removeMembership(edited, resolved).length, 0);

var dirty = partners.normalizeMembership({
  objectiveName: '  Dom ',
  objectiveId: '<script>',
  dates: 'June',
  note: 'ok',
  attachedIds: []
}, ctx, 'create');
assert.strictEqual(dirty.objectiveId, '');
var ranged = partners.normalizeMembership({
  objectiveName: 'Aiguilles Marbrées Nord',
  objectiveId: 'range:osm-503688821',
  peakId: 'route:not-a-peak'
}, ctx, 'create');
assert.strictEqual(ranged.objectiveId, 'range:osm-503688821');
assert.strictEqual(ranged.peakId, '');
assert.strictEqual(partners.matchesObjective(
  { objectiveId: 'route:55449', peakId: 'range:osm-503688821', objectiveName: 'Traverse' },
  { id: 'range:osm-503688821', name: 'Aiguilles Marbrées Nord' }
), true);
assert.strictEqual(dirty.objectiveName, 'Dom');

var store = memoryStorage({
  partnerposts: JSON.stringify([{ objective: 'Eiger', dates: 'June', looking: 'a rope', attachedIds: [] }])
});
var repo = storageApi.createRepository({
  storage: store,
  logic: logic,
  partners: partners,
  now: function () { return NOW; },
  mint: sequenceMint()
});
var seeded = repo.loadMemberships();
assert.strictEqual(seeded.length, 1);
assert.strictEqual(seeded[0].objectiveName, 'Eiger');
assert.strictEqual(seeded[0].note, 'a rope');
assert.deepStrictEqual(seeded[0].attachedIds, []);
assert.strictEqual(repo.loadMemberships().length, 1);
var saved = repo.saveMemberships(joined);
assert.strictEqual(saved[0].objectiveName, 'Matterhorn');
assert.strictEqual(repo.loadMemberships()[0].objectiveName, 'Matterhorn');
assert.ok(!JSON.stringify(repo.loadMemberships()).includes('demo-lea'));

var root = path.join(__dirname, '..');
var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
var app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
var sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
assert.ok(html.includes("What's your objective?"));
assert.ok(html.includes('src="dist/summitlog.js"'));
assert.ok(html.includes('>Find partners<'));
assert.ok(app.includes("text: 'Find partners'"));
assert.ok(app.includes('Post a partner request'));
assert.ok(app.includes('Leave the queue'));
assert.ok(app.includes('Sign in to be visible to others'));
assert.ok(app.includes("text: person.demo ? 'Demo'"));
assert.ok(!app.includes('innerHTML'));
assert.ok(!app.includes('localStorage'));
assert.ok(sw.includes('./dist/summitlog.js'));
assert.ok(sw.includes("VERSION = 'v74'"));
var discover = fs.readFileSync(path.join(root, 'discover.js'), 'utf8');
assert.ok(discover.includes('close: closePanel'));
assert.ok(discover.includes('transformOrigin'));
assert.ok(discover.includes("textContent = 'Your matches'"));
assert.ok(discover.includes("class: 'primary', type: 'button', text: 'Add to plan'"));
assert.ok(!html.includes('id="discover-results"'));
assert.ok(!discover.includes("byId('discover-results')"));
assert.ok(app.includes("from('problem_logs').upsert"));
assert.ok(app.includes("storage.from('problem-photos').upload"));
assert.ok(html.includes('id="search-chip"'));
assert.ok(!html.includes('id="map-filter-btn"'));
assert.ok(!html.includes('id="map-filter-menu"'));
assert.ok(!app.includes("getElementById('map-filter-btn')"));
assert.ok(!app.includes("getElementById('grade-reset')"));
assert.ok(html.includes('id="discover-bubble"'));
assert.ok(html.includes('Not sure where to go? Tap me'));
assert.ok(!html.includes('data-activity="climbing"'));
assert.ok(!sw.includes('./data/map-search.json'));
assert.ok(sw.includes('search-worker.js'));
assert.ok(html.includes('>Mountaineering<'));
assert.ok(html.includes('Boolder (CC BY 4.0)'));
assert.ok(sw.includes('./vendor/leaflet/leaflet.js'));
assert.ok(html.includes('id="my-partners"'));
assert.ok(html.includes('id="messages-screen"'));
assert.ok(html.includes('Request a climb'));
assert.ok(html.includes('id="add-partner-query"'));
var connections = fs.readFileSync(path.join(root, 'connections.js'), 'utf8');
assert.ok(connections.includes('avatar_path'));
assert.ok(connections.includes("storage.from('avatars').getPublicUrl"));
var linkSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261117100000_partner_connections.sql'), 'utf8');
assert.ok(linkSql.includes('partner_connections'));
assert.ok(linkSql.includes("status in ('pending', 'accepted', 'declined')"));
assert.ok(linkSql.includes('set search_path = \'\''));
assert.ok(linkSql.includes('security definer'));
assert.ok(!linkSql.includes('user_metadata'));
assert.ok(!/select[^;]*email/i.test(linkSql));
assert.ok(connections.includes('Partner requests'));
var avatarSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261117130000_profile_avatar_path.sql'), 'utf8');
assert.ok(avatarSql.includes('profiles.avatar_path') || avatarSql.includes('add column if not exists avatar_path'));
assert.ok(avatarSql.includes('p.avatar_path'));
assert.ok(fs.readFileSync(path.join(root, 'profile.js'), 'utf8').includes("'/avatar-' + Date.now()"));
assert.ok(!connections.includes('followers'));
assert.ok(app.indexOf('L.control.zoom') < 0);
assert.ok(app.indexOf('zoomControl: false') > 0);
var planCard = app.slice(app.indexOf('function renderPlanCard'), app.indexOf('function renderMine'));
assert.ok(planCard.indexOf('Move up') < 0);
assert.ok(planCard.indexOf('Move down') < 0);
assert.ok(planCard.indexOf('↑') < 0);
assert.ok(planCard.indexOf('↓') < 0);
assert.ok(planCard.indexOf('plan-swipe') > 0);
assert.ok(app.includes("text: 'Delete plan'"));
assert.ok(html.includes('class="map-top"'));
assert.ok(!html.includes('id="map-filter"'));
assert.ok(!app.includes("getElementById('map-filter')"));
assert.ok(!sw.includes('localStorage'));
assert.ok(sw.includes('caches.delete'));
assert.ok(!html.includes('Post an objective'));

console.log('partners tests ok', catalog.length, 'objectives');
