/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { newLyricLines } from '../domain/project.ts';
import ktools from '../main/ktools.cjs';
import { formatLyricsFile, suppliedLyrics } from './standalone-lyrics.mjs';
import { diagnosticText } from './terminal.mjs';

async function lookupFile(directory, filename, extension) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename) || path.extname(filename).toLowerCase() !== extension) {
    throw new Error('ktools did not return the expected lyric source files.');
  }
  const file = await realpath(filename);
  const relative = path.relative(directory, file);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('ktools returned a lyric source file outside the song output directory.');
  }
  if (!(await stat(file)).isFile()) throw new Error('ktools returned a lyric source path that is not a file.');
  return file;
}

export async function acquireSongLyrics({ lyricFile, timing, directory, artist, title, duration, source, album,
  ktoolsHome, ktoolsPython, formatting, resolveCredential }, { download = ktools.downloadLyrics } = {}) {
  if (lyricFile) {
    const file = path.resolve(lyricFile);
    const lyrics = await suppliedLyrics(file, timing === 'keep');
    return { ...lyrics, acquisition: { mode: 'provided', file } };
  }
  if (timing === 'keep') throw new Error('--timing keep requires an explicitly supplied timed --lyrics file.');

  const outputDirectory = path.join(directory, 'lyric-sources');
  await mkdir(outputDirectory);
  const sources = await realpath(outputDirectory);
  const result = await download({ artist, title, duration, source, album, outputDirectory: sources,
    ktoolsHome, python: ktoolsPython, noFormat: true, ...(resolveCredential ? { resolveCredential } : {}) });
  const [plain, manifest] = await Promise.all([
    lookupFile(sources, result.plain_file, '.txt'), lookupFile(sources, result.manifest_file, '.json'),
  ]);
  const file = path.join(sources, 'formatted.txt');
  await formatLyricsFile({ lyricsFile: plain, output: file, formatting });
  // A provider's slash is punctuation. Only an author-supplied slash can define a timing split.
  const formatted = await readFile(file, 'utf8');
  const lines = newLyricLines(formatted.replaceAll('/', '\\/'), 0);
  const warnings = Array.isArray(result.warnings)
    ? result.warnings.filter(warning => typeof warning === 'string').map(warning => diagnosticText(warning)) : [];
  const provider = typeof result.source === 'string' ? diagnosticText(result.source) : undefined;
  return { lines, acquisition: { mode: 'fetched', file, provider, plain, manifest, warnings } };
}
