import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  fetchUrl, githubRepos, githubIssues, listNotes, readNote, searchNotes,
  stageWrite, confirmWrite, rejectWrite, listStaged, getCurrentTime,
  createNote, appendNote, stageShell, confirmShell, rejectShell, listStagedShell,
} from './tools.js';
import { parseToolFilter } from './config.js';
import { readEvents } from './calendar.js';

function text(value: string) {
  return { content: [{ type: 'text' as const, text: value || '(empty)' }] };
}

export function createToolbeltServer(): McpServer {
  const NOTES_DIR = process.env.TOOLBELT_NOTES_DIR ?? process.cwd();
  const WRITE_DIR = process.env.TOOLBELT_WRITE_DIR ?? '';
  const CALENDAR_DIR = process.env.TOOLBELT_CALENDAR_DIR ?? '';
  const isEnabled = parseToolFilter(
    process.env.TOOLBELT_ALLOW ?? '',
    process.env.TOOLBELT_DENY ?? '',
  );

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
      { title: 'Get current time', description: 'Returns the current local date, time, weekday, timezone, and ISO timestamp.', inputSchema: {} },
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
        description: 'Create a new note file in the notes directory.',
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
        description: 'Append text to an existing note file.',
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

  if (WRITE_DIR) {
    if (isEnabled('write_file'))
      server.registerTool(
        'write_file',
        {
          title: 'Write file (stage)',
          description: 'Stage a file write for human confirmation.',
          inputSchema: {
            path: z.string().describe('Path relative to TOOLBELT_WRITE_DIR'),
            content: z.string().describe('Full file content to write'),
            reason: z.string().describe('One sentence explaining why this write is needed'),
          },
        },
        async ({ path, content, reason }) => {
          const entry = stageWrite(WRITE_DIR, path, content, reason);
          return text(`Staged write #${entry.id}\nPath: ${entry.path}\nCall write_file_confirm with id="${entry.id}" to apply.`);
        },
      );

    if (isEnabled('write_file_confirm'))
      server.registerTool(
        'write_file_confirm',
        { title: 'Write file (confirm)', description: 'Apply a staged file write by its id.', inputSchema: { id: z.string() } },
        async ({ id }) => text(`Written: ${await confirmWrite(id)}`),
      );

    if (isEnabled('write_file_reject'))
      server.registerTool(
        'write_file_reject',
        { title: 'Write file (reject)', description: 'Discard a staged file write.', inputSchema: { id: z.string() } },
        async ({ id }) => { rejectWrite(id); return text(`Discarded staged write #${id}.`); },
      );

    if (isEnabled('list_staged_writes'))
      server.registerTool(
        'list_staged_writes',
        { title: 'List staged writes', description: 'List all pending file writes.', inputSchema: {} },
        async () => {
          const entries = listStaged();
          return entries.length === 0
            ? text('No staged writes pending.')
            : text(entries.map((e) => `#${e.id}  ${e.path}  (${e.content.length}B)  "${e.reason}"`).join('\n'));
        },
      );
  }

  if (CALENDAR_DIR && isEnabled('list_events'))
    server.registerTool(
      'list_events',
      {
        title: 'List calendar events',
        description: 'List upcoming calendar events from .ics files in TOOLBELT_CALENDAR_DIR.',
        inputSchema: { days: z.number().int().min(1).max(14).optional().describe('Days ahead (default 1)') },
      },
      async ({ days = 1 }) => {
        const from = new Date(); from.setHours(0, 0, 0, 0);
        const to = new Date(from); to.setDate(to.getDate() + days);
        const events = await readEvents(CALENDAR_DIR, from, to);
        if (events.length === 0) return text(`No events in the next ${days} day(s).`);
        return text(events.map((e) => {
          const time = e.allDay
            ? e.start.toLocaleDateString()
            : `${e.start.toLocaleDateString()} ${e.start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–${e.end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          return `${time}  ${e.summary}${e.location ? `  📍 ${e.location}` : ''}`;
        }).join('\n'));
      },
    );

  if (isEnabled('shell_run'))
    server.registerTool(
      'shell_run',
      {
        title: 'Run shell command (stage)',
        description: 'Stage a shell command for human confirmation.',
        inputSchema: {
          command: z.string().describe('Shell command to run'),
          reason: z.string().describe('One sentence explaining why this command is needed'),
        },
      },
      async ({ command, reason }) => {
        const entry = stageShell(command, reason);
        return text(`Staged command #${entry.id}\nCommand: ${command}\nCall shell_run_confirm with id="${entry.id}" to execute.`);
      },
    );

  if (isEnabled('shell_run_confirm'))
    server.registerTool(
      'shell_run_confirm',
      { title: 'Run shell command (confirm)', description: 'Execute a staged shell command.', inputSchema: { id: z.string() } },
      async ({ id }) => text(await confirmShell(id)),
    );

  if (isEnabled('shell_run_reject'))
    server.registerTool(
      'shell_run_reject',
      { title: 'Run shell command (reject)', description: 'Discard a staged shell command.', inputSchema: { id: z.string() } },
      async ({ id }) => { rejectShell(id); return text(`Discarded staged command #${id}.`); },
    );

  if (isEnabled('list_staged_shell'))
    server.registerTool(
      'list_staged_shell',
      { title: 'List staged shell commands', description: 'List all pending shell commands.', inputSchema: {} },
      async () => {
        const entries = listStagedShell();
        return entries.length === 0
          ? text('No staged commands pending.')
          : text(entries.map((e) => `#${e.id}  "${e.command}"  "${e.reason}"`).join('\n'));
      },
    );

  return server;
}
