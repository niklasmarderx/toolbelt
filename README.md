# toolbelt

**A personal [MCP](https://modelcontextprotocol.io) server that hands your everyday tools
to any AI coding agent.** Point Claude Code, Cursor, or Codex at toolbelt and it can read
and search your notes, look up GitHub activity, fetch URLs, and write files — with
human-in-the-loop confirmation before anything touches disk.

[![CI](https://github.com/niklasmarderx/toolbelt/actions/workflows/ci.yml/badge.svg)](https://github.com/niklasmarderx/toolbelt/actions/workflows/ci.yml)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg)](#license)

## Tools

| Tool | What it does |
|------|--------------|
| `github_repos` | List a GitHub user's repositories, newest push first |
| `fetch_url` | Fetch the text content of a URL |
| `list_notes` | List note files in your notes directory |
| `read_note` | Read one note by file name |
| `search_notes` | Full-text search across your notes (returns `file:line` matches) |
| `list_events` | List upcoming calendar events from `.ics` files |
| `write_file` | **Stage** a file write — returns a preview ID, writes nothing yet |
| `write_file_confirm` | Apply a staged write by ID — file is written to disk |
| `write_file_reject` | Discard a staged write without touching the filesystem |
| `list_staged_writes` | Show all pending writes awaiting confirmation |

### How filesystem writes work (HITL)

The agent can never write to disk unilaterally. The flow is always:

```
agent calls write_file(path, content, reason)
  → returns: "Staged write #a3f2  path/to/file  (N bytes)
              Call write_file_confirm with id="a3f2" to apply."

you review the preview

agent calls write_file_confirm(id="a3f2")   ← only after you say yes
  → file is written
```

Staged writes expire after 5 minutes. Path traversal outside `TOOLBELT_WRITE_DIR` is rejected.

## Install

```sh
npm install -g toolbelt-mcp     # or: git clone … && npm install && npm run build
```

## Register with your agent

For **Claude Code**, add to your MCP config:

```json
{
  "mcpServers": {
    "toolbelt": {
      "command": "toolbelt",
      "env": {
        "TOOLBELT_NOTES_DIR": "/Users/you/notes",
        "TOOLBELT_WRITE_DIR": "/Users/you/projects",
        "GITHUB_TOKEN": "ghp_… (optional, raises rate limits)"
      }
    }
  }
}
```

The write tools are **only registered when `TOOLBELT_WRITE_DIR` is set** — if you omit it, the agent sees no write tools at all.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `TOOLBELT_NOTES_DIR` | cwd | Directory the note tools read from |
| `TOOLBELT_WRITE_DIR` | *(unset)* | Root for filesystem writes — write tools disabled if not set |
| `TOOLBELT_CALENDAR_DIR` | *(unset)* | Directory with `.ics` files — calendar tool disabled if not set |
| `TOOLBELT_ALLOW` | *(unset)* | Comma-separated allowlist — only listed tools are registered |
| `TOOLBELT_DENY` | *(unset)* | Comma-separated denylist — listed tools are not registered |
| `GITHUB_TOKEN` | *(unset)* | Optional, raises GitHub API rate limits |

**Allow/deny rules:** If `TOOLBELT_ALLOW` is set, only those tools are registered and `TOOLBELT_DENY` is ignored. If only `TOOLBELT_DENY` is set, all tools except the listed ones are registered. If neither is set, all tools are available.

**macOS Calendar tip:** Point `TOOLBELT_CALENDAR_DIR` at `~/Library/Calendars/` to read live iCloud calendar data. Recurring events are not expanded.

```json
{
  "mcpServers": {
    "toolbelt": {
      "command": "toolbelt",
      "env": {
        "TOOLBELT_NOTES_DIR": "/Users/you/notes",
        "TOOLBELT_WRITE_DIR": "/Users/you/projects",
        "TOOLBELT_CALENDAR_DIR": "/Users/you/Library/Calendars",
        "TOOLBELT_ALLOW": "list_notes,read_note,write_file,write_file_confirm,write_file_reject",
        "GITHUB_TOKEN": "ghp_…"
      }
    }
  }
}
```

## Develop

```sh
npm install
npm run build
npm test        # unit tests for all tool logic
npm run dev     # run the server over stdio
```

## Roadmap

- Resources (expose notes as MCP resources, not just tools).

## License

Licensed under either of [Apache License, Version 2.0](LICENSE-APACHE) or
[MIT license](LICENSE-MIT) at your option.
