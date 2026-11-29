/**
 * Default origins changed once, between 1.0.0 and 1.1.0: `http://localhost:3000`
 * was dropped and SocialGata was added. Defaults are only written on install, so
 * an install that started on 1.0.x kept the old list on every update after --
 * SocialGata unauthorized, and any local server on port 3000 handed the
 * privileged API. Firefox users went straight from 1.0.0 to 1.7.x.
 *
 * Gated on the version the update came from, not on the list's contents: a user
 * who started on 1.1 or later has seen the current defaults, so a missing
 * SocialGata or a present localhost there is their own choice and is kept.
 */

const LEGACY_DEFAULT_ORIGIN = "http://localhost:3000";
const ADDED_DEFAULT_ORIGIN = "https://www.socialgata.com";

/** True for a version older than 1.1.0. Anything unparseable is left alone. */
const predatesDefaultsChange = (version: string): boolean => {
  const match = /^(\d+)\.(\d+)/.exec(version);
  if (!match) return false;
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return major < 1 || (major === 1 && minor < 1);
};

/**
 * The origins list an update from `previousVersion` should leave behind, or
 * `undefined` when there is nothing to change.
 */
export const migrateOrigins = (
  previousVersion: string | undefined,
  origins: string[]
): string[] | undefined => {
  if (!previousVersion || !predatesDefaultsChange(previousVersion)) {
    return undefined;
  }
  const migrated = origins.filter((o) => o !== LEGACY_DEFAULT_ORIGIN);
  if (!migrated.includes(ADDED_DEFAULT_ORIGIN)) {
    migrated.push(ADDED_DEFAULT_ORIGIN);
  }
  const changed =
    migrated.length !== origins.length ||
    migrated.some((o, i) => o !== origins[i]);
  return changed ? migrated : undefined;
};
