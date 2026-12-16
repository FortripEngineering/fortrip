// Claude Code keeps users on the `version` in plugins/claude's plugin.json, so
// a change under plugins/claude that doesn't raise it never reaches them.
// Used by validate.mjs; a function of what git says, so a test can feed it.
import { isGreater, parseVersion } from "./registry-entry.mjs";

/**
 * @param {string} version plugin.json's version here
 * @param {{ version: string, changed: boolean } | undefined} base plugin.json's version on
 *   the base branch, and whether anything under plugins/claude differs from it; undefined when git
 *   can't say
 * @returns {string | null} the problem, or null
 */
export function pluginVersionProblem(version, base) {
  if (!base?.changed) return null;
  const next = parseVersion(version);
  if (!next) return `plugins/claude version ${version} is not a.b.c`;
  const current = parseVersion(base.version);
  if (current && !isGreater(next, current)) {
    return `plugins/claude changed since the base branch, but its version ${version} is not greater than ${base.version} there`;
  }
  return null;
}
