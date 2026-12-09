import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listNotes, readNote, searchNotes, stageWrite, confirmWrite, rejectWrite, listStaged, getCurrentTime, createNote, appendNote, stageShell, confirmShell, rejectShell } from './tools.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'toolbelt-'));
  await writeFile(join(dir, 'a.md'), '# A\nhello world\nthe secret marker here\n');
  await writeFile(join(dir, 'b.md'), '# B\nnothing special\n');
  await writeFile(join(dir, 'ignore.png'), 'binary');
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('notes tools', () => {
  it('lists only note files', async () => {
    expect(await listNotes(dir)).toEqual(['a.md', 'b.md']);
  });

  it('reads a note', async () => {
    expect(await readNote(dir, 'a.md')).toContain('hello world');
  });

  it('searches across notes', async () => {
    const matches = await searchNotes(dir, 'secret marker');
    expect(matches).toHaveLength(1);
    expect(matches[0].file).toBe('a.md');
    expect(matches[0].line).toBe(3);
  });

  it('prevents path traversal', async () => {
    await expect(readNote(dir, '../../etc/passwd')).rejects.toBeTruthy();
  });
});

describe('filesystem write tools (HITL)', () => {
  it('stage returns an id and does not write yet', async () => {
    const entry = stageWrite(dir, 'new.md', '# New\ncontent', 'test write');
    expect(entry.id).toMatch(/^[0-9a-f]{8}$/);
    expect(entry.path).toContain('new.md');
    await expect(readFile(join(dir, 'new.md'))).rejects.toBeTruthy();
  });

  it('confirm writes the file to disk', async () => {
    const entry = stageWrite(dir, 'confirmed.md', '# Confirmed', 'confirm test');
    await confirmWrite(entry.id);
    const written = await readFile(join(dir, 'confirmed.md'), 'utf8');
    expect(written).toBe('# Confirmed');
  });

  it('confirm removes the staged entry', async () => {
    const entry = stageWrite(dir, 'once.md', 'x', 'once');
    await confirmWrite(entry.id);
    await expect(confirmWrite(entry.id)).rejects.toThrow(/expired or already used/);
  });

  it('reject removes the staged entry without writing', async () => {
    const entry = stageWrite(dir, 'rejected.md', 'should not exist', 'reject test');
    rejectWrite(entry.id);
    await expect(readFile(join(dir, 'rejected.md'))).rejects.toBeTruthy();
    expect(() => rejectWrite(entry.id)).toThrow(/expired or already used/);
  });

  it('listStaged returns pending entries', async () => {
    const entry = stageWrite(dir, 'pending.md', 'waiting', 'list test');
    const pending = listStaged();
    expect(pending.some((e) => e.id === entry.id)).toBe(true);
    rejectWrite(entry.id);
  });

  it('prevents path traversal on write', () => {
    expect(() => stageWrite(dir, '../../etc/cron.d/evil', 'x', 'attack')).toThrow(/escapes/);
  });

  it('creates parent directories on confirm', async () => {
    const entry = stageWrite(dir, 'subdir/deep.md', '# Deep', 'nested write');
    await confirmWrite(entry.id);
    const written = await readFile(join(dir, 'subdir/deep.md'), 'utf8');
    expect(written).toBe('# Deep');
  });
});

describe('shell_run HITL', () => {
  it('stage returns id and does not execute', () => {
    const entry = stageShell('echo hello', 'test');
    expect(entry.id).toMatch(/^[0-9a-f]{8}$/);
    expect(entry.command).toBe('echo hello');
  });

  it('confirm executes the command and returns output', async () => {
    const entry = stageShell('echo toolbelt', 'test');
    const out = await confirmShell(entry.id);
    expect(out).toContain('toolbelt');
  });

  it('confirm removes the staged entry', async () => {
    const entry = stageShell('echo once', 'once');
    await confirmShell(entry.id);
    await expect(confirmShell(entry.id)).rejects.toThrow(/expired or already used/);
  });

  it('reject removes without executing', () => {
    const entry = stageShell('rm -rf /', 'reject test');
    rejectShell(entry.id);
    expect(() => rejectShell(entry.id)).toThrow(/expired or already used/);
  });
});

describe('get_time', () => {
  it('returns date, time, weekday, timezone and iso', () => {
    const result = getCurrentTime();
    expect(result).toMatch(/date: \d{4}-\d{2}-\d{2}/);
    expect(result).toMatch(/time: \d{2}:\d{2}/);
    expect(result).toMatch(/weekday: /);
    expect(result).toMatch(/timezone: /);
    expect(result).toMatch(/iso: \d{4}-\d{2}-\d{2}T/);
  });
});

describe('create_note / append_note', () => {
  it('creates a new note', async () => {
    const path = await createNote(dir, 'new-note.md', '# Hello');
    expect(await readFile(path, 'utf8')).toBe('# Hello');
  });

  it('fails when note already exists', async () => {
    await expect(createNote(dir, 'a.md', 'duplicate')).rejects.toBeTruthy();
  });

  it('appends to an existing note', async () => {
    await appendNote(dir, 'a.md', 'appended line');
    const content = await readFile(join(dir, 'a.md'), 'utf8');
    expect(content).toContain('appended line');
  });

  it('append creates file if missing', async () => {
    const path = await appendNote(dir, 'fresh.md', 'first line');
    expect(await readFile(path, 'utf8')).toContain('first line');
  });

  it('strips path separators instead of escaping (safe redirect)', async () => {
    // ../../etc/evil.md → evil.md in the notes dir, no traversal
    const path = await createNote(dir, '../../etc/evil.md', 'x');
    expect(path).toContain(dir);
    expect(path).not.toContain('..');
  });
});

