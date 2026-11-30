/**
 * Utility functions for snapshot time-travel validation and diffing.
 * Shared between the module and test files.
 */

/** Check if a value is a plain JSON-serializable object (not null, not array) */
export function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Check if a value is a valid JSON primitive or nested structure */
export function isJsonValue(value, level = 0) {
  if (level > 10) return false;
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 64 && value.every((entry) => isJsonValue(entry, level + 1));
  if (!isObject(value) || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) return false;
  const entries = Object.values(value);
  return entries.length <= 64 && entries.every((entry) => isJsonValue(entry, level + 1));
}

/** Validate a snapshot record: must have a string label and a JSON-serializable state */
export function validSnapshot(record) {
  if (!isObject(record)) return false;
  if (typeof record.label !== "string") return false;
  if (record.label.trim().length === 0) return false;
  if (record.label.length > 100) return false;
  if (!isObject(record.state)) return false;
  if (!isJsonValue(record.state)) return false;
  // Reject states that are too large to be practical
  const stateJson = JSON.stringify(record.state);
  if (stateJson.length > 100000) return false;
  return true;
}

/** Compute a property-level diff between two snapshot states. */
export function computeDiff(previous, next) {
  const changes = [];
  function walk(before, after, path) {
    if (isObject(before) && isObject(after)) {
      const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
      for (const key of keys) {
        walk(
          Object.hasOwn(before, key) ? before[key] : undefined,
          Object.hasOwn(after, key) ? after[key] : undefined,
          [...path, key],
        );
      }
    } else if (JSON.stringify(before) !== JSON.stringify(after)) {
      changes.push({ path, before, after });
    }
  }
  walk(previous, next, []);
  return changes;
}

/** Serialize a diff list into a human-readable string. */
export function serializeDiff(diff) {
  if (!diff.length) return "No changes from previous snapshot.";
  const lines = diff.map(c => {
    const pathStr = c.path.join(".") || "State";
    if (c.before !== undefined && c.after !== undefined) {
      return `${pathStr}: changed from ${JSON.stringify(c.before)} to ${JSON.stringify(c.after)}`;
    }
    if (c.before !== undefined) {
      return `${pathStr}: removed ${JSON.stringify(c.before)}`;
    }
    return `${pathStr}: added ${JSON.stringify(c.after)}`;
  });
  return lines.join("\n");
}