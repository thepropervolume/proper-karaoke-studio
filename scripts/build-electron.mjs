import { execFileSync } from 'node:child_process';
import { mkdir, copyFile } from 'node:fs/promises';
import { build } from 'esbuild';

let commit = null;
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch {
  // A source archive can be built without Git metadata.
}
const sourceEpoch = process.env.SOURCE_DATE_EPOCH;
const sourceDate = sourceEpoch && /^\d+$/.test(sourceEpoch) ? new Date(Number(sourceEpoch) * 1000) : null;
const buildDate = (sourceDate && Number.isFinite(sourceDate.getTime()) ? sourceDate : new Date()).toISOString();

const noticesDir = 'dist-electron/licenses';
await mkdir(noticesDir, { recursive: true });

const bundledPackages = [
  'buffer-crc32', 'hyphen', 'pend', 'react', 'react-dom', 'scheduler', 'xmlchars', 'yauzl', 'yazl',
];

// esbuild and Vite inline dependencies, so their source notices must travel
// with the executable even when the original packages are absent at runtime.
await Promise.all([
  ...['LICENSE', 'LICENSING.md', 'TRADEMARKS.md'].map(file => copyFile(file, `${noticesDir}/${file}`)),
  ...bundledPackages.map(name => copyFile(`node_modules/${name}/LICENSE`, `${noticesDir}/${name}-LICENSE`)),
  copyFile('assets/licenses/saxes-6.0.0-LICENSE', `${noticesDir}/saxes-LICENSE`),
  copyFile('assets/licenses/hyphen-en-us-NOTICE', `${noticesDir}/hyphen-en-us-NOTICE`),
  copyFile('assets/licenses/resvg-wasm-NOTICE', `${noticesDir}/resvg-wasm-NOTICE`),
  copyFile('node_modules/@thepropervolume/karaoke-core/LICENSING.md', `${noticesDir}/karaoke-core-LICENSING.md`),
]);
const svgRasterizer = { loader: { '.wasm': 'binary' }, define: { __STUDIO_EMBED_WASM__: 'true' } };
await Promise.all([
  copyFile('src/main/preload.cjs', 'dist-electron/preload.cjs'),
  build({
    entryPoints: ['src/main/launch.cjs'],
    outfile: 'dist-electron/main.cjs',
    bundle: true,
    platform: 'node',
    target: 'node24',
    external: ['electron'],
    ...svgRasterizer,
  }),
  build({
    entryPoints: ['src/cli/cli.mjs'],
    outfile: 'dist-electron/cli.cjs',
    bundle: true,
    platform: 'node',
    target: 'node24',
    banner: { js: '#!/usr/bin/env node' },
    ...svgRasterizer,
    define: { ...svgRasterizer.define, __STUDIO_BUILD_INFO__: JSON.stringify({ commit, buildDate }) },
  }),
]);
