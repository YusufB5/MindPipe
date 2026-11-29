import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  createProject,
  renameProject,
  deleteProject,
  deleteEntry,
  listEntries,
  listProjects,
  openEntry,
  openProjectFolder,
  readNote,
  saveNote,
  saveCapture,
  updateNote,
  searchEntries,
  attachImageToEntry,
  deleteImageFile,
  togglePinEntry,
  reorderEntries,
  exportAiContext,
  listTodos,
  addTodo,
  toggleTodo,
  deleteTodo,
  getMcpStatus,
  toggleProjectMcpAccess,
  setMcpPermissionSetting,
  setProjectPermissionOverride,
  setEntryParent,
  noteModified,
  getStartupSettings,
  setStartupSettings,
  type StartupStatus,
  setTrayLanguage,
  exportProject,
  inspectBundle,
  importBundle,
  revealInFolder,
  type ExportResult,
  type InspectResult,
  type ImportResult,
  emptyTrash,
  getTrashSettings,
  setTrashSettings,
  type TrashSettings,
  clearProjectPermissionOverride,
  listTrash,
  restoreTrashItem,
  purgeTrashItem,
  type TrashItem,
  clearMcpLogs,
  getCaptureShortcut,
  updateCaptureShortcut,
  getProjectTags,
  setEntryTags,
  deleteProjectTag,
  type EntryMeta,
  type TodoItem,
  type SearchResultItem,
  type McpStatus,
} from "./lib/api";
import { imageToPngDataUrl, listenForFileDrops, readDroppedFiles } from "./lib/dropFiles";
import { bytesToBase64, importBlankPage, importPdfBytes, importPdfFromPath } from "./lib/pdfInk";

// pdf.js and pdf-lib are only downloaded when a PDF is opened.
const PdfAnnotator = lazy(() => import("./PdfAnnotator"));
import { extractImageFromPasteEvent, stripDataUrlPrefix } from "./lib/clipboardImage";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getVersion } from "@tauri-apps/api/app";
import {
  checkForUpdate,
  formatReleaseNotes,
  RECHECK_INTERVAL_MS,
  isUpdateCheckEnabled,
  setUpdateCheckEnabled,
  skipUpdateVersion,
  type UpdateInfo,
} from "./lib/updateCheck";
import {
  type Language,
  type ThemeId,
  translations,
  getInitialLanguage,
  getInitialTheme,
  applyTheme,
} from "./lib/i18n";

const appWindow = getCurrentWindow();

function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function renderDevLogContent(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const lines = trimmed.split("\n");
  return (
    <div className="devlog-text">
      {lines.map((line, i) => {
        const l = line.trim();
        if (l.startsWith("### ")) {
          return <h4 key={i} className="devlog-h3">{l.substring(4)}</h4>;
        }
        if (l.startsWith("## ")) {
          return <h3 key={i} className="devlog-h2">{l.substring(3)}</h3>;
        }
        if (l.startsWith("# ")) {
          return <h2 key={i} className="devlog-h1">{l.substring(2)}</h2>;
        }
        if (l.startsWith("- ") || l.startsWith("* ")) {
          return (
            <div key={i} className="devlog-bullet">
              <span className="devlog-bullet-dot">•</span>
              <span>{l.substring(2)}</span>
            </div>
          );
        }
        if (!l) {
          return <div key={i} className="devlog-spacer" />;
        }
        return (
          <p key={i} className="devlog-p">
            {line}
          </p>
        );
      })}
    </div>
  );
}

function AiSparkleIcon({ size = 11, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={`ai-sparkle-icon ${className}`}
      aria-hidden="true"
    >
      <path d="M12 2Q12 12 2 12Q12 12 12 22Q12 12 22 12Q12 12 12 2Z" />
    </svg>
  );
}

const TAG_PALETTE = [
  "#ef4444", // Red (Bug)
  "#f97316", // Orange
  "#f59e0b", // Amber (Optimization)
  "#10b981", // Emerald (Feature)
  "#06b6d4", // Cyan
  "#3b82f6", // Blue (Info/Doc)
  "#8b5cf6", // Purple (Idea)
  "#ec4899", // Pink (UI/UX)
];

