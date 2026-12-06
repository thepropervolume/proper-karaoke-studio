/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { completionCandidates, generateCompletion, shellCompletionResponse } from '../src/cli/completion.mjs';

const grammar = {
  commandName: 'karastudio-cli',
  aliases: ['tpv-karastudio', 'tpv-karaoke-studio'],
  globalOptions: {
    help: { type: 'boolean', short: 'h' },
    format: { type: 'string', short: 'F' },
  },
  commands: {
    'lyrics align': ' [--audio <file>] [--engine <whisperx|qwen>] [--output <file.lrc|file.srt|file.json>]',
    'lyrics import': ' <file>',
    'export lyrics': ' <json|lrc|srt|cdg> --output <file>',
    'export video': ' --output <file> [--resolution <720p|1080p|4k>]',
    'project info': '',
    'stems add': ' <audio...> [--role <role>]',
    completion: ' [<bash|zsh|fish|powershell>]',
    'completion install': ' [<bash|zsh|fish|powershell>] [--profile-file <file>]',
  },
};

const candidates = (...words: string[]) => completionCandidates(words, grammar);
const file = '__tpv_complete_file__';

test('completion finds groups and actions after global flags and arbitrary path values', () => {
  assert.deepEqual(candidates(''), ['lyrics', 'export', 'project', 'stems', 'completion']);
  assert.deepEqual(candidates('__tpv_completion_empty__'), candidates(''));
  assert.deepEqual(candidates('--project', 'a project.tpv.json', 'ly'), ['lyrics']);
  assert.deepEqual(candidates('--project=a project.tpv.json', 'lyrics', ''), ['align', 'import']);
  assert.deepEqual(candidates('-F', 'text', 'lyrics', 'a'), ['align']);
  assert.deepEqual(candidates('--bad', 'lyrics', 'x'), []);
});

test('completion uses action-specific flags and enums alongside global switches', () => {
  assert.deepEqual(candidates('lyrics', 'align', '--en'), ['--engine']);
  assert.deepEqual(candidates('lyrics', 'import', '--en'), []);
  assert.ok(candidates('lyrics', 'align', '-').includes('-h'));
  assert.deepEqual(candidates('export', 'lyrics', 's'), ['srt']);
  assert.deepEqual(candidates('export', 'video', '--resolution', ''), ['720p', '1080p', '4k']);
  assert.deepEqual(candidates('lyrics', 'align', '--engine=q'), ['--engine=qwen']);
  assert.deepEqual(candidates('lyrics', 'align', '--engine', '=', 'q'), ['qwen']);
  assert.deepEqual(candidates('lyrics', 'align', '--engine', '='), ['whisperx', 'qwen']);
  assert.deepEqual(candidates('project', 'info', '--output', 'j'), ['json']);
  assert.deepEqual(candidates('export', 'video', '--output', 'j'), [file]);
});

test('completion delegates paths to the shell and respects the end of options', () => {
  assert.deepEqual(candidates('--project=folder of files'), [file]);
  assert.deepEqual(candidates('lyrics', 'align', '--output', ''), [file]);
  assert.deepEqual(candidates('lyrics', 'import', '--', '--file.txt'), [file]);
  assert.deepEqual(candidates('stems', 'add', 'one.wav', ''), [file]);
  assert.deepEqual(candidates('stems', 'add', 'one.wav', '--role', 'instrumental', ''), [file]);
  assert.deepEqual(candidates('project', 'info', '--', '--json'), []);
});

test('completion registers every launcher name and passes arguments without shell evaluation', () => {
  for (const shell of ['bash', 'zsh', 'fish', 'powershell']) {
    const source = generateCompletion(shell, grammar);
    assert.match(source, /karastudio-cli/);
    assert.match(source, /tpv-karastudio/);
    assert.match(source, /tpv-karaoke-studio/);
    assert.match(source, /__complete/);
    assert.match(source, /@cursor=/);
    assert.ok(source.endsWith('\n'));
  }
  assert.throws(() => generateCompletion('unknown', grammar), { exitCode: 2 });
  assert.throws(() => generateCompletion('powershell', { commandName: "name'; throw 'injected" }), TypeError);
});

test('shared shell adapters receive Booth-compatible replies while old scripts still work', () => {
  assert.equal(shellCompletionResponse(['completion', '@cursor='], grammar), 'install\nbash\nzsh\nfish\npowershell\n');
  assert.equal(shellCompletionResponse(['completion', 'install', '@cursor=p'], grammar), 'powershell\n');
  assert.equal(shellCompletionResponse(['lyrics', 'import', '@cursor='], grammar), '@file\n');
  assert.equal(shellCompletionResponse(['@cursor=--project=Songs'], grammar), '@file=--project=\n');
  assert.deepEqual(candidates('lyrics', 'import', '__tpv_completion_empty__'), [file]);
});
