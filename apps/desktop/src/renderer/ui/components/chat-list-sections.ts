/**
 * Sidebar chat sections: Pinned, one per project folder (the workspace a chat
 * works in, like Codex), the remaining chats, and Archived.
 */

export type ChatRecord = Record<string, unknown>;

export type ChatSection = {
  kind: 'pinned' | 'project' | 'chats' | 'archived';
  /** Stable key; a project's is its folder path. */
  key: string;
  label: string;
  /** Full folder path, for projects. */
  path?: string;
  /** True when the folder is a Studio film and the label is the film's name. */
  film?: boolean;
  conversations: ChatRecord[];
};

/** The name of the folder the main process keeps Studio films in (main/studio/store.ts: STUDIO_DIR). */
const STUDIO_FOLDER_NAME = 'studio';

/** Folder name (the film's id) to the film's name, from the Studio film list. */
export function filmNameMap(films: readonly { id: string; name: string }[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const film of films) {
    const name = film.name.trim();
    if (film.id && name) names.set(film.id, name);
  }
  return names;
}

/**
 * The film's name when `folder` is a Studio film folder: its parent folder is
 * the Studio folder and its own name is a known film. Null for any other folder.
 */
export function studioFilmName(folder: string, filmNames: ReadonlyMap<string, string> | undefined): string | null {
  if (!filmNames || filmNames.size === 0) return null;
  const parts = folder.split(/[\\/]/).filter(Boolean);
  if (parts.length < 2 || parts[parts.length - 2] !== STUDIO_FOLDER_NAME) return null;
  const id = parts[parts.length - 1];
  if (id === undefined) return null;
  return filmNames.get(id) || null;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** When a chat was last active: its last update, else when it was made. */
export function updatedAt(conv: ChatRecord): number {
  return num(conv.updatedAt) || num(conv.createdAt);
}

function idOf(conv: ChatRecord): string {
  return String(conv.id ?? '');
}

/** Trailing separators off, so `/a/b/` and `/a/b` are one project. */
export function normalizeFolder(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return '';
  const trimmed = text.replace(/[\\/]+$/, '');
  return trimmed || text;
}

export function folderName(folder: string): string {
  const parts = folder.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? folder;
}

/** Newest activity first; ties by creation, then id. */
export function compareByActivity(left: ChatRecord, right: ChatRecord): number {
  const delta = updatedAt(right) - updatedAt(left);
  if (delta !== 0) return delta;
  const created = num(right.createdAt) - num(left.createdAt);
  if (created !== 0) return created;
  return idOf(left).localeCompare(idOf(right));
}

/** The folder a chat belongs under, or '' for the app's default workspace. */
export function projectFolder(conv: ChatRecord, defaultWorkspace: string): string {
  const folder = normalizeFolder(conv.workspacePath);
  if (!folder) return '';
  return folder === normalizeFolder(defaultWorkspace) ? '' : folder;
}

export function buildChatSections(
  conversations: readonly ChatRecord[],
  options: { defaultWorkspace: string; filmNames?: ReadonlyMap<string, string> | undefined },
): ChatSection[] {
  const pinned: ChatRecord[] = [];
  const archived: ChatRecord[] = [];
  const loose: ChatRecord[] = [];
  const projects = new Map<string, ChatRecord[]>();

  for (const conv of conversations) {
    if (num(conv.archivedAt)) { archived.push(conv); continue; }
    if (num(conv.pinnedAt)) { pinned.push(conv); continue; }
    const folder = projectFolder(conv, options.defaultWorkspace);
    if (!folder) { loose.push(conv); continue; }
    const list = projects.get(folder) ?? [];
    list.push(conv);
    projects.set(folder, list);
  }

  const sections: ChatSection[] = [];

  if (pinned.length > 0) {
    // Most recently pinned on top.
    pinned.sort((a, b) => num(b.pinnedAt) - num(a.pinnedAt) || compareByActivity(a, b));
    sections.push({ kind: 'pinned', key: 'pinned', label: 'Pinned', conversations: pinned });
  }

  // Two folders with one name read as "name · parent".
  const nameCounts = new Map<string, number>();
  for (const folder of projects.keys()) {
    // A film reads by its own name, so its folder name clashes with nothing.
    if (studioFilmName(folder, options.filmNames) !== null) continue;
    const name = folderName(folder);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const projectSections = [...projects.entries()].map(([folder, list]): ChatSection => {
    list.sort(compareByActivity);
    const film = studioFilmName(folder, options.filmNames);
    if (film !== null) {
      return { kind: 'project', key: folder, label: film, path: folder, film: true, conversations: list };
    }
    const name = folderName(folder);
    const parent = folderName(folder.slice(0, Math.max(0, folder.length - name.length)).replace(/[\\/]+$/, ''));
    const label = (nameCounts.get(name) ?? 0) > 1 && parent ? `${name} · ${parent}` : name;
    return { kind: 'project', key: folder, label, path: folder, conversations: list };
  });
  projectSections.sort((a, b) => compareByActivity(a.conversations[0]!, b.conversations[0]!));
  sections.push(...projectSections);

  if (loose.length > 0) {
    loose.sort(compareByActivity);
    sections.push({ kind: 'chats', key: 'chats', label: 'Chats', conversations: loose });
  }

  if (archived.length > 0) {
    archived.sort((a, b) => num(b.archivedAt) - num(a.archivedAt) || compareByActivity(a, b));
    sections.push({ kind: 'archived', key: 'archived', label: 'Archived', conversations: archived });
  }

  return sections;
}
