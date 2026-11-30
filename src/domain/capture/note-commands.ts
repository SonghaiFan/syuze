import type { NoteWrite, SavedNote } from "./notes";

interface Command { id: string; notes: NoteWrite[]; next?: NoteWrite[] }
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
const content = (notes: NoteWrite[]) => JSON.stringify(notes.map(({ version: _version, ...note }) => note));

/** Recover an uncertain write by receipt before saving newer text. Never discard the newer draft. */
export async function saveNoteCommand(storage: Storage, key: string, notes: NoteWrite[], send: (command: Command) => Promise<SavedNote[]>) {
  const pending = storage.getItem(key);
  if (!pending && !notes.length) return [];
  let command: Command = pending ? JSON.parse(pending) : { id: crypto.randomUUID(), notes };
  if (pending && notes.length) command.next = content(notes) !== content(command.notes) ? notes : undefined;
  const results = new Map<string, SavedNote>();
  for (;;) {
    storage.setItem(key, JSON.stringify(command));
    const saved = await send(command);
    saved.forEach(note => results.set(note.capture_id, note));
    if (!command.next) { storage.removeItem(key); return [...results.values()]; }
    command = {
      id: crypto.randomUUID(),
      notes: command.next.map(note => ({ ...note, version: results.get(note.captureId)?.version ?? note.version })),
    };
  }
}
