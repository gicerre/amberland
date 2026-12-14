import type {
  CharacterHistoryEntry,
  Entity,
  FieldValue,
} from "@/types/entities";

/* ============================================================
 * Avvenimenti di una voce del mondo — funzioni PURE.
 *
 * Lo stato di una voce si sovrascrive; qui se ne conserva la storia, in
 * `fields.milestones`, sul documento stesso. Le Cronache la leggono per
 * sapere COSA è successo e QUANDO: nomi e descrizioni restano sulla voce
 * e non vengono mai copiati. Vedi docs/CRONACHE.md.
 *
 * Sta dentro `fields` perché è l'unica parte delle missioni che le Rules
 * lasciano scrivere ai giocatori, e sono loro ad accettarle.
 * ============================================================ */

export type MilestoneKind = "reveal" | "status" | "party" | "level";

export interface Milestone {
  kind: MilestoneKind;
  /** Istante reale, in millisecondi: serve solo a ordinare. */
  at: number;
  /** Stato, livello o appartenenza prima e dopo. */
  from?: string;
  to?: string;
}

export type Milestones = Record<string, Milestone>;

/** Tornare indietro entro questo tempo è una correzione, non un fatto. */
const CORRECTION_MS = 10 * 60_000;

const PLAYER_VISIBLE = ["PUBLIC", "PARTY_ONLY"];

type Source = Pick<Entity, "type" | "visibility" | "fields" | "history">;
type Patch = Partial<Pick<Entity, "visibility" | "fields">>;

const text = (value: FieldValue | undefined) =>
  value === undefined || value === null ? "" : String(value);

const byTime = (a: [string, Milestone], b: [string, Milestone]) =>
  a[1].at - b[1].at || a[0].localeCompare(b[0]);

/** Voci di storico scritte dall'app, senza parole di chi gioca. */
export function isAutomaticHistory(entry: CharacterHistoryEntry): boolean {
  if (entry.detail) return false;
  switch (entry.type) {
    case "DEATH":
      return entry.title === "Morte";
    case "RESURRECTION":
      return entry.title === "Resurrezione";
    case "STATUS":
      return entry.title === "Cambio di stato";
    case "LEVEL_UP":
      return /^Salito a livello \d+$/.test(entry.title);
    case "NOTE":
      return ["Riposo lungo", "Convertito in scheda completa"].includes(entry.title);
    default:
      return false;
  }
}

/** Aggiunge un passaggio di stato, o annulla il precedente se lo disfa. */
function pushStatus(
  list: Milestones,
  kind: "status" | "party",
  from: string,
  to: string,
  at: number
) {
  const last = Object.entries(list)
    .filter(([, milestone]) => milestone.kind === kind)
    .sort(byTime)
    .at(-1);
  if (last && last[1].from === to && at - last[1].at < CORRECTION_MS) {
    delete list[last[0]];
    return;
  }
  list[`${at}-${kind}`] = { kind, at, from, to };
}

/**
 * Ciò che si può ricostruire delle voci nate prima di `milestones`: date
 * delle missioni e storico dei personaggi. I passaggi di cui non si conosce
 * l'esito restano fuori.
 */
function inheritedMilestones(entity: Source): Milestones {
  const list: Milestones = {};
  const status = text(entity.fields.status);

  if (entity.type === "quest") {
    const started = Date.parse(text(entity.fields.startedAt));
    const ended = Date.parse(text(entity.fields.completedAt));
    const closed = status === "COMPLETED" || status === "FAILED";
    if (started && (closed || status === "ACTIVE")) {
      list[`${started}-status`] = { kind: "status", at: started, to: "ACTIVE" };
    }
    if (ended && closed) {
      list[`${ended}-status`] = { kind: "status", at: ended, to: status };
    }
  }

  if (entity.type === "character") {
    const entries = (entity.history ?? [])
      .filter((entry) => isAutomaticHistory(entry) && entry.type !== "NOTE")
      .map((entry) => ({ ...entry, at: Date.parse(entry.date) }))
      .filter((entry) => entry.at)
      .sort((a, b) => a.at - b.at);
    const lastStatus = entries.filter((entry) => entry.type !== "LEVEL_UP").at(-1);
    for (const entry of entries) {
      if (entry.type === "LEVEL_UP") {
        const to = entry.title.replace(/\D/g, "");
        list[`${entry.at}-level`] = { kind: "level", at: entry.at, to };
      } else if (entry.type === "DEATH") {
        pushStatus(list, "status", "ALIVE", "DEAD", entry.at);
      } else if (entry.type === "RESURRECTION") {
        pushStatus(list, "status", "DEAD", "ALIVE", entry.at);
      } else if (entry === lastStatus && status) {
        list[`${entry.at}-status`] = { kind: "status", at: entry.at, to: status };
      }
    }
  }
  return list;
}

/** Gli avvenimenti di una voce, registrati o ricostruiti. */
export function readMilestones(entity: Source): Milestones {
  const saved = entity.fields.milestones;
  return saved && typeof saved === "object"
    ? (saved as Milestones)
    : inheritedMilestones(entity);
}

/** In ordine di tempo, con la loro chiave stabile. */
export function listMilestones(
  milestones: Milestones
): (Milestone & { id: string })[] {
  return Object.entries(milestones)
    .sort(byTime)
    .map(([id, milestone]) => ({ ...milestone, id }));
}

/**
 * Gli avvenimenti dopo una modifica, confrontando il documento com'è ora
 * con ciò che si sta per scrivere. Ritorna null se non è successo nulla.
 */
export function nextMilestones(
  current: Source,
  patch: Patch,
  at: number
): Milestones | null {
  // Le pagine del libro non registrano sé stesse.
  if (current.type === "chronicle") return null;
  const before = readMilestones(current);
  const next: Milestones = { ...before };

  if (patch.visibility && patch.visibility !== current.visibility) {
    const was = PLAYER_VISIBLE.includes(current.visibility);
    const is = PLAYER_VISIBLE.includes(patch.visibility);
    const reveal = Object.entries(next).find(([, item]) => item.kind === "reveal");
    if (!was && is && !reveal) {
      next[`${at}-reveal`] = { kind: "reveal", at };
    } else if (was && !is && reveal && at - reveal[1].at < CORRECTION_MS) {
      delete next[reveal[0]];
    }
  }

  if (patch.fields) {
    const from = text(current.fields.status);
    const to = text(patch.fields.status);
    if (to && from !== to) pushStatus(next, "status", from, to, at);

    if (current.type === "character") {
      const wasMember = current.fields.partyMember === true;
      const isMember = patch.fields.partyMember === true;
      if (wasMember !== isMember) {
        pushStatus(next, "party", wasMember ? "IN" : "OUT", isMember ? "IN" : "OUT", at);
      }
    }

    if (current.fields.kind === "PC") {
      const was = Number(current.fields.level ?? 0);
      const is = Number(patch.fields.level ?? 0);
      if (is > was && was > 0) {
        next[`${at}-level`] = { kind: "level", at, from: String(was), to: String(is) };
      } else if (is < was) {
        // Livello corretto all'indietro: il passaggio non è mai avvenuto.
        for (const [id, item] of Object.entries(next)) {
          if (item.kind === "level" && Number(item.to) > is) delete next[id];
        }
      }
    }
  }

  const keys = (list: Milestones) => Object.keys(list).sort().join();
  return keys(before) === keys(next) ? null : next;
}
