#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createToolbeltServer } from './create-server.js';

const server = createToolbeltServer();
await server.connect(new StdioServerTransport());
