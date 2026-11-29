/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { randomUUID } = require('node:crypto');
const { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const limit = 10;

function projectPath(file) {
  return typeof file === 'string' && !file.includes('\0') && path.isAbsolute(file) ? path.normalize(file) : null;
}

function pathKey(file) {
  return process.platform === 'win32' ? file.toLowerCase() : file;
}

function createRecentProjects(file) {
  function list() {
    let saved;
    try { saved = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
    catch { return []; }
    if (!Array.isArray(saved)) return [];
    const projects = new Map();
    // Leave paths on disconnected drives in history. Opening the project checks availability.
    for (const entry of saved) {
      const project = projectPath(entry);
      if (project && !projects.has(pathKey(project))) projects.set(pathKey(project), project);
      if (projects.size === limit) break;
    }
    return [...projects.values()];
  }

  function write(projects) {
    mkdirSync(path.dirname(file), { recursive: true });
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temporary, JSON.stringify(projects, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      renameSync(temporary, file);
    } finally { rmSync(temporary, { force: true }); }
    return projects;
  }

  return {
    list,
    remember(value) {
      const project = projectPath(value);
      const projects = list();
      if (!project || projects[0] === project) return projects;
      const key = pathKey(project);
      return write([project, ...projects.filter(entry => pathKey(entry) !== key)].slice(0, limit));
    },
    clear() { return write([]); },
  };
}

module.exports = { createRecentProjects };
