import { describe, it, expect } from 'vitest';
import { parseIcs } from './calendar.js';

const SIMPLE_ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20261209T090000Z
DTEND:20261209T100000Z
SUMMARY:Team standup
LOCATION:Room 42
END:VEVENT
END:VCALENDAR`;

const ALLDAY_ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20261210
DTEND:20261211
SUMMARY:Company holiday
END:VEVENT
END:VCALENDAR`;

const RECURRING_ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20261209T090000Z
DTEND:20261209T091500Z
RRULE:FREQ=DAILY
SUMMARY:Daily standup (recurring)
END:VEVENT
END:VCALENDAR`;

const MULTILINE_ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20261209T140000Z
DTEND:20261209T150000Z
SUMMARY:Long description ev
 ent
DESCRIPTION:First line\\nSecond line
END:VEVENT
END:VCALENDAR`;

describe('parseIcs', () => {
  it('parses a basic UTC event', () => {
    const events = parseIcs(SIMPLE_ICS);
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe('Team standup');
    expect(events[0].location).toBe('Room 42');
    expect(events[0].allDay).toBe(false);
    expect(events[0].start).toBeInstanceOf(Date);
  });

  it('parses an all-day event', () => {
    const events = parseIcs(ALLDAY_ICS);
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe('Company holiday');
    expect(events[0].allDay).toBe(true);
  });

  it('skips recurring events (RRULE present)', () => {
    const events = parseIcs(RECURRING_ICS);
    expect(events).toHaveLength(0);
  });

  it('unfolds continuation lines in SUMMARY', () => {
    const events = parseIcs(MULTILINE_ICS);
    expect(events[0].summary).toBe('Long description event');
  });

  it('converts \\n escapes in DESCRIPTION', () => {
    const events = parseIcs(MULTILINE_ICS);
    expect(events[0].description).toContain('\n');
  });

  it('attaches calendarName when provided', () => {
    const events = parseIcs(SIMPLE_ICS, 'Work');
    expect(events[0].calendar).toBe('Work');
  });

  it('returns empty array for empty calendar', () => {
    expect(parseIcs('BEGIN:VCALENDAR\nEND:VCALENDAR')).toHaveLength(0);
  });
});
