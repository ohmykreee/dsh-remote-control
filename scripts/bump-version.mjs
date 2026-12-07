#!/usr/bin/env node
/**
 * Bump the package version and keep every configured reference in sync.
 *
 * Version definitions are matched by pattern, never by line number:
 *   package.json
 *   src/dsh/lib/shared/util.ts
 *   src/rust/Cargo.toml
 *   src/rust/Cargo.lock
 *
 * The fixed documents and every Markdown file under docs/dev are scanned:
 *   README.md
 *   docs/README.en.md
 *   INSTALLATION.md
 *   docs/dev/**\/*.md
 *
 * Usage:
 *   pnpm bump
 *   pnpm bump -- --set 1.2.3
 *   pnpm bump -- --set v1.2.3
 *   pnpm bump -- --dry-run
 *   pnpm bump -- --check
 *   pnpm bump -- --yes
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { stdin as input, stdout as output } from 'node:process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

const FIXED_DOC_FILES = ['README.md', 'docs/README.en.md', 'INSTALLATION.md'];
const DEV_DOC_DIR = path.join('docs', 'dev');

let prompt = null;

function usage() {
  console.log(`Usage: node scripts/bump-version.mjs [options]

Bump package.json and every configured version reference.

Options:
  --set <version>  skip the version prompt (1.2.3 or v1.2.3)
  --dry-run        print the planned edits without writing
  --yes, -y        skip the confirmation prompt
  --check          check version sync and document scans; write nothing
  --help, -h       show this help

Examples:
  pnpm bump
  pnpm bump -- --set v1.2.3 --dry-run
  pnpm bump -- --check`);
}

function parseOptions(argv) {
  const options = { set: null, check: false, dryRun: false, yes: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--check') options.check = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--yes' || arg === '-y') options.yes = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--set') {
      options.set = argv[++i];
      if (!options.set) throw new Error('--set requires a version');
    } else if (arg.startsWith('--set=')) {
      options.set = arg.slice('--set='.length);
      if (!options.set) throw new Error('--set requires a version');
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (options.check && (options.set || options.dryRun || options.yes)) {
    throw new Error('--check cannot be combined with --set, --dry-run or --yes');
  }
  return options;
}

function readText(relative) {
  try {
    return readFileSync(path.join(root, relative), 'utf8');
  } catch (error) {
    throw new Error(`cannot read ${relative}: ${error.message}`);
  }
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function withGlobal(pattern) {
  return new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
}

function parseVersion(value, source = 'version') {
  const raw = String(value ?? '').trim().replace(/^v/i, '');
  const match = SEMVER.exec(raw);
  if (!match) throw new Error(`${source} is not a valid semver: ${JSON.stringify(value)}`);
  return {
    raw,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || null,
    build: match[5] || null,
  };
}

function compareVersions(left, right) {
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1;
  }
  if (!left.prerelease && !right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  const a = left.prerelease.split('.');
  const b = right.prerelease.split('.');
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    const aNumeric = /^\d+$/.test(a[i]);
    const bNumeric = /^\d+$/.test(b[i]);
    if (aNumeric && bNumeric) {
      const difference = Number(a[i]) - Number(b[i]);
      if (difference !== 0) return difference < 0 ? -1 : 1;
    } else if (aNumeric) {
      return -1;
    } else if (bNumeric) {
      return 1;
    } else if (a[i] !== b[i]) {
      return a[i] < b[i] ? -1 : 1;
    }
  }
  return 0;
}

function versionPattern(version) {
  const escaped = escapeRegExp(version);
  return new RegExp(
    `(?<![\\w.])v?${escaped}(?![\\w])(?!\\.[0-9])(?!-[0-9A-Za-z])(?!\\+[0-9A-Za-z])`,
    'g',
  );
}

function countVersionOccurrences(text, version) {
  return [...text.matchAll(versionPattern(version))].length;
}

function replaceOnce(text, pattern, label, replacement) {
  const matches = [...text.matchAll(withGlobal(pattern))];
  if (matches.length !== 1) {
    throw new Error(`${label}: expected exactly one version definition, found ${matches.length}`);
  }
  const match = matches[0];
  return text.slice(0, match.index) + replacement(match) + text.slice(match.index + match[0].length);
}

function findTomlSection(text, name) {
  const header = new RegExp(`^[ \\t]*\\[${escapeRegExp(name)}\\][ \\t]*\\r?$`, 'm');
  const match = header.exec(text);
  if (!match) return null;
  const start = match.index + match[0].length;
  const rest = text.slice(start);
  const nextHeader = /^[ \t]*\[[^\n]*\][ \t]*\r?$/m.exec(rest);
  return { start, end: nextHeader ? start + nextHeader.index : text.length };
}

function readTomlPackageName(text) {
  const section = findTomlSection(text, 'package');
  if (!section) throw new Error('missing [package] section');
  const body = text.slice(section.start, section.end);
  const match = /^[ \t]*name[ \t]*=[ \t]*"([^"]+)"/m.exec(body);
  if (!match) throw new Error('missing package name in [package]');
  return match[1];
}

function readTomlPackageVersion(text) {
  const section = findTomlSection(text, 'package');
  if (!section) throw new Error('missing [package] section');
  const body = text.slice(section.start, section.end);
  const matches = [...body.matchAll(/^[ \t]*version[ \t]*=[ \t]*"([^"]+)"/gm)];
  if (matches.length !== 1) {
    throw new Error(`expected exactly one version in [package], found ${matches.length}`);
  }
  return matches[0][1];
}

function replaceTomlPackageVersion(text, version) {
  const section = findTomlSection(text, 'package');
  if (!section) throw new Error('missing [package] section');
  const body = text.slice(section.start, section.end);
  const matches = [...body.matchAll(/^([ \t]*version[ \t]*=[ \t]*")[^"]+("[ \t]*)$/gm)];
  if (matches.length !== 1) {
    throw new Error(`expected exactly one version in [package], found ${matches.length}`);
  }
  const match = matches[0];
  const nextBody =
    body.slice(0, match.index) +
    `${match[1]}${version}${match[2]}` +
    body.slice(match.index + match[0].length);
  return text.slice(0, section.start) + nextBody + text.slice(section.end);
}

function findCargoLockPackage(text, packageName) {
  const lines = text.split('\n');
  let start = -1;
  let name = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === '[[package]]') {
      if (start >= 0 && name === packageName) return { start, end: i, lines };
      start = i;
      name = null;
      continue;
    }
    if (start >= 0) {
      const match = /^[ \t]*name[ \t]*=[ \t]*"([^"]+)"/.exec(lines[i]);
      if (match) name = match[1];
    }
  }
  if (start >= 0 && name === packageName) return { start, end: lines.length, lines };
  return null;
}

function readCargoLockVersion(text, packageName) {
  const block = findCargoLockPackage(text, packageName);
  if (!block) throw new Error(`missing [[package]] entry for ${packageName}`);
  const matches = [];
  for (let i = block.start + 1; i < block.end; i++) {
    const match = /^[ \t]*version[ \t]*=[ \t]*"([^"]+)"/.exec(block.lines[i]);
    if (match) matches.push(match[1]);
  }
  if (matches.length !== 1) {
    throw new Error(`expected exactly one version for ${packageName}, found ${matches.length}`);
  }
  return matches[0];
}

function replaceCargoLockVersion(text, packageName, version) {
  const block = findCargoLockPackage(text, packageName);
  if (!block) throw new Error(`missing [[package]] entry for ${packageName}`);
  let replaced = 0;
  for (let i = block.start + 1; i < block.end; i++) {
    const line = block.lines[i];
    const carriageReturn = line.endsWith('\r') ? '\r' : '';
    const body = carriageReturn ? line.slice(0, -1) : line;
    const next = body.replace(/^([ \t]*version[ \t]*=[ \t]*")[^"]+("[ \t]*)$/, `$1${version}$2`);
    if (next !== body) {
      block.lines[i] = next + carriageReturn;
      replaced += 1;
    }
  }
  if (replaced !== 1) {
    throw new Error(`expected exactly one version for ${packageName}, replaced ${replaced}`);
  }
  return block.lines.join('\n');
}

function createDefinitions(cargoName) {
  return [
    {
      file: 'package.json',
      read: (text) => {
        const manifest = JSON.parse(text);
        return String(manifest.version ?? '');
      },
      replace: (text, version) =>
        replaceOnce(text, /^(\s*"version"\s*:\s*")[^"]+(")/m, 'package.json', (match) => {
          return `${match[1]}${version}${match[2]}`;
        }),
    },
    {
      file: 'src/dsh/lib/shared/util.ts',
      read: (text) => {
        const match = /export const VERSION\s*=\s*['"]([^'"]+)['"]/.exec(text);
        if (!match) throw new Error('missing `export const VERSION`');
        return match[1];
      },
      replace: (text, version) =>
        replaceOnce(
          text,
          /(\bexport const VERSION\s*=\s*['"])[^'"]+(['"])/,
          'src/dsh/lib/shared/util.ts',
          (match) => `${match[1]}${version}${match[2]}`,
        ),
    },
    {
      file: 'src/rust/Cargo.toml',
      read: readTomlPackageVersion,
      replace: replaceTomlPackageVersion,
    },
    {
      file: 'src/rust/Cargo.lock',
      read: (text) => readCargoLockVersion(text, cargoName),
      replace: (text, version) => replaceCargoLockVersion(text, cargoName, version),
    },
  ];
}

function walkMarkdown(directory) {
  if (!existsSync(directory)) return [];
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkMarkdown(absolute));
    else if (entry.isFile() && entry.name.endsWith('.md')) files.push(absolute);
  }
  return files.sort();
}

function collectDocuments() {
  const files = FIXED_DOC_FILES.slice();
  for (const absolute of walkMarkdown(path.join(root, DEV_DOC_DIR))) {
    files.push(path.relative(root, absolute).split(path.sep).join('/'));
  }
  return [...new Set(files)];
}

function loadState() {
  let manifest;
  try {
    manifest = JSON.parse(readText('package.json'));
  } catch (error) {
    throw new Error(`package.json: ${error.message}`);
  }
  const packageName = String(manifest.name ?? '').trim();
  if (!packageName) throw new Error('package.json has no name');
  const version = parseVersion(manifest.version, 'package.json version').raw;

  const cargoToml = readText('src/rust/Cargo.toml');
  let cargoName;
  try {
    cargoName = readTomlPackageName(cargoToml);
  } catch (error) {
    throw new Error(`src/rust/Cargo.toml: ${error.message}`);
  }
  const definitions = createDefinitions(cargoName);
  const states = definitions.map((definition) => {
    let text;
    try {
      text = readText(definition.file);
      return { ...definition, text, version: definition.read(text) };
    } catch (error) {
      throw new Error(`${definition.file}: ${error.message}`);
    }
  });
  const documents = collectDocuments().map((file) => ({ file, text: readText(file) }));
  return { version, definitions, states, documents };
}

function clip(value, max = 180) {
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function printVersionDefinitions(state) {
  console.log(`Version definitions (expected ${state.version}):`);
  for (const entry of state.states) {
    const marker = entry.version === state.version ? '✓' : '✗';
    const suffix = entry.version === state.version ? entry.version : `${entry.version} (expected ${state.version})`;
    console.log(`  ${marker} ${entry.file}: ${suffix}`);
  }
}

function printCheck(state) {
  printVersionDefinitions(state);
  console.log(`\nDocuments (project version ${state.version}):`);
  for (const document of state.documents) {
    const count = countVersionOccurrences(document.text, state.version);
    const label = count === 1 ? 'reference' : 'references';
    console.log(`  ${count === 0 ? '·' : '•'} ${document.file}: ${count} ${label}`);
  }
}

function printLineDiff(edit, maxRows = 12) {
  const before = edit.before.split('\n');
  const after = edit.after.split('\n');
  const rows = [];
  for (let i = 0; i < before.length; i++) {
    if (before[i] !== after[i]) rows.push({ line: i + 1, before: before[i], after: after[i] });
  }
  for (const row of rows.slice(0, maxRows)) {
    console.log(`    ${row.line} - ${clip(row.before, 200)}`);
    console.log(`    ${' '.repeat(String(row.line).length)} + ${clip(row.after, 200)}`);
  }
  if (rows.length > maxRows) console.log(`    ... ${rows.length - maxRows} more line(s)`);
}

function printPlan(state, nextVersion, plan) {
  console.log(`Version ${state.version} -> ${nextVersion}\n`);
  console.log('Version definitions:');
  for (const edit of plan.filter((entry) => entry.kind === 'definition')) {
    console.log(`  • ${edit.file}`);
    printLineDiff(edit, 4);
  }
  console.log('\nDocuments:');
  for (const edit of plan.filter((entry) => entry.kind === 'doc')) {
    if (edit.count === 0) {
      console.log(`  · ${edit.file}: no ${state.version} references`);
      continue;
    }
    console.log(`  • ${edit.file}: ${edit.count} reference${edit.count === 1 ? '' : 's'}`);
    printLineDiff(edit);
  }
  console.log('');
}

function buildPlan(state, nextVersion) {
  const plan = [];
  for (const entry of state.states) {
    const after = entry.replace(entry.text, nextVersion);
    if (after === entry.text) throw new Error(`${entry.file}: replacement produced no change`);
    plan.push({ kind: 'definition', file: entry.file, before: entry.text, after, count: 1 });
  }
  for (const document of state.documents) {
    const count = countVersionOccurrences(document.text, state.version);
    const after = document.text.replace(versionPattern(state.version), (match) =>
      match.startsWith('v') ? `v${nextVersion}` : nextVersion,
    );
    plan.push({ kind: 'doc', file: document.file, before: document.text, after, count });
  }
  return plan;
}

function applyPlan(plan) {
  const changed = plan.filter((entry) => entry.before !== entry.after);
  const backups = changed.map((entry) => ({ file: entry.file, text: entry.before }));
  const restore = () => {
    for (const backup of backups) {
      try {
        writeFileSync(path.join(root, backup.file), backup.text, 'utf8');
      } catch {
        // The original error is more useful than a rollback failure.
      }
    }
  };
  try {
    for (const entry of changed) writeFileSync(path.join(root, entry.file), entry.after, 'utf8');
  } catch (error) {
    restore();
    throw error;
  }
  return { changed, restore };
}

function verifyApplied(state, nextVersion) {
  const problems = [];
  for (const definition of state.definitions) {
    let value;
    try {
      value = definition.read(readText(definition.file));
    } catch (error) {
      problems.push(`${definition.file}: ${error.message}`);
      continue;
    }
    if (value !== nextVersion) problems.push(`${definition.file}: expected ${nextVersion}, found ${value}`);
  }
  for (const document of state.documents) {
    const leftovers = countVersionOccurrences(readText(document.file), state.version);
    if (leftovers > 0) problems.push(`${document.file}: still contains ${state.version}`);
  }
  return problems;
}

function printSuccess(state, nextVersion, changed) {
  console.log(`Bumped ${state.version} -> ${nextVersion}.`);
  console.log('\nChanged:');
  for (const entry of changed) console.log(`  ${entry.file}`);
  console.log(`\nNext:
  pnpm build                 # regenerate lib/ and client.js from src
  pnpm check
  git diff
  git add -A
  git commit -m "Chore: bump version to ${nextVersion}"
  git tag v${nextVersion}    # tag push drafts the release; publishing it pushes npm`);
}

function ask(question) {
  if (!prompt) prompt = createInterface({ input, output });
  return prompt.question(question).then((answer) => answer.trim());
}

function closePrompt() {
  if (prompt) {
    prompt.close();
    prompt = null;
  }
}

async function chooseVersion(current, options) {
  if (options.set) return parseVersion(options.set, '--set value').raw;
  if (!input.isTTY) {
    throw new Error('no interactive terminal; pass --set <version> (and --yes to write)');
  }

  console.log(`Current version: ${current}\n`);
  console.log('Enter the new version; a leading "v" is optional, e.g. 1.2.3 or v1.2.3.\n');
  for (let attempt = 0; attempt < 10; attempt++) {
    const answer = await ask('New version: ');
    if (!answer) {
      console.log('Enter a version, for example 1.2.3 or v1.2.3.');
      continue;
    }
    if (SEMVER.test(answer.replace(/^v/i, ''))) return parseVersion(answer, 'new version').raw;
    console.log('Enter a valid semver, for example 1.2.3 or v1.2.3.');
  }
  throw new Error('no version selected');
}

async function confirmWrite() {
  if (!input.isTTY) {
    throw new Error('no interactive terminal; pass --yes to write the changes');
  }
  return /^(y|yes)$/i.test(await ask('Write these changes? [y/N] '));
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  if (options.help) {
    usage();
    return;
  }

  const state = loadState();
  const mismatched = state.states.some((entry) => entry.version !== state.version);

  if (options.check) {
    printCheck(state);
    if (mismatched) {
      process.exitCode = 1;
    } else {
      console.log(`\nVersion state is consistent at ${state.version}.`);
    }
    return;
  }

  if (mismatched) {
    printVersionDefinitions(state);
    console.error('\nVersion definitions disagree with package.json; fix them before bumping.');
    process.exitCode = 1;
    return;
  }

  const nextVersion = await chooseVersion(state.version, options);
  const currentParsed = parseVersion(state.version);
  const nextParsed = parseVersion(nextVersion, 'new version');
  if (compareVersions(nextParsed, currentParsed) <= 0) {
    throw new Error(`new version ${nextParsed.raw} must be greater than current ${currentParsed.raw}`);
  }

  const plan = buildPlan(state, nextVersion);
  printPlan(state, nextVersion, plan);

  if (options.dryRun) {
    console.log('Dry run: no files written.');
    return;
  }

  if (!options.yes && !(await confirmWrite())) {
    console.log('Cancelled; no files written.');
    return;
  }

  const applied = applyPlan(plan);
  const problems = verifyApplied(state, nextVersion);
  if (problems.length > 0) {
    applied.restore();
    console.error('Post-write verification failed; the previous files were restored:');
    for (const problem of problems) console.error(`  ✗ ${problem}`);
    process.exitCode = 1;
    return;
  }
  printSuccess(state, nextVersion, applied.changed);
}

process.on('SIGINT', () => {
  closePrompt();
  console.error('\nCancelled.');
  process.exit(130);
});

try {
  await main();
} catch (error) {
  if (error && (error.code === 'ABORT_ERR' || error.name === 'AbortError')) {
    console.error('\nCancelled.');
    process.exitCode = 130;
  } else {
    console.error(`bump-version: ${error.message}`);
    process.exitCode = 1;
  }
} finally {
  closePrompt();
}
