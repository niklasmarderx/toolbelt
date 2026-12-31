# toolbelt

**A personal [MCP](https://modelcontextprotocol.io) server that hands your everyday tools
to any AI coding agent.** Point Claude Code, Cursor, or Codex at toolbelt and it can read
and search your notes, look up GitHub activity, fetch URLs, check your calendar, run shell
commands, and write files — with human-in-the-loop confirmation before anything touches
disk or executes.

[![CI](https://github.com/niklasmarderx/toolbelt/actions/workflows/ci.yml/badge.svg)](https://github.com/niklasmarderx/toolbelt/actions/workflows/ci.yml)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg)](#license)

## Tools

| Tool | What it does |
|------|--------------|
| `get_time` | Current local date, time, weekday, timezone, and ISO timestamp |
| `fetch_url` | Fetch the text content of a URL (first 10k chars) |
| `github_repos` | List a GitHub user's repositories, newest push first |
| `github_issues` | List issues for a repository (excludes pull requests) |
| `list_notes` | List note files in your notes directory |
| `read_note` | Read one note by file name |
| `search_notes` | Full-text search across your notes (returns `file:line` matches) |
| `create_note` | Create a new note file — fails if it already exists |
| `append_note` | Append text to a note — creates the file if missing |
| `list_events` | List upcoming calendar events from `.ics` files |
| `write_file` | **Stage** a file write — returns a preview ID, writes nothing yet |
| `write_file_confirm` | Apply a staged write by ID — file is written to disk |
| `write_file_reject` | Discard a staged write without touching the filesystem |
| `list_staged_writes` | Show all pending writes awaiting confirmation |
| `shell_run` | **Stage** a shell command — returns a preview ID, runs nothing yet |
| `shell_run_confirm` | Execute a staged command by ID and return stdout/stderr |
| `shell_run_reject` | Discard a staged command without executing it |
| `list_staged_shell` | Show all pending commands awaiting confirmation |

### Human-in-the-loop (HITL) pattern

The agent can never write to disk or execute shell commands unilaterally.
The flow is always: **stage → review → confirm or reject**.

**File writes:**

```
agent calls write_file(path, content, reason)
  → "Staged write #a3f2  path/to/file  (N bytes)
     Call write_file_confirm with id="a3f2" to apply."

you review the diff

agent calls write_file_confirm(id="a3f2")   ← only after you say yes
  → file is written to disk
```

**Shell commands:**

```
agent calls shell_run(command, reason)
  → "Staged command #c7b1  git push origin main  (reason)
     Call shell_run_confirm with id="c7b1" to execute."

you review the command

agent calls shell_run_confirm(id="c7b1")   ← only after you say yes
  → stdout/stderr returned, capped at 8 KB
```

Staged operations expire after 5 minutes. Path traversal outside `TOOLBELT_WRITE_DIR` is rejected.

## Demo workflow

Here is a typical session showing how the tools compose:

```
# 1 — What time is it and what's on my calendar?
get_time()       → Wednesday 2026-12-09, 14:23, Europe/Berlin
list_events(days=1) → 15:00 Team sync  📍Room 42

# 2 — Any open issues in my repo?
github_issues("niklasmarderx/toolbelt") → #3 Add streaming support

# 3 — Write a planning note
create_note("sprint-plan.md", "## Sprint 2026-W50\n- close #3\n")

# 4 — Run a build to check for breakage
shell_run("npm test", "verify before merging feature branch")
  → staged #d4e1 — you approve
shell_run_confirm("d4e1")
  → ✓ 33 tests passed

# 5 — Apply a file change
write_file("src/feature.ts", "...", "implement streaming output")
  → staged #f8c2 — you review the diff, approve
write_file_confirm("f8c2")
  → Written: /path/to/src/feature.ts
```

## Install

```sh
git clone https://github.com/niklasmarderx/toolbelt.git
cd toolbelt && npm install && npm run build
npm link                        # makes `toolbelt-mcp` available globally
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
        "TOOLBELT_CALENDAR_DIR": "/Users/you/Library/Calendars",
        "GITHUB_TOKEN": "ghp_… (optional, raises rate limits)"
      }
    }
  }
}
```

Write, calendar, and GitHub tools are opt-in via their respective env vars — omit a var and those tools simply don't appear to the agent.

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
