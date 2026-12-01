/** Upload ownership outlives the visible photo list (including removed uploads). */
export class EditUploads {
  private unsaved = new Set<string>();
  private dropped = new Set<string>();

  add(id: string) { this.unsaved.add(id); }
  ids() { return [...this.unsaved]; }
  drop(id: string) { this.dropped.add(id); }
  isDropped(id: string) { return this.dropped.has(id); }
  abandon() {
    for (const id of this.unsaved) this.dropped.add(id);
    return this.ids();
  }
  commit(ids: string[]) {
    for (const id of ids) this.unsaved.delete(id);
  }
}

type CleanupQueue = Record<string, number>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const CLEANUP_RETRY_DELAY = 60_000;

/** Only cleanup intents go in this journal, never uploads in another live editor. */
export function readEditCleanup(raw: string | null): CleanupQueue {
  try {
    const value = JSON.parse(raw ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).flatMap(([id, at]) =>
      UUID.test(id) && typeof at === "number" && Number.isFinite(at) ? [[id, at]] : []));
  } catch {
    return {};
  }
}

export function queueEditCleanup(raw: string | null, ids: string[], now: number): CleanupQueue {
  const queue = readEditCleanup(raw);
  for (const id of ids) queue[id] ??= now;
  return queue;
}
