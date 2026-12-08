'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var logic = require('../logic.js');
var storageApi = require('../storage.js');

var NOW = '2026-10-29T12:00:00.000Z';
var LATER = '2026-11-01T08:30:00.000Z';

function sequenceMint() {
  var n = 0;
  return function () {
    n += 1;
    var tail = n.toString(16).padStart(12, '0');
    return '00000000-0000-4000-8000-' + tail;
  };
}

function ctx(mint) {
  return { now: NOW, mint: mint || sequenceMint() };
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

function repo(initial, mint) {
  var ids = mint || sequenceMint();
  return storageApi.createRepository({
    storage: memoryStorage(initial),
    logic: logic,
    now: function () { return NOW; },
    mint: ids
  });
}

var migrated = logic.migrateLogs(logic.SAMPLE_LOGS, ctx());
assert.strictEqual(migrated.length, 3);
assert.strictEqual(migrated[0].name, 'Mont Blanc');
assert.strictEqual(migrated[2].name, 'Local sport session');
assert.strictEqual(migrated[2].elevation, 0);
assert.strictEqual(migrated[2].lat, 46);
assert.strictEqual(migrated[2].lng, 7.5);
assert.ok(logic.isUuid(migrated[0].id));
assert.notStrictEqual(migrated[0].id, migrated[1].id);
assert.strictEqual(migrated[0].createdAt, NOW);
assert.strictEqual(migrated[0].updatedAt, NOW);

var again = logic.migrateLogs(migrated, {
  now: LATER,
  mint: function () { throw new Error('minted twice'); }
});
assert.deepStrictEqual(again, migrated);

var stats = logic.computeStats(migrated);
assert.strictEqual(migrated[0].kind, 'peak');
assert.strictEqual(migrated[2].kind, 'route');
assert.strictEqual(migrated[2].activity, 'sport');
assert.strictEqual(stats.peaks, 2);
assert.strictEqual(stats.routes, 1);
assert.strictEqual(stats.hikes, 0);
assert.strictEqual(stats.entries, 3);

var sameDay = logic.computeStats([
  logic.normalizeLog({ name: 'A', type: 'Hiking / Peak bagging', date: '2024-06-01', elevation: 100 }, ctx()),
  logic.normalizeLog({ name: 'B', type: 'Alpine / Mountaineering', date: '2024-06-01', elevation: 50 }, ctx()),
  logic.normalizeLog({ name: 'C', type: 'Sport / Trad climbing', date: '2024-06-02', elevation: 10 }, ctx()),
  logic.normalizeLog({ name: 'D', type: 'Ice / Mixed', date: '2024-06-03', elevation: 0 }, ctx()),
  logic.normalizeLog({ name: 'E', type: 'Ski touring', date: '', elevation: null }, ctx())
]);
assert.strictEqual(sameDay.peaks, 2);
assert.strictEqual(sameDay.routes, 2);
assert.strictEqual(sameDay.hikes, 1);
assert.strictEqual(sameDay.entries, 5);

assert.strictEqual(logic.isPeak({ kind: 'peak' }), true);
assert.strictEqual(logic.isPeak({ kind: 'route' }), false);
assert.strictEqual(logic.isPeak({ kind: 'hike' }), false);
assert.strictEqual(logic.gradeHint('bouldering'), 'Font grade, e.g. 6B+');
assert.strictEqual(logic.gradeHint('sport'), 'French grade, e.g. 6b');
assert.strictEqual(logic.gradeHint('alpine'), 'Alpine grade, e.g. PD, AD+');

var sharedMint = sequenceMint();
var sharedCtx = { now: NOW, mint: sharedMint };
var linkedPeak = logic.createLog({ kind: 'peak', name: 'Linked peak' }, sharedCtx);
var ridge = logic.createLog({
  kind: 'route',
  name: 'Ridge',
  activity: 'alpine',
  grade: 'AD',
  peakIds: [linkedPeak.id]
}, sharedCtx);
var finished = logic.completeItem(ridge, [], [linkedPeak, ridge], { now: LATER, mint: sharedMint });
assert.strictEqual(finished.backlog.length, 0);
assert.strictEqual(finished.logs.length, 2);
assert.ok(finished.logs.some(function (item) { return item.id === linkedPeak.id; }));
assert.strictEqual(finished.logs.filter(function (item) { return item.id === ridge.id; })[0].createdAt, ridge.createdAt);

var mineMint = sequenceMint();
var mineCtx = { now: NOW, mint: mineMint };
var kept = logic.createLog({ name: 'Old peak', kind: 'peak', date: '2020-01-02', notes: 'keep me' }, mineCtx);
var wish = logic.createLog({ name: 'Wish', kind: 'route', activity: 'sport', grade: '6a', notes: 'someday' }, mineCtx);
var unified = logic.unifyLists([kept], [wish], mineCtx);
assert.strictEqual(unified.length, 2);
assert.strictEqual(unified[0].id, kept.id);
assert.strictEqual(unified[0].createdAt, kept.createdAt);
assert.strictEqual(unified[0].status, 'done');
assert.strictEqual(unified[0].date, '2020-01-02');
assert.strictEqual(unified[0].notes, 'keep me');
assert.strictEqual(unified[1].id, wish.id);
assert.strictEqual(unified[1].createdAt, wish.createdAt);
assert.strictEqual(unified[1].status, 'planned');
assert.strictEqual(unified[1].priority, 0);
var marked = logic.markDone(unified, wish.id, { date: '2024-05-01', notes: 'dry rock' }, { now: LATER, mint: sequenceMint() });
var finishedWish = marked.filter(function (item) { return item.id === wish.id; })[0];
assert.strictEqual(finishedWish.status, 'done');
assert.strictEqual(finishedWish.date, '2024-05-01');
assert.strictEqual(finishedWish.notes, 'dry rock');
assert.strictEqual(finishedWish.createdAt, wish.createdAt);
assert.strictEqual(finishedWish.updatedAt, LATER);
var repeat = logic.createLog({ name: 'Old peak', kind: 'peak', date: '2024-06-01', status: 'done' }, mineCtx);
assert.notStrictEqual(repeat.id, kept.id);
assert.strictEqual(repeat.name, kept.name);
var ordered = logic.reorderPlanned(
  logic.unifyLists([], [wish, kept], mineCtx),
  [wish.id, kept.id],
  { now: LATER, mint: sequenceMint() }
);
assert.strictEqual(logic.plannedOrder(ordered)[0].id, wish.id);
assert.strictEqual(logic.plannedOrder(ordered)[0].createdAt, wish.createdAt);

var legacyStore = memoryStorage({
  summitlogs: JSON.stringify([{ id: kept.id, name: 'Old peak', kind: 'peak', date: '2020-01-02', notes: 'keep me', createdAt: NOW, updatedAt: NOW }]),
  summitbacklog: JSON.stringify([{ id: wish.id, name: 'Wish', kind: 'route', activity: 'sport', grade: '6a', notes: 'someday', createdAt: NOW, updatedAt: NOW }])
});
var legacyLog = legacyStore.getItem('summitlogs');
var legacyBack = legacyStore.getItem('summitbacklog');
var migratedRepo = storageApi.createRepository({
  storage: legacyStore,
  logic: logic,
  now: function () { return NOW; },
  mint: sequenceMint()
});
var migratedItems = migratedRepo.loadItems();
assert.strictEqual(migratedItems.length, 2);
assert.strictEqual(migratedItems[0].id, kept.id);
assert.strictEqual(migratedItems[0].createdAt, NOW);
assert.strictEqual(migratedItems[1].id, wish.id);
assert.strictEqual(migratedItems[1].status, 'planned');
assert.strictEqual(legacyStore.getItem('summitlogs'), legacyLog);
assert.strictEqual(legacyStore.getItem('summitbacklog'), legacyBack);
assert.strictEqual(legacyStore.getItem('summitlog_schema'), '6');
assert.deepStrictEqual(migratedItems[0].checklist, []);
assert.strictEqual(migratedItems[0].planDates, '');
var withSteps = logic.normalizeLog({
  name: 'A',
  status: 'planned',
  planDates: 'June',
  checklist: [{ id: 'a', text: 'Crampons', done: false }, { text: '', done: true }]
}, ctx());
assert.strictEqual(withSteps.planDates, 'June');
assert.strictEqual(withSteps.checklist.length, 1);
assert.strictEqual(withSteps.checklist[0].text, 'Crampons');
assert.strictEqual(withSteps.checklist[0].done, false);
var withTrip = logic.normalizeLog({ name: 'Matterhorn', status: 'planned', tripId: 'preview-climb', partnersWith: 'Ada Lovelace' }, ctx());
assert.strictEqual(withTrip.tripId, 'preview-climb');
assert.strictEqual(withTrip.partnersWith, 'Ada Lovelace');
assert.strictEqual(withSteps.timeframe, 'June');
assert.strictEqual(withSteps.stage, 'objective');
assert.strictEqual(withSteps.visibility, 'private');
assert.strictEqual(logic.shareableView(withSteps), null);
var shared = logic.normalizeLog({
  name: 'Matterhorn',
  status: 'planned',
  visibility: 'community',
  lookingForPartner: true,
  routeName: 'Hörnli',
  notes: 'secret rope beta',
  checklist: [{ id: 'a', text: 'secret step', done: false }]
}, ctx());
assert.strictEqual(shared.stage, 'objective');
var view = logic.shareableView(shared);
assert.strictEqual(view.routeName, 'Hörnli');
assert.strictEqual(view.lookingForPartner, true);
assert.ok(!Object.prototype.hasOwnProperty.call(view, 'notes'));
assert.ok(!Object.prototype.hasOwnProperty.call(view, 'checklist'));
assert.ok(!JSON.stringify(view).includes('secret'));
var booked = logic.normalizeLog({ name: 'X', status: 'planned', fixedDate: '2026-07-01', notes: 'private' }, ctx());
assert.strictEqual(booked.stage, 'scheduled');
assert.strictEqual(logic.deriveStage(logic.normalizeLog({ name: 'Y', status: 'planned', stage: 'idea', stageManual: true, routeName: 'Lion' }, ctx())), 'idea');
var asPeak = logic.normalizeLog({ name: 'Mont Blanc', kind: 'peak', status: 'done', date: '2024-08-01', collectionId: 'uiaa-alps-4000' }, ctx());
assert.strictEqual(asPeak.activityType, 'mountaineering');
assert.strictEqual(asPeak.links[0].name, 'Mont Blanc');
assert.strictEqual(asPeak.links[0].type, 'summit');
var asSport = logic.normalizeLog({ name: 'Voie', kind: 'route', activity: 'sport', grade: '6a' }, ctx());
assert.strictEqual(asSport.activityType, 'rock');
assert.strictEqual(asSport.discipline, 'sport');
var asHike = logic.normalizeLog({ name: 'TMB', kind: 'hike', distance: 12, stages: [{ name: 'Les Houches', date: '2024-07-01', notes: 'hot' }] }, ctx());
assert.strictEqual(asHike.activityType, 'hiking');
assert.strictEqual(asHike.stages[0].name, 'Les Houches');
var plan = logic.normalizeLog({ name: 'Matterhorn', status: 'planned', routeName: 'Hörnli', fixedDate: '2026-07-01', notes: 'prep secret' }, ctx());
var finished = logic.markDone([plan], plan.id, {
  date: '2026-07-02',
  notes: 'the day itself',
  routeTaken: 'Hörnli',
  conditions: { weather: 'clear', snow: 'firm', temp: '5 C' }
}, ctx());
assert.strictEqual(finished.length, 1);
assert.strictEqual(finished[0].id, plan.id);
assert.strictEqual(finished[0].status, 'done');
assert.strictEqual(finished[0].routeName, 'Hörnli');
assert.strictEqual(finished[0].routeTaken, 'Hörnli');
assert.strictEqual(finished[0].conditions.weather, 'clear');
var doneView = logic.shareableView(Object.assign({}, finished[0], { visibility: 'community' }));
assert.strictEqual(doneView.routeTaken, 'Hörnli');
assert.ok(!JSON.stringify(doneView).includes('prep secret'));
assert.ok(!JSON.stringify(doneView).includes('the day itself'));
assert.ok(!JSON.stringify(doneView).includes('clear'));
var mountainOnly = logic.normalizeLog({ name: 'Matterhorn', kind: 'peak', grade: 'AD', status: 'planned' }, ctx());
assert.strictEqual(mountainOnly.grade, '');
assert.strictEqual(mountainOnly.routeGrade, '');
assert.strictEqual(mountainOnly.routeName, '');
var chosenRoute = logic.normalizeLog({
  name: 'Matterhorn',
  kind: 'peak',
  routeName: 'Arête du Lion',
  routeGrade: 'AD',
  routeSource: 'https://www.camptocamp.org/routes/57744'
}, ctx());
assert.strictEqual(chosenRoute.routeGrade, 'AD');
assert.strictEqual(chosenRoute.routeSource, 'https://www.camptocamp.org/routes/57744');
assert.strictEqual(migratedRepo.loadItems().length, 2);

var zero = logic.normalizeLog({ id: 1, name: 'Null Island', lat: 0, lng: 0, elevation: 0, date: '2024-01-02' }, ctx());
assert.strictEqual(zero.lat, 0);
assert.strictEqual(zero.lng, 0);
assert.strictEqual(zero.elevation, 0);
assert.ok(logic.isUuid(zero.id));
assert.strictEqual(logic.hasCoords(zero), true);
assert.strictEqual(logic.hasCoords({ lat: 0, lng: null }), false);
assert.strictEqual(logic.formatNumberInput(0), '0');
assert.strictEqual(logic.formatNumberInput(null), '');

assert.strictEqual(logic.normalizeLog({ name: 'A', elevation: '' }, ctx()).elevation, null);
assert.strictEqual(logic.normalizeLog({ name: 'A', elevation: '0' }, ctx()).elevation, 0);
assert.strictEqual(logic.normalizeLog({ name: 'A', elevation: '3808' }, ctx()).elevation, 3808);
assert.strictEqual(logic.normalizeLog({ name: 'A', lat: '0', lng: '0' }, ctx()).lat, 0);
assert.strictEqual(logic.normalizeLog({ name: 'A', lat: 0, lng: 200 }, ctx()).lat, null);
assert.strictEqual(logic.normalizeLog({ name: 'A', date: '2024-13-01' }, ctx()).date, '');
assert.strictEqual(logic.normalizeLog({ name: 'A\u0000B' }, ctx()).name, 'AB');
assert.strictEqual(logic.loggedInArea({ lat: 0, lng: 0 }, { lat: 0, lng: 0, radius: 1000 }), true);
assert.strictEqual(logic.loggedInArea({ lat: 0, lng: 0 }, { lat: 45.8326, lng: 6.8652, radius: 18000 }), false);
assert.strictEqual(logic.loggedInArea({ lat: null, lng: null }, { lat: 0, lng: 0, radius: 1000 }), false);
assert.strictEqual(logic.loggedInArea({ lat: 45.8326, lng: 6.8652 }, { lat: 45.8326, lng: 6.8652, radius: 18000 }), true);

var legacyStringId = logic.normalizeLog({
  id: '1730550000000ab12',
  name: '<img src=x onerror=alert(1)>',
  notes: '<script>alert(1)</script>',
  type: 'Sport / Trad climbing'
}, ctx());
assert.ok(logic.isUuid(legacyStringId.id));
assert.notStrictEqual(legacyStringId.id, '1730550000000ab12');
assert.strictEqual(legacyStringId.name, '<img src=x onerror=alert(1)>');
assert.strictEqual(legacyStringId.notes, '<script>alert(1)</script>');

var keptId = '11111111-1111-4111-8111-111111111111';
var imported = logic.prepareImport({
  logs: [{
    id: keptId,
    name: 'Kept',
    createdAt: '2020-01-01T00:00:00.000Z',
    updatedAt: '2020-06-01T00:00:00.000Z',
    elevation: 0,
    lat: 0,
    lng: 0,
    type: 'Alpine / Mountaineering'
  }],
  partnerPosts: [{ id: 3, objective: '<b>obj</b>', dates: '<i>soon</i>', looking: '<script>', shared: '<svg onload=alert(1)>' }]
}, ctx());
assert.strictEqual(imported.logs[0].id, keptId);
assert.strictEqual(imported.logs[0].createdAt, '2020-01-01T00:00:00.000Z');
assert.strictEqual(imported.logs[0].updatedAt, '2020-06-01T00:00:00.000Z');
assert.strictEqual(imported.logs[0].lat, 0);
assert.strictEqual(imported.logs[0].elevation, 0);
assert.ok(logic.isUuid(imported.partnerPosts[0].id));
assert.strictEqual(imported.partnerPosts[0].objective, '<b>obj</b>');
assert.strictEqual(imported.partnerPosts[0].createdAt, NOW);

var created = logic.createLog({ id: 1, name: 'New', elevation: 0, lat: 0, lng: 0 }, ctx());
assert.ok(logic.isUuid(created.id));
assert.notStrictEqual(created.id, '1');
assert.strictEqual(created.createdAt, NOW);
assert.strictEqual(created.updatedAt, NOW);
assert.strictEqual(created.lat, 0);

var edited = logic.updateLog(created, { notes: 'Changed', id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }, { now: LATER, mint: sequenceMint() });
assert.strictEqual(edited.id, created.id);
assert.strictEqual(edited.createdAt, created.createdAt);
assert.strictEqual(edited.updatedAt, LATER);
assert.strictEqual(edited.notes, 'Changed');
assert.strictEqual(edited.name, 'New');

assert.throws(function () { logic.prepareImport(null); });
assert.throws(function () { logic.prepareImport([]); });
assert.throws(function () { logic.prepareImport({ logs: {} }); });
assert.throws(function () { logic.prepareImport({}); });
assert.throws(function () { logic.prepareImport({ logs: [{ name: '' }] }); });

var mixed = logic.prepareImport({ logs: [{ name: 'Ok' }, { name: '  ' }, null, 'x'] }, ctx());
assert.strictEqual(mixed.logs.length, 1);
assert.strictEqual(mixed.skippedLogs, 3);
assert.strictEqual(mixed.replacePosts, false);

var dup = logic.prepareImport({
  logs: [
    { id: keptId, name: 'One' },
    { id: keptId, name: 'Two' }
  ]
}, ctx());
assert.notStrictEqual(dup.logs[0].id, dup.logs[1].id);
assert.strictEqual(dup.logs[0].name, 'One');
assert.strictEqual(dup.logs[1].name, 'Two');

logic.prepareImport(JSON.parse('{"logs":[{"name":"Ok","__proto__":{"polluted":true}}],"partnerPosts":[]}'));
assert.strictEqual({}.polluted, undefined);

assert.deepStrictEqual(logic.parseStoredArray('{"nope"'), { ok: false, items: [] });
assert.deepStrictEqual(logic.parseStoredArray('[]'), { ok: true, items: [] });
assert.strictEqual(logic.todayISO(new Date(2024, 0, 5, 23, 30)), '2024-01-05');
assert.strictEqual(logic.readCoordPair('0', '0').lat, 0);
assert.ok(logic.readCoordPair('', '5').error);
assert.strictEqual(logic.readElevation('0').value, 0);
assert.ok(logic.readElevation('-4').error);

var store = memoryStorage({ summitlogs: JSON.stringify(logic.SAMPLE_LOGS) });
var library = storageApi.createRepository({
  storage: store,
  logic: logic,
  now: function () { return NOW; },
  mint: sequenceMint()
});
var loaded = library.loadLogs();
var loadedAgain = library.loadLogs();
assert.strictEqual(loaded.length, 3);
assert.strictEqual(loaded[0].id, loadedAgain[0].id);
assert.strictEqual(loaded[0].createdAt, loadedAgain[0].createdAt);
assert.ok(logic.isUuid(JSON.parse(store.getItem('summitlogs'))[0].id));
assert.notStrictEqual(JSON.parse(store.getItem('summitlogs'))[0].id, 1);
assert.strictEqual(loaded[2].elevation, 0);

library.setDisplayName('Ada');
assert.strictEqual(library.getDisplayName(), 'Ada');
assert.strictEqual(library.loadLogs()[0].name, 'Mont Blanc');
library.clearDisplayName();
assert.strictEqual(library.getDisplayName(), '');
assert.strictEqual(library.loadLogs().length, 3);

assert.strictEqual(library.isIntroDismissed(), false);
assert.strictEqual(library.dismissIntro(), true);
assert.strictEqual(store.getItem('summitlog_intro_seen'), '1');
assert.strictEqual(library.isIntroDismissed(), true);
library.clearDisplayName();
assert.strictEqual(library.isIntroDismissed(), true);

var fresh = repo();
assert.strictEqual(fresh.loadLogs().length, 3);
assert.strictEqual(fresh.loadPosts().length, 0);
var post = logic.createPost({ objective: 'Eiger' }, ctx());
fresh.savePosts([post]);
assert.strictEqual(fresh.loadPosts()[0].objective, 'Eiger');
assert.ok(logic.isUuid(fresh.loadPosts()[0].id));

var root = path.join(__dirname, '..');
function read(name) { return fs.readFileSync(path.join(root, name), 'utf8'); }

var manifest = JSON.parse(read('manifest.webmanifest'));
var manifestUrl = new URL('https://sorenselleslagh.github.io/Summit-log/manifest.webmanifest');
var scope = new URL(manifest.scope, manifestUrl);
var start = new URL(manifest.start_url, manifestUrl);
assert.strictEqual(scope.pathname, '/Summit-log/');
assert.ok(start.href.startsWith(scope.href));
manifest.icons.forEach(function (icon) {
  assert.ok(!icon.src.startsWith('/') && !icon.src.startsWith('http'));
  assert.ok(fs.statSync(path.join(root, icon.src)).size > 500);
});

var sw = read('sw.js');
assert.ok(sw.includes("new URL("));
assert.ok(sw.includes('./dist/summitlog.js'));
assert.ok(sw.includes('./illustrations/mountain.svg'));
assert.ok(sw.includes('./favicon.ico'));
assert.ok(sw.includes('./search-worker.js'));
assert.ok(!sw.includes("'/index"));
assert.ok(!sw.includes('"/index'));
assert.ok(!sw.includes("scope: '/'"));

var html = read('index.html');
var photos = JSON.parse(read('data/peak-photos.json'));
Object.keys(photos).forEach(function (key) {
  var photo = photos[key];
  assert.ok(photo.thumb.indexOf('wikimedia.org') >= 0, key);
  assert.ok(photo.page.indexOf('commons.wikimedia.org') >= 0, key);
  assert.ok(/CC|Public domain|PDM/i.test(photo.license), key + ' ' + photo.license);
  assert.ok(photo.credit, key);
});
var app = read('app.js');
assert.ok(html.includes('href="favicon.ico"'));
assert.ok(html.includes('href="manifest.webmanifest"'));
assert.ok(html.includes('src="dist/summitlog.js"'));
assert.ok(!html.includes('defer src="dist/summitlog.js"'));
assert.ok(html.includes('Your climbs, your log, your partners'));
assert.ok(html.includes('Start planning'));
assert.ok(html.includes('illustrations/mountain.svg'));
assert.ok(html.includes('View intro'));
assert.ok(!html.includes('I have an account'));
assert.ok(!html.includes('Import data'));
assert.ok(html.includes('data-tab="plan"'));
assert.ok(html.includes('data-tab="explore"'));
assert.ok(html.includes('data-tab="logbook"'));
assert.ok(html.includes('data-tab="partners"'));
assert.ok(html.includes('>Plan</span>'));
assert.ok(html.includes('id="discover-bubble"'));
assert.ok(html.includes('<h2>Plan</h2>'));
assert.ok(html.includes('<h2>My logbook</h2>'));
assert.ok(!html.includes('My peaks'));
assert.ok(!html.includes('>Mine</button>'));
assert.ok(!html.includes('data-tab="backlog"'));
assert.ok(html.includes('Connections'));
assert.ok(html.includes('coming soon') || html.includes('Coming soon'));
assert.ok(!html.includes('src="/'));
assert.ok(!html.includes('href="/'));
assert.ok(!app.includes('innerHTML'));
assert.ok(!app.includes('insertAdjacentHTML'));
assert.ok(!app.includes('localStorage'));
assert.ok(!fs.existsSync(path.join(root, 'summitlog.tar.gz')));
assert.ok(fs.existsSync(path.join(root, '.nojekyll')));
assert.ok(fs.existsSync(path.join(root, 'illustrations/mountain.svg')));
assert.ok(fs.statSync(path.join(root, 'favicon.ico')).size > 100);

var overpass = require('../overpass.js');
var overQuery = overpass.buildQuery({ south: 45, west: 6, north: 46, east: 7 });
assert.ok(overQuery.indexOf('natural"="peak"') >= 0);
assert.ok(overQuery.indexOf('out tags 25') >= 0);
assert.strictEqual(overpass.canFetch(8, 1000).ok, false);
assert.strictEqual(overpass.canFetch(11, 5000).ok, true);
overpass.noteRequest(5000);
assert.strictEqual(overpass.canFetch(11, 6000).ok, false);
assert.strictEqual(overpass.canFetch(11, 20000).ok, true);
var osmPeaks = overpass.parseElements({
  elements: [
    { type: 'node', lat: 45.1, lon: 6.2, tags: { name: 'Pic Test', ele: '3000' } },
    { type: 'way', tags: { name: 'ignore' } }
  ]
});
assert.strictEqual(osmPeaks.length, 1);
assert.strictEqual(osmPeaks[0].elevation, 3000);
assert.strictEqual(osmPeaks[0].kind, 'peak');

var scoped = memoryStorage({
  summititems: JSON.stringify([{ id: kept.id, name: 'Device peak', kind: 'peak', status: 'planned', createdAt: NOW, updatedAt: NOW }]),
  summitlog_schema: '6',
  summitlog_profile: JSON.stringify({ bio: 'device', homeBase: '', isPrivate: false })
});
var scopedRepo = storageApi.createRepository({
  storage: scoped,
  logic: logic,
  now: function () { return NOW; },
  mint: sequenceMint()
});
assert.strictEqual(scopedRepo.setOwner('user-a'), true);
assert.strictEqual(scopedRepo.loadProfile().bio, 'device');
scopedRepo.saveProfile({ bio: 'ada', homeBase: '', isPrivate: false });
assert.strictEqual(scopedRepo.setOwner('user-b'), true);
assert.strictEqual(scopedRepo.loadProfile().bio, '');
scopedRepo.saveProfile({ bio: 'blair', homeBase: '', isPrivate: false });
assert.strictEqual(scopedRepo.setOwner('user-a'), true);
assert.strictEqual(scopedRepo.loadProfile().bio, 'ada');
assert.strictEqual(scopedRepo.setOwner(''), true);
assert.strictEqual(scopedRepo.loadProfile().bio, 'device');
assert.ok(scoped.getItem('summitlog_profile:user-a').indexOf('ada') >= 0);
assert.ok(scoped.getItem('summitlog_profile:user-b').indexOf('blair') >= 0);

var c2c = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/camptocamp/routes.json'), 'utf8'));
assert.strictEqual(c2c.peaks['uiaa-4000-018'].name, 'NE Ridge (Normal Route) from the Mischabel Hut');
assert.strictEqual(c2c.peaks['uiaa-4000-022'].name, 'Arête S');

var collageEntries = [];
for (var c = 0; c < 200; c++) {
  collageEntries.push({ id: 'collage-' + c, name: 'Day ' + c });
}
var pile = logic.collageLayout(collageEntries, 358);
var pileAgain = logic.collageLayout(collageEntries, 358);
assert.strictEqual(pile.cards.length, 200);
assert.deepStrictEqual(pile, pileAgain);
assert.ok(pile.cards[0].z > pile.cards[1].z);
pile.cards.forEach(function (card, index) {
  assert.ok(card.rot >= -8 && card.rot <= 8, 'rotation ' + card.rot);
  assert.ok(card.w > 80 && card.h > card.w, 'portrait');
  var rad = Math.abs(card.rot) * Math.PI / 180;
  var extent = Math.abs(card.w * Math.cos(rad)) + Math.abs(card.h * Math.sin(rad));
  var visualLeft = card.x - (extent - card.w) / 2;
  assert.ok(visualLeft >= 7, 'left ' + visualLeft);
  assert.ok(visualLeft + extent <= 351, 'right ' + (visualLeft + extent));
  if (index) assert.ok(card.y - pile.cards[index - 1].y >= 72);
});
var lastCard = pile.cards[pile.cards.length - 1];
assert.ok(pile.height >= lastCard.y + lastCard.h);
var phone = logic.collageLayout(collageEntries.slice(0, 36), 358);
assert.strictEqual(phone.cards.length, 36);
assert.ok(phone.cards.some(function (card) { return card.caption; }));
assert.ok(phone.cards.some(function (card) { return !card.caption; }));
assert.deepStrictEqual(logic.collageLayout([], 390), { width: 390, height: 0, cards: [] });

console.log('data tests ok');
