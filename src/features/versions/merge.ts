/* ============================================================
 * Modifiche campo per campo — funzioni PURE.
 *
 * Chi salva non riscrive il documento: dichiara cosa ha cambiato rispetto
 * alla copia da cui è partito. Ciò che nel frattempo hanno cambiato gli
 * altri resta; se il campo è lo stesso, è un conflitto.
 * Un campo annidato si indica col percorso: "fields.goals".
 * ============================================================ */

/** Mappe di cui si confrontano le singole chiavi. */
const NESTED = ["fields", "chronicle", "sheet"];

type Doc = Record<string, unknown>;
/** Percorso → valore nuovo; `undefined` toglie il campo. */
export type Changes = Map<string, unknown>;

const isMap = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Confronto per contenuto, indifferente all'ordine delle chiavi. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return (a ?? null) === (b ?? null);
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameValue(item, b[index]))
    );
  }
  if (!isMap(a) || !isMap(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => sameValue(a[key], b[key]));
}

export function readPath(source: object, path: string): unknown {
  const [head, ...rest] = path.split(".");
  const value = (source as Doc)[head];
  if (rest.length === 0) return value;
  return isMap(value) ? value[rest.join(".")] : undefined;
}

/** Ciò che `patch` cambia davvero rispetto alla copia di partenza. */
export function changesFrom(base: object, patch: object): Changes {
  const changes: Changes = new Map();
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const before = (base as Doc)[key];
    if (NESTED.includes(key) && isMap(value)) {
      const old = isMap(before) ? before : {};
      for (const sub of new Set([...Object.keys(old), ...Object.keys(value)])) {
        if (!sameValue(old[sub], value[sub])) {
          changes.set(`${key}.${sub}`, value[sub]);
        }
      }
    } else if (!sameValue(before, value)) {
      changes.set(key, value);
    }
  }
  return changes;
}

/** Il documento con le modifiche applicate. */
export function applyChanges<T extends object>(source: T, changes: Changes): T {
  const next: Doc = { ...(source as Doc) };
  for (const [path, value] of changes) {
    const [head, ...rest] = path.split(".");
    if (rest.length === 0) {
      next[head] = value;
      continue;
    }
    const map: Doc = isMap(next[head]) ? { ...(next[head] as Doc) } : {};
    if (value === undefined || value === null) delete map[rest.join(".")];
    else map[rest.join(".")] = value;
    next[head] = map;
  }
  return next as T;
}

export interface Conflict {
  path: string;
  mine: unknown;
  theirs: unknown;
}

/** Gli stessi campi sono stati cambiati, in modo diverso, da qualcun altro. */
export class ConflictError extends Error {
  constructor(
    readonly conflicts: Conflict[],
    readonly changes: Changes
  ) {
    super("Nel frattempo qualcun altro ha cambiato gli stessi campi.");
    this.name = "ConflictError";
  }
}

export function findConflicts(
  current: object,
  base: object,
  changes: Changes
): Conflict[] {
  const conflicts: Conflict[] = [];
  for (const [path, mine] of changes) {
    const theirs = readPath(current, path);
    if (!sameValue(theirs, readPath(base, path)) && !sameValue(theirs, mine)) {
      conflicts.push({ path, mine, theirs });
    }
  }
  return conflicts;
}
