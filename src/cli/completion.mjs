/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const fileCandidate = '__tpv_complete_file__';
const emptyWord = '__tpv_completion_empty__';
const modes = ['text', 'json'];
const shells = ['bash', 'zsh', 'fish', 'powershell'];
const optionPattern = /--([a-z][a-z0-9-]*)(?:\s+<([^>]+)>)?/g;
const pathType = /(?:^|-)(?:file|directory|dir|exe|executable)(?:$|[.-])|^(?:audio|image-or-video)(?:$|\.)|\.(?:json|tpvkit)$/;

function parameter(syntax) {
  const parts = syntax.replace(/\.{3}$/, '').split('|');
  if (parts.every(part => pathType.test(part))) return { file: true };
  if (parts.length > 1) return { choices: parts };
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
  return matching(definition?.choices ?? [], prefix).map(choice => attachedTo + choice);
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
  };
  const commandNames = Object.keys(grammar);
  const groups = [...new Set(commandNames.map(command => command.split(' ')[0]))];
  const candidateWord = words.at(-1) ?? '';
  const prefix = candidateWord === emptyWord ? '' : candidateWord;
  const positionals = [];
  const optionsFor = () => ({ ...global, ...grammar[positionals.slice(0, 2).join(' ')]?.options });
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
  if (positionals.length === 1) {
    return matching(commandNames.filter(command => command.startsWith(positionals[0] + ' '))
      .map(command => command.split(' ')[1]), prefix);
  }
  const parameters = grammar[positionals.slice(0, 2).join(' ')]?.positionals ?? [];
  return parameterCandidates(parameters[positionals.length - 2] ?? (parameters.at(-1)?.repeat ? parameters.at(-1) : undefined), prefix);
}

const scriptName = '_tpv_karastudio_complete';

function bashCompletion(names) {
  return [
    scriptName + '() {',
    '  local current="${COMP_WORDS[COMP_CWORD]-}" line',
    '  local -a prior=("${COMP_WORDS[@]:1:COMP_CWORD-1}")',
    '  COMPREPLY=()',
    '  while IFS= read -r line; do',
    '    if [[ "$line" == ' + fileCandidate + ' ]]; then',
    '      compopt -o default 2>/dev/null',
    '      return',
    '    fi',
    '    [[ -z "$line" ]] || COMPREPLY+=("$line")',
    '  done < <(command "${COMP_WORDS[0]}" completion candidates -- "${prior[@]}" "${current:-' + emptyWord + '}" 2>/dev/null)',
    '}',
    'complete -F ' + scriptName + ' ' + names.join(' '),
  ].join('\n');
}

function zshCompletion(names) {
  return [
    scriptName + '() {',
    '  local -a prior replies',
    '  local line',
    '  if (( CURRENT > 2 )); then',
    '    prior=("${(@)words[2,CURRENT-1]}")',
    '  fi',
    '  while IFS= read -r line; do',
    '    if [[ "$line" == ' + fileCandidate + ' ]]; then',
    "      compset -P 1 '-*='",
    '      _files',
    '      return',
    '    fi',
    '    [[ -z "$line" ]] || replies+=("$line")',
    '  done < <(command "${words[1]}" completion candidates -- "${prior[@]}" "${PREFIX:-' + emptyWord + '}" 2>/dev/null)',
    '  if (( $#replies )); then',
    '    compadd -- "${replies[@]}"',
    '  fi',
    '}',
    'compdef ' + scriptName + ' ' + names.join(' '),
  ].join('\n');
}

function fishCompletion(names) {
  return [
    'function ' + scriptName,
    '  set -l prior (commandline -xpc 2>/dev/null)',
    '  or set prior (commandline -opc)',
    '  set -l executable $prior[1]',
    '  set -e prior[1]',
    '  set -l current (commandline -ct)',
    '  set -l prefix "$current"',
    '  if test -z "$prefix"',
    '    set prefix ' + emptyWord,
    '  end',
    '  for candidate in (command "$executable" completion candidates -- $prior "$prefix" 2>/dev/null)',
    '    if test "$candidate" = ' + fileCandidate,
    "      if string match -qr -- '^-{1,2}[^=]+=' \"$current\"",
    "        set -l flag (string replace -r -- '^(-{1,2}[^=]+=).*' '$1' \"$current\")",
    "        set -l value (string replace -r -- '^-{1,2}[^=]+=' '' \"$current\")",
    '        for file in (__fish_complete_path "$value")',
    '          printf "%s%s\\n" "$flag" "$file"',
    '        end',
    '      else',
    '        __fish_complete_path "$current"',
    '      end',
    '    else',
    '      printf "%s\\n" "$candidate"',
    '    end',
    '  end',
    'end',
    ...names.map(name => 'complete -c ' + name + ' -f -a \'(' + scriptName + ')\''),
  ].join('\n');
}

function powershellCompletion(names) {
  const executableNames = names.flatMap(name => ['', '.exe', '.cmd'].map(extension => "'" + name + extension + "'"));
  return [
    'Register-ArgumentCompleter -Native -CommandName ' + executableNames.join(', ') + ' -ScriptBlock {',
    '  param($wordToComplete, $commandAst, $cursorPosition)',
    '  $executable = $commandAst.GetCommandName()',
    '  if (-not $executable) { return }',
    '  $prior = @()',
    '  $prefix = $wordToComplete',
    '  $elements = $commandAst.CommandElements',
    '  for ($i = 1; $i -lt $elements.Count; $i++) {',
    '    $element = $elements[$i]',
    '    if ($element.Extent.StartOffset -ge $cursorPosition) { break }',
    '    $literal = $element -is [System.Management.Automation.Language.StringConstantExpressionAst]',
    '    if ($element.Extent.EndOffset -ge $cursorPosition) {',
    '      if ($literal -and $element.Extent.EndOffset -eq $cursorPosition) { $prefix = $element.Value }',
    '      break',
    '    }',
    '    $prior += if ($literal) { $element.Value } else { $element.Extent.Text }',
    '  }',
    "  if (-not $prefix) { $prefix = '" + emptyWord + "' }",
    '  foreach ($candidate in (& $executable completion candidates -- @prior $prefix 2>$null)) {',
    "    if ($candidate -eq '" + fileCandidate + "') {",
    "      if ($prefix -match '^(-{1,2}[^=]+=)(.*)$') {",
    '        $flag = $Matches[1]',
    '        foreach ($file in [System.Management.Automation.CompletionCompleters]::CompleteFilename($Matches[2])) {',
    "          [System.Management.Automation.CompletionResult]::new($flag + $file.CompletionText, $file.ListItemText, $file.ResultType, $file.ToolTip)",
    '        }',
    '      } else {',
    '        [System.Management.Automation.CompletionCompleters]::CompleteFilename($wordToComplete)',
    '      }',
    '    } elseif ($candidate) {',
    "      [System.Management.Automation.CompletionResult]::new($candidate, $candidate, 'ParameterValue', $candidate)",
    '    }',
    '  }',
    '}',
  ].join('\n');
}

export function generateCompletion(shell, { commandName, aliases = [] }) {
  const names = [...new Set([commandName, ...aliases])];
  if (!names.every(name => typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name))) {
    throw new TypeError('Invalid completion command name.');
  }
  const renderers = { bash: bashCompletion, zsh: zshCompletion, fish: fishCompletion, powershell: powershellCompletion };
  if (!Object.hasOwn(renderers, shell)) {
    throw Object.assign(new Error('Choose a shell: ' + shells.join(', ') + '.'), { exitCode: 2 });
  }
  return renderers[shell](names) + '\n';
}
