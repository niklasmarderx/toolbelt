import { readdir, readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import { join, extname, resolve, relative, basename } from 'node:path';
import { randomBytes } from 'node:crypto';
import { exec } from 'node:child_process';

const NOTE_EXTS = ['.md', '.txt', '.markdown'];

export async function listNotes(dir: string): Promise<string[]> {
  const entries = await readdir(dir);
  return entries.filter((f) => NOTE_EXTS.includes(extname(f).toLowerCase())).sort();
}

export async function readNote(dir: string, name: string): Promise<string> {
  const safe = name.replace(/[/\\]/g, ''); // no path traversal
  return readFile(join(dir, safe), 'utf8');
}

export interface NoteMatch {
  file: string;
  line: number;
  text: string;
}

export async function searchNotes(dir: string, query: string, limit = 50): Promise<NoteMatch[]> {
  const needle = query.toLowerCase();
  const matches: NoteMatch[] = [];
  for (const file of await listNotes(dir)) {
    const lines = (await readFile(join(dir, file), 'utf8')).split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) {
        matches.push({ file, line: i + 1, text: lines[i].trim() });
        if (matches.length >= limit) return matches;
      }
    }
  }
  return matches;
}

export async function fetchUrl(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'toolbelt' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.text()).slice(0, 10000);
}

export async function githubRepos(user: string): Promise<string> {
  const headers: Record<string, string> = {
    'User-Agent': 'toolbelt',
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/users/${user}/repos?sort=pushed&per_page=20`, { headers });
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  const repos = (await res.json()) as Array<{
    name: string;
    description: string | null;
    pushed_at: string;
    open_issues_count: number;
    stargazers_count: number;
  }>;
  return repos
    .map((r) => `- ${r.name} (★${r.stargazers_count}, ${r.open_issues_count} issues, pushed ${r.pushed_at.slice(0, 10)}): ${r.description ?? ''}`)
    .join('\n');
}

export async function githubIssues(repo: string, state: 'open' | 'closed' | 'all' = 'open'): Promise<string> {
  const headers: Record<string, string> = {
    'User-Agent': 'toolbelt',
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(
    `https://api.github.com/repos/${repo}/issues?state=${state}&per_page=20&sort=updated`,
    { headers },
  );
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  const items = (await res.json()) as Array<{
    number: number;
    title: string;
    state: string;
    pull_request?: unknown;
    labels: Array<{ name: string }>;
    updated_at: string;
    html_url: string;
  }>;
  const issues = items.filter((i) => !i.pull_request); // exclude PRs
  if (issues.length === 0) return `No ${state} issues in ${repo}.`;
  return issues
    .map((i) => {
      const labels = i.labels.map((l) => l.name).join(', ');
      return `#${i.number} [${i.state}] ${i.title}${labels ? ` (${labels})` : ''} — ${i.updated_at.slice(0, 10)}\n  ${i.html_url}`;
    })
    .join('\n');
}

// ---------------------------------------------------------------------------
// Filesystem writes with human-in-the-loop confirmation
// ---------------------------------------------------------------------------

const STAGED_TTL_MS = 5 * 60 * 1000; // staged writes expire after 5 minutes

export interface StagedWrite {
  id: string;
  path: string;    // absolute, already validated
  content: string;
  reason: string;
  stagedAt: number;
}

const staged = new Map<string, StagedWrite>();

function pruneExpired(): void {
  const now = Date.now();
  for (const [id, entry] of staged) {
    if (now - entry.stagedAt > STAGED_TTL_MS) staged.delete(id);
  }
}

function safePath(writeDir: string, rawPath: string): string {
  const abs = resolve(writeDir, rawPath);
  if (relative(writeDir, abs).startsWith('..')) {
    throw new Error(`Path escapes TOOLBELT_WRITE_DIR: ${rawPath}`);
  }
  return abs;
}

export function stageWrite(writeDir: string, rawPath: string, content: string, reason: string): StagedWrite {
  pruneExpired();
  const abs = safePath(writeDir, rawPath);
  const id = randomBytes(4).toString('hex');
  const entry: StagedWrite = { id, path: abs, content, reason, stagedAt: Date.now() };
  staged.set(id, entry);
  return entry;
}

export async function confirmWrite(id: string): Promise<string> {
  pruneExpired();
  const entry = staged.get(id);
  if (!entry) throw new Error(`No staged write with id '${id}' (expired or already used).`);
  staged.delete(id);
  await mkdir(resolve(entry.path, '..'), { recursive: true });
  await writeFile(entry.path, entry.content, 'utf8');
  return entry.path;
}

export function rejectWrite(id: string): void {
  if (!staged.delete(id)) throw new Error(`No staged write with id '${id}' (expired or already used).`);
}

export function listStaged(): StagedWrite[] {
  pruneExpired();
  return [...staged.values()];
}

// ---------------------------------------------------------------------------
// Note writing
// ---------------------------------------------------------------------------

function safeNoteName(name: string): string {
  const safe = basename(name).replace(/[/\\]/g, '');
  if (!safe) throw new Error('Invalid note name.');
  return safe;
}

export async function createNote(dir: string, name: string, content: string): Promise<string> {
  const safe = safeNoteName(name);
  const path = join(dir, safe);
  await writeFile(path, content, { encoding: 'utf8', flag: 'wx' }); // fail if exists
  return path;
}

export async function appendNote(dir: string, name: string, content: string): Promise<string> {
  const safe = safeNoteName(name);
  const path = join(dir, safe);
  const sep = content.startsWith('\n') ? '' : '\n';
  await appendFile(path, sep + content, 'utf8');
  return path;
}

// ---------------------------------------------------------------------------
// System time
// ---------------------------------------------------------------------------

export function getCurrentTime(): string {
  const now = new Date();
  return [
    `date: ${now.toLocaleDateString('en-CA')}`,           // YYYY-MM-DD
    `time: ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`,
    `weekday: ${now.toLocaleDateString('en-US', { weekday: 'long' })}`,
    `timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `iso: ${now.toISOString()}`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Shell execution with human-in-the-loop confirmation
// ---------------------------------------------------------------------------

const SHELL_TTL_MS = 5 * 60 * 1000;

export interface StagedShell {
  id: string;
  command: string;
  reason: string;
  stagedAt: number;
}

const stagedShell = new Map<string, StagedShell>();

function pruneShellExpired(): void {
  const now = Date.now();
  for (const [id, entry] of stagedShell) {
    if (now - entry.stagedAt > SHELL_TTL_MS) stagedShell.delete(id);
  }
}

export function stageShell(command: string, reason: string): StagedShell {
  pruneShellExpired();
  const id = randomBytes(4).toString('hex');
  const entry: StagedShell = { id, command, reason, stagedAt: Date.now() };
  stagedShell.set(id, entry);
  return entry;
}

export async function confirmShell(id: string): Promise<string> {
  pruneShellExpired();
  const entry = stagedShell.get(id);
  if (!entry) throw new Error(`No staged command with id '${id}' (expired or already used).`);
  stagedShell.delete(id);
  return new Promise((resolve, reject) => {
    exec(entry.command, { timeout: 30_000 }, (err, stdout, stderr) => {
      const out = [stdout, stderr].filter(Boolean).join('\n').slice(0, 8000);
      if (err && !stdout) reject(new Error(out || err.message));
      else resolve(out || '(no output)');
    });
  });
}

export function rejectShell(id: string): void {
  if (!stagedShell.delete(id)) throw new Error(`No staged command with id '${id}' (expired or already used).`);
}

export function listStagedShell(): StagedShell[] {
  pruneShellExpired();
  return [...stagedShell.values()];
}
