#!/usr/bin/env node
import { createServer } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { fetchUrl, githubRepos, listNotes, readNote, searchNotes } from './tools.js';

const PORT = Number(process.env.PORT ?? 3001);
const NOTES_DIR = process.env.TOOLBELT_NOTES_DIR ?? process.cwd();

function text(value: string) {
  return { content: [{ type: 'text' as const, text: value || '(empty)' }] };
}

function buildServer(): McpServer {
  const server = new McpServer({ name: 'toolbelt', version: '0.1.0' });

  server.registerTool(
    'github_repos',
    { title: 'GitHub repos', description: "List a GitHub user's repositories, newest push first.", inputSchema: { user: z.string() } },
    async ({ user }) => text(await githubRepos(user)),
  );

  server.registerTool(
    'fetch_url',
    { title: 'Fetch URL', description: 'Fetch the text content of a URL (first 10k chars).', inputSchema: { url: z.string() } },
    async ({ url }) => text(await fetchUrl(url)),
  );

  server.registerTool(
    'list_notes',
    { title: 'List notes', description: 'List note files in the configured notes directory.', inputSchema: {} },
    async () => text((await listNotes(NOTES_DIR)).join('\n')),
  );

  server.registerTool(
    'read_note',
    { title: 'Read note', description: 'Read one note by file name from the notes directory.', inputSchema: { name: z.string() } },
    async ({ name }) => text(await readNote(NOTES_DIR, name)),
  );

  server.registerTool(
    'search_notes',
    { title: 'Search notes', description: 'Full-text search across notes; returns file:line matches.', inputSchema: { query: z.string() } },
    async ({ query }) =>
      text((await searchNotes(NOTES_DIR, query)).map((m) => `${m.file}:${m.line}: ${m.text}`).join('\n')),
  );

  return server;
}

// Each request gets its own transport+server pair (stateless)
const httpServer = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Session-Id');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname !== '/mcp') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
  const server = buildServer();
  await server.connect(transport);

  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', async () => {
    try {
      await transport.handleRequest(req, res, body ? JSON.parse(body) : undefined);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500);
        res.end(String(err));
      }
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`toolbelt MCP server listening on http://localhost:${PORT}/mcp`);
});