export default function Dashboard() {
  const [projects, setProjects] = useState<string[]>([]);
  const [active, setActive] = useState<string>("inbox");
  const [entries, setEntries] = useState<EntryMeta[]>([]);
  const [newProjectName, setNewProjectName] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [renamingProject, setRenamingProject] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  async function commitRenameProject() {
    const oldName = renamingProject;
    const newName = renameValue.trim();
    setRenamingProject(null);
    if (!oldName || !newName || newName === oldName) return;
    try {
      await renameProject(oldName, newName);
      if (active === oldName) setActive(newName);
      await refreshProjects();
    } catch (err) {
      alert(`${t("renameProject")}: ${errorText(err)}`);
    }
  }
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("mindpipe_sidebar_width"));
    return saved >= 180 && saved <= 600 ? saved : 230;
  });

  function startSidebarResize(e: React.MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    let latest = startW;
    const onMove = (ev: MouseEvent) => {
      latest = Math.min(600, Math.max(180, startW + ev.clientX - startX));
      setSidebarWidth(latest);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      localStorage.setItem("mindpipe_sidebar_width", String(latest));
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }
  const [loading, setLoading] = useState(true);

  // Version (file mtime) of the note currently being edited, for external-change detection
  const inlineBaseVersionRef = useRef<number | null>(null);
  const [editorBaseVersion, setEditorBaseVersion] = useState<number | null>(null);

  // Note hierarchy state
  const [pointerNestIndex, setPointerNestIndex] = useState<number | null>(null);
  const nestIndexRef = useRef<number | null>(null);
  // Sub-notes are hidden by default; opened via the toggle, "read more" or after adding/nesting one.
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({});
  const [newNoteParentId, setNewNoteParentId] = useState<string | null>(null);

  // AI permission overrides + trash state
  const [overridePending, setOverridePending] = useState<string[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);

  // Startup (launch at login) settings
  const [startup, setStartup] = useState<StartupStatus>({ enabled: false, startHidden: true, supported: true });

  // Update notice (GitHub release check; notice only, no auto-install)
  const [appVersion, setAppVersion] = useState("");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateCheckOn, setUpdateCheckOn] = useState(isUpdateCheckEnabled);

  // Version the user chose "Later" for; not shown again until the app restarts.
  const dismissedUpdateRef = useRef<string | null>(null);

  // Check at startup, then re-evaluate hourly so a long-running app (tray/autostart) still notices
  // new releases. checkForUpdate caches, so GitHub itself is only contacted once per cache window.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    getVersion()
      .then((v) => {
        if (cancelled) return;
        setAppVersion(v);
        const run = async () => {
          const info = await checkForUpdate(v);
          if (!cancelled && info && info.version !== dismissedUpdateRef.current) setUpdateInfo(info);
        };
        run();
        timer = setInterval(run, RECHECK_INTERVAL_MS);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, []);

  function handleUpdateCheckToggle(enabled: boolean) {
    setUpdateCheckOn(enabled);
    setUpdateCheckEnabled(enabled);
    if (!enabled) setUpdateInfo(null);
  }

  async function openUpdatePage(url: string) {
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank");
    }
  }

  // Share / import between devices
  const [shareOpen, setShareOpen] = useState(false);
  const [shareExport, setShareExport] = useState<ExportResult | null>(null);
  const [shareImport, setShareImport] = useState<{ data: string; info: InspectResult } | null>(null);
  const [shareResult, setShareResult] = useState<ImportResult | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [trashSettings, setTrashSettingsState] = useState<TrashSettings>({ enabled: false, days: 30, maxItems: 100 });

  // Tagging state
  const [projectTags, setProjectTags] = useState<Record<string, string>>({});
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);
  const [tagModalEntry, setTagModalEntry] = useState<EntryMeta | null>(null);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState("#3b82f6");

  // View mode tab: "notes" | "todos"
  const [activeTab, setActiveTab] = useState<"notes" | "todos">("notes");

  // TODO state
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [newTodoText, setNewTodoText] = useState("");
  const [todosLoading, setTodosLoading] = useState(false);

  // AI Context status notification
  const [aiContextStatus, setAiContextStatus] = useState("");

  // Pointer-based card reordering state
  const [pointerDragIndex, setPointerDragIndex] = useState<number | null>(null);
  const [pointerDropIndex, setPointerDropIndex] = useState<number | null>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const rootEntries = entries.filter((e) => !e.parentId);
  const rootEntriesRef = useRef(rootEntries);
  rootEntriesRef.current = rootEntries;
  const isDraggingCardRef = useRef(false);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchScope, setSearchScope] = useState<"current" | "all">("current");
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Note editor & viewer modal state
  const [editingEntry, setEditingEntry] = useState<EntryMeta | null>(null);
  const [editorContent, setEditorContent] = useState("");
  const [editorLoading, setEditorLoading] = useState(false);
  const [editorStatus, setEditorStatus] = useState("");

  // Direct new note modal state
  const [isCreatingNote, setIsCreatingNote] = useState(false);
  const [newNoteContent, setNewNoteContent] = useState("");
  const [newNoteImages, setNewNoteImages] = useState<string[]>([]);

  // Lightbox state for full-size image viewing
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [pdfEntry, setPdfEntry] = useState<EntryMeta | null>(null);
  const [imageEdit, setImageEdit] = useState<string | null>(null);
  // Bumped after a picture is edited, so thumbnails and the lightbox reload it instead of using a cached copy.
  const [imgRev, setImgRev] = useState(0);
  const imgSrc = (p: string) => convertFileSrc(p) + (imgRev > 0 ? `?v=${imgRev}` : "");
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!addMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!addMenuRef.current?.contains(e.target as Node)) setAddMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAddMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [addMenuOpen]);

  // DevLog Stream states
  const [noteContents, setNoteContents] = useState<Record<string, string>>({});
  const [inlineEditingPath, setInlineEditingPath] = useState<string | null>(null);
  const [inlineDraftText, setInlineDraftText] = useState("");
  const [inlineStatus, setInlineStatus] = useState("");
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});

  // Settings & i18n states
  const [lang, setLang] = useState<Language>(getInitialLanguage);
  const [theme, setTheme] = useState<ThemeId>(getInitialTheme);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"appearance" | "shortcuts" | "about">("appearance");

  const t = <K extends keyof typeof translations.tr>(key: K): (typeof translations.tr)[K] => {
    return (translations[lang] as any)[key];
  };

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    setTrayLanguage(lang).catch(() => {});
  }, [lang]);

  function handleLanguageChange(newLang: Language) {
    setLang(newLang);
    localStorage.setItem("mindpipe_lang", newLang);
  }

  function handleThemeChange(newTheme: ThemeId) {
    setTheme(newTheme);
    applyTheme(newTheme);
  }

  // Shortcut customization state
  const [captureShortcut, setCaptureShortcut] = useState("Ctrl+Shift+N");
  const [isEditingShortcut, setIsEditingShortcut] = useState(false);
  const [shortcutDraft, setShortcutDraft] = useState("Ctrl+Shift+N");
  const [shortcutStatus, setShortcutStatus] = useState("");
  const [shortcutError, setShortcutError] = useState("");

  useEffect(() => {
    getCaptureShortcut()
      .then((sc) => {
        if (sc) {
          setCaptureShortcut(sc);
          setShortcutDraft(sc);
        }
      })
      .catch((err) => console.error("Could not get capture shortcut:", err));
  }, []);

  async function handleSaveCaptureShortcut(newVal?: string) {
    const toSave = (newVal !== undefined ? newVal : shortcutDraft).trim();
    if (!toSave) return;
    setShortcutError("");
    setShortcutStatus("");
    try {
      const updated = await updateCaptureShortcut(toSave);
      setCaptureShortcut(updated);
      setShortcutDraft(updated);
      setIsEditingShortcut(false);
      setShortcutStatus(t("shortcutSaved"));
      setTimeout(() => setShortcutStatus(""), 3000);
    } catch (err) {
      setShortcutError(String(err));
    }
  }

  async function handleResetCaptureShortcut() {
    await handleSaveCaptureShortcut("Ctrl+Shift+N");
  }

  // MCP Status & Logs state
  const [mcpStatus, setMcpStatus] = useState<McpStatus | null>(null);
  const [isMcpModalOpen, setIsMcpModalOpen] = useState(false);
  const [mcpClientTab, setMcpClientTab] = useState<"json" | "codex">("json");
  const [mcpConfigCopied, setMcpConfigCopied] = useState(false);

  function getMcpConfigSnippet(format: "json" | "codex", scriptPath?: string) {
    const rawPath = scriptPath || "<mcp-server.cjs yolu>";

    if (format === "codex") {
      // Codex CLI uses TOML (~/.codex/config.toml); single quotes = literal string, no escaping needed
      return `[mcp_servers.mindpipe]\ncommand = "node"\nargs = ['${rawPath}']`;
    }

    return JSON.stringify(
      {
        mcpServers: {
          mindpipe: {
            command: "node",
            args: [rawPath],
          },
        },
      },
      null,
      2
    );
  }

  async function handleCopyMcpConfig(snippet: string) {
    try {
      await navigator.clipboard.writeText(snippet);
      setMcpConfigCopied(true);
      setTimeout(() => setMcpConfigCopied(false), 2200);
    } catch (err) {
      alert(lang === "tr" ? `Kopyalanamadı: ${errorText(err)}` : `Copy failed: ${errorText(err)}`);
    }
  }

  async function refreshMcpStatus() {
    try {
      const status = await getMcpStatus();
      setMcpStatus(status);
    } catch (err) {
      console.error("MCP status error:", err);
    }
  }

  function isProjectMcpAllowed(projectName: string) {
    // The permission is a policy stored in mcp-permissions.json and enforced by the MCP server, so it
    // applies whether or not an AI client has been detected on this computer.
    if (!mcpStatus) return true;
    const clean = projectName.toLowerCase();
    if (mcpStatus.blockedProjects?.some((p) => p.toLowerCase() === clean)) {
      return false;
    }
    if (mcpStatus.allowedAll) return true;
    return mcpStatus.allowedProjects?.some((p) => p.toLowerCase() === clean) ?? false;
  }

  async function handleToggleProjectMcp(projectName: string, e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    try {
      await toggleProjectMcpAccess(projectName);
      await refreshMcpStatus();
    } catch (err) {
      alert(lang === "tr" ? `Erişim izni güncellenemedi: ${errorText(err)}` : `Failed to update permission: ${errorText(err)}`);
    }
  }

  async function handleClearMcpLogs() {
    try {
      await clearMcpLogs();
      await refreshMcpStatus();
    } catch (err) {
      alert(lang === "tr" ? `Loglar temizlenemedi: ${errorText(err)}` : `Failed to clear logs: ${errorText(err)}`);
    }
  }

  async function handleSetOverride(project: string, key: "allowAiEdit" | "allowAiDelete", value: string | null) {
    try {
      await setProjectPermissionOverride(project, key, value);
      await refreshMcpStatus();
    } catch (err) {
      alert(lang === "tr" ? `Yetki ayarı kaydedilemedi: ${errorText(err)}` : `Failed to save permission: ${errorText(err)}`);
    }
  }

  async function handleRemoveOverride(project: string) {
    setOverridePending((prev) => prev.filter((p) => p.toLowerCase() !== project.toLowerCase()));
    try {
      await clearProjectPermissionOverride(project);
      await refreshMcpStatus();
    } catch (err) {
      alert(lang === "tr" ? `İstisna kaldırılamadı: ${errorText(err)}` : `Failed to remove override: ${errorText(err)}`);
    }
  }

  async function refreshTrash() {
    try {
      setTrashItems(await listTrash(active));
    } catch {
      setTrashItems([]);
    }
  }

  // Backend errors are written in Turkish; show the known ones in the UI language.
  function errorText(err: unknown): string {
    const msg = String(err);
    const known: [string, string][] = [
      ["kendi alt notu", "errSelfParent"],
      ["zaten bir alt not", "errParentIsChild"],
      ["Alt notları olan", "errHasChildren"],
      ["başka bir işlem tarafından", "errProjectBusy"],
      ["Çöp kutusunda bulunamadı", "errNotInTrash"],
      ["yalnızca kurulu sürümde", "errStartupDev"],
      ["Hedef proje bulunamadı", "errProjectNotFound"],
      ["Proje bulunamadı", "errProjectNotFound"],
      ["Geçersiz proje adı", "errInvalidProjectName"],
      ["Proje adı geçersiz", "errInvalidProjectName"],
      ["Proje adı boş", "errInvalidProjectName"],
      ["Kısayol boş bırakılamaz", "errShortcutEmpty"],
      ["daha yeni bir MindPipe", "errBundleNewer"],
      ["Paket bozuk", "errBundleCorrupt"],
      ["Geçersiz paket", "errBundleInvalid"],
    ];
    for (const [needle, key] of known) {
      if (msg.includes(needle)) return t(key as Parameters<typeof t>[0]) as string;
    }
    return msg;
  }

  // ----- Dropping files onto the window: images go into the note composer, .txt/.md become notes -----
  const [dropActive, setDropActive] = useState(false);
  const [dropToast, setDropToast] = useState("");
  const dropToastTimer = useRef<number | undefined>(undefined);
  const dropHandlerRef = useRef<(paths: string[]) => void>(() => {});
  const modalOpenRef = useRef(false);
  modalOpenRef.current = Boolean(
    editingEntry || isSettingsOpen || isMcpModalOpen || trashOpen || shareOpen || tagModalEntry || lightboxImage || pdfEntry || imageEdit
  );

  function showDropToast(message: string) {
    setDropToast(message);
    window.clearTimeout(dropToastTimer.current);
    dropToastTimer.current = window.setTimeout(() => setDropToast(""), 4000);
  }

  async function handleFilesDropped(paths: string[]) {
    if (modalOpenRef.current || paths.length === 0) return;
    const isPdfPath = (p: string) => p.toLowerCase().endsWith(".pdf");
    let pdfAdded = 0;
    let pdfFailed = 0;
    for (const p of paths.filter(isPdfPath)) {
      try {
        await importPdfFromPath(active, p);
        pdfAdded += 1;
      } catch {
        pdfFailed += 1;
      }
    }
    const { files, skipped } = await readDroppedFiles(paths.filter((p) => !isPdfPath(p)));
    const images = files.filter((f) => f.kind === "image");
    const texts = files.filter((f) => f.kind === "text");
    if (images.length === 0 && texts.length === 0) {
      if (pdfAdded > 0) {
        setActiveTab("notes");
        await refreshEntries(active, true);
        showDropToast([t("pdfImported")(pdfAdded), pdfFailed > 0 ? t("pdfImportFailed") : ""].filter(Boolean).join(", "));
      } else {
        showDropToast(pdfFailed > 0 ? t("pdfImportFailed") : t("dropNothing"));
      }
      return;
    }
    setActiveTab("notes");

    let imagesAdded = 0;
    let skippedTotal = skipped;
    if (images.length > 0) {
      const urls: string[] = [];
      for (const img of images) {
        try {
          urls.push(await imageToPngDataUrl(img));
        } catch {
          skippedTotal += 1;
        }
      }
      if (urls.length > 0) {
        setNewNoteImages((prev) => [...prev, ...urls]);
        setIsCreatingNote(true);
        imagesAdded = urls.length;
      }
    }

    let notesAdded = 0;
    for (const file of texts) {
      try {
        await saveNote(active, file.data);
        notesAdded += 1;
      } catch {
        skippedTotal += 1;
      }
    }
    if (notesAdded > 0 || pdfAdded > 0) await refreshEntries(active, true);
    showDropToast(
      [t("dropSummary")(notesAdded, imagesAdded, skippedTotal), pdfAdded > 0 ? t("pdfImported")(pdfAdded) : "", pdfFailed > 0 ? t("pdfImportFailed") : ""]
        .filter(Boolean)
        .join(", ")
    );
  }

  /** Creates an empty page in the current project and opens it for drawing. */
  async function handleNewBlankPage() {
    try {
      setActiveTab("notes");
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const name = `${t("pdfBlankName")} ${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const path = await importBlankPage(active, name);
      await refreshEntries(active, true);
      const stem = path.split(/[\\/]/).pop()?.replace(/\.pdf$/i, "") ?? name;
      setPdfEntry({ id: stem, name: stem, path, imagePaths: [], kind: "pdf", modified: Date.now(), preview: name, pinned: false });
    } catch {
      showDropToast(t("pdfImportFailed"));
    }
  }

  async function handlePdfPicked(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    let added = 0;
    let failed = 0;
    for (const file of picked) {
      try {
        const data = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
        await importPdfBytes(active, file.name, data);
        added += 1;
      } catch {
        failed += 1;
      }
    }
    if (added > 0) await refreshEntries(active, true);
    showDropToast([added > 0 ? t("pdfImported")(added) : "", failed > 0 ? t("pdfImportFailed") : ""].filter(Boolean).join(", "));
  }
  dropHandlerRef.current = handleFilesDropped;

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    listenForFileDrops({
      onHover: (active) => setDropActive(active && !modalOpenRef.current),
      onDrop: (paths) => dropHandlerRef.current(paths),
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (isSettingsOpen) {
      getStartupSettings().then(setStartup).catch(() => {});
    }
  }, [isSettingsOpen]);

  async function handleStartupChange(enabled: boolean, startHidden: boolean) {
    try {
      setStartup(await setStartupSettings(enabled, startHidden));
    } catch (err) {
      alert(errorText(err));
    }
  }

  function openShare() {
    setShareOpen(true);
    setShareExport(null);
    setShareImport(null);
    setShareResult(null);
  }

  async function handleExportProject() {
    setShareBusy(true);
    try {
      setShareExport(await exportProject(active));
    } catch (err) {
      alert(errorText(err));
    } finally {
      setShareBusy(false);
    }
  }

  async function handlePickBundle(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setShareBusy(true);
    setShareResult(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const data = btoa(binary);
      setShareImport({ data, info: await inspectBundle(data) });
    } catch (err) {
      setShareImport(null);
      alert(errorText(err));
    } finally {
      setShareBusy(false);
    }
  }

  async function handleRunImport(mode: "merge" | "new", target?: string) {
    if (!shareImport) return;
    setShareBusy(true);
    try {
      const result = await importBundle(shareImport.data, mode, target);
      setShareResult(result);
      setShareImport(null);
      await refreshProjects();
      setActive(result.project);
    } catch (err) {
      alert(errorText(err));
    } finally {
      setShareBusy(false);
    }
  }

  async function openTrash() {
    setTrashOpen(true);
    await refreshTrash();
    getTrashSettings().then(setTrashSettingsState).catch(() => {});
  }

  async function handleEmptyTrash() {
    if (trashItems.length === 0) return;
    if (!window.confirm(t("trashEmptyConfirm")(trashItems.length))) return;
    try {
      await emptyTrash(active);
      await refreshTrash();
    } catch (err) {
      alert(errorText(err));
    }
  }

  async function handleSaveTrashSettings(next: TrashSettings) {
    setTrashSettingsState(next);
    try {
      setTrashSettingsState(await setTrashSettings(next.enabled, next.days, next.maxItems));
      await refreshTrash();
    } catch (err) {
      alert(errorText(err));
    }
  }

  async function handleRestoreTrash(file: string) {
    try {
      await restoreTrashItem(active, file);
      await refreshTrash();
      refreshEntries(active, true);
    } catch (err) {
      alert(errorText(err));
    }
  }

  async function handlePurgeTrash(file: string) {
    if (!window.confirm(t("trashPurgeConfirm"))) return;
    try {
      await purgeTrashItem(active, file);
      await refreshTrash();
    } catch (err) {
      alert(errorText(err));
    }
  }

  async function handleSetPermissionSetting(key: string, value: string) {
    try {
      await setMcpPermissionSetting(key, value);
      await refreshMcpStatus();
    } catch (err) {
      alert(lang === "tr" ? `Yetki ayarı kaydedilemedi: ${errorText(err)}` : `Failed to save permission: ${errorText(err)}`);
    }
  }

  async function refreshProjects() {
    const list = await listProjects();
    setProjects(list);
    if (list.length > 0 && !list.includes(active)) {
      setActive(list.includes("inbox") ? "inbox" : list[0]);
    }
  }

  async function refreshEntries(project: string, isSilent = false) {
    if (!isSilent) setLoading(true);
    try {
      const [list, tags] = await Promise.all([
        listEntries(project),
        getProjectTags(project).catch(() => ({})),
      ]);
      setEntries(list);
      setProjectTags(tags || {});

      // Load full contents for DevLog stream
      const noteEntries = list.filter((e) => e.kind === "note" || e.kind === "mixed");
      const contents: Record<string, string> = {};
      await Promise.all(
        noteEntries.map(async (entry) => {
          try {
            contents[entry.path] = await readNote(entry.path);
          } catch {
            contents[entry.path] = entry.preview || "";
          }
        })
      );
      setNoteContents(contents);
    } finally {
      if (!isSilent) setLoading(false);
    }
  }

  async function refreshTodos(project: string, isSilent = false) {
    if (!isSilent) setTodosLoading(true);
    try {
      const list = await listTodos(project);
      setTodos(list);
    } catch (err) {
      console.error("Görevler yüklenemedi:", err);
    } finally {
      if (!isSilent) setTodosLoading(false);
    }
  }

  // Load projects initially
  useEffect(() => {
    refreshProjects();
    refreshMcpStatus();
    const interval = setInterval(refreshMcpStatus, 5000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll MCP status faster when modal is open
  useEffect(() => {
    if (isMcpModalOpen) {
      refreshMcpStatus();
      const interval = setInterval(refreshMcpStatus, 1500);
      return () => clearInterval(interval);
    }
  }, [isMcpModalOpen]);

  // Refresh entries and todos on project change
  useEffect(() => {
    if (active) {
      setSelectedTagFilter(null);
      refreshEntries(active);
      refreshTodos(active);
      setExpandedNotes({});
    }
  }, [active]);

  // Close tag modal on escape
  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setTagModalEntry(null);
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, []);

  async function handleToggleTagOnEntry(entry: EntryMeta, tagName: string) {
    const currentTags = entry.tags || [];
    const isPresent = currentTags.includes(tagName);
    const updatedTags = isPresent
      ? currentTags.filter((t) => t !== tagName)
      : [...currentTags, tagName];

    const updatedEntries = entries.map((e) =>
      e.id === entry.id ? { ...e, tags: updatedTags } : e
    );
    setEntries(updatedEntries);

    if (tagModalEntry && tagModalEntry.id === entry.id) {
      setTagModalEntry({ ...tagModalEntry, tags: updatedTags });
    }

    let nextDefs = { ...projectTags };
    // If tag was removed from this note, check if any note in the project still has it
    if (isPresent) {
      const isTagStillUsed = updatedEntries.some((e) => (e.tags || []).includes(tagName));
      if (!isTagStillUsed) {
        delete nextDefs[tagName];
        setProjectTags(nextDefs);
        if (selectedTagFilter === tagName) {
          setSelectedTagFilter(null);
        }
      }
    }

    try {
      await setEntryTags(active, entry.id, updatedTags, nextDefs);
    } catch (err) {
      console.error("Failed to update tags:", err);
      refreshEntries(active, true);
    }
  }

  async function handleCreateNewTag(entry: EntryMeta) {
    const clean = newTagName.trim();
    if (!clean) return;

    const updatedDefs = { ...projectTags, [clean]: newTagColor };
    const currentTags = entry.tags || [];
    const updatedTags = currentTags.includes(clean) ? currentTags : [...currentTags, clean];

    setProjectTags(updatedDefs);
    setEntries((prev) =>
      prev.map((e) => (e.id === entry.id ? { ...e, tags: updatedTags } : e))
    );
    if (tagModalEntry && tagModalEntry.id === entry.id) {
      setTagModalEntry({ ...tagModalEntry, tags: updatedTags });
    }
    setNewTagName("");

    try {
      await setEntryTags(active, entry.id, updatedTags, updatedDefs);
    } catch (err) {
      console.error("Failed to create tag:", err);
      refreshEntries(active, true);
    }
  }

  async function handleDeleteProjectTag(tagName: string) {
    if (!window.confirm(t("deleteTagConfirm")(tagName))) return;

    const updatedDefs = { ...projectTags };
    delete updatedDefs[tagName];
    setProjectTags(updatedDefs);

    setEntries((prev) =>
      prev.map((e) => ({
        ...e,
        tags: (e.tags || []).filter((t) => t !== tagName),
      }))
    );
    if (tagModalEntry) {
      setTagModalEntry({
        ...tagModalEntry,
        tags: (tagModalEntry.tags || []).filter((t) => t !== tagName),
      });
    }
    if (selectedTagFilter === tagName) {
      setSelectedTagFilter(null);
    }

    try {
      await deleteProjectTag(active, tagName);
    } catch (err) {
      console.error("Failed to delete project tag:", err);
      refreshEntries(active, true);
    }
  }

  // Real-time auto refresh from backend events and window focus
  useEffect(() => {
    const unlistenNotes = listen("notes-updated", () => {
      refreshProjects();
      refreshMcpStatus();
      if (active) {
        refreshEntries(active, true);
        refreshTodos(active, true);
      }
    });

    const unlistenFocus = appWindow.onFocusChanged(({ payload: focused }) => {
      if (focused) {
        refreshProjects();
        refreshMcpStatus();
        if (active) {
          refreshEntries(active, true);
          refreshTodos(active, true);
        }
      }
    });

    return () => {
      unlistenNotes.then((fn) => fn());
      unlistenFocus.then((fn) => fn());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Search runner
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchEntries(
          q,
          searchScope === "current" ? active : undefined
        );
        setSearchResults(results);
      } catch (err) {
        console.error("Arama hatası:", err);
      } finally {
        setIsSearching(false);
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [searchQuery, searchScope, active]);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    const name = newProjectName.trim();
    if (!name) return;
    try {
      await createProject(name);
      setNewProjectName("");
      await refreshProjects();
      setActive(name);
    } catch (err) {
      alert(`${t("errCreateProject")}: ${errorText(err)}`);
    }
  }

  async function handleTogglePin(entry: EntryMeta, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await togglePinEntry(active, entry.id);
      await refreshEntries(active);
    } catch (err) {
      alert(`${t("errPinFailed")}: ${errorText(err)}`);
    }
  }

  async function handleCopyAiContext() {
    try {
      const text = await exportAiContext(active);
      await navigator.clipboard.writeText(text);
      setAiContextStatus(t("aiContextCopied"));
      setTimeout(() => setAiContextStatus(""), 2500);
    } catch (err) {
      alert(`${t("errCopyAiContext")}: ${errorText(err)}`);
    }
  }

  function handleStartCardDrag(e: React.PointerEvent, index: number) {
    if (e.button !== 0) return; // Only primary mouse button
    if (searchQuery.trim()) return; // Don't reorder during search results
    if (selectedTagFilter) return; // Filtered indices don't match the full order

    // Ignore interactive children
    const target = e.target as HTMLElement;
    const isDirectHandle = Boolean(target.closest(".devlog-item__drag-handle, .entry__drag-handle"));

    if (
      !isDirectHandle &&
      (
        target.closest("button") ||
        target.closest("input") ||
        target.closest("textarea") ||
        target.closest("a") ||
        target.closest(".devlog-item__image") ||
        target.closest(".devlog-item__gallery") ||
        target.closest(".devlog-item__editor-wrap") ||
        target.closest(".devlog-item__content") ||
        target.closest(".entry__thumb") ||
        target.closest(".entry__thumb-wrap")
      )
    ) {
      return;
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const fromIndex = index;
    let dragStarted = false;

    if (isDirectHandle) {
      e.preventDefault();
    }

    const onPointerMove = (moveEvt: PointerEvent) => {
      const deltaX = Math.abs(moveEvt.clientX - startX);
      const deltaY = Math.abs(moveEvt.clientY - startY);

      if (!dragStarted && (isDirectHandle || deltaY > 4 || deltaX > 4)) {
        dragStarted = true;
        isDraggingCardRef.current = true;
        setPointerDragIndex(fromIndex);
        setPointerDropIndex(fromIndex);
        document.body.classList.add("is-reordering-cards");
      }

      if (dragStarted) {
        nestIndexRef.current = null;
        // 1. Check if cursor is back over the original dragged card's area (cancel/abort intent):
        const origCardEl = document.querySelector(`.devlog-item[data-index="${fromIndex}"], .entry[data-index="${fromIndex}"]`);
        if (origCardEl) {
          const origRect = origCardEl.getBoundingClientRect();
          if (
            moveEvt.clientX >= origRect.left &&
            moveEvt.clientX <= origRect.right &&
            moveEvt.clientY >= origRect.top &&
            moveEvt.clientY <= origRect.bottom
          ) {
            setPointerDropIndex(fromIndex);
            setPointerNestIndex(null);
            return;
          }
        }

        // 2. Check if cursor moved outside horizontal stream boundaries (e.g. into sidebar or off-screen to cancel):
        const listEl = document.querySelector(".devlog-stream, .entries-list");
        if (listEl) {
          const listRect = listEl.getBoundingClientRect();
          if (moveEvt.clientX < listRect.left - 40 || moveEvt.clientX > listRect.right + 40) {
            setPointerDropIndex(fromIndex);
            setPointerNestIndex(null);
            return;
          }
        }

        // 3. Element under point
        const el = document.elementFromPoint(moveEvt.clientX, moveEvt.clientY);
        const cardEl = el?.closest(".devlog-item[data-index], .entry[data-index]");
        if (cardEl) {
          const idxStr = cardEl.getAttribute("data-index");
          if (idxStr !== null) {
            const targetIdx = parseInt(idxStr, 10);
            if (!isNaN(targetIdx) && targetIdx >= 0 && targetIdx < rootEntriesRef.current.length) {
              // Middle band of another top-level card nests the dragged note under it;
              // the top/bottom bands keep the normal reorder behaviour.
              const rect = cardEl.getBoundingClientRect();
              const ratio = rect.height > 0 ? (moveEvt.clientY - rect.top) / rect.height : 0;
              const srcEntry = rootEntriesRef.current[fromIndex];
              const tgtEntry = rootEntriesRef.current[targetIdx];
              const srcHasChildren = srcEntry
                ? entriesRef.current.some((en) => en.parentId === srcEntry.id)
                : true;
              if (srcEntry && tgtEntry && targetIdx !== fromIndex && !srcHasChildren && ratio > 0.3 && ratio < 0.7) {
                nestIndexRef.current = targetIdx;
                setPointerNestIndex(targetIdx);
                setPointerDropIndex(fromIndex);
              } else {
                setPointerNestIndex(null);
                setPointerDropIndex(targetIdx);
              }
            }
          }
        } else {
          // If cursor went slightly above or below the list
          if (listEl) {
            const listRect = listEl.getBoundingClientRect();
            if (moveEvt.clientY < listRect.top + 30) {
              setPointerDropIndex(0);
            } else if (moveEvt.clientY > listRect.bottom - 30) {
              setPointerDropIndex(rootEntriesRef.current.length - 1);
            }
          }
        }
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("is-reordering-cards");
    };

    const onKeyDown = (kEvt: KeyboardEvent) => {
      if (kEvt.key === "Escape") {
        cleanup();
        nestIndexRef.current = null;
        setPointerNestIndex(null);
        setPointerDragIndex(null);
        setPointerDropIndex(null);
        setTimeout(() => {
          isDraggingCardRef.current = false;
        }, 80);
      }
    };

    const onPointerUp = async () => {
      cleanup();

      if (dragStarted) {
        setTimeout(() => {
          isDraggingCardRef.current = false;
        }, 80);

        const nestTarget = nestIndexRef.current;
        nestIndexRef.current = null;
        setPointerNestIndex(null);

        setPointerDropIndex((targetIdx) => {
          setPointerDragIndex((srcIdx) => {
            const roots = rootEntriesRef.current;
            if (srcIdx !== null && nestTarget !== null && roots[srcIdx] && roots[nestTarget]) {
              const targetId = roots[nestTarget].id;
              setEntryParent(active, roots[srcIdx].id, targetId)
                .then(() => {
                  setExpandedParents((prev) => ({ ...prev, [targetId]: true }));
                  return refreshEntries(active, true);
                })
                .catch((err) => alert(errorText(err)));
            } else if (srcIdx !== null && targetIdx !== null && srcIdx !== targetIdx) {
              const updatedRoots = [...roots];
              const [removed] = updatedRoots.splice(srcIdx, 1);
              updatedRoots.splice(targetIdx, 0, removed);
              // Children stay attached to their parent in the persisted order.
              const updated = updatedRoots.flatMap((r) => [
                r,
                ...entriesRef.current.filter((en) => en.parentId === r.id),
              ]);
              setEntries(updated);

              reorderEntries(active, updated.map((item) => item.id)).catch((err) => {
                console.error("Sıralama kaydedilemedi:", err);
              });
            }
            return null;
          });
          return null;
        });
      } else {
        isDraggingCardRef.current = false;
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
  }


  async function handleAddTodo(e: React.FormEvent) {
    e.preventDefault();
    const text = newTodoText.trim();
    if (!text) return;
    try {
      await addTodo(active, text);
      setNewTodoText("");
      await refreshTodos(active);
    } catch (err) {
      alert(`${t("errAddTask")}: ${errorText(err)}`);
    }
  }

  async function handleToggleTodo(id: string, done: boolean) {
    try {
      await toggleTodo(active, id, done);
      await refreshTodos(active);
    } catch (err) {
      alert(`${t("errUpdateTask")}: ${errorText(err)}`);
    }
  }

  async function handleDeleteTodo(id: string) {
    try {
      await deleteTodo(active, id);
      await refreshTodos(active);
    } catch (err) {
      alert(`${t("errDeleteTask")}: ${errorText(err)}`);
    }
  }

  async function handleDeleteProject(projectName: string, e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    const confirmed = window.confirm(t("deleteProjectConfirm")(projectName));
    if (!confirmed) return;

    try {
      await deleteProject(projectName);
      await refreshProjects();
    } catch (err) {
      alert(`Proje silinemedi: ${errorText(err)}`);
    }
  }

  async function handleOpenFolder(projectName: string, e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    try {
      await openProjectFolder(projectName);
    } catch (err) {
      alert(`${t("errOpenFolder")}: ${errorText(err)}`);
    }
  }

  async function handleOpenEntryModal(entry: EntryMeta) {
    if (entry.kind === "pdf") {
      setPdfEntry(entry);
      return;
    }
    setEditingEntry(entry);
    setEditorStatus("");
    if (entry.kind === "note" || entry.kind === "mixed") {
      setEditorLoading(true);
      try {
        const [text, version] = await Promise.all([readNote(entry.path), noteModified(entry.path)]);
        setEditorContent(text);
        setEditorBaseVersion(version);
      } catch (err) {
        setEditorContent(`${t("statusError")}: ${t("errReadNote")} (${errorText(err)})`);
      } finally {
        setEditorLoading(false);
      }
    }
  }

  async function handleSaveEditedNote() {
    if (!editingEntry) return;
    try {
      setEditorStatus(t("statusSaving"));
      try {
        await updateNote(editingEntry.path, editorContent, editorBaseVersion);
      } catch (err) {
        if (!String(err).includes("CONFLICT")) throw err;
        if (!window.confirm(t("noteChangedExternally"))) {
          setEditorStatus("");
          return;
        }
        await updateNote(editingEntry.path, editorContent, null);
      }
      setEditorBaseVersion(await noteModified(editingEntry.path));
      setEditorStatus(t("statusSaved"));
      await refreshEntries(active);
      setTimeout(() => setEditorStatus(""), 2000);
    } catch (err) {
      setEditorStatus(`${t("statusError")}: ${errorText(err)}`);
    }
  }

  async function handleDeleteEntry(entry: EntryMeta, e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    const confirmed = window.confirm(entry.kind === "pdf" ? t("pdfDeleteConfirm")(entry.preview || entry.name) : t("deleteEntryConfirm")(entry.name));
    if (!confirmed) return;

    try {
      await deleteEntry(entry.path, entry.imagePaths);
      if (editingEntry?.id === entry.id) {
        setEditingEntry(null);
      }
      await refreshEntries(active);
    } catch (err) {
      alert(`${t("errDeleteFailed")}: ${errorText(err)}`);
    }
  }

  async function handleDeleteImageFromModal(imgPath: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!editingEntry) return;
    try {
      await deleteImageFile(imgPath);
      const updatedImages = editingEntry.imagePaths.filter((p) => p !== imgPath);
      const newKind = updatedImages.length > 0 ? (editingEntry.kind === "image" ? "image" : "mixed") : "note";
      setEditingEntry({
        ...editingEntry,
        imagePaths: updatedImages,
        kind: newKind,
      });
      await refreshEntries(active);
    } catch (err) {
      alert(`${t("errDeleteImage")}: ${errorText(err)}`);
    }
  }

  function startInlineEdit(entry: EntryMeta) {
    setInlineEditingPath(entry.path);
    setInlineDraftText(noteContents[entry.path] ?? entry.preview ?? "");
    setInlineStatus("");
    inlineBaseVersionRef.current = null;
    // Load the freshest content + its version so a later save can detect outside changes.
    Promise.all([readNote(entry.path), noteModified(entry.path)])
      .then(([text, version]) => {
        inlineBaseVersionRef.current = version;
        setInlineDraftText((current) => {
          const shown = noteContents[entry.path] ?? entry.preview ?? "";
          // Only replace the draft if the user has not typed anything yet.
          return current === shown ? text : current;
        });
      })
      .catch(() => {});
  }

  async function handleSaveInlineNote(entry: EntryMeta) {
    try {
      setInlineStatus(t("statusSaving"));
      try {
        await updateNote(entry.path, inlineDraftText, inlineBaseVersionRef.current);
      } catch (err) {
        if (!String(err).includes("CONFLICT")) throw err;
        if (!window.confirm(t("noteChangedExternally"))) {
          setInlineStatus("");
          return;
        }
        await updateNote(entry.path, inlineDraftText, null);
      }
      setNoteContents((prev) => ({ ...prev, [entry.path]: inlineDraftText }));
      setExpandedNotes((prev) => ({ ...prev, [entry.path]: true }));
      setInlineStatus(t("statusSaved"));
      setTimeout(() => {
        setInlineEditingPath(null);
        setInlineStatus("");
      }, 400);
      await refreshEntries(active, true);
    } catch (err) {
      setInlineStatus(`${t("statusError")}: ${errorText(err)}`);
    }
  }

  function toggleNoteExpand(path: string) {
    setExpandedNotes((prev) => ({
      ...prev,
      [path]: !prev[path],
    }));
  }

  async function handleCopyEntryText(entry: EntryMeta, e: React.MouseEvent) {
    e.stopPropagation();
    const text = noteContents[entry.path] ?? entry.preview ?? "";
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPath(entry.path);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {}
  }

  async function handleDeleteImageInline(_entry: EntryMeta, imgPath: string, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await deleteImageFile(imgPath);
      await refreshEntries(active, true);
    } catch (err) {
      alert(`${t("errDeleteImage")}: ${errorText(err)}`);
    }
  }

  async function handleCreateDirectNote(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const hasImages = newNoteImages.length > 0;
    const trimmed = newNoteContent.trim();
    if (!hasImages && !trimmed) return;
    try {
      const parentId = newNoteParentId;
      const knownIds = new Set(entriesRef.current.map((en) => en.id));
      if (hasImages) {
        const strippedImages = newNoteImages.map((img) => stripDataUrlPrefix(img));
        await saveCapture(
          active,
          trimmed.length > 0 ? trimmed : undefined,
          strippedImages
        );
      } else {
        await saveNote(active, trimmed);
      }
      if (parentId) {
        const after = await listEntries(active);
        const created = after.find((en) => !knownIds.has(en.id));
        if (created) {
          await setEntryParent(active, created.id, parentId).catch((err) => alert(errorText(err)));
          setExpandedParents((prev) => ({ ...prev, [parentId]: true }));
        }
      }
      setNewNoteContent("");
      setNewNoteImages([]);
      setNewNoteParentId(null);
      setIsCreatingNote(false);
      await refreshEntries(active);
    } catch (err) {
      alert(`Not kaydedilemedi: ${errorText(err)}`);
    }
  }

  // Keyboard shortcuts & Modal clipboard image paste
  useEffect(() => {
    async function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (lightboxImage) {
          setLightboxImage(null);
          return;
        }
        if (editingEntry) {
          setEditingEntry(null);
          return;
        }
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
          return;
        }
        if (isMcpModalOpen) {
          setIsMcpModalOpen(false);
          return;
        }
        if (isCreatingNote) {
          setIsCreatingNote(false);
          setNewNoteContent("");
          setNewNoteImages([]);
          return;
        }
        if (searchQuery) {
          setSearchQuery("");
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key === "Enter" &&
        isCreatingNote
      ) {
        e.preventDefault();
        handleCreateDirectNote();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key === "s" &&
        editingEntry &&
        (editingEntry.kind === "note" || editingEntry.kind === "mixed")
      ) {
        e.preventDefault();
        handleSaveEditedNote();
      }
    }

    let lastPasteTime = 0;
    async function onWindowPaste(e: ClipboardEvent) {
      if (isCreatingNote) {
        const now = Date.now();
        if (now - lastPasteTime < 350) return;
        const dataUrl = await extractImageFromPasteEvent(e);
        if (dataUrl) {
          lastPasteTime = Date.now();
          e.preventDefault();
          setNewNoteImages((prev) => [...prev, dataUrl]);
          return;
        }
      }
      if (inlineEditingPath) {
        const dataUrl = await extractImageFromPasteEvent(e);
        if (dataUrl) {
          e.preventDefault();
          try {
            const stripped = stripDataUrlPrefix(dataUrl);
            await attachImageToEntry(inlineEditingPath, stripped);
            setInlineStatus(t("statusImageAdded"));
            setTimeout(() => setInlineStatus(""), 2200);
            await refreshEntries(active, true);
          } catch (err) {
            alert(`${t("errAddImage")}: ${errorText(err)}`);
          }
          return;
        }
      }
      if (editingEntry) {
        const dataUrl = await extractImageFromPasteEvent(e);
        if (dataUrl) {
          e.preventDefault();
          try {
            const stripped = stripDataUrlPrefix(dataUrl);
            const newPath = await attachImageToEntry(editingEntry.path, stripped);
            const updatedImages = [...editingEntry.imagePaths, newPath];
            setEditingEntry({
              ...editingEntry,
              imagePaths: updatedImages,
              kind: editingEntry.kind === "note" ? "mixed" : editingEntry.kind,
            });
            setEditorStatus(t("statusImageAdded"));
            setTimeout(() => setEditorStatus(""), 2500);
            await refreshEntries(active);
          } catch (err) {
            alert(`${t("errAddImage")}: ${errorText(err)}`);
          }
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onWindowPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onWindowPaste);
    };
  }, [editingEntry, editorContent, lightboxImage, isCreatingNote, newNoteImages, newNoteContent, searchQuery, active, inlineEditingPath, isSettingsOpen, isMcpModalOpen]);

  return (
    <div className="dashboard">
      <aside className="dashboard__sidebar" style={{ width: sidebarWidth }}>
        <div className="dashboard__sidebar-resizer" onMouseDown={startSidebarResize} onDoubleClick={() => { setSidebarWidth(230); localStorage.setItem("mindpipe_sidebar_width", "230"); }} />
        <div className="dashboard__sidebar-header">
          <span className="dashboard__sidebar-title">{t("projects")}</span>
          <input
            type="text"
            className="dashboard__project-search"
            placeholder={t("searchProjects")}
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setProjectFilter(""); }}
          />
          <button
            type="button"
            className="dashboard__settings-trigger-btn"
            onClick={() => setIsSettingsOpen(true)}
            title={t("settingsTitle")}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
        <div className="dashboard__projects-list">
          {projects.length > 0 && !projects.some((p) => p.toLowerCase().includes(projectFilter.trim().toLowerCase())) && (
            <div className="dashboard__project-empty">{t("noProjectMatch")}</div>
          )}
          {projects.filter((p) => p.toLowerCase().includes(projectFilter.trim().toLowerCase())).map((p) => {
            const isAllowed = isProjectMcpAllowed(p);
            return (
              <div
                key={p}
                className={
                  "dashboard__project" +
                  (p === active ? " dashboard__project--active" : "")
                }
                onClick={() => setActive(p)}
              >
                <div className="dashboard__project-info">
                  {mcpStatus && (
                    <button
                      type="button"
                      className={`dashboard__project-mcp-btn ${
                        !isAllowed
                          ? "dashboard__project-mcp-btn--blocked"
                          : mcpStatus.isLiveProcessing
                          ? "dashboard__project-mcp-btn--live"
                          : "dashboard__project-mcp-btn--ready"
                      }`}
                      onClick={(e) => handleToggleProjectMcp(p, e)}
                      title={(mcpStatus.isConfigured ? "" : `${t("mcpNoClientHint")}\n`) + (
                        !isAllowed
                          ? (lang === "tr" ? "AI Erişimi: KAPALI (Engellendi)\nTıklayarak AI erişimini TEKRAR AÇABİLİRSİNİZ." : "AI Access: OFF (Blocked)\nClick to ALLOW AI access.")
                          : mcpStatus.isLiveProcessing
                          ? (lang === "tr" ? `AI Aktif İşlem Yapıyor: ${mcpStatus.detectedClient || "AI"}\n(Tıkla: Bu projenin AI erişimini KAPAT)` : `AI Actively Processing: ${mcpStatus.detectedClient || "AI"}\n(Click to BLOCK AI access)`)
                          : (lang === "tr" ? `AI Erişimi Açık (Hazır / Beklemede - ${mcpStatus.detectedClient || "AI"})\n(Tıkla: Bu projenin AI erişimini KAPAT)` : `AI Access Allowed (Ready / Idle - ${mcpStatus.detectedClient || "AI"})\n(Click to BLOCK AI access)`)
                      )}
                      aria-label={t("projectAiAccess")(p)}
                    >
                      <span className="dashboard__project-mcp-dot" />
                    </button>
                  )}
                  {renamingProject === p ? (
                    <input
                      autoFocus
                      className="dashboard__project-rename"
                      value={renameValue}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={commitRenameProject}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRenameProject();
                        if (e.key === "Escape") setRenamingProject(null);
                      }}
                    />
                  ) : (
                  <span
                    onDoubleClick={(e) => { e.stopPropagation(); setRenamingProject(p); setRenameValue(p); }}
                    className={`dashboard__project-name ${
                      mcpStatus?.aiProjects?.includes(p) ? "dashboard__project-name--ai" : ""
                    }`}
                    title={mcpStatus?.aiProjects?.includes(p) ? t("aiCreatedProject") : undefined}
                  >
                    {p}
                  </span>
                  )}
                </div>
                <div className="dashboard__project-actions">
                  <button
                    type="button"
                    className="dashboard__project-btn"
                    title={t("renameProject")}
                    aria-label={t("renameProject")}
                    onClick={(e) => { e.stopPropagation(); setRenamingProject(p); setRenameValue(p); }}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="dashboard__project-btn"
                    title={t("openFolder")}
                    onClick={(e) => handleOpenFolder(p, e)}
                    aria-label={t("openFolder")}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                    </svg>
                  </button>
                  {(
                    <button
                      type="button"
                      className="dashboard__project-btn dashboard__project-btn--delete"
                      title={t("deleteProject")}
                      onClick={(e) => handleDeleteProject(p, e)}
                      aria-label={t("deleteProject")}
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <form className="dashboard__new-project" onSubmit={handleCreateProject}>
          <input
            type="text"
            placeholder={t("newProjectBtn")}
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
          />
        </form>

        {/* MindPipe MCP Status & Activity Bar */}
        <div
          className={`sidebar__mcp-status ${
            mcpStatus?.isLiveProcessing
              ? "sidebar__mcp-status--live"
              : mcpStatus?.isConfigured
              ? "sidebar__mcp-status--ready"
              : ""
          }`}
          onClick={() => setIsMcpModalOpen(true)}
          title={lang === "tr" ? "MindPipe MCP Durumu, İstemci Bağlantısı ve Güvenlik Duvarı (Tıkla)" : "MindPipe MCP Status, Client Connection & Firewall (Click)"}
        >
          <div className="sidebar__mcp-status-info">
            <span
              className={`sidebar__mcp-pulse ${
                mcpStatus?.isLiveProcessing
                  ? "sidebar__mcp-pulse--live"
                  : mcpStatus?.isConfigured
                  ? "sidebar__mcp-pulse--ready"
                  : ""
              }`}
            />
            <span className="sidebar__mcp-label">
              {mcpStatus?.isLiveProcessing
                ? `${mcpStatus.detectedClient || "AI"} · ${lang === "tr" ? "çalışıyor" : "active"}`
                : mcpStatus?.isConfigured
                ? `${mcpStatus.detectedClient || "AI"} · ${t("ready")}`
                : lang === "tr" ? "MCP bağlı değil" : "MCP not connected"}
            </span>
          </div>
          {mcpStatus?.logs && mcpStatus.logs.length > 0 && (
            <span className="sidebar__mcp-log-badge">
              {mcpStatus.logs.length}
            </span>
          )}
        </div>
      </aside>

      <main className="dashboard__main">
        <div className="dashboard__container">
          <div className="dashboard__header">
            <div className="dashboard__header-left">
              <div className="dashboard__title-wrap">
                <h1 title={active}>{active}</h1>
                {mcpStatus?.aiProjects?.includes(active) && (
                  <span className="dashboard__ai-badge" title={t("aiCreatedProject")}>
                    <AiSparkleIcon size={12} />
                  </span>
                )}
                <span className="dashboard__entry-badge">
                  {activeTab === "notes" ? `${entries.length} ${t("entriesCount")}` : `${todos.length} ${t("todosTab").toLowerCase()}`}
                </span>
              </div>

              {/* View Mode Toggle: Notes vs Todos */}
              <div className="dashboard__view-tabs">
                <button
                  type="button"
                  className={`dashboard__view-tab ${activeTab === "notes" ? "dashboard__view-tab--active" : ""}`}
                  onClick={() => setActiveTab("notes")}
                  title={t("notesTab")}
                >
                  {t("notesTab")}
                </button>
                <button
                  type="button"
                  className={`dashboard__view-tab ${activeTab === "todos" ? "dashboard__view-tab--active" : ""}`}
                  onClick={() => setActiveTab("todos")}
                  title={t("todosTab")}
                >
                  {t("todosTab")}
                  {todos.filter((t) => !t.done).length > 0 && (
                    <span className="dashboard__view-tab-count">
                      {todos.filter((t) => !t.done).length}
                    </span>
                  )}
                </button>
              </div>
            </div>

            <div className="dashboard__header-actions">
              {activeTab === "notes" && (
                <>
                  <input
                    ref={pdfInputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    multiple
                    hidden
                    onChange={handlePdfPicked}
                  />
                  <div className="split-btn" ref={addMenuRef}>
                    <button
                      type="button"
                      className="btn btn--secondary dashboard__add-btn split-btn__main"
                      onClick={() => pdfInputRef.current?.click()}
                      title={t("pdfAddTitle")}
                    >
                      {t("pdfAdd")}
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary dashboard__add-btn split-btn__toggle"
                      onClick={() => setAddMenuOpen((o) => !o)}
                      aria-haspopup="menu"
                      aria-expanded={addMenuOpen}
                      title={t("pdfAddMenuTitle")}
                      aria-label={t("pdfAddMenuTitle")}
                    >
                      ▾
                    </button>
                    {addMenuOpen && (
                      <div className="split-btn__menu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          className="split-btn__item"
                          onClick={() => {
                            setAddMenuOpen(false);
                            pdfInputRef.current?.click();
                          }}
                        >
                          {t("pdfAddFile")}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="split-btn__item"
                          onClick={() => {
                            setAddMenuOpen(false);
                            void handleNewBlankPage();
                          }}
                        >
                          {t("pdfNewPage")}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
              {activeTab === "notes" && (
                <button
                  type="button"
                  className="btn btn--primary dashboard__add-btn"
                  onClick={() => {
                    setIsCreatingNote(true);
                    setNewNoteContent("");
                    setNewNoteImages([]);
                  }}
                  title={`${t("addNoteBtn")} (Ctrl+Shift+N)`}
                >
                  {t("addNoteBtn")}
                </button>
              )}

              {/* AI Context Copy Icon Button */}
              <button
                type="button"
                className={`dashboard__icon-btn ${aiContextStatus ? "dashboard__icon-btn--success" : ""}`}
                onClick={handleCopyAiContext}
                title={aiContextStatus ? t("copiedAiContext") : t("copyAiContext")}
                aria-label={t("copyAiContext")}
              >
                {aiContextStatus ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                )}
              </button>

              {/* Share / Import Icon Button */}
              <button
                type="button"
                className="dashboard__icon-btn"
                onClick={openShare}
                title={t("shareBtn")}
                aria-label={t("shareBtn")}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                  <polyline points="16 6 12 2 8 6" />
                  <line x1="12" y1="2" x2="12" y2="15" />
                </svg>
              </button>

              {/* AI Trash Icon Button */}
              <button
                type="button"
                className="dashboard__icon-btn"
                onClick={openTrash}
                title={t("trashBtn")}
                aria-label={t("trashBtn")}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  <path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                </svg>
              </button>

              {/* Open Folder Icon Button */}
              <button
                type="button"
                className="dashboard__icon-btn"
                onClick={(e) => handleOpenFolder(active, e)}
                title={t("openFolder")}
                aria-label={t("openFolder")}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                </svg>
              </button>
            </div>
          </div>

          {activeTab === "todos" ? (
            /* TODO / Tasks View */
            <div className="todos-view">
              <form className="todos-view__add-form" onSubmit={handleAddTodo}>
                <input
                  type="text"
                  className="todos-view__input"
                  placeholder={t("todoPlaceholder")}
                  value={newTodoText}
                  onChange={(e) => setNewTodoText(e.target.value)}
                  autoFocus
                />
                <button type="submit" className="btn btn--primary todos-view__submit-btn">
                  {t("addTodoBtn")}
                </button>
              </form>

              {todosLoading ? (
                <div className="empty-state">{t("loading")}</div>
              ) : todos.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state__title">{t("noTodosTitle")}</p>
                  <p className="empty-state__sub">
                    {t("noTodosSub")}
                  </p>
                </div>
              ) : (
                <div className="todos-view__lists">
                  {/* Active Todos */}
                  {todos.filter((tItem) => !tItem.done).length > 0 && (
                    <div className="todos-view__section">
                      <div className="todos-view__section-title">
                        {t("pendingTodos")} ({todos.filter((tItem) => !tItem.done).length})
                      </div>
                      <div className="todos-view__items">
                        {todos
                          .filter((tItem) => !tItem.done)
                          .map((todo) => (
                            <div key={todo.id} className="todo-item">
                              <label className="todo-item__check-label">
                                <input
                                  type="checkbox"
                                  className="todo-item__checkbox"
                                  checked={false}
                                  onChange={() => handleToggleTodo(todo.id, true)}
                                />
                                <span className="todo-item__custom-box" />
                                <span className="todo-item__text">{todo.text}</span>
                                {todo.isAi && (
                                  <span className="todo-item__ai-chip" title={t("aiCreatedTask")}>
                                    <AiSparkleIcon size={11} />
                                  </span>
                                )}
                              </label>
                              <button
                                type="button"
                                className="todo-item__delete-btn"
                                title={t("deleteTodo")}
                                onClick={() => handleDeleteTodo(todo.id)}
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                  {/* Completed Todos */}
                  {todos.filter((tItem) => tItem.done).length > 0 && (
                    <div className="todos-view__section todos-view__section--completed">
                      <div className="todos-view__section-title">
                        {t("completedTodos")} ({todos.filter((tItem) => tItem.done).length})
                      </div>
                      <div className="todos-view__items">
                        {todos
                          .filter((tItem) => tItem.done)
                          .map((todo) => (
                            <div key={todo.id} className="todo-item todo-item--done">
                              <label className="todo-item__check-label">
                                <input
                                  type="checkbox"
                                  className="todo-item__checkbox"
                                  checked={true}
                                  onChange={() => handleToggleTodo(todo.id, false)}
                                />
                                <span className="todo-item__custom-box" />
                                <span className="todo-item__text">{todo.text}</span>
                                {todo.isAi && (
                                  <span className="todo-item__ai-chip" title={t("aiCreatedTask")}>
                                    <AiSparkleIcon size={11} />
                                  </span>
                                )}
                              </label>
                              <button
                                type="button"
                                className="todo-item__delete-btn"
                                title={t("deleteTodo")}
                                onClick={() => handleDeleteTodo(todo.id)}
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Notes Feed View */
            <>
              {/* Search Bar */}
              <div className="dashboard__search-bar">
                <div className="dashboard__search-input-wrap">
                  <input
                    ref={searchInputRef}
                    type="text"
                    className="dashboard__search-input"
                    placeholder={
                      searchScope === "current"
                        ? t("searchPlaceholderCurrent")(active)
                        : t("searchPlaceholderAll")
                    }
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="dashboard__search-clear"
                      onClick={() => setSearchQuery("")}
                      title={t("clearSearchTitle")}
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="dashboard__search-scope-toggle">
                  <button
                    type="button"
                    className={
                      "dashboard__scope-btn" +
                      (searchScope === "current" ? " dashboard__scope-btn--active" : "")
                    }
                    onClick={() => setSearchScope("current")}
                  >
                    {t("searchScopeCurrent")}
                  </button>
                  <button
                    type="button"
                    className={
                      "dashboard__scope-btn" +
                      (searchScope === "all" ? " dashboard__scope-btn--active" : "")
                    }
                    onClick={() => setSearchScope("all")}
                  >
                    {t("searchScopeAll")}
                  </button>
                </div>
              </div>

              {isCreatingNote && (
                <form className="dashboard__quick-note" onSubmit={handleCreateDirectNote}>
                  {newNoteParentId && (
                    <div className="dashboard__quick-note-parent">
                      <span>
                        ↳ {t("subNoteOf")}{" "}
                        <strong>{entries.find((en) => en.id === newNoteParentId)?.name ?? newNoteParentId}</strong>
                      </span>
                      <button
                        type="button"
                        className="dashboard__quick-note-parent-clear"
                        title={t("subNoteCancel")}
                        onClick={() => setNewNoteParentId(null)}
                      >
                        ✕
                      </button>
                    </div>
                  )}
                  <textarea
                    placeholder={t("quickNotePlaceholder")}
                    value={newNoteContent}
                    onChange={(e) => setNewNoteContent(e.target.value)}
                    autoFocus
                  />

                  {newNoteImages.length > 0 && (
                    <div className="dashboard__quick-note-images">
                      {newNoteImages.map((img, idx) => (
                        <div key={idx} className="dashboard__quick-note-image-chip">
                          <img src={img} alt={t("imageAlt")(idx + 1)} />
                          <button
                            type="button"
                            className="dashboard__quick-note-image-remove"
                            title={lang === "tr" ? "Görseli Kaldır" : "Remove Image"}
                            onClick={() => setNewNoteImages((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="dashboard__quick-note-footer">
                    <span className="dashboard__quick-note-hint">
                      {lang === "tr"
                        ? "💡 Görselleri doğrudan Ctrl+V ile yapıştırabilirsiniz"
                        : "💡 You can paste images directly with Ctrl+V"}
                    </span>
                    <div className="dashboard__quick-note-actions">
                      <button type="submit" className="btn btn--primary">
                        {t("save")}
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        onClick={() => {
                          setIsCreatingNote(false);
                          setNewNoteContent("");
                          setNewNoteImages([]);
                          setNewNoteParentId(null);
                        }}
                      >
                        {t("cancel")}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Search Results Display or Regular Entries List */}
              {searchQuery.trim() ? (
                <div className="search-results">
                  <div className="search-results__header">
                    <span>
                      {t("searchResultsFor")(searchQuery, searchResults.length)}
                    </span>
                    {isSearching && <span className="search-results__loading">{t("searching")}</span>}
                  </div>

                  {searchResults.length === 0 && !isSearching ? (
                    <div className="empty-state">
                      <p className="empty-state__title">{t("noMatchingEntries")}</p>
                      <p className="empty-state__sub">{t("noMatchingEntriesSub")}</p>
                    </div>
                  ) : (
                    <div className="entries-list">
                      {searchResults.map((item, idx) => (
                        <div
                          key={idx}
                          className="entry"
                          onClick={() => handleOpenEntryModal(item.entry)}
                        >
                          {item.entry.imagePaths && item.entry.imagePaths.length > 0 && (
                            <img
                              className="entry__thumb"
                              src={imgSrc(item.entry.imagePaths[0])}
                              alt=""
                              title={t("clickToZoom")}
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxImage(item.entry.imagePaths[0]);
                              }}
                            />
                          )}
                          <div className="entry__body">
                            <div className="entry__tags">
                              {searchScope === "all" && (
                                <span className="entry__project-tag">{item.project}</span>
                              )}
                              {item.entry.isAi && (
                                <span className="entry__ai-tag" title={lang === "tr" ? "AI tarafından oluşturuldu" : "Created by AI"}>
                                  <AiSparkleIcon size={11} />
                                </span>
                              )}
                            </div>
                            <div className="entry__preview">{item.matchedSnippet}</div>
                            <div className="entry__meta">{formatTimestamp(item.entry.modified)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : loading ? (
                <div className="empty-state">{t("loading")}</div>
              ) : entries.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state__title">{t("noEntriesTitle")}</p>
                  <p className="empty-state__sub">
                    {t("noEntriesSub")}
                  </p>
                </div>
              ) : (
                <>
                  {/* Tag Filter Bar */}
                  {Object.keys(projectTags).some((tag) => entries.some((e) => e.tags?.includes(tag))) && !searchQuery.trim() && (
                    <div className="devlog-tag-filter-bar">
                      <button
                        type="button"
                        className={`devlog-tag-filter-pill ${selectedTagFilter === null ? "devlog-tag-filter-pill--active" : ""}`}
                        onClick={() => setSelectedTagFilter(null)}
                      >
                        {t("filterAll")} ({entries.length})
                      </button>
                      {Object.entries(projectTags)
                        .filter(([tag]) => entries.some((e) => e.tags?.includes(tag)))
                        .map(([tag, color]) => {
                          const count = entries.filter((e) => e.tags?.includes(tag)).length;
                          const isActive = selectedTagFilter === tag;
                          return (
                            <button
                              key={tag}
                              type="button"
                              className={`devlog-tag-filter-pill ${isActive ? "devlog-tag-filter-pill--active" : ""}`}
                              style={{ "--tag-color": color } as React.CSSProperties}
                              onClick={() => setSelectedTagFilter(isActive ? null : tag)}
                            >
                              <span className="devlog-tag-badge__dot" />
                              <span>{tag}</span>
                              <span className="devlog-tag-filter-pill__count">{count}</span>
                            </button>
                          );
                        })}
                    </div>
                  )}

                  {selectedTagFilter && entries.filter((e) => e.tags?.includes(selectedTagFilter)).length === 0 ? (
                    <div className="empty-state">
                      <p className="empty-state__title">
                        {lang === "tr" ? `"${selectedTagFilter}" etiketine ait not bulunamadı` : `No notes found for tag "${selectedTagFilter}"`}
                      </p>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        style={{ marginTop: 10 }}
                        onClick={() => setSelectedTagFilter(null)}
                      >
                        {t("filterAll")}
                      </button>
                    </div>
                  ) : (
                    <div
                      className={`devlog-stream ${selectedTagFilter ? "devlog-stream--filtered" : ""} ${pointerDragIndex !== null ? "devlog-stream--dragging-active entries-list--dragging-active" : ""}`}
                    >
                      {(() => {
                        // While a tag filter is active the hierarchy stays visible: a matching
                        // sub-note is shown under its parent, which is dimmed when it does not match itself.
                        const flatMode = Boolean(selectedTagFilter);
                        const tagMatches = (e: EntryMeta) => Boolean(selectedTagFilter && e.tags?.includes(selectedTagFilter));
                        const renderCard = (entry: EntryMeta, idx: number, isChild: boolean): React.ReactNode => {
                        const childList = isChild ? [] : entries.filter((e) => e.parentId === entry.id && (!flatMode || tagMatches(e)));
                        const isNestTarget = !isChild && pointerNestIndex === idx;
                        const isContext = flatMode && !isChild && !tagMatches(entry);
                        const tagAddButton = (
                          <button
                            type="button"
                            className="devlog-tag-add-btn devlog-tag-add-btn--icon"
                            title={t("manageTags")}
                            aria-label={t("manageTags")}
                            onClick={(e) => {
                              e.stopPropagation();
                              setTagModalEntry(entry);
                            }}
                          >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                              <line x1="7" y1="7" x2="7.01" y2="7" />
                            </svg>
                          </button>
                        );
                        const isDragging = pointerDragIndex === idx;
                        const isDropTarget = pointerDropIndex === idx && pointerDragIndex !== null && pointerDragIndex !== idx;
                        const dropDirection = isDropTarget
                          ? (pointerDropIndex! > pointerDragIndex! ? "below" : "above")
                          : null;
                        const isInlineEditing = inlineEditingPath === entry.path;
                        const fullContent = noteContents[entry.path] ?? entry.preview ?? "";
                        const isLong = fullContent.length > 380 || fullContent.split("\n").filter((l) => l.trim().length > 0).length > 7;
                        const isExpanded = Boolean(expandedNotes[entry.path]);
                        const shouldClamp = isLong && !isExpanded && !isInlineEditing;

                        return (
                          <article
                            key={entry.id || entry.path}
                            data-index={isChild ? undefined : idx}
                            className={`devlog-item ${entry.kind === "pdf" ? "devlog-item--pdf" : ""} ${isChild ? "devlog-item--child" : ""} ${isContext ? "devlog-item--context" : ""} ${isNestTarget ? "devlog-item--nest-target" : ""} ${entry.pinned ? "devlog-item--pinned" : ""} ${isDragging ? "devlog-item--dragging" : ""} ${dropDirection ? `devlog-item--drop-target-${dropDirection}` : ""}`}
                            onPointerDown={isChild ? undefined : (e) => handleStartCardDrag(e, idx)}
                          >
                            {/* DevLog Item Header */}
                            <header className="devlog-item__header">
                              <div className="devlog-item__meta">
                                {!isChild && (
                                  <div
                                    className="devlog-item__drag-handle"
                                    title={t("reorderTitle")}
                                  >
                                    ⠿
                                  </div>
                                )}

                                {childList.length > 0 && !flatMode && (
                                  <button
                                    type="button"
                                    className="devlog-children-toggle"
                                    title={t("subNotesCount")(childList.length)}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setExpandedParents((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }));
                                    }}
                                  >
                                    <svg
                                      width="9"
                                      height="9"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="3"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      style={{ transform: expandedParents[entry.id] ? "none" : "rotate(-90deg)" }}
                                    >
                                      <polyline points="6 9 12 15 18 9" />
                                    </svg>
                                    <span>{childList.length}</span>
                                  </button>
                                )}

                                {entry.pinned && (
                                  <div className="devlog-item__pinned-badge" title={lang === "tr" ? "Başa sabitlendi" : "Pinned to top"}>
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                                      <path d="M16 3H8v2h1v5l-2 3v2h5v6l1 1 1-1v-6h5v-2l-2-3V5h1V3z" />
                                    </svg>
                                  </div>
                                )}

                                {entry.isAi && (
                                  <span className="entry__ai-tag" title={lang === "tr" ? "AI tarafından oluşturuldu" : "Created by AI"}>
                                    <AiSparkleIcon size={11} />
                                  </span>
                                )}

                                <time className="devlog-item__time">
                                  {formatTimestamp(entry.modified)}
                                </time>

                                {/* Tags stay on the first row next to the date */}
                                {(entry.tags || []).map((tagName) => {
                                  const color = projectTags[tagName] || "#f59e0b";
                                  return (
                                    <span
                                      key={tagName}
                                      className="devlog-tag-badge devlog-tag-badge--removable"
                                      style={{ "--tag-color": color } as React.CSSProperties}
                                      title={lang === "tr" ? `"${tagName}" etiketini bu nottan kaldırmak için tıklayın` : `Click to remove "${tagName}" tag`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleToggleTagOnEntry(entry, tagName);
                                      }}
                                    >
                                      <span className="devlog-tag-badge__dot" />
                                      <span>{tagName}</span>
                                      <span className="devlog-tag-badge__close" aria-hidden="true">✕</span>
                                    </span>
                                  );
                                })}
                                {tagAddButton}
                              </div>

                          {/* Quick Actions Toolbar */}
                          <div className="devlog-item__actions">
                            {!isChild && !flatMode && (
                              <button
                                type="button"
                                className="devlog-action-btn"
                                title={t("addSubNoteTitle")}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setNewNoteParentId(entry.id);
                                  setIsCreatingNote(true);
                                  setNewNoteContent("");
                                  setNewNoteImages([]);
                                  window.scrollTo({ top: 0, behavior: "smooth" });
                                }}
                              >
                                {t("addSubNote")}
                              </button>
                            )}

                            {isChild && (
                              <button
                                type="button"
                                className="devlog-action-btn"
                                title={t("detachNoteTitle")}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEntryParent(active, entry.id, null)
                                    .then(() => refreshEntries(active, true))
                                    .catch((err) => alert(errorText(err)));
                                }}
                              >
                                {t("detachNote")}
                              </button>
                            )}

                            <button
                              type="button"
                              className="devlog-action-btn devlog-action-btn--icon"
                              title={copiedPath === entry.path ? t("copied") : (lang === "tr" ? "Metni Kopyala" : "Copy Text")}
                              aria-label={lang === "tr" ? "Metni Kopyala" : "Copy Text"}
                              data-note-only="true"
                              onClick={(e) => handleCopyEntryText(entry, e)}
                            >
                              {copiedPath === entry.path ? (
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              ) : (
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                </svg>
                              )}
                            </button>

                            <button
                              type="button"
                              className={`devlog-action-btn devlog-action-btn--icon ${entry.pinned ? "devlog-action-btn--pinned" : ""}`}
                              title={entry.pinned ? (lang === "tr" ? "Sabitlemeyi Kaldır" : "Unpin") : (lang === "tr" ? "Başa Sabitle" : "Pin to Top")}
                              aria-label={entry.pinned ? t("unpin") : t("pin")}
                              onClick={(e) => handleTogglePin(entry, e)}
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill={entry.pinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M16 3H8v2h1v5l-2 3v2h5v6l1 1 1-1v-6h5v-2l-2-3V5h1V3z" />
                              </svg>
                            </button>

                            <button
                              type="button"
                              className="devlog-action-btn devlog-action-btn--icon"
                              data-note-only="true"
                              title={isInlineEditing ? (lang === "tr" ? "Düzenlemeyi Kapat" : "Close Editor") : (lang === "tr" ? "Düzenle" : "Edit")}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isInlineEditing) {
                                  setInlineEditingPath(null);
                                } else {
                                  startInlineEdit(entry);
                                }
                              }}
                            >
                              {isInlineEditing ? (
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <line x1="18" y1="6" x2="6" y2="18" />
                                  <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                              ) : (
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                                </svg>
                              )}
                            </button>

                            <button
                              type="button"
                              className="devlog-action-btn devlog-action-btn--icon devlog-action-btn--delete"
                              title={t("delete")}
                              aria-label={t("delete")}
                              onClick={(e) => handleDeleteEntry(entry, e)}
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                <path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                              </svg>
                            </button>
                          </div>
                        </header>

                        {/* DevLog Item Body */}
                        <div className="devlog-item__body">
                          {/* Attached Screenshots Reel */}
                          {entry.imagePaths && entry.imagePaths.length > 0 && (
                            <div className="devlog-item__gallery">
                              {entry.imagePaths.map((imgPath, imgIdx) => (
                                <div key={imgIdx} className="devlog-item__gallery-card">
                                  <img
                                    src={imgSrc(imgPath)}
                                    alt=""
                                    className="devlog-item__image"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setLightboxImage(imgPath);
                                    }}
                                    title={t("clickToZoom")}
                                  />
                                  {isInlineEditing && (
                                    <button
                                      type="button"
                                      className="devlog-item__image-delete"
                                      title={t("removeImage")}
                                      onClick={(e) => handleDeleteImageInline(entry, imgPath, e)}
                                    >
                                      ✕
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Content: Inline Editor or Direct Readable Text */}
                          {isInlineEditing ? (
                            <div className="devlog-item__editor-wrap" onClick={(e) => e.stopPropagation()}>
                              <textarea
                                className="devlog-item__editor"
                                value={inlineDraftText}
                                onChange={(e) => setInlineDraftText(e.target.value)}
                                placeholder={t("inlineEditorPlaceholder")}
                                autoFocus
                                rows={Math.max(4, Math.min(18, (inlineDraftText.split("\n").length + 2)))}
                                onKeyDown={(e) => {
                                  if ((e.ctrlKey || e.metaKey) && e.key === "s") {
                                    e.preventDefault();
                                    handleSaveInlineNote(entry);
                                  } else if (e.key === "Escape") {
                                    setInlineEditingPath(null);
                                  }
                                }}
                              />
                              <div className="devlog-item__editor-actions">
                                <div className="devlog-item__editor-left">
                                  <button
                                    type="button"
                                    className="btn btn--primary"
                                    onClick={() => handleSaveInlineNote(entry)}
                                  >
                                    💾 {t("save")} (Ctrl+S)
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn--secondary"
                                    onClick={() => setInlineEditingPath(null)}
                                  >
                                    {t("cancel")} (Esc)
                                  </button>
                                  {inlineStatus && (
                                    <span className="devlog-item__status">{inlineStatus}</span>
                                  )}
                                </div>
                                <span className="devlog-item__editor-hint">
                                  {t("inlineEditorHint")}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div
                              className={`devlog-item__content ${shouldClamp ? "devlog-item__content--clamped" : ""}`}
                              onDoubleClick={() => startInlineEdit(entry)}
                              title={t("doubleClickToEdit")}
                            >
                              {entry.kind === "pdf" ? (
                                <button
                                  type="button"
                                  className="pdf-card"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPdfEntry(entry);
                                  }}
                                >
                                  <span className="pdf-card__badge">{t("pdfBadge")}</span>
                                  <span className="pdf-card__name">{entry.preview || entry.name}</span>
                                  <span className="pdf-card__open">{t("pdfOpen")} →</span>
                                </button>
                              ) : (
                                renderDevLogContent(fullContent)
                              )}
                              {entry.kind !== "pdf" && !fullContent.trim() && (!entry.imagePaths || entry.imagePaths.length === 0) && (
                                <span className="devlog-empty">{t("emptyEntry")}</span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Dashed DevLog Divider or Seam Boundary with Button */}
                        {shouldClamp ? (
                          <div className="devlog-item__divider devlog-item__divider--with-btn">
                            <button
                              type="button"
                              className="devlog-expand-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleNoteExpand(entry.path);
                                if (childList.length > 0) setExpandedParents((prev) => ({ ...prev, [entry.id]: true }));
                              }}
                            >
                              <span>{t("readMore")}</span>
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="6 9 12 15 18 9" />
                              </svg>
                            </button>
                          </div>
                        ) : isLong && isExpanded && !isInlineEditing ? (
                          <div className="devlog-item__divider devlog-item__divider--with-btn">
                            <button
                              type="button"
                              className="devlog-collapse-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleNoteExpand(entry.path);
                                if (childList.length > 0) setExpandedParents((prev) => ({ ...prev, [entry.id]: false }));
                              }}
                            >
                              <span>{t("showLess")}</span>
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="18 15 12 9 6 15" />
                              </svg>
                            </button>
                          </div>
                        ) : (
                          <div className="devlog-item__divider" />
                        )}

                        {isNestTarget && <div className="devlog-nest-hint">↳ {t("nestHint")}</div>}

                        {childList.length > 0 && (flatMode || expandedParents[entry.id]) && (
                          <div className="devlog-children">
                            {childList.map((child) => renderCard(child, -1, true))}
                          </div>
                        )}
                      </article>
                    );
                        };
                        const list = flatMode
                          ? rootEntries.filter((r) => tagMatches(r) || entries.some((c) => c.parentId === r.id && tagMatches(c)))
                          : rootEntries;
                        return list.map((entry, idx) => renderCard(entry, idx, false));
                      })()}
                </div>
              )}
                </>
              )}
            </>
          )}
        </div>
      </main>

      {/* Note / Image / Mixed Editor & Viewer Modal */}
      {editingEntry && (
        <div className="modal-overlay" onClick={() => setEditingEntry(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div className="modal-card__title-box">
                <span className="modal-card__title">{editingEntry.name}</span>
                {editingEntry.isAi && (
                  <span className="entry__ai-tag" title={t("aiCreatedNote")}>
                    <AiSparkleIcon size={11} />
                  </span>
                )}
                <span className="modal-card__date">
                  {formatTimestamp(editingEntry.modified)}
                </span>
              </div>
              <button
                type="button"
                className="modal-card__close-btn"
                onClick={() => setEditingEntry(null)}
                title={lang === "tr" ? "Kapat (Esc)" : "Close (Esc)"}
              >
                ✕
              </button>
            </div>

            <div className="modal-card__body">
              {/* Image Gallery inside Modal */}
              {editingEntry.imagePaths && editingEntry.imagePaths.length > 0 && (
                <div className="modal-card__gallery">
                  {editingEntry.imagePaths.map((imgPath, i) => (
                    <div key={i} className="modal-card__gallery-item">
                      <img
                        src={imgSrc(imgPath)}
                        alt={t("imageAlt")(i + 1)}
                        className="modal-card__gallery-image"
                        onClick={() => setLightboxImage(imgPath)}
                        title={t("clickToZoom")}
                      />
                      <button
                        type="button"
                        className="modal-card__gallery-delete-btn"
                        title={t("removeImage")}
                        onClick={(e) => handleDeleteImageFromModal(imgPath, e)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Paste helper hint in modal */}
              <div className="modal-card__paste-hint">
                {lang === "tr" ? (
                  lang === "tr" ? <>Yeni ekran görüntüsü eklemek için doğrudan <strong>Ctrl+V</strong> ile yapıştırabilirsiniz.</> : <>To add a new screenshot, paste directly with <strong>Ctrl+V</strong>.</>
                ) : (
                  <>Paste new screenshots directly with <strong>Ctrl+V</strong>.</>
                )}
              </div>

              {(editingEntry.kind === "note" || editingEntry.kind === "mixed") && (
                <div className="modal-card__editor-wrap">
                  {editorLoading ? (
                    <div className="modal-card__loading">{t("loading")}</div>
                  ) : (
                    <textarea
                      className="modal-card__editor"
                      value={editorContent}
                      onChange={(e) => setEditorContent(e.target.value)}
                      placeholder={lang === "tr" ? "Not içeriğini buraya yazın..." : "Write note content here..."}
                      autoFocus={editingEntry.imagePaths.length === 0}
                    />
                  )}
                </div>
              )}
            </div>

            <div className="modal-card__footer">
              <div className="modal-card__footer-left">
                {(editingEntry.kind === "note" || editingEntry.kind === "mixed") && (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={handleSaveEditedNote}
                  >
                    💾 {t("save")} (Ctrl+S)
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => openEntry(editingEntry.path)}
                  title={lang === "tr" ? "İşletim sisteminin varsayılan uygulamasında aç" : "Open in system default app"}
                >
                  🔗 {lang === "tr" ? "Dış Programda Aç" : "Open in System App"}
                </button>
                <button
                  type="button"
                  className="btn btn--danger-subtle"
                  onClick={() => handleDeleteEntry(editingEntry)}
                >
                  🗑 {t("delete")}
                </button>
                {editorStatus && (
                  <span className="modal-card__status">{editorStatus}</span>
                )}
              </div>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setEditingEntry(null)}
              >
                {lang === "tr" ? "Kapat" : "Close"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox Modal */}
      {lightboxImage && (
        <div
          className="lightbox-overlay"
          onClick={() => setLightboxImage(null)}
          title={lang === "tr" ? "Kapatmak için tıklayın veya Esc tuşuna basın" : "Click to close or press Esc"}
        >
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <img
              src={imgSrc(lightboxImage)}
              alt={t("screenshotFullAlt")}
              className="lightbox-image"
            />
            <button
              type="button"
              className="lightbox-draw-btn"
              onClick={() => {
                setImageEdit(lightboxImage);
                setLightboxImage(null);
              }}
              title={t("imgDraw")}
            >
              ✎ {t("imgDraw")}
            </button>
            <button
              type="button"
              className="lightbox-close-btn"
              onClick={() => setLightboxImage(null)}
              title={lang === "tr" ? "Kapat (Esc)" : "Close (Esc)"}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* MCP Log & Status Modal */}
      {isMcpModalOpen && (
        <div className="modal-overlay" onClick={() => setIsMcpModalOpen(false)}>
          <div className="modal-card modal-card--mcp" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header mcp-modal__header">
              <div className="modal-card__title-box mcp-modal__title-box">
                <span className="modal-card__title">{t("mcpTitle")}</span>
                <span className="mcp-modal__subtitle">
                  {t("mcpSubtitle")}
                </span>
              </div>
              <button
                type="button"
                className="modal-card__close-btn"
                onClick={() => setIsMcpModalOpen(false)}
                title={lang === "tr" ? "Kapat (Esc)" : "Close (Esc)"}
              >
                ✕
              </button>
            </div>

            <div className="modal-card__content mcp-modal__body">
              {/* Summary stats */}
              <div className="mcp-modal__stats">
                <div className="mcp-modal__stat-card">
                  <span className="mcp-modal__stat-label">{t("mcpClientStatus")}</span>
                  <div className="mcp-modal__stat-value">
                    <span
                      className={`sidebar__mcp-pulse ${
                        mcpStatus?.isLiveProcessing
                          ? "sidebar__mcp-pulse--live"
                          : mcpStatus?.isConfigured
                          ? "sidebar__mcp-pulse--ready"
                          : ""
                      }`}
                    />
                    <span>
                      {mcpStatus?.isLiveProcessing
                        ? `${mcpStatus.detectedClient || "AI"} (${t("mcpProcessing")})`
                        : mcpStatus?.isConfigured
                        ? `${mcpStatus.detectedClient || "AI"} (${t("mcpReadyIdle")})`
                        : t("mcpNotConfigured")}
                    </span>
                  </div>
                  {mcpStatus?.lastActiveTime ? (
                    <span className="mcp-modal__stat-sub">
                      {t("mcpLastActive")(formatTimestamp(mcpStatus.lastActiveTime))}
                    </span>
                  ) : mcpStatus?.isConfigured ? (
                    <span className="mcp-modal__stat-sub">
                      {t("mcpTunnelOpen")}
                    </span>
                  ) : null}
                </div>

                <div className="mcp-modal__stat-card">
                  <span className="mcp-modal__stat-label">{t("mcpFirewall")}</span>
                  <span className="mcp-modal__stat-value mcp-modal__stat-value--scope">
                    {t("mcpProjectsAllowed")(
                      projects.filter((p) => isProjectMcpAllowed(p)).length,
                      projects.length
                    )}
                  </span>
                </div>

                <div className="mcp-modal__stat-card">
                  <span className="mcp-modal__stat-label">{t("mcpTotalOperations")}</span>
                  <span className="mcp-modal__stat-value">
                    {t("mcpLogEntriesCount")(mcpStatus?.logs.length || 0)}
                  </span>
                </div>
              </div>

              {/* One-click Copyable MCP Setup Configuration */}
              <div className="mcp-modal__setup-box">
                <div className="mcp-modal__setup-header">
                  <div className="mcp-modal__setup-title-group">
                    <span className="mcp-modal__setup-title">{t("mcpConnectionSetup")}</span>
                    <span className="mcp-modal__setup-sub">
                      {t("mcpConnectionSetupDesc")}
                    </span>
                  </div>
                  <div className="mcp-modal__client-tabs">
                    <button
                      type="button"
                      className={`mcp-modal__client-tab ${mcpClientTab === "json" ? "mcp-modal__client-tab--active" : ""}`}
                      onClick={() => setMcpClientTab("json")}
                    >
                      {t("mcpStandardJson")}
                    </button>
                    <button
                      type="button"
                      className={`mcp-modal__client-tab ${mcpClientTab === "codex" ? "mcp-modal__client-tab--active" : ""}`}
                      onClick={() => setMcpClientTab("codex")}
                    >
                      {t("mcpCodexToml")}
                    </button>
                  </div>
                </div>

                <div className="mcp-modal__setup-targets">
                  {mcpClientTab === "json" ? (
                    <>
                      <div className="mcp-modal__setup-target">
                        <span>Antigravity</span>
                        <code>~/.gemini/config/mcp_config.json</code>
                      </div>
                      <div className="mcp-modal__setup-target">
                        <span>Claude Desktop</span>
                        <code>%APPDATA%\Claude\claude_desktop_config.json</code>
                      </div>
                      <div className="mcp-modal__setup-target">
                        <span>Cursor</span>
                        <code>~/.cursor/mcp.json</code>
                      </div>
                    </>
                  ) : (
                    <div className="mcp-modal__setup-target">
                      <span>Codex CLI</span>
                      <code>~/.codex/config.toml</code>
                    </div>
                  )}
                </div>

                <div className="mcp-modal__code-wrap">
                  <div className="mcp-modal__code-toolbar">
                    <span className="mcp-modal__code-lang">
                      {mcpClientTab === "json" ? "json" : "toml"}
                    </span>
                    <button
                      type="button"
                      className={`mcp-modal__code-copy-btn ${mcpConfigCopied ? "mcp-modal__code-copy-btn--success" : ""}`}
                      onClick={() => handleCopyMcpConfig(getMcpConfigSnippet(mcpClientTab, mcpStatus?.serverScriptPath))}
                    >
                      {mcpConfigCopied ? t("copied") : t("copy")}
                    </button>
                  </div>
                  <pre className="mcp-modal__code-block">
                    {getMcpConfigSnippet(mcpClientTab, mcpStatus?.serverScriptPath)}
                  </pre>
                </div>
              </div>

              {/* Project AI Access Control Firewall */}
              <div className="mcp-modal__firewall">
                <div className="mcp-modal__firewall-header">
                  <span className="mcp-modal__firewall-title">{t("mcpProjectPermissions")}</span>
                  <span className="mcp-modal__firewall-sub">
                    {t("mcpProjectPermissionsDesc")}
                  </span>
                </div>
                <div className="mcp-modal__firewall-grid">
                  {projects.map((proj) => {
                    const isAllowed = isProjectMcpAllowed(proj);
                    return (
                      <div key={proj} className="mcp-modal__firewall-item" title={proj}>
                        <div className="mcp-modal__firewall-name-wrap">
                          <span
                            className={`mcp-modal__firewall-dot ${
                              isAllowed ? "mcp-modal__firewall-dot--on" : "mcp-modal__firewall-dot--off"
                            }`}
                          />
                          <span className="mcp-modal__firewall-name">{proj}</span>
                        </div>
                        <button
                          type="button"
                          className={`mcp-modal__firewall-btn ${
                            isAllowed ? "mcp-modal__firewall-btn--allowed" : "mcp-modal__firewall-btn--blocked"
                          }`}
                          onClick={(e) => handleToggleProjectMcp(proj, e)}
                          title={isAllowed ? t("mcpRevokeAccessTitle") : t("mcpGrantAccessTitle")}
                        >
                          {isAllowed ? t("mcpAccessAllowed") : t("mcpAccessBlocked")}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Scoped AI Permission Controls */}
              <div className="mcp-modal__permissions">
                <div className="mcp-modal__permissions-header">
                  <span className="mcp-modal__permissions-title">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    {t("mcpPermissionsScope")}
                  </span>
                  <span className="mcp-modal__permissions-sub">
                    {t("mcpPermissionsScopeDesc")}
                  </span>
                </div>

                <div className="mcp-modal__perm-list">
                  <div className="mcp-modal__perm-row">
                    <div className="mcp-modal__perm-info">
                      <span className="mcp-modal__perm-label">{t("mcpEditPermissionLabel")}</span>
                      <span className="mcp-modal__perm-desc">
                        {mcpStatus?.allowAiEdit === "all"
                          ? t("mcpEditAllDesc")
                          : mcpStatus?.allowAiEdit === "none"
                          ? t("mcpEditNoneDesc")
                          : t("mcpEditOnlyAiDesc")}
                      </span>
                    </div>
                    <div className="mcp-modal__perm-options">
                      <button
                        type="button"
                        className={`mcp-modal__perm-btn ${(!mcpStatus?.allowAiEdit || mcpStatus.allowAiEdit === "only_ai") ? "mcp-modal__perm-btn--active" : ""}`}
                        onClick={() => handleSetPermissionSetting("allowAiEdit", "only_ai")}
                        title={lang === "tr" ? "Yalnızca AI'ın oluşturduğu notları ve projeleri düzenleyebilir" : "Can only edit notes and projects created by AI"}
                      >
                        {t("mcpBtnOnlyAi")}
                      </button>
                      <button
                        type="button"
                        className={`mcp-modal__perm-btn ${mcpStatus?.allowAiEdit === "all" ? "mcp-modal__perm-btn--active" : ""}`}
                        onClick={() => handleSetPermissionSetting("allowAiEdit", "all")}
                        title={lang === "tr" ? "Tüm notları düzenleyebilir" : "Can edit all notes"}
                      >
                        {t("mcpBtnAll")}
                      </button>
                      <button
                        type="button"
                        className={`mcp-modal__perm-btn ${mcpStatus?.allowAiEdit === "none" ? "mcp-modal__perm-btn--active" : ""}`}
                        onClick={() => handleSetPermissionSetting("allowAiEdit", "none")}
                        title={lang === "tr" ? "Hiçbir notu düzenleyemez" : "Cannot edit any notes"}
                      >
                        {t("mcpBtnOff")}
                      </button>
                    </div>
                  </div>

                  <div className="mcp-modal__perm-row">
                    <div className="mcp-modal__perm-info">
                      <span className="mcp-modal__perm-label">{t("mcpDeletePermissionLabel")}</span>
                      <span className="mcp-modal__perm-desc">
                        {mcpStatus?.allowAiDelete === "all"
                          ? t("mcpDeleteAllDesc")
                          : mcpStatus?.allowAiDelete === "none"
                          ? t("mcpDeleteNoneDesc")
                          : t("mcpDeleteOnlyAiDesc")}
                      </span>
                    </div>
                    <div className="mcp-modal__perm-options">
                      <button
                        type="button"
                        className={`mcp-modal__perm-btn ${(!mcpStatus?.allowAiDelete || mcpStatus.allowAiDelete === "only_ai") ? "mcp-modal__perm-btn--active" : ""}`}
                        onClick={() => handleSetPermissionSetting("allowAiDelete", "only_ai")}
                        title={lang === "tr" ? "Yalnızca AI'ın oluşturduğu notları ve projeleri silebilir" : "Can only delete projects and notes created by AI"}
                      >
                        {t("mcpBtnOnlyAi")}
                      </button>
                      <button
                        type="button"
                        className={`mcp-modal__perm-btn ${mcpStatus?.allowAiDelete === "all" ? "mcp-modal__perm-btn--active" : ""}`}
                        onClick={() => handleSetPermissionSetting("allowAiDelete", "all")}
                        title={lang === "tr" ? "Tüm not ve görevleri silebilir" : "Can delete all notes and tasks"}
                      >
                        {t("mcpBtnAll")}
                      </button>
                      <button
                        type="button"
                        className={`mcp-modal__perm-btn ${mcpStatus?.allowAiDelete === "none" ? "mcp-modal__perm-btn--active" : ""}`}
                        onClick={() => handleSetPermissionSetting("allowAiDelete", "none")}
                        title={lang === "tr" ? "Hiçbir şeyi silemez" : "Cannot delete anything"}
                      >
                        {t("mcpBtnOff")}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Per-project permission overrides */}
              {(() => {
                const rank: Record<string, number> = { none: 0, only_ai: 1, all: 2 };
                const overrides = mcpStatus?.projectOverrides ?? {};
                const shown = projects.filter(
                  (p) =>
                    Object.prototype.hasOwnProperty.call(overrides, p.toLowerCase()) ||
                    overridePending.some((x) => x.toLowerCase() === p.toLowerCase())
                );
                const available = projects.filter((p) => !shown.includes(p));
                const globalOf = (key: "allowAiEdit" | "allowAiDelete") => mcpStatus?.[key] || "only_ai";
                const rows: { key: "allowAiEdit" | "allowAiDelete"; label: string }[] = [
                  { key: "allowAiEdit", label: t("mcpEditPermissionLabel") },
                  { key: "allowAiDelete", label: t("mcpDeletePermissionLabel") },
                ];
                const options: { value: string | null; label: string }[] = [
                  { value: null, label: t("mcpBtnGlobal") },
                  { value: "only_ai", label: t("mcpBtnOnlyAi") },
                  { value: "all", label: t("mcpBtnAll") },
                  { value: "none", label: t("mcpBtnOff") },
                ];
                return (
                  <div className="mcp-modal__overrides">
                    <div className="mcp-modal__overrides-head">
                      <div className="mcp-modal__overrides-text">
                        <span className="mcp-modal__overrides-title">{t("mcpOverridesTitle")}</span>
                        <span className="mcp-modal__permissions-sub">{t("mcpOverridesDesc")}</span>
                      </div>
                      <select
                        className="mcp-modal__override-select"
                        value=""
                        disabled={available.length === 0}
                        onChange={(e) => {
                          const name = e.target.value;
                          if (name) setOverridePending((prev) => [...prev, name]);
                        }}
                      >
                        <option value="">{t("mcpAddOverride")}</option>
                        {available.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>

                    {shown.map((proj) => {
                      const ov = overrides[proj.toLowerCase()] ?? {};
                      return (
                        <div key={proj} className="mcp-modal__override-card">
                          <div className="mcp-modal__override-card-head">
                            <span className="mcp-modal__override-name">{proj}</span>
                            <button
                              type="button"
                              className="mcp-modal__override-remove"
                              title={t("mcpOverrideRemove")}
                              onClick={() => handleRemoveOverride(proj)}
                            >
                              ✕
                            </button>
                          </div>
                          {rows.map(({ key, label }) => {
                            const current = ov[key] ?? null;
                            const exceeds = current !== null && (rank[current] ?? 1) > (rank[globalOf(key)] ?? 1);
                            return (
                              <div key={key} className="mcp-modal__override-row">
                                <span className="mcp-modal__override-label">
                                  {label}
                                  {exceeds && <em className="mcp-modal__override-badge">{t("mcpOverrideExceeds")}</em>}
                                </span>
                                <div className="mcp-modal__perm-options">
                                  {options.map((o) => (
                                    <button
                                      key={o.label}
                                      type="button"
                                      className={`mcp-modal__perm-btn ${current === o.value ? "mcp-modal__perm-btn--active" : ""}`}
                                      onClick={() => handleSetOverride(proj, key, o.value)}
                                    >
                                      {o.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Log actions */}
              <div className="mcp-modal__log-header">
                <span className="mcp-modal__log-title">{t("mcpRecentLogs")}</span>
                {mcpStatus?.logs && mcpStatus.logs.length > 0 && (
                  <button
                    type="button"
                    className="btn btn--secondary mcp-modal__clear-btn"
                    onClick={handleClearMcpLogs}
                  >
                    {t("mcpClearLogs")}
                  </button>
                )}
              </div>

              {/* Log entries */}
              {!mcpStatus?.logs || mcpStatus.logs.length === 0 ? (
                <div className="mcp-modal__empty">
                  {t("mcpNoLogsYet")}
                </div>
              ) : (
                <div className="mcp-modal__log-list">
                  {mcpStatus.logs.map((log) => (
                    <div key={log.id} className="mcp-log-item">
                      <div className="mcp-log-item__header">
                        <span className="mcp-log-item__tool">{log.tool}</span>
                        <span className="mcp-log-item__project">
                          {lang === "en" ? ({ "Tüm Projeler": "All Projects", "Genel": "General" } as Record<string, string>)[log.project] ?? log.project : log.project}
                        </span>
                        <span className="mcp-log-item__time">{formatTimestamp(log.timestamp)}</span>
                      </div>
                      <div className="mcp-log-item__details">{lang === "en" && log.detailsEn ? log.detailsEn : log.details}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-card__footer">
              <div className="modal-card__footer-left">
                <span className="mcp-modal__footer-hint">
                  {t("mcpFooterHint")}
                </span>
              </div>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setIsMcpModalOpen(false)}
              >
                {lang === "tr" ? "Kapat" : "Close"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {isSettingsOpen && (
        <div className="modal-overlay" onClick={() => setIsSettingsOpen(false)}>
          <div className="modal-card modal-card--settings" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div className="modal-card__title-box">
                <span className="modal-card__title">⚙️ {t("settingsTitle")}</span>
              </div>
              <button
                type="button"
                className="modal-card__close-btn"
                onClick={() => setIsSettingsOpen(false)}
                title={lang === "tr" ? "Kapat (Esc)" : "Close (Esc)"}
              >
                ✕
              </button>
            </div>

            {/* Settings Tabs */}
            <div className="settings-tabs">
              <button
                type="button"
                className={`settings-tab-btn ${settingsTab === "appearance" ? "settings-tab-btn--active" : ""}`}
                onClick={() => setSettingsTab("appearance")}
              >
                🎨 {t("appearance")}
              </button>
              <button
                type="button"
                className={`settings-tab-btn ${settingsTab === "shortcuts" ? "settings-tab-btn--active" : ""}`}
                onClick={() => setSettingsTab("shortcuts")}
              >
                ⌨️ {t("shortcuts")}
              </button>
              <button
                type="button"
                className={`settings-tab-btn ${settingsTab === "about" ? "settings-tab-btn--active" : ""}`}
                onClick={() => setSettingsTab("about")}
              >
                ℹ️ {t("about")}
              </button>
            </div>

            {/* Settings Body */}
            <div className="settings-body">
              {settingsTab === "appearance" && (
                <>
                  {/* Language Selection */}
                  <div className="settings-group">
                    <span className="settings-group__title">{t("languageLabel")}</span>
                    <div className="settings-grid">
                      <div
                        className={`settings-card ${lang === "tr" ? "settings-card--active" : ""}`}
                        onClick={() => handleLanguageChange("tr")}
                      >
                        <div className="settings-card__radio">
                          <div className="settings-card__radio-inner" />
                        </div>
                        <div className="settings-card__info">
                          <span className="settings-card__title">🇹🇷 Türkçe</span>
                          <span className="settings-card__desc">Varsayılan dil</span>
                        </div>
                      </div>

                      <div
                        className={`settings-card ${lang === "en" ? "settings-card--active" : ""}`}
                        onClick={() => handleLanguageChange("en")}
                      >
                        <div className="settings-card__radio">
                          <div className="settings-card__radio-inner" />
                        </div>
                        <div className="settings-card__info">
                          <span className="settings-card__title">🇬🇧 English</span>
                          <span className="settings-card__desc">English localization</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Startup */}
                  <div className="settings-group">
                    <span className="settings-group__title">{t("startupLabel")}</span>
                    <label className={`settings-toggle ${!startup.supported ? "settings-toggle--disabled" : ""}`}>
                      <input
                        type="checkbox"
                        checked={startup.enabled}
                        disabled={!startup.supported}
                        onChange={(e) => handleStartupChange(e.target.checked, startup.startHidden)}
                      />
                      <span className="settings-card__info">
                        <span className="settings-card__title">{t("startupEnable")}</span>
                        <span className="settings-card__desc">{t("startupEnableDesc")}</span>
                      </span>
                    </label>
                    <label className={`settings-toggle ${!startup.supported || !startup.enabled ? "settings-toggle--disabled" : ""}`}>
                      <input
                        type="checkbox"
                        checked={startup.startHidden}
                        disabled={!startup.supported || !startup.enabled}
                        onChange={(e) => handleStartupChange(startup.enabled, e.target.checked)}
                      />
                      <span className="settings-card__info">
                        <span className="settings-card__title">{t("startupHidden")}</span>
                        <span className="settings-card__desc">{t("startupHiddenDesc")}</span>
                      </span>
                    </label>
                    {!startup.supported && <span className="settings-card__desc">{t("startupDevOnly")}</span>}
                  </div>

                  {/* Theme Selection */}
                  <div className="settings-group">
                    <span className="settings-group__title">{t("themeLabel")}</span>
                    <div className="settings-grid">
                      {/* Amber */}
                      <div
                        className={`settings-card ${theme === "amber" ? "settings-card--active" : ""}`}
                        onClick={() => handleThemeChange("amber")}
                      >
                        <div
                          className="settings-theme-swatch"
                          style={{ background: "linear-gradient(135deg, #1c1c20 50%, #e5a95d 50%)" }}
                        />
                        <div className="settings-card__info">
                          <span className="settings-card__title">{t("themeAmber")}</span>
                          <span className="settings-card__desc">{t("themeAmberDesc")}</span>
                        </div>
                      </div>

                      {/* OLED */}
                      <div
                        className={`settings-card ${theme === "oled" ? "settings-card--active" : ""}`}
                        onClick={() => handleThemeChange("oled")}
                      >
                        <div
                          className="settings-theme-swatch"
                          style={{ background: "linear-gradient(135deg, #000000 50%, #f59e0b 50%)" }}
                        />
                        <div className="settings-card__info">
                          <span className="settings-card__title">{t("themeOled")}</span>
                          <span className="settings-card__desc">{t("themeOledDesc")}</span>
                        </div>
                      </div>

                      {/* Emerald */}
                      <div
                        className={`settings-card ${theme === "emerald" ? "settings-card--active" : ""}`}
                        onClick={() => handleThemeChange("emerald")}
                      >
                        <div
                          className="settings-theme-swatch"
                          style={{ background: "linear-gradient(135deg, #0b1512 50%, #10b981 50%)" }}
                        />
                        <div className="settings-card__info">
                          <span className="settings-card__title">{t("themeEmerald")}</span>
                          <span className="settings-card__desc">{t("themeEmeraldDesc")}</span>
                        </div>
                      </div>

                      {/* Slate */}
                      <div
                        className={`settings-card ${theme === "slate" ? "settings-card--active" : ""}`}
                        onClick={() => handleThemeChange("slate")}
                      >
                        <div
                          className="settings-theme-swatch"
                          style={{ background: "linear-gradient(135deg, #0f141c 50%, #60a5fa 50%)" }}
                        />
                        <div className="settings-card__info">
                          <span className="settings-card__title">{t("themeSlate")}</span>
                          <span className="settings-card__desc">{t("themeSlateDesc")}</span>
                        </div>
                      </div>

                      {/* Paper Light */}
                      <div
                        className={`settings-card ${theme === "paper" ? "settings-card--active" : ""}`}
                        onClick={() => handleThemeChange("paper")}
                      >
                        <div
                          className="settings-theme-swatch"
                          style={{ background: "linear-gradient(135deg, #f8f6f0 50%, #d97706 50%)" }}
                        />
                        <div className="settings-card__info">
                          <span className="settings-card__title">{t("themePaper")}</span>
                          <span className="settings-card__desc">{t("themePaperDesc")}</span>
                        </div>
                      </div>

                      {/* Nordic Frost */}
                      <div
                        className={`settings-card ${theme === "nordic" ? "settings-card--active" : ""}`}
                        onClick={() => handleThemeChange("nordic")}
                      >
                        <div
                          className="settings-theme-swatch"
                          style={{ background: "linear-gradient(135deg, #f4f6fa 50%, #2563eb 50%)" }}
                        />
                        <div className="settings-card__info">
                          <span className="settings-card__title">{t("themeNordic")}</span>
                          <span className="settings-card__desc">{t("themeNordicDesc")}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {settingsTab === "shortcuts" && (
                <div className="shortcuts-table">
                  {/* Interactive Quick Capture Shortcut Row */}
                  <div className="shortcuts-row shortcuts-row--capture">
                    <span className="shortcuts-row__desc">{t("shortcutQuickCapture")}</span>
                    <div className="shortcuts-row__keys">
                      {captureShortcut.split("+").map((keyPart, i) => (
                        <kbd key={i} className="shortcut-kbd">{keyPart.trim()}</kbd>
                      ))}
                      <button
                        type="button"
                        className="shortcuts-row__edit-btn"
                        onClick={() => {
                          setIsEditingShortcut(!isEditingShortcut);
                          setShortcutDraft(captureShortcut);
                          setShortcutError("");
                        }}
                        title={t("shortcutEditBtn")}
                      >
                        ✏️ {t("shortcutEditBtn")}
                      </button>
                    </div>
                  </div>

                  {/* Editing Panel for Quick Capture */}
                  {isEditingShortcut && (
                    <div className="shortcut-edit-panel">
                      <div className="shortcut-presets">
                        <span className="shortcut-edit-hint">
                          {lang === "tr" ? "Hızlı Seçim:" : "Presets:"}
                        </span>
                        {["Ctrl+Shift+N", "Alt+Space", "Ctrl+Alt+N", "Ctrl+Shift+Space"].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={`shortcut-preset-btn ${shortcutDraft === preset ? "shortcut-preset-btn--active" : ""}`}
                            onClick={() => {
                              setShortcutDraft(preset);
                              handleSaveCaptureShortcut(preset);
                            }}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>

                      <div className="shortcut-input-row">
                        <input
                          type="text"
                          className="shortcut-text-input"
                          value={shortcutDraft}
                          onChange={(e) => setShortcutDraft(e.target.value)}
                          placeholder={t("shortcutPlaceholder")}
                        />
                        <button
                          type="button"
                          className="btn btn--primary"
                          onClick={() => handleSaveCaptureShortcut()}
                        >
                          {t("shortcutSaveBtn")}
                        </button>
                        <button
                          type="button"
                          className="btn btn--secondary"
                          onClick={() => {
                            setIsEditingShortcut(false);
                            setShortcutError("");
                          }}
                        >
                          {t("cancel")}
                        </button>
                      </div>

                      <div className="shortcut-edit-footer">
                        <span className="shortcut-edit-hint">{t("shortcutHint")}</span>
                        {captureShortcut !== "Ctrl+Shift+N" && (
                          <button
                            type="button"
                            className="shortcuts-row__edit-btn"
                            onClick={handleResetCaptureShortcut}
                          >
                            ↺ {t("shortcutResetBtn")}
                          </button>
                        )}
                      </div>

                      {shortcutError && (
                        <span className="shortcut-feedback--error">{shortcutError}</span>
                      )}
                      {shortcutStatus && (
                        <span className="shortcut-feedback--success">{shortcutStatus}</span>
                      )}
                    </div>
                  )}

                  <div className="shortcuts-row">
                    <span className="shortcuts-row__desc">{t("shortcutSearch")}</span>
                    <div className="shortcuts-row__keys">
                      <kbd className="shortcut-kbd">Ctrl</kbd>
                      <kbd className="shortcut-kbd">F</kbd>
                    </div>
                  </div>
                  <div className="shortcuts-row">
                    <span className="shortcuts-row__desc">{t("shortcutSave")}</span>
                    <div className="shortcuts-row__keys">
                      <kbd className="shortcut-kbd">Ctrl</kbd>
                      <kbd className="shortcut-kbd">S</kbd>
                    </div>
                  </div>
                  <div className="shortcuts-row">
                    <span className="shortcuts-row__desc">{t("shortcutPaste")}</span>
                    <div className="shortcuts-row__keys">
                      <kbd className="shortcut-kbd">Ctrl</kbd>
                      <kbd className="shortcut-kbd">V</kbd>
                    </div>
                  </div>
                  <div className="shortcuts-row">
                    <span className="shortcuts-row__desc">{t("shortcutEsc")}</span>
                    <div className="shortcuts-row__keys">
                      <kbd className="shortcut-kbd">Esc</kbd>
                    </div>
                  </div>
                </div>
              )}

              {settingsTab === "about" && (
                <div className="about-panel">
                  <div className="about-logo">
                    Mind<span>Pipe</span>
                  </div>
                  <p className="about-desc">{t("aboutDesc")}</p>
                  <label className="settings-toggle">
                    <input
                      type="checkbox"
                      checked={updateCheckOn}
                      onChange={(e) => handleUpdateCheckToggle(e.target.checked)}
                    />
                    <span className="settings-card__info">
                      <span className="settings-card__title">{t("updateCheckEnable")}</span>
                      <span className="settings-card__desc">{t("updateCheckEnableDesc")}</span>
                    </span>
                  </label>
                  <div className="about-meta">
                    <span className="about-meta__item">{t("versionLabel")}: <strong>{appVersion ? `v${appVersion}` : "—"}</strong></span>
                    <span className="about-meta__item">{t("licenseLabel")}: <strong>MIT</strong></span>
                  </div>
                  <button
                    type="button"
                    className="about-github-btn"
                    onClick={async () => {
                      try {
                        await openUrl("https://github.com/YusufB5/MindPipe");
                      } catch (err) {
                        console.error("Failed to open GitHub URL:", err);
                        window.open("https://github.com/YusufB5/MindPipe", "_blank");
                      }
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
                    </svg>
                    <span>{t("viewOnGithub")}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="modal-card__footer">
              <div className="modal-card__footer-left" />
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setIsSettingsOpen(false)}
              >
                {lang === "tr" ? "Kapat" : "Close"}
              </button>
            </div>
          </div>
        </div>
      )}



      {dropActive && (
        <div className="drop-overlay">
          <span>{t("dropOverlay")}</span>
        </div>
      )}
      {dropToast && <div className="drop-toast">{dropToast}</div>}

      {imageEdit && (
        <Suspense fallback={<div className="pdf-viewer"><div className="pdf-viewer__empty">{t("pdfLoading")}</div></div>}>
          <PdfAnnotator
            imageMode
            entry={{ id: imageEdit, name: imageEdit, path: imageEdit, imagePaths: [], kind: "image", modified: Date.now(), pinned: false }}
            lang={lang}
            onImageSaved={() => {
              setImgRev((r) => r + 1);
              void refreshEntries(active, true);
            }}
            onClose={() => {
              setImageEdit(null);
              void refreshEntries(active, true);
            }}
          />
        </Suspense>
      )}

      {pdfEntry && (
        <Suspense fallback={<div className="pdf-viewer"><div className="pdf-viewer__empty">{t("pdfLoading")}</div></div>}>
          <PdfAnnotator
            entry={pdfEntry}
            lang={lang}
            onClose={() => {
              setPdfEntry(null);
              void refreshEntries(active, true);
            }}
          />
        </Suspense>
      )}

      {updateInfo && (
        <div className="update-notice" role="status">
          <span className="update-notice__text">
            {t("updateAvailable")} <strong>v{updateInfo.version}</strong>
          </span>
          {(() => {
            const noteLines = formatReleaseNotes(updateInfo.notes);
            return noteLines.length > 0 ? (
              <div className="update-notice__notes">
                <span className="update-notice__notes-title">{t("updateWhatsNew")}</span>
                {noteLines.map((line, i) => (
                  <p key={i} className={line.bullet ? "update-notice__note update-notice__note--bullet" : "update-notice__note"}>
                    {line.text}
                  </p>
                ))}
              </div>
            ) : null;
          })()}
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              openUpdatePage(updateInfo.url);
              dismissedUpdateRef.current = updateInfo.version;
              setUpdateInfo(null);
            }}
          >
            {t("updateOpen")}
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              dismissedUpdateRef.current = updateInfo.version;
              setUpdateInfo(null);
            }}
          >
            {t("updateLater")}
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              skipUpdateVersion(updateInfo.version);
              setUpdateInfo(null);
            }}
          >
            {t("updateSkip")}
          </button>
        </div>
      )}

      {/* Share / Import Modal */}
      {shareOpen && (
        <div className="tag-modal-overlay" onClick={() => setShareOpen(false)}>
          <div className="tag-modal share-modal" onClick={(e) => e.stopPropagation()}>
            <div className="tag-modal__header">
              <div className="tag-modal__title">
                <span>{t("shareTitle")}</span>
              </div>
              <button type="button" className="tag-modal__close" onClick={() => setShareOpen(false)}>✕</button>
            </div>

            <section className="share-modal__section">
              <h4 className="share-modal__heading">{t("shareExportTitle")} · {active}</h4>
              <p className="share-modal__desc">{t("shareExportDesc")}</p>
              <button type="button" className="tag-modal__btn" disabled={shareBusy} onClick={handleExportProject}>
                {t("shareExportBtn")}
              </button>
              {shareExport && (
                <div className="share-modal__result">
                  <span>{t("shareExported")(shareExport.fileCount)}</span>
                  <code className="share-modal__path">{shareExport.path}</code>
                  <button type="button" className="share-modal__link" onClick={() => revealInFolder(shareExport.path).catch(() => {})}>
                    {t("shareReveal")}
                  </button>
                </div>
              )}
            </section>

            <section className="share-modal__section">
              <h4 className="share-modal__heading">{t("shareImportTitle")}</h4>
              <p className="share-modal__desc">{t("shareImportDesc")}</p>
              <label className="tag-modal__btn share-modal__file">
                {t("shareChoose")}
                <input type="file" accept=".mindpipe" hidden disabled={shareBusy} onChange={handlePickBundle} />
              </label>

              {shareImport && (
                <div className="share-modal__result">
                  <span>{t("shareFileInfo")(shareImport.info.projectName, shareImport.info.fileCount)}</span>
                  <span>
                    {shareImport.info.matchById
                      ? t("shareMatchById")(shareImport.info.matchById)
                      : shareImport.info.matchByName
                      ? t("shareMatchByName")(shareImport.info.matchByName)
                      : t("shareNoMatch")}
                  </span>
                  <div className="share-modal__choices">
                    {(shareImport.info.matchById || shareImport.info.matchByName) && (
                      <button
                        type="button"
                        className="tag-modal__btn"
                        disabled={shareBusy}
                        onClick={() => handleRunImport("merge", (shareImport.info.matchById || shareImport.info.matchByName) as string)}
                      >
                        {t("shareMergeInto")((shareImport.info.matchById || shareImport.info.matchByName) as string)}
                      </button>
                    )}
                    <button
                      type="button"
                      className={shareImport.info.matchById || shareImport.info.matchByName ? "share-modal__secondary" : "tag-modal__btn"}
                      disabled={shareBusy}
                      onClick={() => handleRunImport("new")}
                    >
                      {t("shareAsNew")}
                    </button>
                    <button type="button" className="share-modal__secondary" onClick={() => setShareImport(null)}>
                      {t("cancel")}
                    </button>
                  </div>
                </div>
              )}

              {shareResult && (
                <div className="share-modal__result">
                  <strong>{shareResult.project}</strong>
                  <span>{t("shareDone")(shareResult.summary)}</span>
                  {shareResult.summary.conflicts > 0 && <span>{t("shareConflictHint")}</span>}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* AI Trash Modal */}
      {trashOpen && (
        <div className="tag-modal-overlay" onClick={() => setTrashOpen(false)}>
          <div className="tag-modal trash-modal" onClick={(e) => e.stopPropagation()}>
            <div className="tag-modal__header">
              <div className="tag-modal__title">
                <span>{t("trashTitle")} · {active}</span>
              </div>
              <button type="button" className="tag-modal__close" onClick={() => setTrashOpen(false)}>✕</button>
            </div>
            {trashItems.length === 0 ? (
              <div style={{ fontSize: "12px", color: "var(--text-dim)", padding: "8px 0" }}>{t("trashEmpty")}</div>
            ) : (
              <div className="trash-modal__list">
                {trashItems.map((item) => (
                  <div key={item.file} className="trash-modal__item">
                    <div className="trash-modal__info">
                      <span className="trash-modal__name">{item.original}</span>
                      <span className="trash-modal__time">{formatTimestamp(item.deletedAt)}</span>
                      {item.preview && <span className="trash-modal__preview">{item.preview}</span>}
                    </div>
                    <div className="trash-modal__actions">
                      <button type="button" className="tag-modal__btn" onClick={() => handleRestoreTrash(item.file)}>
                        {t("trashRestore")}
                      </button>
                      <button type="button" className="trash-modal__purge" onClick={() => handlePurgeTrash(item.file)}>
                        {t("trashPurge")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="trash-modal__footer">
              <button
                type="button"
                className="trash-modal__purge"
                disabled={trashItems.length === 0}
                onClick={handleEmptyTrash}
              >
                {t("trashEmptyBtn")}
              </button>
            </div>

            <details className="trash-modal__auto">
              <summary>{t("trashAutoTitle")}{trashSettings.enabled ? " ✓" : ""}</summary>
              <label className="trash-modal__auto-row">
                <input
                  type="checkbox"
                  checked={trashSettings.enabled}
                  onChange={(e) => handleSaveTrashSettings({ ...trashSettings, enabled: e.target.checked })}
                />
                <span>{t("trashAutoEnable")}</span>
              </label>
              <div className="trash-modal__auto-row">
                <input
                  type="number"
                  min={1}
                  className="trash-modal__num"
                  defaultValue={trashSettings.days}
                  key={`d${trashSettings.days}`}
                  onBlur={(e) => handleSaveTrashSettings({ ...trashSettings, days: Math.max(1, Number(e.target.value) || 1) })}
                />
                <span>{t("trashAutoDaysLabel")}</span>
              </div>
              <div className="trash-modal__auto-row">
                <span>{t("trashAutoMaxLabel")}</span>
                <input
                  type="number"
                  min={1}
                  className="trash-modal__num"
                  defaultValue={trashSettings.maxItems}
                  key={`m${trashSettings.maxItems}`}
                  onBlur={(e) => handleSaveTrashSettings({ ...trashSettings, maxItems: Math.max(1, Number(e.target.value) || 1) })}
                />
                <span>{t("trashAutoNotesLabel")}</span>
              </div>
              <p className="trash-modal__auto-hint">{t("trashAutoHint")}</p>
            </details>
          </div>
        </div>
      )}

      {/* Tag Picker & Manager Modal */}
      {tagModalEntry && (
        <div
          className="tag-modal-overlay"
          onClick={() => setTagModalEntry(null)}
        >
          <div
            className="tag-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tag-modal__header">
              <div className="tag-modal__title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                  <line x1="7" y1="7" x2="7.01" y2="7" />
                </svg>
                <span>{t("manageTags")}</span>
              </div>
              <button
                type="button"
                className="tag-modal__close"
                onClick={() => setTagModalEntry(null)}
              >
                ✕
              </button>
            </div>

            {/* List of existing tags */}
            <div className="tag-modal__list">
              {Object.entries(projectTags).filter(([tagName]) => entries.some((e) => (e.tags || []).includes(tagName))).length === 0 ? (
                <div style={{ fontSize: "11.5px", color: "var(--text-dim)", padding: "4px 0" }}>
                  {t("noTagsInProject")}
                </div>
              ) : (
                Object.entries(projectTags)
                  .filter(([tagName]) => entries.some((e) => (e.tags || []).includes(tagName)))
                  .map(([tagName, color]) => {
                    const isActive = (tagModalEntry.tags || []).includes(tagName);
                    return (
                      <span
                        key={tagName}
                        className={`tag-modal__chip ${isActive ? "tag-modal__chip--active" : ""}`}
                        style={{ "--tag-color": color } as React.CSSProperties}
                        onClick={() => handleToggleTagOnEntry(tagModalEntry, tagName)}
                        title={isActive ? (lang === "tr" ? "Kaldırmak için tıkla" : "Click to remove") : (lang === "tr" ? "Eklemek için tıkla" : "Click to add")}
                      >
                        <span className="devlog-tag-badge__dot" />
                        <span>{tagName}</span>
                        {isActive && <span style={{ fontSize: "10px", fontWeight: "bold" }}>✓</span>}
                        <button
                          type="button"
                          className="tag-modal__chip-del"
                          title={lang === "tr" ? "Etiketi Projeden Sil" : "Delete Tag From Project"}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteProjectTag(tagName);
                          }}
                        >
                          ✕
                        </button>
                      </span>
                    );
                  })
              )}
            </div>

            {/* Create new tag row */}
            <div className="tag-modal__create">
              <div style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 500 }}>
                {t("addTag")}
              </div>

              {/* Color swatches */}
              <div className="tag-modal__colors">
                {TAG_PALETTE.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={`tag-color-swatch ${newTagColor === color ? "tag-color-swatch--selected" : ""}`}
                    style={{ backgroundColor: color }}
                    onClick={() => setNewTagColor(color)}
                    title={color}
                  />
                ))}
              </div>

              <div className="tag-modal__create-row">
                <input
                  type="text"
                  className="tag-modal__input"
                  placeholder={t("newTagPlaceholder")}
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleCreateNewTag(tagModalEntry);
                    }
                  }}
                />
                <button
                  type="button"
                  className="tag-modal__btn"
                  onClick={() => handleCreateNewTag(tagModalEntry)}
                  disabled={!newTagName.trim()}
                >
                  {t("createTagBtn")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


