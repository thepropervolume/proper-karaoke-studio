/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { loadProject, projectRevision, saveProject } from '../domain/project-file.mjs';
import { nativeProjectPath } from '../domain/project-media.mjs';
import { studioProjectFileName } from '../domain/project-filename.mjs';
import { projectCommand, projectFile } from './project-commands.mjs';
import { projectVisuals } from './project-visuals.mjs';

const visualAssets = {
  'lyric-font': { group: 'style', field: 'customFont.path', get: p => p.lyricStyle.customFont?.path },
  logo: { group: 'presentation', field: 'logo.path', get: p => p.videoPresentation.logo.path },
  'opening-audio': { group: 'presentation', field: 'openingAudio.path', get: p => p.videoPresentation.openingAudio.path },
  'opening-animation': { group: 'presentation', field: 'openingAnimation.path', get: p => p.videoPresentation.openingAnimation.path },
  'closing-animation': { group: 'presentation', field: 'closingAnimation.path', get: p => p.videoPresentation.closingAnimation.path },
  'title-backdrop': { group: 'presentation', field: 'titleCard.backgroundPath', get: p => p.videoPresentation.titleCard.backgroundPath },
  'footer-font': { group: 'presentation', field: 'titleCard.footerCustomFont.path', get: p => p.videoPresentation.titleCard.footerCustomFont?.path },
};

const usage = message => Object.assign(new Error(message), { exitCode: 2 });

export async function projectFilesCommand(action, args, { ffmpegPath, fontDirectory, probeAudio }) {
  const { options, positional } = args;
  const source = projectFile(args);
  if (action === 'relink') {
    if (positional.length !== 2) throw usage('Provide an asset name from project files and its replacement path.');
    const [asset, file] = positional;
    if (asset.startsWith('stem:')) {
      return projectCommand('stems', 'edit', { positional: [asset.slice(5)], options: { project: source, path: file } }, { probeAudio });
    }
    if (asset === 'cdg') {
      if (!/\.cdg$/i.test(file)) throw usage('Choose a standalone CD+G graphics file for cdg.');
      return projectCommand('lyrics', 'import', { positional: [file], options: { project: source } });
    }
    if (asset === 'backdrop') {
      return projectCommand('project', 'backdrop', { positional: [file], options: { project: source } });
    }
    if (!Object.hasOwn(visualAssets, asset)) throw usage('Choose an asset name shown by project files.');
    const { group, field } = visualAssets[asset];
    return projectVisuals(group, { positional: [], options: { project: source, set: [`${field}=${file}`] } }, ffmpegPath, fontDirectory);
  }
  if (positional.length) throw usage(`Run project ${action} --help for its options.`);
  const project = await loadProject(source, { fontRoots: [fontDirectory].filter(Boolean) });
  if (action === 'copy') {
    if (!options.output?.trim()) throw usage('Provide --output for the new project.');
    const output = path.resolve(studioProjectFileName(options.output));
    await saveProject(output, project, { createOnly: true });
    return { projectPath: source, output, sourceRevision: projectRevision(project) };
  }

  const assets = [
    ...project.stems.map(({ name, path: file }, index) => [`stem:${index + 1}`, file, name]),
    ['cdg', project.importedCdg], ['backdrop', project.backgroundPath],
    ...Object.entries(visualAssets).map(([name, asset]) => [name, asset.get(project)]),
  ];
  const files = await Promise.all(assets.filter(([, file]) => file).map(async ([asset, file, label]) => ({
    asset, path: file, ...(label ? { label } : {}),
    available: nativeProjectPath(file) && await stat(file).then(info => info.isFile(), () => false),
  })));
  return { projectPath: source, files };
}
