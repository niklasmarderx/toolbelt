/**
 * Parses TOOLBELT_ALLOW / TOOLBELT_DENY env vars into a predicate.
 *
 * Rules:
 *   - If TOOLBELT_ALLOW is set → only listed tools are enabled (allowlist wins, DENY ignored).
 *   - If TOOLBELT_DENY is set  → all tools except listed ones are enabled.
 *   - If neither is set         → all tools are enabled.
 */
export function parseToolFilter(allow: string, deny: string): (name: string) => boolean {
  const allowList = parseList(allow);
  if (allowList !== null) return (name) => allowList.has(name);

  const denyList = parseList(deny);
  if (denyList !== null) return (name) => !denyList.has(name);

  return () => true;
}

function parseList(raw: string): Set<string> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return new Set(trimmed.split(',').map((s) => s.trim()).filter(Boolean));
}
