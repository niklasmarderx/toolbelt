#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { fetchUrl, githubRepos, githubIssues, listNotes, readNote, searchNotes, stageWrite, confirmWrite, rejectWrite, listStaged, getCurrentTime, createNote, appendNote, stageShell, confirmShell, rejectShell, listStagedShell } from './tools.js';
import { parseToolFilter } from './config.js';
import { readEvents } from './calendar.js';

const NOTES_DIR = process.env.TOOLBELT_NOTES_DIR ?? process.cwd();
const WRITE_DIR = process.env.TOOLBELT_WRITE_DIR ?? '';
const CALENDAR_DIR = process.env.TOOLBELT_CALENDAR_DIR ?? '';
const isEnabled = parseToolFilter(
  process.env.TOOLBELT_ALLOW ?? '',
  process.env.TOOLBELT_DENY ?? '',
);

function text(value: string) {
  return { content: [{ type: 'text' as const, text: value || '(empty)' }] };
}

const server = new McpServer({ name: 'toolbelt', version: '0.2.0' });

if (isEnabled('github_repos'))
  server.registerTool(
    'github_repos',
    { title: 'GitHub repos', description: "List a GitHub user's repositories, newest push first.", inputSchema: { user: z.string() } },
    async ({ user }) => text(await githubRepos(user)),
  );

if (isEnabled('github_issues'))
  server.registerTool(
    'github_issues',
    {
      title: 'GitHub issues',
      description: 'List issues for a GitHub repository (excludes pull requests).',
      inputSchema: {
        repo: z.string().describe('owner/repo, e.g. "niklasmarderx/toolbelt"'),
        state: z.enum(['open', 'closed', 'all']).optional().describe('Issue state filter (default: open)'),
      },
    },
    async ({ repo, state }) => text(await githubIssues(repo, state ?? 'open')),
  );

if (isEnabled('get_time'))
  server.registerTool(
    'get_time',
    {
      title: 'Get current time',
      description: 'Returns the current local date, time, weekday, timezone, and ISO timestamp.',
      inputSchema: {},
    },
    async () => text(getCurrentTime()),
  );

if (isEnabled('fetch_url'))
  server.registerTool(
    'fetch_url',
    { title: 'Fetch URL', description: 'Fetch the text content of a URL (first 10k chars).', inputSchema: { url: z.string() } },
    async ({ url }) => text(await fetchUrl(url)),
  );

if (isEnabled('list_notes'))
  server.registerTool(
    'list_notes',
    { title: 'List notes', description: 'List note files in the configured notes directory.', inputSchema: {} },
    async () => text((await listNotes(NOTES_DIR)).join('\n')),
  );

if (isEnabled('read_note'))
  server.registerTool(
    'read_note',
    { title: 'Read note', description: 'Read one note by file name from the notes directory.', inputSchema: { name: z.string() } },
    async ({ name }) => text(await readNote(NOTES_DIR, name)),
  );

if (isEnabled('search_notes'))
  server.registerTool(
    'search_notes',
    { title: 'Search notes', description: 'Full-text search across notes; returns file:line matches.', inputSchema: { query: z.string() } },
    async ({ query }) =>
      text((await searchNotes(NOTES_DIR, query)).map((m) => `${m.file}:${m.line}: ${m.text}`).join('\n')),
  );

if (isEnabled('create_note'))
  server.registerTool(
    'create_note',
    {
      title: 'Create note',
      description: 'Create a new note file in the notes directory. Fails if a file with that name already exists.',
      inputSchema: {
        name: z.string().describe('File name (e.g. "ideas.md") — no path separators'),
        content: z.string().describe('Full file content'),
      },
    },
    async ({ name, content }) => {
      const path = await createNote(NOTES_DIR, name, content);
      return text(`Created: ${path}`);
    },
  );

if (isEnabled('append_note'))
  server.registerTool(
    'append_note',
    {
      title: 'Append to note',
      description: 'Append text to an existing note file. Creates the file if it does not exist.',
      inputSchema: {
        name: z.string().describe('File name in the notes directory'),
        content: z.string().describe('Text to append'),
      },
    },
    async ({ name, content }) => {
      const path = await appendNote(NOTES_DIR, name, content);
      return text(`Appended to: ${path}`);
    },
  );

