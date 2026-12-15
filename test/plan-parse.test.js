var assert = require('assert');
var Parse = require('../plan-parse.js');

var now = new Date('2026-12-15T12:00:00Z');
var today = Parse.brusselsParts(now);
assert.strictEqual(today.year, 2026);
assert.strictEqual(today.month, 12);
assert.strictEqual(today.day, 15);

function date(text) { return Parse.parseDate(text, now); }

assert.strictEqual(date('jan 5th').iso, '2027-01-05');
assert.strictEqual(date('5 january').iso, '2027-01-05');
assert.strictEqual(date('5/1').iso, '2027-01-05');
assert.strictEqual(date('5 jan 2027').iso, '2027-01-05');
assert.strictEqual(date('tomorrow').iso, '2026-12-16');
assert.strictEqual(date('morgen').iso, '2026-12-16');
assert.strictEqual(date('next saturday').iso, '2026-12-19');
assert.strictEqual(date('volgende zaterdag').iso, '2026-12-19');
assert.strictEqual(date('this weekend').iso, '2026-12-19');
assert.strictEqual(date('in march').kind, 'month');
assert.strictEqual(date('in march').year, 2027);
assert.strictEqual(date('in july').label, 'July 2027');
assert.strictEqual(date('5 januari').iso, '2027-01-05');

assert.strictEqual(Parse.parseActivity('i want to climb mont blanc').id, 'mountaineering');
assert.strictEqual(Parse.parseActivity('hike the alta via').id, 'hiking');
assert.strictEqual(Parse.parseActivity('beklimmen gran paradiso').label, 'Mountaineering');
assert.strictEqual(Parse.parseActivity('wandelen morgen').id, 'hiking');
assert.strictEqual(Parse.parseActivity('skitour in march').id, 'ski');

var catalog = [
  { name: 'Mont Blanc', kind: 'peak', elevation: 4808, region: 'Mont Blanc massif' },
  { name: 'Mont Blanc du Tacul', kind: 'peak', elevation: 4248, region: 'Mont Blanc massif' },
  { name: 'Mont Blanc de Courmayeur', kind: 'peak', elevation: 4748, region: 'Mont Blanc massif' },
  { name: 'Gran Paradiso', kind: 'peak', elevation: 4061, region: 'Graian Alps' },
  { name: 'Alta Via 1', kind: 'hike', region: 'Dolomites' },
  { name: 'Alta Via 2', kind: 'hike', region: 'Dolomites', distance: 185 }
];

function run(text) {
  var prepared = Parse.prepare(text, now);
  return Parse.interpret(prepared, Parse.matchPlaces(prepared.query, catalog));
}

var climb = run('i want to climb mont blanc on jan 5th');
assert.strictEqual(climb.mode, 'draft');
assert.strictEqual(climb.match.item.name, 'Mont Blanc');
assert.strictEqual(climb.prepared.date.iso, '2027-01-05');
assert.strictEqual(climb.prepared.activity.id, 'mountaineering');

var hike = run('hike the alta via 2 in july');
assert.strictEqual(hike.mode, 'draft');
assert.strictEqual(hike.match.item.name, 'Alta Via 2');
assert.strictEqual(hike.prepared.date.kind, 'month');
assert.strictEqual(hike.prepared.date.label, 'July 2027');
assert.strictEqual(hike.prepared.activity.id, 'hiking');

var dutch = run('gran paradiso volgende zaterdag');
assert.strictEqual(dutch.mode, 'draft');
assert.strictEqual(dutch.match.item.name, 'Gran Paradiso');
assert.strictEqual(dutch.prepared.date.iso, '2026-12-19');
assert.strictEqual(dutch.match.item.elevation, 4061);

var bare = run('mont blanc');
assert.strictEqual(bare.mode, 'choices');
assert.ok(bare.matches.length >= 2 && bare.matches.length <= 3);
assert.strictEqual(bare.matches[0].item.name, 'Mont Blanc');
assert.ok(bare.matches.some(function (row) { return row.item.name === 'Mont Blanc du Tacul'; }));
assert.ok(bare.matches.some(function (row) { return row.item.name === 'Mont Blanc de Courmayeur'; }));
assert.ok(!bare.prepared.date);

var crowded = Parse.interpret(Parse.prepare('mont blanc', now), Parse.matchPlaces('mont blanc', catalog).concat([
  { score: 1000, item: { name: 'Monte Bianco', kind: 'peak', elevation: 4808 } },
  { score: 800, item: { name: 'Mont Blanc / Monte Bianco', kind: 'peak', elevation: 4809 } }
]));
assert.strictEqual(crowded.mode, 'choices');
assert.ok(crowded.matches.some(function (row) { return row.item.name === 'Mont Blanc du Tacul'; }));
assert.ok(crowded.matches.every(function (row) { return row.item.name.indexOf('/') < 0; }));

var miss = run('something nice');
assert.strictEqual(miss.mode, 'none');

assert.strictEqual(Parse.defaultActivity({ kind: 'hike' }).activityType, 'hiking');
assert.strictEqual(Parse.defaultActivity({ kind: 'peak' }).label, 'Mountaineering');

console.log('plan-parse tests ok');
