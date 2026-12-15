import { describe, it, expect } from 'vitest';
import { parseToolFilter } from './config.js';

describe('parseToolFilter', () => {
  it('allows all tools when neither ALLOW nor DENY is set', () => {
    const isEnabled = parseToolFilter('', '');
    expect(isEnabled('github_repos')).toBe(true);
    expect(isEnabled('fetch_url')).toBe(true);
    expect(isEnabled('anything')).toBe(true);
  });

  it('DENY blocks listed tools', () => {
    const isEnabled = parseToolFilter('', 'fetch_url,github_repos');
    expect(isEnabled('fetch_url')).toBe(false);
    expect(isEnabled('github_repos')).toBe(false);
    expect(isEnabled('list_notes')).toBe(true);
  });

  it('ALLOW enables only listed tools', () => {
    const isEnabled = parseToolFilter('list_notes,read_note', '');
    expect(isEnabled('list_notes')).toBe(true);
    expect(isEnabled('read_note')).toBe(true);
    expect(isEnabled('fetch_url')).toBe(false);
    expect(isEnabled('github_repos')).toBe(false);
  });

  it('ALLOW takes precedence over DENY', () => {
    const isEnabled = parseToolFilter('fetch_url', 'fetch_url,list_notes');
    expect(isEnabled('fetch_url')).toBe(true);   // in ALLOW → enabled despite DENY
    expect(isEnabled('list_notes')).toBe(false);  // not in ALLOW → disabled
  });

  it('handles whitespace in comma-separated lists', () => {
    const isEnabled = parseToolFilter(' list_notes , read_note ', '');
    expect(isEnabled('list_notes')).toBe(true);
    expect(isEnabled('read_note')).toBe(true);
    expect(isEnabled('fetch_url')).toBe(false);
  });
});
