// Minify the classic scripts into one deferred file. Leaflet stays global.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';

const sources = [
  'config.js',
  'logic.js',
  'partners.js',
  'storage.js',
  'overpass.js',
  'collections.js',
  'photos.js',
  'account.js',
  'chat.js',
  'journey.js',
  'profile.js',
  'connections.js',
  'map-layers.js',
  'ranges.js',
  'app.js',
  'plan-parse.js',
  'discover.js'
];

mkdirSync('dist', { recursive: true });
writeFileSync('dist/summitlog.src.js', sources.map((file) => readFileSync(file, 'utf8')).join('\n'));

await build({
  entryPoints: ['node_modules/@supabase/supabase-js/dist/index.mjs'],
  bundle: true,
  format: 'esm',
  minify: true,
  outfile: 'vendor/supabase.js',
  legalComments: 'none'
});

await build({
  entryPoints: ['dist/summitlog.src.js'],
  minify: true,
  outfile: 'dist/summitlog.js',
  legalComments: 'none'
});
