/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { readFile, stat } from 'node:fs/promises';
import { completeTimingSession, recordTimingTap, startTimingSession } from '../domain/manual-timing.ts';
import { parseStamp } from '../domain/lyrics-formats.ts';
import { loadProject, projectRevision, saveProject } from '../domain/project-file.mjs';
import { projectFile } from './project-commands.mjs';

const usage = message => Object.assign(new Error(message), { exitCode: 2 });

function time(value) {
  const seconds = typeof value === 'string' && value.includes(':') ? parseStamp(value) : Number(value);
  if (value === '' || value == null || typeof value === 'boolean' || !Number.isFinite(seconds) || seconds < 0) {
    throw usage('Provide times in seconds or mm:ss.mmm.');
  }
  return seconds;
}

export async function recordTiming(args) {
  const [mode] = args.positional;
  const { marks, from, end } = args.options;
  if (args.positional.length !== 1 || !['line', 'word'].includes(mode) || !marks?.trim() || end === undefined) {
    throw usage('Choose line or word, a JSON --marks file, and the final --end time.');
  }
  const info = await stat(marks);
  if (!info.isFile() || info.size > 128 * 1024) throw usage('Choose a timing marks JSON file up to 128 KiB.');
  let recorded;
  try { recorded = JSON.parse((await readFile(marks, 'utf8')).replace(/^\uFEFF/, '')); }
  catch { throw usage('Provide a JSON array of timing marks.'); }
  if (!Array.isArray(recorded) || !recorded.length || recorded.some(value => !['string', 'number'].includes(typeof value))) {
    throw usage('Provide a JSON array of timing marks.');
  }
  const times = recorded.map(time);
  const begin = from === undefined ? 0 : time(from);
  const finish = time(end);
  if (times[0] < begin || finish <= times.at(-1)) throw usage('The marks must fall between the start and end of timing.');
  const file = projectFile(args);
  const project = await loadProject(file);
  if (project.durationSeconds > 0 && finish > project.durationSeconds) throw usage('Choose a final time within the project duration.');
  let session = startTimingSession(mode, project.lyrics, begin);
  if (!session || times.length > session.targets.length) throw usage('Choose a starting position with enough lyric cues for your marks.');
  for (const [index, at] of times.entries()) {
    const next = recordTimingTap(session, at);
    if (session === next) throw usage(`Timing mark ${index + 1} must be after the previous mark.`);
    session = next;
  }
  const lyrics = completeTimingSession(session, finish);
  await saveProject(file, { ...project, lyrics }, { expectedRevision: projectRevision(project) });
  return { projectPath: file, mode, marks: times.length };
}
