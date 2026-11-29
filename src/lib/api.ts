import { invoke } from "@tauri-apps/api/core";

export type EntryKind = "note" | "image" | "mixed" | "pdf";

export interface EntryMeta {
  id: string;
  /** File name on disk, e.g. "2026-08-23_141201" */
  name: string;
  /** Absolute path to main file (markdown note or screenshot) */
  path: string;
  /** Absolute paths to all screenshot images attached to this entry */
  imagePaths: string[];
  kind: EntryKind;
  /** Unix ms timestamp, from the file's modified time */
  modified: number;
  /** First chars of the note; undefined if no note */
  preview?: string;
  /** Whether the note is pinned to the top */
  pinned: boolean;
  /** Whether the note was created or managed by AI */
  isAi?: boolean;
  /** List of tag names assigned to this entry */
  tags?: string[];
  /** Id of the parent note when nested one level below another note */
  parentId?: string | null;
}

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  isAi?: boolean;
}

export interface SearchResultItem {
  project: string;
  entry: EntryMeta;
  matchedSnippet: string;
}

/** Lists project folder names. Creates "inbox" automatically on first run. */
export function listProjects(): Promise<string[]> {
  return invoke("list_projects");
}

export function createProject(name: string): Promise<void> {
  return invoke("create_project", { name });
}

export function renameProject(oldName: string, newName: string): Promise<void> {
  return invoke("rename_project", { oldName, newName });
}

export function deleteProject(name: string): Promise<void> {
  return invoke("delete_project", { name });
}

/** Opens a project's folder in the native Windows File Explorer. */
export function openProjectFolder(name: string): Promise<void> {
  return invoke("open_project_folder", { name });
}

export function listEntries(project: string): Promise<EntryMeta[]> {
  return invoke("list_entries", { project });
}

/** Saves custom drag-and-drop order of entries in a project. */
export function reorderEntries(project: string, orderedIds: string[]): Promise<void> {
  return invoke("reorder_entries", { project, orderedIds });
}

/** Exports clean LLM-optimized project context Markdown. */
export function exportAiContext(project: string): Promise<string> {
  return invoke("export_ai_context", { project });
}

/** Toggles pin status of an entry in a project. */
export function togglePinEntry(project: string, entryId: string): Promise<boolean> {
  return invoke("toggle_pin_entry", { project, entryId });
}

/** Lists todos in a project's todos.md file. */
export function listTodos(project: string): Promise<TodoItem[]> {
  return invoke("list_todos", { project });
}

/** Adds a new todo to a project. */
export function addTodo(project: string, text: string): Promise<void> {
  return invoke("add_todo", { project, text });
}

/** Toggles done status of a todo. */
export function toggleTodo(project: string, id: string, done: boolean): Promise<void> {
  return invoke("toggle_todo", { project, id, done });
}

/** Deletes a todo item. */
export function deleteTodo(project: string, id: string): Promise<void> {
  return invoke("delete_todo", { project, id });
}

/** Saves a text note as a timestamped .md file inside the project folder. */
export function saveNote(project: string, content: string): Promise<string> {
  return invoke("save_note", { project, content });
}

/**
 * Saves a screenshot. `pngBase64` should be the raw base64 payload
 * (no "data:image/png;base64," prefix).
 */
export function saveScreenshot(project: string, pngBase64: string): Promise<string> {
  return invoke("save_screenshot", { project, pngBase64 });
}

/** Saves text and/or multiple screenshots together in the specified project. */
export function saveCapture(
  project: string,
  text?: string,
  images?: string[]
): Promise<void> {
  return invoke("save_capture", {
    project,
    text: text || null,
    images: images || null,
  });
}

/** Attaches a new screenshot image to an existing note entry. */
export function attachImageToEntry(
  entryPath: string,
  pngBase64: string
): Promise<string> {
  return invoke("attach_image_to_entry", { entryPath, pngBase64 });
}

