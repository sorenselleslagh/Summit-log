var assert = require('assert');
var Journey = require('../journey.js');

var catalog = {
  peaks: [
    { id: 'uiaa-4000-001', name: 'Mont Blanc', elevation: 4809, subrange: 'Mont Blanc Group', grade: 'PD-', terrain: null },
    { id: 'uiaa-4000-002', name: 'Gran Paradiso', elevation: 4061, subrange: 'Graian Alps', grade: 'F', terrain: ['glacier'] },
    { id: 'uiaa-4000-003', name: 'Breithorn', elevation: 4164, subrange: 'Monte Rosa Massif', grade: 'F', terrain: null },
    { id: 'uiaa-4000-004', name: 'Matterhorn', elevation: 4478, subrange: 'Wallis Alps', grade: 'AD', terrain: ['ridge'] }
  ],
  treks: [
    { id: 1, name: 'Tour du Mont Blanc' },
    { id: 2, name: 'Alta Via 2' },
    { id: 2018553, name: 'Haute Route Pyrénées', aliases: ['HRP', 'Haute Randonnée Pyrénéenne'], kind: 'trek' },
    { id: 2687934, name: 'Ruta del Cares', kind: 'day' }
  ]
};

var empty = Journey.evaluate([], catalog);
assert.strictEqual(empty.title, null);
assert.strictEqual(empty.next.id, 'hiker');
assert.strictEqual(empty.hint, 'log a day out to hiker');
assert.ok(empty.titles.every(function (title) { return !title.earned; }));

var hike = Journey.evaluate([
  { name: 'Local loop', kind: 'hike', activityType: 'hiking', status: 'done', date: '2026-06-02' }
], catalog);
assert.strictEqual(hike.title.name, 'hiker');
assert.strictEqual(hike.next.name, 'beginner alpinist');
assert.ok(hike.hint.indexOf('3000') >= 0);

var high = Journey.evaluate([
  { name: 'Aiguille du Tour', kind: 'peak', status: 'done', elevation: 3540 }
], catalog);
assert.strictEqual(high.title.name, 'beginner alpinist');
assert.strictEqual(high.hint, '2 more glacier summits to alpinist');

var two = Journey.evaluate([
  { name: 'Gran Paradiso', kind: 'peak', status: 'done', detail: '4061 m · 2024' },
  { name: 'Breithorn', kind: 'peak', status: 'done', detail: '4164 m · 2023' }
], catalog);
assert.strictEqual(two.title.name, 'alpinist');
assert.ok(two.earned.beginner);
assert.ok(!two.earned.experienced);

var planned = Journey.evaluate([
  { name: 'Mont Blanc', kind: 'peak', status: 'planned', elevation: 4809 }
], catalog);
assert.strictEqual(planned.title, null);

var full = Journey.evaluate([
  { name: 'Mont Blanc', kind: 'peak', status: 'done', elevation: 4809, collectionId: 'uiaa-alps-4000' },
  { name: 'Matterhorn (Hörnli)', kind: 'peak', status: 'done', elevation: 4478, routeGrade: 'AD' },
  { name: 'Gran Paradiso', kind: 'peak', status: 'done', elevation: 4061 },
  { name: 'Alta Via 2', kind: 'hike', activityType: 'hiking', status: 'done' },
  { name: 'Local multipitch', kind: 'route', status: 'done', discipline: 'multipitch', grade: '6a' }
], catalog);
assert.strictEqual(full.title.name, 'mountaineer');
assert.strictEqual(full.hint, '');

var hrp = Journey.evaluate([
  { name: 'Mont Blanc', kind: 'peak', status: 'done', elevation: 4809, collectionId: 'uiaa-alps-4000' },
  { name: 'Matterhorn (Hörnli)', kind: 'peak', status: 'done', elevation: 4478, routeGrade: 'AD' },
  { name: 'Gran Paradiso', kind: 'peak', status: 'done', elevation: 4061 },
  { name: 'HRP', kind: 'hike', activityType: 'hiking', status: 'done' },
  { name: 'Local multipitch', kind: 'route', status: 'done', discipline: 'multipitch', grade: '6a' }
], catalog);
assert.strictEqual(hrp.title.name, 'mountaineer');
assert.ok(hrp.facts.treks.indexOf('Haute Route Pyrénées') >= 0);

var dayOnly = Journey.evaluate([
  { name: 'Mont Blanc', kind: 'peak', status: 'done', elevation: 4809, collectionId: 'uiaa-alps-4000' },
  { name: 'Matterhorn (Hörnli)', kind: 'peak', status: 'done', elevation: 4478, routeGrade: 'AD' },
  { name: 'Gran Paradiso', kind: 'peak', status: 'done', elevation: 4061 },
  { name: 'Ruta del Cares', kind: 'hike', activityType: 'hiking', status: 'done' },
  { name: 'Local multipitch', kind: 'route', status: 'done', discipline: 'multipitch', grade: '6a' }
], catalog);
assert.notStrictEqual(dayOnly.title.name, 'mountaineer');
assert.strictEqual(dayOnly.facts.treks.length, 0);
assert.ok(full.facts.massifs.length >= 2);
assert.ok(full.facts.ridges.length >= 1);

var ids = Journey.filledIds([
  { name: 'Mont Blanc', status: 'done' },
  { name: 'Alta Via 2', status: 'done' }
], [
  { id: 'mb', name: 'Mont Blanc' },
  { id: 'gp', name: 'Gran Paradiso' },
  { id: 'av2', name: 'Alta Via 2' }
]);
assert.deepStrictEqual(ids.sort(), ['av2', 'mb']);

var memory = Journey.onThisDay([
  { name: 'Mont Blanc', status: 'done', date: '2025-08-12' },
  { name: 'Local loop', status: 'done', date: '2026-06-02' }
], new Date('2026-08-12T12:00:00Z'));
assert.strictEqual(memory.name, 'Mont Blanc');
assert.strictEqual(memory.year, '2025');
assert.strictEqual(Journey.onThisDay([], new Date('2026-08-12T12:00:00Z')), null);

var shared = Journey.fromShared([
  { name: 'Gran Paradiso', kind: 'peak', detail: '4061 m · 2024', status: 'done' }
]);
assert.strictEqual(shared[0].elevation, 4061);
assert.strictEqual(Journey.evaluate(shared, catalog).title.name, 'beginner alpinist');

assert.ok(!/\blvl\b|\bleaderboard\b|\bpoints\b|\bxp\b/i.test(JSON.stringify(Journey.titles)));
console.log('journey tests ok');
