import { existsSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isReadOnlySegment } from './tool-policy.js';

/**
 * "Auto" agent access: between "Ask first" and "Full access". A tool call runs without a prompt only when every
 * command in it is one this file can read and knows to be safe:
 *
 * - reading files and folders, and plain text tools (jq, grep, head, ffprobe, …);
 * - requests to this run's gateway (the shell relay): a GET (catalog, prices, balance) always, and a request that
 *   sends a body (and can spend) only when the user's message for this run said yes;
 * - saving, copying, moving and deleting files inside the chat's workspace (and the system temp folder), never in
 *   `.git`, never through `..`.
 *
 * Anything else, and anything this file cannot parse (functions, `case`, subshells, heredocs, backticks), falls
 * back to the normal prompt. Failing closed is the point: a refusal only means the user is asked, as today.
 */

export type AutoModeContext = {
  /** The chat's workspace (for Studio, the film's own folder). */
  workspace: string;
  /** This run's gateway relay, `http://127.0.0.1:<port>`; null when the run has none. */
  gatewayUrl: string | null;
  /** The user's message for this run said yes, so a request that can spend may go ahead. */
  spendApproved: boolean;
  /** The environment the shell starts with (process env plus the gateway variables). */
  env: Record<string, string | undefined>;
  /** Folders besides the workspace that Auto may write to. Default: the system temp folder. */
  tempDirs?: string[];
};

export type AutoModeDecision =
  | { allowed: true; spends: boolean }
  | { allowed: false; reason: string };

class Refusal extends Error {}

function refuse(reason: string): never {
  throw new Refusal(reason);
}

/** "Auto asks because it uses a heredoc, which Auto can't check line by line." */
function cant(what: string): string {
  return `it uses ${what}, which Auto can't check line by line`;
}

function hostOf(url: string | null): string {
  if (!url) return 'an address Auto can\'t check';
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/** A yes to a quote or plan: "Yes, make it for $0.98.", "ok go", "sure". Checked on the first and last line. */
const YES = /^(?:yes|yep|yeah|yup|ok|okay|sure|go|go ahead|do it|make it|approved?|confirm(?:ed)?|sounds good|let'?s (?:do it|go)|please do|please go ahead)\b/i;

export function saidYes(message: string): boolean {
  const lines = message
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[^\p{L}\p{N}]+/u, ''))
    .filter(Boolean);
  if (lines.length === 0) return false;
  return YES.test(lines[0]!) || YES.test(lines[lines.length - 1]!);
}

// ---------------------------------------------------------------------------
// Lexer: words (with quoting, variables and command substitutions kept apart) and operators.
// ---------------------------------------------------------------------------

type Part =
  | { t: 'lit'; s: string; q: boolean }
  | { t: 'var'; name: string; q: boolean; op?: string; arg?: Word }
  | { t: 'sub'; script: string; q: boolean }
  | { t: 'psub'; script: string }
  | { t: 'unknown' };

type Word = { parts: Part[]; assign?: string; glob: boolean; brace: boolean; raw: string };

type Token =
  | { k: 'w'; w: Word; start: number; end: number }
  | { k: 'op'; op: string; start: number; end: number };

const META = new Set([' ', '\t', '\n', '\r', '|', '&', ';', '<', '>', '(', ')']);
const OPERATORS = ['&>>', '<<<', '&&', '||', ';;', '|&', '<<', '&>', '>>', '>&', '<&', '>|', '<>', '<(', '>(', '|', '&', ';', '<', '>', '(', ')'];

function skipQuoted(src: string, i: number): number {
  // src[i] is a quote; returns the index after its closing quote.
  const quote = src[i];
  let j = i + 1;
  while (j < src.length && src[j] !== quote) {
    if (quote === '"' && src[j] === '\\') j += 1;
    j += 1;
  }
  if (j >= src.length) refuse('a quote isn\'t closed');
  return j + 1;
}

/** Index of the `close` that matches the opener at `open`, skipping quotes and nested pairs. */
function matchClose(src: string, open: number, openCh: string, closeCh: string): number {
  let depth = 0;
  let j = open;
  while (j < src.length) {
    const c = src[j];
    if (c === '\\') { j += 2; continue; }
    if (c === "'" || c === '"') { j = skipQuoted(src, j); continue; }
    if (c === openCh) depth += 1;
    else if (c === closeCh) {
      depth -= 1;
      if (depth === 0) return j;
    }
    j += 1;
  }
  return refuse('a bracket isn\'t closed');
}

