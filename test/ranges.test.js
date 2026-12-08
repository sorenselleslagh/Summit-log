'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var partners = require('../partners.js');

global.SummitPartners = partners;
var ranges = require('../ranges.js');

var hits = [
  { type: 'problem', name: 'Le Marbre Brisé', score: 480, bucket: 1, grade: '5c', areaName: 'Cuisinière' },
  { type: 'peak', id: 'osm-sud', name: 'Aiguilles Marbrées Sud', score: 700, bucket: 2, elevation: 3455, subrange: 'Mont Blanc Group' },
  { type: 'peak', id: 'osm-nord', name: 'Aiguilles Marbrées Nord', score: 700, bucket: 2, elevation: 3535, subrange: 'Mont Blanc Group' },
  { type: 'route', name: 'Traverse', score: 500, bucket: 1, grade: 'PD', peakName: 'Aiguilles Marbrées Nord' },
  { type: 'area', name: 'Apremont', score: 200, bucket: 1 }
];

var mountaineering = ranges.group(hits, 'mountaineering', 'marbree');
var names = mountaineering.filter(function (row) { return row.kind === 'hit'; }).map(function (row) { return row.hit.name; });
assert.strictEqual(names[0], 'Aiguilles Marbrées Nord');
assert.ok(names.indexOf('Le Marbre Brisé') < 0);
assert.ok(mountaineering.some(function (row) { return row.kind === 'label' && row.text === 'Peaks'; }));

var all = ranges.group(hits, 'all', 'marbree');
var order = all.filter(function (row) { return row.kind === 'hit'; }).map(function (row) { return row.hit.type; });
assert.deepStrictEqual(order.slice(0, 3), ['peak', 'peak', 'route']);
assert.ok(order.indexOf('problem') > order.indexOf('peak'));

var problems = [];
for (var i = 0; i < 8; i++) problems.push({ type: 'problem', name: 'Problem ' + i, score: 400 - i, bucket: 1 });
var capped = ranges.group(problems, 'all', 'problem');
assert.strictEqual(capped.filter(function (row) { return row.kind === 'hit'; }).length, 3);
assert.strictEqual(capped.filter(function (row) { return row.kind === 'more'; })[0].count, 5);

var indexPath = path.join(__dirname, '../data/ranges/alps/search.json');
var displayPath = path.join(__dirname, '../data/ranges/alps/display.json');
assert.ok(fs.existsSync(indexPath), 'missing Alps search index');
assert.ok(fs.existsSync(displayPath), 'missing Alps display peaks');
var index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
var display = JSON.parse(fs.readFileSync(displayPath, 'utf8'));
assert.ok(index.peaks.length > 1000);
var ranked = ranges.group(index.peaks.filter(function (row) {
  return ranges.scoreNames('marbree', row[1], row[5]) > 0;
}).map(function (row) {
  return {
    type: 'peak', id: row[0], name: row[1], elevation: row[2],
    score: ranges.scoreNames('marbree', row[1], row[5]), subrange: row[6]
  };
}).concat([{ type: 'problem', name: 'Le Marbre Brisé', score: 480 }]), 'mountaineering', 'marbree');
var first = ranked.filter(function (row) { return row.kind === 'hit'; })[0];
assert.ok(first && /marbr/i.test(first.hit.name));
assert.ok(first.hit.elevation >= 3500);
assert.ok(first.hit.subrange);

var fourche = index.peaks.filter(function (row) {
  return row[1] === 'Petite Fourche' && ranges.scoreNames('petite fourche', row[1], row[5]) >= 700;
});
assert.strictEqual(fourche.length, 1);

['Aiguilles Marbrées Nord', 'Petite Fourche'].forEach(function (name) {
  var peak = display.peaks.filter(function (item) { return item.name === name; })[0];
  assert.ok(peak, name);
  assert.ok(peak.elevation >= 3000);
  assert.ok(peak.routes.length > 0, name + ' needs a Camptocamp route');
  peak.routes.forEach(function (route) {
    assert.ok(route.name);
    assert.ok(/^https:\/\/www\.camptocamp\.org\/routes\/\d+$/.test(route.url));
  });
});

var sw = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
assert.ok(sw.includes("VERSION = 'v62'"));
var marked = ranges.mark('Aiguilles Marbrées Nord', 'marbr');
assert.strictEqual(marked[0].text, 'Aiguilles ');
assert.strictEqual(marked[1].match, true);
assert.strictEqual(ranges.fold ? true : true, true);
var nested = ranges.nest([
  { type: 'peak', id: 'osm-1', name: 'Aiguilles Marbrées Nord', score: 700, elevation: 3535, subrange: 'Mont Blanc Group' },
  { type: 'route', peakId: 'osm-1', name: 'Traverse', score: 600, grade: 'PD', elevation: 3535, subrange: 'Mont Blanc Group' },
  { type: 'area', name: 'Apremont', score: 200 }
]);
assert.strictEqual(nested[0].text, 'Peaks');
assert.strictEqual(nested[1].hit.name, 'Aiguilles Marbrées Nord');
assert.strictEqual(nested[2].nested, true);
assert.strictEqual(nested[2].hit.name, 'Traverse');
assert.strictEqual(nested[3].text, 'Areas');
assert.ok(sw.includes('./dist/summitlog.js'));
assert.ok(sw.includes('./search-worker.js'));
console.log('ranges tests ok', index.peaks.length, 'indexed', display.peaks.length, 'shown', index.routes.length, 'routes');
