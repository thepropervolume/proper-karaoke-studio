/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { completionShells, renderShellCompletion } from '@thepropervolume/karaoke-core/shell-completion';

const fileCandidate = '__tpv_complete_file__';
const emptyWord = '__tpv_completion_empty__';
const modes = ['text', 'json'];
const optionPattern = /--([a-z][a-z0-9-]*)(?:\s+<([^>]+)>)?/g;
const pathType = /(?:^|-)(?:file|directory|dir|exe|executable)(?:$|[.-])|^(?:audio|image-or-video)(?:$|\.)|\.(?:json|tpvkit)$/;

function parameter(syntax) {
  const commaSeparated = syntax.endsWith(',...');
  const parts = syntax.replace(/,?\.{3}$/, '').split('|');
  if (parts.every(part => pathType.test(part))) return { file: true };
  if (parts.length > 1) return { choices: parts, commaSeparated };
  return {};
}

function commandGrammar(commands) {
  return Object.fromEntries(Object.entries(commands).map(([command, syntax]) => {
    const options = Object.fromEntries(Array.from(syntax.matchAll(optionPattern), ([, name, value]) =>
      [name, value ? { type: 'string', ...parameter(value) } : { type: 'boolean' }]));
    const positionals = Array.from(syntax.replace(optionPattern, '').matchAll(/<([^>]+)>/g), ([, value]) =>
      ({ ...parameter(value), repeat: value.endsWith('...') }));
    return [command, { options, positionals }];
  }));
}

function matching(choices, prefix) {
  return choices.filter(choice => choice.startsWith(prefix));
}

function parameterCandidates(definition, prefix, attachedTo = '') {
  if (definition?.file) return [fileCandidate];
  const separator = definition?.commaSeparated ? prefix.lastIndexOf(',') : -1;
  const selected = prefix.slice(0, separator + 1);
  const used = new Set(selected.split(','));
  const choices = (definition?.choices ?? []).filter(choice => !used.has(choice));
  return matching(choices, prefix.slice(separator + 1)).map(choice => attachedTo + selected + choice);
}

const lookupOption = (token, options) => token.startsWith('--')
  ? options[token.slice(2)] : Object.values(options).find(option => '-' + option.short === token);

export function completionCandidates(words, { commands, globalOptions = {} }) {
  const grammar = commandGrammar(commands);
  const global = {
    ...globalOptions,
    format: { type: 'string', short: 'F', choices: modes, ...globalOptions.format },
    output: { type: 'string', choices: modes, ...globalOptions.output },
    project: { type: 'string', file: true, ...globalOptions.project },
    settings: { type: 'string', file: true, ...globalOptions.settings },
    profile: { type: 'string', file: true, ...globalOptions.profile },
    'project-config': { type: 'string', file: true, ...globalOptions['project-config'] },
  };
  const commandNames = Object.keys(grammar);
  const groups = [...new Set(commandNames.map(command => command.split(' ')[0]))];
  const candidateWord = words.at(-1) ?? '';
  const prefix = candidateWord === emptyWord ? '' : candidateWord;
  const positionals = [];
  const currentCommand = () => positionals[0] === 'completion' && positionals[1] !== 'install'
    ? 'completion' : positionals.slice(0, 2).join(' ');
  const optionsFor = () => ({ ...global, ...grammar[currentCommand()]?.options });
  let pending;
  let positionalOnly = false;

  for (const word of words.slice(0, -1)) {
    if (pending) {
      // Bash exposes an unquoted equals sign as its own word.
      if (word !== '=') pending = undefined;
      continue;
    }
    if (positionalOnly || !word.startsWith('-') || word === '-') {
      positionals.push(word);
      continue;
    }
    if (word === '--') {
      positionalOnly = true;
      continue;
    }
    if (!word.includes('=')) {
      const option = lookupOption(word, optionsFor());
      if (option?.type === 'string') pending = option;
    }
  }

  const options = optionsFor();
  if (pending) return parameterCandidates(pending, prefix === '=' ? '' : prefix);
  const equals = !positionalOnly && /^(-{1,2}[^=]+)=(.*)$/.exec(prefix);
  if (equals) return parameterCandidates(lookupOption(equals[1], options), equals[2], equals[1] + '=');
  if (!positionalOnly && prefix.startsWith('-')) {
    return matching(Object.entries(options).flatMap(([name, option]) =>
      option.short ? ['--' + name, '-' + option.short] : ['--' + name]), prefix);
  }
  if (positionals.length === 0) return matching(groups, prefix);
  if (positionals[0] === 'completion' && Object.hasOwn(grammar, 'completion')) {
    if (positionals.length === 1) return matching(['install', ...completionShells], prefix);
    if (positionals.length === 2 && ['install', 'generate'].includes(positionals[1])) return matching(completionShells, prefix);
    return [];
  }
  if (positionals.length === 1) {
    return matching(commandNames.filter(command => command.startsWith(positionals[0] + ' '))
      .map(command => command.split(' ')[1]), prefix);
  }
  const parameters = grammar[positionals.slice(0, 2).join(' ')]?.positionals ?? [];
  return parameterCandidates(parameters[positionals.length - 2] ?? (parameters.at(-1)?.repeat ? parameters.at(-1) : undefined), prefix);
}

export function shellCompletionResponse(words, grammar) {
  const last = words.at(-1);
  const prefix = last?.startsWith('@cursor=') ? last.slice('@cursor='.length) : last ?? '';
  const candidates = completionCandidates(last === undefined ? [''] : [...words.slice(0, -1), prefix], grammar);
  if (candidates.includes(fileCandidate)) {
    const assignment = /^(-{1,2}[a-zA-Z][a-zA-Z0-9-]*=)/.exec(prefix)?.[0];
    return '@file' + (assignment ? '=' + assignment : '') + '\n';
  }
  return candidates.length ? candidates.join('\n') + '\n' : '';
}

export const generateCompletion = renderShellCompletion;