function parseDollar(src: string, i: number, quoted: boolean): { part: Part; end: number } {
  const next = src[i + 1];
  if (src.startsWith('$((', i)) {
    const end = matchClose(src, i + 1, '(', ')');
    if (/\$\(|`/.test(src.slice(i + 3, end))) refuse(cant('a command inside arithmetic'));
    return { part: { t: 'unknown' }, end: end + 1 };
  }
  if (next === '(') {
    const end = matchClose(src, i + 1, '(', ')');
    return { part: { t: 'sub', script: src.slice(i + 2, end), q: quoted }, end: end + 1 };
  }
  if (next === '{') {
    const end = matchClose(src, i + 1, '{', '}');
    const inner = src.slice(i + 2, end);
    const simple = /^([A-Za-z_][A-Za-z0-9_]*)(?:(:?[-=?+])([\s\S]*))?$/.exec(inner);
    if (simple) {
      const [, name, op, rest] = simple;
      const arg = op ? lexWord(rest ?? '', 0, true).word : undefined;
      return { part: { t: 'var', name: name!, q: quoted, ...(op ? { op } : {}), ...(arg ? { arg } : {}) }, end: end + 1 };
    }
    if (/\$\(|`|\$\{/.test(inner)) refuse(cant('a command inside a variable'));
    return { part: { t: 'unknown' }, end: end + 1 };
  }
  if (next === "'") {
    let j = i + 2;
    let text = '';
    while (j < src.length && src[j] !== "'") {
      if (src[j] === '\\') { text += src[j + 1] ?? ''; j += 2; continue; }
      text += src[j];
      j += 1;
    }
    if (j >= src.length) refuse('a quote isn\'t closed');
    return { part: { t: 'lit', s: text, q: true }, end: j + 1 };
  }
  if (next === '"') return { part: { t: 'lit', s: '', q: true }, end: i + 1 };
  if (next && /[A-Za-z_]/.test(next)) {
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i + 1))![0];
    return { part: { t: 'var', name, q: quoted }, end: i + 1 + name.length };
  }
  if (next && /[0-9@*#?$!-]/.test(next)) return { part: { t: 'unknown' }, end: i + 2 };
  return { part: { t: 'lit', s: '$', q: quoted }, end: i + 1 };
}

/** One word from `i`. `inline` reads the rest of the string as one word (a `${x:-default}` default). */
function lexWord(src: string, i: number, inline = false): { word: Word; end: number } {
  const start = i;
  const parts: Part[] = [];
  let glob = false;
  let brace = false;
  let assign: string | undefined;
  let lit = '';
  const flush = () => {
    if (lit) parts.push({ t: 'lit', s: lit, q: false });
    lit = '';
  };
  if (!inline) {
    const m = /^[A-Za-z_][A-Za-z0-9_]*\+?=/.exec(src.slice(i));
    if (m) {
      assign = m[0].replace(/\+?=$/, '');
      i += m[0].length;
    }
  }
  if (src[i] === '~') {
    if (/^~[A-Za-z]/.test(src.slice(i))) refuse('it reaches into another user\'s home folder');
    parts.push({ t: 'var', name: 'HOME', q: true });
    i += 1;
  }
  while (i < src.length && (inline || !META.has(src[i]!))) {
    const c = src[i]!;
    if (c === '\\') {
      if (src[i + 1] === '\n') { i += 2; continue; }
      flush();
      parts.push({ t: 'lit', s: src[i + 1] ?? '', q: true });
      i += 2;
      continue;
    }
    if (c === "'") {
      flush();
      const end = skipQuoted(src, i);
      parts.push({ t: 'lit', s: src.slice(i + 1, end - 1), q: true });
      i = end;
      continue;
    }
    if (c === '"') {
      flush();
      let j = i + 1;
      let text = '';
      while (j < src.length && src[j] !== '"') {
        const d = src[j]!;
        if (d === '\\' && j + 1 < src.length && '$`"\\\n'.includes(src[j + 1]!)) {
          if (src[j + 1] !== '\n') text += src[j + 1];
          j += 2;
          continue;
        }
        if (d === '`') refuse(cant('backticks'));
        if (d === '$') {
          if (text) parts.push({ t: 'lit', s: text, q: true });
          text = '';
          const { part, end } = parseDollar(src, j, true);
          parts.push(part);
          j = end;
          continue;
        }
        text += d;
        j += 1;
      }
      if (j >= src.length) refuse('a quote isn\'t closed');
      if (text) parts.push({ t: 'lit', s: text, q: true });
      i = j + 1;
      continue;
    }
    if (c === '$') {
      flush();
      const { part, end } = parseDollar(src, i, false);
      parts.push(part);
      i = end;
      continue;
    }
    if (c === '`') refuse(cant('backticks'));
    if (c === '*' || c === '?' || c === '[') glob = true;
    if (c === '{') brace = true;
    lit += c;
    i += 1;
  }
  flush();
  return { word: { parts, glob, brace, raw: src.slice(start, i), ...(assign ? { assign } : {}) }, end: i };
}

function lex(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '\\' && src[i + 1] === '\n') { i += 2; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i += 1; continue; }
    if (c === '\n') { tokens.push({ k: 'op', op: ';', start: i, end: i + 1 }); i += 1; continue; }
    if (c === '#') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    const op = OPERATORS.find((candidate) => src.startsWith(candidate, i));
    if (op === '<<') refuse(cant('a heredoc'));
    if (op === '>(') refuse(cant('a process substitution that writes'));
    if (op === '<(') {
      const end = matchClose(src, i + 1, '(', ')');
      tokens.push({ k: 'w', w: { parts: [{ t: 'psub', script: src.slice(i + 2, end) }], glob: false, brace: false, raw: src.slice(i, end + 1) }, start: i, end: end + 1 });
      i = end + 1;
      continue;
    }
    if (op) {
      tokens.push({ k: 'op', op, start: i, end: i + op.length });
      i += op.length;
      continue;
    }
    const { word, end } = lexWord(src, i);
    tokens.push({ k: 'w', w: word, start: i, end });
    i = end;
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Parser: simple commands with their redirects, split on ; && || | and newlines.
// ---------------------------------------------------------------------------

type Redirect = { op: string; target: Word };
type Statement = { words: Word[]; redirects: Redirect[]; test: boolean };

const REDIRECTS = new Set(['<', '>', '>>', '>|', '&>', '&>>', '<>', '>&', '<&', '<<<']);

function literal(word: Word | undefined): string | null {
  if (!word) return null;
  let text = '';
  for (const part of word.parts) {
    if (part.t !== 'lit') return null;
    text += part.s;
  }
  return text;
}

function parse(tokens: Token[]): Statement[] {
  const statements: Statement[] = [];
  let current: Statement = { words: [], redirects: [], test: false };
  const end = () => {
    if (current.words.length || current.redirects.length) statements.push(current);
    current = { words: [], redirects: [], test: false };
  };
  for (let k = 0; k < tokens.length; k += 1) {
    const token = tokens[k]!;
    if (token.k === 'w') {
      if (current.words.length === 0 && literal(token.w) === '[[') {
        current.test = true;
        current.words.push(token.w);
        k += 1;
        while (k < tokens.length) {
          const inner = tokens[k]!;
          if (inner.k === 'w') {
            current.words.push(inner.w);
            if (literal(inner.w) === ']]') break;
          }
          k += 1;
        }
        if (k >= tokens.length) refuse('a test isn\'t closed');
        continue;
      }
      current.words.push(token.w);
      continue;
    }
    if (token.op === ';' || token.op === '&&' || token.op === '||' || token.op === '|' || token.op === '|&') {
      end();
      continue;
    }
    if (REDIRECTS.has(token.op)) {
      // `2>file`: the 2 is the descriptor, not a word of the command.
      const previous = tokens[k - 1];
      if (previous?.k === 'w' && previous.end === token.start && /^\d+$/.test(literal(previous.w) ?? '')) current.words.pop();
      const target = tokens[k + 1];
      if (target?.k !== 'w') refuse(cant('a redirect without a target'));
      current.redirects.push({ op: token.op, target: target.w });
      k += 1;
      continue;
    }
    if (token.op === '&') refuse('it starts a command in the background');
    refuse(cant(token.op === '(' || token.op === ')' ? 'a subshell or function' : `"${token.op}"`));
  }
  end();
  return statements;
}

// ---------------------------------------------------------------------------
// Checker
// ---------------------------------------------------------------------------

type State = { cwd: string; vars: Map<string, string | null>; spends: boolean };

const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{']);
const CLOSERS = new Set(['fi', 'done', '}']);
const REFUSED_KEYWORDS = new Set(['case', 'esac', 'select', 'function', 'coproc', 'time']);

/** Commands that only read or print: their arguments can't make them write or run anything else. */
const READERS = new Set([
  'pwd', 'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'egrep', 'fgrep', 'echo', 'printf', 'which', 'whereis', 'type',
  'jq', 'stat', 'file', 'du', 'cut', 'tr', 'basename', 'dirname', 'realpath', 'readlink', 'true', 'false', 'test',
  '[', ':', 'date', 'seq', 'od', 'hexdump', 'shasum', 'sha256sum', 'sha1sum', 'md5', 'md5sum', 'cksum', 'sleep',
  'diff', 'cmp', 'comm', 'paste', 'column', 'nl', 'rev', 'fold', 'expr', 'wait', 'shift', 'exit', 'return', 'break',
  'continue',
]);

class Checker {
  private readonly roots: string[];
  private readonly writeRoots: string[];

  constructor(private readonly ctx: AutoModeContext) {
    const workspace = realish(path.resolve(ctx.workspace));
    const temps = (ctx.tempDirs ?? defaultTempDirs()).map((dir) => realish(path.resolve(dir)));
    this.roots = [workspace];
    this.writeRoots = [workspace, ...temps];
  }

  script(src: string, state: State): void {
    for (const statement of parse(lex(src))) this.statement(statement, state);
  }

  /** A command substitution: checked like a script of its own; its value is known only for `mktemp`. */
  private substitution(script: string, state: State): string | null {
    const inner: State = { cwd: state.cwd, vars: new Map(state.vars), spends: false };
    this.script(script, inner);
    if (inner.spends) state.spends = true;
    const m = /^\s*mktemp((?:\s+-[dqu]+)*)\s*$/.exec(script);
    if (!m) return null;
    return path.join(this.writeRoots[1] ?? os.tmpdir(), m[1]?.includes('d') ? 'auto-mktemp-dir' : 'auto-mktemp');
  }

  private lookup(name: string, state: State): { set: boolean; value: string | null } {
    if (state.vars.has(name)) return { set: true, value: state.vars.get(name)! };
    const value = this.ctx.env[name];
    return value === undefined ? { set: false, value: '' } : { set: true, value };
  }

  /** The word's value after expansion, or null when it can't be known (or could split into several words). */
  value(word: Word, state: State, assignment = false): string | null {
    let text = '';
    let known = true;
    for (const part of word.parts) {
      if (part.t === 'lit') { text += part.s; continue; }
      if (part.t === 'unknown') { known = false; continue; }
      if (part.t === 'psub') { this.substitution(part.script, state); known = false; continue; }
      let v: string | null;
      if (part.t === 'sub') {
        v = this.substitution(part.script, state);
      } else {
        const { set, value } = this.lookup(part.name, state);
        const arg = part.arg ? this.value(part.arg, state, true) : '';
        switch (part.op) {
          case undefined: v = value; break;
          case ':-': case ':=': v = value === null ? null : value === '' ? arg : value; break;
          case '-': case '=': v = set ? value : arg; break;
          case ':+': v = value === null ? null : value === '' ? '' : arg; break;
          case '+': v = set ? arg : ''; break;
          default: v = value;
        }
        if (part.op === ':=' || part.op === '=') state.vars.set(part.name, v);
      }
      if (v === null) { known = false; continue; }
      if (!part.q && !assignment && /[\s*?[\]{}]/.test(v)) { known = false; continue; }
      text += v;
    }
    return known ? text : null;
  }

  private isGateway(url: string | null): boolean {
    if (!url || !this.ctx.gatewayUrl || !/^https?:\/\//i.test(url)) return false;
    try {
      return new URL(url).origin === new URL(this.ctx.gatewayUrl).origin;
    } catch {
      return false;
    }
  }

  /** May Auto write (or remove) this path? Inside the workspace or the temp folder, never in .git or through `..`. */
  writable(value: string | null, state: State, word?: Word, roots = this.writeRoots): boolean {
    if (value === null || value === '') return false;
    if (word?.brace) return false;
    if (value === '-' || value === '/dev/null' || value === '/dev/stdout' || value === '/dev/stderr') return true;
    if (value.startsWith('~')) return false;
    if (!path.isAbsolute(value) && /^[A-Za-z][\w+.-]*:/.test(value)) return false;
    const segments = value.split(/[\\/]+/);
    if (segments.includes('..') || segments.includes('.git')) return false;
    const target = realish(path.isAbsolute(value) ? path.normalize(value) : path.resolve(state.cwd, value));
    return roots.some((root) => target === root || target.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
  }

  private statement(statement: Statement, state: State): void {
    for (const redirect of statement.redirects) {
      const target = this.value(redirect.target, state);
      if (redirect.op === '<' || redirect.op === '<<<') continue;
      if ((redirect.op === '>&' || redirect.op === '<&') && /^(?:\d+-?|-)$/.test(target ?? '')) continue;
      if (!this.writable(target, state, redirect.target)) refuse(`it saves to ${target ?? 'a file Auto can\'t check'}, outside this project`);
    }
    let words = statement.words;
    if (statement.test) {
      for (const word of words) this.value(word, state);
      return;
    }
    while (words.length && KEYWORDS.has(literal(words[0]) ?? '')) words = words.slice(1);
    if (words.length === 0) return;
    const first = literal(words[0]);
    if (first !== null && CLOSERS.has(first) && words.length === 1) return;
    if (first !== null && REFUSED_KEYWORDS.has(first)) refuse(cant(`"${first}"`));
    if (first === 'for' && !words[0]!.assign) {
      const name = literal(words[1]);
      if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) refuse(cant('a loop like this'));
      if (words.length > 2 && literal(words[2]) !== 'in') refuse(cant('a loop like this'));
      for (const word of words.slice(3)) this.value(word, state);
      state.vars.set(name, null);
      return;
    }
    const assignments: Array<[string, string | null]> = [];
    let k = 0;
    while (k < words.length && words[k]!.assign) {
      assignments.push([words[k]!.assign!, this.value(words[k]!, state, true)]);
      k += 1;
    }
    if (k === words.length) {
      for (const [name, value] of assignments) state.vars.set(name, value);
      return;
    }
    const command = words[k]!;
    const name = literal(command);
    if (!name || name.includes('/') || (command.glob && name !== '[')) refuse('it runs a program Auto can\'t name');
    this.command(name, words.slice(k + 1), state);
  }

  private command(name: string, args: Word[], state: State): void {
    const values = args.map((arg) => this.value(arg, state));
    const allKnown = () => {
      if (values.some((v) => v === null)) refuse(`${name} gets a value Auto can't check`);
    };
    const positional = (valueOptions: Set<string> = new Set()) => {
      const out: Array<{ value: string | null; word: Word }> = [];
      const options: Array<{ flag: string; value: string | null; word?: Word }> = [];
      let rest = false;
      for (let k = 0; k < args.length; k += 1) {
        const v = values[k]!;
        if (!rest && v === '--') { rest = true; continue; }
        if (!rest && v !== null && v.startsWith('-') && v !== '-') {
          if (valueOptions.has(v)) {
            options.push({ flag: v, value: values[k + 1] ?? null, ...(args[k + 1] ? { word: args[k + 1]! } : {}) });
            k += 1;
          } else {
            options.push({ flag: v, value: null });
          }
          continue;
        }
        out.push({ value: v, word: args[k]! });
      }
      return { files: out, options };
    };
    const mustWrite = (value: string | null, word: Word | undefined, roots?: string[]) => {
      if (!this.writable(value, state, word, roots)) refuse(`${name} saves to ${value ?? 'a path Auto can\'t check'}, outside this project`);
    };

    if (name === 'printf') {
      for (let k = 0; k < values.length; k += 1) if (values[k] === '-v') state.vars.set(values[k + 1] ?? '', null);
      return;
    }
    if (READERS.has(name)) return;
    switch (name) {
      case 'command':
        if (!/^-[vV]$/.test(values[0] ?? '')) refuse('it runs another program through command');
        return;
      case 'cd': {
        if (args.length !== 1) refuse('cd needs one folder');
        const target = values[0] ?? null;
        mustWrite(target, args[0], this.roots);
        state.cwd = path.resolve(state.cwd, target!);
        return;
      }
      case 'export':
        for (let k = 0; k < args.length; k += 1) {
          const assign = args[k]!.assign;
          if (assign) state.vars.set(assign, this.value(args[k]!, state, true));
          else if (!/^-?[A-Za-z_][A-Za-z0-9_]*$/.test(values[k] ?? '')) refuse(cant('this export'));
        }
        return;
      case 'unset':
        for (const v of values) if (v) state.vars.set(v, '');
        return;
      case 'read':
        for (const v of values) if (v && /^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) state.vars.set(v, null);
        return;
      case 'set':
        for (const v of values) if (!v || !/^(?:[-+][A-Za-z]+|pipefail|errexit|nounset|xtrace)$/.test(v)) refuse(cant('set with arguments'));
        return;
      case 'rg':
        if (values.some((v) => v === null || /^--pre/.test(v))) refuse('rg runs a preprocessor');
        return;
      case 'find': case 'sed': case 'awk': {
        allKnown();
        const text = [name, ...args.map((arg) => arg.raw)].join(' ').toLowerCase();
        if (!isReadOnlySegment(text)) refuse(`this ${name} can change files or run commands`);
        return;
      }
      case 'sort': {
        if (values.some((v) => v === null || /^--compress-program/.test(v) || (/^-[^-]*o/.test(v) && v !== '-o'))) refuse('sort gets an option Auto can\'t check');
        const { options } = positional(new Set(['-o', '--output', '-k', '-t', '-S', '-T']));
        for (const option of options) if (option.flag === '-o' || option.flag === '--output') mustWrite(option.value, option.word);
        if (values.some((v) => v?.startsWith('--output='))) refuse('sort --output= always asks');
        return;
      }
      case 'uniq': {
        const { files } = positional(new Set(['-f', '-s', '-w']));
        if (files.length > 1) mustWrite(files[1]!.value, files[1]!.word);
        return;
      }
      case 'base64': {
        const { options } = positional(new Set(['-o', '--output', '-i', '--input', '-b', '--break', '-w', '--wrap']));
        for (const option of options) if (option.flag === '-o' || option.flag === '--output') mustWrite(option.value, option.word);
        if (values.some((v) => v === null || v.startsWith('--output=') || (/^-[^-]*o/.test(v) && v !== '-o'))) refuse('base64 gets an option Auto can\'t check');
        return;
      }
      case 'xxd': {
        const { files } = positional(new Set(['-c', '-g', '-l', '-s', '-o']));
        if (files.length > 1 || values.some((v) => v === null)) refuse('xxd writes a file');
        return;
      }
      case 'mktemp':
        allKnown();
        for (const v of values) {
          if (/^-[dqu]+$/.test(v!)) continue;
          if (v!.startsWith('-')) refuse('mktemp gets options Auto can\'t check');
          mustWrite(v!.replace(/X+$/, 'x'), undefined);
        }
        return;
      case 'rm':
        allKnown();
        if (values.length === 0 || args.some((arg) => arg.glob || arg.brace) || values.some((v) => v!.startsWith('-'))) refuse('rm with options or a pattern always asks');
        for (let k = 0; k < args.length; k += 1) mustWrite(values[k]!, args[k], this.roots);
        return;
      case 'tee': case 'mkdir': case 'touch': case 'mv': case 'cp': {
        allKnown();
        const { files, options } = flags(name, args, values);
        const target = options.find((option) => option.flag === '-t');
        if (name === 'cp') {
          if (target) mustWrite(target.value, target.word);
          else if (files.length < 2) refuse('cp has no destination');
          else mustWrite(files[files.length - 1]!.value, files[files.length - 1]!.word);
          return;
        }
        if (name === 'mv') {
          if (target) mustWrite(target.value, target.word);
          else if (files.length < 2) refuse('mv has no destination');
        } else if (files.length === 0 && name !== 'tee') {
          refuse(`${name} has nothing to change`);
        }
        for (const file of files) mustWrite(file.value, file.word);
        return;
      }
      case 'ffprobe':
        allKnown();
        if (values.some((v) => /:\/\//.test(v!) && !this.isGateway(v))) refuse('ffprobe reads from another website');
        return;
      case 'ffmpeg':
        this.ffmpeg(args, values, state);
        return;
      case 'curl':
        this.curl(args, values, state);
        return;
      default:
        refuse(`${name} isn't one of the programs Auto runs on its own`);
    }
  }

  private ffmpeg(args: Word[], values: Array<string | null>, state: State): void {
    const noValue = new Set(['-y', '-n', '-an', '-vn', '-sn', '-dn', '-shortest', '-hide_banner', '-nostdin', '-nostats', '-stats', '-re', '-copyts', '-accurate_seek', '-noaccurate_seek', '-benchmark', '-ignore_unknown']);
    const refused = new Set(['-report', '-vstats', '-vstats_file', '-passlogfile', '-filter_script', '-filter_complex_script', '-dump_attachment', '-attach', '-f']);
    for (let k = 0; k < args.length; k += 1) {
      const v = values[k] ?? null;
      if (v === null) refuse('ffmpeg gets a value Auto can\'t check');
      if (v.startsWith('-') && v.length > 1) {
        if (v === '-f' && ['mp4', 'mov', 'mp3', 'wav', 'image2', 'null', 'lavfi', 'm4a', 'adts', 'webm', 'gif', 'mjpeg', 'apng', 'png'].includes(values[k + 1] ?? '')) { k += 1; continue; }
        if (refused.has(v)) refuse(`ffmpeg ${v} always asks`);
        if (noValue.has(v)) continue;
        const option = values[k + 1] ?? null;
        k += 1;
        if (option === null) refuse('ffmpeg gets a value Auto can\'t check');
        if (v === '-i') {
          if (/:\/\//.test(option) && !this.isGateway(option)) refuse('ffmpeg reads from another website');
          continue;
        }
        if (/[\\/~|]/.test(option) && !this.writable(option, state)) refuse(`ffmpeg ${v} points outside this project`);
        continue;
      }
      if (v.includes('|') || !this.writable(v, state, args[k])) refuse(`ffmpeg saves to ${v}, outside this project`);
    }
  }

  private curl(args: Word[], values: Array<string | null>, state: State): void {
    const shortNoValue = new Set(['s', 'S', 'f', 'L', 'i', 'I', 'v', 'N', 'g', '#', 'G']);
    const shortValue: Record<string, string> = { H: 'header', w: 'header', m: 'header', A: 'header', e: 'header', r: 'header', C: 'header', Y: 'header', y: 'header', o: 'out', D: 'out', d: 'data', F: 'data', T: 'data', X: 'method' };
    const longNoValue = new Set(['--silent', '--show-error', '--fail', '--fail-with-body', '--fail-early', '--location', '--include', '--head', '--verbose', '--no-buffer', '--globoff', '--compressed', '--progress-bar', '--no-progress-meter', '--http1.1', '--http2', '--create-dirs', '--get']);
    const longValue: Record<string, string> = {
      '--header': 'header', '--write-out': 'header', '--max-time': 'header', '--connect-timeout': 'header', '--retry': 'header', '--retry-delay': 'header', '--retry-max-time': 'header', '--user-agent': 'header', '--referer': 'header', '--limit-rate': 'header', '--max-filesize': 'header', '--speed-limit': 'header', '--speed-time': 'header', '--expect100-timeout': 'header', '--keepalive-time': 'header', '--range': 'header', '--continue-at': 'header',
      '--output': 'out', '--dump-header': 'out', '--stderr': 'out', '--trace': 'out', '--trace-ascii': 'out',
      '--data': 'data', '--data-raw': 'data', '--data-binary': 'data', '--data-ascii': 'data', '--data-urlencode': 'data', '--json': 'data', '--form': 'data', '--form-string': 'data', '--upload-file': 'data',
      '--request': 'method', '--url': 'url',
    };
    let spends = false;
    let urls = 0;
    const take = (kind: string, value: string | null, word: Word | undefined) => {
      if (kind === 'out' && !this.writable(value, state, word)) refuse(`curl saves to ${value ?? 'a path Auto can\'t check'}, outside this project`);
      if (kind === 'data') spends = true;
      if (kind === 'method') {
        if (value === null) refuse('curl gets a method Auto can\'t check');
        if (!/^(?:GET|HEAD)$/i.test(value)) spends = true;
      }
      if (kind === 'url') {
        if (!this.isGateway(value)) refuse(`it goes to ${hostOf(value)}, not the Antseed gateway`);
        urls += 1;
      }
    };
    for (let k = 0; k < args.length; k += 1) {
      const v = values[k] ?? null;
      if (v !== null && v.startsWith('--')) {
        const eq = v.indexOf('=');
        const flag = eq > 0 ? v.slice(0, eq) : v;
        if (longNoValue.has(flag) && eq < 0) { if (flag === '--get') spends = true; continue; }
        const kind = longValue[flag];
        if (!kind) refuse(`curl ${flag} always asks`);
        if (eq > 0) take(kind, v.slice(eq + 1), undefined);
        else { take(kind, values[k + 1] ?? null, args[k + 1]); k += 1; }
        continue;
      }
      if (v !== null && v.startsWith('-') && v.length > 1) {
        for (let c = 1; c < v.length; c += 1) {
          const ch = v[c]!;
          if (shortNoValue.has(ch)) { if (ch === 'G') spends = true; continue; }
          const kind = shortValue[ch];
          if (!kind) refuse(`curl -${ch} always asks`);
          const glued = v.slice(c + 1);
          if (glued) take(kind, glued, undefined);
          else { take(kind, values[k + 1] ?? null, args[k + 1]); k += 1; }
          break;
        }
        continue;
      }
      take('url', v, args[k]);
    }
    if (urls === 0) refuse('curl has no address');
    if (spends) {
      state.spends = true;
      if (!this.ctx.spendApproved) refuse('it can spend money, and your message didn\'t say yes to a price');
    }
  }
}

/** Options these file commands may take: letters that take no value, and flags that take one. Anything else refuses. */
const FILE_FLAGS: Record<string, { letters: string; withValue: string[] }> = {
  mkdir: { letters: 'pv', withValue: ['-m'] },
  touch: { letters: 'cam', withValue: ['-r', '-t', '-d'] },
  cp: { letters: 'rRpfnva', withValue: ['-t'] },
  mv: { letters: 'fnv', withValue: ['-t'] },
  tee: { letters: 'ai', withValue: [] },
};

function flags(name: string, args: Word[], values: Array<string | null>) {
  const spec = FILE_FLAGS[name]!;
  const files: Array<{ value: string | null; word: Word }> = [];
  const options: Array<{ flag: string; value: string | null; word: Word | undefined }> = [];
  let rest = false;
  for (let k = 0; k < args.length; k += 1) {
    const v = values[k]!;
    if (!rest && v === '--') { rest = true; continue; }
    if (!rest && v.startsWith('-') && v !== '-') {
      if (spec.withValue.includes(v)) {
        options.push({ flag: v, value: values[k + 1] ?? null, word: args[k + 1] });
        k += 1;
        continue;
      }
      if (!/^-[A-Za-z]+$/.test(v) || [...v.slice(1)].some((letter) => !spec.letters.includes(letter))) refuse(`${name} ${v} always asks`);
      options.push({ flag: v, value: null, word: undefined });
      continue;
    }
    files.push({ value: v, word: args[k]! });
  }
  return { files, options };
}

function defaultTempDirs(): string[] {
  const dirs = [os.tmpdir()];
  if (existsSync('/tmp')) dirs.push('/tmp');
  return dirs;
}

/** The real path of `p`, resolving symlinks in the part of it that exists. */
function realish(p: string): string {
  let existing = p;
  const rest: string[] = [];
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) return p;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  try {
    return path.join(realpathSync(existing), ...rest);
  } catch {
    return p;
  }
}

/**
 * Whether Auto runs this tool call without asking. Only `bash`, `write` and `edit` can run without asking; a
 * refusal carries the reason shown on the prompt.
 */
export function autoModeDecision(toolName: string, input: Record<string, unknown>, ctx: AutoModeContext): AutoModeDecision {
  const checker = new Checker(ctx);
  const state: State = { cwd: realish(path.resolve(ctx.workspace)), vars: new Map(), spends: false };
  try {
    if (toolName === 'write' || toolName === 'edit') {
      const target = typeof input.path === 'string' ? input.path : null;
      if (!checker.writable(target, state)) refuse('it changes a file outside this project');
      return { allowed: true, spends: false };
    }
    if (toolName !== 'bash') refuse(toolName === 'web_fetch' ? 'it opens another website' : `${toolName} always asks`);
    const command = typeof input.command === 'string' ? input.command : null;
    if (!command?.trim()) refuse('the command is empty');
    checker.script(command, state);
    return { allowed: true, spends: state.spends };
  } catch (error) {
    if (error instanceof Refusal) return { allowed: false, reason: error.message };
    return { allowed: false, reason: cant('a command like this') };
  }
}