/** Deletes a single image file. */
export function deleteImageFile(path: string): Promise<void> {
  return invoke("delete_image_file", { path });
}

/** Reads the text content of a note. */
export function readNote(path: string): Promise<string> {
  return invoke("read_note", { path });
}

/**
 * Updates the text content of a note. When `expectedModified` is given and the file was
 * changed meanwhile (e.g. by an AI agent), the backend rejects with a "CONFLICT" error.
 */
export function updateNote(path: string, content: string, expectedModified?: number | null): Promise<void> {
  return invoke("update_note", { path, content, expectedModified: expectedModified ?? null });
}

/** Last-modified time (ms) of a note file, used as its version for conflict detection. */
export function noteModified(path: string): Promise<number> {
  return invoke("note_modified", { path });
}

/** Deletes a note or image entry (and its linked screenshots if any). */
export function deleteEntry(path: string, imagePaths?: string[]): Promise<void> {
  return invoke("delete_entry", { path, imagePaths: imagePaths || null });
}

/** Performs high-speed search across note contents and names in one or all projects. */
export function searchEntries(
  query: string,
  project?: string
): Promise<SearchResultItem[]> {
  return invoke("search_entries", { query, project: project || null });
}

/** Opens an entry's file with the OS default application. */
export function openEntry(path: string): Promise<void> {
  return invoke("open_entry", { path });
}

export interface McpLogEntry {
  id: string;
  timestamp: number;
  tool: string;
  project: string;
  details: string;
  /** English wording of `details`, when the MCP server provided one */
  detailsEn?: string | null;
}

export interface ProjectPermOverride {
  allowAiEdit?: string;
  allowAiDelete?: string;
}

export interface TrashItem {
  file: string;
  original: string;
  preview: string;
  deletedAt: number;
  deletedBy: string;
  tags: string[];
}

export interface McpStatus {
  isConfigured: boolean;
  allowedAll: boolean;
  allowedProjects: string[];
  isLiveProcessing: boolean;
  detectedClient?: string;
  lastActiveTime?: number;
  blockedProjects: string[];
  aiProjects: string[];
  allowAiEdit: string;
  allowAiDelete: string;
  projectOverrides: Record<string, ProjectPermOverride>;
  serverScriptPath?: string;
  logs: McpLogEntry[];
}

/** Returns live MCP status, allowed projects, and recent activity logs. */
export function getMcpStatus(): Promise<McpStatus> {
  return invoke("get_mcp_status");
}

/** Toggles AI access for a specific project. Returns true if now allowed, false if blocked. */
export function toggleProjectMcpAccess(project: string): Promise<boolean> {
  return invoke("toggle_project_mcp_access", { project });
}

/** Updates an AI permission setting (e.g. allowAiEdit, allowAiDelete). */
export function setMcpPermissionSetting(key: string, value: string): Promise<void> {
  return invoke("set_mcp_permission_setting", { key, value });
}

/** Clears all MCP activity logs. */
export function clearMcpLogs(): Promise<void> {
  return invoke("clear_mcp_logs");
}

/** Gets the currently registered global shortcut for the Pipe capture window. */
export function getCaptureShortcut(): Promise<string> {
  return invoke("get_capture_shortcut");
}

/** Updates the global capture shortcut. Returns the registered shortcut string or throws on failure. */
export function updateCaptureShortcut(newShortcut: string): Promise<string> {
  return invoke("update_capture_shortcut", { newShortcut });
}

/** Returns the project's tag definitions (name -> hex color). */
export function getProjectTags(project: string): Promise<Record<string, string>> {
  return invoke("get_project_tags", { project });
}

/** Updates tags for a specific entry and optionally saves new tag color definitions. */
export function setEntryTags(
  project: string,
  entryId: string,
  tags: string[],
  definitions: Record<string, string>
): Promise<void> {
  return invoke("set_entry_tags", { project, entryId, tags, definitions });
}

