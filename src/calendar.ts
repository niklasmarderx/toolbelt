import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

export interface CalEvent {
  summary: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location?: string;
  description?: string;
  calendar?: string;
}

/** Unfold RFC 5545 continuation lines (line starting with SPACE or TAB continues the previous). */
function unfold(raw: string): string[] {
  return raw.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
}

/** Parse a property line into { name, params, value }. */
function parseProp(line: string): { name: string; params: string; value: string } {
  const colon = line.indexOf(':');
  if (colon === -1) return { name: line, params: '', value: '' };
  const left = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const semi = left.indexOf(';');
  if (semi === -1) return { name: left.toUpperCase(), params: '', value };
  return { name: left.slice(0, semi).toUpperCase(), params: left.slice(semi + 1), value };
}

/** Parse a DTSTART/DTEND value (with optional params) into a Date. */
function parseDateTime(value: string, _params: string): { date: Date; allDay: boolean } | null {
  const v = value.trim();
  // All-day: YYYYMMDD
  if (/^\d{8}$/.test(v)) {
    const d = new Date(
      parseInt(v.slice(0, 4)),
      parseInt(v.slice(4, 6)) - 1,
      parseInt(v.slice(6, 8)),
    );
    return { date: d, allDay: true };
  }
  // Date-time UTC: YYYYMMDDTHHmmssZ
  if (/^\d{8}T\d{6}Z$/.test(v)) {
    return {
      date: new Date(Date.UTC(
        parseInt(v.slice(0, 4)),
        parseInt(v.slice(4, 6)) - 1,
        parseInt(v.slice(6, 8)),
        parseInt(v.slice(9, 11)),
        parseInt(v.slice(11, 13)),
        parseInt(v.slice(13, 15)),
      )),
      allDay: false,
    };
  }
  // Date-time local (or TZID — approximate as local): YYYYMMDDTHHmmss
  if (/^\d{8}T\d{6}$/.test(v)) {
    return {
      date: new Date(
        parseInt(v.slice(0, 4)),
        parseInt(v.slice(4, 6)) - 1,
        parseInt(v.slice(6, 8)),
        parseInt(v.slice(9, 11)),
        parseInt(v.slice(11, 13)),
        parseInt(v.slice(13, 15)),
      ),
      allDay: false,
    };
  }
  return null;
}

/** Parse all non-recurring VEVENTs from an ICS string. */
export function parseIcs(content: string, calendarName?: string): CalEvent[] {
  const lines = unfold(content);
  const events: CalEvent[] = [];
  let inEvent = false;
  let props: Record<string, { params: string; value: string }> = {};

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { inEvent = true; props = {}; continue; }
    if (line === 'END:VEVENT') {
      inEvent = false;
      // Skip recurring events (RRULE present) — they would need expansion
      if (props['RRULE']) continue;

      const startRaw = props['DTSTART'];
      const endRaw = props['DTEND'] ?? props['DUE'];
      if (!startRaw) continue;

      const startParsed = parseDateTime(startRaw.value, startRaw.params);
      if (!startParsed) continue;

      let endDate = startParsed.date;
      if (endRaw) {
        const endParsed = parseDateTime(endRaw.value, endRaw.params);
        if (endParsed) endDate = endParsed.date;
      }

      events.push({
        summary: props['SUMMARY']?.value ?? '(no title)',
        start: startParsed.date,
        end: endDate,
        allDay: startParsed.allDay,
        location: props['LOCATION']?.value || undefined,
        description: props['DESCRIPTION']?.value?.replace(/\\n/g, '\n').slice(0, 200) || undefined,
        calendar: calendarName,
      });
      continue;
    }
    if (!inEvent) continue;

    const { name, params, value } = parseProp(line);
    if (name) props[name] = { params, value };
  }

  return events;
}

/** Recursively find .ics files under a directory (macOS Calendars nested structure). */
async function findIcsFiles(dir: string, depth = 3): Promise<string[]> {
  if (depth === 0) return [];
  const result: string[] = [];
  let entries: string[];
  try { entries = await readdir(dir); } catch { return []; }
  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    const full = join(dir, entry);
    let s;
    try { s = await stat(full); } catch { continue; }
    if (s.isDirectory()) {
      result.push(...await findIcsFiles(full, depth - 1));
    } else if (entry.endsWith('.ics')) {
      result.push(full);
    }
  }
  return result;
}

/** Read all events from .ics files in dir that fall within [from, to). */
export async function readEvents(dir: string, from: Date, to: Date): Promise<CalEvent[]> {
  const files = await findIcsFiles(dir);
  const all: CalEvent[] = [];
  for (const file of files) {
    const calName = file.split('/').at(-2);
    let content: string;
    try { content = await readFile(file, 'utf8'); } catch { continue; }
    for (const ev of parseIcs(content, calName)) {
      if (ev.start >= from && ev.start < to) all.push(ev);
    }
  }
  all.sort((a, b) => a.start.getTime() - b.start.getTime());
  return all;
}