// Filesystem writes — only available when TOOLBELT_WRITE_DIR is configured.
if (WRITE_DIR) {
  if (isEnabled('write_file'))
    server.registerTool(
      'write_file',
      {
        title: 'Write file (stage)',
        description:
          'Stage a file write for human confirmation. Returns a preview with an id. ' +
          'The file is NOT written yet — call write_file_confirm with the id to apply, or write_file_reject to discard. ' +
          'Staged writes expire after 5 minutes.',
        inputSchema: {
          path: z.string().describe('Path relative to TOOLBELT_WRITE_DIR'),
          content: z.string().describe('Full file content to write'),
          reason: z.string().describe('One sentence explaining why this write is needed'),
        },
      },
      async ({ path, content, reason }) => {
        const entry = stageWrite(WRITE_DIR, path, content, reason);
        const lines = content.split('\n').length;
        return text(
          `Staged write #${entry.id}\n` +
          `Path:    ${entry.path}\n` +
          `Size:    ${content.length} bytes, ${lines} lines\n` +
          `Reason:  ${reason}\n\n` +
          `Call write_file_confirm with id="${entry.id}" to apply, or write_file_reject to discard.`,
        );
      },
    );

  if (isEnabled('write_file_confirm'))
    server.registerTool(
      'write_file_confirm',
      {
        title: 'Write file (confirm)',
        description: 'Apply a staged file write by its id. The file is written to disk.',
        inputSchema: { id: z.string().describe('Staged write id returned by write_file') },
      },
      async ({ id }) => {
        const path = await confirmWrite(id);
        return text(`Written: ${path}`);
      },
    );

  if (isEnabled('write_file_reject'))
    server.registerTool(
      'write_file_reject',
      {
        title: 'Write file (reject)',
        description: 'Discard a staged file write without touching the filesystem.',
        inputSchema: { id: z.string().describe('Staged write id returned by write_file') },
      },
      async ({ id }) => {
        rejectWrite(id);
        return text(`Discarded staged write #${id}.`);
      },
    );

  if (isEnabled('list_staged_writes'))
    server.registerTool(
      'list_staged_writes',
      {
        title: 'List staged writes',
        description: 'List all pending file writes awaiting confirmation.',
        inputSchema: {},
      },
      async () => {
        const entries = listStaged();
        if (entries.length === 0) return text('No staged writes pending.');
        return text(
          entries
            .map((e) => `#${e.id}  ${e.path}  (${e.content.length}B)  "${e.reason}"`)
            .join('\n'),
        );
      },
    );
}

// Calendar events — only available when TOOLBELT_CALENDAR_DIR is configured.
if (CALENDAR_DIR && isEnabled('list_events'))
  server.registerTool(
    'list_events',
    {
      title: 'List calendar events',
      description:
        'List upcoming calendar events from .ics files in TOOLBELT_CALENDAR_DIR. ' +
        'On macOS point this at ~/Library/Calendars/ for live iCloud data. ' +
        'Recurring events are not expanded.',
      inputSchema: {
        days: z.number().int().min(1).max(14).optional()
          .describe('How many days ahead to look (default 1 = today only, max 14)'),
      },
    },
    async ({ days = 1 }) => {
      const from = new Date();
      from.setHours(0, 0, 0, 0);
      const to = new Date(from);
      to.setDate(to.getDate() + days);

      const events = await readEvents(CALENDAR_DIR, from, to);
      if (events.length === 0) return text(`No events in the next ${days} day(s).`);

      return text(
        events.map((e) => {
          const time = e.allDay
            ? e.start.toLocaleDateString()
            : `${e.start.toLocaleDateString()} ${e.start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–${e.end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          const loc = e.location ? `  📍 ${e.location}` : '';
          return `${time}  ${e.summary}${loc}`;
        }).join('\n'),
      );
    },
  );

// Shell execution with HITL confirmation — always available (no extra env var needed).
if (isEnabled('shell_run'))
  server.registerTool(
    'shell_run',
    {
      title: 'Run shell command (stage)',
      description:
        'Stage a shell command for human confirmation. The command is NOT executed yet. ' +
        'Returns a preview with an id — call shell_run_confirm to execute, or shell_run_reject to discard. ' +
        'Staged commands expire after 5 minutes. Output is capped at 8 KB.',
      inputSchema: {
        command: z.string().describe('Shell command to run'),
        reason: z.string().describe('One sentence explaining why this command is needed'),
      },
    },
    async ({ command, reason }) => {
      const entry = stageShell(command, reason);
      return text(
        `Staged command #${entry.id}\n` +
        `Command: ${command}\n` +
        `Reason:  ${reason}\n\n` +
        `Call shell_run_confirm with id="${entry.id}" to execute, or shell_run_reject to discard.`,
      );
    },
  );

if (isEnabled('shell_run_confirm'))
  server.registerTool(
    'shell_run_confirm',
    {
      title: 'Run shell command (confirm)',
      description: 'Execute a staged shell command by its id and return stdout/stderr.',
      inputSchema: { id: z.string().describe('Staged command id returned by shell_run') },
    },
    async ({ id }) => text(await confirmShell(id)),
  );

if (isEnabled('shell_run_reject'))
  server.registerTool(
    'shell_run_reject',
    {
      title: 'Run shell command (reject)',
      description: 'Discard a staged shell command without executing it.',
      inputSchema: { id: z.string().describe('Staged command id returned by shell_run') },
    },
    async ({ id }) => {
      rejectShell(id);
      return text(`Discarded staged command #${id}.`);
    },
  );

if (isEnabled('list_staged_shell'))
  server.registerTool(
    'list_staged_shell',
    {
      title: 'List staged shell commands',
      description: 'List all pending shell commands awaiting confirmation.',
      inputSchema: {},
    },
    async () => {
      const entries = listStagedShell();
      if (entries.length === 0) return text('No staged commands pending.');
      return text(entries.map((e) => `#${e.id}  "${e.command}"  "${e.reason}"`).join('\n'));
    },
  );

await server.connect(new StdioServerTransport());