/** Deletes a tag definition and removes it from all entries in the project. */
export function deleteProjectTag(project: string, name: string): Promise<void> {
  return invoke("delete_project_tag", { project, name });
}

/** Sets one per-project AI permission override; `value` null follows the global setting. */
export function setProjectPermissionOverride(
  project: string,
  key: "allowAiEdit" | "allowAiDelete",
  value: string | null
): Promise<void> {
  return invoke("set_project_permission_override", { project, key, value });
}

/** Removes all permission overrides of a project. */
export function clearProjectPermissionOverride(project: string): Promise<void> {
  return invoke("clear_project_permission_override", { project });
}

/** Lists notes the AI moved to the project's trash. */
export function listTrash(project: string): Promise<TrashItem[]> {
  return invoke("list_trash", { project });
}

export function restoreTrashItem(project: string, file: string): Promise<void> {
  return invoke("restore_trash_item", { project, file });
}

export function purgeTrashItem(project: string, file: string): Promise<void> {
  return invoke("purge_trash_item", { project, file });
}

/** Nests a note under another note (single level); `parentId` null makes it top-level again. */
export function setEntryParent(project: string, entryId: string, parentId: string | null): Promise<void> {
  return invoke("set_entry_parent", { project, entryId, parentId });
}

export interface TrashSettings {
  enabled: boolean;
  days: number;
  maxItems: number;
}

/** Permanently removes everything in a project's trash; returns how many notes were removed. */
export function emptyTrash(project: string): Promise<number> {
  return invoke("empty_trash", { project });
}

/** App-wide automatic trash cleanup policy. */
export function getTrashSettings(): Promise<TrashSettings> {
  return invoke("get_trash_settings");
}

export function setTrashSettings(enabled: boolean, days: number, maxItems: number): Promise<TrashSettings> {
  return invoke("set_trash_settings", { enabled, days, maxItems });
}

export interface ExportResult {
  path: string;
  fileCount: number;
}

export interface InspectResult {
  projectName: string;
  fileCount: number;
  exportedAt: number;
  /** Local project that is the same project (shared earlier) */
  matchById: string | null;
  /** Local project with the same name but another identity */
  matchByName: string | null;
}

export interface MergeSummary {
  added: number;
  updated: number;
  conflicts: number;
  skipped: number;
}

export interface ImportResult {
  project: string;
  summary: MergeSummary;
}

/** Exports a project as a single .mindpipe file (saved to the Downloads folder). */
export function exportProject(project: string): Promise<ExportResult> {
  return invoke("export_project", { project });
}

/** Reads a .mindpipe file (base64) and reports which local project it belongs to. */
export function inspectBundle(dataB64: string): Promise<InspectResult> {
  return invoke("inspect_bundle", { dataB64 });
}

/** Imports a bundle: mode "merge" into `target`, or "new" as a new project. Never overwrites. */
export function importBundle(dataB64: string, mode: "merge" | "new", target?: string): Promise<ImportResult> {
  return invoke("import_bundle", { dataB64, mode, target: target ?? null });
}

export function revealInFolder(path: string): Promise<void> {
  return invoke("reveal_in_folder", { path });
}

/** Keeps the tray menu text in the UI language. */
export function setTrayLanguage(lang: string): Promise<void> {
  return invoke("set_tray_language", { lang });
}

export interface StartupStatus {
  /** Whether the OS launches MindPipe at login */
  enabled: boolean;
  /** When launched at login, stay in the tray instead of opening the window */
  startHidden: boolean;
  /** False in development builds */
  supported: boolean;
}

export function getStartupSettings(): Promise<StartupStatus> {
  return invoke("get_startup_settings");
}

export function setStartupSettings(enabled: boolean, startHidden: boolean): Promise<StartupStatus> {
  return invoke("set_startup_settings", { enabled, startHidden });
}
