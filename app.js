(function () {
  "use strict";

  const { parseMarkdownListItem, markdownHTML, serializeMarkdownList, safeMarkdownHref, richMarkDelimiters, splitRichMarkdown, markdownFence, richPreviewText, RICH_FOOTER, RICH_FONT_FOOTER, AVERIA_FONT_VARIANTS } = window.ArborMarkdown;
  const { field } = window.ArborCloudKitFields;
  const noteSorting = window.ArborNoteSorting;
  const noteSync = window.ArborNoteSync;
  const cloudKitWebZone = window.ArborCloudKitWebZone;
  const proofreadingDictionary = window.ArborPersonalProofreadingDictionary;
  const proofreadingDictionarySync = window.ArborProofreadingDictionarySync;
  const displayNameTools = window.ArborDisplayName;
  const noteRevisionStore = window.ArborNoteRevisions;
  const noteMetadata = window.ArborNoteMetadata;
  const noteSelection = window.ArborNoteSelection.createNoteSelection();
  const captureNoteSelectionBatch = window.ArborNoteSelection.captureNoteSelectionBatch;
  const noteSelectionBatchIsCurrent = window.ArborNoteSelection.noteSelectionBatchIsCurrent;
  const runSnapshotBatch = window.ArborNoteSelection.runSnapshotBatch;
  let noteSelectionOperation = null;
  const keyboardShortcutPreferences = window.ArborKeyboardShortcutPreferences;
  const autoFilingPreference = window.ArborAutoFilingPreference;
  const keyboardShortcutSync = window.ArborKeyboardShortcutSync;
  const { lexicalSearchNotes: searchLexically, createLexicalIndex } = window.ArborSearchLogic;
  const lexicalIndex = createLexicalIndex();
  const launchLibrary = window.ArborLaunchLibrary;
  let attachmentModule, richAttachments;
  let richLibrary, richReady, richOwner, activeRichNote, readRichDocument, richInputProblem;
  const config = window.ARBOR_CLOUDKIT_CONFIG || { demoMode: false };
  const previewMode = new URLSearchParams(window.location.search).get("preview");
  const largeDemoMode = previewMode === "large";
  const metadataFixtureMode = previewMode === "metadata-test";
  const demoMode = Boolean(config.demoMode) || previewMode === "sample" || largeDemoMode || metadataFixtureMode;
  const $ = function (id) { return document.getElementById(id); };
  const savedNoteTabs = loadPreference("arbor.web.open-tabs.v1", { recordNames: [], activeRecordName: "" });
  const frame = $("app-frame");
  let sharedNoteDialog, filingUI, filingReady, firstFilingHandle, unsavedFilingOptOut;
  const invitedNoteTabs = new Map();
  let sharedPage = null;
  let sharedPageGeneration = 0;

  function sharedNoteController(createSharedNoteDialog) {
    sharedNoteDialog ||= createSharedNoteDialog({
      currentSession: sharedNoteSession, markdownHTML,
      hasOpenInvitation: invite => state.preferences.tabsEnabled && state.openNoteTabs.some(id => invitedNoteTabs.get(id)?.invite === invite),
      async enterInvitation(invite, snapshotTitle) {
        if (!(await prepareEditorNavigation())) return false;
        if (state.selectedRecordName || sharedPage) selectNote(null);
        let tab = [...invitedNoteTabs.values()].find(item => item.invite === invite);
        if (!tab) {
          tab = { recordName: crypto.randomUUID(), invite, title: snapshotTitle };
          invitedNoteTabs.set(tab.recordName, tab);
        }
        sharedPage = { guest: true };
        state.selectedRecordName = tab.recordName;
        state.dirty = false;
        applyNoteFontStyle(tab);
        registerOpenNote(tab);
        renderOpenNoteTabs();
        $("empty-state").hidden = true;
        $("note-workspace").hidden = false;
        $("note-actions-button").hidden = false;
        $("modified-at").textContent = "";
        $("note-title").value = "";
        frame.classList.add("mobile-note-open", "mobile-editor-open");
        return true;
      },
      mount(editable) {
        if (editable) createEditor("");
        else {
          state.editor?.destroy();
          state.editor = null;
          $("rich-editor").replaceChildren(createNoteBody());
        }
        const body = $("note-body");
        body.contentEditable = editable ? "true" : "false";
        if (!editable) body.removeAttribute("role");
        $("note-title").readOnly = !editable;
        return body;
      },
      onTitle(value) {
        fitTitle();
        const note = invitedNoteTabs.get(state.selectedRecordName) || state.notes.find(n => n.recordName === state.selectedRecordName);
        if (note && note.title !== value) {
          note.title = value;
          renderOpenNoteTabs();
          updatePreviewRow(note.recordName);
        }
      },
    });
    return sharedNoteDialog;
  }
  let pendingSharedInvite = readSharedInvite();
  let sharedInviteLoad = 0;
  let launchingInvitation = false;
  let sharedOwnerPromise;
  let sharedOwnerSession;
  let ownedRootsKey = "";
  let ownedRoots = new Set();
  let ownerRefreshAt = 0;
  let aboutMembership = null;
  let sharePreparingRecord = "";
  let sharingError = "";
  let accountPhotoControls;

  const defaultLayout = { sidebarWidth: 195, listWidth: 340, sidebarCollapsed: false };
  const overlayNavigation = window.matchMedia("(max-width: 899px)");
  const ARBORS_BETA_PREFIX = "arbor.web.arbors-beta.v1.";
  let arborsBeta;
  let arborsBetaModule;
  let arborsSyncModule;
  let arborsSavedSync;
  let appearanceSyncModule;
  let appearanceSavedSync;
  let appearanceSyncStart;
  let hasAccountAppearance = false;
  let pendingAppearanceSyncAccount = "";
  let pendingAppearanceSyncPayload = null;
  let arborsOptInScope = "";
  let noteVersionsModule;
  let noteVersionContext;
  let noteVersionBurst;
  const noteVersionCaptures = new Map();
  const NOTE_VERSION_IDLE_MS = 30_000;
  const ABOUT_HISTORY_PREVIEW_COUNT = 3;
  let noteVersionTimer;
  let noteVersionSyncTimer;
  let noteVersionView;
  let noteVersionRender;
  let noteVersionConfirmation;
  const versionTimeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const versionDateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
  const state = {
    container: null,
    arborCloudKitTransport: null,
    arborSyncStatus: null,
    arborSignOutGuardInstalled: false,
    database: null,
    nativeZoneID: null,
    nativeZoneExists: false,
    nativeSchema: false,
    user: null,
    demo: false,
    largeDemo: false,
    metadataFixture: null,
    loadingRecords: false,
    libraryLoadSlow: false,
    libraryLoadSlowMessage: "",
    loadRecordsErrorMessage: "",
    libraryLoadOperation: "",
    records: new Map(),
    notes: [],
    folders: [],
    pendingNewNoteRecords: new Set(),
    pendingNewNoteNavigation: new Map(),
    restoreHiddenNoteName: "",
    selectedFolder: "",
    showingArchive: false,
    showingUnfiled: false,
    actionMenuRecordName: null,
    actionMenuInvoker: null,
    actionMenuSelection: false,
    listCursor: null,
    selectedRecordName: null,
    noteSelectionSelectedIDs: new Set(),
    noteSelectionBusy: false,
    pendingArchiveIDs: new Set(),
    noteSelectionNavigationRevision: 0,
    noteSelectionResult: "",
    selectedRecord: null,
    openNoteTabs: Array.isArray(savedNoteTabs.recordNames) ? savedNoteTabs.recordNames.filter(function (name) { return typeof name === "string" && name.length <= 256; }).slice(0, 100) : [],
    activeNoteTabName: typeof savedNoteTabs.activeRecordName === "string" ? savedNoteTabs.activeRecordName : "",
    noteHistory: { recordNames: [], index: -1 },
    noteRevisions: [],
    nameDictionaryTimer: 0,
    noteHistoryAccountKey: "",
    skipNextListTransition: false,
    editor: null,
    saveTimer: undefined,
    realtimeSyncTimer: null,
    realtimeSyncPromise: null,
    realtimeNotificationListenerAdded: false,
    savePromise: Promise.resolve(),
    noteStyleSavePromise: Promise.resolve(),
    saveFlightCount: 0,
    noteSaveFlights: new Map(),
    saveGeneration: 0,
    draftBaseline: null,
    connectionUserID: null,
    dirty: false,
    bodyDirty: false,
    undoHistory: null,
    undoHistoryAccountKey: "",
    undoHistoryClosePromise: null,
    historyCommandPromise: null,
    undoPersistenceWarned: false,
    replayingHistory: false,
    autoCorrectionApplying: false,
    autoCorrectionReturnBoundary: null,
    automaticSpellingRequests: new Map(),
    editorHistoryBaseline: null,
    query: "",
    toastTimer: null,
    saveProblemMessage: "",
    saveProblemRecordName: "",
    deviceID: getDeviceID(),
    cacheKey: null,
    dictionaryEntries: [],
    dictionaryPending: [],
    dictionarySyncPromise: null,
    dictionarySyncStatus: "Sign in to sync your dictionary.",
    dictionarySyncError: null,
    shortcutOperations: [],
    shortcutStorageKey: "",
    shortcutBindings: [],
    shortcutSyncPromise: null,
    shortcutSyncTimer: 0,
    shortcutSyncStatus: "Sign in to sync shortcuts with your Apple Account.",
    shortcutSyncError: null,
    shortcutRecordingId: "",
    syncToken: null,
    syncBaselines: new Map(),
    pendingRemoteRecords: new Map(),
    cacheDBPromise: null,
    bodyCache: new Map(),
    savedBodyRows: new Map(),
    prepareInitialNotes: false,
    retryInitialNotes: null,
    libraryTextFill: null,
    libraryTextRetryTimer: null,
    previewCache: new Map(),
    previewCacheRevision: new Map(),
    warmPreviewBodies: new Map(),
    previewRetryBlocks: new Map(),
    previewLoadErrors: new Set(),
    previewStaleNames: new Set(),
    previewObserver: null,
    previewQueue: [],
    previewQueuedNames: new Set(),
    previewVisibleNames: new Set(),
    previewActiveCount: 0,
    previewHydrationReady: false,
    cacheWriteTimer: null,
    editQueue: [],
    editsStartedHere: new Set(),
    recoveredEditNames: new Set(),
    pendingEditFlush: null,
    titleQueryTimer: 0,
    titleQueryRequest: 0,
    paintedFromCache: false,
    paintPromise: null,
    startupFinished: false,
    accountSession: 0,
    accountCacheSuspended: false,
    layout: loadPreference("arbor.web.layout.v1", defaultLayout),
    appearance: loadPreference("arbor.web.appearance.v1", { uiScale: "100", bodyWidth: 70, bodySize: 18, theme: "system", font: "sans", headerFont: "sans", bodyFont: "sans", textSize: "small", margins: "compact" }),
    preferences: loadPreference("arbor.web.preferences.v1", { tabsEnabled: false, confirmFolderArchive: true, checkGrammarSuggestions: true, checkSentenceCapitalization: true, autoCorrectHighConfidence: true, noteSortOrder: "created-newest", weekStart: 0 }),
    accountSettings: loadPreference("arbor.web.account.v1", { name: "" }),
    searchItems: [],
    searchVisits: new Map(),
    searchRestoreSelection: null,
    searchActiveIndex: -1,
    searchQuery: "",
    semanticSearchQuery: "",
    semanticLoadingQuery: "",
    semanticErrorQuery: "",
    semanticProgress: null,
    semanticQueryVectors: null,
    semanticScores: new Map(),
    semanticPassages: new Map(),
    semanticResultRevisions: new Map(),
    semanticPendingNoteIds: new Set(),
    semanticCurrentRequest: null,
    semanticWorker: null,
    semanticWorkerBusy: false,
    semanticWorkerRequestId: 0,
    semanticActiveRequest: null,
    semanticPrepared: null,
    semanticPendingRequest: null,
    semanticWorkerTimer: 0,
    semanticIndexTimer: 0,
    semanticPreparationTimer: 0,
    semanticPreparationNeeded: false,
    semanticPreparationRequestId: 0,
    semanticLastActivity: 0,
    semanticRevisionSequence: Date.now(),
    semanticWorkerIdleTimer: 0,
    semanticWorkerIdleGeneration: 0,
    semanticWorkerUnavailable: false,
    proofreadingWorker: null,
    proofreadingRequestId: 0,
    proofreadingTimer: 0,
    proofreadingPending: null,
    capitalizationContextTimer: 0,
    capitalizationContextRequestId: 0,
    capitalizationContextPending: null,
    capitalizationContextRerun: false,
    capitalizationContextLastKey: "",
    capitalizationContextCache: new Map(),
    capitalizationContextTimeout: 0,
    writingContextWorker: null,
    spellingContextRankRequestId: 0,
    spellingContextRankRequests: new Map(),
    proofreadingCorrections: new Map(),
    proofreadingIgnored: new Map(),
    proofreadingLearning: null,
    proofreadingLearningApi: null,
    proofreadingLearningStore: null,
    proofreadingActive: null,
    proofreadingPopoverSessionId: 0,
    proofreadingKeyboardOpen: false,
    proofreadingCloseTimer: 0,
    proofreadingFocusSelection: null,
    proofreadingLastPointerType: "",
    cascadeWorker: null,
    cascadeTimer: 0,
    cascadeRepaintPending: false,
    proofreadingHeldTrigger: null,
    proofreadingDomDepth: 0,
    cascadeGeneration: 0,
    cascadeSentences: new Map(),
    cascadeDownloadAnnounced: false,
    semanticRequestId: 0,
    semanticRequestedQuery: "",
    semanticTimer: 0,
    showCreatedDate: false,
    aboutActiveTab: "information",
    aboutCloseTimer: 0
  };
  const FONT_OPTIONS = { sans: "var(--font-sans)", serif: "var(--font-serif)", mono: "var(--font-mono)", pixel: "var(--font-pixel)" };
  for (const font of Object.keys(AVERIA_FONT_VARIANTS)) FONT_OPTIONS[font] = "var(--font-averia)";
  const FONT_LABELS = { sans: "Sans", serif: "Serif", mono: "Mono", pixel: "Pixel" };
  const SPELLING_CONTEXT_RANK_TIMEOUT_MS = 30_000;
  const AUTO_CORRECTION_CONTEXT_TIMEOUT_MS = 30_000;
  const SEMANTIC_WORKER_IDLE_UNLOAD_MS = 120_000;
  const SEMANTIC_WORKER_TIMEOUT_MS = 180_000;
  const SEMANTIC_INDEX_IDLE_GRACE_MS = 700;
  const SEMANTIC_FIRST_ANSWER_NOTES = 2;
  const SEMANTIC_FIRST_ANSWER_PASSAGES = 32;
  const SEMANTIC_BACKGROUND_BATCH_NOTES = 4;
  const SEMANTIC_BACKGROUND_BATCH_PASSAGES = 64;
  const ONBOARDING_ACCENTS = ["teal", "cobalt", "purple", "sienna", "rose"];
  const { GLASS_GROUPS, GLASS_CONTROLS, GLASS_MOTION_PRESETS, glassDefaults,
    normalizeGlassMaterial, selectGlassPreset, setGlassMaterial, parseGlassTint } = window.ArborGlassPreferences;
  const MARGIN_OPTIONS = { condensed: 84, compact: 70, normal: 64, roomy: 58, spacious: 52 };
  const TEXT_SIZE_OPTIONS = { xsmall: 14, small: 18, medium: 20, large: 22, xlarge: 24 };
  const OPEN_NOTE_TABS_KEY = "arbor.web.open-tabs.v1";
  const SHORTCUT_PREFERENCE_PREFIX = (keyboardShortcutPreferences ? keyboardShortcutPreferences.contract.storageKey : "arbor.web.shortcut-preferences.v1") + ".";
  const SHORTCUT_SYNC_INTERVAL_MS = 30000;
  state.openNoteTabs = Array.from(new Set(state.openNoteTabs)).slice(-100);
  if (!state.openNoteTabs.includes(state.activeNoteTabName)) state.activeNoteTabName = state.openNoteTabs[state.openNoteTabs.length - 1] || "";
  normalizeSettingsPreferences();
  let browserAppearanceStarter = sharedAppearanceValues();
  if (keyboardShortcutPreferences) state.shortcutOperations = keyboardShortcutPreferences.normalizeOperations(state.shortcutOperations);
  if (window.ArborShortcuts) state.shortcutBindings = window.ArborShortcuts.resolveShortcutBindings(state.shortcutOperations);
  let captureResizeAnimation = null;
  let captureDraft = null;
  let layoutMotionReadyScheduled = false;
  let shortcutCloseTimer = 0;
  let themeTransitionGeneration = 0;
  let noteListTransitionGeneration = 0;
  let activeNoteListTransition = null;
  let noteOpenRequest = 0;
  let folderActionPath = "";
  let folderActionInvoker = null;
  let folderActionFromKeyboard = false;
  let folderArchivePendingPath = "";
  let cancelFolderNameRequest = null;
  const disclosureAnimations = new WeakMap();
  const textSwapAnimations = new WeakMap();
  let libraryWriteChain = Promise.resolve();
  const MAX_SAVED_PREVIEWS = 1000;
  const MAX_PREVIEW_LENGTH = 140;
  const MAX_WARM_PREVIEW_BODIES = 12;
  const MAX_WARM_BODY_LENGTH = 128 * 1024;
  let accountPersistenceChain = Promise.resolve();
  let accountCacheModulePromise = null;

  function setMotionVisibility(element, visible, afterHide) {
    if (!element) return;
    const active = disclosureAnimations.get(element);
    const isVisible = Boolean(visible);
    if (active && active.visible === isVisible) return;
    if (!active && element.hidden === !isVisible) return;

    const currentStyle = active ? getComputedStyle(element) : null;
    const currentOpacity = currentStyle ? currentStyle.opacity : null;
    const currentTransform = currentStyle ? currentStyle.transform : null;
    if (active) {
      active.animation.cancel();
      disclosureAnimations.delete(element);
    }

    element.inert = !isVisible;
    element.setAttribute("aria-hidden", String(!isVisible));
    if (isVisible) element.hidden = false;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof element.animate !== "function") {
      element.hidden = !isVisible;
      element.inert = !isVisible;
      if (!isVisible && typeof afterHide === "function") afterHide();
      return;
    }

    const rootStyle = getComputedStyle(document.documentElement);
    const rawDuration = rootStyle.getPropertyValue("--motion-fade-duration").trim();
    const numericDuration = Number.parseFloat(rawDuration);
    const duration = numericDuration ? numericDuration * (rawDuration.endsWith("ms") ? 1 : 1000) : 200;
    const rawEasing = rootStyle.getPropertyValue("--ease-standard").trim();
    const easing = rawEasing && window.CSS && CSS.supports("animation-timing-function", rawEasing) ? rawEasing : "ease-out";
    const baseTransform = getComputedStyle(element).transform;
    const fromOpacity = active ? currentOpacity : (isVisible ? "0" : "1");
    const fromTransform = active ? currentTransform : (isVisible ? "translateY(6px) scale(.985)" : baseTransform);
    const toOpacity = isVisible ? "1" : "0";
    const toTransform = isVisible ? baseTransform : "translateY(5px) scale(.99)";
    const animation = element.animate(
      [{ opacity: fromOpacity, transform: fromTransform }, { opacity: toOpacity, transform: toTransform }],
      { duration: duration, easing: easing, fill: isVisible ? "none" : "forwards" }
    );
    const entry = { animation: animation, visible: isVisible };
    disclosureAnimations.set(element, entry);
    animation.onfinish = function () {
      if (disclosureAnimations.get(element) !== entry) return;
      disclosureAnimations.delete(element);
      if (!isVisible) {
        element.hidden = true;
        animation.cancel();
        if (typeof afterHide === "function") afterHide();
      }
    };
  }

  function enqueueAccountPersistence(task) {
    const run = accountPersistenceChain.then(task, task);
    accountPersistenceChain = run.then(function () {}, function () {});
    return run;
  }

  function loadAccountCache() {
    if (!accountCacheModulePromise) {
      const script = document.querySelector("script[src*='app.js']");
      const base = script && script.src ? script.src : window.location.href;
      accountCacheModulePromise = import(new URL("./account-cache.js?v=arb-304-note-history", base).href);
    }
    return accountCacheModulePromise;
  }

  function onAccountCacheBlocked(name) {
    console.warn("Arbor is waiting to delete cached notes (" + name + ") because another tab still has that database open.");
  }

  // account-cache.js calls this from clearAccountCaches. It is the ARB-13
  // clearDrafts (arbor.web.drafts.v1), safe to run more than once.
  function clearDraftsHook() {
    clearDrafts();
    clearOpenNoteTabs();
  }

  function loadPreference(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "null");
      return value && typeof value === "object" ? Object.assign({}, fallback, value) : Object.assign({}, fallback);
    } catch (_) { return Object.assign({}, fallback); }
  }

  function loadStoredArray(key) {
    try {
      const value = JSON.parse(window.localStorage.getItem(key) || "null");
      return Array.isArray(value) ? value : [];
    } catch (_) { return []; }
  }

  function normalizeSettingsPreferences() {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem("arbor.web.appearance.v1") || "null"); } catch (_) {}
    const appearance = state.appearance;
    const has = function (key) { return Boolean(stored && Object.prototype.hasOwnProperty.call(stored, key)); };
    if (!has("margins") || !Object.prototype.hasOwnProperty.call(MARGIN_OPTIONS, appearance.margins)) {
      const previousWidth = Number(stored && stored.bodyWidth) || 70;
      appearance.margins = Object.keys(MARGIN_OPTIONS).reduce(function (best, key) {
        return Math.abs(MARGIN_OPTIONS[key] - previousWidth) < Math.abs(MARGIN_OPTIONS[best] - previousWidth) ? key : best;
      }, "compact");
    }
    if (!has("textSize") || !Object.prototype.hasOwnProperty.call(TEXT_SIZE_OPTIONS, appearance.textSize)) {
      const previousSize = Number(stored && stored.bodySize) || 18;
      appearance.textSize = Object.keys(TEXT_SIZE_OPTIONS).reduce(function (best, key) {
        return Math.abs(TEXT_SIZE_OPTIONS[key] - previousSize) < Math.abs(TEXT_SIZE_OPTIONS[best] - previousSize) ? key : best;
      }, "small");
    }
    if (!Object.prototype.hasOwnProperty.call(FONT_OPTIONS, appearance.font)) appearance.font = "sans";
    if (!has("headerFont") || !Object.prototype.hasOwnProperty.call(FONT_OPTIONS, appearance.headerFont)) appearance.headerFont = appearance.font;
    if (!has("bodyFont") || !Object.prototype.hasOwnProperty.call(FONT_OPTIONS, appearance.bodyFont)) appearance.bodyFont = appearance.font;
    appearance.font = appearance.bodyFont;
    if (!["system", "dark", "light"].includes(appearance.theme)) appearance.theme = "system";
    if (!["90", "100", "110", "125"].includes(appearance.uiScale)) appearance.uiScale = "100";
    if (!ONBOARDING_ACCENTS.includes(appearance.accent)) appearance.accent = "teal";
    appearance.glass = normalizeGlassMaterial(appearance.glass);
    appearance.bodyWidth = MARGIN_OPTIONS[appearance.margins];
    appearance.bodySize = TEXT_SIZE_OPTIONS[appearance.textSize];
    state.preferences.tabsEnabled = Boolean(state.preferences.tabsEnabled);
    state.preferences.confirmFolderArchive = state.preferences.confirmFolderArchive !== false;
    state.preferences.checkGrammarSuggestions = state.preferences.checkGrammarSuggestions !== false;
    state.preferences.checkSentenceCapitalization = state.preferences.checkSentenceCapitalization === true;
    state.preferences.autoCorrectHighConfidence = state.preferences.autoCorrectHighConfidence !== false;
    state.preferences.weekStart = noteSorting.normalizeWeekStart(state.preferences.weekStart);
    state.preferences.noteSortOrder = noteSorting.normalizeOrder(state.preferences.noteSortOrder);
    state.accountSettings.name = String(state.accountSettings.name || "").slice(0, 80);
    if (!state.accountSettings.nameDictionary || typeof state.accountSettings.nameDictionary !== "object" || Array.isArray(state.accountSettings.nameDictionary)) {
      state.accountSettings.nameDictionary = {};
    }
  }

  function libraryCacheKey(userID) {
    return [config.containerIdentifier || "arbor", config.environment || "development", config.schemaMode || "auto", userID].join("::");
  }

  function shortcutPreferenceStorageKey(userID) {
    return SHORTCUT_PREFERENCE_PREFIX + encodeURIComponent(String(userID || ""));
  }

  function openLibraryCacheDB() {
    if (!window.indexedDB || state.accountCacheSuspended) return Promise.resolve(null);
    if (state.cacheDBPromise) return state.cacheDBPromise;
    const opening = loadAccountCache().then(function (cache) {
      if (!window.indexedDB || state.accountCacheSuspended) return null;
      return new Promise(function (resolve) {
        const request = indexedDB.open(cache.LIBRARY_CACHE_DATABASE, 2);
        let blocked = false;
        request.onupgradeneeded = function () {
          const db = request.result;
          if (!db.objectStoreNames.contains("libraries")) db.createObjectStore("libraries", { keyPath: "key" });
          if (!db.objectStoreNames.contains("noteBodies")) {
            db.createObjectStore("noteBodies", { keyPath: ["key", "name"] }).createIndex("library", "key");
          }
        };
        request.onsuccess = function () {
          const db = request.result;
          db.onversionchange = function () { db.close(); };
          if (blocked || state.accountCacheSuspended) { db.close(); resolve(null); return; }
          resolve(db);
        };
        request.onerror = function () { resolve(null); };
        request.onblocked = function () { blocked = true; resolve(null); };
      });
    }).catch(function () { return null; });
    state.cacheDBPromise = opening;
    opening.then(function (db) {
      if (!db && state.cacheDBPromise === opening) state.cacheDBPromise = null;
    });
    return opening;
  }

  async function closeLibraryCacheDB() {
    const pending = state.cacheDBPromise;
    state.cacheDBPromise = null;
    if (!pending) return;
    try {
      const db = await pending;
      if (db && typeof db.close === "function") db.close();
    } catch (_) {}
  }

  function cancelSemanticWorkerIdleUnload() {
    state.semanticWorkerIdleGeneration += 1;
    window.clearTimeout(state.semanticWorkerIdleTimer);
    state.semanticWorkerIdleTimer = 0;
  }

  function stopSemanticWorker() {
    cancelSemanticWorkerIdleUnload();
    cancelSemanticPreparationTimer();
    state.semanticPreparationNeeded = false;
    state.semanticPendingRequest = null;
    state.semanticActiveRequest = null;
    state.semanticWorkerBusy = false;
    state.semanticWorkerRequestId = 0;
    state.semanticPrepared = null;
    state.semanticRequestId += 1;
    window.clearTimeout(state.semanticWorkerTimer);
    window.clearTimeout(state.semanticTimer);
    window.clearTimeout(state.semanticIndexTimer);
    if (state.semanticWorker) {
      state.semanticWorker.terminate();
      state.semanticWorker = null;
    }
  }

  async function detachUndoHistory() {
    const history = state.undoHistory;
    state.undoHistory = null;
    state.undoHistoryAccountKey = "";
    updateUndoControls();
    if (!history) {
      if (state.undoHistoryClosePromise) await state.undoHistoryClosePromise;
      return;
    }
    let closing;
    closing = Promise.resolve().then(function () { return history.close(); }).catch(function () {}).finally(function () {
      if (state.undoHistoryClosePromise === closing) state.undoHistoryClosePromise = null;
    });
    state.undoHistoryClosePromise = closing;
    await closing;
  }

  async function releaseAccountCacheConnections() {
    await detachUndoHistory();
    stopSemanticWorker();
    // The vector cache is opened on the page itself, not only in the worker.
    // Close it and drop in-memory vectors before the database is deleted.
    try { await (await loadSemanticIndex()).resetSemanticIndex({ broadcast: true }); } catch (_) {}
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    window.clearTimeout(state.cacheWriteTimer);
    state.cacheWriteTimer = null;
    window.clearTimeout(state.saveTimer);
    state.saveTimer = undefined;
    try { await libraryWriteChain; } catch (_) {}
    await closeLibraryCacheDB();
    try { if (state.proofreadingLearningStore) await state.proofreadingLearningStore.close(); } catch (_) {}
    state.proofreadingLearningStore = null;
    state.proofreadingIgnored = new Map();
    if (state.proofreadingLearningApi) state.proofreadingLearning = state.proofreadingLearningApi.emptyLearning();
    renderLearnedProofreading();
  }

  function discardInMemoryLibrary() {
    resetSharedNote();
    accountPhotoControls?.clear();
    sharedOwnerPromise = sharedOwnerSession = null;
    ownerRefreshAt = 0;
    aboutMembership = null;
    sharingError = "";
    arborsOptInScope = "";
    arborsBeta?.reset();
    stopSavedArborSync();
    clearCapture();
    window.clearInterval(state.realtimeSyncTimer);
    state.realtimeSyncTimer = null;
    state.realtimeSyncPromise = null;
    window.clearTimeout(state.saveTimer);
    state.saveTimer = undefined;
    state.dirty = false;
    state.loadingRecords = false;
    state.libraryLoadSlow = false;
    state.libraryLoadSlowMessage = "";
    state.loadRecordsErrorMessage = "";
    richLibrary = richReady = null;
    richInputProblem = false;
    state.records = new Map();
    state.noteSaveFlights = new Map();
    state.pendingNewNoteRecords.clear();
    state.pendingNewNoteNavigation.clear();
    state.restoreHiddenNoteName = "";
    state.dictionaryEntries = [];
    state.dictionaryPending = [];
    state.dictionarySyncPromise = null;
    state.dictionarySyncStatus = "Sign in to sync your dictionary.";
    state.dictionarySyncError = null;
    noteSelection.exit();
    noteSelectionOperation = null;
    state.noteSelectionBusy = false;
    state.pendingArchiveIDs.clear();
    state.noteSelectionSelectedIDs.clear();
    closeNoteActions(false);
    state.bodyCache = new Map();
    state.savedBodyRows = new Map();
    state.prepareInitialNotes = false;
    state.retryInitialNotes = null;
    state.libraryTextFill = null;
    window.clearTimeout(state.libraryTextRetryTimer);
    state.libraryTextRetryTimer = null;
    resetPreviewHydration();
    state.previewCache = new Map();
    state.previewCacheRevision = new Map();
    state.previewRetryBlocks = new Map();
    state.previewLoadErrors = new Set();
    state.previewStaleNames = new Set();
    state.notes = [];
    state.folders = [];
    refreshLexicalIndex();
    state.syncToken = null;
    state.editQueue = [];
    state.editsStartedHere.clear();
    state.recoveredEditNames.clear();
    state.syncBaselines.clear();
    state.pendingRemoteRecords.clear();
    state.nativeZoneID = null;
    state.nativeZoneExists = false;
    state.selectedFolder = "";
    state.showingUnfiled = false;
    state.showingArchive = false;
    state.actionMenuRecordName = null;
    state.actionMenuInvoker = null;
    state.query = "";
    state.searchQuery = "";
    state.searchVisits.clear();
    state.searchRestoreSelection = null;
    state.searchItems = [];
    state.searchActiveIndex = -1;
    state.titleQueryRequest += 1;
    window.clearTimeout(state.titleQueryTimer);
    state.semanticSearchQuery = "";
    state.semanticLoadingQuery = "";
    state.semanticErrorQuery = "";
    state.semanticRequestedQuery = "";
    state.semanticScores = new Map();
    state.semanticPassages = new Map();
    state.semanticResultRevisions = new Map();
    state.semanticPendingNoteIds = new Set();
    state.semanticCurrentRequest = null;
    state.semanticProgress = null;
    state.semanticQueryVectors = null;
    state.showCreatedDate = false;
    stopSemanticWorker();
    closeSearchResults(false);
    collapseSearchField({ clear: true, restoreFocus: false });
    const title = $("note-title");
    if (title) title.value = "";
    if ($("note-workspace") && $("empty-state") && $("rich-editor")) selectNote(null);
  }

  let stopStorageMeter;
  function resetSignedOutAccount() {
    stopStorageMeter?.();
    pendingSharedInvite = null;
    stopAppearanceSync();
    filingUI?.reset();
    firstFilingHandle = null;
    const session = ++state.accountSession;
    cancelFolderNameRequest?.();
    state.accountCacheSuspended = true;
    state.cacheKey = null;
    state.database = null;
    state.connectionUserID = null;
    state.user = null;
    state.paintedFromCache = false;
    state.shortcutStorageKey = "";
    state.shortcutOperations = [];
    state.shortcutBindings = window.ArborShortcuts ? window.ArborShortcuts.resolveShortcutBindings([]) : [];
    state.shortcutRecordingId = "";
    state.shortcutSyncStatus = "Sign in to sync shortcuts with your Apple Account.";
    state.shortcutSyncError = null;
    renderSettingsShortcuts();
    state.noteHistory = { recordNames: [], index: -1 };
    state.noteHistoryAccountKey = "";
    resetNoteVersions();
    state.noteRevisions = [];
    state.accountSettings = { name: "", nameDictionary: {} };
    state.nativeSchema = false;
    discardInMemoryLibrary();
    renderAll();
    updateUndoControls();
    updateArborName();
    setConnection("Not connected", false);
    showWelcomeSignedOut();
    return session;
  }

  function accountCacheEnvironment() {
    return {
      indexedDB: window.indexedDB,
      localStorage: window.localStorage,
      sessionStorage: window.sessionStorage,
      caches: window.caches,
      clearDrafts: clearDraftsHook,
      onBlocked: onAccountCacheBlocked,
      prepareForDelete: releaseAccountCacheConnections
    };
  }

  async function openUndoHistoryForAccount(accountKey, memoryOnly) {
    const key = String(accountKey || "");
    if (!key || !window.ArborUndoHistory || typeof window.ArborUndoHistory.openUndoHistory !== "function") return;
    if (state.undoHistory && state.undoHistoryAccountKey === key) return;
    await detachUndoHistory();
    state.undoHistory = await window.ArborUndoHistory.openUndoHistory({
      indexedDB: window.indexedDB,
      accountKey: key,
      memoryOnly: Boolean(memoryOnly),
      onChange: updateUndoControls
    });
    state.undoHistoryAccountKey = key;
    updateUndoControls();
  }

  function recordUndoAction(action) {
    if (!state.undoHistory || state.replayingHistory) return;
    const update = Array.isArray(action)
      ? state.undoHistory.recordMany(action)
      : action.beforePendingEdits
        ? state.undoHistory.recordCreationBeforeEdits(action)
        : state.undoHistory.record(action);
    update.then(function (saved) {
      if (saved === false && !state.demo && !state.undoPersistenceWarned) {
        state.undoPersistenceWarned = true;
        showToast("Undo is available in this tab, but could not be saved for your next visit.", true);
      }
    }).catch(function () {
      if (!state.demo && !state.undoPersistenceWarned) {
        state.undoPersistenceWarned = true;
        showToast("Undo is available in this tab, but could not be saved for your next visit.", true);
      }
    });
  }

  async function restoreLibraryCache() {
    const key = state.cacheKey;
    const session = state.accountSession;
    if (!key || state.accountCacheSuspended) return false;
    const current = function () {
      return !state.accountCacheSuspended && state.cacheKey === key && state.accountSession === session;
    };
    const db = await openLibraryCacheDB();
    if (!db || !current()) return false;
    return await new Promise(function (resolve) {
      try {
        const tx = db.transaction(["libraries", "noteBodies"], "readonly");
        const request = tx.objectStore("libraries").get(key);
        const bodies = tx.objectStore("noteBodies").index("library").getAll(key);
        tx.oncomplete = function () {
          if (!current()) { resolve(false); return; }
          const cached = request.result;
          if (!cached || !Array.isArray(cached.records)) { resolve(false); return; }
          state.records = new Map(cached.records.map(function (record) { return [record.recordName, record]; }));
          state.syncToken = cached.syncToken || null; state.nativeZoneID = cached.nativeZoneID || null;
          state.prepareInitialNotes = cached.prepareInitialNotes === true;
          state.bodyCache = new Map();
          state.savedBodyRows = new Map();
          for (const entry of Array.isArray(cached.bodies) ? cached.bodies : []) {
            if (Array.isArray(entry) && state.records.has(entry[0]) && typeof entry[1] === "string") {
              state.bodyCache.set(entry[0], entry[1]);
            }
          }
          for (const row of bodies.result) {
            state.savedBodyRows.set(row.name, row);
            const record = state.records.get(row.name);
            if (record && (row.revision === libraryBodyCacheRevision(record) || row.revision === previewRecordRevision(record)) &&
                typeof row.body === "string") {
              state.bodyCache.set(row.name, row.body);
            }
          }
          for (const entry of Array.isArray(cached.previews) ? cached.previews.slice(-MAX_SAVED_PREVIEWS) : []) {
            if (!Array.isArray(entry)) continue;
            const [name, revision, text] = entry;
            const record = state.records.get(name);
            if (record && typeof text === "string" && revision === previewRecordRevision(record)) {
              rememberPreview(name, text, revision);
            }
          }
          if (proofreadingDictionary) {
            state.dictionaryPending = proofreadingDictionary.normalizeSnapshotEntries(cached.dictionaryPending);
            state.dictionaryEntries = proofreadingDictionary.mergeSnapshotEntries(cached.dictionaryEntries, state.dictionaryPending);
          } else {
            // Preserve pending edits verbatim for the next launch with the dictionary available.
            state.dictionaryEntries = Array.isArray(cached.dictionaryEntries) ? cached.dictionaryEntries : [];
            state.dictionaryPending = Array.isArray(cached.dictionaryPending) ? cached.dictionaryPending : [];
          }
          state.nativeSchema = config.schemaMode === "web" ? false : cached.nativeSchema !== false;
          if (config.schemaMode === "web" && cached.nativeSchema !== false) {
            state.nativeZoneID = null;
            state.nativeZoneExists = false;
            state.syncToken = null;
          } else {
            state.nativeZoneExists = Boolean(state.nativeZoneID);
          }
          restorePendingNoteCreations();
          state.loadingRecords = true;
          renderPersonalDictionarySettings();
          resolve(state.records.size > 0 || state.bodyCache.size > 0 || state.dictionaryEntries.length > 0 || state.dictionaryPending.length > 0);
        };
        tx.onerror = function () { resolve(false); };
        tx.onabort = function () { resolve(false); };
      } catch (_) { resolve(false); }
    });
  }

  function cacheableRecord(record) {
    const copy = JSON.parse(JSON.stringify(record));
    if (copy.fields) {
      delete copy.fields.CD_text; delete copy.fields.text;
      delete copy.fields.CD_text_ckAsset; delete copy.fields.text_ckAsset;
      delete copy.fields.body; delete copy.fields.bodyAsset;
    }
    return copy;
  }

  async function writeLibraryCache() {
    const key = state.cacheKey;
    const session = state.accountSession;
    if (state.accountCacheSuspended || !key || !state.database) return;
    const db = await openLibraryCacheDB();
    if (state.accountCacheSuspended || state.cacheKey !== key || !accountSessionCurrent(session) || !db) return;
    const records = Array.from(state.records.values())
      .filter(function (record) {
        return cloudKitWebZone.isNoteOrFolderRecord(record) && !state.pendingNewNoteRecords.has(record.recordName);
      })
      .map(cacheableRecord);
    const saved = state.savedBodyRows;
    const bodies = new Map();
    for (const [name, body] of state.bodyCache) {
      const record = state.records.get(name);
      if (!record || state.pendingNewNoteRecords.has(name)) continue;
      const revision = libraryBodyCacheRevision(record);
      const existing = saved.get(name);
      bodies.set(name, existing && existing.body === body && existing.revision === revision
        ? existing : { key: key, name: name, revision: revision, body: body });
    }
    const previews = [];
    for (const [name, text] of state.previewCache) {
      const record = state.records.get(name);
      if (record && previewIsCurrent(name, record) && !state.pendingNewNoteRecords.has(name)) {
        previews.push([name, state.previewCacheRevision.get(name), text]);
      }
    }
    await new Promise(function (resolve) {
      try {
        const tx = db.transaction(["libraries", "noteBodies"], "readwrite");
        const store = tx.objectStore("noteBodies");
        for (const [name, row] of bodies) {
          if (saved.get(name) !== row) store.put(row);
        }
        for (const name of saved.keys()) {
          if (!bodies.has(name)) store.delete([key, name]);
        }
        tx.objectStore("libraries").put({
          key: key, nativeZoneID: state.nativeZoneID, nativeSchema: state.nativeSchema, syncToken: state.syncToken,
          records: records, previews: previews, dictionaryEntries: state.dictionaryEntries,
          prepareInitialNotes: state.prepareInitialNotes,
          dictionaryPending: state.dictionaryPending, updatedAt: Date.now()
        });
        tx.oncomplete = function () {
          if (accountSessionCurrent(session) && state.cacheKey === key) state.savedBodyRows = bodies;
          resolve();
        };
        tx.onerror = function () { resolve(); }; tx.onabort = function () { resolve(); };
      } catch (_) { resolve(); }
    });
  }

  function scheduleLibraryCacheWrite(delay = 250) {
    if (state.accountCacheSuspended || !state.cacheKey) return;
    window.clearTimeout(state.cacheWriteTimer);
    state.cacheWriteTimer = window.setTimeout(function () {
      state.cacheWriteTimer = null;
      const write = libraryWriteChain.then(function () { return writeLibraryCache(); }, function () { return writeLibraryCache(); });
      libraryWriteChain = write.then(function () {}, function () {});
    }, delay);
  }

  function rememberPreview(recordName, text, revision) {
    state.previewCache.delete(recordName);
    state.previewCache.set(recordName, text.slice(0, MAX_PREVIEW_LENGTH));
    state.previewCacheRevision.set(recordName, revision);
    if (state.previewCache.size > MAX_SAVED_PREVIEWS) {
      const oldest = state.previewCache.keys().next().value;
      state.previewCache.delete(oldest);
      state.previewCacheRevision.delete(oldest);
    }
  }

  function renderPersonalDictionarySettings() {
    const status = $("personal-dictionary-status");
    if (!proofreadingDictionary) {
      $("personal-dictionary-input").disabled = true;
      $("personal-dictionary-add").disabled = true;
      if (status) status.textContent = "Your personal dictionary is unavailable until Arbor reloads.";
      return;
    }
    if (status) {
      status.textContent = !proofreadingDictionarySync && !state.demo
        ? "Dictionary sync is unavailable until Arbor reloads." : state.dictionarySyncStatus;
      status.dataset.state = state.dictionarySyncError ? "error" : (state.dictionarySyncPromise ? "syncing" : "ready");
    }
    const list = $("personal-dictionary-entries");
    if (!list) return;
    list.replaceChildren();
    const entries = state.dictionaryEntries
      .filter(function (entry) { return !entry.isDeleted; })
      .sort(function (left, right) { return left.term.localeCompare(right.term, undefined, { sensitivity: "base" }); });
    if (!entries.length) {
      const empty = document.createElement("li");
      empty.className = "personal-dictionary-empty";
      empty.textContent = state.user ? "No words added yet." : "Sign in with Apple to manage synced words.";
      list.appendChild(empty);
      return;
    }
    entries.forEach(function (entry) {
      const row = document.createElement("li");
      row.className = "personal-dictionary-entry";
      const term = document.createElement("span");
      term.textContent = entry.term;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "personal-dictionary-remove";
      remove.dataset.dictionaryRemove = entry.term;
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + entry.term + " from dictionary");
      row.append(term, remove);
      list.appendChild(row);
    });
  }

  function dictionaryTerms() {
    return state.dictionaryEntries.filter(function (entry) { return !entry.isDeleted; }).map(function (entry) { return entry.term; });
  }

  function sameDictionaryOperation(left, right) {
    return left && right && left.normalizedTerm === right.normalizedTerm
      && left.modifiedAt === right.modifiedAt && left.isDeleted === right.isDeleted;
  }

  function updateDictionaryState(entries, pending) {
    const previousTerms = new Set(dictionaryTerms());
    state.dictionaryPending = proofreadingDictionary.normalizeSnapshotEntries(pending);
    state.dictionaryEntries = proofreadingDictionary.mergeSnapshotEntries(entries, state.dictionaryPending);
    renderPersonalDictionarySettings();
    scheduleLibraryCacheWrite();

    const currentTerms = new Set(dictionaryTerms());
    const changedTerms = [...previousTerms].filter(term => !currentTerms.has(term))
      .concat([...currentTerms].filter(term => !previousTerms.has(term)));
    if (!changedTerms.length) return;

    // Retire both final and in-flight results that used the old protected terms.
    // Unaffected sentences can keep their model results.
    const patterns = changedTerms.map(term => new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu"));
    let recheckCurrentNote = false;
    for (const [key, sentence] of state.cascadeSentences) {
      if (patterns.some(pattern => pattern.test(sentence.text))) {
        state.cascadeSentences.delete(key);
        if (sentence.recordName === state.selectedRecordName) recheckCurrentNote = true;
      }
    }
    const body = $("note-body");
    if (body && state.selectedRecordName) {
      scheduleProofreading(body, 0);
      if (recheckCurrentNote) scheduleCascadeProofreading(body);
    }
  }

  function queuePersonalDictionaryOperation(rawTerm, isDeleted) {
    const normalized = proofreadingDictionary.normalizeDictionaryEntry(rawTerm);
    if (!normalized) {
      state.dictionarySyncStatus = "Enter a word to add.";
      renderPersonalDictionarySettings();
      return Promise.resolve(false);
    }
    const existing = state.dictionaryEntries.find(function (item) { return item.normalizedTerm === normalized.key; });
    if (isDeleted && (!existing || existing.isDeleted)) return Promise.resolve(false);
    if (!isDeleted && existing && !existing.isDeleted) {
      showToast("“" + existing.term + "” is already in your dictionary.");
      return Promise.resolve(true);
    }
    const operation = {
      term: existing ? existing.term : normalized.term,
      normalizedTerm: normalized.key,
      isDeleted: Boolean(isDeleted),
      modifiedAt: new Date().toISOString()
    };
    const pending = state.dictionaryPending.filter(function (item) { return item.normalizedTerm !== operation.normalizedTerm; });
    pending.push(operation);
    updateDictionaryState(state.dictionaryEntries, pending);
    state.dictionarySyncError = null;
    state.dictionarySyncStatus = state.demo ? "Added for this preview." : "Saved on this browser. Syncing with iCloud…";
    renderPersonalDictionarySettings();
    if (state.demo) {
      state.dictionaryPending = [];
      state.dictionarySyncStatus = "Preview only; this word is not synced.";
      updateDictionaryState(state.dictionaryEntries, []);
      return Promise.resolve(true);
    }
    if (!state.database || state.accountCacheSuspended) {
      state.dictionarySyncStatus = "Saved on this browser. Sign in to sync it with iCloud.";
      renderPersonalDictionarySettings();
      return Promise.resolve(false);
    }
    return syncPersonalDictionary(state.accountSession).then(function (synced) {
      if (synced) showToast(isDeleted ? "Removed from your proofreading dictionary." : "Added to your proofreading dictionary.");
      else showToast("Saved on this browser. Waiting for iCloud to sync.", true);
      return synced;
    });
  }

  function syncPersonalDictionary(session) {
    if (!proofreadingDictionarySync) return Promise.resolve(false);
    if (state.demo) return Promise.resolve(true);
    if (!state.database || state.accountCacheSuspended || session !== state.accountSession) return Promise.resolve(false);
    if (state.dictionarySyncPromise) return state.dictionarySyncPromise;
    state.dictionarySyncError = null;
    state.dictionarySyncStatus = "Syncing proofreading dictionary…";
    renderPersonalDictionarySettings();
    const database = state.database;
    const run = (async function () {
      try {
        for (let attempt = 0; attempt < 6; attempt += 1) {
          if (session !== state.accountSession || database !== state.database) return false;
          const pendingAtStart = state.dictionaryPending.slice();
          const result = await proofreadingDictionarySync.synchronize(database, pendingAtStart);
          if (session !== state.accountSession || database !== state.database) return false;
          const settled = result.settled || [];
          const remaining = state.dictionaryPending.filter(function (operation) {
            return !settled.some(function (saved) { return sameDictionaryOperation(operation, saved); });
          });
          updateDictionaryState(result.entries || [], remaining);
          if (!state.dictionaryPending.length) {
            state.dictionarySyncStatus = "Synced with your Apple Account.";
            state.dictionarySyncError = null;
            renderPersonalDictionarySettings();
            return true;
          }
        }
        state.dictionarySyncStatus = "Saved on this browser. More changes are waiting to sync.";
        state.dictionarySyncError = "CloudKit did not finish syncing all dictionary changes.";
        return false;
      } catch (error) {
        if (session !== state.accountSession || database !== state.database) return false;
        state.dictionarySyncStatus = "Saved on this browser. Waiting for iCloud.";
        state.dictionarySyncError = readableError(error);
        renderPersonalDictionarySettings();
        return false;
      }
    })();
    state.dictionarySyncPromise = run.finally(function () {
      state.dictionarySyncPromise = null;
      renderPersonalDictionarySettings();
    });
    return state.dictionarySyncPromise;
  }

  function nameDictionaryLedger() {
    const ledger = state.accountSettings.nameDictionary;
    return ledger && typeof ledger === "object" && !Array.isArray(ledger) ? ledger : {};
  }

  function claimManualDictionaryTerm(rawTerm) {
    const normalized = proofreadingDictionary.normalizeDictionaryEntry(rawTerm);
    if (!normalized) return;
    const ledger = nameDictionaryLedger();
    if (!ledger[normalized.key]) return;
    const next = Object.assign({}, ledger);
    delete next[normalized.key];
    state.accountSettings.nameDictionary = next;
    persistAccountSettings();
  }

  function suppressAutoDictionaryTerm(rawTerm) {
    const normalized = proofreadingDictionary.normalizeDictionaryEntry(rawTerm);
    if (!normalized) return;
    const ledger = nameDictionaryLedger();
    const current = ledger[normalized.key];
    if (!current || current.suppressed) return;
    const next = Object.assign({}, ledger);
    next[normalized.key] = { term: current.term, suppressed: true };
    state.accountSettings.nameDictionary = next;
    persistAccountSettings();
  }

  function applySilentDictionaryOperations(operations) {
    if (!operations.length) return Promise.resolve(false);
    let pending = proofreadingDictionary.normalizeSnapshotEntries(state.dictionaryPending);
    operations.forEach(function (operation) {
      const normalized = proofreadingDictionary.normalizeDictionaryEntry(operation.term);
      if (!normalized) return;
      const existing = state.dictionaryEntries.find(function (item) { return item.normalizedTerm === normalized.key; });
      if (operation.isDeleted && (!existing || existing.isDeleted)) return;
      if (!operation.isDeleted && existing && !existing.isDeleted) return;
      pending = pending.filter(function (item) { return item.normalizedTerm !== normalized.key; });
      pending.push({
        term: existing && !operation.isDeleted ? existing.term : normalized.term,
        normalizedTerm: normalized.key,
        isDeleted: Boolean(operation.isDeleted),
        modifiedAt: Date.now()
      });
    });
    const changed = pending.some(function (operation) {
      return !state.dictionaryPending.some(function (current) { return sameDictionaryOperation(current, operation); });
    }) || pending.length !== state.dictionaryPending.length;
    if (!changed) return Promise.resolve(false);
    updateDictionaryState(state.dictionaryEntries, pending);
    if (state.demo) {
      const merged = state.dictionaryEntries;
      state.dictionaryPending = [];
      state.dictionarySyncStatus = "Preview only; dictionary changes are not synced.";
      updateDictionaryState(merged, []);
      return Promise.resolve(true);
    }
    if (!state.database || state.accountCacheSuspended) {
      state.dictionarySyncStatus = "Saved on this browser. Sign in to sync it with iCloud.";
      renderPersonalDictionarySettings();
      return Promise.resolve(false);
    }
    const run = function () { return syncPersonalDictionary(state.accountSession); };
    if (state.dictionarySyncPromise) return state.dictionarySyncPromise.then(run, run);
    return run();
  }

  function reconcileDisplayNameDictionary() {
    if (!displayNameTools || !proofreadingDictionary) return Promise.resolve(false);
    const plan = displayNameTools.planNameDictionary(state.dictionaryEntries, nameDictionaryLedger(), accountDisplayName());
    state.accountSettings.nameDictionary = plan.ledger;
    persistAccountSettings();
    const operations = [];
    plan.removals.forEach(function (term) { operations.push({ term: term, isDeleted: true }); });
    plan.additions.forEach(function (term) { operations.push({ term: term, isDeleted: false }); });
    return applySilentDictionaryOperations(operations);
  }

  function scheduleNameDictionaryReconcile() {
    window.clearTimeout(state.nameDictionaryTimer);
    state.nameDictionaryTimer = window.setTimeout(function () { reconcileDisplayNameDictionary(); }, 400);
  }

  function accountSessionCurrent(session) {
    return session === state.accountSession && Boolean(state.database);
  }

  function previewRecordRevision(record) {
    if (!record) return "";
    return [
      record.recordChangeTag || "",
      fieldValue(record, "modifiedAt") || fieldValue(record, "CD_modifiedAt") || "",
      fieldValue(record, "contentFingerprint") || ""
    ].join("|");
  }

  function rememberRecordBody(recordName, body, session, background) {
    if ((session != null && session !== state.accountSession) || state.accountCacheSuspended) return;
    state.bodyCache.delete(recordName); state.bodyCache.set(recordName, body);
    const preview = previewText(body);
    const current = state.notes.find(function (note) { return note.recordName === recordName; });
    const record = state.records.get(recordName) || (current && current.record);
    if (current && isNativeModelRecord(current.record, "CapturedNote")) {
      rememberPreview(recordName, preview, previewRecordRevision(record));
      state.previewStaleNames.delete(recordName);
      state.previewLoadErrors.delete(recordName);
      current.body = body; current.editorBody = body; current.preview = preview; current.previewUnavailable = false;
      if (!fieldValue(current.record, "userTitle") && !fieldValue(current.record, "generatedTitle") && (!current.title || current.title === "Untitled")) current.title = firstLineTitle(body);
    } else if (current && current.record.recordType === "ArborNote") {
      const parts = splitDocument(body);
      rememberPreview(recordName, previewText(parts.body), previewRecordRevision(record));
      state.previewStaleNames.delete(recordName);
      state.previewLoadErrors.delete(recordName);
      current.body = body; current.title = parts.title; current.editorBody = parts.body;
      current.preview = previewText(parts.body); current.previewUnavailable = false;
    }
    if (current) refreshLexicalNote(current);
    if (arborsBeta && isActiveArborNote(recordName)) arborsBeta.libraryChanged();
    if (background) return;
    rerenderActiveSearch();
    if (!state.cacheKey) return;
    scheduleLibraryCacheWrite();
  }

  function resetPreviewHydration() {
    if (state.previewObserver) state.previewObserver.disconnect();
    state.previewObserver = null;
    state.previewQueue = [];
    state.previewQueuedNames.clear();
    state.previewVisibleNames.clear();
    state.warmPreviewBodies.clear();
    state.previewRetryBlocks.clear();
    state.previewHydrationReady = false;
    state.previewLoadErrors.clear();
  }

  function updatePreviewRow(recordName) {
    const rowID = "note-row-" + String(recordName).replace(/[^A-Za-z0-9_-]/g, "");
    const row = document.getElementById(rowID);
    if (!row) return;
    const note = state.notes.find(function (item) { return item.recordName === recordName; });
    if (!note) return;
    const title = row.querySelector(".note-row-title");
    if (title && title.textContent !== note.title) title.textContent = note.title;
    const preview = row.querySelector(".note-row-excerpt");
    if (preview) renderNotePreview(preview, note);
  }

  function renderNotePreview(preview, note) {
    const text = note.preview || (state.previewLoadErrors.has(note.recordName) ? "Preview unavailable" : "");
    const loading = !text && state.previewVisibleNames.has(note.recordName) && previewCanLoad(note);
    if (loading) {
      if (!preview.classList.contains("note-preview-skeleton")) {
        preview.replaceChildren(...skeletonLines(["94%", "68%"]));
        preview.setAttribute("aria-hidden", "true");
      }
    } else {
      if (preview.textContent !== text || preview.classList.contains("note-preview-skeleton")) {
        preview.textContent = text;
      }
      preview.removeAttribute("aria-hidden");
    }
    preview.classList.toggle("note-preview-skeleton", loading);
    preview.hidden = !loading && !text;
  }

  function skeletonLines(widths) {
    return widths.map(function (width) {
      const bar = document.createElement("span");
      bar.className = "note-skeleton-bar";
      bar.style.width = width;
      return bar;
    });
  }

  function previewIsCurrent(recordName, record) {
    return state.previewCache.has(recordName) &&
      !state.previewStaleNames.has(recordName) &&
      state.previewCacheRevision.get(recordName) === previewRecordRevision(record);
  }

  function previewJobKey(session, recordName) {
    return String(session) + "\u001f" + recordName;
  }

  function previewWithinPrefetchRegion(card, list) {
    if (!card || !list || typeof window === "undefined") return false;
    const root = list.getBoundingClientRect();
    const row = card.getBoundingClientRect();
    const top = Math.max(root.top, 0);
    const bottom = Math.min(root.bottom, window.innerHeight || root.bottom);
    const left = Math.max(root.left, 0);
    const right = Math.min(root.right, window.innerWidth || root.right);
    return right > left && bottom > top && row.bottom >= top - 360 && row.top <= bottom + 360 && row.right >= left && row.left <= right;
  }

  function previewCanLoad(note) {
    if (!note || note.rich || !state.database || !state.previewHydrationReady || state.accountCacheSuspended || browserOffline()) return false;
    if (state.previewLoadErrors.has(note.recordName)) return false;
    const record = state.records.get(note.recordName) || note.record;
    return !previewIsCurrent(note.recordName, record) &&
      state.previewRetryBlocks.get(note.recordName) !== previewRecordRevision(record) &&
      (!noteBodyLoaded(note) || state.previewStaleNames.has(note.recordName));
  }

  function previewNeedsHydration(note, allowQueued) {
    return previewCanLoad(note) && !note.bodyPromise && !note.recordPromise &&
      (allowQueued || !state.previewQueuedNames.has(previewJobKey(state.accountSession, note.recordName)));
  }

  function enqueueVisiblePreviews() {
    if (!state.previewHydrationReady || !state.database || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
    // Keep bodies for rows that can still be opened directly from this viewport.
    // Older offscreen bodies can use only the remaining warm-cache slots.
    for (const name of state.warmPreviewBodies.keys()) {
      if (state.warmPreviewBodies.size <= MAX_WARM_PREVIEW_BODIES) break;
      if (!state.previewVisibleNames.has(name)) state.warmPreviewBodies.delete(name);
    }
    const queuedLimit = 12;
    for (const recordName of state.previewVisibleNames) {
      if (state.previewQueue.length >= queuedLimit) break;
      const note = state.notes.find(function (item) { return item.recordName === recordName; });
      if (!previewNeedsHydration(note)) continue;
      const session = state.accountSession;
      const jobKey = previewJobKey(session, recordName);
      state.previewQueuedNames.add(jobKey);
      state.previewQueue.push({
        key: jobKey,
        recordName: recordName,
        session: session,
        nativeSchema: state.nativeSchema,
        zoneID: state.nativeZoneID,
        revision: previewRecordRevision(state.records.get(recordName) || note.record)
      });
    }
    drainPreviewQueue();
  }

  async function loadPreviewText(note, job) {
    const cached = state.bodyCache.get(job.recordName);
    let record = state.records.get(job.recordName) || note.record;
    if (state.bodyCache.has(job.recordName) && !state.previewStaleNames.has(job.recordName)) {
      return { body: cached, record: record, requestRevision: job.revision, session: job.session };
    }
    const database = state.database;
    const fields = record && record.fields || {};
    const hasField = function (name) { return Object.prototype.hasOwnProperty.call(fields, name); };
    const storage = fieldValue(record, "bodyStorageRaw");
    const fullBodyAvailable = job.nativeSchema
      ? hasField("CD_text") || hasField("CD_text_ckAsset")
      : hasField("body") && (storage !== "asset" || hasField("bodyAsset"));
    if (!fullBodyAvailable) {
      const response = assertResponse(await database.fetchRecords([job.recordName], { zoneID: job.zoneID }));
      if (!accountSessionCurrent(job.session)) return null;
      record = (response.records || []).find(function (item) { return item.recordName === job.recordName; });
      if (!record) throw new Error("CloudKit could not find this note.");
    }
    if (!accountSessionCurrent(job.session)) return null;
    const inlineBody = fieldValue(record, "body");
    const body = job.nativeSchema
      ? await loadNativeRecordBody(record, false)
      : fieldValue(record, "bodyStorageRaw") === "asset"
        ? await loadAssetBody(record)
        : typeof inlineBody === "string" ? inlineBody : "";
    return accountSessionCurrent(job.session)
      ? { body: body, record: record, requestRevision: job.revision, session: job.session }
      : null;
  }

  function drainPreviewQueue() {
    while (state.previewActiveCount < 2 && state.previewQueue.length) {
      const job = state.previewQueue.shift();
      if (!accountSessionCurrent(job.session) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
        state.previewQueuedNames.delete(job.key);
        continue;
      }
      const note = state.notes.find(function (item) { return item.recordName === job.recordName; });
      if (!note || !state.previewVisibleNames.has(job.recordName) || !previewNeedsHydration(note, true)) {
        state.previewQueuedNames.delete(job.key);
        continue;
      }
      // A resize or scroll can move a queued row before IntersectionObserver
      // delivers the next visibility update.
      const rowID = "note-row-" + String(job.recordName).replace(/[^A-Za-z0-9_-]/g, "");
      if (!previewWithinPrefetchRegion(document.getElementById(rowID), $("note-list"))) {
        state.previewVisibleNames.delete(job.recordName);
        state.previewQueuedNames.delete(job.key);
        updatePreviewRow(job.recordName);
        continue;
      }
      state.previewActiveCount += 1;
      const request = loadPreviewText(note, job);
      note.previewPromise = request;
      request.then(function (result) {
        if (!result || !accountSessionCurrent(job.session)) return;
        const currentRecord = state.records.get(job.recordName);
        const currentRevision = previewRecordRevision(currentRecord);
        const resultRevision = previewRecordRevision(result.record);
        if (currentRevision !== job.revision || resultRevision !== job.revision) {
          if (currentRecord && state.notes.some(function (item) { return item.recordName === job.recordName; }) &&
              currentRevision === job.revision && resultRevision !== job.revision) {
            state.previewRetryBlocks.set(job.recordName, job.revision);
          }
          return;
        }
        const current = state.notes.find(function (item) { return item.recordName === job.recordName; });
        if (!current) return;
        const text = job.nativeSchema ? previewText(result.body) : previewText(splitDocument(result.body).body);
        rememberPreview(job.recordName, text, job.revision);
        // A click can reuse this body before the library text download reaches it.
        if (result.body.length <= MAX_WARM_BODY_LENGTH) {
          state.warmPreviewBodies.delete(job.recordName);
          state.warmPreviewBodies.set(job.recordName, result);
        }
        state.previewStaleNames.delete(job.recordName);
        if (state.cacheWriteTimer === null) scheduleLibraryCacheWrite(750);
        state.previewLoadErrors.delete(job.recordName);
        current.preview = text;
        current.previewUnavailable = false;
      }).catch(function () {
        if (!accountSessionCurrent(job.session)) return;
        if (typeof navigator !== "undefined" && navigator.onLine === false) return;
        const currentRecord = state.records.get(job.recordName);
        if (previewRecordRevision(currentRecord) !== job.revision) return;
        state.previewLoadErrors.add(job.recordName);
        const current = state.notes.find(function (item) { return item.recordName === job.recordName; });
        if (current) current.previewUnavailable = true;
      }).finally(function () {
        if (note.previewPromise === request) note.previewPromise = null;
        state.previewActiveCount = Math.max(0, state.previewActiveCount - 1);
        state.previewQueuedNames.delete(job.key);
        if (accountSessionCurrent(job.session)) updatePreviewRow(job.recordName);
        enqueueVisiblePreviews();
      });
    }
  }

  function queueNativePreview() {
    if (!state.previewHydrationReady || !state.database) return;
    const list = $("note-list");
    if (!list) return;
    list.querySelectorAll(".note-card").forEach(function (card) {
      const note = state.notes.find(function (item) { return item.recordName === card.dataset.recordName; });
      if (note) observeNativePreview(card, note);
    });
    enqueueVisiblePreviews();
  }

  function observeNativePreview(card, note) {
    if (!state.previewHydrationReady || !state.database || !window.IntersectionObserver || !card || !note) return;
    if (!state.previewObserver) {
      const list = $("note-list");
      if (!list) return;
      state.previewObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          const recordName = entry.target.dataset.recordName;
          if (!recordName || !entry.target.isConnected || state.previewVisibleNames.has(recordName) === entry.isIntersecting) return;
          if (entry.isIntersecting) state.previewVisibleNames.add(recordName);
          else state.previewVisibleNames.delete(recordName);
          updatePreviewRow(recordName);
        });
        enqueueVisiblePreviews();
      }, { root: list, rootMargin: "360px 0px", threshold: 0 });
    }
    state.previewObserver.observe(card);
  }

  function enqueueChangedVisiblePreviews(recordNames) {
    if (!state.previewHydrationReady || !state.database || !recordNames || !recordNames.size) return;
    const list = $("note-list");
    if (!list) return;
    recordNames.forEach(function (recordName) {
      const card = document.getElementById("note-row-" + String(recordName).replace(/[^A-Za-z0-9_-]/g, ""));
      if (card && previewWithinPrefetchRegion(card, list)) state.previewVisibleNames.add(recordName);
    });
    enqueueVisiblePreviews();
  }

  function getDeviceID() {
    if (demoMode) return "demo-device";
    const key = "arbor.web.device-id";
    let value = "";
    try { value = localStorage.getItem(key) || ""; } catch (_) {}
    if (!value) {
      value = "web-" + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
      try { localStorage.setItem(key, value); } catch (_) {}
    }
    return value;
  }

  function announceStatus(text) {
    const el = $("app-status");
    if (!el) return;
    const next = String(text || "");
    if (el.textContent === next) {
      el.textContent = "";
      window.requestAnimationFrame(function () { el.textContent = next; });
      return;
    }
    el.textContent = next;
  }

  function setConnection(text, connected) {
    const label = $("settings-connection-label");
    const line = $("settings-connection-line");
    if (label) label.textContent = text;
    if (line) line.classList.toggle("is-connected", Boolean(connected));
    announceStatus(text);
  }

  function fadeSwapText(element, text) {
    if (!element) return;
    const nextText = String(text);
    if (element.textContent === nextText) return;
    if (element.hidden || element.closest("[hidden]")) {
      element.textContent = nextText;
      return;
    }

    const active = textSwapAnimations.get(element);
    const currentOpacity = Number.parseFloat(getComputedStyle(element).opacity);
    if (active && active.animation) active.animation.cancel();
    if (typeof element.animate !== "function") {
      element.textContent = nextText;
      return;
    }

    const rootStyle = getComputedStyle(document.documentElement);
    const rawDuration = rootStyle.getPropertyValue("--motion-fade-duration").trim();
    const numericDuration = Number.parseFloat(rawDuration);
    const duration = numericDuration ? numericDuration * (rawDuration.endsWith("ms") ? 1 : 1000) : 200;
    if (duration <= 0) {
      element.textContent = nextText;
      return;
    }

    const entry = { animation: null };
    textSwapAnimations.set(element, entry);
    const fadeOut = element.animate(
      [{ opacity: Number.isFinite(currentOpacity) ? currentOpacity : 1 }, { opacity: 0 }],
      { duration: duration / 2, easing: "ease", fill: "forwards" }
    );
    entry.animation = fadeOut;
    fadeOut.addEventListener("finish", function () {
      if (textSwapAnimations.get(element) !== entry) return;
      element.textContent = nextText;
      const fadeIn = element.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: duration / 2, easing: "ease", fill: "none" }
      );
      entry.animation = fadeIn;
      fadeIn.addEventListener("finish", function () {
        if (textSwapAnimations.get(element) === entry) textSwapAnimations.delete(element);
      }, { once: true });
    }, { once: true });
  }

  function setListMessage(text, visible, isError, canRetry, visuallyHidden) {
    const message = $("list-message");
    const label = $("list-message-text") || message;
    if (!message) return;
    message.classList.toggle("error", Boolean(isError));
    message.classList.toggle("is-visually-hidden", Boolean(visuallyHidden));
    const retry = $("list-message-retry");
    if (retry) retry.hidden = !visible || !canRetry;
    fadeSwapText(label, text);
    setMotionVisibility(message, visible);
  }

  const OFFLINE_UNSAVED_MESSAGE = "You are offline. This edit is still on this browser.";

  function saveProblemMessage(error) {
    const raw = String(error && (error.message || error.reason || error) || "");
    if (browserOffline() || /you are offline/i.test(raw)) return OFFLINE_UNSAVED_MESSAGE;
    if (error && error.arborPreservedDraft) return raw || "This note has overlapping edits. Arbor kept your edits on this browser.";
    if (isCloudKitRecordConflict(error)) return readableError(error);
    if (launchLibrary && launchLibrary.isNetworkSaveFailure(error)) {
      return "Save failed. This edit is still on this browser. " + readableError(error);
    }
    return "Save failed. " + readableError(error);
  }

  function showSaveProblem(message, recordName) {
    state.saveProblemRecordName = recordName || state.selectedRecordName || "";
    showToast(message, true, true);
    renderEditorSyncStatus();
  }

  function clearSaveProblem(recordName) {
    if (recordName && state.saveProblemRecordName && recordName !== state.saveProblemRecordName) return;
    const toast = $("toast");
    const message = state.saveProblemMessage;
    state.saveProblemRecordName = "";
    renderEditorSyncStatus();
    if (!message) return;
    state.saveProblemMessage = "";
    if (!toast || toast.textContent !== message) return;
    window.clearTimeout(state.toastTimer);
    toast.classList.remove("is-visible", "is-error");
  }

  function showDraftBanner() {
    const banner = $("draft-banner");
    if (banner) banner.hidden = false;
    $("draft-review").hidden = !state.recoveredEditNames.has(state.selectedRecordName);
    renderEditorSyncStatus();
  }

  function hideDraftBanner() {
    const banner = $("draft-banner");
    if (banner) banner.hidden = true;
  }

  function showToast(message, isError, persistent) {
    const toast = $("toast");
    if (!toast) return;
    const next = String(message || "");
    if (persistent && state.saveProblemMessage === next && toast.textContent === next && toast.classList.contains("is-visible") && toast.classList.contains("is-error")) return;
    toast.textContent = next;
    toast.classList.toggle("is-error", Boolean(isError));
    toast.classList.add("is-visible");
    window.clearTimeout(state.toastTimer);
    if (persistent) {
      state.saveProblemMessage = next;
      return;
    }
    state.saveProblemMessage = "";
    state.saveProblemRecordName = "";
    state.toastTimer = window.setTimeout(function () { toast.classList.remove("is-visible"); }, 2800);
  }

  function showSetup(message) {
    if (message) $("setup-copy").textContent = message;
    stopWelcomePreparation();
    $("welcome-screen").hidden = true;
    $("setup-screen").hidden = false;
    frame.hidden = true;
  }

  // Keep invite secrets in this tab's memory after handling the link.
  function readSharedInvite() {
    if (window.location.hash !== "#share" && !window.location.hash.startsWith("#share=")) return null;
    const url = new URL(window.location.href);
    const link = new URLSearchParams(url.hash.slice(1)).get("share") || "";
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
    return link.length <= 2048 ? link : null;
  }

  function sharedNoteSession() {
    if (demoMode || !state.database || !state.container || !state.user || !state.connectionUserID
        || state.accountCacheSuspended || frame.hidden
        || config.environment !== "production" || config.containerIdentifier !== "iCloud.com.noahveenstra.arbor") return null;
    return {
      container: state.container,
      id: state.accountSession,
      accountID: state.connectionUserID,
      displayName: state.accountSettings.name,
      transport: state.arborCloudKitTransport,
      apiToken: config.apiToken,
    };
  }

  function resetSharedNote() {
    sharedInviteLoad += 1;
    launchingInvitation = false;
    ++sharedPageGeneration;
    invitedNoteTabs.clear();
    sharedPage = null;
    sharedNoteDialog?.reset();
  }

  async function openSharedNoteDialog(invite = "") {
    const session = sharedNoteSession();
    if (!session) return;
    const generation = ++sharedInviteLoad;
    launchingInvitation = Boolean(invite);
    try {
      const { createSharedNoteDialog } = await import("./shared-note-dialog.mjs");
      if (generation !== sharedInviteLoad || sharedNoteSession()?.id !== session.id) return;
      if (sharedPage && invite) {
        if (!await prepareEditorNavigation() || generation !== sharedInviteLoad) return;
        selectNote(null);
      }
      await sharedNoteController(createSharedNoteDialog).open(invite);
    } catch (_) {
      if (generation === sharedInviteLoad) showToast("Arbor couldn’t open the sharing panel.", true);
    } finally { if (generation === sharedInviteLoad) launchingInvitation = false; }
  }

  function ownerRootKey(accountID) {
    return accountID ? "arbor.web.outbox.shared-owner.v1." + encodeURIComponent(accountID) : "";
  }

  function sharedDocumentID(record) {
    const value = noteUUID(record).toLowerCase();
    return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(value) ? value : "";
  }

  function loadOwnedRoots(reset) {
    const key = ownerRootKey(state.connectionUserID);
    if (!reset && key === ownedRootsKey) return ownedRoots;
    ownedRootsKey = key;
    const values = key ? loadStoredArray(key) : [];
    ownedRoots = new Set(values.filter(value => typeof value === "string"));
    return ownedRoots;
  }

  function ownedShareRecord(record) {
    return Boolean(record && loadOwnedRoots().has(sharedDocumentID(record)));
  }

  function rememberOwnedRoot(noteID) {
    const known = loadOwnedRoots();
    if (known.has(noteID)) return false;
    known.add(noteID);
    void import("./shared-note-dialog.mjs").catch(() => {});
    if (ownedRootsKey) {
      try { window.localStorage.setItem(ownedRootsKey, JSON.stringify([...known])); } catch (_) {}
    }
    return true;
  }

  async function openSharedPage(note) {
    const account = sharedNoteSession();
    const generation = sharedPageGeneration;
    const id = sharedDocumentID(note.record);
    sharedPage = { id, awaitingAccount: !account };
    const body = createNoteBody();
    body.contentEditable = "false";
    body.removeAttribute("role");
    if (noteBodyLoaded(note)) {
      body.dataset.ownerFull = "true";
      renderEditableMarkdown(body, note.editorBody || "");
      body.querySelectorAll("input").forEach(control => { control.disabled = true; });
    } else if (note.preview && !note.previewUnavailable) {
      body.textContent = note.preview;
    } else {
      body.dataset.opening = "true";
      body.textContent = "Opening note…";
    }
    $("rich-editor").replaceChildren(body);
    try {
      if (!account) return;
      const [owner, { createSharedNoteDialog }] = await Promise.all([
        ownerForSession(account), import("./shared-note-dialog.mjs"),
      ]);
      if (generation !== sharedPageGeneration || sharedNoteSession()?.id !== account.id) return;
      sharedNoteController(createSharedNoteDialog).openOwned(owner, { noteID: id });
    } catch {
      if (generation !== sharedPageGeneration) return;
      if (!noteBodyLoaded(note) && !note.preview) renderUnavailableNoteBody(note.recordName);
      else {
        $("shared-page-feedback").hidden = false;
        $("shared-page-status").textContent = "Reconnect to iCloud to edit.";
      }
    }
  }

  function renderNoteOwnership() {
    const disclosure = $("about-ownership");
    const note = state.selectedRecord;
    const noteId = sharedDocumentID(note);
    const account = sharedNoteSession();
    const canShare = account && noteId && (!isArchived(note) || ownedShareRecord(note));
    if (disclosure.dataset.noteId !== state.selectedRecordName) {
      disclosure.open = false;
      disclosure.dataset.noteId = state.selectedRecordName || "";
      sharingError = "";
    }
    const button = $("about-share-button");
    button.hidden = !canShare;
    button.disabled = Boolean(sharePreparingRecord);
    button.textContent = sharingError ? "Try again" : "Sharing options";
    const normalCopy = canShare ? "Invite people to view or edit, or publish a view-only link." :
      (state.demo ? "Sign in to iCloud to share notes." : "Sharing is unavailable for this note.");
    const copy = (note && sharePreparingRecord === state.selectedRecordName) ? "Preparing sharing options…" : sharingError || normalCopy;
    if ($("about-sharing-copy").textContent !== copy) $("about-sharing-copy").textContent = copy;

    const matches = aboutMembership && aboutMembership.session === state.accountSession && aboutMembership.noteId === noteId;
    const roster = matches ? aboutMembership.members : null;
    const collaborative = Boolean(roster?.length);
    const label = collaborative ? "Collaborative" : (matches && !roster ? aboutMembership.status :
      (!account && ownedShareRecord(note) ? "Unavailable" : "Private"));
    $("about-ownership-label").textContent = label;
    $("about-ownership-lock").toggleAttribute("hidden", label !== "Private");
    $("about-users").hidden = !collaborative;
    const list = $("about-user-list");
    if (!collaborative) { list.replaceChildren(); return; }
    if (aboutMembership.rendered && list.childElementCount) return;
    aboutMembership.renderUsers(list, roster);
    aboutMembership.rendered = true;
  }

  async function loadAboutMembership(refresh = false) {
    const account = sharedNoteSession();
    const noteId = sharedDocumentID(state.selectedRecord);
    if (!account || !noteId || $("about-note-panel").inert || $("about-information").hidden) return;
    if (!refresh && aboutMembership?.noteId === noteId && aboutMembership.session === account.id) return;
    const request = { noteId, session: account.id, status: "Checking…", members: null };
    aboutMembership = request;
    renderNoteOwnership();
    try {
      const [owner, { renderCollaboratorList }] = await Promise.all([
        ownerForSession(account), import("./shared-note-profiles.mjs"),
      ]);
      request.renderUsers = renderCollaboratorList;
      request.members = await owner.members(noteId, accountDisplayName());
    } catch (_) {
      request.status = "Unavailable";
    }
    if (aboutMembership === request && sharedNoteSession()?.id === account.id && sharedDocumentID(state.selectedRecord) === noteId) renderNoteOwnership();
  }

  function ownerForSession(account) {
    if (!sharedOwnerPromise || sharedOwnerSession !== account.id) {
      sharedOwnerSession = account.id;
      sharedOwnerPromise = import("./cloudkit-share-owner.mjs").then(({ createWebShareOwner }) => {
        if (sharedNoteSession()?.id !== account.id || !account.transport?.hasToken()) throw new Error("Sign in to iCloud to share this note.");
        const client = new window.ArborCloudKitWebServices.CloudKitEncryptedWebServices({
          containerIdentifier: config.containerIdentifier,
          environment: config.environment,
          apiToken: account.apiToken,
          authTokenStore: account.transport.authTokenStore,
          fetchImpl: account.transport.fetch,
        });
        return createWebShareOwner({
          client, accountID: account.accountID, privateDatabase: account.container.privateCloudDatabase,
          currentSession: () => sharedNoteSession()?.id === account.id,
        });
      }).catch(error => {
        if (sharedOwnerSession === account.id) sharedOwnerPromise = null;
        throw error;
      });
    }
    return sharedOwnerPromise;
  }

  async function refreshOwnedShares() {
    const account = sharedNoteSession();
    if (!account || browserOffline() || Date.now() - ownerRefreshAt < 15_000) return;
    ownerRefreshAt = Date.now();
    try {
      const owner = await ownerForSession(account);
      const roots = await owner.listRoots();
      if (sharedNoteSession()?.id !== account.id) return;
      const selected = sharedDocumentID(state.selectedRecord);
      const previouslyOwned = ownedShareRecord(state.selectedRecord);
      for (const id of roots) rememberOwnedRoot(id);
      if (!previouslyOwned && roots.has(selected) && !sharePreparingRecord) {
        if (state.dirty) persistCurrentDraft();
        const note = state.notes.find(item => item.recordName === state.selectedRecordName);
        if (note) selectNote(note);
      }
    } catch (_) {}
  }

  async function openOwnedSharing() {
    const account = sharedNoteSession();
    const record = state.selectedRecord;
    const recordName = state.selectedRecordName;
    const id = sharedDocumentID(record);
    if (sharedPage && sharedNoteDialog?.hasPage()) {
      sharedNoteDialog.showOptions();
      return;
    }
    if (!account || !id || sharePreparingRecord || (isArchived(record) && !ownedShareRecord(record))) return;
    const current = () => sharedNoteSession()?.id === account.id && state.selectedRecordName === recordName;
    sharingError = "";
    sharePreparingRecord = recordName;
    renderNoteOwnership();
    $("note-page").inert = true;
    try {
      const owner = await ownerForSession(account);
      let prepared = await owner.findRoot(id);
      if (!current()) return;
      if (!prepared) {
        if (ownedShareRecord(record) || !state.editor) throw new Error("The shared note has not finished loading.");
        await flushSave();
        await state.savePromise;
        if (!current()) return;
        if (state.dirty || pendingEditFor(recordName) || draftFor(recordName) || state.pendingNewNoteRecords.has(recordName)) {
          throw new Error("Wait for this note to finish saving before sharing it.");
        }
        const parts = editorDraftParts();
        const { sharedNoteSource } = await import("./shared-note-source.mjs");
        if (!current()) return;
        prepared = await owner.prepare(id, sharedNoteSource(parts, markdownHTML));
      }
      if (sharedNoteSession()?.id !== account.id) return;
      rememberOwnedRoot(id);
      if (!current()) return;
      const note = state.notes.find(item => item.recordName === recordName);
      if (note) {
        selectNote(note);
        await sharedPage?.loading;
        if (current()) sharedNoteDialog?.showOptions();
      }
    } catch (error) {
      if (current()) {
        sharingError = error?.operation === "assets/transfer" && error.code === "NETWORK_ERROR"
          ? "The browser couldn’t complete the iCloud snapshot upload. No upload response was available."
          : readableError(error);
        if ($("about-note-panel").inert) showToast(sharingError, true);
      }
    } finally {
      if (sharePreparingRecord === recordName) sharePreparingRecord = "";
      if (current()) $("note-page").inert = false;
      renderNoteOwnership();
    }
  }

  function showPendingSharedInvite() {
    if (pendingSharedInvite === null || !sharedNoteSession()) return;
    const invite = pendingSharedInvite;
    pendingSharedInvite = null;
    openSharedNoteDialog(invite);
  }

  function showApp() {
    stopWelcomePreparation();
    $("welcome-screen").hidden = true;
    $("setup-screen").hidden = true;
    frame.hidden = false;
    showPendingSharedInvite();
    if (!launchingInvitation && sharedPage?.awaitingAccount && sharedNoteSession()) {
      const note = state.notes.find(item => item.recordName === state.selectedRecordName);
      if (note && ownedShareRecord(note.record)) sharedPage.loading = openSharedPage(note);
    }
    void refreshOwnedShares();
    void refreshAccountProfilePhoto(true);
  }

  function setWelcomeStatus(text, pending) {
    stopWelcomePreparation();
    const status = $("welcome-status");
    if (!status) return;
    status.hidden = false;
    status.textContent = text;
    status.classList.toggle("is-pending", Boolean(pending));
  }

  const WELCOME_PREPARATION_LINES = [
    "Getting your workspace ready…",
    "Sprucing things up…",
    "Making room for good ideas…",
    "Planting a few creative seeds…",
    "Watering the idea garden…",
    "Dusting off the writing desk…",
    "Putting down roots…",
    "Giving your notes room to grow…",
    "Tending to the details…",
    "Sharpening the pencils…",
    "Letting a little light in…",
    "Settling your notes in…",
    "Making space for your next thought…",
    "Setting out a fresh notebook…",
    "Cultivating a little inspiration…"
  ];
  let welcomePreparationTimer = null;

  function stopWelcomePreparation() {
    if (welcomePreparationTimer === null) return;
    window.clearInterval(welcomePreparationTimer);
    welcomePreparationTimer = null;
    $("welcome-preparation").hidden = true;
    $("welcome-screen").setAttribute("aria-labelledby", "welcome-status");
  }

  function preparationTimeRemaining(milliseconds) {
    const seconds = Math.ceil(milliseconds / 5000) * 5;
    if (seconds < 60) return "About " + seconds + " seconds left";
    const minutes = Math.round(seconds / 60);
    return minutes === 1 ? "About a minute left" : "About " + minutes + " minutes left";
  }

  function startWelcomePreparation(session) {
    stopWelcomePreparation();
    const line = $("welcome-preparation-line");
    const bar = $("welcome-preparation-progress");
    const time = $("welcome-preparation-time");
    const startedAt = performance.now();
    let total = null;
    let ready = 0;
    let lastProgressAt = startedAt;
    let sampleAt = startedAt;
    let sampleReady = 0;
    let millisecondsPerNote = null;

    function render(now) {
      const lineIndex = Math.floor((now - startedAt) / 4000) % WELCOME_PREPARATION_LINES.length;
      const quip = WELCOME_PREPARATION_LINES[lineIndex];
      if (line.textContent !== quip) line.textContent = quip;
      let remaining = "Estimating time remaining…";
      if (total !== null && ready >= total) remaining = "Opening your workspace…";
      else if (now - lastProgressAt >= NOTE_LOAD_SLOW_NOTICE_MS) remaining = "Waiting for iCloud…";
      else if (millisecondsPerNote !== null) remaining = preparationTimeRemaining((total - ready) * millisecondsPerNote);
      if (time.textContent !== remaining) time.textContent = remaining;
    }

    bar.removeAttribute("value");
    render(startedAt);
    $("welcome-status").hidden = true;
    $("welcome-preparation").hidden = false;
    $("welcome-screen").setAttribute("aria-labelledby", "welcome-preparation-line");
    const timer = window.setInterval(function () {
      if (session !== state.accountSession) stopWelcomePreparation();
      else render(performance.now());
    }, 1000);
    welcomePreparationTimer = timer;
    return function (nextReady, nextTotal) {
      if (welcomePreparationTimer !== timer || session !== state.accountSession) return;
      const now = performance.now();
      if (total === null) {
        sampleAt = lastProgressAt = now;
        sampleReady = nextReady;
      } else if (nextReady > ready) {
        lastProgressAt = now;
        const elapsed = now - sampleAt;
        if (elapsed >= 1000) {
          const sample = elapsed / (nextReady - sampleReady);
          millisecondsPerNote = millisecondsPerNote === null ? sample : 0.65 * millisecondsPerNote + 0.35 * sample;
          sampleAt = now;
          sampleReady = nextReady;
        }
      }
      total = nextTotal;
      ready = nextReady;
      bar.max = Math.max(1, total);
      bar.value = total ? ready : 1;
      render(now);
    };
  }

  const WELCOME_STEPS = {
    intro: "welcome-title",
    auth: "welcome-auth-title",
    import: "welcome-import-title",
    personalize: "welcome-personalize-title"
  };
  const WELCOME_PRESETS = {
    studio: { accent: "cobalt", theme: "system", uiScale: "100", headerFont: "sans", bodyFont: "sans", textSize: "small", margins: "compact", tabsEnabled: false },
    paper: { accent: "sienna", theme: "light", uiScale: "100", headerFont: "averia-bold-italic", bodyFont: "averia", textSize: "medium", margins: "roomy", tabsEnabled: false },
    night: { accent: "purple", theme: "dark", uiScale: "110", headerFont: "sans", bodyFont: "sans", textSize: "medium", margins: "compact", tabsEnabled: true }
  };
  const PREVIEW_NOTES = {
    studio: { title: "A place to think", body: "Keep the good ideas close. Give the unfinished ones a little room to grow." },
    walk: { title: "Field notes", body: "I took the long way home through the park. On the next walk, bring a notebook and leave the phone behind." }
  };
  let welcomeRevisit = false;
  let welcomeDraft = null;
  let welcomeImportCount = 0;
  let welcomeImportBusy = false;
  let welcomePreviewFolder = "all";
  let welcomePreviewNote = "studio";

  function renderWelcomeProgress(step) {
    const keys = Object.keys(WELCOME_STEPS);
    const index = keys.indexOf(step);
    const progress = $("welcome-progress");
    progress.hidden = index === -1;
    for (const item of progress.children) {
      const key = item.dataset.welcomeProgress;
      item.toggleAttribute("data-reached", keys.indexOf(key) <= index);
      if (key === step) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
    }
    for (const key of keys) $("welcome-step-" + key).hidden = key !== step;
  }

  function setWelcomePreviewMode(full) {
    const screen = $("welcome-screen");
    if (full) screen.dataset.previewMode = "full";
    else delete screen.dataset.previewMode;
    $("welcome-preview-toggle").setAttribute("aria-pressed", String(full));
    screen.scrollTop = 0;
  }

  function showWelcomeStep(step) {
    stopWelcomePreparation();
    const screen = $("welcome-screen");
    if (step !== "personalize") setWelcomePreviewMode(false);
    const heading = WELCOME_STEPS[step];
    screen.hidden = false;
    screen.dataset.step = step;
    screen.dataset.state = step;
    screen.setAttribute("aria-labelledby", heading);
    $("setup-screen").hidden = true;
    renderWelcomeProgress(step);
    $("welcome-status").hidden = true;
    $("welcome-status").classList.remove("is-pending");
    const retry = $("welcome-retry");
    retry.hidden = true;
    retry.dataset.action = "";
    retry.textContent = "Reload Arbor";
    $("welcome-open-available").hidden = true;

    const connected = Boolean(state.database && state.connectionUserID || welcomeRevisit && state.demo);
    syncAutoFilingControls();
    $("welcome-auth-title").textContent = "Account Login.";
    $("welcome-auth-description").textContent = connected
      ? "Your Apple Account is connected. Continue to bring your notes into Arbor."
      : "Sign in with your Apple Account to store and sync your notes in your private iCloud database.";
    $("welcome-auth").hidden = connected;
    $("welcome-auth-continue").hidden = !connected;
    $("welcome-auth-back").hidden = false;
    $("welcome-close").hidden = !welcomeRevisit;
    if (step === "personalize") {
      if (!welcomeDraft) {
        welcomeDraft = {
          ...state.appearance,
          headerFont: boldHeaderFont(state.appearance.headerFont),
          accent: welcomeRevisit ? state.appearance.accent : "cobalt",
          tabsEnabled: state.preferences.tabsEnabled
        };
        syncWelcomePreferenceControls();
      }
      renderWelcomePreview();
    }
    frame.hidden = true;
    screen.scrollTop = 0;
    $(heading).focus({ preventScroll: true });
  }

  let filingProfileCache, proposalUI, proposalModule, suggestionSessionOptOut;
  const suggestionPreference = window.ArborFolderSuggestionPreference;
  function suggestionsEnabled() {
    const account = autoFilingAccountID();
    return config.folderSuggestionsEnabled === true && account !== suggestionSessionOptOut &&
      suggestionPreference.isEnabledForAccount(autoFilingStorage(), account);
  }
  function refreshProposals(force = false) {
    const viewing = () => state.showingUnfiled && config.folderSuggestionsEnabled === true &&
      !state.showingArchive && !state.selectedFolder && !frame.classList.contains("is-arbors-open");
    if (!viewing() || !browserLibraryOwner()) { proposalUI?.reset(); return; }
    proposalModule ||= import("./proposal-review.mjs").then(module => {
      proposalUI = module.proposalReview({host:$("folder-proposals"), contextFor:filingContext,
        enabled:suggestionsEnabled, owner:browserLibraryOwner, viewing});
      return proposalUI;
    }).catch(error => { proposalModule = null; throw error; });
    void proposalModule.then(ui => {
      if (!viewing()) return;
      const notes = [...state.notes, ...(richLibrary?.notes.values() || [])];
      const signature = JSON.stringify([browserLibraryOwner(), suggestionsEnabled(), browserOffline(),
        state.syncToken, state.folders.map(f => [f.uuid,f.path]), notes.map(n => [n.recordName,n.folderPath,n.revision || n.record?.recordChangeTag])]);
      ui.show(signature,force);
    }).catch(() => {});
  }
  async function filingContext() {
    const accountId = browserLibraryOwner(), appleId = state.connectionUserID;
    const database = state.database, zoneID = state.nativeZoneID, native = state.nativeSchema;
    const session = state.accountSession, transport = state.arborCloudKitTransport;
    const current = () => config.environment === "production" && !state.demo &&
      !browserOffline() && zoneID && accountSessionCurrent(session) && database === state.database &&
      zoneID === state.nativeZoneID && state.nativeZoneExists && accountId && browserLibraryOwner() === accountId;
    if (!current() || !transport?.hasToken()) return null;
    const [{ openPrivateRichNotes }, { localFilingReceipts }, { importReceiptPrefix }, { privateFilingIds }] = await Promise.all([
      import("./private-rich-notes.mjs"), import("./note-filing.mjs"), import("./filing-eligibility.mjs"), import("./filing-private.mjs")
    ]);
    const [richStore, library] = await Promise.all([openPrivateRichNotes(), prepareRichLibrary()]);
    if (!current() || !library?.current()) return null;
    const client = new window.ArborCloudKitWebServices.CloudKitEncryptedWebServices({
      containerIdentifier: config.containerIdentifier, environment: "production", apiToken: config.apiToken, databaseScope: "private",
      authTokenStore: { getToken(id) { if (current()) return transport.authTokenStore.getToken(id); },
        putToken(...args) { if (current()) transport.authTokenStore.putToken(...args); } },
      fetchImpl: (input, init) => transport.fetchForSession(input, init, current)
    });
    const { filingFeedback } = await import("./filing-profiles.mjs");
    if (!current()) return null;
    if (filingProfileCache?.accountId !== accountId) filingProfileCache = {accountId, terms:new Map()};
    const feedback = filingFeedback(localStorage, accountId);
    const {placementMarkers} = await import("./filing-markers.mjs");
    const markers = placementMarkers(client,accountId,appleId,current);
    let privateIds;
    const prefix = importReceiptPrefix + encodeURIComponent(accountId) + ".";
    const receipts = () => localFilingReceipts(localStorage, accountId, library.prefix);
    return { accountId, appleId, current, database, zoneID, native, richStore, richLibrary: library, receipts, feedback, markers, profileCache:filingProfileCache.terms,
      adaptiveEnabled: config.adaptiveFilingEnabled === true,
      cleanName: cleanFolderName,
      async ownsFolder(folder, op) {
        const value = folder.record.fields[native ? "CD_createdAt" : "createdAt"]?.value;
        if (new Date(value).getTime() !== op.created) return false;
        const [claim] = await markers.read([{id:folder.id,revision:"folder-create-" + op.created,folderId:folder.path}]);
        return claim?.moveId === op.id;

      },
      async createFolder(folder, op, allowed, unchanged) {
        if (!current()) throw Error("Account changed.");
        const plan = {uuid:folder.id, path:folder.path, name:folder.path.split("/").pop(),
          recordName:(native ? "CD_NoteFolder_" : "Folder-") + folder.id};
        const claim = await markers.record(folder.id,"folder-create-" + op.created,folder.path,"manual",op.id);
        if (!claim || !allowed() || !await unchanged() || !allowed()) throw Error("This folder approval is no longer current.");
        const record = notesExporterFolderRecord(plan,folder.parent,new Date(op.created));
        const response = assertResponse(await createOnlyToDatabase(record));
        const saved = response.records?.find(row => row.recordName === plan.recordName);
        if (!current() || !saved?.recordChangeTag || !sameImportedFolderIdentity(saved,plan,folder.parent) ||
            !recordFieldValuesMatch(record,saved)) throw Error("Folder creation is awaiting verification.");
        applyLibraryRecord(saved);
        syncDerivedCollections();
        renderFolderTree();
        return saved;
      },
      titleFor: id => library.notes.get(id)?.title || state.notes.find(note => note.recordName === id)?.title,
      isRich: id => id.startsWith("rich-note-") && !state.records.has(id),
      receiptCurrent(receipt) {
        if (!current()) return false;
        try {
          if (receipt.origin === "import") {
            const stored = JSON.parse(localStorage.getItem(prefix + encodeURIComponent(receipt.noteId)));
            return stored?.noteId === receipt.noteId && stored.accountId === accountId && stored.revision === receipt.revision;
          }
          const row = JSON.parse(localStorage.getItem(library.prefix + receipt.noteId.slice(10)));
          return row && !row.removed && !row.sending && row.base === row.draft && row.revision === receipt.revision &&
            row.filingReceipt?.accountId === accountId && row.filingReceipt.noteId === receipt.noteId && row.filingReceipt.revision === receipt.revision;
        } catch { return false; }
      },
      async preparePrivate(records) {
        const ids = [...new Set(records.map(sharedDocumentID).filter(Boolean))];
        privateIds = await privateFilingIds(client, appleId, ids, current);
      },
      async privateNote(record, recheck = false) {
        const id = sharedDocumentID(record);
        if (!id || !current()) return false;
        return (recheck ? await privateFilingIds(client, appleId, [id], current) : privateIds)?.has(id) === true;
      },
      pathOccupied(path, id) { return state.notes.some(note => note.recordName !== id && note.path?.toLowerCase() === path.toLowerCase()); },
      update(operation) {
        if (!current()) throw new Error("The active account changed.");
        return typeof database.updateMetadataRecord === "function" ? database.updateMetadataRecord(operation, zoneID) :
          client.updateMetadataRecord(operation, zoneID);
      },
      updated(saved) {
        if (!current()) return;
        applyLibraryRecord(saved);
        if (state.selectedRecordName === saved.recordName) state.selectedRecord = saved;
        syncDerivedCollections(saved.recordName);
        renderNotes();
      },
      forgetImport(id) { if (current()) localStorage.removeItem(prefix + encodeURIComponent(id)); }
    };
  }

  // Only advance ownership across a confirmed conditional content write. An
  // adopted, conflicted or remotely observed revision cannot certify a move.
  async function rememberFilingRevision(noteId, before, after, path, explicitCreate, session) {
    if (!(config.adaptiveFilingEnabled || config.folderSuggestionsEnabled) || !path || !after || state.demo) return;
    try {
      const c = await filingContext();
      if (!accountSessionCurrent(session) || !c?.current()) return;
      const folderId = state.folders.find(f=>f.path === path)?.uuid;
      const record = state.records.get(noteId) || {recordName:noteId,fields:{noteUUID:field(noteId.slice(10))}};
      if (!folderId || !await c.privateNote(record,true)) return;
      const prior = before && (await c.markers.read([{id:noteId,revision:before,folderId}]))[0];
      if (prior || explicitCreate) await c.markers.record(noteId,after,folderId,prior?.disposition || "manual",prior?.moveId || crypto.randomUUID());
    } catch { /* Missing proof leaves a revision ineligible for learning or Undo. */ }
  }

  function filingControlsReady() {
    filingReady ||= import("./filing-controls.mjs").then(module => {
      filingUI = module.filingControls({ contextFor: filingContext, enabled: () => currentAutoFilingPreference().enabled,
        active: () => activeRichNote });
      if (firstFilingHandle && activeRichNote === firstFilingHandle) filingUI.start(firstFilingHandle);
      return filingUI;
    }).catch(error => { filingReady = null; throw error; });
    return filingReady;
  }

  function fileNewImports(ids, target) {
    if (state.demo || !currentAutoFilingPreference().enabled || !ids.length) return;
    const current = () => accountSessionCurrent(target.session);
    void filingControlsReady().then(ui => ui.imported(ids, current)).catch(() => {});
  }

  function autoFilingAccountID() {
    return state.demo ? "sample-preview" : String(state.connectionUserID || "").trim();
  }

  function currentAutoFilingPreference() {
    if (!autoFilingPreference || config.autoFilingEnabled === false) return { available: false, enabled: false, source: "unavailable" };
    if (unsavedFilingOptOut && unsavedFilingOptOut === autoFilingAccountID()) return { available: true, enabled: false, source: "session" };
    return autoFilingPreference.read(autoFilingStorage(), autoFilingAccountID());
  }

  function autoFilingStorage() {
    try { return window.localStorage; }
    catch (_) { return null; }
  }

  function syncAutoFilingControls() {
    const released = config.folderSuggestionsEnabled === true;
    const pref = suggestionPreference.read(autoFilingStorage(),autoFilingAccountID());
    for (const row of document.querySelectorAll("[data-folder-suggestions]")) row.hidden = !released;
    for (const id of ["welcome-suggest-folders","settings-suggest-folders"]) {
      $(id).disabled = !released || !pref.available;
      $(id).checked = suggestionsEnabled();
    }
    const result = currentAutoFilingPreference();
    if (!result.enabled) filingUI?.stopPending();
    [$("welcome-auto-filing-enabled"), $("settings-auto-filing-enabled")].forEach(function (control) {
      if (!control) return;
      control.checked = Boolean(result.enabled);
      control.disabled = !result.available;
    });
    $("settings-reorganize").disabled = config.autoFilingEnabled === false;
    const status = $("auto-filing-settings-status");
    const message = !result.available
      ? "Automatic filing is off because the current account preference could not be read."
      : result.source === "invalid"
        ? "The saved preference could not be read. Automatic filing is off until you save a new choice."
        : "This preference stays on this browser for this Apple Account and does not sync. Turning it off leaves separately confirmed manual reorganization available.";
    if (status) status.textContent = message;
    const onboardingStatus = $("welcome-auto-filing-status");
    if (onboardingStatus) {
      onboardingStatus.hidden = result.available && result.source !== "invalid";
      onboardingStatus.textContent = message;
    }
  }

  function saveAutoFilingPreference(control) {
    if (!control || !autoFilingPreference) return;
    const saved = autoFilingPreference.write(autoFilingStorage(), autoFilingAccountID(), control.checked);
    if (!saved) {
      if (!control.checked) unsavedFilingOptOut = autoFilingAccountID();
      control.checked = Boolean(currentAutoFilingPreference().enabled);
      syncAutoFilingControls();
      const status = $("auto-filing-settings-status");
      if (status) status.textContent = unsavedFilingOptOut ? "Automatic filing is off for this session. This browser couldn’t save your choice." : "This browser couldn’t save your choice.";
      return;
    }
    unsavedFilingOptOut = null;
    syncAutoFilingControls();
  }

  const FIRST_RUN_KEY_PREFIX = "arbor.web.first-run.v1.";
  function firstRunKey(accountId) { return FIRST_RUN_KEY_PREFIX + encodeURIComponent(String(accountId || "")); }
  function firstRunProgress(accountId) {
    try { return window.localStorage.getItem(firstRunKey(accountId)); }
    catch (_) { return null; }
  }
  function firstRunComplete(accountId) { return firstRunProgress(accountId) === "1"; }
  function setFirstRunProgress(accountId, step) {
    if (!accountId) return;
    try { window.localStorage.setItem(firstRunKey(accountId), step); }
    catch (_) {}
  }

  function resetWelcomeFlow() {
    welcomeRevisit = false;
    welcomeDraft = null;
    welcomeImportCount = 0;
    welcomeImportBusy = false;
    $("welcome-import-status").hidden = true;
    for (const id of ["welcome-import-markdown", "welcome-import-folder", "welcome-import-back", "welcome-import-next", "welcome-close"]) {
      $(id).disabled = false;
    }
    $("welcome-import-next").textContent = "Skip import";
    welcomePreviewFolder = "all";
    welcomePreviewNote = "studio";
    setWelcomePreviewMode(false);
    $("welcome-preset").value = "";
  }

  function advanceWelcome(step) {
    if (!welcomeRevisit) setFirstRunProgress(state.connectionUserID, step);
    showWelcomeStep(step);
  }

  function syncWelcomePreferenceControls() {
    const form = $("welcome-preferences");
    for (const key of Object.keys(WELCOME_PRESETS.studio)) {
      const input = form.elements.namedItem(key);
      if (key === "tabsEnabled") input.checked = welcomeDraft[key];
      else input.value = welcomeDraft[key];
    }
  }

  function renderWelcomePreview() {
    const preview = $("welcome-preview");
    const draft = welcomeDraft;
    preview.dataset.theme = draft.theme;
    preview.dataset.accent = draft.accent;
    preview.style.setProperty("--preview-scale", Number(draft.uiScale) / 100);
    preview.style.setProperty("--preview-note-width", MARGIN_OPTIONS[draft.margins] + "%");
    preview.style.setProperty("--preview-note-size", TEXT_SIZE_OPTIONS[draft.textSize] + "px");
    applyFontVariables("header", "preview", draft.headerFont, preview);
    applyFontVariables("body", "preview", draft.bodyFont, preview);
    $("welcome-preview-tab").hidden = !draft.tabsEnabled;
    $("welcome-preview-folder-name").textContent = welcomePreviewFolder === "all" ? "All Notes" : "Ideas";
    for (const button of preview.querySelectorAll("[data-preview-folder]")) {
      button.setAttribute("aria-pressed", String(button.dataset.previewFolder === welcomePreviewFolder));
    }
    for (const button of preview.querySelectorAll("[data-preview-note]")) {
      button.hidden = welcomePreviewFolder === "ideas" && button.dataset.previewNote !== "studio";
      button.setAttribute("aria-pressed", String(button.dataset.previewNote === welcomePreviewNote));
    }
    const note = PREVIEW_NOTES[welcomePreviewNote];
    $("welcome-preview-title").textContent = note.title;
    $("welcome-preview-tab").textContent = note.title;
    $("welcome-preview-body").textContent = note.body;
  }

  function finishWelcome() {
    if (!welcomeDraft || !welcomeRevisit && (!state.connectionUserID || !state.database)) return;
    const before = capturePreferences();
    const revisit = welcomeRevisit;
    const { tabsEnabled, ...appearance } = welcomeDraft;
    state.appearance = {
      ...appearance,
      font: appearance.bodyFont,
      bodyWidth: MARGIN_OPTIONS[appearance.margins],
      bodySize: TEXT_SIZE_OPTIONS[appearance.textSize]
    };
    state.preferences.tabsEnabled = tabsEnabled;
    persistAppearance();
    queueWebAppearanceSync();
    persistSettingsPreferences();
    if (!revisit) setFirstRunProgress(state.connectionUserID, "1");
    resetWelcomeFlow();
    showApp();
    applyAppearance();
    if (tabsEnabled !== before.preferences.tabsEnabled) reconcileNoteTabPreference();
    recordPreferenceChange(before, "Personalize workspace", "onboarding");
    if (revisit) $("settings-open").focus();
    else {
      selectLoadedLibraryNote();
      $("all-notes-button").focus();
    }
  }

  function closeWelcomeRevisit() {
    if (!welcomeRevisit || welcomeImportBusy) return;
    resetWelcomeFlow();
    showApp();
    $("settings-open").focus();
  }

  function openWelcomeRevisit() {
    if (!state.database && !state.demo) return;
    closeSettings(function () {
      resetWelcomeFlow();
      welcomeRevisit = true;
      showWelcomeStep("import");
    });
  }

  function showWelcomeChecking() {
    resetWelcomeFlow();
    const screen = $("welcome-screen");
    screen.hidden = false;
    screen.dataset.state = "checking";
    screen.dataset.step = "checking";
    screen.setAttribute("aria-labelledby", "welcome-status");
    $("setup-screen").hidden = true;
    renderWelcomeProgress("checking");
    $("welcome-close").hidden = true;
    setWelcomeStatus("Checking your Apple Account session…", true);
    $("welcome-retry").hidden = true;
    $("welcome-retry").dataset.action = "";
    $("welcome-open-available").hidden = true;
    frame.hidden = true;
  }

  function showWelcomeSignedOut() {
    resetWelcomeFlow();
    state.database = null;
    state.connectionUserID = null;
    showWelcomeStep("intro");
  }

  function showWelcomeCheckError() {
    showWelcomeStep("auth");
    $("welcome-screen").dataset.state = "error";
    setWelcomeStatus("Arbor couldn’t restore its iCloud session. Your browser may still be signed in to Apple; reload Arbor to retry.", false);
    $("welcome-auth").hidden = true;
    $("welcome-auth-continue").hidden = true;
    $("welcome-auth-back").hidden = true;
    $("welcome-retry").hidden = false;
  }

  async function importWelcomeFiles(input, manifest) {
    const files = Array.from(input.files);
    input.value = "";
    if (!files.length || welcomeImportBusy || !state.database && !state.demo) return;
    const target = { session: state.accountSession, folder: "" };
    const controls = ["welcome-import-markdown", "welcome-import-folder", "welcome-import-back", "welcome-import-next", "welcome-close"];
    const status = $("welcome-import-status");
    const report = function (text) {
      if (!accountSessionCurrent(target.session)) return;
      status.hidden = false;
      status.textContent = text;
    };
    welcomeImportBusy = true;
    for (const id of controls) $(id).disabled = true;
    report("Preparing your import…");
    try {
      if (manifest) {
        const result = await importNotesExporterFolder(files, target, report);
        if (!accountSessionCurrent(target.session)) return;
        publishManifestNewNotes(result, target);
        welcomeImportCount += result.newlyCreated.length;
        if (result.status === "cancelled") report("Import canceled. You can choose a different export or skip import.");
      } else {
        const count = await importMarkdownFiles(files, target, report);
        if (accountSessionCurrent(target.session)) welcomeImportCount += count || 0;
      }
    } catch (error) {
      report(readableError(error));
    } finally {
      if (accountSessionCurrent(target.session)) {
        welcomeImportBusy = false;
        for (const id of controls) $(id).disabled = false;
        if (welcomeImportCount) $("welcome-import-next").textContent = "Continue";
      }
    }
  }

  function wireWelcomeControls() {
    $("welcome-continue").addEventListener("click", () => showWelcomeStep("auth"));
    $("welcome-auth-back").addEventListener("click", () => showWelcomeStep("intro"));
    $("welcome-auth-continue").addEventListener("click", () => advanceWelcome("import"));
    $("welcome-import-back").addEventListener("click", () => showWelcomeStep("auth"));
    $("welcome-import-next").addEventListener("click", () => advanceWelcome("personalize"));
    $("welcome-personalize-back").addEventListener("click", () => advanceWelcome("import"));
    $("welcome-finish").addEventListener("click", finishWelcome);
    $("welcome-close").addEventListener("click", closeWelcomeRevisit);
    $("settings-open-setup").addEventListener("click", openWelcomeRevisit);
    const screen = $("welcome-screen");
    const previewToggle = $("welcome-preview-toggle");
    previewToggle.addEventListener("click", () => setWelcomePreviewMode(screen.dataset.previewMode !== "full"));
    screen.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (screen.dataset.previewMode === "full") {
        event.stopPropagation();
        setWelcomePreviewMode(false);
        previewToggle.focus();
      } else if (welcomeRevisit) {
        event.stopPropagation();
        closeWelcomeRevisit();
      }
    });
    $("welcome-import-markdown").addEventListener("click", () => $("welcome-markdown-files").click());
    $("welcome-import-folder").addEventListener("click", () => $("welcome-exporter-files").click());
    $("welcome-markdown-files").addEventListener("change", event => importWelcomeFiles(event.currentTarget, false));
    $("welcome-exporter-files").addEventListener("change", event => importWelcomeFiles(event.currentTarget, true));
    for (const kind of ["header", "body"]) populateWelcomeFontSelect($("welcome-" + kind + "-font"), kind);
    $("welcome-preferences").addEventListener("submit", event => event.preventDefault());
    $("welcome-preferences").addEventListener("change", function (event) {
      const input = event.target;
      if (input.id === "welcome-preset") {
        if (!input.value) return;
        welcomeDraft = { ...welcomeDraft, ...WELCOME_PRESETS[input.value] };
        syncWelcomePreferenceControls();
      } else {
        welcomeDraft[input.name] = input.type === "checkbox" ? input.checked : input.value;
        $("welcome-preset").value = "";
      }
      renderWelcomePreview();
    });
    $("welcome-preview").addEventListener("click", function (event) {
      const button = event.target.closest("button[data-preview-folder], button[data-preview-note]");
      if (!button) return;
      if (button.dataset.previewFolder) {
        welcomePreviewFolder = button.dataset.previewFolder;
        if (welcomePreviewFolder === "ideas") welcomePreviewNote = "studio";
      } else welcomePreviewNote = button.dataset.previewNote;
      renderWelcomePreview();
    });
    $("settings-accent").addEventListener("change", function () {
      const before = capturePreferences();
      state.appearance.accent = this.value;
      persistAppearance();
      applyAppearance();
      recordPreferenceChange(before, "Change primary color", "settings-accent");
    });
  }

  function readableError(error) {
    if (!error) return "Something went wrong while connecting to CloudKit.";
    const code = [error.serverErrorCode, error.code, error.errorCode]
      .find(value => typeof value === "string" && /^[A-Z_]+$/.test(value)) || "";
    const text = [error.reason || error.message || error.description || String(error), code].filter(Boolean).join(" ");
    const operation = typeof error.operation === "string" && /^[a-z]+(?:\/[a-z-]+)+$/.test(error.operation) ? error.operation : "";
    const httpStatus = [error.httpStatus, error.status, error.statusCode].find(value => Number.isInteger(value) && value >= 100 && value <= 599);
    const status = httpStatus === undefined ? "" : `HTTP ${httpStatus}`;
    const diagnostic = [operation, status || (code === "NETWORK_ERROR" ? "no response" : ""), code]
      .filter(Boolean).join(" · ");
    const withDiagnostic = message => diagnostic ? `${message} (${diagnostic})` : message;
    if (/AUTHENTICATION_REQUIRED|NOT_AUTHENTICATED|AUTHENTICATION_FAILED|request needs authorization/i.test(text)) {
      return withDiagnostic("Apple sign-in completed, but CloudKit rejected Arbor’s saved session. Refresh the connection to continue.");
    }
    if (/NETWORK_ERROR|network error|did not return a usable response/i.test(text)) {
      return withDiagnostic("Arbor couldn’t reach iCloud. Your Arbor session is still saved; retry sync when your connection is back.");
    }
    if (/record too large|record size.{0,24}(?:limit|exceed)|(?:limit|exceed).{0,24}record size/i.test(text)) {
      return withDiagnostic("CloudKit rejected a note because its record exceeded the size limit. Arbor did not truncate the Markdown; earlier notes in this import may already be saved.");
    }
    if (/ZONE_NOT_FOUND|UNKNOWN_ITEM/i.test(text)) return withDiagnostic("The Arbor notes zone is not available in this CloudKit environment yet.");
    if (/OPLOCK|SERVER_RECORD_CHANGED|serverRecordChanged|RECORD_CHANGED/i.test(text)) return withDiagnostic("This note changed on another device. Arbor kept your local draft and is refreshing the newer iCloud version.");
    if (/SERVER_RECORD_CHANGED|CONFLICT/i.test(text)) return withDiagnostic("This note changed in another place. Reload the note before saving more changes.");
    return withDiagnostic(text);
  }

  function cloudKitErrorText(error) {
    if (!error) return "";
    const values = [error.reason, error.message, error.description, error.serverErrorCode, error.code, error.errorCode];
    if (Array.isArray(error.errors)) values.push(error.errors.map(cloudKitErrorText).join(" "));
    return values.filter(Boolean).join(" ");
  }

  function withCloudKitOperation(error, operation) {
    const source = error && typeof error === "object" ? error : {};
    const originalText = [source.reason, source.message, source.description, String(error || "")].filter(Boolean).join(" ");
    const existingCode = [source.serverErrorCode, source.code, source.errorCode]
      .find(value => typeof value === "string" && /^[A-Z_]+$/.test(value));
    const code = existingCode || (/AUTHENTICATION_REQUIRED|NOT_AUTHENTICATED|AUTHENTICATION_FAILED|request needs authorization/i.test(originalText)
      ? "AUTHENTICATION_REQUIRED"
      : /NETWORK_ERROR|network error|did not return a usable response|failed to fetch|load failed/i.test(originalText) ? "NETWORK_ERROR" : "");
    const wrapped = error instanceof Error ? error : new Error(source.reason || source.message || "CloudKit request failed.");
    const status = [source.httpStatus, source.status, source.statusCode].find(value => Number.isInteger(value) && value >= 100 && value <= 599);
    try {
      wrapped.operation = operation;
      if (code) wrapped.code = code;
      if (status !== undefined) wrapped.httpStatus = status;
    } catch {
      const fallback = new Error(code ? `CloudKit ${operation} failed (${code}).` : `CloudKit ${operation} failed.`);
      fallback.operation = operation;
      if (code) fallback.code = code;
      if (status !== undefined) fallback.httpStatus = status;
      return fallback;
    }
    return wrapped;
  }

  function isCloudKitRecordConflict(error) {
    return noteSync.isRecordConflict(error);
  }

  function assertResponse(response) {
    if (response && response.hasErrors && response.errors && response.errors.length) throw response.errors[0];
    return response;
  }

  function fieldValue(record, name) {
    const fields = record && record.fields;
    const field = fields && (fields[name] || fields["CD_" + name]);
    return field && Object.prototype.hasOwnProperty.call(field, "value") ? field.value : null;
  }

  function isNativeModelRecord(record, entityName) {
    return Boolean(record && record.recordType === "CD_" + entityName && fieldValue(record, "entityName") === entityName);
  }

  function dateValue(value) {
    if (value instanceof Date) return value;
    if (typeof value === "number") return new Date(value);
    if (typeof value === "string") {
      const result = new Date(value);
      return Number.isNaN(result.getTime()) ? new Date() : result;
    }
    return new Date();
  }

  function firstLineTitle(source) {
    const line = String(source || "").trimStart().split(/\r\n?|\n/, 1)[0];
    const stripped = line.replace(/^#+\s*/, "").trim();
    const plain = stripped
      .replace(/\x60([^\x60]+)\x60/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
    return plain.trim() || "Untitled";
  }

  function splitDocument(body) {
    const parts = ArborMarkdown.splitMarkdownDocument(body);
    return { title: firstLineTitle(parts.title), body: parts.body };
  }

  function recordPath(record) { return String(fieldValue(record, "relativePath") || "Untitled.md"); }
  function noteUUID(record) { return String(fieldValue(record, record && record.recordType === "CD_CapturedNote" ? "id" : "noteUUID") || ""); }
  function isArchived(record) {
    return Boolean(fieldValue(record, "archivedAt")) || /^Archive\//i.test(recordPath(record));
  }

  function settingsAccountName() {
    if (state.accountSettings.name.trim()) return state.accountSettings.name.trim();
    const given = state.user && state.user.nameComponents && state.user.nameComponents.givenName;
    return given || "Noah";
  }

  function accountDisplayName() {
    const saved = String(state.accountSettings.name || "").trim();
    if (saved) return saved.slice(0, 80);
    const given = state.user && state.user.nameComponents && String(state.user.nameComponents.givenName || "").trim();
    return given ? given.slice(0, 80) : "";
  }

  function renderAccountGreeting() {
    const text = displayNameTools ? displayNameTools.greetingText(accountDisplayName(), new Date()) : "";
    const loading = Boolean(state.loadingRecords && !state.selectedRecordName);
    const emptyGreeting = $("editor-greeting");
    if (emptyGreeting) {
      emptyGreeting.textContent = text;
      emptyGreeting.hidden = loading || !text;
    }
  }

  function updateArborName() {
    const accountName = $("settings-display-name");
    if (accountName && document.activeElement !== accountName) accountName.value = settingsAccountName();
    renderAccountGreeting();
  }

  function toNote(record) {
    if (isNativeModelRecord(record, "CapturedNote")) {
      const bodyValue = fieldValue(record, "text");
      const cachedBody = state.bodyCache.get(record.recordName);
      const body = typeof cachedBody === "string" ? cachedBody : (typeof bodyValue === "string" ? bodyValue : "");
      const userTitle = String(fieldValue(record, "userTitle") || "").trim();
      const generatedTitle = String(fieldValue(record, "generatedTitle") || "").trim();
      const title = userTitle || generatedTitle || (body ? firstLineTitle(body) : "Untitled");
      return {
        record: record, recordName: record.recordName, uuid: noteUUID(record), title: title,
        body: body, editorBody: body,
        preview: previewIsCurrent(record.recordName, record)
          ? state.previewCache.get(record.recordName)
          : (state.previewStaleNames.has(record.recordName) ? "" : (body ? previewText(body) : "")),
        previewUnavailable: state.previewLoadErrors.has(record.recordName),
        modifiedAt: dateValue(fieldValue(record, "modifiedAt") || fieldValue(record, "createdAt")),
        createdAt: dateValue(fieldValue(record, "createdAt")), archivedAt: fieldValue(record, "archivedAt"),
        starred: false, folderPath: "", path: ""
      };
    }
    const path = recordPath(record);
    const bodyValue = fieldValue(record, "body");
    const cachedBody = state.bodyCache.get(record.recordName);
    const body = typeof cachedBody === "string" ? cachedBody : (typeof bodyValue === "string" ? bodyValue : "");
    const parts = splitDocument(body);
    if (!body) parts.title = path.split("/").pop().replace(/\.md$/i, "") || "Untitled";
    const preview = previewIsCurrent(record.recordName, record)
      ? state.previewCache.get(record.recordName)
      : (state.previewStaleNames.has(record.recordName) ? "" : previewText(parts.body));
    return {
      record: record,
      recordName: record.recordName,
      uuid: noteUUID(record),
      title: parts.title,
      body: body,
      editorBody: parts.body,
      preview: preview,
      modifiedAt: dateValue(fieldValue(record, "modifiedAt")),
      createdAt: dateValue(fieldValue(record, "createdAt")),
      archivedAt: fieldValue(record, "archivedAt"),
      starred: Number(fieldValue(record, "isStarred") || 0) !== 0,
      folderPath: relativeFolder(path),
      path: path
    };
  }

  function parentPath(path) {
    const clean = String(path || "").replace(/^Archive\//i, "");
    const slash = clean.lastIndexOf("/");
    return slash < 0 ? "" : clean.slice(0, slash);
  }

  function previewText(text) {
    return richPreviewText(text)
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^\s*[-*+]\s+/gm, "")
      .replace(/^\s*>\s?/gm, "")
      .replace(/[\x60*_~]/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_PREVIEW_LENGTH);
  }

  function relativeFolder(path) {
    const parts = String(path || "").split("/").filter(Boolean);
    if (!parts.length) return "";
    if (parts[0].toLowerCase() === "archive" || parts[0].toLowerCase() === "attachments") return "";
    parts.pop();
    return parts.join("/");
  }

  function folderPathFromRecord(record) {
    return String(fieldValue(record, "relativePath") || "").replace(/^\/+|\/+$/g, "");
  }

  function syncDerivedCollections(changedNoteID) {
    if (state.nativeSchema) {
      const noteRecords = [];
      const folderRecords = [];
      for (const record of state.records.values()) {
        if (isNativeModelRecord(record, "CapturedNote")) noteRecords.push(record);
        if (isNativeModelRecord(record, "NoteFolder")) folderRecords.push(record);
      }
      const folderByID = new Map();
      folderRecords.forEach(function (record) {
        const id = String(fieldValue(record, "id") || "");
        if (id) folderByID.set(id, record);
      });
      const pathByID = new Map();
      function folderPath(id, visiting) {
        if (!id || !folderByID.has(id)) return "";
        if (pathByID.has(id)) return pathByID.get(id);
        const seen = visiting || new Set();
        if (seen.has(id)) return String(fieldValue(folderByID.get(id), "name") || "Folder");
        seen.add(id);
        const record = folderByID.get(id);
        const name = String(fieldValue(record, "name") || "Folder");
        const parent = String(fieldValue(record, "parentID") || "");
        const parentValue = folderPath(parent, seen);
        const path = parentValue ? parentValue + "/" + name : name;
        pathByID.set(id, path);
        return path;
      }
      state.folders = folderRecords.map(function (record) {
        const id = String(fieldValue(record, "id") || "");
        return { record: record, path: folderPath(id), uuid: id };
      }).filter(function (folder) { return Boolean(folder.path); })
        .sort(function (a, b) { return a.path.localeCompare(b.path, undefined, { sensitivity: "base" }); });
      state.notes = noteRecords.map(function (record) {
        const note = toNote(record);
        const folderID = String(fieldValue(record, "folderID") || "");
        note.folderPath = folderPath(folderID);
        note.path = (note.folderPath ? note.folderPath + "/" : "") + cleanFilenameStem(note.title) + ".md";
        return note;
      });
      refreshLexicalIndex(changedNoteID);
      arborsBeta?.libraryChanged();
      return;
    }
    const noteRecords = [];
    const folderRecords = [];
    for (const record of state.records.values()) {
      if (record.recordType === "ArborNote" && !noteMetadata.isPermanentlyDeletedNote(record)) noteRecords.push(record);
      if (record.recordType === "ArborFolder") folderRecords.push(record);
    }
    state.notes = noteRecords.map(toNote);
    const byPath = new Map();
    folderRecords.forEach(function (record) {
      const path = folderPathFromRecord(record);
      if (path) byPath.set(path, { record: record, path: path, uuid: fieldValue(record, "folderUUID") || "" });
    });
    state.notes.forEach(function (note) {
      const directory = relativeFolder(note.path);
      if (!directory) return;
      const parts = directory.split("/");
      parts.forEach(function (_, index) {
        const path = parts.slice(0, index + 1).join("/");
        if (!byPath.has(path)) byPath.set(path, { record: null, path: path, uuid: "" });
      });
    });
    state.folders = Array.from(byPath.values()).sort(function (a, b) {
      return a.path.localeCompare(b.path, undefined, { sensitivity: "base" });
    });
    refreshLexicalIndex(changedNoteID);
    arborsBeta?.libraryChanged();
  }

  const noteListDateFormats = {
    time: new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }),
    weekday: new Intl.DateTimeFormat(undefined, { weekday: "long" }),
    date: new Intl.DateTimeFormat(undefined, { month: "numeric", day: "numeric", year: "2-digit" })
  };

  function formatDate(date) {
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const days = Math.round((startToday.getTime() - startDate.getTime()) / 86400000);
    if (days === 0) return noteListDateFormats.time.format(date).replace(/\s/g, "");
    if (days > 0 && days < 7) return noteListDateFormats.weekday.format(date);
    return noteListDateFormats.date.format(date);
  }

  function editorDate(date) {
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date) + " at " +
      new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date).replace(/\s/g, "");
  }

  function renderNoteDate(note) {
    const element = $("modified-at");
    element.innerHTML = '<span class="editor-date-modified"></span><span class="editor-date-created"></span><span id="editor-sync-status" class="editor-sync-status" hidden></span>';
    element.querySelector(".editor-date-modified").textContent = editorDate(note.modifiedAt);
    element.querySelector(".editor-date-created").textContent = "Created on: " + editorDate(note.createdAt);
    element.setAttribute("aria-label", "Modified " + editorDate(note.modifiedAt) + ". Created on " + editorDate(note.createdAt) + ". Hover or focus to show the creation date.");
    renderEditorSyncStatus();
  }

  function renderEditorSyncStatus() {
    const label = $("editor-sync-status");
    const name = state.selectedRecordName;
    if (!label) return;
    const review = state.recoveredEditNames.has(name);
    const waiting = name && (!state.database || browserOffline() || state.saveProblemRecordName === name);
    const localCopy = !state.demo && (review || waiting) &&
      state.saveProblemMessage !== LOCAL_EDIT_SAVE_FAILURE && draftFor(name);
    label.hidden = !localCopy;
    label.textContent = localCopy ? (review ? "Edit on this browser" : "On this browser · Waiting for iCloud") : "";
  }

  function folderIcon() {
    const icon = document.createElement("span");
    icon.className = "folder-glyph";
    icon.setAttribute("aria-hidden", "true");
    return icon;
  }

  function focusFolderRow(row, fromKeyboard) {
    if (!row?.isConnected) return;
    if (row.classList.contains("folder-row")) row.classList.toggle("is-pointer-focus", !fromKeyboard);
    row.focus({ preventScroll: true });
  }

  function folderRowAt(path) {
    return $("folder-tree").querySelector('.folder-row[data-folder-path="' + CSS.escape(path) + '"]');
  }

  function clearFolderDropTarget() {
    $("folder-tree").querySelector(".is-drop-target")?.classList.remove("is-drop-target");
  }

  function renderFolderTree() {
    const nav = $("folder-tree");
    nav.replaceChildren();
    const selectedExists = state.selectedFolder === "" || state.folders.some(function (folder) { return folder.path === state.selectedFolder; });
    if (!selectedExists) state.selectedFolder = "";

    state.folders.forEach(function (folder) {
      const depth = folder.path.split("/").length - 1;
      const label = folder.path.split("/").pop();
      const row = document.createElement("button");
      row.type = "button";
      row.className = "folder-row" + (state.selectedFolder === folder.path ? " is-selected is-active" : "");
      row.style.paddingLeft = String(9 + depth * 15) + "px";
      row.dataset.folderPath = folder.path;
      row.setAttribute("aria-label", "Open folder " + folder.path);
      row.title = label;
      row.setAttribute("aria-haspopup", "menu");
      row.setAttribute("aria-controls", "folder-context-menu");
      if (state.selectedFolder === folder.path) row.setAttribute("aria-current", "page");
      row.appendChild(folderIcon());
      const name = document.createElement("span");
      name.className = "folder-row-label";
      name.textContent = label;
      row.appendChild(name);

      const count = state.notes.filter(function (note) {
        return !isArchived(note.record) && (note.folderPath === folder.path || note.folderPath.indexOf(folder.path + "/") === 0);
      }).length;
      const countElement = document.createElement("span");
      countElement.className = "folder-row-count";
      countElement.textContent = count;
      row.appendChild(countElement);

      row.addEventListener("click", function () {
        state.noteSelectionNavigationRevision += 1;
        flushSave().finally(function () {
          state.showingArchive = false;
          state.showingUnfiled = false;
          state.selectedFolder = folder.path;
          if (!state.preferences.tabsEnabled) {
            state.selectedRecordName = null;
            selectNote(null);
          }
          renderAll();
          closeMobileNavigation();
        });
      });
      row.addEventListener("contextmenu", function (event) {
        event.preventDefault();
        event.stopPropagation();
        openFolderContextMenu(folder.path, event.clientX, event.clientY, row);
      });
      row.addEventListener("blur", function () { row.classList.remove("is-pointer-focus"); });
      row.addEventListener("keydown", function (event) {
        row.classList.remove("is-pointer-focus");
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        event.preventDefault();
        const rect = row.getBoundingClientRect();
        openFolderContextMenu(folder.path, rect.left + 16, rect.bottom - 8, row, true);
      });
      row.addEventListener("dragover", function (event) {
        if (!Array.from(event.dataTransfer?.types || []).includes("text/arbor-note")) return;
        event.preventDefault();
        if (!row.classList.contains("is-drop-target")) clearFolderDropTarget();
        row.classList.add("is-drop-target");
      });
      row.addEventListener("dragleave", function () { row.classList.remove("is-drop-target"); });
      row.addEventListener("drop", function (event) {
        event.preventDefault();
        row.classList.remove("is-drop-target");
        const recordName = event.dataTransfer.getData("text/arbor-note");
        if (recordName) moveNote(recordName, folder.path);
      });
      nav.appendChild(row);
    });
  }

  function noteVisible(note) {
    if (state.pendingArchiveIDs.has(note.recordName)) return false;
    if (state.pendingNewNoteRecords.has(note.recordName) && note.title === "Untitled" && !String(note.editorBody || "")) return false;
    if (state.showingArchive !== isArchived(note.record)) return false;
    if (state.showingArchive) return true;
    if (state.showingUnfiled) return !note.folderPath;
    if (state.selectedFolder && !(note.folderPath === state.selectedFolder || note.folderPath.indexOf(state.selectedFolder + "/") === 0)) return false;
    return true;
  }

  function bindNoteCardMenu(card, recordName) {
    let touch = null;
    let suppressTouchClick = false;
    function cancelPress() {
      if (touch) window.clearTimeout(touch.timer);
      touch = null;
    }
    function openAt(x, y) {
      state.listCursor = recordName;
      applyListCursor();
      openNoteContextMenu(recordName, x, y, card);
    }
    card.addEventListener("pointerdown", function (event) {
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      cancelPress();
      suppressTouchClick = false;
      touch = { x: event.clientX, y: event.clientY, timer: window.setTimeout(function () {
        if (!card.isConnected || !touch) return;
        suppressTouchClick = true;
        openAt(touch.x, touch.y);
      }, 500) };
    });
    card.addEventListener("pointermove", function (event) {
      if (touch && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 8) cancelPress();
    });
    card.addEventListener("pointercancel", cancelPress);
    card.addEventListener("pointerup", cancelPress);
    card.addEventListener("click", function (event) {
      if (!suppressTouchClick || event.detail === 0) return;
      suppressTouchClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    card.addEventListener("contextmenu", function (event) {
      event.preventDefault();
      if (suppressTouchClick && (touch || event.pointerType === "touch")) return;
      if (touch || event.pointerType === "touch") suppressTouchClick = true;
      cancelPress();
      openAt(event.clientX, event.clientY);
    });
    card.addEventListener("keydown", function (event) {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      event.preventDefault();
      const rect = card.getBoundingClientRect();
      openAt(rect.left + 16, rect.bottom - 8);
    });
  }

  function renderNoteCard(note) {
    const card = document.createElement("button");
    const cursor = note.recordName === state.listCursor;
    card.type = "button";
    card.id = "note-row-" + String(note.recordName).replace(/[^A-Za-z0-9_-]/g, "");
    card.className = "note-card note-row" + (note.recordName === state.selectedRecordName ? " is-selected" : "") + (cursor ? " is-cursor" : "") + (state.noteSelectionSelectedIDs.has(note.recordName) ? " is-batch-selected" : "");
    card.draggable = true;
    card.dataset.recordName = note.recordName;
    card.tabIndex = cursor ? 0 : -1;
    card.setAttribute("role", "option");
    card.setAttribute("aria-selected", state.noteSelectionSelectedIDs.has(note.recordName) ? "true" : (cursor ? "true" : "false"));
    card.setAttribute("aria-haspopup", "menu");
    card.setAttribute("aria-controls", "note-context-menu");
    card.addEventListener("dragstart", function (event) {
      card.classList.add("is-dragging");
      event.dataTransfer.setData("text/arbor-note", note.recordName);
      event.dataTransfer.effectAllowed = "move";
    });
    card.addEventListener("dragend", function () {
      card.classList.remove("is-dragging");
      clearFolderDropTarget();
    });
    card.addEventListener("click", function (event) {
      if (note.rich) { openNote(note.recordName); return; }
      if (noteSelection.snapshot().active) {
        if (state.noteSelectionBusy) return;
        state.listCursor = note.recordName;
        noteSelection.toggle(note.recordName, event.shiftKey);
        renderNoteSelectionControls(orderedVisibleNotes());
        applyListCursor();
      } else if (event.shiftKey) {
        enterNoteSelection(state.listCursor, note.recordName);
      } else if (event.metaKey || (event.ctrlKey && !shortcutPlatformIsApple())) {
        enterNoteSelection(note.recordName);
      } else {
        openNote(note.recordName);
      }
    });
    if (note.rich && (config.adaptiveFilingEnabled !== true || note.shared !== false)) {
      card.draggable = false;
      card.removeAttribute("aria-haspopup");
      card.removeAttribute("aria-controls");
    } else bindNoteCardMenu(card, note.recordName);

    const title = document.createElement("span");
    title.className = "note-card-title note-row-title";
    const preview = document.createElement("span");
    preview.className = "note-card-preview";
    const date = document.createElement("span");
    date.className = "note-row-date";
    const excerpt = document.createElement("span");
    excerpt.className = "note-row-excerpt";
    preview.append(date, " ", excerpt);
    card.append(title, preview);
    return card;
  }

  function updateNoteCard(card, note, dateField) {
    const title = card.querySelector(".note-row-title");
    if (title.textContent !== note.title) title.textContent = note.title;
    renderNotePreview(card.querySelector(".note-row-excerpt"), note);
    const date = card.querySelector(".note-row-date");
    const dateText = formatDate(note[dateField]);
    if (date.textContent !== dateText) date.textContent = dateText;

    if (card.dataset.folderPath !== note.folderPath) {
      card.dataset.folderPath = note.folderPath;
      card.querySelector(".note-row-folder")?.remove();
      if (note.folderPath) {
        const folder = document.createElement("span");
        folder.className = "note-card-folder note-row-folder";
        folder.innerHTML = '<svg viewBox="0 0 14 11" aria-hidden="true"><path d="M2 10h10a1 1 0 0 0 1-1V3.7a1 1 0 0 0-1-1H8L6.4 1.2a1 1 0 0 0-.7-.2H2a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1Z"/></svg>';
        const label = document.createElement("span");
        label.className = "note-row-folder-name";
        label.textContent = note.folderPath.split("/").pop();
        folder.appendChild(label);
        card.appendChild(folder);
      }
    }

    const star = card.querySelector(".card-star");
    if (!note.starred) star?.remove();
    else if (!star) {
      const indicator = document.createElement("span");
      indicator.className = "card-star";
      indicator.textContent = "★";
      indicator.setAttribute("aria-label", "Starred");
      card.appendChild(indicator);
    }
  }

  function orderedVisibleNotes() {
    const notes = richLibrary?.current() && !noteSelection.snapshot().active
      ? state.notes.concat(Array.from(richLibrary.notes.values())) : state.notes;
    return noteSorting.sortNotes(notes.filter(noteVisible), state.preferences.noteSortOrder);
  }

  function currentNoteSelectionScope(visible) {
    const archive = Boolean(state.showingArchive);
    const folder = archive ? "" : state.selectedFolder;
    const owner = state.demo ? "sample-preview" : String(state.connectionUserID || "signed-out");
    const label = archive ? "Archive" : state.showingUnfiled ? "Unfiled" : (folder ? "folder " + folder : "All Notes");
    return {
      key: owner + "\u001f" + String(state.accountSession) + "\u001f" + "library\u001f" + (archive ? "archive" : state.showingUnfiled ? "unfiled" : "notes") + "\u001f" + folder,
      label: label,
      ids: (visible || orderedVisibleNotes()).filter(note => !note.rich).map(function (note) { return note.recordName; })
    };
  }

  function renderNoteSelectionControls(visible) {
    const scope = currentNoteSelectionScope(visible);
    const before = noteSelection.snapshot();
    const scopeChanged = before.active && before.scopeKey !== scope.key;
    if (!state.noteSelectionBusy || scopeChanged) noteSelection.reconcile(scope);
    if (scopeChanged && state.actionMenuSelection) closeNoteActions(false);
    const selection = noteSelection.snapshot();
    state.noteSelectionSelectedIDs = new Set(selection.selectedIds);
    const list = $("note-list");
    if (selection.active) list.setAttribute("aria-multiselectable", "true");
    else {
      list.removeAttribute("aria-multiselectable");
      state.noteSelectionResult = "";
    }
    renderNoteSelectionResult();
  }

  function renderNoteSelectionResult() {
    $("note-selection-result").textContent = state.noteSelectionResult;
  }

  function syncListCursor(visible) {
    const notes = visible || orderedVisibleNotes();
    const valid = notes.some(function (note) { return note.recordName === state.listCursor; });
    if (valid) return;
    const selected = notes.find(function (note) { return note.recordName === state.selectedRecordName; });
    state.listCursor = selected ? selected.recordName : (notes[0] ? notes[0].recordName : null);
  }

  function applyListCursor() {
    const list = $("note-list");
    if (!list) return;
    let active = null;
    const selecting = list.getAttribute("aria-multiselectable") === "true";
    list.querySelectorAll(".note-card").forEach(function (card) {
      const on = card.dataset.recordName === state.listCursor;
      const batchSelected = state.noteSelectionSelectedIDs.has(card.dataset.recordName);
      card.tabIndex = on ? 0 : -1;
      card.classList.toggle("is-cursor", on);
      card.classList.toggle("is-selected", card.dataset.recordName === (activeRichNote ? "rich-note-" + activeRichNote.id : state.selectedRecordName));
      card.classList.toggle("is-batch-selected", batchSelected);
      card.setAttribute("aria-selected", selecting
        ? (batchSelected ? "true" : "false")
        : (on ? "true" : "false"));
      if (on) active = card;
    });
    if (active) list.setAttribute("aria-activedescendant", active.id);
    else list.removeAttribute("aria-activedescendant");
    return active;
  }

  function moveListCursor(delta) {
    const notes = orderedVisibleNotes();
    if (!notes.length) return;
    const hadCursor = notes.some(function (note) { return note.recordName === state.listCursor; });
    syncListCursor(notes);
    let index = notes.findIndex(function (note) { return note.recordName === state.listCursor; });
    if (index < 0) index = 0;
    else if (hadCursor) index = Math.max(0, Math.min(notes.length - 1, index + delta));
    state.listCursor = notes[index].recordName;
    const active = applyListCursor();
    if (!active) return;
    active.focus();
    active.scrollIntoView({ block: "nearest" });
  }

  function renderNotes() {
    refreshProposals();
    renderOpenNoteTabs();
    const list = $("note-list");
    const visible = orderedVisibleNotes();
    const dateField = noteSorting.dateFieldFor(state.preferences.noteSortOrder);
    const dateGroup = noteSorting.createDateGrouper(new Date(), state.preferences.weekStart);
    const signature = state.preferences.noteSortOrder + "|" + visible.map(function (note) {
      return (dateField ? dateGroup(note[dateField]) : "Titles") + ":" + note.recordName;
    }).join("\u001f");
    const previousSignature = list.dataset.motionSignature;
    const skipTransition = state.skipNextListTransition;
    state.skipNextListTransition = false;
    const generation = ++noteListTransitionGeneration;
    const root = document.documentElement;
    const render = function () {
      if (generation === noteListTransitionGeneration) renderNoteList(list, visible, signature, dateGroup);
    };
    if (previousSignature === undefined || previousSignature === signature || skipTransition || typeof document.startViewTransition !== "function") {
      activeNoteListTransition?.skipTransition();
      root.classList.remove("is-note-list-transitioning");
      render();
      return;
    }

    root.classList.add("is-note-list-transitioning");
    let transition;
    try {
      transition = document.startViewTransition(render);
    } catch (_) {
      if (generation === noteListTransitionGeneration) root.classList.remove("is-note-list-transitioning");
      render();
      return;
    }
    activeNoteListTransition = transition;
    transition.ready.catch(function () {});
    const finish = function () {
      if (activeNoteListTransition === transition) activeNoteListTransition = null;
      if (generation === noteListTransitionGeneration) root.classList.remove("is-note-list-transitioning");
    };
    transition.finished.then(finish, finish);
  }

  function renderNoteList(list, visible, signature, dateGroup) {
    const existingCards = new Map(Array.from(list.querySelectorAll(".note-card"), card => [card.dataset.recordName, card]));
    const visibleNames = new Set(visible.map(note => note.recordName));
    for (const [name, card] of existingCards) {
      if (!visibleNames.has(name)) {
        state.previewObserver?.unobserve(card);
        state.previewVisibleNames.delete(name);
      }
    }
    list.dataset.motionSignature = signature;
    if (state.loadingRecords) list.setAttribute("aria-busy", "true");
    else list.removeAttribute("aria-busy");
    syncListCursor(visible);
    renderNoteSelectionControls(visible);
    const count = $("note-count");
    if (state.loadingRecords && state.notes.length === 0) {
      count.textContent = "…";
      count.setAttribute("aria-label", "Loading notes");
    } else {
      count.textContent = String(visible.length);
      count.removeAttribute("aria-label");
    }
    $("list-heading").textContent = state.showingArchive ? "Archive" : state.showingUnfiled ? "Unfiled" : (state.selectedFolder ? state.selectedFolder.split("/").pop() : "All Notes");
    if (!visible.length) {
      list.replaceChildren();
      list.removeAttribute("aria-activedescendant");
      if (noteSelectionOperation?.optimisticArchive) {
        setListMessage("", false, false);
        return;
      }
      const dateField = noteSorting.dateFieldFor(state.preferences.noteSortOrder);
      if (state.loadingRecords && state.notes.length === 0) {
        renderNoteSkeleton(list, dateField);
        setListMessage(state.libraryLoadSlowMessage || "Loading notes…", true, false, false, !state.libraryLoadSlow);
        return;
      }
      if (state.loadingRecords && state.libraryLoadSlow) {
        setListMessage(state.libraryLoadSlowMessage || "Still checking iCloud for notes in this view. Arbor will update the list when they arrive.", true, false, false);
        return;
      }
      if (state.loadRecordsErrorMessage) {
        setListMessage(state.loadRecordsErrorMessage, true, true, true);
        return;
      }
      const message = state.showingArchive ? "Archive is empty." : state.showingUnfiled ? "No unfiled notes." : (state.query ? "No notes match that search." : (state.selectedFolder ? "This folder is empty. Create a note or drag one here." : (state.nativeSchema ? (state.nativeZoneExists ? "This iCloud account has no notes in Arbor yet." : "No synced Arbor notes were found in this iCloud account yet. Open Arbor on an Apple device and allow its notes to finish syncing, then reload here.") : "No notes yet. Create a note to get started.")));
      setListMessage(message, true, false);
      return;
    }
    if (state.loadRecordsErrorMessage) setListMessage(state.loadRecordsErrorMessage, true, true, true);
    else if (state.loadingRecords && state.libraryLoadSlow) {
      setListMessage(state.libraryLoadSlowMessage || "Your loaded notes remain available while Arbor checks iCloud for updates.", true, false, false);
    } else setListMessage("", false, false);
    const dateField = noteSorting.dateFieldFor(state.preferences.noteSortOrder);
    const displayDateField = noteSorting.displayDateFieldFor(state.preferences.noteSortOrder);
    const newCards = [];
    const groups = new Map();
    for (const note of visible) {
      let card = existingCards.get(note.recordName);
      if (!card) {
        card = renderNoteCard(note);
        newCards.push({ card, note });
      }
      updateNoteCard(card, note, displayDateField);
      const label = dateField ? dateGroup(note[dateField]) : "";
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(card);
    }

    if (!dateField) reconcileNoteChildren(list, groups.get(""));
    else {
      const existingGroups = new Map(Array.from(list.children, section => [section.dataset.dateGroup, section]));
      const sections = [];
      for (const [label, cards] of groups) {
        let section = existingGroups.get(label);
        if (!section) {
          section = document.createElement("section");
          section.className = "date-group";
          section.dataset.dateGroup = label;
          section.setAttribute("role", "group");
          const heading = document.createElement("h2");
          heading.className = "date-group-title note-group-title";
          heading.id = "note-group-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          heading.textContent = label;
          heading.setAttribute("aria-hidden", "true");
          section.setAttribute("aria-labelledby", heading.id);
          section.appendChild(heading);
        }
        reconcileNoteChildren(section, [section.firstElementChild, ...cards]);
        sections.push(section);
      }
      reconcileNoteChildren(list, sections);
    }
    for (const { card, note } of newCards) observeNativePreview(card, note);
    applyListCursor();
    enqueueVisiblePreviews();
  }

  function reconcileNoteChildren(parent, children) {
    const keep = new Set(children);
    for (const child of Array.from(parent.children)) {
      if (!keep.has(child)) child.remove();
    }
    let cursor = parent.firstElementChild;
    for (const child of children) {
      if (child === cursor) cursor = cursor.nextElementSibling;
      else parent.insertBefore(child, cursor);
    }
  }

  function renderNoteSkeleton(list, dateField) {
    const section = dateField ? document.createElement("section") : null;
    const target = section || list;
    if (section) {
      section.className = "date-group note-skeleton-group";
      section.setAttribute("role", "presentation");
      section.setAttribute("aria-hidden", "true");
      const heading = document.createElement("h2");
      heading.className = "date-group-title note-group-title note-skeleton-heading";
      const bar = document.createElement("span");
      bar.className = "note-skeleton-bar note-skeleton-heading-bar";
      heading.appendChild(bar);
      section.appendChild(heading);
    }

    function addBar(parent, className, width) {
      const bar = document.createElement("span");
      bar.className = "note-skeleton-bar " + className;
      bar.style.width = width;
      parent.appendChild(bar);
    }

    ["56%", "70%", "48%", "62%"].forEach(function (titleWidth, index) {
      const row = document.createElement("div");
      row.className = "note-card note-row note-skeleton-row";
      row.setAttribute("role", "presentation");
      row.setAttribute("aria-hidden", "true");
      const title = document.createElement("span");
      title.className = "note-card-title note-row-title note-skeleton-title";
      addBar(title, "note-skeleton-title-bar", titleWidth);
      row.appendChild(title);
      const preview = document.createElement("span");
      preview.className = "note-card-preview note-skeleton-preview";
      addBar(preview, "note-skeleton-preview-bar", index % 2 ? "72%" : "88%");
      row.appendChild(preview);
      const folder = document.createElement("span");
      folder.className = "note-skeleton-folder";
      addBar(folder, "note-skeleton-folder-bar", "48px");
      row.appendChild(folder);
      target.appendChild(row);
    });
    if (section) list.appendChild(section);
  }

  function renderOpenNoteTabs() {
    const strip = $("note-tab-strip");
    if (!strip) return;
    let historyControls = strip.querySelector(".note-history-controls");
    if (!historyControls) {
      historyControls = document.createElement("div");
      historyControls.className = "note-history-controls";
      historyControls.setAttribute("role", "group");
      historyControls.setAttribute("aria-label", "Note history");
      const back = document.createElement("button");
      back.type = "button";
      back.className = "note-history-button";
      back.id = "note-history-back";
      back.setAttribute("aria-label", "Back to previous note");
      back.title = "Back to previous note";
      back.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5"></path></svg>';
      back.addEventListener("click", function () { navigateNoteHistory(-1); });
      const forward = document.createElement("button");
      forward.type = "button";
      forward.className = "note-history-button";
      forward.id = "note-history-forward";
      forward.setAttribute("aria-label", "Forward to next note");
      forward.title = "Forward to next note";
      forward.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7.5 4.5 5.5 5.5-5.5 5.5"></path></svg>';
      forward.addEventListener("click", function () { navigateNoteHistory(1); });
      historyControls.append(back, forward);
    }
    let track = strip.querySelector(".note-tab-track");
    if (!track) {
      track = document.createElement("div");
      track.className = "note-tab-track";
    }
    let tabList = track.querySelector(".note-tab-list");
    if (!tabList) {
      tabList = document.createElement("div");
      tabList.className = "note-tab-list";
      tabList.setAttribute("role", "tablist");
      tabList.setAttribute("aria-label", "Open notes");
    }
    let highlight = tabList.querySelector(".note-tab-highlight");
    if (!highlight) {
      highlight = document.createElement("span");
      highlight.className = "note-tab-highlight";
      highlight.setAttribute("aria-hidden", "true");
    }

    let newButton = track.querySelector(".note-tab-new");
    if (!newButton) {
      newButton = document.createElement("button");
      newButton.type = "button";
      newButton.className = "note-tab-new";
      newButton.id = "tab-new-note-button";
      newButton.setAttribute("aria-label", "New note");
      newButton.title = "New note";
      newButton.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v14M3 10h14"></path></svg>';
      newButton.addEventListener("click", createPendingBlankNote);
    }
    newButton.hidden = state.showingArchive || !state.preferences.tabsEnabled;
    if (!historyControls.parentNode) strip.appendChild(historyControls);
    if (!track.parentNode) strip.appendChild(track);
    if (!tabList.parentNode) track.appendChild(tabList);
    if (!newButton.parentNode) track.appendChild(newButton);
    $("note-history-back").disabled = state.noteHistory.index <= 0;
    $("note-history-forward").disabled = state.noteHistory.index < 0 || state.noteHistory.index >= state.noteHistory.recordNames.length - 1;
    track.hidden = !state.preferences.tabsEnabled;
    strip.hidden = !state.selectedRecordName && !state.preferences.tabsEnabled;
    const listNewNoteButton = $("new-note-button");
    if (listNewNoteButton) listNewNoteButton.hidden = state.showingArchive || state.preferences.tabsEnabled;

    if (!track.dataset.highlightEvents) {
      track.dataset.highlightEvents = "true";
      track.addEventListener("pointerover", function (event) {
        const group = event.target.closest(".note-tab-group");
        if (group && !group.contains(event.relatedTarget)) moveNoteTabHighlight(track, group);
      });
      track.addEventListener("pointerleave", function () {
        moveNoteTabHighlight(track, track.querySelector(".note-tab-group:focus-within") || track.querySelector(".note-tab-group.is-active"));
      });
      track.addEventListener("focusin", function (event) {
        const group = event.target.closest(".note-tab-group");
        if (group) moveNoteTabHighlight(track, group);
      });
      track.addEventListener("focusout", function () {
        window.requestAnimationFrame(function () {
          moveNoteTabHighlight(track, track.querySelector(".note-tab-group:focus-within") || track.querySelector(".note-tab-group:hover") || track.querySelector(".note-tab-group.is-active"));
        });
      });
    }

    const notesByName = new Map(richLibrary?.current() ? richLibrary.notes : []);
    for (const note of state.notes) notesByName.set(note.recordName, note);
    const openNotes = state.openNoteTabs.map(function (recordName) { return invitedNoteTabs.get(recordName) || notesByName.get(recordName); }).filter(Boolean);
    const notePage = $("note-page");
    const notePane = $("note-pane");
    if (notePage) notePage.removeAttribute("aria-labelledby");
    if (!state.preferences.tabsEnabled) {
      if (notePane) notePane.classList.remove("has-open-tabs");
      reconcileNoteChildren(tabList, [highlight]);
      return;
    }
    if (notePane) notePane.classList.add("has-open-tabs");
    const existingGroups = new Map(Array.from(tabList.querySelectorAll(".note-tab-group"), group => [group.firstElementChild.dataset.recordName, group]));
    const groups = [highlight];
    openNotes.forEach(function (note, index) {
      let group = existingGroups.get(note.recordName);
      if (!group) {
        group = document.createElement("div");
        group.className = "note-tab-group";
        group.setAttribute("role", "presentation");
        const tab = document.createElement("button");
        tab.type = "button";
        tab.className = "note-tab";
        tab.dataset.recordName = note.recordName;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", "note-page");
        const title = document.createElement("span");
        title.className = "note-tab-title";
        tab.appendChild(title);
        tab.addEventListener("click", function () { openNote(note.recordName, { tabIntent: "activate" }); });
        tab.addEventListener("auxclick", function (event) {
          if (event.button !== 1) return;
          event.preventDefault();
          closeNoteTab(note.recordName).then(function (nextName) {
            const focusName = nextName || state.selectedRecordName;
            const nextTab = Array.from(strip.querySelectorAll('[role="tab"]')).find(function (item) { return item.dataset.recordName === focusName; });
            if (nextTab) nextTab.focus();
          });
        });
        tab.addEventListener("keydown", function (event) {
          const tabs = Array.from(strip.querySelectorAll('[role="tab"]'));
          const currentIndex = tabs.indexOf(tab);
          let nextIndex = currentIndex;
          if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
          else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
          else if (event.key === "Home") nextIndex = 0;
          else if (event.key === "End") nextIndex = tabs.length - 1;
          else return;
          event.preventDefault();
          const nextName = tabs[nextIndex].dataset.recordName;
          openNote(nextName, { tabIntent: "activate" }).then(function () {
            const nextTab = Array.from(strip.querySelectorAll('[role="tab"]')).find(function (item) { return item.dataset.recordName === nextName; });
            if (nextTab) nextTab.focus();
          });
        });
        const close = document.createElement("button");
        close.type = "button";
        close.className = "note-tab-close";
        close.dataset.recordName = note.recordName;
        close.title = "Close tab";
        close.textContent = "×";
        close.addEventListener("click", function () {
          closeNoteTab(note.recordName).then(function (nextName) {
            if (!nextName) return;
            const nextTab = Array.from(strip.querySelectorAll('[role="tab"]')).find(function (item) { return item.dataset.recordName === nextName; });
            if (nextTab) nextTab.focus();
          });
        });
        group.append(tab, close);
      }
      const tab = group.firstElementChild;
      const active = note.recordName === (activeRichNote ? "rich-note-" + activeRichNote.id : state.selectedRecordName);
      tab.id = "note-tab-" + index;
      group.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      const title = note.title || "Untitled";
      if (tab.firstElementChild.textContent !== title) tab.firstElementChild.textContent = title;
      group.lastElementChild.setAttribute("aria-label", "Close note tab: " + title);
      groups.push(group);
      if (notePage && active) notePage.setAttribute("aria-labelledby", tab.id);
    });
    reconcileNoteChildren(tabList, groups);
    track.classList.toggle("is-overflowing", track.scrollWidth > track.clientWidth + 1);
    const emphasis = track.querySelector(".note-tab-group:focus-within") || track.querySelector(".note-tab-group:hover") || track.querySelector(".note-tab-group.is-active");
    moveNoteTabHighlight(track, emphasis);
  }

  function moveNoteTabHighlight(track, group) {
    const highlight = track && track.querySelector(".note-tab-highlight");
    if (!highlight || !group) return;
    highlight.style.width = group.offsetWidth + "px";
    highlight.style.setProperty("--note-tab-highlight-x", group.offsetLeft + "px");
  }

  function restoreOpenTabsForLoadedNotes() {
    const notesByName = new Map(richLibrary?.current() ? richLibrary.notes : []);
    for (const note of state.notes) notesByName.set(note.recordName, note);
    const historyName = state.noteHistory.recordNames[state.noteHistory.index] || "";
    const preferredName = state.preferences.tabsEnabled
      ? (state.activeNoteTabName || state.openNoteTabs[state.openNoteTabs.length - 1] || historyName)
      : historyName;
    const hiddenTarget = window.ArborNoteHistory.shouldSuppressRestoredSelection(
      Array.from(notesByName.values(), note => ({ recordName: note.recordName, archived: isArchived(note.record) })),
      preferredName,
      state.restoreHiddenNoteName
    );
    state.openNoteTabs = state.openNoteTabs.filter(function (recordName, index, list) {
      const note = notesByName.get(recordName);
      return (invitedNoteTabs.has(recordName) || (note && !isArchived(note.record))) && list.indexOf(recordName) === index;
    });
    if (!state.preferences.tabsEnabled) {
      state.openNoteTabs = [];
      state.activeNoteTabName = "";
      persistOpenNoteTabs();
      const historyNote = notesByName.get(historyName);
      if (historyNote && isArchived(historyNote.record)) state.restoreHiddenNoteName = historyName;
      return { note: null, hidden: hiddenTarget };
    }
    if (hiddenTarget) {
      state.restoreHiddenNoteName = preferredName || state.restoreHiddenNoteName;
      state.activeNoteTabName = "";
      persistOpenNoteTabs();
      renderOpenNoteTabs();
      return { note: null, hidden: true };
    }
    state.restoreHiddenNoteName = "";
    let note = notesByName.get(state.activeNoteTabName);
    if (note && isArchived(note.record)) note = null;
    if (!note) note = notesByName.get(state.openNoteTabs[state.openNoteTabs.length - 1]);
    if (note && isArchived(note.record)) note = null;
    if (!note) note = noteSorting.sortNotes(state.notes.filter(function (item) { return !isArchived(item.record); }), state.preferences.noteSortOrder)[0] || null;
    if (note && isArchived(note.record)) note = null;
    if (note) {
      if (!state.openNoteTabs.includes(note.recordName)) state.openNoteTabs.push(note.recordName);
      state.activeNoteTabName = note.recordName;
    } else state.activeNoteTabName = "";
    persistOpenNoteTabs();
    renderOpenNoteTabs();
    return { note: note, hidden: false };
  }

  function renderAll() {
    renderNoteOwnership();
    if (!$("settings-modal").hidden) renderRecoveredEdits();
    scheduleSemanticPreparation();
    syncArborsBetaUI();
    updateArborName();
    renderFolderTree();
    renderNotes();
    applyLayout();
    applyAppearance();
    const emptyStateCopy = $("empty-state-copy");
    if (emptyStateCopy) {
      if (state.loadingRecords && !state.selectedRecordName) {
        emptyStateCopy.textContent = state.libraryLoadSlow
          ? (state.libraryLoadSlowMessage || (state.notes.length ? "Still checking iCloud for updates…" : "Still loading your notes from iCloud…"))
          : (state.notes.length ? "Refreshing your notes…" : "Loading your notes…");
      } else emptyStateCopy.textContent = "Choose a note to read it.";
    }
    const showingAllNotes = !frame.classList.contains("is-arbors-open") && !state.showingArchive && !state.showingUnfiled && state.selectedFolder === "";
    const unfiled = $("unfiled-notes-button");
    unfiled.hidden = config.folderSuggestionsEnabled !== true;
    unfiled.classList.toggle("is-selected", state.showingUnfiled);
    if (state.showingUnfiled) unfiled.setAttribute("aria-current", "page");
    else unfiled.removeAttribute("aria-current");
    $("all-notes-button").classList.toggle("is-selected", showingAllNotes);
    $("all-notes-button").classList.toggle("is-active", showingAllNotes);
    if (showingAllNotes) $("all-notes-button").setAttribute("aria-current", "page");
    else $("all-notes-button").removeAttribute("aria-current");
    $("archive-notes-button").classList.toggle("is-selected", state.showingArchive);
    $("archive-notes-button").classList.toggle("is-active", state.showingArchive);
    if (state.showingArchive) $("archive-notes-button").setAttribute("aria-current", "page");
    else $("archive-notes-button").removeAttribute("aria-current");
    $("new-note-button").hidden = state.showingArchive || state.preferences.tabsEnabled;
    $("empty-new-note-button").hidden = state.showingArchive;
    $("note-actions-button").hidden = !historyNoteId();
    if (!layoutMotionReadyScheduled) {
      layoutMotionReadyScheduled = true;
      window.requestAnimationFrame(function () { frame.classList.add("is-motion-ready"); });
    }
  }

  function persistLayout() {
    try { localStorage.setItem("arbor.web.layout.v1", JSON.stringify(state.layout)); } catch (_) {}
  }

  function updateSidebarBrand(expanded, action) {
    const brand = $("sidebar-brand");
    brand.setAttribute("aria-expanded", String(expanded));
    brand.setAttribute("aria-label", action + " (Arbor logo)");
    brand.title = action;
  }

  function applyLayout() {
    frame.style.setProperty("--sidebar-width", state.layout.sidebarWidth + "px");
    frame.style.setProperty("--list-width", state.layout.listWidth + "px");
    $("sidebar-resizer").setAttribute("aria-valuenow", String(state.layout.sidebarWidth));
    $("list-resizer").setAttribute("aria-valuenow", String(state.layout.listWidth));
    const collapsed = Boolean(state.layout.sidebarCollapsed) && !overlayNavigation.matches;
    frame.classList.toggle("is-sidebar-collapsed", collapsed);
    const resizer = $("sidebar-resizer");
    if (resizer) resizer.inert = collapsed;
    const action = collapsed ? "Expand navigation" : "Collapse navigation";
    const toggle = $("collapse-sidebar-button");
    // The logo is the interactive target where both icons share one slot.
    toggle.inert = collapsed;
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.setAttribute("aria-label", action);
    toggle.title = action;
    if (!overlayNavigation.matches) updateSidebarBrand(!collapsed, action);
  }

  function appearanceTheme() {
    return state.appearance.theme === "light" || state.appearance.theme === "dark" ? state.appearance.theme : "system";
  }

  function appearanceIsDark(theme) {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  function applyThemeColor(theme) {
    const lightMeta = document.getElementById("theme-color-light");
    const darkMeta = document.getElementById("theme-color-dark");
    if (!lightMeta || !darkMeta) return;
    if (theme === "system") {
      lightMeta.setAttribute("content", "#ececec");
      lightMeta.setAttribute("media", "(prefers-color-scheme: light)");
      darkMeta.setAttribute("content", "#141414");
      darkMeta.setAttribute("media", "(prefers-color-scheme: dark)");
      return;
    }
    const color = appearanceIsDark(theme) ? "#141414" : "#ececec";
    lightMeta.setAttribute("content", color);
    darkMeta.setAttribute("content", color);
    lightMeta.removeAttribute("media");
    darkMeta.removeAttribute("media");
  }

  function applyAppearance() {
    const theme = appearanceTheme();
    state.appearance.theme = theme;
    const noteSize = state.appearance.bodySize + "px";
    const titleSizeChanged = document.documentElement.dataset.uiScale !== state.appearance.uiScale ||
      document.documentElement.style.getPropertyValue("--note-body-size") !== noteSize;
    document.documentElement.dataset.uiScale = state.appearance.uiScale;
    document.documentElement.dataset.accent = state.appearance.accent;
    setGlassMaterial(state.appearance.glass);
    document.documentElement.style.setProperty("--note-body-width", state.appearance.bodyWidth + "%");
    document.documentElement.style.setProperty("--note-body-size", noteSize);
    applyFontVariables("header", "default", state.appearance.headerFont);
    applyFontVariables("body", "default", state.appearance.bodyFont);
    document.documentElement.dataset.defaultNoteHeaderFont = state.appearance.headerFont;
    document.documentElement.dataset.defaultNoteBodyFont = state.appearance.bodyFont;
    applyNoteFontStyle();
    if (theme === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    applyThemeColor(theme);
    syncSettingsControls();
    if (titleSizeChanged && state.editor) fitTitle();
  }

  function noteFontValue(record, kind) {
    const fieldName = kind === "header" ? "headerFontStyle" : "bodyFontStyle";
    const saved = fieldValue(record, fieldName);
    if (Object.prototype.hasOwnProperty.call(FONT_OPTIONS, saved)) return saved;
    return state.appearance[kind + "Font"] || state.appearance.font || "sans";
  }

  function applyFontVariables(kind, scope, font, target = document.documentElement) {
    const style = target.style;
    const isAveria = Object.hasOwn(AVERIA_FONT_VARIANTS, font);
    const weight = isAveria && font.startsWith("averia-light") ? 300
      : isAveria && font.startsWith("averia-bold") ? 700 : 400;
    style.setProperty("--note-" + kind + "-font-" + scope, FONT_OPTIONS[font] || FONT_OPTIONS.sans);
    if (kind === "body") style.setProperty("--note-body-weight-" + scope, weight);
    style.setProperty("--note-" + kind + "-style-" + scope, isAveria && font.endsWith("-italic") ? "italic" : "normal");
  }

  function applyNoteFontStyle(note) {
    const selected = note || state.notes.find(function (item) { return item.recordName === state.selectedRecordName; });
    const headerFont = noteFontValue(selected && selected.record, "header");
    const bodyFont = noteFontValue(selected && selected.record, "body");
    const root = document.documentElement;
    const headerChanged = root.dataset.noteHeaderFont !== headerFont;
    applyFontVariables("header", "current", headerFont);
    applyFontVariables("body", "current", bodyFont);
    root.dataset.noteHeaderFont = headerFont;
    root.dataset.noteBodyFont = bodyFont;
    renderAboutPanel();
    if (headerChanged && state.editor) fitTitle();
  }

  function boldHeaderFont(font) {
    if (!Object.hasOwn(AVERIA_FONT_VARIANTS, font)) return font;
    return font.endsWith("-italic") ? "averia-bold-italic" : "averia-bold";
  }

  const AVERIA_HEADER_VARIANTS = { "averia-bold": "Bold", "averia-bold-italic": "Bold Italic" };

  function populateWelcomeFontSelect(select, kind) {
    for (const [font, label] of Object.entries(FONT_LABELS)) select.add(new Option(label, font));
    const group = document.createElement("optgroup");
    group.label = "Averia Serif Libre";
    const variants = kind === "header" ? AVERIA_HEADER_VARIANTS : AVERIA_FONT_VARIANTS;
    for (const [font, variant] of Object.entries(variants)) {
      group.append(new Option("Averia Serif Libre · " + variant, font));
    }
    select.append(group);
  }

  function wireFontChoices(group, choices, choose) {
    const buttons = Object.entries(choices).map(function ([font, label]) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.font = font;
      button.setAttribute("role", "radio");
      button.setAttribute("aria-checked", "false");
      button.tabIndex = -1;
      button.textContent = label;
      if (font === "averia" && label === "Averia") button.setAttribute("aria-label", "Averia Serif Libre");
      group.append(button);
      return button;
    });
    group.addEventListener("click", function (event) {
      const button = event.target.closest("button[data-font]");
      if (button && !button.disabled) choose(button.dataset.font);
    });
    group.addEventListener("keydown", function (event) {
      const index = buttons.indexOf(event.target);
      if (index === -1 || event.target.disabled || event.altKey || event.metaKey || event.ctrlKey) return;
      let next;
      if (event.key === "Home") next = 0;
      else if (event.key === "End") next = buttons.length - 1;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + buttons.length) % buttons.length;
      else if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % buttons.length;
      else return;
      event.preventDefault();
      buttons[next].click();
      buttons[next].focus();
    });
  }

  function syncFontChoices(group, font, disabled = false) {
    const buttons = group.querySelectorAll("button[data-font]");
    const selected = Array.from(buttons).find(button => button.dataset.font === font);
    buttons.forEach(function (button) {
      button.setAttribute("aria-checked", String(button === selected));
      button.disabled = disabled;
      button.tabIndex = !disabled && button === (selected || buttons[0]) ? 0 : -1;
    });
  }

  function syncNoteFontChoices(prefix, kind, font, disabled = false) {
    const isAveria = Object.hasOwn(AVERIA_FONT_VARIANTS, font);
    syncFontChoices($(prefix + "-" + kind + "-font"), isAveria ? "averia" : font, disabled);
    const variants = $(prefix + "-" + kind + "-font-variants");
    variants.hidden = !isAveria;
    if (isAveria) syncFontChoices(variants, kind === "header" ? boldHeaderFont(font) : font, disabled);
  }

  function wireNoteFontControls() {
    const families = { ...FONT_LABELS, averia: "Averia" };
    for (const kind of ["header", "body"]) {
      const variants = kind === "header" ? AVERIA_HEADER_VARIANTS : AVERIA_FONT_VARIANTS;
      const startFont = kind === "header" ? "averia-bold" : "averia";
      const saveOverride = font => saveNoteFontValue(kind, font);
      wireFontChoices($("about-" + kind + "-font"), families, font => {
        const note = state.notes.find(item => item.recordName === state.selectedRecordName);
        const current = noteFontValue(note?.record, kind);
        if (font === "averia" && Object.hasOwn(AVERIA_FONT_VARIANTS, current)) return;
        saveOverride(font === "averia" ? startFont : font);
      });
      wireFontChoices($("about-" + kind + "-font-variants"), variants, saveOverride);

      const saveDefault = function (font) {
        const before = capturePreferences();
        state.appearance[kind + "Font"] = font;
        if (kind === "body") state.appearance.font = font;
        persistAppearance();
        queueWebAppearanceSync();
        applyAppearance();
        recordPreferenceChange(before, "Change " + kind + " font", "settings-" + kind + "Font");
      };
      wireFontChoices($("settings-" + kind + "-font"), families, font => {
        if (font === "averia" && Object.hasOwn(AVERIA_FONT_VARIANTS, state.appearance[kind + "Font"])) return;
        saveDefault(font === "averia" ? startFont : font);
      });
      wireFontChoices($("settings-" + kind + "-font-variants"), variants, saveDefault);
    }

    const formatting = $("about-formatting-font");
    wireFontChoices(formatting, { "": "Use note font", ...AVERIA_FONT_VARIANTS }, font => {
      applyInspectorFormatting("font", "Change selected text font", font);
    });
    formatting.addEventListener("pointerdown", rememberInspectorSelection);
  }

  function noteBodyWordCount(note) {
    const body = $("note-body") && state.selectedRecordName === note.recordName
      ? currentEditorBodyMarkdown()
      : String(note.editorBody || "");
    if (typeof Intl.Segmenter === "function") {
      const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
      let count = 0;
      for (const part of segmenter.segment(body)) if (part.isWordLike) count += 1;
      return count;
    }
    return (body.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || []).length;
  }

  function readTimeLabel(wordCount) {
    if (!wordCount) return "0 minutes";
    if (wordCount < 220) return "Less than a minute";
    const minutes = Math.ceil(wordCount / 220);
    return "About " + minutes + (minutes === 1 ? " minute" : " minutes");
  }

  function attachmentMetadata(record) {
    const raw = fieldValue(record, "attachmentsData");
    if (Array.isArray(raw)) return raw.filter(function (item) { return item && typeof item.name === "string"; });
    if (typeof raw !== "string") return [];
    try {
      const field = record.fields?.attachmentsData || record.fields?.CD_attachmentsData;
      const json = field?.type === "BYTES" ? new TextDecoder().decode(Uint8Array.from(atob(raw), ch => ch.charCodeAt(0))) : raw;
      const value = JSON.parse(json);
      return Array.isArray(value) ? value.filter(function (item) { return item && typeof item.name === "string"; }) : [];
    } catch (_) { return null; }
  }

  function renderAboutAttachments(note) {
    const host = $("about-attachments");
    if (sharedPage && sharedNoteDialog?.renderAttachmentIndex(host)) return;
    if (note.rich && richAttachments?.renderIndex(host)) return;
    const attachments = note.rich ? Array.from($("note-body")?.querySelectorAll("[data-attachment-id]") || [],
      node => ({ name: node.textContent })) : attachmentMetadata(note.record);
    host.replaceChildren();
    if (!attachments?.length) {
      const empty = document.createElement("div");
      empty.className = "about-note-empty";
      empty.textContent = attachments ? "No Attachments" : "Attachments unavailable";
      host.appendChild(empty);
      return;
    }
    const list = document.createElement("div");
    list.className = "about-note-attachment-list";
    attachments.forEach(function (attachment) {
      const card = document.createElement("div");
      card.className = "about-note-attachment";
      const preview = document.createElement("div");
      preview.className = "about-note-attachment-icon";
      preview.setAttribute("aria-hidden", "true");
      preview.textContent = String(attachment.name).toLowerCase().endsWith(".pdf") ? "PDF" : "FILE";
      const name = document.createElement("div");
      name.className = "about-note-attachment-name";
      name.title = attachment.name;
      name.textContent = attachment.name;
      card.append(preview, name);
      list.appendChild(card);
    });
    host.appendChild(list);
  }

  function historyNoteId() {
    return activeRichNote ? "rich-note-" + activeRichNote.id : state.selectedRecordName;
  }

  function historyDocument() {
    return activeRichNote ? { format: "arbor.rich-text", title: "", body: activeRichNote.currentBody() } : editorDraftParts();
  }

  function renderAboutHistory(recordName) {
    const host = $("about-history");
    if (!host || $("about-note-panel").getAttribute("aria-hidden") !== "false" || $("about-information").hidden) return;
    const noteId = recordName || historyNoteId();
    loadVisibleNoteVersions(noteId);
    const view = noteVersionView?.noteId === noteId ? noteVersionView : null;
    const rows = view?.entry?.rows || [];
    const expanded = Boolean(view?.expanded);
    const latest = state.editor && historyNoteId() === noteId ? historyDocument() : null;
    const currentId = latest && rows.find(row => sameSyncDocument(latest, row))?.id;
    const render = [noteId, view?.entry, view?.status, view?.loading, state.noteRevisions, currentId, Boolean(latest), expanded];
    if (noteVersionRender?.every((value, index) => value === render[index])) return;
    noteVersionRender = render;

    const focused = host.contains(document.activeElement) ? document.activeElement.dataset.versionId : "";
    host.replaceChildren();
    const legacy = noteRevisionStore ? noteRevisionStore.forNote(state.noteRevisions, noteId) : [];
    const more = $("about-history-more");
    // Some older notes have timestamp-only edits. Include them in the same
    // three-entry preview without offering restore for an edit with no snapshot.
    const history = [...rows, ...legacy.map(row => ({
      kind: "activity", id: row.id, author: noteRevisionStore.revisionAuthorLabel(row), editedAt: row.savedAt
    }))].sort((left, right) => right.editedAt - left.editedAt);
    more.hidden = history.length <= ABOUT_HISTORY_PREVIEW_COUNT;
    more.setAttribute("aria-expanded", String(expanded));
    more.textContent = expanded ? "Show less" : "Show more";
    const list = document.createElement("ol");
    list.className = "about-note-history";
    list.setAttribute("aria-label", "Note history");
    for (const revision of expanded ? history : history.slice(0, ABOUT_HISTORY_PREVIEW_COUNT)) {
      const item = document.createElement("li");
      const activity = revision.kind === "activity";
      const entry = document.createElement(activity ? "div" : "button");
      entry.className = "about-note-version";
      entry.innerHTML = revision.kind === "restore"
        ? '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 8a6.5 6.5 0 1 1 .6 6M4 4v4h4"/></svg>'
        : '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.5 1.5"/></svg>';
      const label = document.createElement("span");
      const author = document.createElement("span");
      author.className = "about-note-history-author";
      author.textContent = revision.author || "";
      const date = new Date(revision.editedAt);
      const time = versionTimeFormat.format(date).replace(/\s/g, "");
      const action = revision.kind === "restore" ? "restored" : "made an edit";
      if (revision.kind === "original") label.textContent = "Earlier version";
      else if (revision.author) label.append(author, document.createTextNode(" " + action + " at " + time));
      else label.textContent = (revision.kind === "restore" ? "Restored" : "Edited") + " at " + time;
      const when = document.createElement("time");
      when.className = "about-note-history-when";
      when.dateTime = date.toISOString();
      when.textContent = versionDateFormat.format(date);
      entry.append(label, when);
      if (!activity) {
        entry.type = "button";
        entry.dataset.versionId = revision.id;
        entry.disabled = !latest || latest.format !== revision.format || sameSyncDocument(latest, revision);
        if (revision.id === currentId) entry.setAttribute("aria-current", "true");
        entry.onclick = () => openNoteVersionConfirmation(noteId, revision);
      }
      item.appendChild(entry);
      list.appendChild(item);
    }
    if (history.length) host.appendChild(list);
    const statusText = view?.status || (view?.entry?.pendingScope && !state.demo ? "Waiting to sync with iCloud." :
      (!history.length ? (view?.loading ? "Loading history…" : "No edits yet") : ""));
    if (statusText) {
      const status = document.createElement("div");
      status.className = "about-note-empty";
      status.textContent = statusText;
      host.appendChild(status);
    }
    if (focused) list.querySelector('[data-version-id="' + CSS.escape(focused) + '"]')?.focus();
  }

  function renderAboutPanel() {
    const panel = $("about-note-panel");
    if (!panel) return;
    const note = activeRichNote ? richLibrary.notes.get(historyNoteId()) : state.notes.find(item => item.recordName === state.selectedRecordName);
    if (!note) {
      toggleAboutPanel(false, { immediate: true });
      return;
    }
    $("about-created").textContent = editorDate(note.createdAt);
    $("about-modified").textContent = editorDate(note.modifiedAt);
    const count = noteBodyWordCount(note);
    $("about-word-count").textContent = count.toLocaleString() + (count === 1 ? " Word" : " Words");
    $("about-read-time").textContent = readTimeLabel(count);
    renderNoteOwnership();
    void loadAboutMembership();
    renderAboutAttachments(note);
    renderAboutHistory(note.recordName);
    const location = fieldValue(note.record, "locationData") || fieldValue(note.record, "location");
    let place = location;
    if (typeof place === "string" && place.trimStart().startsWith("{")) {
      try { place = JSON.parse(place); } catch (_) { place = null; }
    }
    const coordinates = Number.isFinite(place?.latitude) && Number.isFinite(place?.longitude)
      ? place.latitude.toFixed(4) + ", " + place.longitude.toFixed(4) : "";
    $("about-location").textContent = (typeof place === "string" ? place : place?.name || coordinates)
      || (location ? "Location unavailable" : "No Location");
    const header = noteFontValue(note.record, "header");
    const body = noteFontValue(note.record, "body");
    syncNoteFontChoices("about", "header", header, Boolean(note.rich));
    syncNoteFontChoices("about", "body", body, Boolean(note.rich));
    const differsFromDefault = !note.rich && (boldHeaderFont(header) !== boldHeaderFont(state.appearance.headerFont) || body !== state.appearance.bodyFont);
    $("about-style-actions").hidden = !differsFromDefault;
    $("about-make-default").hidden = !differsFromDefault;
    $("about-style-undo").hidden = !differsFromDefault;
    syncAboutFormatting();
  }

  function saveNoteFontValue(kind, value) {
    const note = state.notes.find(function (item) { return item.recordName === state.selectedRecordName; });
    if (!note) return Promise.resolve(false);
    return saveNoteFontOverrides(note, { [kind]: value });
  }

  function saveNoteFontOverrides(note, changes) {
    const recordName = note && note.recordName;
    if (!recordName || !state.database) return Promise.resolve(false);
    const session = state.accountSession;
    const saveTask = state.noteStyleSavePromise.catch(function () {}).then(async function () {
      if (!accountSessionCurrent(session)) return false;
      let before = null;
      try {
        await flushSave();
        if (!accountSessionCurrent(session)) return false;
        before = cloneRecord(state.records.get(recordName) || note.record);
        const updated = cloneRecord(before);
        for (const [kind, value] of Object.entries(changes)) {
          const inherited = state.appearance[kind + "Font"] || state.appearance.font || "sans";
          setNullableField(updated, kind + "FontStyle", value === inherited ? null : value);
        }
        setField(updated, "modifiedAt", new Date());
        state.records.set(recordName, updated);
        note.record = updated;
        if (state.selectedRecordName === recordName) {
          state.selectedRecord = updated;
          applyNoteFontStyle(note);
        }
        renderAboutPanel();

        const response = assertResponse(await saveToDatabase(updated));
        if (!accountSessionCurrent(session)) return false;
        const saved = response.records && response.records[0] ? response.records[0] : updated;
        state.records.set(recordName, saved);
        note.record = saved;
        syncDerivedCollections();
        if (state.selectedRecordName === recordName) {
          state.selectedRecord = saved;
          applyNoteFontStyle(note);
          renderNoteDate(note);
          renderNotes();
        }
        renderAboutPanel();
        return true;
      } catch (error) {
        if (!accountSessionCurrent(session)) return false;
        const rollback = before || cloneRecord(note.record);
        state.records.set(recordName, rollback);
        note.record = rollback;
        if (state.selectedRecordName === recordName) {
          state.selectedRecord = rollback;
          applyNoteFontStyle(note);
        }
        renderAboutPanel();
        const details = readableError(error);
        if (/Field CD_(?:header|body)FontStyle not found in CD_CapturedNote/i.test(details)) {
          showToast("This iCloud schema is missing the note font fields. Update the native mirrored schema before per-note fonts can sync.", true);
        } else showToast("The note style could not be saved: " + details, true);
        return false;
      }
    });
    state.noteStyleSavePromise = saveTask.catch(function () {});
    return saveTask;
  }

  function setNoteFontDefaults(header, body) {
    const before = capturePreferences();
    state.appearance.headerFont = header;
    state.appearance.bodyFont = body;
    state.appearance.font = body;
    persistAppearance();
    queueWebAppearanceSync();
    applyAppearance();
    recordPreferenceChange(before, "Make note fonts default", "about-note-font-defaults");
    renderAboutPanel();
  }

  const ABOUT_TABS = ["information", "formatting"];

  function setAboutTab(name, moveFocus) {
    if (!ABOUT_TABS.includes(name)) return;
    if (state.aboutActiveTab !== name) $("about-note-content").scrollTop = 0;
    state.aboutActiveTab = name;
    ABOUT_TABS.forEach(function (entry) {
      const selected = entry === name;
      const tab = $("about-tab-" + entry);
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      $("about-" + entry).hidden = !selected;
      if (selected && moveFocus) tab.focus({ preventScroll: true });
    });
    if (name === "formatting") syncAboutFormatting();
    if (name === "information") { renderAboutHistory(); void loadAboutMembership(); }
  }

  function toggleAboutPanel(forceOpen, { immediate = false, focus = false } = {}) {
    const panel = $("about-note-panel");
    const open = forceOpen ?? !frame.classList.contains("has-about-note");
    if (!panel || (open && !historyNoteId())) return;
    const toggle = $("note-actions-button");
    window.clearTimeout(state.aboutCloseTimer);
    frame.classList.toggle("has-about-note", open);
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      const wasHidden = panel.hidden;
      panel.hidden = false;
      panel.inert = false;
      panel.setAttribute("aria-hidden", "false");
      noteVersionView = null;
      aboutMembership = null;
      $("about-ownership").open = false;
      $("about-note-content").scrollTop = 0;
      setAboutTab("information", false);
      renderAboutPanel();
      if (panel.hidden) return;
      // Resolve the offscreen position before starting the slide.
      if (wasHidden) panel.getBoundingClientRect();
      panel.classList.add("is-open");
      if (focus) $("about-tab-information").focus({ preventScroll: true });
    } else {
      if (!immediate && panel.contains(document.activeElement)) toggle.focus({ preventScroll: true });
      panel.classList.remove("is-open");
      panel.inert = true;
      panel.setAttribute("aria-hidden", "true");
      if (immediate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) panel.hidden = true;
      else state.aboutCloseTimer = window.setTimeout(function () { panel.hidden = true; }, 260);
    }
  }

  function undoNoteFontOverrides() {
    const recordName = state.selectedRecordName;
    const note = state.notes.find(function (item) { return item.recordName === recordName; });
    if (!note) return;
    saveNoteFontOverrides(note, { header: null, body: null });
  }

  function syncGlassControls(material) {
    const preset = glassDefaults(material.preset);
    const customized = Object.keys(GLASS_CONTROLS).some(name => material[name] !== preset[name]);
    $("settings-glass-custom").hidden = !customized;
    $("settings-glass-reset").disabled = !customized;
    for (const input of $("settings-glass-controls").querySelectorAll("input, select")) {
      const value = material[input.name];
      if (input.type === "checkbox") input.checked = value;
      else if (input.type === "range") {
        input.value = value;
        const unit = GLASS_CONTROLS[input.name].unit;
        const formatted = (unit === "%" ? Math.round(value * 100) : value) + unit;
        input.setAttribute("aria-valuetext", formatted);
        input.labels[0].querySelector("output").value = formatted;
      } else if (input.value !== value) {
        input.value = value;
        input.setCustomValidity("");
      }
      if (input.name === "tintColor") input.labels[0].hidden = material.tintMode !== "custom";
    }
  }

  function saveGlassMaterial(material, label, group) {
    const before = capturePreferences();
    state.appearance.glass = material;
    persistAppearance();
    setGlassMaterial(material);
    syncGlassControls(material);
    syncSettingGroup("glassPreset");
    syncSettingGroup("interfaceMaterial");
    recordPreferenceChange(before, label, group);
  }

  function createGlassSetting(name, control) {
    const label = document.createElement("label");
    const caption = document.createElement("span");
    caption.textContent = control.label;
    label.append(caption);
    const input = document.createElement(control.options ? "select" : "input");
    input.name = name;
    input.id = "settings-glass-" + name;
    label.htmlFor = input.id;
    caption.id = input.id + "-label";
    input.setAttribute("aria-labelledby", caption.id);
    if (control.options) {
      for (const [value, text] of Object.entries(control.options)) input.add(new Option(text, value));
    } else {
      input.type = control.type ?? "range";
      if (input.type === "range") {
        input.min = control.min;
        input.max = control.max;
        input.step = control.step;
        const output = document.createElement("output");
        output.setAttribute("for", input.id);
        output.setAttribute("aria-hidden", "true");
        label.append(output);
        input.addEventListener("input", function () {
          const material = { ...state.appearance.glass, [name]: input.valueAsNumber };
          setGlassMaterial(material);
          syncGlassControls(material);
        });
      } else if (input.type === "text") {
        input.maxLength = 100;
        input.spellcheck = false;
        input.placeholder = "#0e121c or CSS color";
        input.addEventListener("input", () => input.setCustomValidity(""));
      }
    }
    input.addEventListener("change", function () {
      const value = input.type === "range" ? input.valueAsNumber :
        input.type === "checkbox" ? input.checked : input.value;
      if (name === "tintColor" && !parseGlassTint(value)) {
        input.setCustomValidity("Enter a valid CSS color.");
        input.reportValidity();
        return;
      }
      const material = { ...state.appearance.glass, [name]: value };
      if (name === "motionPreset") Object.assign(material, GLASS_MOTION_PRESETS[value]);
      saveGlassMaterial(normalizeGlassMaterial(material), "Adjust glass " + control.label.toLowerCase(), input.id);
    });
    label.append(input);
    return label;
  }

  function wireGlassControls() {
    const controls = $("settings-glass-controls");
    for (const [group, settings] of Object.entries(GLASS_GROUPS)) {
      const section = document.createElement("fieldset");
      const heading = document.createElement("legend");
      heading.textContent = group;
      const fields = document.createElement("div");
      fields.className = "settings-glass-fields";
      for (const [name, control] of Object.entries(settings)) fields.append(createGlassSetting(name, control));
      section.append(heading, fields);
      controls.append(section);
    }
    $("settings-glass-reset").addEventListener("click", function () {
      saveGlassMaterial(glassDefaults(state.appearance.glass.preset), "Reset glass material");
      $("settings-glass-details").querySelector("summary").focus();
    });
    $("settings-glass-preview").addEventListener("change", function () {
      for (const scene of document.querySelectorAll("[data-glass-preview]")) {
        scene.hidden = scene.dataset.glassPreview !== this.value;
      }
      $("settings-glass-backdrop-label").hidden = this.value !== "lens";
      document.dispatchEvent(new Event("arbor:glass-material"));
    });
  }

  function selectedSettingsValue(group) {
    if (group === "uiScale") return state.appearance.uiScale;
    if (group === "theme") return appearanceTheme();
    if (group === "interfaceMaterial") return state.appearance.glass.enabled ? "glass" : "classic";
    if (group === "glassPreset") return state.appearance.glass.preset;
    if (group === "textSize") return state.appearance.textSize;
    if (group === "margins") return state.appearance.margins;
    if (group === "tabs") return state.preferences.tabsEnabled ? "enabled" : "disabled";
    return "";
  }

  function syncSettingGroup(group) {
    const value = selectedSettingsValue(group);
    document.querySelectorAll('[data-setting-group="' + group + '"]').forEach(function (button) {
      const selected = button.dataset.settingValue === value;
      button.setAttribute("aria-checked", String(selected));
      button.tabIndex = selected ? 0 : -1;
      button.classList.toggle("is-selected", selected);
    });
  }

  function syncSettingsControls() {
    ["theme", "uiScale", "textSize", "margins", "tabs", "interfaceMaterial", "glassPreset"].forEach(syncSettingGroup);
    $("settings-accent").value = state.appearance.accent;
    syncGlassControls(state.appearance.glass);
    syncNoteFontChoices("settings", "header", state.appearance.headerFont);
    syncNoteFontChoices("settings", "body", state.appearance.bodyFont);
    const noteSortOrder = $("note-sort-order");
    if (noteSortOrder) noteSortOrder.value = state.preferences.noteSortOrder;
    $("week-start").value = String(state.preferences.weekStart);
    const name = $("settings-display-name");
    if (name && document.activeElement !== name) name.value = settingsAccountName();
    renderAccountGreeting();
    const sentenceCapitalization = $("proofreading-sentence-capitalization");
    const grammarSuggestions = $("proofreading-grammar-suggestions");
    if (grammarSuggestions) grammarSuggestions.checked = state.preferences.checkGrammarSuggestions;
    if (sentenceCapitalization) sentenceCapitalization.checked = state.preferences.checkSentenceCapitalization;
    const autoCorrect = $("proofreading-autocorrect");
    if (autoCorrect) autoCorrect.checked = state.preferences.autoCorrectHighConfidence;
    syncAutoFilingControls();
    renderPersonalDictionarySettings();
    document.querySelectorAll("[data-settings-section]").forEach(function (button) {
      button.setAttribute("aria-selected", String(button.classList.contains("is-selected")));
    });
  }

  function applyAppearanceWithMotion() {
    if (typeof document.startViewTransition !== "function") {
      applyAppearance();
      return;
    }
    const generation = ++themeTransitionGeneration;
    const root = document.documentElement;
    root.classList.add("is-theme-transitioning");
    let transition;
    try {
      transition = document.startViewTransition(function () { applyAppearance(); });
    } catch (_) {
      if (generation === themeTransitionGeneration) root.classList.remove("is-theme-transitioning");
      applyAppearance();
      return;
    }
    const finish = function () {
      if (generation === themeTransitionGeneration) root.classList.remove("is-theme-transitioning");
    };
    transition.finished.then(finish, finish);
  }

  function persistAppearance() {
    const signedIn = state.connectionUserID && !state.demo;
    if (!signedIn) browserAppearanceStarter = sharedAppearanceValues();
    // Account defaults are loaded from the private record or its pending edit.
    // Keep the existing browser preferences available to seed a new account.
    const browserAppearance = signedIn ? withSharedAppearance(browserAppearanceStarter) : state.appearance;
    try { localStorage.setItem("arbor.web.appearance.v1", JSON.stringify(browserAppearance)); } catch (_) {}
  }

  function persistSettingsPreferences() {
    try { localStorage.setItem("arbor.web.preferences.v1", JSON.stringify(state.preferences)); } catch (_) {}
  }

  function persistOpenNoteTabs() {
    try {
      if (!state.openNoteTabs.length && !state.activeNoteTabName) localStorage.removeItem(OPEN_NOTE_TABS_KEY);
      else localStorage.setItem(OPEN_NOTE_TABS_KEY, JSON.stringify({ recordNames: state.openNoteTabs.filter(name => !invitedNoteTabs.has(name)), activeRecordName: invitedNoteTabs.has(state.activeNoteTabName) ? "" : state.activeNoteTabName }));
    } catch (_) {}
  }

  function loadNoteHistory(accountKey) {
    if (state.noteHistoryAccountKey !== accountKey) resetNoteVersions();
    state.noteHistoryAccountKey = String(accountKey || "");
    state.noteHistory = window.ArborNoteHistory.load(localStorage, state.noteHistoryAccountKey);
    state.noteRevisions = noteRevisionStore ? noteRevisionStore.load(localStorage, state.noteHistoryAccountKey) : [];
    renderOpenNoteTabs();
  }

  function persistNoteHistory() {
    if (!state.noteHistoryAccountKey) return;
    state.noteHistory = window.ArborNoteHistory.save(localStorage, state.noteHistoryAccountKey, state.noteHistory);
  }

  function recordNoteHistory(recordName) {
    if (!state.noteHistoryAccountKey || !recordName) return;
    state.noteHistory = window.ArborNoteHistory.visit(state.noteHistory, recordName);
    persistNoteHistory();
  }

  function resetNoteVersions() {
    window.clearTimeout(noteVersionTimer);
    window.clearTimeout(noteVersionSyncTimer);
    noteVersionTimer = undefined;
    noteVersionSyncTimer = undefined;
    noteVersionBurst = null;
    noteVersionView = null;
    noteVersionRender = null;
    noteVersionContext = null;
    noteVersionConfirmation = null;
    const dialog = $("note-version-restore");
    if (dialog?.open) dialog.close();
  }

  function getNoteVersionContext() {
    const scope = state.noteHistoryAccountKey;
    if (!scope) return Promise.resolve(null);
    if (noteVersionContext?.scope === scope) return noteVersionContext.promise;
    const context = { scope, inFlight: new Map(), deferred: new Set(), retryDelay: 30_000 };
    const owner = state.connectionUserID;
    context.current = () => noteVersionContext === context && state.noteHistoryAccountKey === scope &&
      (state.demo || (!state.accountCacheSuspended && state.connectionUserID === owner && browserLibraryOwner() === scope));
    noteVersionContext = context;
    noteVersionsModule ||= import("./note-versions.mjs?v=arb-288-delete-marker");
    context.promise = noteVersionsModule.then(module => {
      context.store = module.createNoteVersionStore({
        scope, indexedDB: window.indexedDB, memoryOnly: state.demo, isCurrent: context.current
      });
      context.createSync = module.createNoteVersionSync;
      return context;
    });
    return context.promise;
  }

  function noteVersionFromDocument(documentValue, kind, editedAt, author) {
    return {
      id: crypto.randomUUID(), title: documentValue.title, body: documentValue.body, ...(documentValue.format && { format: documentValue.format }),
      kind, editedAt, author
    };
  }

  function trackNoteVersion(recordName, before, after, kind = "edit", edit) {
    if (!before || !after || before.recordName !== recordName) return;
    before = { title: normalizedTitle(before.title), body: before.body };
    after = { title: normalizedTitle(after.title), body: after.body };
    if (sameSyncDocument(before, after)) return;
    const author = accountDisplayName();
    if (noteVersionBurst && (noteVersionBurst.noteId !== recordName || noteVersionBurst.version.author !== author)) {
      captureActiveNoteVersion();
    }
    const editedAt = edit?.updatedAt ?? Date.now();
    if (!noteVersionBurst) {
      const record = state.records.get(recordName) || state.selectedRecord;
      const modified = fieldValue(record, "modifiedAt");
      // History must not label an outstanding draft as the original note.
      const original = state.syncBaselines.get(recordName) || before;
      noteVersionBurst = {
        noteId: recordName, context: getNoteVersionContext(),
        before,
        original: state.pendingNewNoteRecords.has(recordName) ? null :
          noteVersionFromDocument(original, "original", modified ? Math.min(dateValue(modified).getTime(), editedAt - 1) : editedAt - 1, "")
      };
    }
    noteVersionBurst.version = { ...after, kind, editedAt, author };
    noteVersionBurst.revision = edit?.revision;
    window.clearTimeout(noteVersionTimer);
    if (kind === "restore") captureActiveNoteVersion();
    else noteVersionTimer = window.setTimeout(captureActiveNoteVersion, NOTE_VERSION_IDLE_MS);
  }

  function updateNoteVersionView(noteId, entry, status = "") {
    if (noteVersionView?.noteId !== noteId || historyNoteId() !== noteId) return;
    if (entry) noteVersionView.entry = entry;
    noteVersionView.status = status;
    noteVersionView.loading = false;
    renderAboutHistory(noteId);
  }

  function captureActiveNoteVersion() {
    window.clearTimeout(noteVersionTimer);
    noteVersionTimer = undefined;
    const burst = noteVersionBurst;
    if (!burst) return activeRichNote?.captureHistory() ?? Promise.resolve(true);
    noteVersionBurst = null;
    if (noteMetadata.isPermanentlyDeletedNote(state.records.get(burst.noteId))) return Promise.resolve(true);
    if (sameSyncDocument(burst.before, burst.version)) return Promise.resolve(true);
    const revision = burst.revision;
    if (revision && noteVersionCaptures.has(revision)) return noteVersionCaptures.get(revision);
    const capture = burst.context.then(async context => {
      if (!context?.current()) return false;
      burst.version.id ||= crypto.randomUUID();
      const entry = await context.store.capture(burst.noteId, burst.version, burst.original, revision);
      if (!context.current()) return false;
      updateNoteVersionView(burst.noteId, entry);
      if (entry.pendingScope) queueNoteVersionSync(0);
      return true;
    }).catch(() => {
      updateNoteVersionView(burst.noteId, null, "This browser couldn’t save a version.");
      if (state.selectedRecordName === burst.noteId && !noteVersionBurst && state.noteHistoryAccountKey) noteVersionBurst = burst;
      return false;
    }).finally(() => { if (revision) noteVersionCaptures.delete(revision); });
    if (revision) noteVersionCaptures.set(revision, capture);
    return capture;
  }

  async function discardConflictedNoteVersion(noteId, revision) {
    if (!revision) return;
    const context = await getNoteVersionContext();
    if (!context?.current()) return;
    await noteVersionCaptures.get(revision);
    if (!context.current()) return;
    if (noteVersionBurst?.revision === revision) {
      window.clearTimeout(noteVersionTimer);
      noteVersionTimer = undefined;
      noteVersionBurst = null;
    }
    const entry = await context.store.discard(noteId, revision);
    if (!context.current()) return;
    updateNoteVersionView(noteId, entry);
    if (entry.pendingScope) queueNoteVersionSync(0);
  }

  async function keepAcknowledgedNoteVersion(noteId, revision) {
    if (!revision) return;
    if (noteVersionBurst?.revision === revision && !noteVersionCaptures.has(revision)) {
      // The idle timer has not written this already acknowledged edit yet.
      noteVersionBurst.revision = undefined;
      return;
    }
    const context = await getNoteVersionContext();
    if (!context?.current()) return;
    await noteVersionCaptures.get(revision);
    if (noteVersionBurst?.revision === revision) noteVersionBurst.revision = undefined;
    if (!context.current()) return;
    const entry = await context.store.keep(noteId, revision);
    if (context.current() && entry.pendingScope) queueNoteVersionSync(0);
  }

  function canSyncNoteVersions() {
    return Boolean(!state.demo && state.database && state.arborCloudKitTransport?.hasToken()
      && !state.accountCacheSuspended && !browserOffline());
  }

  function queueNoteVersionSync(delay) {
    if (!canSyncNoteVersions() || (noteVersionSyncTimer !== undefined && delay !== 0)) return;
    window.clearTimeout(noteVersionSyncTimer);
    noteVersionSyncTimer = window.setTimeout(async () => {
      noteVersionSyncTimer = undefined;
      try {
        const context = await getNoteVersionContext();
        if (!context?.current() || !canSyncNoteVersions()) return;
        const pending = await context.store.pending();
        const visible = $("about-note-panel").classList.contains("is-open") ? historyNoteId() : null;
        for (const noteId of new Set(visible ? [visible, ...pending] : pending)) {
          if (!context.current()) return;
          await syncNoteVersionHistory(context, noteId);
        }
      } catch (_) {}
    }, delay);
  }

  function syncNoteVersionHistory(context, noteId) {
    const rich = richLibrary?.current() && richLibrary.notes.get(noteId);
    if (!context.current() || !canSyncNoteVersions() ||
        !(rich ? rich.revision : state.nativeZoneExists && state.records.has(noteId))) return;
    if (noteMetadata.isPermanentlyDeletedNote(state.records.get(noteId))) {
      return context.store.forgetDeleted(noteId);
    }
    if (context.inFlight.has(noteId)) return context.inFlight.get(noteId);
    const job = (async () => {
      const entry = await context.store.read(noteId);
      // Keep unconfirmed editor drafts and ordinary version history independent.
      // Upload only after the normal note sync has finished with its revision.
      if (!context.current()) return;
      if (state.noteSaveFlights.has(noteId) || pendingEditFor(noteId) ||
          state.recoveredEditNames.has(noteId) || state.pendingNewNoteRecords.has(noteId)) {
        if (entry.pendingScope) context.deferred.add(noteId);
        return;
      }
      context.deferred.delete(noteId);
      if (context.transport !== state.arborCloudKitTransport) {
        const transport = state.arborCloudKitTransport;
        const client = new window.ArborCloudKitWebServices.CloudKitEncryptedWebServices({
          containerIdentifier: config.containerIdentifier,
          environment: config.environment || "development",
          apiToken: String(config.apiToken || ""),
          authTokenStore: transport.authTokenStore,
          fetchImpl: transport.fetch
        });
        context.transport = transport;
        const current = () => context.current() && state.arborCloudKitTransport === transport;
        context.sync = context.createSync(client, current, async (name, ids) => {
          if (config.attachmentPreview !== true || !name.startsWith("rich-note-")) throw new Error("Private attachment history is unavailable.");
          const module = await import("./private-rich-notes.mjs");
          await module.retainVersionOriginals(context.scope, name.slice("rich-note-".length), ids, current);
        });
      }
      const rows = await context.sync(rich ? "rich-v1" : state.nativeSchema ? "native" : "web", noteId, context.store.acknowledged(entry));
      if (!context.current()) return;
      if (rows === null || noteMetadata.isPermanentlyDeletedNote(state.records.get(noteId))) {
        const removed = await context.store.forgetDeleted(noteId);
        if (context.current()) updateNoteVersionView(noteId, removed);
        return;
      }
      const confirmed = await context.store.confirm(noteId, rows);
      context.retryDelay = 30_000;
      if (context.current()) updateNoteVersionView(noteId, confirmed);
      if (confirmed.pendingScope) queueNoteVersionSync(1000);
    })().catch(error => {
      if (!context.current()) return;
      const status = error instanceof RangeError ? readableError(error) : "iCloud history couldn’t sync. Versions saved here are still available.";
      updateNoteVersionView(noteId, null, status);
      if (!(error instanceof RangeError)) {
        queueNoteVersionSync(context.retryDelay);
        context.retryDelay = Math.min(context.retryDelay * 2, 300_000);
      }
    }).finally(() => context.inFlight.delete(noteId));
    context.inFlight.set(noteId, job);
    return job;
  }

  function loadVisibleNoteVersions(noteId) {
    if (!noteId || noteVersionView?.noteId === noteId) return;
    const view = { noteId, loading: true };
    noteVersionView = view;
    getNoteVersionContext().then(async context => {
      if (!context?.current()) return;
      const entry = await context.store.read(noteId);
      if (context.current() && noteVersionView === view) updateNoteVersionView(noteId, entry);
      if (noteVersionView === view) await syncNoteVersionHistory(context, noteId);
    }).catch(() => {
      if (noteVersionView === view) updateNoteVersionView(noteId, null, "Note history isn’t available in this browser.");
    });
  }

  function openNoteVersionConfirmation(noteId, version) {
    if (sharedPage) { showToast("This version belongs to the private note before sharing."); return; }
    if (historyNoteId() !== noteId || !state.editor ||
        (activeRichNote ? !state.editor.canPaintRich() || version.format !== "arbor.rich-text" : $("note-title").readOnly || version.format)) return;
    if (state.recoveredEditNames.has(noteId)) {
      showToast("Review the unsynced edit before restoring a version.", true);
      return;
    }
    const before = historyDocument();
    if (sameSyncDocument(before, version)) return;
    const dialog = $("note-version-restore");
    noteVersionConfirmation = { noteId, version, before, scope: state.noteHistoryAccountKey };
    $("note-version-restore-copy").textContent =
      "Restore the version from " + editorDate(new Date(version.editedAt)) + "? Your current text will stay in History.";
    dialog.showModal();
  }

  async function restoreNoteVersion() {
    const confirmation = noteVersionConfirmation;
    const button = $("note-version-restore-submit");
    if (!confirmation || button.disabled) return;
    const { noteId, version, before, scope } = confirmation;
    const handle = activeRichNote;
    const current = () => confirmation === noteVersionConfirmation && historyNoteId() === noteId &&
      handle === activeRichNote && (!handle || state.editor?.canPaintRich()) &&
      state.noteHistoryAccountKey === scope && state.editor && !state.recoveredEditNames.has(noteId) &&
      sameSyncDocument(before, historyDocument());
    button.disabled = true;
    try {
      if (!current() || !(await captureActiveNoteVersion())) throw new Error("The current text couldn’t be preserved. Open History and try again.");
      const context = await getNoteVersionContext();
      if (!current() || !context?.current()) throw new Error("The note changed. Open History again to restore a version.");
      let restoredFiles;
      if (handle) {
        const { versionOriginals } = await import("./attachments/references.mjs");
        const ids = versionOriginals([version]);
        if (ids.length) {
          if (!richAttachments) throw new Error("This browser cannot restore the original attachments.");
          restoredFiles = await richAttachments.prepareRestore(ids, current);
        }
      }
      if (!current() || !context.current()) throw new Error("The note changed. Open History again to restore a version.");
      const previous = noteVersionFromDocument(before, "original", Date.now() - 1, "");
      const entry = await context.store.capture(noteId, previous, null, handle?.pendingHistoryRevision());
      if (!current() || !context.current()) throw new Error("The note changed. Open History again to restore a version.");
      updateNoteVersionView(noteId, entry);
      if (handle) {
        state.editor.replaceRichDocument(handle.restore(before.body, version.body, "restore"), restoredFiles);
        recordUndoAction({ kind: "rich-editor", target: noteId, before: before.body, after: handle.currentBody(),
          label: "Restore note version", groupKey: "" });
        renderAboutPanel();
      } else {
        const snapshot = captureEditorHistorySnapshot();
        if (!replaceActiveEditorDocument(noteId, version)) return;
        scheduleSave(true, { label: "Restore note version", groupKey: null, before: snapshot, versionKind: "restore" });
      }
      $("note-version-restore").close();
      showToast("Note version restored.");
    } catch (error) {
      if (confirmation === noteVersionConfirmation) {
        $("note-version-restore-status").textContent = readableError(error);
      }
    } finally {
      button.disabled = false;
    }
  }

  function currentNoteFromHistory() {
    const recordName = state.noteHistory.recordNames[state.noteHistory.index];
    const note = (richLibrary?.current() && richLibrary.notes.get(recordName)) ||
      state.notes.find(function (item) { return item.recordName === recordName; });
    return note && !isArchived(note.record) ? note : null;
  }

  async function navigateNoteHistory(offset) {
    let targetIndex = state.noteHistory.index + offset;
    while (targetIndex >= 0 && targetIndex < state.noteHistory.recordNames.length) {
      const recordName = state.noteHistory.recordNames[targetIndex];
      const note = (richLibrary?.current() && richLibrary.notes.get(recordName)) ||
        state.notes.find(function (item) { return item.recordName === recordName; });
      if (!note) {
        state.noteHistory.recordNames.splice(targetIndex, 1);
        if (targetIndex < state.noteHistory.index) state.noteHistory.index -= 1;
        persistNoteHistory();
        targetIndex = state.noteHistory.index + offset;
        continue;
      }
      const opened = await openNote(recordName, { skipHistory: true });
      if (!opened) return false;
      state.noteHistory.index = targetIndex;
      persistNoteHistory();
      renderOpenNoteTabs();
      return true;
    }
    renderOpenNoteTabs();
    return false;
  }

  function clearOpenNoteTabs() {
    state.openNoteTabs = [];
    state.activeNoteTabName = "";
    try { localStorage.removeItem(OPEN_NOTE_TABS_KEY); } catch (_) {}
    renderOpenNoteTabs();
  }

  function prepareNoteTabOpen(recordName, intent) {
    if (!state.preferences.tabsEnabled || !recordName) return;
    const existingIndex = state.openNoteTabs.indexOf(recordName);
    if (existingIndex < 0) {
      if (intent === "new") {
        state.openNoteTabs.push(recordName);
      } else if (state.openNoteTabs.length) {
        let replaceIndex = state.openNoteTabs.indexOf(state.selectedRecordName || state.activeNoteTabName);
        if (replaceIndex < 0) replaceIndex = state.openNoteTabs.length - 1;
        state.openNoteTabs[replaceIndex] = recordName;
      } else {
        state.openNoteTabs.push(recordName);
      }
    }
    if (state.openNoteTabs.length > 100) state.openNoteTabs.shift();
    state.activeNoteTabName = recordName;
    persistOpenNoteTabs();
  }

  function registerOpenNote(note) {
    if (!note || !note.recordName) return;
    const recordName = note.recordName;
    if (state.preferences.tabsEnabled) {
      if (!state.openNoteTabs.includes(recordName)) state.openNoteTabs.push(recordName);
      if (state.openNoteTabs.length > 100) state.openNoteTabs.shift();
      state.activeNoteTabName = recordName;
      persistOpenNoteTabs();
      return;
    }
    state.openNoteTabs = [];
    state.activeNoteTabName = "";
    try { localStorage.removeItem(OPEN_NOTE_TABS_KEY); } catch (_) {}
  }

  function reconcileNoteTabPreference() {
    const current = state.notes.find(function (note) { return note.recordName === state.selectedRecordName; });
    if (state.preferences.tabsEnabled) {
      if (current) registerOpenNote(current);
      else if (state.activeNoteTabName && !state.openNoteTabs.includes(state.activeNoteTabName)) state.openNoteTabs.push(state.activeNoteTabName);
    } else {
      state.openNoteTabs = [];
      state.activeNoteTabName = "";
    }
    persistOpenNoteTabs();
    renderOpenNoteTabs();
  }

  function persistAccountSettings() {
    try { localStorage.setItem("arbor.web.account.v1", JSON.stringify(state.accountSettings)); } catch (_) {}
  }

  function resizePane(name, width, save) {
    const minimum = name === "sidebar" ? 150 : 240;
    const maximum = name === "sidebar" ? 360 : 620;
    const property = name === "sidebar" ? "sidebarWidth" : "listWidth";
    state.layout[property] = Math.max(minimum, Math.min(maximum, Math.round(width)));
    if (save !== false) persistLayout();
    applyLayout();
  }

  function beginPaneResize(event, name) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    const before = capturePreferences();
    const startX = event.clientX;
    const zoom = Number.parseFloat(getComputedStyle(document.body).zoom) || 1;
    const rail = $(name === "sidebar" ? "sidebar" : "list-panel");
    const initial = rail.getBoundingClientRect().width / zoom;
    const defaultWidth = defaultLayout[name + "Width"];
    document.body.classList.add("is-resizing-pane");
    const move = function (moveEvent) {
      if (moveEvent.pointerId !== event.pointerId) return;
      const width = initial + (moveEvent.clientX - startX) / zoom;
      resizePane(name, Math.abs(width - defaultWidth) <= 4 ? defaultWidth : width, false);
    };
    const finish = function (upEvent) {
      if (upEvent.pointerId !== event.pointerId) return;
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", finish);
      document.body.classList.remove("is-resizing-pane");
      persistLayout();
      recordPreferenceChange(before, "Resize panes");
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", finish);
    document.addEventListener("pointercancel", finish);
  }

  function setSidebarCollapsed(collapsed) {
    const next = Boolean(collapsed);
    if (next === Boolean(state.layout.sidebarCollapsed)) return;
    const before = capturePreferences();
    state.layout.sidebarCollapsed = next;
    persistLayout();
    applyLayout();
    window.requestAnimationFrame(function () {
      $("sidebar-brand").focus({ preventScroll: true });
    });
    recordPreferenceChange(before, next ? "Collapse navigation rail" : "Expand navigation rail");
  }

  function escapeHTML(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function noteBodyLoaded(note) {
    if (!note) return false;
    if (note.rich) return typeof note.editorBody === "string";
    if (state.bodyCache.has(note.recordName)) return true;
    if (state.nativeSchema) {
      const text = fieldValue(note.record, "text");
      return typeof text === "string" && (text.length > 0 || !fieldValue(note.record, "text_ckAsset"));
    }
    return fieldValue(note.record, "bodyStorageRaw") !== "asset" && typeof fieldValue(note.record, "body") === "string";
  }

  function searchableDocument(note) {
    const modifiedAt = note.modifiedAt instanceof Date ? note.modifiedAt.getTime() : Number(note.updatedAt || 0);
    const loaded = noteBodyLoaded(note);
    return {
      id: note.recordName,
      title: note.title,
      body: launchLibrary ? launchLibrary.searchBody(note, loaded) : (loaded ? (note.editorBody || note.body || "") : ""),
      folder: note.folderPath || "",
      createdAt: note.createdAt instanceof Date ? note.createdAt.getTime() : Number(note.createdAt || 0),
      updatedAt: modifiedAt,
      sourceRevision: semanticSourceRevision(note)
    };
  }

  function searchCorpus() {
    const notes = state.notes.filter(note => !isArchived(note.record)).map(searchableDocument);
    if (richLibrary?.current()) {
      for (const rich of richLibrary.notes.values()) notes.push(searchableDocument(rich));
    }
    return notes;
  }

  function refreshLexicalIndex(changedNoteID) {
    if (changedNoteID) {
      const note = (richLibrary?.current() && richLibrary.notes.get(changedNoteID)) ||
        state.notes.find(function (entry) { return entry.recordName === changedNoteID; });
      if (note) { refreshLexicalNote(note); return; }
      if (lexicalIndex) lexicalIndex.remove(changedNoteID);
    } else if (lexicalIndex) lexicalIndex.sync(searchCorpus());
    requestSemanticPreparation();
  }

  function refreshLexicalNote(note) {
    if (!note) return;
    if (lexicalIndex) {
      if (isArchived(note.record)) lexicalIndex.remove(note.recordName);
      else lexicalIndex.upsert(searchableDocument(note));
    }
    requestSemanticPreparation();
  }

  let lexicalSearchGeneration = 0;
  let activeLexicalQuery = null;

  let searchPress = null;
  let searchRenderPending = false;

  function deferPressedSearchRender() {
    if (!searchPress || !searchPress.row.isConnected || !accountSessionCurrent(searchPress.session)) return false;
    searchRenderPending = true;
    return true;
  }

  function releaseSearchPress(event) {
    const press = searchPress;
    if (!press || (event.pointerId != null && event.pointerId !== press.pointerId)) return;
    // Let the native click reach its original row before rebuilding the list.
    window.setTimeout(function () {
      if (searchPress !== press) return;
      searchPress = null;
      if (searchRenderPending) {
        searchRenderPending = false;
        rerenderActiveSearch();
      }
    }, 0);
  }

  function rerenderActiveSearch() {
    if ($("search-dialog").open) renderSearchResults();
  }

  function rankedLexicalNotes(query) {
    const key = String(query || "");
    if (lexicalIndex && lexicalIndex.isQueryPending() && activeLexicalQuery === key) return [];
    if (!lexicalIndex) return searchLexically(searchCorpus(), query);
    const generation = ++lexicalSearchGeneration;
    const outcome = lexicalIndex.search(query);
    if (!outcome.pending) {
      activeLexicalQuery = null;
      return outcome.results;
    }
    activeLexicalQuery = key;
    outcome.promise.then(function () {
      if (generation !== lexicalSearchGeneration) return;
      activeLexicalQuery = null;
      const text = state.searchQuery;
      const request = state.semanticCurrentRequest;
      if (request && String(request.query || "") === text) {
        const ready = lexicalIndex.search(text);
        if (!ready.pending) request.priorityNoteIds = ready.results.slice(0, 12).map(function (note) { return note.id; });
      }
      rerenderActiveSearch();
    });
    return [];
  }

  function advanceSemanticRevision(note) {
    if (!note) return;
    state.semanticRevisionSequence = Math.max(Date.now(), state.semanticRevisionSequence + 1);
    note.semanticRevision = state.semanticRevisionSequence;
    refreshLexicalNote(note);
    const noteID = String(note.recordName || "");
    const previousRevision = state.semanticResultRevisions.get(noteID);
    if (!noteID || !state.semanticRequestedQuery || previousRevision == null || previousRevision === semanticSourceRevision(note)) return;
    state.semanticScores.delete(noteID);
    state.semanticPassages.delete(noteID);
    if (!state.semanticPendingNoteIds.has(noteID)) {
      state.semanticPendingNoteIds.add(noteID);
      if (state.semanticProgress) {
        state.semanticProgress = {
          indexed: Math.max(0, state.semanticProgress.indexed - 1),
          total: state.semanticProgress.total,
          remaining: state.semanticProgress.remaining + 1,
          skipped: state.semanticProgress.skipped
        };
      }
    }
    const request = state.semanticCurrentRequest;
    if (!request || !semanticSearchIsCurrent(request)) return;
    state.semanticLoadingQuery = request.normalized;
    rerenderActiveSearch();
    if (state.semanticWorkerUnavailable || state.semanticErrorQuery === request.normalized) return;
    if (state.semanticWorkerBusy) {
      state.semanticPendingRequest = request;
      return;
    }
    if (!state.semanticProgress) {
      state.semanticProgress = { indexed: state.semanticScores.size, total: searchCorpus().length, remaining: 1, skipped: 0 };
    } else if (!state.semanticProgress.remaining) {
      state.semanticProgress.remaining = 1;
    }
    scheduleNextSemanticBatch(request);
  }

  function semanticSourceRevision(note) {
    if (!note) return "";
    const modifiedAt = note.modifiedAt instanceof Date ? note.modifiedAt.getTime() : Number(note.updatedAt || 0);
    const recordChangeTag = String(note.record && note.record.recordChangeTag || "");
    const contentFingerprint = String(fieldValue(note.record, "contentFingerprint") || "");
    return modifiedAt + ":" + recordChangeTag + ":" + contentFingerprint + ":" + String(note.semanticRevision || 0);
  }

  function meaningfulSearchTerms(query) {
    const stopWords = new Set(["the", "and", "for", "from", "with", "that", "this", "what", "when", "where", "who", "why", "how", "are", "was", "were", "a", "an", "to", "in", "on", "at", "or", "of", "by", "as"]);
    return String(query || "").trim().split(/\s+/).filter(function (term) {
      const lower = term.toLocaleLowerCase(); return lower.length >= 3 && !stopWords.has(lower);
    }).sort(function (a, b) { return b.length - a.length; });
  }

  function highlightMatch(text, query) {
    const value = String(text || "");
    const terms = meaningfulSearchTerms(query);
    if (!terms.length) return escapeHTML(value);
    const pattern = new RegExp("(" + terms.map(function (term) { return term.replace(/[.*+?^$\\{}()|[\]\/]/g, "\\$&"); }).join("|") + ")", "ig");
    return value.split(pattern).map(function (part) {
      return terms.some(function (term) { return part.toLocaleLowerCase() === term.toLocaleLowerCase(); }) ? "<mark>" + escapeHTML(part) + "</mark>" : escapeHTML(part);
    }).join("");
  }

  function searchExcerpt(note, query) {
    const text = String(note.body || "").replace(/^#{1,6}\s*/gm, "").replace(/^\s*[-*+]\s+/gm, "").replace(/^\s*\d+[.)]\s+/gm, "").replace(/\s+/g, " ").trim();
    if (!text) return "This note is ready for a few words.";
    const term = meaningfulSearchTerms(query).find(function (word) { return text.toLocaleLowerCase().includes(word.toLocaleLowerCase()); });
    if (!term) return text.slice(0, 150);
    const offset = Math.max(0, text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase()) - 55);
    return (offset ? "…" : "") + text.slice(offset, offset + 150) + (offset + 150 < text.length ? "…" : "");
  }

  function lexicalSearchNotes(query) {
    return rankedLexicalNotes(query);
  }

  function searchNotes(query, limit) {
    const normalized = String(query || "").trim().toLocaleLowerCase();
    if (!normalized) return [];
    const lexical = rankedLexicalNotes(query).slice(0, limit).map(function (note) {
      const range = window.ArborPassageAnchor.findLexicalPassageRange(note.body, query);
      return Object.assign({}, note, { _passageCandidate: range ? { body: note.body, range: range } : null });
    });
    if (lexical.length === limit || state.semanticSearchQuery !== normalized) return lexical;
    const corpus = searchCorpus();
    const byId = new Map(corpus.map(function (note) { return [note.id, note]; }));
    const exactIds = new Set(lexical.map(function (note) { return note.id; }));
    const semantic = Array.from(state.semanticPassages.keys()).map(function (id) {
      return byId.get(id);
    }).filter(function (note) {
      return note && !exactIds.has(note.id) && state.semanticResultRevisions.get(String(note.id)) === note.sourceRevision;
    }).map(function (note) {
      const range = state.semanticPassages.get(note.id);
      const validRange = range && range.start >= 0 && range.end > range.start && range.end <= note.body.length;
      const candidate = validRange ? { body: note.body, range: range, excerpt: note.body.slice(range.start, range.end) } : null;
      return Object.assign({}, note, { _passageCandidate: candidate, _related: true });
    });
    return lexical.concat(semantic).slice(0, limit);
  }

  function runSemanticSearch(request) {
    if (!semanticSearchIsCurrent(request)) return;
    if (state.semanticWorkerUnavailable) {
      state.semanticLoadingQuery = ""; state.semanticErrorQuery = request.normalized;
      rerenderActiveSearch();
    } else sendSemanticSearch(request);
  }

  function scheduleCloudKitTitleSearch(query) {
    window.clearTimeout(state.titleQueryTimer);
    const text = String(query || "").trim();
    const requestId = ++state.titleQueryRequest;
    const database = state.database;
    const session = state.accountSession;
    if (!text || state.demo || !database || typeof database.performQuery !== "function" || !launchLibrary) return;
    function isCurrent() {
      return requestId === state.titleQueryRequest && database === state.database && accountSessionCurrent(session);
    }
    state.titleQueryTimer = window.setTimeout(function () {
      if (!isCurrent()) return;
      const built = launchLibrary.cloudKitTitleQuery(state.nativeSchema, state.nativeZoneID, text);
      if (!built) return;
      database.performQuery(built).then(function (response) {
        if (!isCurrent()) return;
        const records = Array.isArray(response) ? response : (response && response.records) || [];
        let added = false;
        records.forEach(function (record) {
          if (!record || !record.recordName || state.records.has(record.recordName)) return;
          if (!cloudKitWebZone.isLibraryRecord(record, state.nativeSchema)) return;
          state.records.set(record.recordName, record);
          added = true;
        });
        if (!added) return;
        syncDerivedCollections();
        scheduleLibraryCacheWrite();
        rerenderActiveSearch();
      }).catch(function () {});
    }, 250);
  }

  function scheduleSemanticSearch(query) {
    const text = String(query || "").trim();
    const normalized = text.toLocaleLowerCase();
    if (normalized.length < 2) {
      if (state.semanticRequestedQuery) {
        state.semanticRequestedQuery = ""; state.semanticSearchQuery = ""; state.semanticLoadingQuery = ""; state.semanticErrorQuery = ""; state.semanticScores = new Map();
        state.semanticPassages = new Map();
        state.semanticProgress = null; state.semanticQueryVectors = null;
        state.semanticResultRevisions = new Map(); state.semanticPendingNoteIds = new Set(); state.semanticCurrentRequest = null;
        state.semanticPendingRequest = null; state.semanticRequestId += 1; window.clearTimeout(state.semanticTimer); window.clearTimeout(state.semanticIndexTimer);
      }
      scheduleSemanticPreparation();
      return;
    }
    if (normalized === state.semanticRequestedQuery) return;
    cancelSemanticPreparationTimer();
    state.semanticRequestedQuery = normalized; state.semanticSearchQuery = ""; state.semanticErrorQuery = ""; state.semanticScores = new Map();
    state.semanticPassages = new Map();
    state.semanticProgress = null; state.semanticQueryVectors = null;
    state.semanticResultRevisions = new Map(); state.semanticPendingNoteIds = new Set();
    state.semanticLoadingQuery = normalized;
    const request = {
      id: ++state.semanticRequestId,
      query: text,
      normalized: normalized,
      accountScope: state.connectionUserID || (state.demo ? "sample-preview" : "signed-out"),
      accountSession: state.accountSession,
      priorityNoteIds: lexicalSearchNotes(text).slice(0, 12).map(function (note) { return note.id; })
    };
    state.semanticCurrentRequest = request;
    window.clearTimeout(state.semanticTimer);
    window.clearTimeout(state.semanticIndexTimer);
    state.semanticTimer = window.setTimeout(function () { runSemanticSearch(request); }, 110);
  }

  function semanticSearchIsCurrent(request) {
    const accountScope = state.connectionUserID || (state.demo ? "sample-preview" : "signed-out");
    return request && request.id === state.semanticRequestId && request.normalized === state.semanticRequestedQuery
      && request.accountSession === state.accountSession && request.accountScope === accountScope;
  }

  function semanticCorpusMatches(prepared) {
    if (!prepared || !Array.isArray(prepared.documents)) return false;
    const current = searchCorpus();
    if (current.length !== prepared.documents.length) return false;
    const revisions = new Map(current.map(function (note) { return [String(note.id), note.sourceRevision]; }));
    return prepared.documents.every(function (document) {
      return revisions.get(String(document.note.id)) === document.sourceRevision;
    });
  }

  function noteSemanticActivity() { state.semanticLastActivity = Date.now(); }

  function scheduleNextSemanticBatch(request) {
    window.clearTimeout(state.semanticIndexTimer);
    if (!semanticSearchIsCurrent(request) || document.visibilityState === "hidden" || !state.semanticProgress || !state.semanticProgress.remaining) return;
    const idleFor = Date.now() - state.semanticLastActivity;
    const wait = Math.max(150, SEMANTIC_INDEX_IDLE_GRACE_MS - idleFor);
    state.semanticIndexTimer = window.setTimeout(function () {
      state.semanticIndexTimer = 0;
      if (!semanticSearchIsCurrent(request) || document.visibilityState === "hidden") return;
      if (Date.now() - state.semanticLastActivity < SEMANTIC_INDEX_IDLE_GRACE_MS) {
        scheduleNextSemanticBatch(request);
        return;
      }
      sendSemanticSearch(request, true);
    }, wait);
  }

  function semanticProgressText(query) {
    const normalized = String(query || "").trim().toLocaleLowerCase();
    if (state.semanticRequestedQuery !== normalized) return "";
    if (state.semanticErrorQuery === normalized && !state.semanticProgress) return "Related-note search unavailable; exact word results are shown.";
    if (!state.semanticProgress) return "";
    const progress = state.semanticProgress;
    const skipped = progress.skipped ? " " + progress.skipped + " notes exceeded the passage limit." : "";
    if (progress.remaining > 0) return "Related results from " + progress.indexed + " of " + progress.total + " indexed notes; " + (state.semanticErrorQuery === state.semanticRequestedQuery ? "indexing paused." : "indexing continues.") + skipped;
    if (progress.skipped > 0) return "Related results from " + progress.indexed + " of " + progress.total + " indexed notes; " + progress.skipped + " notes exceeded the passage limit.";
    return "Related results checked across all " + progress.total + " notes.";
  }

  let semanticIndexPromise;

  function loadSemanticIndex() {
    if (!semanticIndexPromise) semanticIndexPromise = import("./semantic-search-index.js?v=arb-158-hybrid-ranking");
    return semanticIndexPromise;
  }

  function releaseSemanticWorker() {
    state.semanticWorkerBusy = false; state.semanticWorkerRequestId = 0; state.semanticActiveRequest = null; state.semanticPrepared = null;
    scheduleSemanticWorkerIdleUnload();
  }

  function scheduleSemanticWorkerIdleUnload() {
    cancelSemanticWorkerIdleUnload();
    if (!state.semanticWorker) return;
    const generation = state.semanticWorkerIdleGeneration;
    state.semanticWorkerIdleTimer = window.setTimeout(async function () {
      state.semanticWorkerIdleTimer = 0;
      if (generation !== state.semanticWorkerIdleGeneration || state.semanticWorkerBusy || state.semanticPendingRequest || document.visibilityState === "hidden") return;
      const worker = state.semanticWorker;
      if (!worker) return;
      state.semanticWorker = null;
      worker.terminate();
      try {
        const index = await loadSemanticIndex();
        if (generation !== state.semanticWorkerIdleGeneration || state.semanticWorkerBusy || state.semanticPendingRequest || state.semanticWorker) return;
        await index.releaseSemanticMemory();
      } catch (_) {}
    }, SEMANTIC_WORKER_IDLE_UNLOAD_MS);
  }

  function pauseSemanticWorkerForHiddenTab() {
    cancelSemanticPreparationTimer();
    window.clearTimeout(state.semanticIndexTimer);
    if (!state.semanticWorker && !state.semanticWorkerBusy && !state.semanticLoadingQuery && !(state.semanticProgress && state.semanticProgress.remaining)) return;
    state.semanticPendingRequest = null;
    stopSemanticWorker();
    state.semanticRequestedQuery = "";
    state.semanticSearchQuery = "";
    state.semanticLoadingQuery = "";
    state.semanticErrorQuery = "";
    state.semanticScores = new Map();
    state.semanticPassages = new Map();
    state.semanticProgress = null; state.semanticQueryVectors = null;
    state.semanticResultRevisions = new Map(); state.semanticPendingNoteIds = new Set(); state.semanticCurrentRequest = null;
    rerenderActiveSearch();
    loadSemanticIndex().then(function (index) { return index.resetSemanticIndex(); }).catch(function () {});
  }

  function disableSemanticSearch(error) {
    if (error) console.warn("On-device related-note search is unavailable; exact word search stays active.", error);
    state.semanticWorkerUnavailable = true; state.semanticPendingRequest = null;
    releaseSemanticWorker();
    window.clearTimeout(state.semanticWorkerTimer);
    window.clearTimeout(state.semanticIndexTimer);
    if (state.semanticWorker) { state.semanticWorker.terminate(); state.semanticWorker = null; }
    state.semanticLoadingQuery = ""; state.semanticErrorQuery = state.semanticRequestedQuery;
    rerenderActiveSearch();
  }

  function startSemanticWorker() {
    if (state.semanticWorker) return state.semanticWorker;
    try {
      const worker = new Worker("./semantic-search-worker.js?v=arb-158-hybrid-ranking", { type: "module" });
      worker.addEventListener("message", function (event) {
        const message = event.data || {};
        if (!state.semanticWorkerBusy || message.id !== state.semanticWorkerRequestId) return;
        const request = state.semanticActiveRequest;
        const prepared = state.semanticPrepared;
        window.clearTimeout(state.semanticWorkerTimer);
        if (message.error) { disableSemanticSearch(new Error(message.error)); return; }
        if (request?.indexOnly) finishSemanticPreparation(request, prepared, message.vectors);
        else finishSemanticResult(request, prepared, message.vectors);
      });
      worker.addEventListener("error", function (event) { event.preventDefault(); disableSemanticSearch(event.message || new Error("Search worker failed")); });
      state.semanticWorker = worker; return worker;
    } catch (error) { disableSemanticSearch(error); return null; }
  }

  function cancelSemanticPreparationTimer() {
    window.clearTimeout(state.semanticPreparationTimer);
    state.semanticPreparationTimer = 0;
  }

  function requestSemanticPreparation() {
    state.semanticPreparationNeeded = true;
    scheduleSemanticPreparation();
  }

  function canPrepareSemanticIndex() {
    return state.semanticPreparationNeeded && !state.semanticWorkerUnavailable &&
      !state.semanticWorkerBusy && !state.semanticPendingRequest && !state.semanticLoadingQuery &&
      !state.accountCacheSuspended && !state.loadingRecords && !frame.inert &&
      (state.demo || Boolean(state.connectionUserID)) && document.visibilityState !== "hidden";
  }

  function scheduleSemanticPreparation() {
    if (state.semanticPreparationTimer || !canPrepareSemanticIndex()) return;
    const wait = Math.max(150, SEMANTIC_INDEX_IDLE_GRACE_MS - (Date.now() - state.semanticLastActivity));
    state.semanticPreparationTimer = window.setTimeout(function () {
      state.semanticPreparationTimer = 0;
      if (!canPrepareSemanticIndex()) return;
      if (Date.now() - state.semanticLastActivity < SEMANTIC_INDEX_IDLE_GRACE_MS) {
        scheduleSemanticPreparation();
        return;
      }
      prepareSemanticBatch();
    }, wait);
  }

  function semanticPreparationIsCurrent(request) {
    return state.semanticActiveRequest === request && request.accountSession === state.accountSession &&
      !state.accountCacheSuspended && document.visibilityState !== "hidden";
  }

  async function prepareSemanticBatch() {
    const request = {
      id: --state.semanticPreparationRequestId,
      indexOnly: true,
      accountSession: state.accountSession,
      accountScope: state.connectionUserID || "sample-preview"
    };
    state.semanticPreparationNeeded = false;
    cancelSemanticWorkerIdleUnload();
    state.semanticWorkerBusy = true;
    state.semanticWorkerRequestId = request.id;
    state.semanticActiveRequest = request;
    try {
      const index = await loadSemanticIndex();
      if (!semanticPreparationIsCurrent(request)) return;
      const prepared = await index.prepareSemanticIndex(searchCorpus(), {
        accountScope: request.accountScope,
        batchNotes: SEMANTIC_FIRST_ANSWER_NOTES,
        batchPassages: SEMANTIC_FIRST_ANSWER_PASSAGES
      });
      if (!semanticPreparationIsCurrent(request)) return;
      if (prepared.stale || !prepared.missing.length || state.semanticLoadingQuery) {
        state.semanticPreparationNeeded ||= !prepared.stale &&
          Boolean(prepared.remainingCount || prepared.missing.length);
        releaseSemanticWorker();
        sendPendingSemanticSearch();
        return;
      }
      if (!prepared.passages.length) {
        await finishSemanticPreparation(request, prepared, []);
        return;
      }
      state.semanticPrepared = prepared;
      const worker = startSemanticWorker();
      if (!worker) return;
      worker.postMessage({ id: request.id, texts: prepared.passages });
      state.semanticWorkerTimer = window.setTimeout(function () {
        if (semanticPreparationIsCurrent(request)) disableSemanticSearch(new Error("Search preparation took too long"));
      }, SEMANTIC_WORKER_TIMEOUT_MS);
    } catch (error) {
      if (semanticPreparationIsCurrent(request)) disableSemanticSearch(error);
    }
  }

  async function finishSemanticPreparation(request, prepared, rows) {
    try {
      const index = await loadSemanticIndex();
      if (!semanticPreparationIsCurrent(request)) return;
      const result = await index.completeSemanticIndex(prepared, rows);
      if (!semanticPreparationIsCurrent(request)) return;
      state.semanticPreparationNeeded ||= !result.stale && result.coverage.remaining > 0;
      releaseSemanticWorker();
      sendPendingSemanticSearch();
    } catch (error) {
      if (semanticPreparationIsCurrent(request)) disableSemanticSearch(error);
    }
  }

  async function finishSemanticResult(request, prepared, rows) {
    try {
      const index = await loadSemanticIndex();
      const completion = await index.completeSemanticQuery(prepared, rows, { deferPassageAnchors: true });
      releaseSemanticWorker();
      if (semanticSearchIsCurrent(request) && !completion.stale && !semanticCorpusMatches(prepared)) {
        state.semanticQueryVectors = null;
        state.semanticPendingRequest = request;
      } else if (semanticSearchIsCurrent(request) && !completion.stale) {
        const results = completion.results || [];
        state.semanticQueryVectors = completion.queryVectors;
        state.semanticScores = new Map(results.map(function (result) { return [result.id, result.score]; }));
        state.semanticPassages = new Map();
        for (const result of results) {
          if (result.winningChunkRange) state.semanticPassages.set(result.id, {
            ...result.winningChunkRange,
            matchProvenance: "semantic",
            chunkerVersion: index.CHUNKER_VERSION
          });
        }
        state.semanticResultRevisions = new Map(results.map(function (result) { return [String(result.id), result.sourceRevision]; }));
        results.forEach(function (result) {
          if (state.semanticPendingNoteIds.has(String(result.id))) state.semanticPendingNoteIds.delete(String(result.id));
        });
        state.semanticProgress = completion.coverage;
        state.semanticSearchQuery = request.normalized;
        state.semanticLoadingQuery = completion.coverage.remaining ? request.normalized : "";
        state.semanticErrorQuery = "";
        rerenderActiveSearch();
        if (completion.coverage.remaining) scheduleNextSemanticBatch(request);
      }
      sendPendingSemanticSearch();
    } catch (error) { disableSemanticSearch(error); }
  }

  async function sendSemanticSearch(request, continuing) {
    if (!semanticSearchIsCurrent(request)) return;
    cancelSemanticWorkerIdleUnload();
    if (state.semanticWorkerBusy) { state.semanticPendingRequest = request; return; }
    state.semanticWorkerBusy = true; state.semanticWorkerRequestId = request.id; state.semanticActiveRequest = request;
    try {
      const notes = searchCorpus();
      if (!notes.length) {
        releaseSemanticWorker();
        if (semanticSearchIsCurrent(request)) {
          state.semanticScores = new Map();
          state.semanticPassages = new Map();
          state.semanticResultRevisions = new Map();
          state.semanticPendingNoteIds = new Set();
          state.semanticSearchQuery = request.normalized; state.semanticLoadingQuery = ""; state.semanticErrorQuery = "";
          rerenderActiveSearch();
        }
        sendPendingSemanticSearch();
        return;
      }
      const index = await loadSemanticIndex();
      if (!semanticSearchIsCurrent(request)) { releaseSemanticWorker(); sendPendingSemanticSearch(); return; }
      const prepared = await index.prepareSemanticQuery(request.query, notes, {
        accountScope: request.accountScope,
        priorityNoteIds: request.priorityNoteIds,
        rankPassages: true,
        batchNotes: continuing ? SEMANTIC_BACKGROUND_BATCH_NOTES : SEMANTIC_FIRST_ANSWER_NOTES,
        batchPassages: continuing ? SEMANTIC_BACKGROUND_BATCH_PASSAGES : SEMANTIC_FIRST_ANSWER_PASSAGES
      });
      if (!semanticSearchIsCurrent(request)) { releaseSemanticWorker(); sendPendingSemanticSearch(); return; }
      state.semanticPrepared = prepared;
      const queryVectors = state.semanticQueryVectors;
      const worker = startSemanticWorker(); if (!worker) return;
      worker.postMessage({
        id: request.id, queryVectors: queryVectors,
        texts: (queryVectors ? [] : prepared.queryTexts).concat(prepared.passages)
      });
      state.semanticWorkerTimer = window.setTimeout(function () {
        if (state.semanticWorkerBusy && state.semanticWorkerRequestId === request.id) disableSemanticSearch(new Error("Search took too long"));
      }, SEMANTIC_WORKER_TIMEOUT_MS);
    } catch (error) { disableSemanticSearch(error); }
  }

  function sendPendingSemanticSearch() {
    const pending = state.semanticPendingRequest; state.semanticPendingRequest = null;
    if (pending) runSemanticSearch(pending);
    else scheduleSemanticPreparation();
  }

  function relatedGroupLabel(query) {
    if (!state.searchItems.some(function (note) { return note && note._related; })) return "";
    const text = semanticProgressText(query);
    return text.indexOf("Related results") === 0 ? text : "";
  }

  function updateSearchResultSelection(scroll) {
    const list = $("expanded-search-results");
    const rows = list.querySelectorAll("[role=option]");
    rows.forEach(function (row, index) {
      const active = index === state.searchActiveIndex;
      row.classList.toggle("is-active", active);
      row.setAttribute("aria-selected", String(active));
    });
    const active = rows[state.searchActiveIndex];
    if (active) {
      list.setAttribute("aria-activedescendant", active.id);
      if (scroll) active.scrollIntoView({ block: "nearest" });
    } else list.removeAttribute("aria-activedescendant");
  }

  function renderSearchResults() {
    if (deferPressedSearchRender()) return;
    const query = state.searchQuery;
    const selected = state.searchItems[state.searchActiveIndex]?.id;
    state.searchItems = searchNotes(query, 100);
    state.searchActiveIndex = selected ? state.searchItems.findIndex(note => note.id === selected) : -1;
    restoreSearchSelection(query);
    const results = $("expanded-search-results");
    const waitingForIndex = Boolean(lexicalIndex && lexicalIndex.isQueryPending());
    const hasResults = !waitingForIndex && state.searchItems.length > 0;
    results.setAttribute("role", hasResults ? "listbox" : "group");
    results.setAttribute("aria-busy", String(waitingForIndex));
    const status = semanticProgressText(query);
    const label = relatedGroupLabel(query);
    const fallback = status.startsWith("Related-note search unavailable") ? status : "";
    const count = state.searchItems.length;
    $("expanded-search-count").textContent = waitingForIndex ? "" :
      count + (count === 1 ? " result" : " results") + (fallback ? ". " + fallback : "");
    if (!hasResults) {
      const normalized = query.toLocaleLowerCase();
      const message = waitingForIndex ? "Searching notes…" : state.semanticLoadingQuery === normalized ? "Looking for related notes…" :
        state.semanticErrorQuery === normalized ? "No exact matches. Related-note search unavailable." : "No notes match this search.";
      results.innerHTML = '<p class="recall-results-status" role="status">' + message + "</p>";
      updateSearchResultSelection(false);
      return;
    }
    let openedRelated = false;
    results.innerHTML = state.searchItems.map(function (note, index) {
      let prefix = "";
      if (note._related && !openedRelated) {
        openedRelated = true;
        prefix = '<div class="search-related-group" role="group" aria-label="Related">' + (label ? '<p class="search-related-label">' + escapeHTML(label) + "</p>" : "");
      }
      const folder = note.folder || "Unfiled";
      const excerpt = note._passageCandidate && note._passageCandidate.excerpt || searchExcerpt(note, query);
      return prefix + '<button id="search-result-' + index + '" class="search-page-row" tabindex="-1" type="button" role="option" aria-selected="false" data-search-note-id="' + escapeHTML(note.id) + '"><span class="search-page-row-title">' + highlightMatch(note.title, query) + '</span><span class="search-page-row-meta"><span class="search-page-row-date">' + escapeHTML(formatDate(new Date(note.updatedAt))) + '</span><span class="search-page-row-excerpt">' + highlightMatch(excerpt, query) + '</span></span><span class="search-page-row-folder"><img src="./icons/folder-stroke.svg" alt="">' + escapeHTML(folder) + "</span></button>";
    }).join("") + (openedRelated ? "</div>" : "");
    if (fallback) {
      const message = document.createElement("p");
      message.className = "recall-results-status";
      message.textContent = fallback;
      results.append(message);
    }
    updateSearchResultSelection(false);
  }

  function browserLibraryOwner() {
    if (state.demo || !state.connectionUserID || state.accountCacheSuspended) return "";
    try {
      return localStorage.getItem("arbor.web.account-id") === state.connectionUserID ? draftAccountKey() : "";
    } catch (_) { return ""; }
  }

  function usesRichComposition() {
    return config.environment === "production" && !state.demo;
  }

  function discoverPrivateRichNotes() {
    if (!richLibrary?.current()) return;
    return richLibrary.discover(!richLibrary.notes.size);
  }

  function prepareRichLibrary() {
    const owner = browserLibraryOwner();
    if (!owner || !usesRichComposition()) return;
    if (richReady && richOwner === owner) return richReady;
    richOwner = owner;
    const current = () => richReady === ready && browserLibraryOwner() === owner;
    const ready = import("./rich-document/composition.mjs").then(adapter => {
      if (!current()) return;
      richLibrary = adapter.compositionLibrary({ owner, current,
        historyAuthor: accountDisplayName,
        filingRevision: (id, before, after, folder, created) => {
          if (current()) void rememberFilingRevision("rich-note-" + id,before,after,folder,created,state.accountSession);
        },
        historyError: id => updateNoteVersionView("rich-note-" + id, null, "History couldn’t be saved here. Arbor will retry."),
        async writeHistory(id, event) {
          const context = await getNoteVersionContext();
          if (!current() || !context?.current() || context.scope !== owner) throw new Error("The note history account changed.");
          const name = "rich-note-" + id;
          if (event.stage) { await context.store.stageOriginal(name, event.stage); return; }
          const entry = event.keep ? await context.store.keep(name, event.keep, true) :
            await context.store.capture(name, event.version, null, event.revision);
          if (context.current()) {
            updateNoteVersionView(name, entry);
            if (entry.pendingScope) queueNoteVersionSync(0);
          }
        },
        mergeText: window.ArborNoteSync.mergeText,
        preferLocalEdit: window.ArborNoteSync.preferLocalEdit,
        canReconcile: id => activeRichNote?.id !== id || state.editor?.canPaintRich?.(),
        paintReconciled: (id, document) => {
          if (activeRichNote?.id === id) state.editor.replaceRichDocument(document);
        },
        notice: message => showToast(message, true),
        changed: name => {
          if (activeRichNote && !richLibrary.notes.has("rich-note-" + activeRichNote.id)) selectNote(null);
          refreshLexicalIndex(name);
          renderNotes();
          if (activeRichNote && !$("about-note-panel").hidden) renderAboutPanel();
        } });
      refreshLexicalIndex();
      renderNotes();
      return richLibrary;
    }).catch(error => {
      if (current()) richReady = null;
      throw error;
    });
    richReady = ready;
    return ready;
  }

  async function openRichComposition(id, folder, request, options) {
    const owner = browserLibraryOwner();
    try {
      if (activeRichNote?.id === id) return true;
      if (!(await prepareEditorNavigation())) return false;
      const library = await prepareRichLibrary();
      if (!library?.current() || owner !== browserLibraryOwner()) throw new Error("The private rich-note store is unavailable.");
      if (request !== noteOpenRequest) return false;
      if (config.attachmentPreview === true && !attachmentModule) {
        try { attachmentModule = await import("./attachments/editor.mjs"); }
        catch { if (request === noteOpenRequest) showToast("Attachment controls couldn’t load. You can still edit this note.", true); }
      }
      if (!library.current() || request !== noteOpenRequest) return false;
      const handle = await library.open(id, folder, options?.creationOrigin);
      if (!library.current() || request !== noteOpenRequest || (richInputProblem && !persistRichInput())) { handle.close(); return false; }
      selectNote(null);
      activeRichNote = handle;
      $("note-actions-button").hidden = false;
      if (folder === "") {
        firstFilingHandle = handle;
        filingUI?.start(handle);
      }
      const name = "rich-note-" + id;
      const note = library.notes.get(name);
      state.listCursor = name;
      prepareNoteTabOpen(name, folder !== undefined ? "new" : options?.tabIntent);
      if (!options?.skipHistory) recordNoteHistory(name);
      state.showingArchive = false;
      $("empty-state").hidden = true;
      $("note-workspace").hidden = false;
      // The first line lives in the editable document and supplies its list title.
      $("note-title").hidden = true;
      $("note-title").readOnly = true;
      $("note-title").value = note.title;
      fitTitle();
      renderNoteDate(note);
      createEditor("", handle.document);
      renderNotes();
      if (window.matchMedia("(max-width: 760px)").matches) frame.classList.add("mobile-note-open", "mobile-editor-open");
      $("note-body").focus();
      return true;
    } catch (error) {
      if (owner === browserLibraryOwner()) showToast(readableError(error), true);
      return false;
    }
  }

  function persistRichInput(historyOptions) {
    try {
      const change = activeRichNote.edit(readRichDocument());
      if (change) richAttachments?.edited();
      if (change && activeRichNote === firstFilingHandle && currentAutoFilingPreference().enabled) {
        const handle = activeRichNote;
        void filingControlsReady().then(ui => { if (activeRichNote === handle) ui.edited(handle); }).catch(() => {});
      }
      if (change) {
        const target = "rich-note-" + activeRichNote.id;
        recordUndoAction({ kind: "rich-editor", target, ...change, label: historyOptions?.label || "Edit note",
          groupKey: historyOptions?.groupKey === null ? "" : "rich-editor:" + target });
      }
      richInputProblem = false;
      const note = richLibrary.notes.get("rich-note-" + activeRichNote.id);
      if ($("note-title").value !== note.title) { $("note-title").value = note.title; fitTitle(); }
      return true;
    } catch (error) {
      richInputProblem = true;
      showToast(readableError(error), true);
      return false;
    }
  }

  async function openCapture() {
    captureActiveNoteVersion();
    if (state.showingArchive) {
      state.showingArchive = false;
      state.selectedFolder = "";
      renderAll();
    }
    if (captureDraft?.opening) return;
    if (!captureDraft) {
      const draft = { id: crypto.randomUUID().toUpperCase(), folder: "", owner: browserLibraryOwner(),
        submitted: false, attempted: false, busy: false, opening: true };
      captureDraft = draft;
      $("capture-input").value = "";
      $("capture-status").textContent = "";
      if (draft.owner) {
        let claim;
        try { claim = await (await loadAccountCache()).claimCapture(localStorage, navigator.locks, draft.owner, draft.id); }
        catch (_) { /* Capture still works in memory when browser storage is unavailable. */ }
        if (captureDraft !== draft || browserLibraryOwner() !== draft.owner) {
          claim?.release();
          if (captureDraft === draft) clearCapture();
          return;
        }
        draft.claim = claim;
        if (claim?.stored) {
          const stored = claim.stored;
          draft.id = stored.id;
          draft.folder = stored.submitted || stored.attempted ? stored.folder : "";
          draft.submitted = stored.submitted === true;
          draft.attempted = stored.attempted === true;
          draft.retryOnReconnect = stored.retryOnReconnect === true;
          draft.persistedText = stored.text;
          $("capture-input").value = stored.text;
          $("capture-status").textContent = "Recovered from this browser. Press Enter to save.";
        } else if (!claim) {
          $("capture-status").textContent = "This browser can only keep this capture in the current tab.";
        }
      }
      // Resume a pre-update capture under its original ID, including a submission
      // whose iCloud acknowledgement may still be outstanding.
      if (usesRichComposition() && !draft.claim?.stored) {
        draft.claim?.release();
        captureDraft = null;
        return openRichComposition(draft.id.toLowerCase(), draft.folder, ++noteOpenRequest, { creationOrigin: "capture" });
      }
      draft.opening = false;
    }
    resizeCaptureInput();
    if (!$("capture-dialog").open) $("capture-dialog").showModal();
    window.requestAnimationFrame(function () { $("capture-input").focus(); });
  }

  function persistCapture(draft) {
    if (!draft.claim) return false;
    if (browserLibraryOwner() !== draft.owner) { clearCapture(); return false; }
    const text = $("capture-input").value;
    try {
      if (text.trim()) {
        const { id, folder, attempted, submitted, retryOnReconnect } = draft;
        localStorage.setItem(draft.claim.key, JSON.stringify({ id, folder, text, attempted, submitted, retryOnReconnect }));
      } else localStorage.removeItem(draft.claim.key);
      draft.persistedText = text;
      return true;
    } catch (_) { return false; }
  }

  function resizeCaptureInput() {
    const dialog = $("capture-dialog");
    const previousHeight = dialog.open ? dialog.offsetHeight : 0;
    if (captureResizeAnimation) {
      captureResizeAnimation.cancel();
      captureResizeAnimation = null;
    }
    const input = $("capture-input"); input.style.height = "auto";
    const height = Math.min(input.scrollHeight, parseFloat(getComputedStyle(input).maxHeight) || input.scrollHeight);
    input.style.height = height + "px";
    const bar = dialog.querySelector(".quick-dialog-bar");
    const nextHeight = Math.max(parseFloat(getComputedStyle(bar).minHeight) || 0, height + 30);
    bar.style.height = nextHeight + "px";
    if (!dialog.open || previousHeight <= 0 || Math.abs(nextHeight - previousHeight) < 1 ||
        typeof dialog.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rootStyle = getComputedStyle(document.documentElement);
    const rawDuration = rootStyle.getPropertyValue("--motion-duration-short").trim();
    const numericDuration = Number.parseFloat(rawDuration);
    const duration = numericDuration ? numericDuration * (rawDuration.endsWith("ms") ? 1 : 1000) : 350;
    const easing = rootStyle.getPropertyValue("--ease-standard").trim() || "ease-out";
    const animation = dialog.animate(
      [{ height: previousHeight + "px" }, { height: nextHeight + "px" }],
      { duration: duration, easing: window.CSS && CSS.supports("animation-timing-function", easing) ? easing : "ease-out" }
    );
    captureResizeAnimation = animation;
    animation.onfinish = function () { if (captureResizeAnimation === animation) captureResizeAnimation = null; };
  }

  function clearCapture() {
    if (captureDraft?.claim) {
      try { localStorage.removeItem(captureDraft.claim.key); } catch (_) {}
      captureDraft.claim.release();
    }
    captureDraft = null;
    $("capture-input").value = "";
    $("capture-input").readOnly = false;
    $("capture-status").textContent = "";
    if ($("capture-dialog").open) $("capture-dialog").close();
  }

  function hasUnsavedCapture() {
    return Boolean(captureDraft && $("capture-input").value.trim());
  }

  async function commitCapture() {
    const draft = captureDraft;
    const input = $("capture-input");
    if (!draft || draft.busy || !input.value.trim()) return;
    draft.busy = true;
    draft.attempted = true;
    draft.retryOnReconnect = true;
    persistCapture(draft);
    if (draft !== captureDraft) return;
    input.readOnly = true;
    $("capture-status").textContent = "Saving…";
    try {
      await createNote(input.value, true, undefined, { draft });
    } catch (error) {
      if (draft === captureDraft) {
        const retained = persistCapture(draft);
        if (draft === captureDraft) $("capture-status").textContent = readableError(error) +
          (retained ? " Your capture is saved unencrypted in this browser." : " Keep this tab open to preserve your text.");
      }
    } finally {
      if (draft === captureDraft) {
        draft.busy = false;
        input.readOnly = false;
      }
    }
  }

  let searchInvoker = null;

  function sizeSearchField() {
    const input = $("global-search-input");
    const measure = $("search-measure");
    measure.textContent = input.value || input.placeholder;
    $("search-form").style.setProperty("--search-text-width", measure.offsetWidth + "px");
  }

  function openSearch(invoker = document.activeElement) {
    if ($("search-dialog").open) closeSearchResults(false);
    const input = $("global-search-input");
    if (input.hidden) searchInvoker = invoker;
    closeMobileNavigation();
    input.hidden = false;
    sizeSearchField();
    $("search-open").setAttribute("aria-expanded", "true");
    input.focus({ preventScroll: true });
  }

  function collapseSearchField({ clear = false, restoreFocus = true } = {}) {
    const input = $("global-search-input");
    input.hidden = true;
    if (clear) {
      input.value = "";
      $("search-measure").textContent = "";
    }
    $("search-open").setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      const target = searchInvoker?.getClientRects().length && !searchInvoker.closest("[inert]") ? searchInvoker : $("search-open");
      target.focus({ preventScroll: true });
    }
    searchInvoker = null;
  }

  function positionSearchResults() {
    const dialog = $("search-dialog");
    if (!dialog.open) return;
    const editor = $("note-pane").getBoundingClientRect();
    const workspace = frame.getBoundingClientRect();
    const pane = editor.width ? editor : workspace;
    const scale = workspace.width / frame.offsetWidth || 1;
    dialog.style.setProperty("--search-center", (pane.left + pane.width / 2) / scale + "px");
    dialog.style.setProperty("--search-pane-width", pane.width / scale + "px");
  }

  function openSearchResults(query) {
    const text = String(query || "").trim();
    if (!text) return;
    const dialog = $("search-dialog");
    state.searchQuery = text;
    state.searchActiveIndex = -1;
    state.searchItems = [];
    $("search-results-query").textContent = "“" + text + "”";
    if (!dialog.open) dialog.showModal();
    positionSearchResults();
    const list = $("expanded-search-results");
    list.scrollTop = 0;
    scheduleSemanticSearch(text);
    renderSearchResults();
    scheduleCloudKitTitleSearch(text);
    list.focus({ preventScroll: true });
  }

  function closeSearchResults(restoreFocus = true) {
    const dialog = $("search-dialog");
    if (!dialog.open) return;
    dialog.close();
    const results = $("expanded-search-results");
    results.replaceChildren();
    results.removeAttribute("aria-activedescendant");
    $("search-results-query").textContent = "";
    $("expanded-search-count").textContent = "";
    state.searchQuery = "";
    state.searchItems = [];
    state.searchActiveIndex = -1;
    state.searchRestoreSelection = null;
    searchPress = null;
    searchRenderPending = false;
    scheduleCloudKitTitleSearch("");
    scheduleSemanticSearch("");
    if (restoreFocus) openSearch();
  }

  function restoreSearchSelection(query) {
    const visit = state.searchRestoreSelection;
    if (!visit) return;
    if (visit.query.trim() === query) {
      const index = state.searchItems.findIndex(item => item.id === visit.recordName);
      if (index === -1) return;
      state.searchActiveIndex = index;
    }
    state.searchRestoreSelection = null;
  }

  // Browser history contains only an opaque key. Terms and note identities
  // stay in this tab and are discarded on library or account changes.
  function rememberSearchVisit(recordName) {
    const key = crypto.randomUUID();
    const query = state.searchQuery;
    if (state.searchVisits.size >= 32) state.searchVisits.delete(state.searchVisits.keys().next().value);
    state.searchVisits.set(key, { query, recordName });
    window.history.replaceState({ ...window.history.state, arborSearchVisit: key, view: "results" }, "");
    window.history.pushState({ ...window.history.state, view: "note" }, "");
  }

  window.addEventListener("popstate", function (event) {
    const entry = event.state;
    const visit = entry && state.searchVisits.get(entry.arborSearchVisit);
    if (!visit) return;
    if (entry.view === "note") {
      openSearchResult(visit.recordName, true);
      return;
    }
    openSearch();
    $("global-search-input").value = visit.query;
    sizeSearchField();
    state.searchRestoreSelection = visit;
    openSearchResults(visit.query);
  });

  function openSearchResult(recordName, fromHistory) {
    const result = state.searchItems.find(function (item) { return item.id === recordName; });
    if (result && !fromHistory && $("search-dialog").open) rememberSearchVisit(recordName);
    const candidate = result && result._passageCandidate;
    const session = state.accountSession;
    closeSearchResults(false);
    collapseSearchField({ clear: true, restoreFocus: false });
    arborsBeta?.leave();
    state.showingArchive = false;
    state.showingUnfiled = false;
    state.selectedFolder = "";
    openNote(recordName).then(async function (opened) {
      if (!opened || !candidate || !accountSessionCurrent(session)) { renderAll(); return; }
      const note = state.notes.find(function (item) { return item.recordName === recordName; });
      if (!note || !accountSessionCurrent(session)) { renderAll(); return; }
      const index = window.ArborPassageAnchor;
      let anchor = candidate.range ? null : candidate;
      if (!anchor && candidate.range && typeof candidate.body === "string") {
        try {
          anchor = await index.createPassageAnchor({
            noteId: recordName,
            body: candidate.body,
            start: candidate.range.start,
            end: candidate.range.end,
            chunkerVersion: candidate.range.chunkerVersion,
            matchProvenance: candidate.range.matchProvenance
          });
        } catch (_) { anchor = null; }
      }
      if (!anchor || !accountSessionCurrent(session)) { renderAll(); return; }
      if (state.selectedRecordName !== recordName) return;
      const body = currentEditorBodyMarkdown();
      const resolved = await index.resolvePassageAnchor(anchor, {
        exists: true,
        noteId: recordName,
        archived: isArchived(note.record),
        body: body
      });
      if (!accountSessionCurrent(session) || state.selectedRecordName !== recordName || $("search-dialog").open) return;
      if (currentEditorBodyMarkdown() !== body) {
        showToast("This passage changed while the note was opening.", true);
        return;
      }
      if (resolved.resolutionStatus === "resolved") {
        if (!selectSearchPassage(resolved)) showToast("The note opened, but its current Markdown could not place this passage exactly.", true);
      } else if (resolved.resolutionStatus !== "archived") {
        showToast(resolved.resolutionStatus === "ambiguous"
          ? "This passage now appears in more than one place. The note is open without a highlight."
          : "This passage changed since search. The note is open without an approximate highlight.", true);
      }
      renderAll();
    });
  }

  const TYPING_CARET = "\u200b";

  function typedCaretText(node) {
    const value = node.nodeValue || "";
    return node.parentElement?.hasAttribute("data-typing-caret") ? value.replace(TYPING_CARET, "") : value;
  }

  function textWithLineBreaks(node) {
    if (node.nodeType === Node.TEXT_NODE) return typedCaretText(node);
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "BR") return "\n";
    return Array.from(node.childNodes || []).map(textWithLineBreaks).join("");
  }

  function inlineFormatDelimiters(node) {
    if (["STRONG", "B"].includes(node.tagName)) return ["**", "**"];
    if (["EM", "I"].includes(node.tagName)) return ["*", "*"];
    if (node.tagName === "CODE") return ["`", "`"];
    if (["S", "DEL", "STRIKE"].includes(node.tagName)) return ["~~", "~~"];
    const footer = node.closest("#note-body[data-rich-footer]")?.dataset.richFooter;
    if (!footer || (node.tagName === "SPAN" && !footer.includes(RICH_FONT_FOOTER))) return ["", ""];
    return richMarkDelimiters(node.tagName, node.dataset.arborColor, node.dataset.arborFont) || ["", ""];
  }

  function renderEditableMarkdown(body, markdown) {
    body.dataset.richFooter = state.nativeSchema ? "" : splitRichMarkdown(markdown).footer;
    body.innerHTML = markdownHTML(markdown, !state.nativeSchema) || "<p><br></p>";
  }

  function placeEditorCaretAtEnd(body) {
    const selection = window.getSelection();
    if (!selection) return;
    const paragraph = body.firstChild;
    if (body.childNodes.length === 1 && paragraph.nodeName === "P" &&
        paragraph.childNodes.length === 1 && paragraph.firstChild.nodeName === "BR") {
      selection.collapse(paragraph, 0);
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(body);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function inlineMarkdown(node) {
    if (node.nodeType === Node.TEXT_NODE) return typedCaretText(node);
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    if (node.tagName === "BR") return "\n";
    const value = Array.from(node.childNodes).map(inlineMarkdown).join("");
    if (!value.replace(/[\s\u00a0]/g, "")) return value;
    if (node.tagName === "A") {
      const href = safeMarkdownHref(node.getAttribute("href"));
      if (!href) return value;
      const destination = node.getAttribute("data-markdown-destination") || href;
      const title = node.getAttribute("data-markdown-title-source");
      return "[" + value + "](" + destination + (title ? " " + title : "") + ")";
    }
    const [open, close] = inlineFormatDelimiters(node);
    return open + value + close;
  }

  function syncDuplicateTitleHeading(body, title) {
    if (!body) return;
    body.querySelectorAll("[data-arbor-duplicate-title-heading]").forEach(function (heading) {
      heading.removeAttribute("data-arbor-duplicate-title-heading");
      heading.removeAttribute("aria-hidden");
    });
    const firstContentBlock = Array.from(body.childNodes).find(function (node) {
      if (node.nodeType === Node.TEXT_NODE) return Boolean(String(node.nodeValue || "").trim());
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      if (node.tagName === "P" && !String(node.textContent || "").trim()) return false;
      return true;
    });
    if (!firstContentBlock || firstContentBlock.nodeType !== Node.ELEMENT_NODE || firstContentBlock.tagName !== "H1") return;
    const headingText = String(firstContentBlock.textContent || "").replace(/\s+/g, " ").trim();
    const titleText = firstLineTitle(title).replace(/\s+/g, " ").trim();
    if (headingText && headingText === titleText) {
      firstContentBlock.setAttribute("data-arbor-duplicate-title-heading", "true");
      firstContentBlock.setAttribute("aria-hidden", "true");
    }
  }

  function markdownForEditorBlock(block) {
    if (block.nodeType === Node.TEXT_NODE) return (block.nodeValue || "").replace(/\u00a0/g, " ").trim();
    if (block.nodeType !== Node.ELEMENT_NODE) return "";
    if (block.tagName === "UL" || block.tagName === "OL") {
      const items = Array.from(block.children).filter(function (item) { return item.tagName === "LI"; }).map(function (item) {
        const checkbox = item.querySelector('input[type="checkbox"]');
        const content = Array.from(item.childNodes).filter(function (child) { return child !== checkbox; }).map(inlineMarkdown).join("").replace(/\n/g, " ").trim();
        return {
          checkbox: Boolean(checkbox),
          checked: Boolean(checkbox && checkbox.checked),
          content: content,
          indentation: item.dataset.indent,
          number: item.dataset.number
        };
      });
      return serializeMarkdownList({
        tagName: block.tagName,
        marker: block.dataset.marker,
        delimiter: block.dataset.delimiter,
        indentation: block.dataset.indent,
        start: block.getAttribute("start"),
        items: items
      });
    }
    const raw = inlineMarkdown(block).replace(/\u00a0/g, " ");
    if (block.dataset.listLiteral && raw.startsWith(block.dataset.listLiteral)) return raw;
    const value = raw.trim();
    if (/^H[1-3]$/.test(block.tagName)) return "#".repeat(Number(block.tagName[1])) + " " + value;
    if (block.tagName === "BLOCKQUOTE") return value.split("\n").map(function (line) { return "> " + line; }).join("\n");
    return value;
  }

  function bodyMarkdownParts(body) {
    const blockTags = new Set(["BLOCKQUOTE", "DIV", "H1", "H2", "H3", "OL", "P", "UL"]);
    const blocks = [];
    let inlineNodes = [];
    function flushInlineRun() {
      if (!inlineNodes.length) return;
      const markdown = inlineNodes.map(inlineMarkdown).join("").replace(/\u00a0/g, " ").trim();
      if (markdown) blocks.push({ node: null, markdown: markdown });
      inlineNodes = [];
    }
    Array.from(body.childNodes).forEach(function (node) {
      if (node.nodeType === Node.ELEMENT_NODE && blockTags.has(node.tagName)) {
        flushInlineRun();
        blocks.push({ node: node, markdown: markdownForEditorBlock(node) });
      } else inlineNodes.push(node);
    });
    flushInlineRun();
    let noteText = "";
    const parts = [];
    blocks.forEach(function (block, index) {
      if (index) {
        const previousTag = blocks[index - 1].node?.tagName;
        const continues = block.node?.dataset.listContinuation === "line" && (previousTag === "UL" || previousTag === "OL");
        noteText += continues ? "\n" : "\n\n";
      }
      const start = noteText.length;
      if (block.node && block.markdown) parts.push({ node: block.node, markdown: block.markdown, start: start, end: start + block.markdown.length });
      noteText += block.markdown;
    });
    return { noteText: noteText + (body.dataset.richFooter || ""), parts: parts };
  }

  function bodyMarkdown(body) {
    return bodyMarkdownParts(body).noteText;
  }

  function inlineMarkdownWithOffsets(root, prefix) {
    const offsets = new WeakMap();
    let markdown = prefix || "";
    function visit(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const value = typedCaretText(node).replace(/\u00a0/g, " ");
        const positions = [];
        for (let index = 0; index <= value.length; index += 1) positions.push(markdown.length + index);
        offsets.set(node, positions);
        markdown += value;
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.tagName === "BR") {
        offsets.set(node, [markdown.length, markdown.length + 1]);
        markdown += "\n";
        return;
      }
      const linkHref = node.tagName === "A" ? safeMarkdownHref(node.getAttribute("href")) : null;
      const linkDestination = linkHref ? (node.getAttribute("data-markdown-destination") || linkHref) : "";
      const linkTitle = linkHref ? node.getAttribute("data-markdown-title-source") : "";
      const marker = linkHref ? ["[", "](" + linkDestination + (linkTitle ? " " + linkTitle : "") + ")"]
        : inlineFormatDelimiters(node);
      const positions = [markdown.length + marker[0].length];
      markdown += marker[0];
      Array.from(node.childNodes).forEach(function (child) {
        visit(child);
        positions.push(markdown.length);
      });
      markdown += marker[1];
      if (positions.length > 1) positions[positions.length - 1] = markdown.length;
      offsets.set(node, positions);
    }
    const rootPositions = [markdown.length];
    Array.from(root.childNodes).forEach(function (child) {
      visit(child);
      rootPositions.push(markdown.length);
    });
    offsets.set(root, rootPositions);
    return { markdown: markdown, offsets: offsets };
  }

  function listItemMarkdownBlock(body, item) {
    const list = item && item.parentElement;
    if (!list || !["UL", "OL"].includes(list.tagName)) return null;
    const parts = bodyMarkdownParts(body);
    const part = parts.parts.find(function (candidate) { return candidate.node === list; });
    if (!part) return null;
    const rows = Array.from(list.children).filter(function (child) { return child.tagName === "LI"; });
    const index = rows.indexOf(item);
    if (index < 0) return null;
    const serialized = inlineMarkdownWithOffsets(item, "");
    const leading = serialized.markdown.length - serialized.markdown.trimStart().length;
    const content = serialized.markdown.replace(/\n/g, " ").trim();
    if (!content) return null;
    const lines = part.markdown.split("\n");
    const line = lines[index];
    if (line == null) return null;
    const contentStart = line.indexOf(content);
    if (contentStart < 0) return null;
    const lineStart = lines.slice(0, index).reduce(function (sum, value) { return sum + value.length + 1; }, 0);
    return {
      markdown: content,
      start: part.start + lineStart + contentStart,
      toOffset: function (node, requestedOffset) {
        const positions = serialized.offsets.get(node);
        if (!positions) return null;
        const offset = Math.max(0, Math.min(positions.length - 1, Number(requestedOffset) || 0));
        const local = Math.max(0, Math.min(content.length, positions[offset] - leading));
        return part.start + lineStart + contentStart + local;
      }
    };
  }

  function searchMarkdownPoint(root, requestedOffset) {
    const requested = Number(requestedOffset);
    if (!root || !Number.isInteger(requested) || requested < 0) return null;
    const source = currentEditorBodyMarkdown();
    let normalizedSource = "";
    const normalizedToSource = [0];
    for (let index = 0; index < source.length; index += 1) {
      if (source[index] === "\r") {
        if (source[index + 1] === "\n") { normalizedSource += "\n"; index += 1; }
        if (source[index] === "\n") normalizedToSource.push(index + 1);
        else normalizedToSource[normalizedToSource.length - 1] = index + 1;
        continue;
      }
      normalizedSource += source[index];
      normalizedToSource.push(index + 1);
    }
    let normalizedOffset = -1;
    for (let index = 0; index < normalizedToSource.length; index += 1) {
      if (normalizedToSource[index] === requested) { normalizedOffset = index; break; }
    }
    if (normalizedOffset < 0) return null;
    const parts = bodyMarkdownParts(root).parts;
    let sourceCursor = 0;
    for (const part of parts) {
      if (!part.markdown) continue;
      const sourceStart = normalizedSource.indexOf(part.markdown, sourceCursor);
      if (sourceStart < 0) continue;
      sourceCursor = sourceStart + part.markdown.length;
      const sourceLocal = normalizedOffset - sourceStart;
      if (sourceLocal < 0 || sourceLocal > part.markdown.length) continue;
      if (part.node.tagName === "UL" || part.node.tagName === "OL") {
        for (const item of Array.from(part.node.children).filter(function (child) { return child.tagName === "LI"; })) {
          const mapping = listItemMarkdownBlock(root, item);
          if (!mapping || sourceLocal < mapping.start - part.start || sourceLocal > mapping.start - part.start + mapping.markdown.length) continue;
          const serialized = inlineMarkdownWithOffsets(item, "");
          const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode;
            const positions = serialized.offsets.get(node) || [];
            for (let offset = 0; offset < positions.length; offset += 1) {
              if (mapping.toOffset(node, offset) - part.start === sourceLocal) return { node: node, offset: offset };
            }
          }
        }
        continue;
      }

      const prefix = /^H[1-3]$/.test(part.node.tagName) ? "#".repeat(Number(part.node.tagName[1])) + " " : "";
      const serialized = inlineMarkdownWithOffsets(part.node, prefix);
      const inner = serialized.markdown.slice(prefix.length);
      const leading = inner.length - inner.trimStart().length;
      const quote = part.node.tagName === "BLOCKQUOTE";
      const walker = document.createTreeWalker(part.node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const positions = serialized.offsets.get(node) || [];
        for (let offset = 0; offset < positions.length; offset += 1) {
          let local;
          if (quote) {
            const content = inner.slice(leading).trimEnd();
            const plainOffset = Math.max(0, positions[offset] - leading);
            const lineCount = (content.slice(0, plainOffset).match(/\n/g) || []).length;
            local = 2 + plainOffset + lineCount * 2;
          } else if (prefix) {
            local = prefix.length + Math.max(0, positions[offset] - prefix.length - leading);
          } else local = Math.max(0, positions[offset] - leading);
          if (local === sourceLocal) return { node: node, offset: offset };
        }
      }
    }
    return null;
  }

  function selectSearchPassage(anchor) {
    const root = $("note-body");
    const start = searchMarkdownPoint(root, anchor.start);
    const end = searchMarkdownPoint(root, anchor.end);
    if (!start || !end) return false;
    try {
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      const target = start.node.parentElement;
      if (target && target.scrollIntoView) target.scrollIntoView({ block: "center", behavior: "smooth" });
      return true;
    } catch (_) { return false; }
  }

  function editorNodePath(root, node) {
    if (!root || !node || (node !== root && !root.contains(node))) return null;
    const path = [];
    let current = node;
    while (current && current !== root) {
      const parent = current.parentNode;
      if (!parent) return null;
      path.push(Array.prototype.indexOf.call(parent.childNodes, current));
      current = parent;
    }
    return current === root ? path.reverse() : null;
  }

  function resolveEditorNodePath(root, path) {
    let current = root;
    for (const index of path || []) {
      if (!current || !current.childNodes || !current.childNodes[index]) return null;
      current = current.childNodes[index];
    }
    return current;
  }

  function editorTextOffset(root, node, offset) {
    if (!root || !node || (node !== root && !root.contains(node))) return null;
    try {
      const range = document.createRange();
      range.selectNodeContents(root);
      range.setEnd(node, offset);
      return range.toString().length;
    } catch (_) { return null; }
  }

  function editorPointAtTextOffset(root, requestedOffset) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let remaining = Math.max(0, Number(requestedOffset) || 0);
    let last = null;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      last = node;
      if (remaining <= node.length) return { node: node, offset: remaining };
      remaining -= node.length;
    }
    return last ? { node: last, offset: last.length } : { node: root, offset: root.childNodes.length };
  }

  function restoreEditorTextSelection(root, saved) {
    if (!root || !saved) return false;
    const anchor = editorPointAtTextOffset(root, saved.anchorTextOffset);
    const focus = editorPointAtTextOffset(root, saved.focusTextOffset);
    try {
      const selection = window.getSelection();
      selection.removeAllRanges();
      if (typeof selection.setBaseAndExtent === "function") {
        selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
      } else {
        const range = document.createRange();
        range.setStart(anchor.node, anchor.offset);
        range.setEnd(focus.node, focus.offset);
        selection.addRange(range);
      }
      return true;
    } catch (_) { return false; }
  }

  function captureCorrectionSelection(root) {
    // Keep caret recovery inside its paragraph/list item; a whole-editor text
    // offset aliases the end of one block with a following empty block.
    const selection = window.getSelection();
    if (!selection || !selection.anchorNode || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return null;
    function capturePoint(node, offset) {
      const block = editorBlockForNode(root, node);
      const textOffset = editorTextOffset(block, node, offset);
      return {
        blockPath: proofreadingBlockPath(block, root),
        nodePath: editorNodePath(block, node),
        nodeType: node.nodeType,
        offset: offset,
        textOffset: textOffset
      };
    }
    return {
      anchor: capturePoint(selection.anchorNode, selection.anchorOffset),
      focus: capturePoint(selection.focusNode, selection.focusOffset)
    };
  }

  function restoreCorrectionSelection(root, saved) {
    if (!root || !saved || !saved.anchor || !saved.focus) return false;
    function resolvePoint(point) {
      const block = proofreadingElementAtPath(root, point.blockPath || []);
      if (!block) return null;
      let node = resolveEditorNodePath(block, point.nodePath || []);
      let offset = Number(point.offset) || 0;
      if (node && node.nodeType === point.nodeType) {
        offset = Math.max(0, Math.min(offset, node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length));
        if (editorTextOffset(block, node, offset) === point.textOffset) return { node: node, offset: offset };
      }
      const fallback = editorPointAtTextOffset(block, point.textOffset);
      return fallback ? { node: fallback.node, offset: fallback.offset } : null;
    }
    const anchor = resolvePoint(saved.anchor);
    const focus = resolvePoint(saved.focus);
    if (!anchor || !focus) return false;
    try {
      const selection = window.getSelection();
      selection.removeAllRanges();
      if (typeof selection.setBaseAndExtent === "function") {
        selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
      } else {
        const range = document.createRange();
        range.setStart(anchor.node, anchor.offset);
        range.setEnd(focus.node, focus.offset);
        selection.addRange(range);
      }
      return true;
    } catch (_) { return false; }
  }

  function captureEditorSelection(root) {
    const selection = window.getSelection();
    if (!selection || !selection.anchorNode || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return null;
    return {
      anchorPath: editorNodePath(root, selection.anchorNode),
      anchorOffset: selection.anchorOffset,
      focusPath: editorNodePath(root, selection.focusNode),
      focusOffset: selection.focusOffset,
      anchorTextOffset: editorTextOffset(root, selection.anchorNode, selection.anchorOffset),
      focusTextOffset: editorTextOffset(root, selection.focusNode, selection.focusOffset)
    };
  }

  function restoreEditorSelection(root, saved) {
    if (!root || !saved) return false;
    const anchor = resolveEditorNodePath(root, saved.anchorPath);
    const focus = resolveEditorNodePath(root, saved.focusPath);
    if (!anchor || !focus) return restoreEditorTextSelection(root, saved);
    const boundOffset = function (node, offset) { return Math.max(0, Math.min(Number(offset) || 0, node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length)); };
    try {
      const selection = window.getSelection();
      selection.removeAllRanges();
      if (typeof selection.setBaseAndExtent === "function") {
        selection.setBaseAndExtent(anchor, boundOffset(anchor, saved.anchorOffset), focus, boundOffset(focus, saved.focusOffset));
      } else {
        const range = document.createRange();
        range.setStart(anchor, boundOffset(anchor, saved.anchorOffset));
        range.setEnd(focus, boundOffset(focus, saved.focusOffset));
        selection.addRange(range);
      }
      return true;
    } catch (_) { return false; }
  }

  function captureEditorHistorySnapshot(options) {
    if (!state.selectedRecordName || !state.editor) return null;
    const opts = options || {};
    const title = $("note-title");
    const body = $("note-body");
    const active = document.activeElement;
    const isTitleFocused = active === title;
    const record = state.selectedRecord;
    const selectedNote = state.notes.find(function (item) { return item.recordName === state.selectedRecordName; });
    const generatedTitle = normalizedTitle(fieldValue(record, "generatedTitle") || firstLineTitle(fieldValue(record, "text")));
    const displayedTitle = normalizedTitle(title ? title.value : "");
    return {
      recordName: state.selectedRecordName,
      title: title ? title.value : "",
      body: String((opts.editorBodyChanged || state.bodyDirty || !selectedNote ? state.editor.getMarkdown() : selectedNote.editorBody) || ""),
      userTitle: displayedTitle === generatedTitle ? null : displayedTitle,
      focused: isTitleFocused ? "title" : (active === body || (body && body.contains(active)) ? "body" : "other"),
      titleSelection: isTitleFocused ? { start: title.selectionStart, end: title.selectionEnd, direction: title.selectionDirection } : null,
      bodySelection: body ? captureEditorSelection(body) : null
    };
  }

  function sameEditorContent(left, right) {
    return Boolean(left && right && left.recordName === right.recordName && left.title === right.title && left.body === right.body);
  }

  function restoreEditorSnapshotSelection(snapshot, fallbackSnapshot) {
    if (!snapshot && !fallbackSnapshot) return;
    const fallback = fallbackSnapshot || {};
    if (snapshot && snapshot.focused === "title") {
      const title = $("note-title");
      title.focus({ preventScroll: true });
      const saved = snapshot.titleSelection || (fallback.focused === "title" ? fallback.titleSelection : null);
      if (saved) {
        const start = Math.max(0, Math.min(title.value.length, Number(saved.start) || 0));
        const end = Math.max(start, Math.min(title.value.length, Number(saved.end) || start));
        title.setSelectionRange(start, end, saved.direction || "none");
      }
    } else if ((!snapshot || snapshot.focused !== "body") && fallback.focused === "title") {
      const title = $("note-title");
      title.focus({ preventScroll: true });
      if (fallback.titleSelection) {
        const start = Math.max(0, Math.min(title.value.length, Number(fallback.titleSelection.start) || 0));
        const end = Math.max(start, Math.min(title.value.length, Number(fallback.titleSelection.end) || start));
        title.setSelectionRange(start, end, fallback.titleSelection.direction || "none");
      }
    } else if ((snapshot && snapshot.focused === "body") || fallback.focused === "body") {
      const body = $("note-body");
      if (body) {
        body.focus({ preventScroll: true });
        const saved = snapshot && snapshot.focused === "body" && snapshot.bodySelection
          ? snapshot.bodySelection
          : fallback.bodySelection;
        if (!restoreEditorSelection(body, saved)) placeEditorCaretAtEnd(body);
      }
    }
  }

  function editorTitleValue(note) {
    if (note.title !== "Untitled") return note.title;
    if (state.pendingNewNoteRecords.has(note.recordName) && !note.editorBody) return "";
    if (note.body || fieldValue(note.record, "userTitle") || fieldValue(note.record, "generatedTitle")) return note.title;
    return "";
  }

  function fitTitle() {
    const title = $("note-title");
    title.style.height = "auto";
    title.style.height = Math.max(44, title.scrollHeight) + "px";
  }

  function editorBlockForNode(body, node) {
    let element = node && (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
    while (element && element !== body) {
      if (["P", "DIV", "LI", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6"].includes(element.tagName)) return element;
      element = element.parentElement;
    }
    return body;
  }

  function editorCaretContext(body) {
    const selection = window.getSelection();
    if (!selection || !selection.isCollapsed || !selection.anchorNode || !body.contains(selection.anchorNode)) return null;
    const block = editorBlockForNode(body, selection.anchorNode);
    const before = document.createRange(); before.selectNodeContents(block); before.setEnd(selection.anchorNode, selection.anchorOffset);
    const after = document.createRange(); after.selectNodeContents(block); after.setStart(selection.anchorNode, selection.anchorOffset);
    return { selection: selection, block: block, before: textWithLineBreaks(before.cloneContents()), after: textWithLineBreaks(after.cloneContents()) };
  }

  function matchTypedPrefix(marker) {
    if (window.ArborMarkdownTyping) return window.ArborMarkdownTyping.matchPrefix(marker);
    // The settings module loads independently. Preserve the original five
    // defaults on a fresh installation, and never bypass a saved preference.
    try { if (localStorage.getItem("arbor.web.markdown-typing.v1") !== null) return null; }
    catch (_) { return null; }
    const match = /^([ \t]*)(?:([-*+])|([0-9]+)([.)]))$/.exec(marker);
    return match && { indentation: match[1], marker: match[2] || match[4], digits: match[3] || "" };
  }

  function insideTypedFence(prefix) {
    return Boolean(prefix.split("\n").reduce(markdownFence, ""));
  }

  function typedBlockPart(body, block, parts) {
    return block === body
      ? { start: 0, end: parts.noteText.length - (body.dataset.richFooter || "").length }
      : parts.parts.find(function (entry) { return entry.node === block; });
  }

  function typedLiteralSnapshot(parts, start, end, literal, inline) {
    const before = captureEditorHistorySnapshot({ editorBodyChanged: true });
    if (!before) return null;
    before.body = parts.noteText.slice(0, start) + literal + parts.noteText.slice(end);
    // Keep the existing history field readable for saved list undo entries.
    before.listLiteral = { start, text: literal, inline };
    return before;
  }

  function makeTypedChecklistItem(item, checked) {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = checked;
    checkbox.contentEditable = "false";
    checkbox.setAttribute("aria-label", "Checklist item");
    const text = document.createElement("span");
    text.appendChild(document.createElement("br"));
    item.parentElement.dataset.checklist = "true";
    item.replaceChildren(checkbox, text);
    return text;
  }

  function tryFormatTypedPrefix(body, typed, selection) {
    const block = editorBlockForNode(body, selection.anchorNode);
    const bullet = block.tagName === "LI" && block.parentElement.tagName === "UL" && block.parentElement.parentElement === body;
    if (!bullet && (!["P", "DIV"].includes(block.tagName) || (block !== body && block.parentElement !== body))) return null;
    const literal = block.textContent.replace(/\u00a0/g, " ");
    const caretOffset = editorTextOffset(block, selection.anchorNode, selection.anchorOffset);
    if (caretOffset === null || /[\r\n]/.test(literal)) return null;
    const prefix = literal.slice(0, caretOffset);
    if (!prefix.endsWith(" ")) return null;
    const marker = prefix.slice(0, -1);
    const matched = matchTypedPrefix(marker);
    if (!matched || !typed.endsWith(marker.slice(matched.indentation.length) + " ")) return null;

    const heading = /^#{1,3}$/.test(matched.marker);
    const headingWithText = heading && caretOffset < literal.length;
    if (caretOffset < literal.length && !headingWithText) return null;
    const anchor = selection.anchorNode.nodeType === Node.ELEMENT_NODE ? selection.anchorNode : selection.anchorNode.parentElement;
    if (headingWithText && anchor?.closest("a, code, pre, [contenteditable=false]")) return null;
    // A heading can keep the paragraph's inline content. Other prefixes
    // still require an empty marker block, apart from a final browser BR.
    const contentNodes = headingWithText ? block.querySelectorAll("*") : block.childNodes;
    if (Array.from(contentNodes).some(function (child) {
      return child.nodeType !== Node.TEXT_NODE && !(child.tagName === "BR" && child === block.lastChild) &&
        !(headingWithText && /^(A|B|CODE|DEL|EM|I|MARK|S|SPAN|STRIKE|STRONG|U)$/.test(child.tagName));
    })) return null;

    const task = matched.id === "checkOpen" || matched.id === "checkDone";
    if (bullet && !task) return null;
    if (activeRichNote && matched.indentation) return null;
    let before;
    if (!activeRichNote) {
      const parts = bodyMarkdownParts(body);
      const part = typedBlockPart(body, bullet ? block.parentElement : block, parts);
      if (!part || insideTypedFence(parts.noteText.slice(0, part.start))) return null;
      if (bullet) {
        const candidate = parts.noteText.indexOf(marker.trim(), part.start);
        if (candidate < part.start || candidate >= part.end ||
            candidate !== parts.noteText.lastIndexOf(marker.trim(), part.end - marker.trim().length)) return null;
        before = typedLiteralSnapshot(parts, candidate, candidate + marker.trim().length, literal, true);
      } else if (headingWithText) {
        const source = inlineMarkdownWithOffsets(block, "");
        // Empty text nodes can remain before the first styled run.
        const first = editorPointAtTextOffset(block, 1);
        const start = source.offsets.get(first.node)?.[first.offset - 1];
        const end = source.offsets.get(selection.anchorNode)?.[selection.anchorOffset];
        const blockMarkdown = parts.noteText.slice(part.start, part.end);
        if (end - start !== prefix.length || source.markdown.slice(start, end) !== prefix) return null;
        if (source.markdown !== blockMarkdown && source.markdown.trimEnd() !== blockMarkdown) return null;
        before = typedLiteralSnapshot(parts, part.start + start, part.start + end, prefix, true);
      } else before = typedLiteralSnapshot(parts, part.start, part.end, literal, false);
      if (!before) return null;
    }

    if (bullet) {
      selection.collapse(makeTypedChecklistItem(block, matched.id === "checkDone"), 0);
      return { label: "Format task", groupKey: null, literalBefore: before };
    }

    if (heading || matched.marker === ">") {
      if (matched.indentation) return null;
      const blockTag = heading ? "h" + matched.marker.length : "blockquote";
      const formatted = document.createElement(blockTag);
      if (headingWithText) {
        const markerRange = document.createRange();
        markerRange.selectNodeContents(block);
        markerRange.setEnd(selection.anchorNode, selection.anchorOffset);
        markerRange.deleteContents();
        while (block.firstChild) formatted.appendChild(block.firstChild);
      } else formatted.appendChild(document.createElement("br"));
      if (block === body) body.replaceChildren(formatted); else block.replaceWith(formatted);
      selection.collapse(formatted, 0);
      return { label: heading ? "Format heading" : "Format quote", groupKey: null, literalBefore: before };
    }

    const list = document.createElement(matched.digits ? "ol" : "ul");
    list.dataset.indent = matched.indentation;
    const item = document.createElement("li");
    if (matched.digits) {
      list.setAttribute("start", matched.digits.replace(/^0+(?=\d)/, ""));
      list.dataset.delimiter = matched.marker;
      item.dataset.number = matched.digits;
    } else list.dataset.marker = task ? matched.marker[0] : matched.marker;
    list.appendChild(item);
    let caret = item;
    if (task) caret = makeTypedChecklistItem(item, matched.id === "checkDone");
    else item.appendChild(document.createElement("br"));
    if (block === body) body.replaceChildren(list); else block.replaceWith(list);
    selection.collapse(caret, 0);
    return { label: list.dataset.checklist ? "Format task" : "Format list", groupKey: null, literalBefore: before };
  }

  // Browsers otherwise inherit the preceding inline style when typing at
  // its right edge. This caret placeholder never becomes Markdown.
  function placeTypedPairCaret(formatted) {
    placePlainTypingCaret(formatted.parentNode, formatted.nextSibling);
  }

  function placePlainTypingCaret(container, before) {
    const boundary = document.createElement("span");
    boundary.dataset.typingCaret = "";
    boundary.textContent = TYPING_CARET;
    container.insertBefore(boundary, before);
    window.getSelection().collapse(boundary.firstChild, 1);
  }

  function clearTypedPairCaret(body, beforeDelete) {
    const boundary = body.querySelector("[data-typing-caret]");
    if (!boundary) return;
    const selection = window.getSelection();
    const active = selection?.isCollapsed && boundary.contains(selection.anchorNode);
    const prefix = active && selection.anchorNode.nodeType === Node.TEXT_NODE
      ? selection.anchorNode.data.slice(0, selection.anchorOffset).replace(TYPING_CARET, "").length : 0;
    const text = document.createTextNode(boundary.textContent.replace(TYPING_CARET, ""));
    const previous = boundary.previousSibling;
    boundary.replaceWith(text);
    if (active && beforeDelete && previous?.lastChild?.nodeType === Node.TEXT_NODE) {
      selection.collapse(previous.lastChild, previous.lastChild.length);
      return previous.lastChild;
    }
    if (active) selection.collapse(text, Math.min(text.length, prefix));
  }

  const TYPED_INLINE_TAGS = {
    bold: "strong", italic: "em", code: "code", strike: "s", underline: "u", highlight: "mark"
  };

  function tryFormatTypedPair(body, typed, selection) {
    if (!window.ArborMarkdownTyping) return null;
    const node = selection.anchorNode;
    if (node.nodeType !== Node.TEXT_NODE) return null;
    const block = editorBlockForNode(body, node);
    const parent = node.parentElement;
    if (parent !== block && !(block.tagName === "LI" && parent.tagName === "SPAN" &&
        parent.parentElement === block && block.parentElement.dataset.checklist === "true")) return null;
    if (block.closest("pre, code, [contenteditable=false]")) return null;

    const source = node.data.replace(/\u00a0/g, " ");
    const end = selection.anchorOffset;
    const matched = window.ArborMarkdownTyping.matchPair(source, end, typed);
    if (!matched) return null;
    const tag = TYPED_INLINE_TAGS[matched.id];
    const rich = tag === "u" || tag === "mark";
    if (!activeRichNote && rich && state.nativeSchema) return null;
    let before;
    if (!activeRichNote) {
      const top = block.closest("ul, ol, blockquote") || block;
      const parts = bodyMarkdownParts(body);
      const part = typedBlockPart(body, top, parts);
      if (!part || insideTypedFence(parts.noteText.slice(0, part.start))) return null;
      const offsets = inlineMarkdownWithOffsets(top, "").offsets.get(node);
      // A checklist, heading or list number adds a source prefix ahead of the
      // text. The containing line's text still needs an unambiguous source match.
      const literal = source.slice(matched.start, end);
      if (!offsets) return null;
      const at = part.start + offsets[matched.start];
      const headingLength = /^H[1-3]$/.test(top.tagName) ? Number(top.tagName[1]) + 1 : 0;
      const direct = at + headingLength - (source.length - source.trimStart().length);
      let candidate = direct;
      if (top.tagName === "BLOCKQUOTE" || top.tagName === "UL" || top.tagName === "OL" ||
          parts.noteText.slice(direct, direct + literal.length) !== literal) {
        candidate = parts.noteText.indexOf(literal, part.start);
        if (parts.noteText.lastIndexOf(literal, part.end - literal.length) !== candidate) return null;
      }
      if (candidate < part.start || candidate + literal.length > part.end) return null;
      if (insideTypedFence(parts.noteText.slice(0, candidate))) return null;
      // Opting into the format must never reinterpret existing literal tags.
      if (rich && !body.dataset.richFooter &&
          /<\/?(?:u|mark)(?:[\s>])|<!-- arbor-format:/.test(parts.noteText)) return null;
      before = typedLiteralSnapshot(parts, candidate, candidate + literal.length, literal, true);
      if (!before) return null;
    }

    const formatted = document.createElement(tag);
    if (tag === "mark") formatted.dataset.arborColor = "yellow";
    formatted.textContent = matched.content;
    node.splitText(end);
    const delimiters = node.splitText(matched.start);
    delimiters.replaceWith(formatted);
    if (rich && !body.dataset.richFooter) body.dataset.richFooter = "\n" + RICH_FOOTER;
    const pairCaret = { offset: editorTextOffset(body, formatted.firstChild, formatted.firstChild.length), tag };
    placeTypedPairCaret(formatted);
    return { label: "Format " + matched.id, groupKey: null, literalBefore: before, pairCaret };
  }

  // Only a contiguous run of real typing can trigger a conversion. Scanning
  // existing text would reinterpret pasted, imported or composed characters.
  function trackMarkdownTyping(body) {
    let typed = "", node = null, offset = 0, insertion = null;
    let composing = false, committedComposition = false;
    const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
    function reset() { typed = ""; node = null; insertion = null; }
    function checkCaret() {
      const selection = window.getSelection();
      if (!selection || !selection.isCollapsed || selection.anchorNode !== node || selection.anchorOffset !== offset) reset();
    }
    body.addEventListener("beforeinput", function (event) {
      checkCaret();
      const commit = committedComposition;
      committedComposition = false;
      const selection = window.getSelection();
      const data = event.data;
      if (composing || commit || event.isComposing || !selection || !selection.isCollapsed ||
          event.inputType !== "insertText" || !data || /[\r\n]/.test(data) ||
          (graphemes ? graphemes.segment(data).containing(0).segment !== data : [...data].length !== 1)) {
        reset(); return;
      }
      insertion = data;
    });
    body.addEventListener("compositionstart", function () { reset(); composing = true; });
    body.addEventListener("compositionend", function () { reset(); composing = false; committedComposition = true; });
    for (const type of ["blur", "pointerdown", "paste", "drop", "cut"]) body.addEventListener(type, reset);
    body.addEventListener("keydown", function (event) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey && event.key === " " ||
          /^(?:Arrow|Home$|End$|PageUp$|PageDown$|Escape$|Tab$)/.test(event.key)) reset();
    });
    document.addEventListener("selectionchange", checkCaret);
    window.addEventListener("arbor-markdown-typing-changed", reset);
    return {
      reset,
      destroy() {
        document.removeEventListener("selectionchange", checkCaret);
        window.removeEventListener("arbor-markdown-typing-changed", reset);
      },
      observe(event) {
        const selection = window.getSelection();
        if (insertion === null || event.inputType !== "insertText" || event.isComposing ||
            event.data !== insertion || !selection || !selection.isCollapsed) { reset(); return null; }
        typed += insertion;
        insertion = null;
        node = selection.anchorNode;
        offset = selection.anchorOffset;
        const history = (event.data === " " && tryFormatTypedPrefix(body, typed, selection)) ||
          (window.ArborMarkdownTyping?.canClosePair(event.data) && tryFormatTypedPair(body, typed, selection));
        if (history) reset();
        return history;
      }
    };
  }

  function updateListItemIndent(item, nextIndent) {
    item.dataset.indent = String(nextIndent || "");
    const level = Math.ceil(item.dataset.indent.length / 2);
    item.dataset.indentLevel = String(level);
    item.style.marginLeft = level ? (level * 1.35) + "em" : "";
    item.style.listStyleType = item.parentElement.tagName === "OL" ? (level === 1 ? "lower-alpha" : level === 2 ? "lower-roman" : "decimal") : (level === 1 ? "circle" : level === 2 ? "square" : "disc");
  }

  function removeOneListIndent(indentation) {
    if (indentation.endsWith("\t")) return indentation.slice(0, -1);
    return indentation.slice(0, Math.max(0, indentation.length - 2));
  }

  function indentListItem(item, direction) {
    const list = item.parentElement;
    if (activeRichNote) {
      const selection = window.getSelection();
      const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
      if (direction > 0) {
        const previous = item.previousElementSibling;
        if (!previous) return false;
        let nested = previous.lastElementChild;
        if (nested?.tagName !== list.tagName || nested.dataset.checklist !== list.dataset.checklist) {
          nested = list.cloneNode(false);
          nested.removeAttribute("start");
          previous.append(nested);
        }
        nested.append(item);
      } else {
        const parentItem = list.parentElement.closest("li");
        if (!parentItem) return false;
        if (item.nextElementSibling) {
          const tail = list.cloneNode(false);
          while (item.nextElementSibling) tail.append(item.nextElementSibling);
          item.append(tail);
        }
        parentItem.after(item);
        if (!list.children.length) list.remove();
      }
      if (anchorNode?.isConnected && focusNode?.isConnected) selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
      scheduleSave();
      return true;
    }
    const indentation = item.dataset.indent != null ? item.dataset.indent : (list.dataset.indent || "");
    if (direction < 0 && !indentation.length) return false;
    updateListItemIndent(item, direction < 0 ? removeOneListIndent(indentation) : indentation + "  ");
    scheduleSave();
    return true;
  }

  function continueListItemIndent(item) {
    const list = item.parentElement;
    const indentation = item.dataset.indent != null ? item.dataset.indent : (list.dataset.indent || "");
    window.requestAnimationFrame(function () {
      const selection = window.getSelection();
      const anchor = selection && selection.anchorNode;
      const element = anchor && (anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement);
      const nextItem = element && element.closest ? element.closest("li") : null;
      if (!nextItem || nextItem === item || nextItem.parentElement !== list || nextItem.previousElementSibling !== item) return;
      if (list.tagName === "OL" && nextItem.dataset.number === item.dataset.number) delete nextItem.dataset.number;
      if (nextItem.dataset.indent == null || nextItem.dataset.indent === indentation) updateListItemIndent(nextItem, indentation);

      const previousCheckbox = item.querySelector('input[type="checkbox"]');
      const nextCheckbox = nextItem.querySelector('input[type="checkbox"]');
      if (previousCheckbox && nextCheckbox) nextCheckbox.checked = false;
      else if (previousCheckbox) {
        const checkbox = previousCheckbox.cloneNode(false);
        checkbox.checked = false;
        nextItem.insertBefore(checkbox, nextItem.firstChild);
      }
      scheduleSave();
    });
  }

  function exitEmptyListItem(item) {
    const list = item.parentElement;
    const parent = list.parentElement;
    const afterList = list.cloneNode(false);
    while (item.nextElementSibling) afterList.appendChild(item.nextElementSibling);
    item.remove();
    const paragraph = document.createElement("p"); paragraph.appendChild(document.createElement("br"));
    if (list.children.length) parent.insertBefore(paragraph, list.nextSibling);
    else { parent.insertBefore(paragraph, list); list.remove(); }
    if (afterList.children.length) parent.insertBefore(afterList, paragraph.nextSibling);
    const caret = document.createRange(); caret.selectNodeContents(paragraph); caret.collapse(true);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(caret);
  }

  function continueFromEmptyListItem(item) {
    if (indentListItem(item, -1)) return;
    exitEmptyListItem(item);
    scheduleSave();
  }

  function removeSelectedStrikethrough(body, selection) {
    if (!body || !selection || selection.isCollapsed || !selection.rangeCount) return false;
    const range = selection.getRangeAt(0);
    const elementForNode = function (node) { return node && (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement); };
    const start = elementForNode(range.startContainer);
    const end = elementForNode(range.endContainer);
    const startMark = start && start.closest ? start.closest("s, del, strike") : null;
    const endMark = end && end.closest ? end.closest("s, del, strike") : null;
    if (!startMark || startMark !== endMark || !body.contains(startMark)) return false;

    const fullRange = document.createRange();
    fullRange.selectNodeContents(startMark);
    try {
      if (fullRange.compareBoundaryPoints(Range.START_TO_START, range) < 0 ||
          fullRange.compareBoundaryPoints(Range.END_TO_END, range) > 0) return false;
    } catch (_) { return false; }

    const saved = captureEditorSelection(body);
    const parent = startMark.parentNode;
    if (!saved || !parent) return false;
    const contents = document.createDocumentFragment();
    while (startMark.firstChild) contents.appendChild(startMark.firstChild);
    startMark.replaceWith(contents);
    parent.normalize();
    restoreEditorTextSelection(body, saved);
    return true;
  }

  function resetConsumedInlineFormats(body, event, typedPairText) {
    const deleting = /^delete(?:Content|Word|SoftLine|HardLine)/.test(event.inputType);
    if (!event.cancelable || event.isComposing ||
        (!deleting && !(event.inputType === "insertText" && event.data))) return;
    const selection = window.getSelection();
    if (!selection?.rangeCount || (!deleting && selection.isCollapsed)) return;
    const target = event.getTargetRanges?.()[0];
    const range = selection.getRangeAt(0).cloneRange();
    if (typedPairText?.length) {
      // The preceding typed format's caret placeholder was just removed.
      // The browser's original target pointed into that placeholder.
      const end = typedPairText.length;
      const start = typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(typedPairText.data).containing(end - 1).index
        : end - Array.from(typedPairText.data).pop().length;
      range.setStart(typedPairText, start);
    } else if (target && body.contains(target.startContainer) && body.contains(target.endContainer)) {
      range.setStart(target.startContainer, target.startOffset);
      range.setEnd(target.endContainer, target.endOffset);
    }
    if (range.collapsed || !body.contains(range.commonAncestorContainer)) return;
    const block = editorBlockForNode(body, range.startContainer);
    if (block !== editorBlockForNode(body, range.endContainer)) return;
    const marks = block.querySelectorAll("b, strong, i, em, s, del, strike, u, code, mark, font, span[style], span[data-arbor-font]");
    if (!marks.length) return;
    const start = editorTextOffset(block, range.startContainer, range.startOffset);
    const end = editorTextOffset(block, range.endContainer, range.endOffset);
    if (start === null || end === null || start >= end) return;
    const consumed = Array.from(marks).filter(function (mark) {
      if (mark.tagName === "SPAN" && !mark.dataset.arborFont && !Array.from(mark.style).some(property =>
        /^(?:color|background(?:-color)?|font(?:-[\w-]+)?|text-decoration(?:-[\w-]+)?|caret-color)$/.test(property))) return false;
      const length = mark.textContent.length;
      if (!length || !range.intersectsNode(mark)) return false;
      const offset = editorTextOffset(block, mark, 0);
      return offset !== null && start <= offset && end >= offset + length;
    });
    if (!consumed.length || range.cloneContents().querySelector("p, div, li, ol, ul, h1, h2, h3, blockquote, img, input, [contenteditable=false]")) return;

    // Native deletion can retain the removed markup's typing style, even
    // after the browser has removed every styled element from the DOM.
    event.preventDefault();
    range.deleteContents();
    const caret = document.createTextNode("");
    range.insertNode(caret);
    for (const mark of consumed.reverse()) {
      if (!mark.isConnected || mark.textContent) continue;
      mark.replaceWith(...mark.childNodes);
    }
    const replacement = deleting ? "" : event.data;
    caret.data = replacement;
    if (!block.textContent && !block.querySelector("br")) block.appendChild(document.createElement("br"));
    selection.collapse(caret, replacement.length);
    body.dispatchEvent(new InputEvent("input", {
      bubbles: true, inputType: event.inputType, data: deleting ? null : replacement
    }));
  }

  const INSPECTOR_MARKS = {
    bold: "b,strong",
    italic: "i,em",
    underline: "u",
    strike: "s,del,strike",
    code: "code",
    highlight: "mark[data-arbor-color]",
    font: "span[data-arbor-font]"
  };
  const INSPECTOR_INLINE_MARKS = Object.values(INSPECTOR_MARKS).join(",");
  let inspectorSelection = null;

  function liveInspectorRange(body) {
    const selection = window.getSelection();
    if (!body || !selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    return body.contains(range.commonAncestorContainer) ? range : null;
  }

  function focusedInspectorSelection(body) {
    const saved = inspectorSelection;
    if (!saved || saved.body !== body || saved.recordName !== state.selectedRecordName) return null;
    const focus = document.activeElement;
    return focus === $("note-actions-button") || $("about-note-panel").contains(focus) ? saved : null;
  }

  function rememberInspectorSelection() {
    const body = $("note-body");
    if (focusedInspectorSelection(body)) return;
    const range = liveInspectorRange(body);
    if (range) inspectorSelection = {
      body, recordName: state.selectedRecordName, range: range.cloneRange(), text: range.toString()
    };
    else if (!body || document.activeElement === body) inspectorSelection = null;
  }

  function currentInspectorRange(body) {
    const saved = inspectorSelection;
    if (!focusedInspectorSelection(body)) {
      const live = liveInspectorRange(body);
      if (live) return live;
    }
    if (saved?.body !== body || saved.recordName !== state.selectedRecordName ||
        saved.range.collapsed || !body.contains(saved.range.commonAncestorContainer) ||
        saved.range.toString() !== saved.text) return null;
    return saved.range;
  }

  function editorTextRuns(range) {
    if (!range) return [];
    const root = range.commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const runs = [];
    for (let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : node.length;
      if (start < end) runs.push({ node, start, end });
    }
    return runs;
  }

  function inspectorTextRuns(range) {
    return editorTextRuns(range).filter(({ node }) =>
      !node.parentElement.closest("a, pre, [contenteditable=false], [data-typing-caret], [data-arbor-duplicate-title-heading]"));
  }

  function lineTextRuns({ node, start, end }) {
    return Array.from(node.data.slice(start, end).matchAll(/[^\r\n]+/g), match => ({
      node, start: start + match.index, end: start + match.index + match[0].length
    }));
  }

  function paintEditorSelection() {
    if (!window.CSS?.highlights || typeof Highlight !== "function") return;
    const body = $("note-body");
    const range = liveInspectorRange(body);
    if (!range) {
      body?.removeAttribute("data-text-selection");
      CSS.highlights.delete("arbor-editor-selection");
      return;
    }
    const highlight = new Highlight();
    for (const { node, start, end } of editorTextRuns(range).flatMap(lineTextRuns)) {
      const textRange = document.createRange();
      textRange.setStart(node, start);
      textRange.setEnd(node, end);
      highlight.add(textRange);
    }
    body?.toggleAttribute("data-text-selection", highlight.size > 0);
    if (highlight.size) CSS.highlights.set("arbor-editor-selection", highlight);
    else CSS.highlights.delete("arbor-editor-selection");
  }

  function inspectorStyleRuns(runs, style) {
    if (style === "clear") return runs;
    return runs.filter(run => run.node.data.slice(run.start, run.end).trim() &&
      (style === "code" || !run.node.parentElement.closest("code")));
  }

  function inspectorFont(run) {
    return run.node.parentElement.closest(INSPECTOR_MARKS.font)?.dataset.arborFont || "";
  }

  function syncAboutFormatting() {
    const panel = $("about-formatting");
    if (panel.hidden || $("about-note-panel").hidden) return;
    const runs = inspectorTextRuns(currentInspectorRange($("note-body")));
    $("about-formatting-hint").hidden = Boolean(runs.length);
    const fontRuns = inspectorStyleRuns(runs, "font");
    const fonts = new Set(fontRuns.map(inspectorFont));
    syncFontChoices($("about-formatting-font"), fonts.size === 1 ? fonts.values().next().value : null,
      !fontRuns.length || state.nativeSchema);
    for (const button of panel.querySelectorAll("[data-inspector-format]")) {
      const style = button.dataset.inspectorFormat;
      const eligible = inspectorStyleRuns(runs, style);
      const selector = INSPECTOR_MARKS[style] || INSPECTOR_INLINE_MARKS;
      const count = eligible.filter(run => run.node.parentElement.closest(selector)).length;
      button.disabled = style === "clear" ? !count : !eligible.length ||
        (state.nativeSchema && (style === "underline" || style === "highlight"));
      if (style !== "clear") button.setAttribute("aria-pressed", count
        ? (count === eligible.length ? "true" : "mixed") : "false");
    }
  }

  // Keep the branches outside the selected text in their original style.
  function isolateInspectorBranch(branch) {
    const parent = branch.parentNode;
    // Proofreading ranges can leave zero-length text nodes on either side.
    // Skip them so removing a style doesn't recreate empty wrappers.
    while (branch.previousSibling?.nodeType === Node.TEXT_NODE && !branch.previousSibling.data) branch.previousSibling.remove();
    while (branch.nextSibling?.nodeType === Node.TEXT_NODE && !branch.nextSibling.data) branch.nextSibling.remove();
    if (branch.previousSibling) {
      const before = parent.cloneNode(false);
      while (parent.firstChild !== branch) before.appendChild(parent.firstChild);
      parent.before(before);
    }
    if (branch.nextSibling) {
      const after = parent.cloneNode(false);
      while (branch.nextSibling) after.appendChild(branch.nextSibling);
      parent.after(after);
    }
    return parent;
  }

  function stripInspectorMarks(text, selector) {
    for (let mark = text.parentElement.closest(selector); mark; mark = text.parentElement.closest(selector)) {
      let branch = text;
      while (branch.parentNode !== mark) branch = isolateInspectorBranch(branch);
      isolateInspectorBranch(branch).replaceWith(branch);
    }
  }

  function addInspectorMark(text, style, font) {
    const tag = style === "font" ? "span" : TYPED_INLINE_TAGS[style];
    const previous = text.previousSibling;
    const next = text.nextSibling;
    const matches = node => node?.nodeName.toLowerCase() === tag &&
      (style !== "highlight" || node.dataset.arborColor === "yellow") &&
      (style !== "font" || node.dataset.arborFont === font);
    if (matches(previous)) {
      previous.appendChild(text);
      if (matches(next)) {
        while (next.firstChild) previous.appendChild(next.firstChild);
        next.remove();
      }
    } else if (matches(next)) next.prepend(text);
    else {
      const mark = document.createElement(tag);
      if (style === "highlight") mark.dataset.arborColor = "yellow";
      if (style === "font") mark.dataset.arborFont = font;
      text.replaceWith(mark);
      mark.appendChild(text);
    }
  }

  function inspectorMarkdownText(markdown) {
    const template = document.createElement("template");
    template.innerHTML = markdownHTML(markdown, !state.nativeSchema);
    return template.content.textContent;
  }

  function applyInspectorFormatting(style, label, font) {
    const body = $("note-body");
    const range = currentInspectorRange(body)?.cloneRange();
    const runs = inspectorStyleRuns(inspectorTextRuns(range), style);
    if (!runs.length) return;
    const selector = INSPECTOR_MARKS[style] || INSPECTOR_INLINE_MARKS;
    const fontChange = style === "font";
    if (fontChange && runs.every(run => inspectorFont(run) === font)) return;
    const remove = fontChange ? !font : style === "clear" || runs.every(run => run.node.parentElement.closest(selector));
    const rich = fontChange || style === "underline" || style === "highlight";
    const parts = bodyMarkdownParts(body);
    const previousMarkdown = parts.noteText;
    if (rich && state.nativeSchema) return;
    if (!remove && style === "code" && runs.some(run => run.node.data.slice(run.start, run.end).includes("`"))) {
      showToast("Select text without backticks to format it as inline code.", true);
      return;
    }
    const startBlock = editorBlockForNode(body, range.startContainer);
    const endBlock = editorBlockForNode(body, range.endContainer);
    const selectedParts = parts.parts.filter(part => range.intersectsNode(part.node));
    if (selectedParts.some(part => insideTypedFence(previousMarkdown.slice(0, part.start)) ||
        /^ {0,3}(?:`{3,}|~{3,})/m.test(part.markdown)) ||
        (startBlock === body && endBlock === body && /^ {0,3}(?:`{3,}|~{3,})/m.test(previousMarkdown))) {
      showToast("Formatting applies to text outside fenced code blocks.", true);
      return;
    }
    const footer = body.dataset.richFooter;
    const wouldInterpretMarks = !footer && /<\/?(?:u|mark)(?:[\s>])|<!-- arbor-format:/.test(previousMarkdown);
    const wouldInterpretFonts = fontChange && !footer?.includes(RICH_FONT_FOOTER) &&
      /<span\s+data-arbor-font|<\/span>/.test(previousMarkdown);
    if (rich && !remove && (wouldInterpretMarks || wouldInterpretFonts)) {
      showToast("This note contains literal markup. Arbor kept its formatting.", true);
      return;
    }
    const live = window.getSelection();
    const backwards = live?.anchorNode === range.endContainer && live.anchorOffset === range.endOffset;
    const start = editorTextOffset(body, range.startContainer, range.startOffset);
    const end = editorTextOffset(body, range.endContainer, range.endOffset);
    const offsets = { anchorTextOffset: backwards ? end : start, focusTextOffset: backwards ? start : end };
    body.focus({ preventScroll: true });
    live.removeAllRanges();
    live.addRange(range);
    const before = captureEditorHistorySnapshot({ editorBodyChanged: true });
    const original = body.cloneNode(true);

    for (const run of runs) {
      if (!remove && (fontChange ? inspectorFont(run) === font : run.node.parentElement.closest(selector))) continue;
      if (!remove && !run.node.data.slice(run.start, run.end).trim()) continue;
      if (run.end < run.node.length) run.node.splitText(run.end);
      const text = run.start ? run.node.splitText(run.start) : run.node;
      if (remove || fontChange) stripInspectorMarks(text, selector);
      else if (style === "code") stripInspectorMarks(text, INSPECTOR_INLINE_MARKS);
      if (!remove) addInspectorMark(text, style, font);
    }
    if (fontChange && !remove) {
      body.dataset.richFooter = footer ? footer.replace(RICH_FOOTER, RICH_FONT_FOOTER) : "\n" + RICH_FONT_FOOTER;
    } else if (rich && !remove && !footer) body.dataset.richFooter = "\n" + RICH_FOOTER;
    const nextMarkdown = bodyMarkdown(body);
    const changed = nextMarkdown !== previousMarkdown;
    const supported = !changed || inspectorMarkdownText(nextMarkdown) === inspectorMarkdownText(previousMarkdown);
    if (!supported) {
      body.dataset.richFooter = original.dataset.richFooter || "";
      body.replaceChildren(...original.childNodes);
      showToast("This selection’s formatting can’t be saved as Markdown.", true);
    }
    restoreEditorTextSelection(body, offsets);
    rememberInspectorSelection();
    syncAboutFormatting();
    if (before && changed && supported) {
      scheduleSave(true, { label, groupKey: null, before });
      scheduleProofreading(body);
      scheduleCascadeProofreading(body, 1000);
      renderAboutPanel();
    }
  }

  function applyRichFormat(command) {
    const body = $("note-body");
    const selection = window.getSelection();
    body.focus();
    if (command === "strikeThrough" && removeSelectedStrikethrough(body, selection)) {
      body.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "formatRemove", data: null }));
      return;
    }
    if (command === "checklist") {
      const anchor = selection && selection.anchorNode;
      const element = anchor && (anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement);
      const existing = element && element.closest ? element.closest("ul") : null;
      if (existing && existing.dataset.checklist === "true") {
        existing.removeAttribute("data-checklist"); existing.querySelectorAll('input[type="checkbox"]').forEach(function (checkbox) { checkbox.remove(); });
      } else {
        let list = existing;
        if (!list) {
          document.execCommand("insertUnorderedList", false);
          const next = window.getSelection().anchorNode;
          list = next && (next.nodeType === Node.ELEMENT_NODE ? next : next.parentElement).closest("ul");
        }
        if (list) {
          list.dataset.checklist = "true";
          list.querySelectorAll("li").forEach(function (item) {
            if (!item.querySelector('input[type="checkbox"]')) { const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.setAttribute("contenteditable", "false"); checkbox.setAttribute("aria-label", "Checklist item"); item.insertBefore(checkbox, item.firstChild); }
          });
        }
      }
    } else if (command === "code" && selection && selection.rangeCount) {
      const range = selection.getRangeAt(0); const code = document.createElement("code");
      if (range.collapsed) { code.textContent = "code"; range.insertNode(code); range.setStart(code.firstChild, 0); range.setEnd(code.firstChild, 4); }
      else { try { range.surroundContents(code); } catch (_) { document.execCommand("insertHTML", false, "<code>" + escapeHTML(selection.toString()) + "</code>"); } }
      selection.removeAllRanges(); const updated = document.createRange(); updated.selectNodeContents(code); selection.addRange(updated);
    } else document.execCommand(command, false);
    scheduleSave();
  }

  function resetHardReturnFormatting(body) {
    const selection = window.getSelection();
    if (!selection?.isCollapsed || !body.contains(selection.anchorNode)) return;
    let block = editorBlockForNode(body, selection.anchorNode);
    if (block === body || block.closest("pre, [contenteditable=false]")) return;
    const quote = block.parentElement?.closest("blockquote");
    const blockFormats = "blockquote, h1, h2, h3, h4, h5, h6";
    const inlineFormats = INSPECTOR_INLINE_MARKS + ", mark, font, span[style]";
    const previous = block.previousElementSibling;
    const hasBlockStyle = block.matches("p[style], div[style], p[align], div[align]");
    if (!quote && !hasBlockStyle && !block.matches(blockFormats) && !block.querySelector(inlineFormats) &&
        !previous?.matches(blockFormats) && !previous?.querySelector(inlineFormats) &&
        !["bold", "italic", "underline", "strikeThrough"].some(command => document.queryCommandState(command))) return;
    if (quote && block.parentElement === quote) isolateInspectorBranch(block).replaceWith(block);
    if (block.matches(blockFormats)) {
      const paragraph = document.createElement("p");
      paragraph.append(...block.childNodes);
      block.replaceWith(paragraph);
      block = paragraph;
    } else if (block.matches("p, div")) {
      block.removeAttribute("style");
      block.removeAttribute("align");
    }
    const checklist = block.matches("li") && block.parentElement.dataset.checklist === "true";
    const checkbox = checklist && block.querySelector('input[type="checkbox"]');
    if (!block.textContent && !block.querySelector("img, a")) {
      block.replaceChildren();
      if (checkbox) block.append(checkbox);
      block.append(document.createElement("br"));
    }
    placePlainTypingCaret(block, checkbox ? checkbox.nextSibling : block.firstChild);
  }

  function createNoteBody() {
    const body = document.createElement("div");
    body.id = "note-body"; body.className = "note-body"; body.contentEditable = "true";
    body.setAttribute("role", "textbox"); body.setAttribute("aria-label", "Note body"); body.setAttribute("aria-multiline", "true"); body.spellcheck = false;
    return body;
  }

  function createEditor(value, richDocument) {
    inspectorSelection = null;
    cancelAutomaticSpellingContextRequests();
    state.autoCorrectionReturnBoundary = null;
    if (state.editor) { state.editor.destroy(); state.editor = null; }
    const container = $("rich-editor"); container.replaceChildren();
    const body = createNoteBody();
    const handle = activeRichNote;
    const owner = browserLibraryOwner();
    const current = () => richLibrary?.current() && activeRichNote === handle && handle.attachmentPrivate() && browserLibraryOwner() === owner;
    let attachments;
    if (richDocument && handle?.attachmentPrivate() && attachmentModule && config.attachmentPreview === true) {
      attachments = richAttachments = attachmentModule.attachmentEditor({
        account: owner, note: handle.id, current, root: body,
        picker: $("note-attachment-picker"), attach: $("note-attach-button"),
        async originals(entryCurrent) {
          const module = await import("./private-rich-notes.mjs");
          if (!current()) throw new Error("The open note changed.");
          await handle.sync();
          return module.openPrivateAttachmentOriginals(handle.id, entryCurrent);
        },
        change(transform, label) {
          if (!current() || !state.editor?.canPaintRich()) throw new Error("Finish your current edit and try again.");
          const next = transform(readRichDocument());
          const change = handle.edit(next);
          if (change) {
            state.editor.replaceRichDocument(next);
            recordUndoAction({ kind: "rich-editor", target: "rich-note-" + handle.id, ...change, label, groupKey: "" });
            renderAboutPanel();
          }
        },
        notice: message => showToast(message, true)
      });
    }
    const render = doc => richLibrary.editableDocument(body, doc, safeMarkdownHref, typedCaretText);
    const bindDocument = (doc, restored) => attachments ? attachments.bind(doc, render, restored) : render(doc);
    if (richDocument) readRichDocument = bindDocument(richDocument);
    else renderEditableMarkdown(body, value);
    if (!richDocument) syncDuplicateTitleHeading(body, $("note-title") && $("note-title").value);
    const markdownTyping = trackMarkdownTyping(body);
    const onInput = function (event) {
      clearTypedPairCaret(body, false);
      if (event.inputType === "insertParagraph" && !event.isComposing) resetHardReturnFormatting(body);
      // Some engines leave a bare break after Select All and Delete. Give
      // the empty editor the same paragraph structure as a new note.
      if (!event.isComposing && /^delete/.test(event.inputType) &&
          (!body.firstChild || (body.childNodes.length === 1 && body.firstChild.nodeName === "BR"))) {
        body.innerHTML = "<p><br></p>";
        const selection = window.getSelection();
        if (selection && document.activeElement === body) selection.collapse(body.firstChild, 0);
      }
      const typingHistory = markdownTyping.observe(event);
      const autoCorrection = state.autoCorrectionApplying;
      state.autoCorrectionApplying = false;
      const acceptedSuggestion = state.proofreadingAccepting;
      state.proofreadingAccepting = false;
      // Underlines and highlight cleanup mutate the contenteditable. WebKit
      // fires input for that with no input data, but the serialized note did
      // not change. Keep real input events such as a trailing space: Markdown
      // omits that space, but proofreading needs its word boundary.
      if (!autoCorrection && !acceptedSuggestion &&
          (state.proofreadingDomDepth > 0 || (!activeRichNote && event.isTrusted && event.data == null && editorTextUnchanged()))) return;
      if (!event.isComposing) discardStaleProofreadingMarks(body);
      cancelAutomaticSpellingContextRequests();
      const history = autoCorrection
        ? { label: "Auto-correct", groupKey: null }
        : acceptedSuggestion
          ? { label: "Accept suggestion", groupKey: null }
          : null;
      scheduleSave(true, typingHistory || history);
      const returnBoundary = state.autoCorrectionReturnBoundary;
      state.autoCorrectionReturnBoundary = null;
      const trigger = autoCorrection ? null : (autoCorrectionTrigger(body, event) || autoCorrectionReturnTrigger(body, event, returnBoundary));
      if (trigger) {
        const correction = window.ArborAutocorrect.typingCorrection(trigger.word, trigger.before, {
          capitalization: state.preferences.checkSentenceCapitalization,
          spelling: state.preferences.autoCorrectHighConfidence,
          personalWords: dictionaryTerms()
        });
        if (correction && applyAutomaticCorrection(body, resolveAutoCorrectionTarget(body, trigger), correction)) return;
      }
      const spellingTrigger = state.preferences.autoCorrectHighConfidence ? trigger : null;
      scheduleProofreading(body, spellingTrigger ? 0 : undefined, spellingTrigger);
      scheduleCascadeProofreading(body, cascadeDelay(event));
      if (event.isComposing) window.clearTimeout(state.capitalizationContextTimer);
      else scheduleCapitalizationContextCheck(body);
      renderAboutPanel();
    };
    let composing = false;
    if (richDocument) {
      body.addEventListener("compositionstart", () => { composing = true; });
      body.addEventListener("compositionend", () => { composing = false; });
    }
    body.addEventListener("input", onInput);
    body.addEventListener("change", function (event) { if (event.target.matches('input[type="checkbox"]')) scheduleSave(); });
    body.addEventListener("beforeinput", function (event) {
      if (!state.autoCorrectionReturnBoundary && !event.isComposing &&
          (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak")) {
        state.autoCorrectionReturnBoundary = autoCorrectionBoundaryBeforeReturn(body);
      }
      const typedPairText = event.inputType === "deleteContentBackward" ? clearTypedPairCaret(body, true) : null;
      resetConsumedInlineFormats(body, event, typedPairText);
    });
    body.addEventListener("blur", function () { clearTypedPairCaret(body, false); });
    body.addEventListener("keydown", function (event) {
      const correction = event.target && event.target.closest ? event.target.closest("[data-correction-id]") : null;
      if (correction && body.contains(correction) && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        openCorrectionPopover(correction, true, true);
        return;
      }
      if (event.altKey && event.key === "ArrowDown") {
        const selection = window.getSelection();
        const anchor = selection && selection.anchorNode;
        const element = anchor && (anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement);
        const marked = element && element.closest ? element.closest("[data-correction-id]") : null;
        if (marked && body.contains(marked)) {
          event.preventDefault();
          openCorrectionPopover(marked, true, true);
          return;
        }
      }
      state.autoCorrectionReturnBoundary = event.key === "Enter" && !event.isComposing
        ? autoCorrectionBoundaryBeforeReturn(body)
        : null;
      const selection = window.getSelection();
      const anchor = selection && selection.anchorNode;
      const element = anchor && (anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement);
      const item = element && element.closest ? element.closest("li") : null;
      if (event.key === "Tab" && item && body.contains(item)) { event.preventDefault(); indentListItem(item, event.shiftKey ? -1 : 1); return; }
      const emptyListItem = item && body.contains(item) && selection && selection.isCollapsed && !textWithLineBreaks(item).trim();
      if (emptyListItem && ((event.key === "Enter" && !event.shiftKey) || event.key === "Backspace")) {
        event.preventDefault();
        continueFromEmptyListItem(item);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey && item && body.contains(item) && selection.isCollapsed) continueListItemIndent(item);
    });
    body.addEventListener("click", onCorrectionClick);
    container.appendChild(body);
    state.editor = {
      getMarkdown: function () { return bodyMarkdown(body); },
      canPaintRich: () => richDocument && !composing && !richInputProblem && body.isConnected,
      replaceRichDocument: function (document, restoredFiles) {
        const selection = body.contains(body.ownerDocument.activeElement) && captureEditorSelection(body);
        const before = selection && body.textContent;
        const scrollTop = body.scrollTop;
        markdownTyping.reset();
        closeCorrectionPopover(false);
        cancelAutomaticSpellingContextRequests();
        readRichDocument = bindDocument(document, restoredFiles);
        if (selection) {
          if (before === body.textContent) restoreEditorSelection(body, selection);
          else restoreEditorTextSelection(body, richLibrary.remapTextSelection(selection, before, body.textContent));
        }
        body.scrollTop = scrollTop;
        const note = richLibrary.notes.get("rich-note-" + activeRichNote.id);
        $("note-title").value = note.title;
        renderNoteDate(note);
        scheduleProofreading(body, 120);
        scheduleCascadeProofreading(body, 1000);
      },
      replaceMarkdown: function (markdown) {
        markdownTyping.reset();
        const selection = captureEditorSelection(body);
        const wasFocused = document.activeElement === body || body.contains(document.activeElement);
        const scrollTop = body.scrollTop;
        renderEditableMarkdown(body, markdown);
        syncDuplicateTitleHeading(body, $("note-title") && $("note-title").value);
        if (wasFocused) body.focus({ preventScroll: true });
        if (selection) restoreEditorTextSelection(body, selection);
        body.scrollTop = scrollTop;
        scheduleProofreading(body, 120);
        scheduleCascadeProofreading(body, 1000);
      },
      destroy: function () {
        attachments?.close();
        if (richAttachments === attachments) richAttachments = null;
        markdownTyping.destroy();
        body.removeEventListener("input", onInput);
        body.removeEventListener("click", onCorrectionClick);
      }
    };
    state.editorHistoryBaseline = captureEditorHistorySnapshot();
    const worker = ensureProofreadingWorker();
    if (worker) worker.postMessage({ type: "warm" });
    scheduleProofreading(body, 450);
    scheduleCascadeProofreading(body, 1000);
  }

  function ensureProofreadingWorker() {
    if (!proofreadingDictionary || !window.ArborProofreading) return null;
    if (state.proofreadingWorker) return state.proofreadingWorker;
    if (typeof Worker !== "function") return null;
    try {
      const worker = new Worker("./proofreading-worker.js?v=arb-275-contractions", { name: "arbor-local-proofreading" });
      worker.addEventListener("message", onProofreadingMessage);
      worker.addEventListener("error", function (event) {
        console.warn("Local writing suggestions could not start.", event.message || "Worker error");
      });
      state.proofreadingWorker = worker;
      return worker;
    } catch (error) {
      console.warn("Local writing suggestions are unavailable.", error);
      return null;
    }
  }

  function cancelAutomaticSpellingContextRequests() {
    state.automaticSpellingRequests.forEach(function (pending) { window.clearTimeout(pending.timeoutId); });
    state.automaticSpellingRequests.clear();
  }

  const PROOFREADING_EXCLUDED = "code, pre, script, style, [data-proofreading-ignore]";

  function proofreadingTextNodes(body, spellingContinuations) {
    const includeContinuations = Array.isArray(spellingContinuations);
    const show = includeContinuations ? NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT : NodeFilter.SHOW_TEXT;
    const walker = document.createTreeWalker(body, show);
    const nodes = [];
    let continuesSentence = false;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (includeContinuations && node.nodeType === Node.ELEMENT_NODE) {
        if (node.tagName === "BR" || /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DD|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|LI|MAIN|NAV|OL|P|PRE|SECTION|TABLE|TD|TH|TR|UL)$/.test(node.tagName)) {
          continuesSentence = false;
        }
        continue;
      }
      const parent = node.parentElement;
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      if (parent?.closest(PROOFREADING_EXCLUDED)) {
        // The corrected text is still visible, even while its animation
        // excludes it from the spelling pass.
        if (includeContinuations && parent.closest(".correction-applied-highlight")) {
          continuesSentence = window.ArborProofreading.spellingSentenceContinues(node.nodeValue, continuesSentence);
        }
        continue;
      }
      nodes.push(node);
      if (includeContinuations) {
        spellingContinuations.push(continuesSentence);
        continuesSentence = window.ArborProofreading.spellingSentenceContinues(node.nodeValue, continuesSentence);
      }
    }
    return nodes;
  }

  function captureProofreadingSelection(body) {
    const inspector = focusedInspectorSelection(body);
    if (inspector) {
      const range = currentInspectorRange(body);
      return range && { inspector,
        anchorNode: range.startContainer, anchorOffset: range.startOffset,
        focusNode: range.endContainer, focusOffset: range.endOffset };
    }
    const selection = window.getSelection();
    if (!selection || !selection.anchorNode || !body.contains(selection.anchorNode) || !body.contains(selection.focusNode)) return null;
    return {
      anchorNode: selection.anchorNode,
      anchorOffset: selection.anchorOffset,
      focusNode: selection.focusNode,
      focusOffset: selection.focusOffset
    };
  }

  function normalizeProofreadingTextNodes(parent, saved) {
    function normalizedBoundary(children, offset) {
      const end = Math.max(0, Math.min(Number(offset) || 0, children.length));
      let count = 0;
      let previousWasText = false;
      for (let index = 0; index < end; index += 1) {
        const child = children[index];
        if (child.nodeType === Node.TEXT_NODE) {
          if (!previousWasText) count += 1;
          previousWasText = true;
        } else {
          count += 1;
          previousWasText = false;
        }
      }
      return count;
    }

    function mergeChildren(node) {
      const children = Array.from(node.childNodes);
      if (saved && saved.anchorNode === node) saved.anchorOffset = normalizedBoundary(children, saved.anchorOffset);
      if (saved && saved.focusNode === node) saved.focusOffset = normalizedBoundary(children, saved.focusOffset);
      let previousText = null;
      children.forEach(function (child) {
        if (child.nodeType === Node.TEXT_NODE) {
          if (previousText && previousText.parentNode === node) {
            const previousLength = previousText.length;
            if (saved && saved.anchorNode === child) {
              saved.anchorNode = previousText;
              saved.anchorOffset += previousLength;
            }
            if (saved && saved.focusNode === child) {
              saved.focusNode = previousText;
              saved.focusOffset += previousLength;
            }
            previousText.appendData(child.nodeValue || "");
            child.remove();
          } else previousText = child;
        } else {
          previousText = null;
          if (child.nodeType === Node.ELEMENT_NODE) mergeChildren(child);
        }
      });
    }

    mergeChildren(parent);
  }

  function restoreProofreadingSelection(body, saved) {
    if (!saved || !saved.anchorNode || !saved.focusNode || !body.contains(saved.anchorNode) || !body.contains(saved.focusNode)) return;
    function boundOffset(node, offset) {
      const limit = node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length;
      return Math.max(0, Math.min(Number(offset) || 0, limit));
    }
    try {
      const anchorOffset = boundOffset(saved.anchorNode, saved.anchorOffset);
      const focusOffset = boundOffset(saved.focusNode, saved.focusOffset);
      // Moving a DOM Selection into a contenteditable also moves keyboard focus.
      // While the drawer has focus, update only its saved range as marks change.
      if (saved.inspector) {
        const range = document.createRange();
        range.setStart(saved.anchorNode, anchorOffset);
        range.setEnd(saved.focusNode, focusOffset);
        if (range.toString() === saved.inspector.text) saved.inspector.range = range;
        return;
      }
      if (!body.contains(document.activeElement)) return;
      const selection = window.getSelection();
      if (selection.anchorNode === saved.anchorNode && selection.anchorOffset === anchorOffset &&
          selection.focusNode === saved.focusNode && selection.focusOffset === focusOffset) return;
      selection.removeAllRanges();
      if (typeof selection.setBaseAndExtent === "function") {
        selection.setBaseAndExtent(
          saved.anchorNode, anchorOffset, saved.focusNode, focusOffset
        );
      } else {
        const range = document.createRange();
        range.setStart(saved.anchorNode, anchorOffset);
        range.setEnd(saved.focusNode, focusOffset);
        selection.addRange(range);
      }
    } catch (_) {}
  }

  function splitProofreadingTextNode(node, offset, saved) {
    const splitOffset = Math.max(0, Math.min(Number(offset) || 0, node.length));
    const parent = node.parentNode;
    const childIndex = parent ? Array.prototype.indexOf.call(parent.childNodes, node) : -1;
    const remainder = node.splitText(splitOffset);
    if (saved) {
      ["anchor", "focus"].forEach(function (side) {
        const nodeKey = side + "Node";
        const offsetKey = side + "Offset";
        if (saved[nodeKey] === node && saved[offsetKey] > splitOffset) {
          saved[nodeKey] = remainder;
          saved[offsetKey] -= splitOffset;
        } else if (parent && saved[nodeKey] === parent && childIndex >= 0 && saved[offsetKey] > childIndex) {
          // selectNodeContents anchors on the block, not the text node. Each
          // split inserts a sibling, so an offset past this child has to move
          // with it or the selection stops at the new grammar mark.
          saved[offsetKey] += 1;
        }
      });
    }
    return remainder;
  }

  function withProofreadingDom(work) {
    state.proofreadingDomDepth += 1;
    try { return work(); }
    finally { state.proofreadingDomDepth = Math.max(0, state.proofreadingDomDepth - 1); }
  }

  function discardStaleProofreadingMarks(body) {
    if (!state.proofreadingCorrections.size) return;
    const checkedBlocks = new Map();
    const marks = Array.from(body.querySelectorAll("[data-correction-id]")).filter(function (mark) {
      const entry = state.proofreadingCorrections.get(mark.dataset.correctionId);
      if (!entry || entry.marker !== mark || entry.word !== mark.textContent) return true;
      if (!entry.capitalizationContext) return false;
      const { block, text } = entry.capitalizationContext;
      if (!block.contains(mark)) return true;
      if (!checkedBlocks.has(block)) checkedBlocks.set(block, proofreadingBlocks(body, [], block).get(block)?.text);
      return checkedBlocks.get(block) !== text;
    });
    if (marks.length) unwrapProofreadingMarks(body, marks);
    if (state.proofreadingActive && !state.proofreadingActive.marker.isConnected) closeCorrectionPopover(false);
  }

  function unwrapProofreadingMarks(body, marks = body.querySelectorAll("[data-correction-id]")) {
    const active = state.proofreadingActive;
    if (active && Array.prototype.includes.call(marks, active.marker)) closeCorrectionPopover(false);
    withProofreadingDom(function () { unwrapProofreadingMarksNow(body, marks); });
  }

  function unwrapProofreadingMarksNow(body, marks) {
    const saved = captureProofreadingSelection(body);
    marks.forEach(function (mark) {
      if (saved && (saved.anchorNode === mark || saved.focusNode === mark)) {
        const parent = mark.parentNode;
        const index = Array.prototype.indexOf.call(parent.childNodes, mark);
        if (saved.anchorNode === mark) {
          saved.anchorNode = parent;
          saved.anchorOffset = index + saved.anchorOffset;
        }
        if (saved.focusNode === mark) {
          saved.focusNode = parent;
          saved.focusOffset = index + saved.focusOffset;
        }
      }
      mark.replaceWith.apply(mark, Array.from(mark.childNodes));
    });
    // WebKit can move a collapsed contenteditable caret to the start of the
    // editor when Node.normalize() merges text around removed marks. Merge
    // adjacent nodes ourselves and translate DOM points without flattening
    // offsets across paragraphs or empty list rows.
    normalizeProofreadingTextNodes(body, saved);
    restoreProofreadingSelection(body, saved);
  }

  function proofreadingLearningBlocks(item, word, patternKey) {
    const api = state.proofreadingLearningApi;
    const learning = state.proofreadingLearning;
    if (!api || !learning || !item) return false;
    return Boolean(api.suppression(learning, {
      pattern: patternKey,
      word: word,
      transformClass: item.transformClass || item.kind || ""
    }));
  }

  function commitProofreadingLearning(next) {
    const api = state.proofreadingLearningApi;
    if (!api) return;
    state.proofreadingLearning = api.normalizeLearning(next);
    renderLearnedProofreading();
    if (!state.proofreadingLearningStore) return;
    state.proofreadingLearningStore.save(state.proofreadingLearning).catch(function (error) {
      console.warn("Could not save proofreading preferences on this device.", error);
    });
  }

  function proofreadingSingleWord(word) {
    return /^[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*$/u.test(String(word || ""));
  }

  function showIgnoreEverywhere(entry) {
    if (!entry || entry.kind === "capitalization" || entry.kind === "fragment") return false;
    if (!entry.options || !entry.options.length) return false;
    return proofreadingSingleWord(entry.word);
  }

  function ignoredCorrectionKey(text, item) {
    const before = text.slice(Math.max(0, item.start - 18), item.start).replace(/\s+/g, " ");
    // Keep existing capitalization dismissals keyed to the initial.
    const end = item.kind === "capitalization" ? item.start + 1 : item.end;
    const after = text.slice(end, end + 18).replace(/\s+/g, " ");
    return [item.kind, String(item.word).toLocaleLowerCase(), before, after].join("\u001f");
  }

  function automaticTypingEnabled() {
    return window.ArborAutocorrect && (state.preferences.autoCorrectHighConfidence || state.preferences.checkSentenceCapitalization);
  }

  function autoCorrectionTrigger(body, event) {
    if (!automaticTypingEnabled() || !event || event.isComposing || event.inputType !== "insertText" ||
        typeof event.data !== "string" || !/^[\p{White_Space}\p{P}]$/u.test(event.data) || /^['’]$/u.test(event.data)) return null;
    const context = editorCaretContext(body);
    // A delimiter beside an existing one is a spacing edit, not a newly
    // completed word. Leave the surrounding text alone.
    if (!context || /^[ \t\u00a0\p{P}]/u.test(context.after)) return null;
    // The closing bracket of a checked task is part of its Markdown marker.
    // Leave it literal until the following space can format the item.
    if (event.data === "]" && (/^[ \t]*(?:[-*+] +)?\[[xX]\]$/.test(context.before) ||
        matchTypedPrefix(context.before)?.id === "checkDone")) return null;
    const match = context.before.match(/([\p{L}]+(?:['’][\p{L}]+)*)([\p{White_Space}\p{P}])$/u);
    if (!match) return null;
    if (/^['’]$/u.test(match[2])) return null;
    const selection = context.selection;
    const wordStart = context.before.length - match[1].length - match[2].length;
    const before = context.before.slice(0, wordStart);
    if (!window.ArborAutocorrect.safeTypingPrefix(before)) return null;
    const blockText = textWithLineBreaks(context.block);
    if (blockText.slice(wordStart, wordStart + match[1].length + match[2].length) !== match[1] + match[2]) return null;
    const wordPoint = editorPointAtTextWithBreaks(context.block, wordStart, "forward");
    const wordEndPoint = editorPointAtTextWithBreaks(context.block, wordStart + match[1].length);
    if (!wordPoint || !wordEndPoint || wordPoint.node !== wordEndPoint.node || wordPoint.node.nodeType !== Node.TEXT_NODE
        || wordPoint.node.nodeValue.slice(wordPoint.offset, wordEndPoint.offset) !== match[1]) return null;
    const parent = wordPoint.node.parentElement;
    if (parent && parent.closest("a, code, pre, [data-proofreading-ignore]")) return null;
    return {
      word: match[1],
      before: before,
      fullBefore: context.before,
      block: context.block,
      wordStart: wordStart,
      delimiter: match[2],
      boundary: "typed",
      boundaryCaretNode: selection.anchorNode,
      boundaryCaretOffset: selection.anchorOffset,
      boundaryCaretBlock: editorBlockForNode(body, selection.anchorNode)
    };
  }

  function autoCorrectionBoundaryBeforeReturn(body) {
    if (!automaticTypingEnabled()) return null;
    const context = editorCaretContext(body);
    if (!context || context.before.includes("\n")) return null;
    const match = context.before.match(/([\p{L}]+(?:['’][\p{L}]+)*)$/u);
    if (!match) return null;
    const wordStart = context.before.length - match[1].length;
    const before = context.before.slice(0, wordStart);
    if (!window.ArborAutocorrect.safeTypingPrefix(before)) return null;
    const wordPoint = editorPointAtTextWithBreaks(context.block, wordStart, "forward");
    const wordEndPoint = editorPointAtTextWithBreaks(context.block, wordStart + match[1].length);
    if (!wordPoint || !wordEndPoint || wordPoint.node !== wordEndPoint.node || wordPoint.node.nodeType !== Node.TEXT_NODE
        || wordPoint.node.nodeValue.slice(wordPoint.offset, wordEndPoint.offset) !== match[1]) return null;
    const parent = wordPoint.node.parentElement;
    if (parent && parent.closest("a, code, pre, [data-proofreading-ignore]")) return null;
    return {
      word: match[1],
      before: before,
      fullBefore: context.before,
      block: context.block,
      wordStart: wordStart,
      delimiter: "",
      boundary: "return"
    };
  }

  function autoCorrectionReturnTrigger(body, event, boundary) {
    if (!boundary || boundary.boundary !== "return" || !event || event.isComposing
        || (event.inputType !== "insertParagraph" && event.inputType !== "insertLineBreak" && event.data !== "\n")) return null;
    const selection = window.getSelection();
    if (!selection || !selection.isCollapsed || !selection.anchorNode || !body.contains(selection.anchorNode)) return null;
    return Object.assign({}, boundary, {
      returnCaretNode: selection.anchorNode,
      returnCaretOffset: selection.anchorOffset,
      returnCaretBlock: editorBlockForNode(body, selection.anchorNode)
    });
  }

  function editorPointAtTextWithBreaks(root, requestedOffset, bias) {
    let remaining = Math.max(0, Number(requestedOffset) || 0);
    function find(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (remaining < node.length || (remaining === node.length && bias !== "forward")) return { node: node, offset: remaining };
        remaining -= node.length;
        return null;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      if (node.tagName === "BR") {
        if (remaining === 0 && bias !== "forward") return { node: node.parentNode, offset: Array.prototype.indexOf.call(node.parentNode.childNodes, node) };
        remaining = Math.max(0, remaining - 1);
        return null;
      }
      for (const child of Array.from(node.childNodes)) {
        const point = find(child);
        if (point) return point;
      }
      return null;
    }
    return find(root) || editorPointAtTextOffset(root, requestedOffset);
  }

  function resolveAutoCorrectionTarget(body, trigger) {
    if (!trigger) return null;
    const selection = window.getSelection();
    let node;
    let start;
    let end;
    let caret;
    if (trigger.boundary === "return") {
      if (!trigger.block || !body.contains(trigger.block) || !trigger.returnCaretNode || !body.contains(trigger.returnCaretNode)
          || !selection || !selection.isCollapsed || selection.anchorNode !== trigger.returnCaretNode
          || selection.anchorOffset !== trigger.returnCaretOffset
          || editorBlockForNode(body, selection.anchorNode) !== trigger.returnCaretBlock) return null;
      const blockText = textWithLineBreaks(trigger.block);
      if (blockText.slice(trigger.wordStart, trigger.wordStart + trigger.word.length) !== trigger.word) return null;
      const beginning = editorPointAtTextWithBreaks(trigger.block, trigger.wordStart, "forward");
      const ending = editorPointAtTextWithBreaks(trigger.block, trigger.wordStart + trigger.word.length);
      if (!beginning || !ending || beginning.node !== ending.node || beginning.node.nodeType !== Node.TEXT_NODE
          || beginning.node.nodeValue.slice(beginning.offset, ending.offset) !== trigger.word) return null;
      node = beginning.node;
      start = beginning.offset;
      end = ending.offset;
      caret = end;
    } else {
      const context = editorCaretContext(body);
      if (!context || context.block !== trigger.block || context.before !== trigger.fullBefore) return null;
      const blockText = textWithLineBreaks(trigger.block);
      if (blockText.slice(trigger.wordStart, trigger.wordStart + trigger.word.length) !== trigger.word
          || blockText.slice(trigger.wordStart + trigger.word.length, trigger.wordStart + trigger.word.length + trigger.delimiter.length) !== trigger.delimiter) return null;
      const beginning = editorPointAtTextWithBreaks(trigger.block, trigger.wordStart, "forward");
      const ending = editorPointAtTextWithBreaks(trigger.block, trigger.wordStart + trigger.word.length);
      if (!beginning || !ending || beginning.node !== ending.node || beginning.node.nodeType !== Node.TEXT_NODE
          || beginning.node.nodeValue.slice(beginning.offset, ending.offset) !== trigger.word) return null;
      node = beginning.node;
      start = beginning.offset;
      end = ending.offset;
      caret = context.selection.anchorOffset;
    }
    return {
      node: node,
      start: start,
      end: end,
      caret: caret,
      word: trigger.word,
      boundary: trigger.boundary,
      block: trigger.block,
      boundaryFullBefore: trigger.fullBefore,
      boundaryCaretNode: trigger.boundaryCaretNode,
      boundaryCaretOffset: trigger.boundaryCaretOffset,
      boundaryCaretBlock: trigger.boundaryCaretBlock,
      returnCaretNode: trigger.returnCaretNode,
      returnCaretOffset: trigger.returnCaretOffset,
      returnCaretBlock: trigger.returnCaretBlock
    };
  }

  const CORRECTION_HIGHLIGHT_DURATION_MS = 3000;
  const CORRECTION_HIGHLIGHT_FADE_MS = 250;
  const automaticCorrectionHighlights = new WeakMap();

  function createCorrectionHighlight(replacement, reversibleCorrection) {
    const wrapper = document.createElement("span");
    wrapper.className = reversibleCorrection
      ? "correction-applied-highlight is-reversible" : "correction-applied-highlight";
    wrapper.setAttribute("data-proofreading-ignore", "");
    wrapper.textContent = String(replacement == null ? "" : replacement);
    if (reversibleCorrection) automaticCorrectionHighlights.set(wrapper, {
      original: String(reversibleCorrection.original || ""),
      replacement: String(replacement == null ? "" : replacement),
      recordName: reversibleCorrection.recordName,
      clearTimer: null,
      removeTimer: null
    });
    return wrapper;
  }

  function correctionClickTextOffset(wrapper, event) {
    const text = wrapper && wrapper.firstChild;
    if (!text || text.nodeType !== Node.TEXT_NODE) return 0;
    let point = null;
    if (typeof document.caretPositionFromPoint === "function") {
      const position = document.caretPositionFromPoint(event.clientX, event.clientY);
      if (position && wrapper.contains(position.offsetNode)) point = { node: position.offsetNode, offset: position.offset };
    } else if (typeof document.caretRangeFromPoint === "function") {
      const range = document.caretRangeFromPoint(event.clientX, event.clientY);
      if (range && wrapper.contains(range.startContainer)) point = { node: range.startContainer, offset: range.startOffset };
    }
    if (!point) return 0;
    if (point.node === text) return Math.max(0, Math.min(point.offset, text.length));
    return point.node === wrapper && point.offset > 0 ? text.length : 0;
  }

  function correctionSelectionAtBlockOffset(block, offset) {
    const point = editorPointAtTextOffset(block, offset);
    const selection = window.getSelection();
    if (!point || !selection) return false;
    try {
      const range = document.createRange();
      range.setStart(point.node, point.offset);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    } catch (_) { return false; }
  }

  function revertAutomaticCorrection(body, wrapper, event) {
    const correction = automaticCorrectionHighlights.get(wrapper);
    if (!correction || !wrapper.isConnected || correction.recordName !== state.selectedRecordName ||
        wrapper.textContent !== correction.replacement) return false;
    const block = editorBlockForNode(body, wrapper);
    if (!block) return false;
    const prefixOffset = editorTextOffset(block, wrapper, 0);
    if (prefixOffset == null) return false;
    const clickedOffset = correctionClickTextOffset(wrapper, event);
    window.clearTimeout(correction.clearTimer);
    window.clearTimeout(correction.removeTimer);
    automaticCorrectionHighlights.delete(wrapper);
    withProofreadingDom(function () {
      wrapper.replaceWith(document.createTextNode(correction.original));
      block.normalize();
    });
    body.focus({ preventScroll: true });
    correctionSelectionAtBlockOffset(block, prefixOffset + Math.min(clickedOffset, correction.original.length));
    announceStatus("Restored “" + correction.replacement + "” to “" + correction.original + "”.");
    body.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      inputType: "insertReplacementText",
      data: correction.original
    }));
    return true;
  }

  function finishCorrectionHighlight(body, wrapper) {
    if (!wrapper || !wrapper.isConnected) return;
    const correction = automaticCorrectionHighlights.get(wrapper);
    const beginFade = function () {
      if (!wrapper.isConnected) return;
      wrapper.classList.add("is-clearing");
      const removeHighlight = function () {
        if (!wrapper.isConnected) return;
        const saved = captureCorrectionSelection(body);
        const parent = wrapper.parentNode;
        withProofreadingDom(function () {
          wrapper.replaceWith.apply(wrapper, Array.from(wrapper.childNodes));
          if (parent) parent.normalize();
          if (saved) restoreCorrectionSelection(body, saved);
        });
        automaticCorrectionHighlights.delete(wrapper);
      };
      const removeTimer = window.setTimeout(removeHighlight, CORRECTION_HIGHLIGHT_FADE_MS);
      if (correction) correction.removeTimer = removeTimer;
    };
    const clearTimer = window.setTimeout(beginFade, CORRECTION_HIGHLIGHT_DURATION_MS);
    if (correction) correction.clearTimer = clearTimer;
  }

  function applyAutomaticCorrection(body, target, correction) {
    const enabled = correction?.rule === "typing-capitalization"
      ? state.preferences.checkSentenceCapitalization : state.preferences.autoCorrectHighConfidence;
    if (!enabled || !target || !correction || correction.original !== target.word || !correction.replacement || correction.replacement === target.word ||
        proofreadingDictionary.hasDictionaryEntry(dictionaryTerms(), target.word)) return false;
    const node = target.node;
    const selection = window.getSelection();
    const currentContext = target.boundary === "typed" ? editorCaretContext(body) : null;
    const caretMatches = target.boundary === "return"
      ? selection && selection.isCollapsed && selection.anchorNode === target.returnCaretNode
        && selection.anchorOffset === target.returnCaretOffset && editorBlockForNode(body, selection.anchorNode) === target.returnCaretBlock
      : selection && selection.isCollapsed && currentContext && currentContext.block === target.block
        && currentContext.before === target.boundaryFullBefore;
    if (!node || !node.isConnected || !body.contains(node) || !caretMatches || node.nodeValue.slice(target.start, target.end) !== target.word) return false;
    const savedSelection = captureProofreadingSelection(body);
    const savedTextSelection = target.boundary === "typed" && savedSelection
      && (savedSelection.anchorNode === node || savedSelection.focusNode === node) ? captureEditorSelection(body) : null;
    const targetTextStart = target.boundary === "typed" ? editorTextOffset(body, node, target.start) : -1;
    const replacement = String(correction.replacement);
    const prefix = node.nodeValue.slice(0, target.start);
    const suffix = node.nodeValue.slice(target.end);
    const highlight = createCorrectionHighlight(replacement, {
      original: target.word,
      recordName: state.selectedRecordName
    });
    const fragment = document.createDocumentFragment();
    if (prefix) fragment.appendChild(document.createTextNode(prefix));
    fragment.appendChild(highlight);
    let suffixNode = null;
    if (suffix) { suffixNode = document.createTextNode(suffix); fragment.appendChild(suffixNode); }
    withProofreadingDom(function () { node.replaceWith(fragment); });
    if (target.boundary === "return" && savedSelection) {
      restoreProofreadingSelection(body, savedSelection);
    } else if (savedTextSelection) {
      const delta = replacement.length - target.word.length;
      const adjusted = Object.assign({}, savedTextSelection, {
        anchorTextOffset: savedTextSelection.anchorTextOffset >= targetTextStart + target.word.length
          ? savedTextSelection.anchorTextOffset + delta : savedTextSelection.anchorTextOffset,
        focusTextOffset: savedTextSelection.focusTextOffset >= targetTextStart + target.word.length
          ? savedTextSelection.focusTextOffset + delta : savedTextSelection.focusTextOffset
      });
      restoreEditorTextSelection(body, adjusted);
    } else if (savedSelection) {
      restoreProofreadingSelection(body, savedSelection);
    } else {
      const range = document.createRange();
      if (suffixNode) range.setStart(suffixNode, Math.min(target.caret - target.end, suffixNode.length));
      else range.selectNodeContents(highlight);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    finishCorrectionHighlight(body, highlight);
    state.autoCorrectionApplying = true;
    announceStatus("Auto-corrected " + target.word + " to " + replacement + ". Undo is available.");
    body.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      inputType: "insertReplacementText",
      data: replacement
    }));
    return true;
  }

  function cascadeDelay(event) {
    if (event && (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak")) return 0;
    if (event && typeof event.data === "string" && /[.!?]/.test(event.data)) return 0;
    return 1000;
  }

  function ensureCascadeWorker() {
    if (!proofreadingDictionary || !window.ArborProofreading || !window.ArborProofreadingSchedule) return null;
    if (state.cascadeWorker) return state.cascadeWorker;
    if (typeof Worker !== "function") return null;
    try {
      const worker = new Worker("./proofreading-cascade-worker.js?v=arb-275-contractions", {
        type: "module",
        name: "arbor-always-on-proofreading"
      });
      worker.addEventListener("message", onCascadeMessage);
      worker.addEventListener("error", function (event) {
        console.warn("On-device proofreading could not start.", event.message || "Worker error");
      });
      state.cascadeWorker = worker;
      worker.postMessage({ type: "warm", skipModels: navigator.webdriver === true });
      return worker;
    } catch (error) {
      console.warn("On-device proofreading is unavailable.", error);
      return null;
    }
  }

  function noteCascadeDownload(progress) {
    const update = progress || {};
    if (!state.cascadeDownloadAnnounced && (update.phase === "download" || update.phase === "model")) {
      state.cascadeDownloadAnnounced = true;
      announceStatus("Arbor is loading proofreading on this device. The checkers come from Arbor. The note stays in this browser and is not sent anywhere.");
    }
    const entry = state.proofreadingActive;
    if (!entry || entry.kind === "spelling" || entry.kind === "capitalization") return;
    if (update.phase === "download" && Number(update.total) > 0) {
      const percent = Math.max(0, Math.min(100, Math.round(Number(update.loaded) / Number(update.total) * 100)));
      setSpellingContextStatus(entry, "Loading on-device proofreading · " + percent + "%. The note stays in this browser.", "loading");
    }
  }

  function onCascadeMessage(event) {
    const message = event.data || {};
    if (message.type === "cascade-progress") {
      noteCascadeDownload(message);
      return;
    }
    if (message.type !== "cascade-partial" && message.type !== "cascade-final") return;
    const current = state.cascadeSentences.get(message.key);
    if (!current || current.generation !== message.requestId || current.text !== message.text) return;
    if (current.recordName !== state.selectedRecordName) return;
    if (current.phase === "final" && message.type === "cascade-partial") return;
    current.spans = Array.isArray(message.spans) ? message.spans : [];
    current.phase = message.type === "cascade-final" ? "final" : "partial";
    flushCascadeRepaint($("note-body"));
  }

  function proofreadingUiBusy() {
    return Boolean(state.proofreadingActive)
      || (state.spellingContextRankRequests && state.spellingContextRankRequests.size > 0)
      || (state.automaticSpellingRequests && state.automaticSpellingRequests.size > 0);
  }

  function autocorrectCheckInFlight() {
    const pending = state.proofreadingPending;
    return Boolean(pending && pending.autoCorrectionTarget);
  }

  function cascadeHasUnpaintedSpan(body) {
    let found = false;
    state.cascadeSentences.forEach(function (item) {
      if (found || !item || item.recordName !== state.selectedRecordName || !Array.isArray(item.spans)) return;
      item.spans.forEach(function (span) {
        if (found || !span || span.end < span.start) return;
        if (span.start === span.end) {
          if (span.replacement && !span.detectOnly) {
            const key = cascadeInsertionKey(item, span);
            found = !Array.from(state.proofreadingCorrections.values()).some(function (entry) {
              return entry.insertionKey === key && entry.marker.isConnected;
            });
          }
          return;
        }
        const word = item.text.slice(span.start, span.end);
        if (!word) return;
        const covered = Array.prototype.some.call(body.querySelectorAll(".correction-mark"), function (mark) {
          return mark.textContent === word;
        });
        if (!covered) found = true;
      });
    });
    return found;
  }

  function flushCascadeRepaint(body) {
    if (!body || body !== $("note-body")) return;
    // A grammar repaint starts a new spelling check and drops the one that
    // still owes this keystroke an auto-correction. The trigger is stored
    // before that check's timer fires, so a fast Harper result cannot cancel
    // it in the gap. Wait until the correction is applied or abandoned.
    if (proofreadingUiBusy() || autocorrectCheckInFlight() || state.proofreadingHeldTrigger) {
      state.cascadeRepaintPending = true;
      return;
    }
    state.cascadeRepaintPending = false;
    if (!cascadeHasUnpaintedSpan(body)) return;
    scheduleProofreading(body, 0);
  }

  function blockCaretOffset(block, snapshot) {
    const selection = window.getSelection();
    if (!selection || !selection.isCollapsed || !selection.anchorNode || !block.contains(selection.anchorNode)) return null;
    if (selection.anchorNode.nodeType !== Node.TEXT_NODE) return null;
    return proofreadingBlockOffset(snapshot, selection.anchorNode, selection.anchorOffset);
  }

  function cascadeInsertionKey(item, span) {
    return JSON.stringify([item.key, span.start, span.replacement]);
  }

  function appendCascadeEntries(entries, blocks, body, recordName) {
    const schedule = window.ArborProofreadingSchedule;
    state.cascadeSentences.forEach(function (item) {
      if (!item || item.recordName !== recordName || !Array.isArray(item.spans) || !item.spans.length) return;
      const block = proofreadingElementAtPath(body, item.blockPath);
      const snapshot = blocks.get(block);
      if (!snapshot) return;
      const blockText = snapshot.text;
      if (blockText.slice(item.sentenceStart, item.sentenceStart + item.text.length) !== item.text) return;
      if (item.contextBefore && blockText.slice(item.sentenceStart - item.contextBefore.length, item.sentenceStart) !== item.contextBefore) return;
      const caret = blockCaretOffset(block, snapshot);
      const active = schedule && caret != null ? schedule.typingWordRange(blockText, caret) : null;
      const localActive = active ? { start: active.start - item.sentenceStart, end: active.end - item.sentenceStart } : null;
      const spans = schedule ? schedule.filterActiveWord(item.spans, localActive) : item.spans;
      spans.forEach(function (span) {
        if (!span || !Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < 0 || span.end < span.start || span.end > item.text.length) return;
        const absStart = item.sentenceStart + span.start;
        const length = span.end - span.start;
        const insertion = length === 0;
        if (insertion && (!span.replacement || span.detectOnly)) return;
        // At a sentence end, keep the insertion in the preceding formatting run.
        const afterLastChar = insertion && span.start === item.text.length;
        const position = proofreadingBlockPosition(snapshot, afterLastChar ? absStart - 1 : absStart);
        if (position && afterLastChar) position.offset += 1;
        if (!position || position.offset + length > position.node.length) return;
        const word = position.node.nodeValue.slice(position.offset, position.offset + length);
        if (word !== item.text.slice(span.start, span.end)) return;
        const addsCommas = span.preservesPunctuationLiterals && String(span.replacement).replace(/,/gu, "") === word;
        if (!insertion && !addsCommas && proofreadingDictionary.hasDictionaryEntry(dictionaryTerms(), word)) return;
        const overlaps = entries.some(function (entry) {
          return entry.nodeIndex === position.nodeIndex && ((entry.item.start < position.offset + length && entry.item.end > position.offset)
            || (insertion && entry.item.insertionKey && entry.item.start === position.offset));
        });
        if (overlaps) return;
        const replacement = span.replacement == null ? null : String(span.replacement);
        const insertionLabel = insertion && (replacement.trim() ? "Insert “" + replacement.trim() + "”" : "Insert space");
        const issue = {
          insertionKey: insertion ? cascadeInsertionKey(item, span) : null,
          start: position.offset,
          end: position.offset + length,
          kind: span.kind || "grammar",
          word: word,
          message: span.message || "Grammar suggestion",
          transformClass: span.transformClass || span.ruleId || span.kind || "grammar",
          patternLabel: (span.message || "Grammar suggestion") + ": " + (insertionLabel || word),
          options: span.detectOnly || replacement == null ? [] : [{
            label: insertionLabel || (replacement === "" ? "Delete" : replacement),
            replacement: replacement
          }]
        };
        const ignored = state.proofreadingIgnored.get(recordName) || new Set();
        const key = ignoredCorrectionKey(position.node.nodeValue, issue) + (insertion ? "\u001f" + replacement : "");
        const sameOccurrenceIgnored = ignored.has(key) || ["spelling", "grammar", "capitalization"].some(function (kind) {
          return ignored.has(ignoredCorrectionKey(position.node.nodeValue, Object.assign({}, issue, { kind: kind })));
        });
        if (sameOccurrenceIgnored || proofreadingLearningBlocks(issue, word, key)) return;
        entries.push({ nodeIndex: position.nodeIndex, source: position.node.nodeValue, item: issue, key: key });
      });
    });
  }

  function dispatchCascadeChecks(body, mode) {
    const schedule = window.ArborProofreadingSchedule;
    const worker = ensureCascadeWorker();
    if (!schedule || !worker || state.preferences.checkGrammarSuggestions === false) return;
    const nodes = proofreadingTextNodes(body);
    const blocks = proofreadingBlocks(body, nodes);
    const live = new Set();
    blocks.forEach(function (snapshot, block) {
      if (!snapshot.runs.some(run => run.nodeIndex !== undefined)) return;
      const text = snapshot.text;
      const path = proofreadingBlockPath(block, body);
      if (!path) return;
      const caret = blockCaretOffset(block, snapshot);
      const due = schedule.dueSentences(text, caret, caret == null ? "idle" : mode);
      due.forEach(function (sentence) {
        if (!sentence.text || sentence.text.length > 2000) return;
        const contextBefore = schedule.contextBeforeSentence(text, sentence.start, sentence.text);
        const key = JSON.stringify([path, sentence.start, sentence.text, contextBefore]);
        live.add(key);
        const existing = state.cascadeSentences.get(key);
        if (existing && existing.text === sentence.text && existing.phase === "final") return;
        const generation = ++state.cascadeGeneration;
        state.cascadeSentences.set(key, {
          key: key,
          generation: generation,
          recordName: state.selectedRecordName,
          blockPath: path,
          sentenceStart: sentence.start,
          text: sentence.text,
          contextBefore: contextBefore,
          spans: existing && existing.text === sentence.text ? existing.spans : [],
          phase: "pending"
        });
        worker.postMessage({
          type: "check-sentence",
          requestId: generation,
          key: key,
          text: sentence.text,
          contextBefore: contextBefore,
          protectedTerms: dictionaryTerms(),
          displayName: accountDisplayName(),
          allowCapitalization: state.preferences.checkSentenceCapitalization === true,
          skipModels: navigator.webdriver === true,
          acceptBoosts: state.proofreadingLearningApi && state.proofreadingLearning
            ? state.proofreadingLearningApi.boostMap(state.proofreadingLearning)
            : {}
        });
      });
    });
    Array.from(state.cascadeSentences.keys()).forEach(function (key) {
      const item = state.cascadeSentences.get(key);
      if (item && item.recordName === state.selectedRecordName && !live.has(key)) state.cascadeSentences.delete(key);
    });
  }

  function scheduleCascadeProofreading(body, delay) {
    if (!body || body !== $("note-body") || !state.selectedRecordName || state.preferences.checkGrammarSuggestions === false) return;
    window.clearTimeout(state.cascadeTimer);
    const wait = delay == null ? 1000 : delay;
    const recordName = state.selectedRecordName;
    const mode = wait === 0 ? "boundary" : "idle";
    state.cascadeTimer = window.setTimeout(function () {
      if (state.selectedRecordName !== recordName || body !== $("note-body") || state.preferences.checkGrammarSuggestions === false) return;
      dispatchCascadeChecks(body, mode);
    }, wait);
  }

  function scheduleProofreading(body, delay, autoCorrection) {
    if (!body || !state.selectedRecordName || body !== $("note-body")) return;
    if (autoCorrection) state.proofreadingHeldTrigger = autoCorrection;
    let trigger = autoCorrection || state.proofreadingHeldTrigger || null;
    const pendingCorrection = state.proofreadingPending;
    if (!trigger && pendingCorrection && pendingCorrection.body === body && pendingCorrection.autoCorrectionTrigger
        && resolveAutoCorrectionTarget(body, pendingCorrection.autoCorrectionTrigger)) {
      trigger = pendingCorrection.autoCorrectionTrigger;
    }
    window.clearTimeout(state.proofreadingTimer);
    const requestId = ++state.proofreadingRequestId;
    const recordName = state.selectedRecordName;
    const wait = delay == null ? 650 : delay;
    state.proofreadingTimer = window.setTimeout(function () {
      if (requestId !== state.proofreadingRequestId || state.selectedRecordName !== recordName || body !== $("note-body")) return;
      const worker = ensureProofreadingWorker();
      if (!worker) return;
      unwrapProofreadingMarks(body);
      // Text-offset restoration loses the caret at empty <br>-backed rows (for
      // example, immediately after Return in a list). Let the live DOM Range
      // track the unwrap/normalize mutation instead.
      const spellingContinuations = [];
      const nodes = proofreadingTextNodes(body, spellingContinuations);
      const blocks = nodes.map(function (node) { return node.nodeValue || ""; });
      const autoCorrectionTarget = trigger ? resolveAutoCorrectionTarget(body, trigger) : null;
      if (trigger && !autoCorrectionTarget) state.proofreadingHeldTrigger = null;
      state.proofreadingPending = {
        requestId: requestId,
        recordName: recordName,
        body: body,
        nodes: nodes,
        blocks: blocks,
        autoCorrectionTarget: autoCorrectionTarget,
        autoCorrectionTrigger: autoCorrectionTarget ? trigger : null
      };
      worker.postMessage({
        type: "check",
        requestId: requestId,
        recordName: recordName,
        blocks: blocks,
        spellingContinuations: spellingContinuations,
        checkGrammarSuggestions: state.preferences.checkGrammarSuggestions,
        checkSentenceCapitalization: state.preferences.checkSentenceCapitalization,
        autocorrect: autoCorrectionTarget ? { word: autoCorrectionTarget.word, before: trigger.before } : null,
        personalWords: autoCorrectionTarget ? dictionaryTerms() : []
      });
    }, wait);
  }

  function requestAutomaticSpellingContextCorrection(body, recordName, trigger, issue) {
    if (!state.preferences.autoCorrectHighConfidence || !trigger || !issue || !Array.isArray(issue.options) || issue.options.length < 2
        || !trigger.block || !body.contains(trigger.block) || !resolveAutoCorrectionTarget(body, trigger)) return;
    const paragraph = textWithLineBreaks(trigger.block);
    const selectionStart = trigger.wordStart;
    const selectionEnd = selectionStart + trigger.word.length;
    if (!paragraph || paragraph.length > 5000 || paragraph.slice(selectionStart, selectionEnd) !== trigger.word) return;
    const worker = ensureWritingContextWorker();
    if (!worker) return;
    const requestId = ++state.spellingContextRankRequestId;
    const pending = {
      requestId: requestId,
      recordName: recordName,
      body: body,
      trigger: trigger,
      word: trigger.word,
      paragraph: paragraph,
      selectionStart: selectionStart,
      selectionEnd: selectionEnd,
      options: issue.options.slice()
    };
    pending.timeoutId = window.setTimeout(function () {
      if (state.automaticSpellingRequests.get(requestId) === pending) state.automaticSpellingRequests.delete(requestId);
      if (state.cascadeRepaintPending) flushCascadeRepaint($("note-body"));
    }, AUTO_CORRECTION_CONTEXT_TIMEOUT_MS);
    state.automaticSpellingRequests.set(requestId, pending);
    try {
      worker.postMessage({
        type: "spelling-context-rank",
        requestId: requestId,
        payload: { paragraph: paragraph, selectionStart: selectionStart, selectionEnd: selectionEnd }
      });
    } catch (_) {
      window.clearTimeout(pending.timeoutId);
      state.automaticSpellingRequests.delete(requestId);
    }
  }

  function onAutomaticSpellingContextMessage(event) {
    const message = event.data || {};
    if (message.type === "spelling-context-rank-progress") return;
    if (message.type !== "spelling-context-rank-result") return;
    const pending = state.automaticSpellingRequests.get(message.requestId);
    if (!pending) return;
    state.automaticSpellingRequests.delete(message.requestId);
    window.clearTimeout(pending.timeoutId);
    if (pending.recordName !== state.selectedRecordName || pending.body !== $("note-body")
        || document.activeElement !== pending.body || !pending.body.contains(pending.trigger.block)
        || textWithLineBreaks(pending.trigger.block) !== pending.paragraph) return;
    const correction = window.ArborAutocorrect && window.ArborAutocorrect.contextCandidateCorrection(
      pending.word,
      pending.options,
      message.result,
      pending.selectionStart,
      pending.selectionEnd,
      dictionaryTerms()
    );
    const currentTarget = resolveAutoCorrectionTarget(pending.body, pending.trigger);
    if (correction && currentTarget) {
      unwrapProofreadingMarks(pending.body);
      const target = resolveAutoCorrectionTarget(pending.body, pending.trigger);
      if (!target || !applyAutomaticCorrection(pending.body, target, correction)) scheduleProofreading(pending.body, 0);
    }
    if (state.cascadeRepaintPending) flushCascadeRepaint($("note-body"));
  }

  function autoCorrectionIssueForTarget(pending, results) {
    const target = pending && pending.autoCorrectionTarget;
    if (!target) return null;
    const nodeIndex = pending.nodes.indexOf(target.node);
    if (nodeIndex < 0) return null;
    const issues = Array.isArray(results && results[nodeIndex]) ? results[nodeIndex] : [];
    return issues.find(function (item) {
      return item && item.kind === "spelling" && item.word === target.word
        && item.start === target.start && item.end === target.end
        && Array.isArray(item.options) && item.options.length > 1;
    }) || null;
  }

  function proofreadingBlockForNode(node, body) {
    const parent = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    const block = parent && parent.closest ? parent.closest("p, li, blockquote, h1, h2, h3, h4, h5, h6") : null;
    return block && body.contains(block) ? block : body;
  }

  function proofreadingBlocks(body, targets = [], scope = body) {
    const targetIndices = new Map(targets.map((node, index) => [node, index]));
    const blocks = new Map();
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!node.nodeValue) continue;
      // Keep a just-corrected word in the surrounding sentence while its
      // animation makes that run ineligible for another edit.
      if (parent?.closest(PROOFREADING_EXCLUDED) && !parent.closest(".correction-applied-highlight")) continue;
      const block = proofreadingBlockForNode(node, body);
      let snapshot = blocks.get(block);
      if (!snapshot) {
        snapshot = { text: "", runs: [] };
        blocks.set(block, snapshot);
      }
      snapshot.runs.push({ node, nodeIndex: targetIndices.get(node), start: snapshot.text.length });
      snapshot.text += node.nodeValue;
    }
    return blocks;
  }

  function proofreadingBlockPath(block, body) {
    const path = [];
    let current = block;
    while (current && current !== body) {
      const parent = current.parentElement;
      if (!parent) return null;
      path.unshift(Array.prototype.indexOf.call(parent.children, current));
      current = parent;
    }
    return current === body ? path : null;
  }

  function proofreadingElementAtPath(body, path) {
    let current = body;
    for (const index of path || []) {
      current = current && current.children ? current.children[index] : null;
      if (!current) return null;
    }
    return current;
  }

  function proofreadingBlockPosition(snapshot, offset) {
    const run = snapshot.runs.find(run => offset >= run.start && offset < run.start + run.node.length);
    if (!run || run.nodeIndex === undefined) return null;
    return { node: run.node, nodeIndex: run.nodeIndex, offset: offset - run.start };
  }

  function proofreadingBlockOffset(snapshot, targetNode, targetOffset) {
    const run = snapshot.runs.find(run => run.node === targetNode);
    return run ? run.start + Math.max(0, Math.min(targetOffset, run.node.length)) : null;
  }

  function sentenceRangeAt(text, requestedOffset) {
    if (!text) return null;
    const offset = Math.max(0, Math.min(requestedOffset, text.length));
    let segment = null;
    if (typeof Intl.Segmenter === "function") {
      const segments = Array.from(new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(text));
      segment = segments.find(function (item) { return offset >= item.index && offset < item.index + item.segment.length; })
        || segments.find(function (item) { return offset === item.index + item.segment.length; })
        || null;
    }
    if (segment) {
      let start = segment.index;
      let end = start + segment.segment.length;
      while (start < end && /\s/u.test(text[start])) start += 1;
      while (end > start && /\s/u.test(text[end - 1])) end -= 1;
      return end > start ? { start: start, end: end, text: text.slice(start, end) } : null;
    }

    let start = 0;
    const previous = /[.!?](?:["'’”)]*)\s+/gu;
    let match;
    while ((match = previous.exec(text.slice(0, offset)))) start = match.index + match[0].length;
    const after = /[.!?](?:["'’”)]*)(?:\s+|$)/u.exec(text.slice(offset));
    let end = after ? offset + after.index + after[0].length : text.length;
    while (start < end && /\s/u.test(text[start])) start += 1;
    while (end > start && /\s/u.test(text[end - 1])) end -= 1;
    return end > start ? { start: start, end: end, text: text.slice(start, end) } : null;
  }

  function capitalizationContextAtCaret(body) {
    if (!body || body !== $("note-body") || !state.selectedRecordName || !state.preferences.checkSentenceCapitalization) return null;
    const selection = window.getSelection();
    if (!selection || !selection.isCollapsed || !selection.anchorNode || !body.contains(selection.anchorNode)) return null;
    const anchorNode = selection.anchorNode;
    const anchorElement = anchorNode.nodeType === Node.ELEMENT_NODE ? anchorNode : anchorNode.parentElement;
    if (!anchorElement || anchorElement.closest("a, code, pre, [data-proofreading-ignore]")) return null;
    const nodes = proofreadingTextNodes(body);
    if (anchorNode.nodeType !== Node.TEXT_NODE || !nodes.includes(anchorNode)) return null;
    const block = proofreadingBlockForNode(anchorNode, body);
    const snapshot = proofreadingBlocks(body, nodes).get(block);
    if (!snapshot) return null;
    const blockText = snapshot.text;
    const caretOffset = proofreadingBlockOffset(snapshot, anchorNode, selection.anchorOffset);
    if (caretOffset === null) return null;
    const sentence = sentenceRangeAt(blockText, caretOffset);
    if (!sentence || sentence.text.length > 500) return null;
    const blockPath = proofreadingBlockPath(block, body);
    if (!blockPath) return null;
    return {
      recordName: state.selectedRecordName,
      body: body,
      blockPath: blockPath,
      blockText: blockText,
      sentenceStart: sentence.start,
      sentence: sentence.text,
      contextBefore: blockText.slice(Math.max(0, sentence.start - 240), sentence.start),
      contextAfter: blockText.slice(sentence.end, sentence.end + 240)
    };
  }

  function scheduleCapitalizationContextCheck(body, delay) {
    window.clearTimeout(state.capitalizationContextTimer);
    if (!state.preferences.checkSentenceCapitalization) return;
    const wait = delay === undefined ? 1100 : delay;
    state.capitalizationContextTimer = window.setTimeout(function () {
      if (!state.preferences.checkSentenceCapitalization || body !== $("note-body") || !state.selectedRecordName) return;
      const context = capitalizationContextAtCaret(body);
      if (!context) return;
      const key = [context.recordName, context.blockPath.join("."), context.blockText, context.sentenceStart, context.sentence].join("\u001f");
      if (key === state.capitalizationContextLastKey) return;
      if (state.capitalizationContextPending) {
        state.capitalizationContextRerun = true;
        return;
      }
      const worker = ensureWritingContextWorker();
      if (!worker) return;
      const requestId = ++state.capitalizationContextRequestId;
      const pending = Object.assign({}, context, { requestId: requestId, key: key });
      state.capitalizationContextPending = pending;
      state.capitalizationContextRerun = false;
      state.capitalizationContextTimeout = window.setTimeout(function () {
        if (state.capitalizationContextPending !== pending) return;
        state.capitalizationContextPending = null;
        state.capitalizationContextRerun = false;
      }, 45000);
      try {
        worker.postMessage({
          type: "capitalization-scan",
          requestId: requestId,
          payload: { paragraph: context.sentence, contextBefore: context.contextBefore, contextAfter: context.contextAfter }
        });
      } catch (_) {
        window.clearTimeout(state.capitalizationContextTimeout);
        state.capitalizationContextPending = null;
      }
    }, wait);
  }

  function onCapitalizationContextMessage(event) {
    const message = event.data || {};
    const pending = state.capitalizationContextPending;
    if (!pending || pending.requestId !== message.requestId) return;
    if (message.type === "capitalization-scan-progress") return;
    if (message.type !== "capitalization-scan-result") return;
    window.clearTimeout(state.capitalizationContextTimeout);
    state.capitalizationContextPending = null;

    const body = $("note-body");
    if (state.selectedRecordName === pending.recordName && body === pending.body &&
        state.preferences.checkSentenceCapitalization && body.isConnected) {
      const currentBlock = proofreadingElementAtPath(body, pending.blockPath);
      const sameCaretBlock = proofreadingBlocks(body).get(currentBlock)?.text === pending.blockText;
      if (sameCaretBlock) {
        const result = message.result || {};
        const suggestions = result.status === "suggestions" && Array.isArray(result.suggestions) ? result.suggestions
          : result.status === "suggestion" ? [result] : [];
        const changes = [];
        suggestions.forEach(function (suggestion) {
          if (!suggestion || suggestion.status !== "suggestion" || typeof suggestion.original !== "string" || typeof suggestion.replacement !== "string") return;
          window.ArborProofreading.initialCapitalizationChanges(suggestion.original, suggestion.replacement, pending.sentenceStart)
            .forEach(function (change) {
              if (change.start <= pending.sentenceStart || change.original.toLocaleLowerCase() === "i") return;
              changes.push(change);
            });
        });
        changes.forEach(function (change) {
          const cacheKey = [pending.recordName, pending.blockPath.join("."), pending.blockText].join("\u001f");
          const cached = state.capitalizationContextCache.get(cacheKey) || {
            recordName: pending.recordName,
            blockPath: pending.blockPath,
            blockText: pending.blockText,
            items: []
          };
          const item = {
            blockOffset: change.start,
            word: change.original,
            replacement: change.replacement
          };
          if (!cached.items.some(function (existing) { return existing.blockOffset === item.blockOffset && existing.word === item.word; })) {
            cached.items.push(item);
          }
          state.capitalizationContextCache.set(cacheKey, cached);
        });
        state.capitalizationContextLastKey = pending.key;
        if (changes.length) {
          if (autocorrectCheckInFlight()) state.cascadeRepaintPending = true;
          else scheduleProofreading(body, 0);
        }
      }
    }

    const rerun = state.capitalizationContextRerun;
    state.capitalizationContextRerun = false;
    if (rerun && body && body === $("note-body")) scheduleCapitalizationContextCheck(body, 0);
  }

  function onProofreadingMessage(event) {
    const result = event.data || {};
    const pending = state.proofreadingPending;
    if (!pending || pending.requestId !== result.requestId || pending.recordName !== result.recordName || result.requestId !== state.proofreadingRequestId) return;
    if (result.type === "error") {
      state.proofreadingPending = null;
      console.warn("Local writing suggestions could not load.", result.message || "Dictionary load failed");
      return;
    }
    if (result.type !== "result" || !Array.isArray(result.results) || state.selectedRecordName !== pending.recordName || $("note-body") !== pending.body) return;
    const nodes = proofreadingTextNodes(pending.body);
    if (nodes.length !== pending.blocks.length || nodes.some(function (node, index) { return node.nodeValue !== pending.blocks[index]; })) {
      scheduleProofreading(pending.body, 0, pending.autoCorrectionTrigger || undefined);
      return;
    }
    if (pending.autoCorrectionTarget && result.autocorrection) {
      state.proofreadingPending = null;
      if (applyAutomaticCorrection(pending.body, pending.autoCorrectionTarget, result.autocorrection)) {
        state.proofreadingHeldTrigger = null;
        return;
      }
      state.proofreadingPending = pending;
    }
    if (pending.autoCorrectionTarget && pending.autoCorrectionTrigger && !result.autocorrection) {
      const spellingIssue = autoCorrectionIssueForTarget(pending, result.results);
      if (spellingIssue) requestAutomaticSpellingContextCorrection(pending.body, pending.recordName, pending.autoCorrectionTrigger, spellingIssue);
    }
    if (pending.autoCorrectionTarget) state.proofreadingHeldTrigger = null;
    state.proofreadingPending = null;
    const savedSelection = captureProofreadingSelection(pending.body);
    closeCorrectionPopover(false);
    const ignored = state.proofreadingIgnored.get(pending.recordName) || new Set();
    state.proofreadingIgnored.set(pending.recordName, ignored);
    state.proofreadingCorrections = new Map();
    const entries = [];
    (result.results || []).forEach(function (items, nodeIndex) {
      const source = pending.blocks[nodeIndex] || "";
      (items || []).forEach(function (item) {
        const key = ignoredCorrectionKey(source, item);
        if ((item.kind === "spelling" || item.kind === "grammar") && proofreadingDictionary.hasDictionaryEntry(dictionaryTerms(), item.word)) return;
        if (!item.transformClass) item.transformClass = item.kind || "grammar";
        if (!ignored.has(key) && !proofreadingLearningBlocks(item, item.word, key)) entries.push({ nodeIndex: nodeIndex, source: source, item: item, key: key });
      });
    });
    const blocks = proofreadingBlocks(pending.body, nodes);
    Array.from(state.capitalizationContextCache.entries()).forEach(function (pair) {
      const cacheKey = pair[0];
      const cached = pair[1];
      if (cached.recordName !== pending.recordName || !state.preferences.checkSentenceCapitalization) return;
      const block = proofreadingElementAtPath(pending.body, cached.blockPath);
      const snapshot = blocks.get(block);
      if (!snapshot || snapshot.text !== cached.blockText) {
        state.capitalizationContextCache.delete(cacheKey);
        return;
      }
      cached.items.forEach(function (suggestion) {
        const position = proofreadingBlockPosition(snapshot, suggestion.blockOffset);
        if (!position || position.node.nodeValue.slice(position.offset, position.offset + suggestion.word.length) !== suggestion.word) return;
        const item = {
          start: position.offset,
          end: position.offset + suggestion.word.length,
          kind: "capitalization",
          word: suggestion.word,
          message: "Capitalization suggestion",
          options: [{ label: suggestion.replacement, replacement: suggestion.replacement }]
        };
        const overlaps = entries.some(function (entry) {
          return entry.nodeIndex === position.nodeIndex && entry.item.start < item.end && entry.item.end > item.start;
        });
        if (overlaps) return;
        const key = ignoredCorrectionKey(position.node.nodeValue, item);
        if (!ignored.has(key)) entries.push({ nodeIndex: position.nodeIndex, source: position.node.nodeValue, item: item, key: key });
      });
    });
    appendCascadeEntries(entries, blocks, pending.body, pending.recordName);
    entries.sort(function (left, right) { return left.nodeIndex - right.nodeIndex || right.item.start - left.item.start || right.item.end - left.item.end; });
    withProofreadingDom(function () { paintProofreadingMarks(entries, nodes, blocks, result, pending, savedSelection); });
  }

  function paintProofreadingMarks(entries, nodes, blocks, result, pending, savedSelection) {
    entries.forEach(function (entry, index) {
      const node = nodes[entry.nodeIndex];
      if (!node || !node.parentNode || entry.item.start < 0 || entry.item.end > node.length || entry.item.start > entry.item.end || (entry.item.start === entry.item.end && !entry.item.insertionKey)) return;
      splitProofreadingTextNode(node, entry.item.end, savedSelection);
      const matchNode = splitProofreadingTextNode(node, entry.item.start, savedSelection);
      const mark = document.createElement("span");
      const id = "correction-" + result.requestId + "-" + index;
      mark.className = "correction-mark";
      if (entry.item.insertionKey) {
        mark.dataset.correctionInsertion = "";
        mark.contentEditable = "false";
      }
      mark.dataset.correctionId = id;
      mark.dataset.correctionKind = entry.item.kind;
      mark.setAttribute("role", "button");
      mark.setAttribute("tabindex", "0");
      mark.setAttribute("aria-haspopup", "listbox");
      mark.setAttribute("aria-expanded", "false");
      const modifier = /Mac|iPhone|iPad|iPod/i.test((navigator.platform || "") + " " + (navigator.userAgent || "")) ? "Option" : "Alt";
      const suggestionLabel = entry.item.kind === "spelling" ? "Spelling suggestion" : entry.item.message;
      mark.setAttribute("aria-label", suggestionLabel + ": " + (entry.item.insertionKey ? entry.item.options[0].label : entry.item.word) + ". Press " + modifier + " and Down Arrow, Enter, or Space for suggestions.");
      matchNode.replaceWith(mark);
      mark.appendChild(matchNode);
      const word = entry.item.word;
      const changesCase = entry.item.options?.some(function (option) {
        return typeof option.replacement === "string" && option.replacement !== word &&
          option.replacement.toLocaleLowerCase() === word.toLocaleLowerCase();
      });
      const block = changesCase ? proofreadingBlockForNode(node, pending.body) : null;
      state.proofreadingCorrections.set(id, {
        capitalizationContext: block ? { block, text: blocks.get(block)?.text } : null,
        id: id, marker: mark, recordName: pending.recordName, kind: entry.item.kind, insertionKey: entry.item.insertionKey,
        word: entry.item.word, message: entry.item.message, options: entry.item.options || [], occurrenceKey: entry.key,
        transformClass: entry.item.transformClass || entry.item.kind,
        patternLabel: entry.item.patternLabel || ((entry.item.message || "Suggestion") + ": " + entry.item.word)
      });
    });
    // splitText() and wrapping preserve the browser's live selection range.
    // Reconstructing it from a flattened text offset moves carets across empty
    // list items and paragraphs to the preceding block.
    restoreProofreadingSelection(pending.body, savedSelection);
  }

  function currentCorrectionEntry(mark) {
    if (!mark?.isConnected) return null;
    const entry = state.proofreadingCorrections.get(mark.dataset.correctionId);
    return entry?.marker === mark && entry.recordName === state.selectedRecordName && entry.word === mark.textContent ? entry : null;
  }

  function correctionMarkFromEvent(event) {
    const target = event.target && event.target.closest ? event.target.closest("[data-correction-id]") : null;
    return target && $("note-body") && $("note-body").contains(target) ? target : null;
  }

  function correctionHoverContains(event, mark, popover) {
    if (mark.contains(event.target) || popover.contains(event.target)) return true;
    const { clientX: x, clientY: y } = event;
    const card = popover.getBoundingClientRect();
    const fragments = Array.from(mark.getClientRects());
    const containsPoint = rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    if (containsPoint(card) || fragments.some(containsPoint)) return true;

    // Connect the facing edges in viewport coordinates. A wrapped marker
    // uses the same first or last line as the card's positioning anchor.
    const below = popover.dataset.placement === "bottom";
    const anchor = below ? fragments.at(-1) : fragments[0];
    if (!anchor) return false;
    const wordEdge = below ? anchor.bottom : anchor.top;
    const cardEdge = below ? card.top : card.bottom;
    const gap = cardEdge - wordEdge;
    if (below ? gap <= 0 : gap >= 0) return false;
    const fraction = (y - wordEdge) / gap;
    if (fraction < 0 || fraction > 1) return false;
    const left = anchor.left + (card.left - anchor.left) * fraction;
    const right = anchor.right + (card.right - anchor.right) * fraction;
    return x >= left && x <= right;
  }

  function onCorrectionPointer(event) {
    const active = state.proofreadingActive;
    const mouse = event.pointerType === "mouse";
    if (event.pointerType === "touch" || (!active && (!mouse || event.type === "pointermove"))) return;
    if (active && correctionHoverContains(event, active.marker, $("correction-popover"))) {
      cancelCorrectionPopoverClose();
      return;
    }
    const mark = mouse && correctionMarkFromEvent(event);
    if (mark) openCorrectionPopover(mark, false);
    else if (active && !state.proofreadingCloseTimer) scheduleCorrectionPopoverClose(false);
  }

  function onCorrectionClick(event) {
    const body = $("note-body");
    const appliedHighlight = event.target && event.target.closest
      ? event.target.closest(".correction-applied-highlight") : null;
    if (body && appliedHighlight && body.contains(appliedHighlight) && event.detail > 0 &&
        revertAutomaticCorrection(body, appliedHighlight, event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const mark = correctionMarkFromEvent(event);
    const entry = currentCorrectionEntry(mark);
    const pointerType = event.pointerType || state.proofreadingLastPointerType;
    if (entry && entry.kind === "capitalization" && event.detail > 0 && pointerType === "mouse") {
      event.preventDefault();
      applyCorrectionOption(0, entry);
      return;
    }
    if (entry && entry.kind === "capitalization" && event.detail > 0 && pointerType === "touch") {
      event.preventDefault();
      openCorrectionPopover(entry.marker, false, true);
      return;
    }
    if (mark) openCorrectionPopover(mark, false, true);
  }

  function cancelCorrectionPopoverClose() {
    window.clearTimeout(state.proofreadingCloseTimer);
    state.proofreadingCloseTimer = 0;
  }

  function scheduleCorrectionPopoverClose(restoreFocus) {
    cancelCorrectionPopoverClose();
    state.proofreadingCloseTimer = window.setTimeout(function () {
      state.proofreadingCloseTimer = 0;
      const popover = $("correction-popover");
      if (popover && popover.contains(document.activeElement)) return;
      closeCorrectionPopover(restoreFocus);
    }, 140);
  }

  function correctionOptionKey(option) {
    if (!option) return "";
    return String(option.action || "") + "\u001f" + String(option.replacement == null ? option.label : option.replacement);
  }

  function renderCorrectionOptions(entry, selection) {
    const options = $("correction-options");
    const selectedKey = selection && selection.selectedKey;
    const focusedKey = selection && selection.focusedKey;
    const selectedIndex = selectedKey ? entry.options.findIndex(function (option) { return correctionOptionKey(option) === selectedKey; }) : -1;
    options.replaceChildren();
    const indices = Array.from(entry.options.keys());
    if ($("correction-popover").dataset.placement === "top") indices.reverse();
    indices.forEach(function (index) {
      const option = entry.options[index];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "correction-option";
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(selectedIndex < 0 ? index === 0 : index === selectedIndex));
      let label = "Replace “" + entry.word + "” with “" + option.label + "”";
      if (entry.insertionKey) label = option.label;
      if (entry.kind === "capitalization") label = "Click to capitalize " + option.label;
      button.setAttribute("aria-label", label);
      button.textContent = option.label;
      button.dataset.correctionOption = String(index);
      options.appendChild(button);
      if (focusedKey && correctionOptionKey(option) === focusedKey) button.dataset.restoreFocus = "true";
    });
    const restoreFocus = options.querySelector('[data-restore-focus="true"]');
    if (restoreFocus) {
      restoreFocus.removeAttribute("data-restore-focus");
      restoreFocus.focus({ preventScroll: true });
    }
  }

  function correctionOptionSelection(entry) {
    const options = $("correction-options");
    const selected = options.querySelector('.correction-option[aria-selected="true"]');
    const focused = options.contains(document.activeElement) && document.activeElement.closest
      ? document.activeElement.closest(".correction-option")
      : null;
    return {
      selectedKey: selected ? correctionOptionKey(entry.options[Number(selected.dataset.correctionOption)]) : null,
      focusedKey: focused ? correctionOptionKey(entry.options[Number(focused.dataset.correctionOption)]) : null
    };
  }

  function positionCorrectionPopover(entry, popover) {
    const mark = entry && entry.marker;
    if (!mark) return;
    const bounds = mark.getBoundingClientRect();
    const padding = 10;
    const gap = 6;
    const zoom = Number.parseFloat(getComputedStyle(document.body).zoom) || 1;
    popover.style.maxWidth = Math.max(0, (window.innerWidth - padding * 2) / zoom) + "px";
    const above = Math.max(0, bounds.top - padding - gap);
    const below = Math.max(0, window.innerHeight - bounds.bottom - padding - gap);
    const naturalHeight = Math.max(popover.offsetHeight, popover.scrollHeight + 2) * zoom;
    const openBelow = above < naturalHeight && (below >= naturalHeight || below > above);
    const placement = openBelow ? "bottom" : "top";
    const flipped = popover.dataset.placement !== placement;
    if (flipped) {
      const options = $("correction-options");
      const message = $("correction-message");
      const actions = $("correction-actions");
      const focused = document.activeElement;
      options.append(...Array.from(options.children).reverse());
      if (openBelow) actions.before(options, message);
      else actions.after(message, options);
      popover.dataset.placement = placement;
      if (popover.contains(focused) && document.activeElement !== focused) {
        focused.focus({ preventScroll: true });
        cancelCorrectionPopoverClose();
      }
    }
    popover.style.maxHeight = (openBelow ? below : above) / zoom + "px";
    const rects = mark.getClientRects();
    const anchor = rects.length ? rects[openBelow ? rects.length - 1 : 0] : bounds;
    const width = popover.offsetWidth;
    const center = Math.max(padding / zoom + width / 2, Math.min(window.innerWidth / zoom - padding / zoom - width / 2, (anchor.left + anchor.width / 2) / zoom));
    popover.style.left = center + "px";
    popover.style.top = (openBelow ? bounds.bottom + gap : bounds.top - gap) / zoom + "px";
    if (flipped || !popover.classList.contains("is-open")) popover.scrollTop = openBelow ? 0 : popover.scrollHeight;
  }

  function correctionContext(entry) {
    const marker = entry && entry.marker;
    if (!marker || !marker.isConnected) return null;
    const body = $("note-body");
    if (!body || !body.contains(marker)) return null;
    let block = marker.closest("p, li, blockquote, h1, h2, h3, h4, h5, h6, [data-block]");
    if (!block || !body.contains(block)) {
      block = marker.parentElement;
      while (block && block !== body && block.parentElement && block.parentElement !== body) block = block.parentElement;
      const blockTags = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DD|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|LI|MAIN|NAV|OL|P|PRE|SECTION|TABLE|TD|TH|TR|UL)$/;
      if (!block || block === body || !blockTags.test(block.tagName)) block = body;
    }
    if (!block) return null;
    const paragraph = block.textContent || "";
    const word = marker.textContent || "";
    if (!word) return null;
    try {
      const range = document.createRange();
      range.selectNodeContents(block);
      range.setEndBefore(marker);
      const selectionStart = range.toString().length;
      const selectionEnd = selectionStart + word.length;
      if (paragraph.slice(selectionStart, selectionEnd) !== word) return null;
      return { paragraph: paragraph, selectionStart: selectionStart, selectionEnd: selectionEnd };
    } catch (_) {
      return null;
    }
  }

  function setSpellingContextStatus(entry, text, kind) {
    const popover = $("correction-popover");
    if (!popover || state.proofreadingActive !== entry || popover.hidden || popover.getAttribute("aria-hidden") === "true") return;
    const message = $("correction-message");
    message.textContent = text;
    message.dataset.state = kind || "info";
    message.hidden = false;
    positionCorrectionPopover(entry, popover);
  }

  function requestSpellingContextRank(entry) {
    if (!entry || entry.kind !== "spelling" || !Array.isArray(entry.options) || entry.options.length < 2) return;
    if (entry.contextRankState === "done") {
      setSpellingContextStatus(entry, entry.contextRankStatus || "Showing spelling suggestions.", entry.contextRankStatusKind || "ready");
      return;
    }
    if (entry.contextRankRequestId) {
      const pending = state.spellingContextRankRequests.get(entry.contextRankRequestId);
      if (pending && state.proofreadingActive === entry) pending.popoverSessionId = state.proofreadingPopoverSessionId;
      setSpellingContextStatus(entry, "Checking sentence context locally. First use may download about 97 MB.", "loading");
      return;
    }
    const context = correctionContext(entry);
    if (!context || context.paragraph.length > 5000) {
      entry.contextRankState = "done";
      entry.contextRankStatus = "Sentence context is unavailable; showing dictionary order.";
      entry.contextRankStatusKind = "unavailable";
      setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
      return;
    }
    const worker = ensureWritingContextWorker();
    if (!worker) {
      entry.contextRankState = "done";
      entry.contextRankStatus = "Local context ranking is unavailable; showing dictionary order.";
      entry.contextRankStatusKind = "unavailable";
      setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
      return;
    }
    const requestId = ++state.spellingContextRankRequestId;
    const pending = Object.assign({}, context, {
      requestId: requestId,
      entry: entry,
      word: entry.word,
      recordName: entry.recordName,
      popoverSessionId: state.proofreadingPopoverSessionId
    });
    entry.contextRankState = "pending";
    entry.contextRankRequestId = requestId;
    state.spellingContextRankRequests.set(requestId, pending);
    pending.timeoutId = window.setTimeout(function () {
      if (state.spellingContextRankRequests.get(requestId) !== pending) return;
      state.spellingContextRankRequests.delete(requestId);
      entry.contextRankRequestId = null;
      entry.contextRankState = "done";
      entry.contextRankStatus = "Local context ranking took too long; showing dictionary order.";
      entry.contextRankStatusKind = "unavailable";
      setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
    }, SPELLING_CONTEXT_RANK_TIMEOUT_MS);
    setSpellingContextStatus(entry, "Checking sentence context locally. First use may download about 97 MB.", "loading");
    try {
      worker.postMessage({
        type: "spelling-context-rank",
        requestId: requestId,
        payload: {
          paragraph: context.paragraph,
          selectionStart: context.selectionStart,
          selectionEnd: context.selectionEnd
        }
      });
    } catch (_) {
      state.spellingContextRankRequests.delete(requestId);
      window.clearTimeout(pending.timeoutId);
      entry.contextRankRequestId = null;
      entry.contextRankState = "done";
      entry.contextRankStatus = "Local context ranking is unavailable; showing dictionary order.";
      entry.contextRankStatusKind = "unavailable";
      setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
    }
  }

  function onSpellingContextRankMessage(event) {
    const message = event.data || {};
    const pending = state.spellingContextRankRequests.get(message.requestId);
    if (!pending) return;
    const entry = pending.entry;
    const popover = $("correction-popover");
    const isPopoverOpen = state.proofreadingActive === entry && popover && !popover.hidden && popover.getAttribute("aria-hidden") !== "true";
    const isOpen = isPopoverOpen && state.proofreadingPopoverSessionId === pending.popoverSessionId;
    if (message.type === "spelling-context-rank-progress") {
      if (!isOpen) return;
      const progress = message.progress || {};
      if (progress.phase === "download" && Number(progress.total) > 0) {
        const percent = Math.max(0, Math.min(100, Math.round(Number(progress.loaded) / Number(progress.total) * 100)));
        setSpellingContextStatus(entry, "Loading local writing model · " + percent + "% · about 97 MB on first use.", "loading");
      } else if (progress.phase === "model") {
        setSpellingContextStatus(entry, "Loading the local writing model…", "loading");
      } else if (progress.phase === "tokenizer") {
        setSpellingContextStatus(entry, "Loading the local writing tokenizer…", "loading");
      } else {
        setSpellingContextStatus(entry, "Checking sentence context locally…", "loading");
      }
      return;
    }
    if (message.type !== "spelling-context-rank-result") return;
    state.spellingContextRankRequests.delete(message.requestId);
    window.clearTimeout(pending.timeoutId);
    entry.contextRankRequestId = null;
    if (!isOpen || !entry.marker.isConnected || state.selectedRecordName !== pending.recordName) {
      entry.contextRankState = "idle";
      if (isPopoverOpen) {
        entry.contextRankStatus = state.proofreadingPopoverSessionId === pending.popoverSessionId
          ? "The text changed during context ranking; showing dictionary order."
          : "The earlier context check was closed; showing dictionary order.";
        entry.contextRankStatusKind = "ready";
        setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
      }
      return;
    }
    const currentContext = correctionContext(entry);
    if (!currentContext || currentContext.paragraph !== pending.paragraph
      || currentContext.selectionStart !== pending.selectionStart
      || currentContext.selectionEnd !== pending.selectionEnd
      || entry.word !== pending.word) {
      entry.contextRankState = "idle";
      entry.contextRankStatus = "The text changed during context ranking; showing dictionary order.";
      entry.contextRankStatusKind = "ready";
      setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
      return;
    }
    if (entry.contextRankInteracted) {
      entry.contextRankState = "done";
      entry.contextRankStatus = "Suggestions stayed in place while you were choosing.";
      entry.contextRankStatusKind = "ready";
      setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
      return;
    }
    const result = message.result;
    const suggestions = result && Array.isArray(result.suggestions) ? result.suggestions : [];
    const wordSuggestion = suggestions.find(function (suggestion) {
      return suggestion && suggestion.status === "suggestion"
        && suggestion.start === pending.selectionStart
        && suggestion.end === pending.selectionEnd
        && suggestion.original === pending.word
        && typeof suggestion.replacement === "string";
    });
    const promoted = wordSuggestion
      ? window.ArborProofreading.promoteSpellingCandidate(entry.options, pending.word, wordSuggestion.replacement)
      : entry.options;
    const changed = promoted.length && promoted[0] !== entry.options[0];
    entry.contextRankState = "done";
    if (changed) {
      const selection = correctionOptionSelection(entry);
      entry.options = promoted;
      renderCorrectionOptions(entry, selection.focusedKey ? selection : null);
      entry.contextRankStatus = "Local sentence context moved one matching candidate first.";
      entry.contextRankStatusKind = "ready";
      $("correction-announcement").textContent = "Context-ranked spelling suggestions for " + entry.word + ": "
        + entry.options.map(function (option) { return option.label; }).join(", ") + ".";
    } else {
      entry.contextRankStatus = result && result.status === "unavailable"
        ? "Context ranking is unavailable; showing dictionary order."
        : "No safe context match; showing dictionary order.";
      entry.contextRankStatusKind = result && result.status === "unavailable" ? "unavailable" : "ready";
    }
    setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
  }

  function openCorrectionPopover(mark, focusFirst, rankWithContext) {
    const popover = $("correction-popover");
    const entry = currentCorrectionEntry(mark);
    if (!popover || !entry) return;
    cancelCorrectionPopoverClose();
    const opening = state.proofreadingActive !== entry || popover.hidden || popover.getAttribute("aria-hidden") === "true";
    if (!opening && !focusFirst && !rankWithContext) return;
    if (opening) {
      state.proofreadingActive?.marker.setAttribute("aria-expanded", "false");
      state.proofreadingPopoverSessionId += 1;
      entry.contextRankInteracted = false;
    }
    state.proofreadingActive = entry;
    state.proofreadingKeyboardOpen = Boolean(focusFirst);
    state.proofreadingFocusSelection = captureEditorSelection($("note-body"));
    entry.marker.setAttribute("aria-expanded", "true");
    const options = $("correction-options");
    options.setAttribute("role", "listbox");
    options.setAttribute("aria-label", (entry.kind === "spelling" ? "Spelling" : entry.message) + " suggestions");
    renderCorrectionOptions(entry, null);
    const message = $("correction-message");
    message.textContent = entry.kind === "spelling" ? "Spelling suggestion" : entry.message;
    delete message.dataset.state;
    const ignore = $("correction-ignore");
    ignore.setAttribute("aria-label", "Ignore this occurrence");
    ignore.hidden = false;
    const ignoreEverywhere = $("correction-ignore-everywhere");
    if (ignoreEverywhere) {
      ignoreEverywhere.hidden = !showIgnoreEverywhere(entry);
      ignoreEverywhere.setAttribute("aria-label", "Ignore this word everywhere");
    }
    const addToDictionary = $("correction-add-dictionary");
    const offerDictionary = entry.kind === "spelling" || (entry.kind === "grammar" && showIgnoreEverywhere(entry));
    if (addToDictionary) {
      addToDictionary.hidden = !offerDictionary;
      addToDictionary.setAttribute("aria-label", "Add " + entry.word + " to your proofreading dictionary");
    }
    popover.dataset.kind = entry.kind;
    $("correction-announcement").textContent = (entry.kind === "spelling" ? "Spelling suggestion" : entry.message)
      + (entry.insertionKey ? ". " : ". Current text: " + entry.word + ". ") + entry.options.map(function (option) { return option.label; }).join(", ")
      + ". Ignore this occurrence."
      + (showIgnoreEverywhere(entry) ? " Ignore this word everywhere." : "")
      + (entry.kind === "spelling" || (entry.kind === "grammar" && showIgnoreEverywhere(entry)) ? " Add to Dictionary." : "");
    popover.hidden = false;
    popover.setAttribute("aria-hidden", "false");
    popover.classList.remove("is-open");
    positionCorrectionPopover(entry, popover);
    window.requestAnimationFrame(function () {
      if (state.proofreadingActive === entry && currentCorrectionEntry(mark)) popover.classList.add("is-open");
    });
    if (focusFirst) {
      const first = popover.querySelector('[data-correction-option="0"]') || ignore;
      if (first && !first.hidden) first.focus({ preventScroll: true });
    }
    if (rankWithContext) requestSpellingContextRank(entry);
  }

  function closeCorrectionPopover(restoreFocus) {
    const popover = $("correction-popover");
    if (!popover || popover.hidden) return;
    cancelCorrectionPopoverClose();
    const active = state.proofreadingActive;
    const selection = state.proofreadingFocusSelection;
    const shouldRestore = Boolean(restoreFocus || state.proofreadingKeyboardOpen);
    popover.classList.remove("is-open");
    popover.setAttribute("aria-hidden", "true");
    state.proofreadingActive = null;
    state.proofreadingKeyboardOpen = false;
    state.proofreadingFocusSelection = null;
    if (active && active.marker && active.marker.isConnected) active.marker.setAttribute("aria-expanded", "false");
    window.setTimeout(function () { if (!popover.classList.contains("is-open")) popover.hidden = true; }, 140);
    if (shouldRestore && active && active.recordName === state.selectedRecordName) {
      const body = $("note-body");
      if (body) {
        body.focus({ preventScroll: true });
        if (selection) restoreEditorSelection(body, selection);
      }
    }
    if (state.cascadeRepaintPending) flushCascadeRepaint($("note-body"));
  }

  function handleCorrectionPopoverKeydown(event) {
    const popover = $("correction-popover");
    if (!popover || popover.hidden || !state.proofreadingActive) return;
    const items = Array.from(popover.querySelectorAll(".correction-option, #correction-ignore, #correction-ignore-everywhere, #correction-add-dictionary")).filter(function (item) { return !item.hidden; });
    if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); closeCorrectionPopover(true); return;
    }
    if (!items.includes(document.activeElement)) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      state.proofreadingActive.contextRankInteracted = true;
      const current = items.indexOf(document.activeElement);
      const offset = event.key === "ArrowDown" ? 1 : -1;
      const next = items[(current + offset + items.length) % items.length];
      items.forEach(function (item) { item.setAttribute("aria-selected", String(item === next)); });
      next.focus({ preventScroll: true });
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      document.activeElement.click();
    }
  }

  function applyCorrectionOption(optionIndex, selectedEntry) {
    const entry = selectedEntry || state.proofreadingActive;
    if (!entry || currentCorrectionEntry(entry.marker) !== entry) return;
    const option = entry.options[optionIndex];
    if (!option) return;
    const marker = entry.marker;
    if (entry.insertionKey && marker.textContent) return;
    const body = $("note-body");
    const parent = marker.parentNode;
    let highlight = null;
    closeCorrectionPopover(false);
    state.proofreadingDomDepth += 1;
    try {
    if (option.action === "remove-duplicate") {
      const before = marker.previousSibling;
      if (before && before.nodeType === Node.TEXT_NODE) before.nodeValue = before.nodeValue.replace(/\s+$/, "");
      marker.remove();
      const previous = parent.lastChild;
      if (previous && previous.nodeType === Node.TEXT_NODE) {
        const range = document.createRange(); range.setStart(previous, previous.length); range.collapse(true);
        const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      }
    } else {
      const replacementText = String(option.replacement == null ? option.label : option.replacement);
      highlight = createCorrectionHighlight(replacementText);
      marker.replaceWith(highlight);
      const range = document.createRange(); range.selectNodeContents(highlight); range.collapse(false);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    }
    } finally {
      state.proofreadingDomDepth = Math.max(0, state.proofreadingDomDepth - 1);
    }
    body.focus({ preventScroll: true });
    state.proofreadingAccepting = option.action !== "remove-duplicate";
    const learningApi = state.proofreadingLearningApi;
    if (learningApi && state.proofreadingLearning && option.action !== "remove-duplicate") {
      const kind = entry.transformClass || entry.kind;
      if (kind) commitProofreadingLearning(learningApi.acceptTransform(state.proofreadingLearning, kind));
    }
    body.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      inputType: option.action === "remove-duplicate" ? "deleteContentBackward" : "insertReplacementText",
      data: option.action === "remove-duplicate" ? null : String(option.replacement == null ? option.label : option.replacement)
    }));
    if (highlight) finishCorrectionHighlight(body, highlight);
    scheduleProofreading(body, highlight ? 280 : 0);
  }

  function ignoreCorrectionOccurrence() {
    const entry = state.proofreadingActive;
    if (!entry || entry.recordName !== state.selectedRecordName) return;
    let ignored = state.proofreadingIgnored.get(entry.recordName);
    if (!ignored) { ignored = new Set(); state.proofreadingIgnored.set(entry.recordName, ignored); }
    ignored.add(entry.occurrenceKey);
    const api = state.proofreadingLearningApi;
    if (api && state.proofreadingLearning) {
      const kind = entry.transformClass || entry.kind || "grammar";
      const label = entry.patternLabel || ((entry.message || "Suggestion") + ": " + entry.word);
      const next = api.ignorePattern(state.proofreadingLearning, { key: entry.occurrenceKey, label: label }, kind, label);
      const muted = next.muted.indexOf(kind) >= 0 && state.proofreadingLearning.muted.indexOf(kind) < 0;
      commitProofreadingLearning(next);
      if (muted) announceStatus(api.classLabel(kind) + " is paused. You can turn it back on in Settings, under Writing.");
    }
    const body = $("note-body");
    closeCorrectionPopover(false);
    if (body) scheduleProofreading(body, 0);
  }

  function ignoreCorrectionEverywhere() {
    const entry = state.proofreadingActive;
    if (!entry || !showIgnoreEverywhere(entry)) return;
    const api = state.proofreadingLearningApi;
    if (api && state.proofreadingLearning) commitProofreadingLearning(api.ignoreWord(state.proofreadingLearning, entry.word));
    const body = $("note-body");
    closeCorrectionPopover(false);
    if (body) scheduleProofreading(body, 0);
  }

  function renderLearnedProofreading() {
    const list = $("proofreading-learning-entries");
    if (!list) return;
    list.replaceChildren();
    const api = state.proofreadingLearningApi;
    const rows = api && state.proofreadingLearning ? api.describeLearning(state.proofreadingLearning) : [];
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.className = "personal-dictionary-empty";
      empty.textContent = "Nothing learned yet.";
      list.appendChild(empty);
      return;
    }
    rows.forEach(function (row) {
      const item = document.createElement("li");
      item.className = "personal-dictionary-entry";
      const copy = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = row.title;
      const detail = document.createElement("small");
      detail.textContent = row.detail;
      copy.append(title, detail);
      const undo = document.createElement("button");
      undo.type = "button";
      undo.className = "personal-dictionary-remove";
      undo.textContent = "Undo";
      undo.dataset.learningUndo = row.kind;
      if (row.pattern) undo.dataset.learningKey = row.pattern;
      if (row.word) undo.dataset.learningWord = row.word;
      if (row.transformClass) undo.dataset.learningClass = row.transformClass;
      undo.setAttribute("aria-label", "Undo " + row.title);
      item.append(copy, undo);
      list.appendChild(item);
    });
  }

  function undoLearnedProofreading(button) {
    const api = state.proofreadingLearningApi;
    if (!api || !state.proofreadingLearning || !button) return;
    const kind = button.dataset.learningUndo;
    let next = state.proofreadingLearning;
    if (kind === "pattern") next = api.undoPattern(next, button.dataset.learningKey || "");
    else if (kind === "word") next = api.undoWord(next, button.dataset.learningWord || "");
    else if (kind === "muted") next = api.undoMute(next, button.dataset.learningClass || "");
    else if (kind === "accept") next = api.undoAccept(next, button.dataset.learningClass || "");
    else return;
    if (kind === "pattern" && button.dataset.learningKey) {
      state.proofreadingIgnored.forEach(function (ignored) { ignored.delete(button.dataset.learningKey); });
    }
    commitProofreadingLearning(next);
    const body = $("note-body");
    if (body) scheduleProofreading(body, 0);
  }

  function resetLearnedProofreading() {
    const api = state.proofreadingLearningApi;
    if (!api) return;
    state.proofreadingIgnored = new Map();
    commitProofreadingLearning(api.emptyLearning());
    const body = $("note-body");
    if (body) scheduleProofreading(body, 0);
  }

  function loadProofreadingLearning() {
    import("./proofreading-learning.mjs").then(function (api) {
      state.proofreadingLearningApi = api;
      state.proofreadingLearningStore = api.createLearningStore(indexedDB);
      return state.proofreadingLearningStore.load();
    }).then(function (learning) {
      state.proofreadingLearning = learning;
      renderLearnedProofreading();
      const body = $("note-body");
      if (body && state.selectedRecordName) scheduleProofreading(body, 0);
    }).catch(function (error) {
      console.warn("Proofreading preferences could not be loaded on this device.", error);
    });
  }

  function bindCorrectionPopover() {
    const popover = $("correction-popover");
    document.addEventListener("pointerover", onCorrectionPointer);
    document.addEventListener("pointermove", onCorrectionPointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", function (event) {
      if (event.pointerType !== "touch" && state.proofreadingActive) scheduleCorrectionPopoverClose(false);
    });
    popover.addEventListener("pointerenter", cancelCorrectionPopoverClose);
    popover.addEventListener("pointerleave", function (event) {
      if (event.pointerType === "touch") scheduleCorrectionPopoverClose(false);
    });
    popover.addEventListener("focusout", function (event) {
      if (!event.relatedTarget || !popover.contains(event.relatedTarget)) scheduleCorrectionPopoverClose(false);
    });
    popover.addEventListener("click", function (event) {
      const option = event.target.closest("[data-correction-option]");
      if (option) applyCorrectionOption(Number(option.dataset.correctionOption));
      else if (event.target.closest("#correction-ignore-everywhere")) ignoreCorrectionEverywhere();
      else if (event.target.closest("#correction-ignore")) ignoreCorrectionOccurrence();
      else if (event.target.closest("#correction-add-dictionary")) {
        const active = state.proofreadingActive;
        if (!active || (active.kind !== "spelling" && !(active.kind === "grammar" && showIgnoreEverywhere(active)))) return;
        const word = active.word;
        closeCorrectionPopover(false);
        claimManualDictionaryTerm(word);
        queuePersonalDictionaryOperation(word, false);
      }
    });
    loadProofreadingLearning();
    document.addEventListener("pointerdown", function (event) {
      state.proofreadingLastPointerType = event.pointerType || "";
      const mark = correctionMarkFromEvent(event);
      const entry = currentCorrectionEntry(mark);
      if (entry && entry.kind === "capitalization" && event.pointerType === "touch") {
        event.preventDefault();
        openCorrectionPopover(mark, false);
        return;
      }
      if (!event.target.closest("#correction-popover") && !mark) closeCorrectionPopover(false);
    });
    document.addEventListener("keydown", handleCorrectionPopoverKeydown, true);
    document.addEventListener("scroll", function (event) {
      if (!popover.contains(event.target)) closeCorrectionPopover(false);
    }, true);
  }

  function ensureWritingContextWorker() {
    if (!proofreadingDictionary || !window.ArborProofreading) return null;
    if (state.writingContextWorker) return state.writingContextWorker;
    if (typeof Worker !== "function") return null;
    try {
      const worker = new Worker("./paragraph-proofreading-worker.js?v=arb-190-instant-launch-20261125-a", {
        type: "module",
        name: "arbor-on-device-paragraph-proofreading"
      });
      worker.addEventListener("message", onSpellingContextRankMessage);
      worker.addEventListener("message", onAutomaticSpellingContextMessage);
      worker.addEventListener("message", onCapitalizationContextMessage);
      worker.addEventListener("error", function () {
        cancelAutomaticSpellingContextRequests();
        window.clearTimeout(state.capitalizationContextTimeout);
        state.capitalizationContextPending = null;
        state.capitalizationContextRerun = false;
        const requests = Array.from(state.spellingContextRankRequests.values());
        state.spellingContextRankRequests.clear();
        requests.forEach(function (request) {
          window.clearTimeout(request.timeoutId);
          const entry = request.entry;
          entry.contextRankRequestId = null;
          if (state.proofreadingActive === entry) {
            entry.contextRankState = "done";
            entry.contextRankStatus = "Local context ranking is unavailable; showing dictionary order.";
            entry.contextRankStatusKind = "unavailable";
            setSpellingContextStatus(entry, entry.contextRankStatus, entry.contextRankStatusKind);
          } else {
            entry.contextRankState = "idle";
          }
        });
      });
      state.writingContextWorker = worker;
      return worker;
    } catch (_) {
      return null;
    }
  }

  function noteEditInProgress(recordName) {
    if (!recordName) return false;
    if (state.editQueue.some(function (edit) { return edit.recordName === recordName; })) return true;
    return state.selectedRecordName === recordName && (state.dirty || state.saveFlightCount > 0);
  }

  function selectRestoredNote(note) {
    // A refresh of the legacy library can finish while the user is typing.
    if (activeRichNote) return;
    if (note?.rich) {
      if (!launchingInvitation && !sharedPage) void openNote(note.recordName, { skipHistory: true });
      return;
    }
    if (launchingInvitation || sharedPage?.guest || (sharedPage && note?.recordName === state.selectedRecordName)) return;
    if (!note) {
      if (noteEditInProgress(state.selectedRecordName)) return;
      selectNote(null);
      return;
    }
    if (state.selectedRecordName === note.recordName && state.editor && noteEditInProgress(note.recordName)) return;
    if (noteEditInProgress(state.selectedRecordName) && state.selectedRecordName !== note.recordName) return;
    selectNote(note);
  }

  function renderNoteBodySkeleton(message, note) {
    const loading = document.createElement("div");
    loading.className = "editor-load-state editor-note-loading";
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    status.textContent = message;
    loading.append(status);
    if (note && note.preview && !note.previewUnavailable) {
      const excerpt = document.createElement("p");
      excerpt.className = "editor-loading-excerpt";
      excerpt.textContent = note.preview;
      loading.append(excerpt);
    }
    const bars = document.createElement("div");
    bars.className = "editor-note-skeleton";
    bars.setAttribute("aria-hidden", "true");
    bars.append(...skeletonLines(["95%", "87%", "67%", "92%", "81%", "53%"]));
    loading.append(bars);
    $("rich-editor").replaceChildren(loading);
    return loading;
  }

  const UNSUPPORTED_NOTE_FORMAT = "Update Arbor to edit this note. It uses a newer storage format.";

  function usesUnsupportedNoteFormat(record) {
    if (record?.recordType !== "ArborNote") return false;
    const epoch = fieldValue(record, "schemaEpoch");
    const storage = fieldValue(record, "bodyStorageRaw");
    return (epoch != null && epoch !== 0 && epoch !== 1) ||
      (storage != null && storage !== "" && storage !== "inline" && storage !== "asset");
  }

  function requireWritableNoteFormat(record) {
    if (usesUnsupportedNoteFormat(record)) throw new Error(UNSUPPORTED_NOTE_FORMAT);
  }

  function renderUnsupportedNoteFormat() {
    $("note-title").readOnly = true;
    const message = document.createElement("p");
    message.className = "editor-load-state";
    message.setAttribute("role", "status");
    message.textContent = UNSUPPORTED_NOTE_FORMAT;
    $("rich-editor").replaceChildren(message);
  }

  function renderUnavailableNoteBody(recordName) {
    if (usesUnsupportedNoteFormat(state.records.get(recordName))) {
      renderUnsupportedNoteFormat();
      return;
    }
    const offline = browserOffline();
    const disconnected = !state.database;
    if (disconnected && !offline && !state.loadRecordsErrorMessage) {
      renderNoteBodySkeleton("Waiting for iCloud to open this note…",
        state.notes.find(function (note) { return note.recordName === recordName; }));
      return;
    }
    const message = document.createElement("div");
    message.className = "editor-load-state is-error";
    const label = document.createElement("p");
    label.setAttribute("role", "status");
    if (offline) label.textContent = "Reconnect to the internet to open this note from iCloud.";
    else if (disconnected) label.textContent = "This note’s text is stored in iCloud. Reconnect to open it.";
    else label.textContent = "This note’s text could not load.";
    message.append(label);
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "editor-retry-button";
    retry.textContent = disconnected ? "Reconnect to iCloud" : "Try again";
    retry.addEventListener("click", function () {
      if (browserOffline()) return;
      if (!state.database) {
        openCachedSignInRecovery();
        return;
      }
      const note = state.notes.find(function (item) { return item.recordName === recordName; });
      if (note && state.selectedRecordName === recordName) selectNote(note);
    });
    message.append(retry);
    $("rich-editor").replaceChildren(message);
  }

  function selectNote(note, listUnchanged) {
    if (activeRichNote) {
      if (richLibrary?.current() && richInputProblem && !persistRichInput()) return;
      filingUI?.leave();
      firstFilingHandle = null;
      activeRichNote.close();
      activeRichNote = readRichDocument = null;
      $("note-title").hidden = false;
      richInputProblem = false;
    }
    if (sharedPage && sharedNoteDialog && !sharedNoteDialog.canLeave() && sharedNoteSession()) {
      showToast("Finishing your edit…");
      return;
    }
    ++sharedPageGeneration;
    if (sharedPage) sharedNoteDialog?.close();
    sharedPage = null;
    $("shared-page-feedback").hidden = true;
    if (noteVersionBurst?.noteId && noteVersionBurst.noteId !== note?.recordName) captureActiveNoteVersion();
    window.clearTimeout(state.proofreadingTimer);
    window.clearTimeout(state.capitalizationContextTimer);
    window.clearTimeout(state.capitalizationContextTimeout);
    state.proofreadingRequestId += 1;
    state.proofreadingPending = null;
    state.capitalizationContextPending = null;
    state.capitalizationContextRerun = false;
    closeCorrectionPopover(false);
    const workspace = $("note-workspace");
    const empty = $("empty-state");
    $("note-page").inert = Boolean(note && sharePreparingRecord === note.recordName);
    if (!note) {
      if (state.editor) { state.editor.destroy(); state.editor = null; }
      $("rich-editor").replaceChildren();
      workspace.hidden = true; empty.hidden = false;
      $("note-actions-button").hidden = true;
      state.selectedRecord = null; state.selectedRecordName = null;
      renderNoteOwnership();
      toggleAboutPanel(false, { immediate: true });
      state.editorHistoryBaseline = null;
      state.draftBaseline = null;
      state.bodyDirty = false;
      hideDraftBanner();
      clearSaveProblem();
      frame.classList.remove("mobile-note-open", "mobile-editor-open");
      renderOpenNoteTabs();
      renderAccountGreeting();
      return;
    }
    const previousTitle = note.title;
    useWarmPreviewBody(note);
    state.selectedRecord = note.record;
    state.selectedRecordName = note.recordName;
    renderNoteOwnership();
    applyNoteFontStyle(note);
    registerOpenNote(note);
    $("note-actions-button").hidden = false;
    state.dirty = false;
    state.bodyDirty = false;
    state.showCreatedDate = false;
    $("note-title").value = editorTitleValue(note);
    fitTitle();
    renderNoteDate(note);
    $("folder-select").innerHTML = '<option value="">Unfiled</option>' + state.folders.map(function (folder) {
      return '<option value="' + escapeHTML(folder.path) + '">' + escapeHTML(folder.path) + "</option>";
    }).join("");
    $("folder-select").value = note.folderPath || "";
    $("star-button").hidden = state.nativeSchema;
    $("star-button").classList.toggle("is-starred", note.starred);
    $("star-button").setAttribute("aria-label", note.starred ? "Unstar note" : "Star note");
    $("star-button").title = note.starred ? "Unstar note" : "Star note";
    empty.hidden = true; workspace.hidden = false;
    workspace.classList.remove("note-entering");
    void workspace.offsetWidth;
    workspace.classList.add("note-entering");
    if (state.editor) { state.editor.destroy(); state.editor = null; }
    $("rich-editor").replaceChildren();
    $("rich-editor").classList.remove("toolbar-open");

    const nativeNeedsBody = state.nativeSchema && isNativeModelRecord(note.record, "CapturedNote") &&
      !noteBodyLoaded(note);
    const legacyNeedsBody = !state.nativeSchema && note.record.recordType === "ArborNote" &&
      !noteBodyLoaded(note);
    const needsBody = nativeNeedsBody || legacyNeedsBody;
    const sharedOwner = ownedShareRecord(note.record);
    $("note-title").readOnly = needsBody || sharedOwner;
    if (usesUnsupportedNoteFormat(note.record)) {
      renderUnsupportedNoteFormat();
    } else if (sharedOwner) {
      const loading = openSharedPage(note);
      sharedPage.loading = loading;
    } else if (needsBody && draftFor(note.recordName) && revealRecoveredDraft(note, false)) {
      $("note-title").readOnly = false;
    } else if (needsBody && (!state.database || browserOffline())) {
      renderUnavailableNoteBody(note.recordName);
    } else if (needsBody) {
      const recordName = note.recordName;
      const session = state.accountSession;
      const loading = renderNoteBodySkeleton("Opening note…", note);
      const bodyPromise = nativeNeedsBody ? ensureNativeTextBody(note) : ensureWebTextBody(note);
      bodyPromise.then(function () {
        if (session !== state.accountSession || state.selectedRecordName !== recordName || !loading.isConnected) return;
        if (!noteIsStillLoaded(recordName)) {
          selectNote(null);
          renderNotes();
          return;
        }
        state.selectedRecord = note.record;
        if (usesUnsupportedNoteFormat(note.record)) {
          renderUnsupportedNoteFormat();
          return;
        }
        $("note-title").value = editorTitleValue(note);
        rememberSyncBaseline(note.recordName, { title: note.title, body: note.editorBody || "" });
        $("note-title").readOnly = false;
        if (!revealRecoveredDraft(note)) createEditor(note.editorBody);
        renderNotes();
      }).catch(function () {
        if (session !== state.accountSession || state.selectedRecordName !== recordName || !loading.isConnected) return;
        renderUnavailableNoteBody(recordName);
      });
    } else {
      if (!state.noteSaveFlights.has(note.recordName)) {
        rememberSyncBaseline(note.recordName, { title: note.title, body: note.editorBody || "" });
      }
      if (!revealRecoveredDraft(note)) createEditor(note.editorBody);
    }
    if (window.matchMedia("(max-width: 760px)").matches) frame.classList.add("mobile-note-open", "mobile-editor-open");
    if (listUnchanged && (previousTitle === note.title || noteSorting.dateFieldFor(state.preferences.noteSortOrder))) {
      renderOpenNoteTabs();
      updatePreviewRow(note.recordName);
      applyListCursor();
    } else renderNotes();
  }

  async function prepareEditorNavigation() {
    if (activeRichNote) {
      filingUI?.stopPending();
      return !richInputProblem || persistRichInput();
    }
    if (sharedPage && sharedNoteDialog) return sharedNoteDialog.prepareToLeave();
    captureActiveNoteVersion();
    const recordName = state.selectedRecordName;
    const saves = state.noteSaveFlights.get(recordName) || [];
    if (!state.dirty && (!saves.length || sameSyncDocument(draftFor(recordName), saves[saves.length - 1]))) return true;
    if (state.dirty && state.pendingEditFlush?.recordName !== recordName) {
      persistCurrentDraft();
      if (sameSyncDocument(draftFor(recordName), editorDraftParts())) {
        flushSave().catch(function () {});
        return true;
      }
    }
    await flushSave();
    if (!state.dirty || sameSyncDocument(draftFor(state.selectedRecordName), editorDraftParts())) return true;
    showSaveProblem("This browser couldn’t store your latest edit. Keep this note open until it saves to iCloud.", state.selectedRecordName);
    return false;
  }

  async function openNote(recordName, options) {
    if (launchingInvitation) { ++sharedInviteLoad; launchingInvitation = false; }
    sharedNoteDialog?.cancelOpeningLink();
    const request = ++noteOpenRequest;
    if (richLibrary?.current() && richLibrary.notes.has(recordName)) return openRichComposition(recordName.slice("rich-note-".length), undefined, request, options);
    const tabIntent = options && options.tabIntent === "new" ? "new" : "replace";
    const session = state.accountSession;
    const eligible = options?.eligible;
    if (eligible && !eligible()) return false;
    state.restoreHiddenNoteName = "";
    state.listCursor = recordName;
    if (state.selectedRecordName === recordName) {
      prepareNoteTabOpen(recordName, tabIntent);
      renderOpenNoteTabs();
      if (window.matchMedia("(max-width: 760px)").matches) frame.classList.add("mobile-note-open", "mobile-editor-open");
      applyListCursor(); return true;
    }
    try {
      if (!(await prepareEditorNavigation())) return false;
      const hasSavedLibrary = state.paintedFromCache && state.cacheKey;
      if (request !== noteOpenRequest || session !== state.accountSession || state.accountCacheSuspended || (!state.database && !hasSavedLibrary)) return false;
      if (eligible && !eligible()) return false;
      const invited = invitedNoteTabs.get(recordName);
      if (invited) {
        selectNote(null);
        sharedNoteDialog.openAccepted(invited.invite);
        return true;
      }
      const note = state.notes.find(function (item) { return item.recordName === recordName; });
      if (!note) return false;
      prepareNoteTabOpen(recordName, tabIntent);
      if (!options || !options.skipHistory) recordNoteHistory(recordName);
      selectNote(note, !state.skipNextListTransition);
      return true;
    } catch (error) { showToast(readableError(error), true); }
    return false;
  }

  async function closeNoteTab(recordName) {
    let index = state.openNoteTabs.indexOf(recordName);
    if (index < 0) return "";
    const session = state.accountSession;
    if (state.selectedRecordName === recordName || state.activeNoteTabName === recordName) {
      try { if (!(await prepareEditorNavigation())) return ""; }
      catch (error) { showToast(readableError(error), true); return ""; }
      if (session !== state.accountSession) return "";
      index = state.openNoteTabs.indexOf(recordName);
      if (index < 0) return "";
    }
    const wasActive = state.selectedRecordName === recordName || state.activeNoteTabName === recordName;
    const nextName = wasActive ? (state.openNoteTabs[index + 1] || state.openNoteTabs[index - 1] || "") : "";
    const pendingNote = state.notes.find(function (note) { return note.recordName === recordName; });
    if (state.pendingNewNoteRecords.has(recordName) && !state.noteSaveFlights.has(recordName) && pendingNote && pendingNote.title === "Untitled" && !String(pendingNote.editorBody || "")) {
      state.pendingNewNoteRecords.delete(recordName);
      state.pendingNewNoteNavigation.delete(recordName);
      state.records.delete(recordName);
      clearDraft(recordName);
      syncDerivedCollections();
    }
    state.openNoteTabs.splice(index, 1);
    invitedNoteTabs.delete(recordName);
    if (wasActive) state.activeNoteTabName = nextName;
    persistOpenNoteTabs();
    renderOpenNoteTabs();
    if (wasActive && nextName) await openNote(nextName);
    else if (wasActive) {
      state.selectedRecordName = null;
      selectNote(null);
    }
    renderAll();
    return wasActive ? nextName : "";
  }

  function loadAssetBody(record) {
    return readTextAsset(fieldValue(record, "bodyAsset"));
  }

  async function readTextAsset(asset) {
    const url = asset && (asset.downloadURL || asset.url);
    if (!url) throw new Error("This note’s attachment could not be opened.");
    const response = await fetch(url);
    if (!response.ok) throw new Error("Could not download this note’s text asset.");
    return await (await response.blob()).text();
  }

  async function ensureWebRecordZone() {
    const services = window.ArborCloudKitWebServices;
    const transport = state.arborCloudKitTransport;
    if (!services || typeof services.CloudKitEncryptedWebServices !== "function" || !transport) {
      throw new Error("Arbor could not prepare its private notes zone in iCloud.");
    }
    const client = new services.CloudKitEncryptedWebServices({
      containerIdentifier: config.containerIdentifier,
      environment: config.environment || "development",
      apiToken: String(config.apiToken || ""),
      authTokenStore: transport.authTokenStore,
      fetchImpl: transport.fetch
    });
    state.libraryLoadOperation = "zones/modify";
    const ensured = await client.ensureRecordZone(cloudKitWebZone.ARBOR_WEB_ZONE_ID);
    return ensured.zoneID || cloudKitWebZone.ARBOR_WEB_ZONE_ID;
  }

  function webBodyFingerprint(record) {
    return record?.recordType === "ArborNote" ? String(fieldValue(record, "contentFingerprint") || "") : "";
  }

  function sameWebBody(previous, next) {
    const fingerprint = webBodyFingerprint(previous);
    return fingerprint && fingerprint === webBodyFingerprint(next) &&
      fieldValue(previous, "bodyStorageRaw") === fieldValue(next, "bodyStorageRaw");
  }

  function libraryBodyCacheRevision(record) {
    const fingerprint = webBodyFingerprint(record);
    return fingerprint ? "body:" + fingerprint + ":" + String(fieldValue(record, "bodyStorageRaw") || "") : previewRecordRevision(record);
  }

  function cachedBodyIsStale(previous, next) {
    if (!previous || sameWebBody(previous, next)) return false;
    const previousChangeTag = String(previous.recordChangeTag || "");
    const nextChangeTag = String(next.recordChangeTag || "");
    if (previousChangeTag && nextChangeTag && previousChangeTag !== nextChangeTag) return true;
    const previousModified = String(fieldValue(previous, "modifiedAt") || "");
    const nextModified = String(fieldValue(next, "modifiedAt") || "");
    if (previousModified !== nextModified) return true;
    const previousFingerprint = String(fieldValue(previous, "contentFingerprint") || "");
    const nextFingerprint = String(fieldValue(next, "contentFingerprint") || "");
    return Boolean(previousFingerprint && nextFingerprint && previousFingerprint !== nextFingerprint);
  }

  function applyLibraryRecord(record) {
    if (!cloudKitWebZone.isLibraryRecord(record, state.nativeSchema)) return;
    const previous = state.records.get(record.recordName);
    if (noteMetadata.isPermanentlyDeletedNote(previous) && !noteMetadata.isPermanentlyDeletedNote(record)) return;
    const permanentlyDeleted = noteMetadata.isPermanentlyDeletedNote(record);
    const retryBlockedRevision = state.previewRetryBlocks.get(record.recordName);
    if (retryBlockedRevision != null && retryBlockedRevision !== previewRecordRevision(record)) {
      state.previewRetryBlocks.delete(record.recordName);
    }
    state.records.set(record.recordName, record);
    const warm = state.warmPreviewBodies.get(record.recordName);
    if (warm && warm.requestRevision !== previewRecordRevision(record)) state.warmPreviewBodies.delete(record.recordName);
    if (permanentlyDeleted || cachedBodyIsStale(previous, record)) {
      state.bodyCache.delete(record.recordName);
      state.previewCache.delete(record.recordName);
      state.previewCacheRevision.delete(record.recordName);
      state.previewStaleNames.add(record.recordName);
      state.previewLoadErrors.delete(record.recordName);
    } else if (previous && previewIsCurrent(record.recordName, previous)) {
      state.previewCacheRevision.set(record.recordName, previewRecordRevision(record));
    }
    if (permanentlyDeleted) {
      state.syncBaselines.delete(record.recordName);
      getNoteVersionContext().then(async context => {
        if (!context?.current()) return;
        const removed = await context.store.forgetDeleted(record.recordName);
        if (context.current()) updateNoteVersionView(record.recordName, removed);
      }).catch(() => {});
    }
  }

  async function loadZoneRecords(session) {
    if (!accountSessionCurrent(session)) return;
    state.loadingRecords = true; state.libraryLoadSlow = false; state.libraryLoadSlowMessage = ""; state.loadRecordsErrorMessage = ""; state.libraryLoadOperation = ""; renderNotes();
    if (config.schemaMode === "web") {
      state.nativeSchema = false;
      state.nativeZoneID = await ensureWebRecordZone();
      if (!accountSessionCurrent(session)) { state.loadingRecords = false; return; }
    } else if (!state.nativeZoneID) {
      const zoneResponse = assertResponse(await state.database.fetchAllRecordZones());
      if (!accountSessionCurrent(session)) { state.loadingRecords = false; return; }
      const zoneEntries = zoneResponse.zones || [];
      const nativeZone = zoneEntries.find(function (zone) {
        const id = zone.zoneID || zone;
        return id.zoneName === "com.apple.coredata.cloudkit.zone";
      });
      if (nativeZone) {
        state.nativeSchema = true;
        state.nativeZoneID = nativeZone.zoneID || nativeZone;
      } else {
        state.nativeSchema = false;
        state.nativeZoneID = await ensureWebRecordZone();
        if (!accountSessionCurrent(session)) { state.loadingRecords = false; return; }
      }
    }
    if (!accountSessionCurrent(session)) { state.loadingRecords = false; return; }
    state.nativeZoneExists = true;
    const fetchChanges = async function (startToken) {
      let token = startToken || null; let more = true; let safety = 0;
      while (more && safety < 1000) {
        if (!accountSessionCurrent(session) || !state.nativeZoneID) return;
        const options = cloudKitWebZone.metadataChangeOptions(state.nativeSchema, state.nativeZoneID);
        if (token) options.syncToken = token;
        state.libraryLoadOperation = "zones/fetch-changes";
        let response;
        try {
          response = assertResponse(await state.database.fetchRecordZoneChanges(options));
        } catch (error) {
          throw withCloudKitOperation(error, "zones/fetch-changes");
        }
        if (!accountSessionCurrent(session) || !state.nativeZoneID) return;
        const zones = response.zones || [];
        const changes = zones.find(function (zone) {
          const id = zone.zoneID || {};
          return id.zoneName === state.nativeZoneID.zoneName;
        }) || zones[0];
        if (!changes) break;
        (changes.records || []).forEach(function (record) {
          applyLibraryRecord(record);
        });
        (changes.deletedRecords || []).forEach(function (record) {
          if (noteMetadata.isPermanentlyDeletedNote(state.records.get(record.recordName))) return;
          state.records.delete(record.recordName); state.bodyCache.delete(record.recordName);
          state.previewCache.delete(record.recordName); state.previewLoadErrors.delete(record.recordName);
          state.warmPreviewBodies.delete(record.recordName);
          state.previewCacheRevision.delete(record.recordName); state.previewStaleNames.delete(record.recordName);
          state.previewRetryBlocks.delete(record.recordName);
        });
        token = changes.syncToken || token; state.syncToken = token;
        syncDerivedCollections();
        // Visible notes can fill in while later pages of metadata arrive.
        if (state.notes.length) state.previewHydrationReady = true;
        renderAll();
        more = Boolean(changes.moreComing); safety += 1;
      }
    };
    try { await fetchChanges(state.syncToken); }
    catch (error) {
      if (!accountSessionCurrent(session)) { state.loadingRecords = false; return; }
      const message = String(error && (error.reason || error.message || error.description) || error);
      if (!state.syncToken || !/CHANGE.?TOKEN|SYNC.?TOKEN|TOKEN.*EXPIRED|EXPIRED.*TOKEN/i.test(message)) throw error;
      state.records = new Map(); state.bodyCache = new Map(); state.previewCache = new Map();
      state.previewCacheRevision = new Map(); state.previewStaleNames = new Set(); state.previewRetryBlocks = new Map(); resetPreviewHydration(); state.syncToken = null;
      syncDerivedCollections(); renderAll(); await fetchChanges(null);
    }
    if (!accountSessionCurrent(session)) { state.loadingRecords = false; return; }
    state.libraryLoadOperation = ""; state.loadingRecords = false; state.libraryLoadSlow = false; state.libraryLoadSlowMessage = "";
    syncDerivedCollections(); renderAll();
    if (!state.prepareInitialNotes) selectLoadedLibraryNote();
    scheduleLibraryCacheWrite();
  }

  function selectLoadedLibraryNote() {
    if (launchingInvitation || sharedPage) return;
    const restoredState = restoreOpenTabsForLoadedNotes();
    const first = noteSorting.sortNotes(state.notes.filter(function (note) { return !isArchived(note.record); }), state.preferences.noteSortOrder)[0];
    const current = state.notes.find(function (note) { return note.recordName === state.selectedRecordName && !isArchived(note.record); });
    if (state.preferences.tabsEnabled && restoredState.note) selectRestoredNote(restoredState.note);
    else if (restoredState.hidden) selectRestoredNote(null);
    else if (!state.preferences.tabsEnabled && currentNoteFromHistory()) selectRestoredNote(currentNoteFromHistory());
    else if (current) selectRestoredNote(current); else if (first) selectRestoredNote(first); else selectRestoredNote(null);
  }

  function sameSyncDocument(left, right) {
    return Boolean(left && right && left.title === right.title && left.body === right.body);
  }

  function replaceActiveEditorDocument(recordName, documentValue) {
    if (sharedPage) return false;
    if (state.selectedRecordName !== recordName || !state.editor) return false;
    const note = state.notes.find(function (item) { return item.recordName === recordName; });
    if (!note) return false;
    const record = state.records.get(recordName) || state.selectedRecord;
    if (record) state.selectedRecord = record;
    note.title = documentValue.title;
    note.editorBody = documentValue.body;
    note.body = isNativeModelRecord(record, "CapturedNote")
      ? documentValue.body
      : documentValue.title + "\n\n" + documentValue.body;
    note.preview = previewText(documentValue.body);
    note.previewUnavailable = false;
    refreshLexicalNote(note);
    const titleInput = $("note-title");
    if (titleInput && document.activeElement !== titleInput) {
      titleInput.value = editorTitleValue(note);
      fitTitle();
    }
    if (state.editor.getMarkdown() !== documentValue.body) state.editor.replaceMarkdown(documentValue.body);
    return true;
  }

  function applyRemoteDocumentToActiveEditor(record, documentValue) {
    const recordName = record.recordName;
    if (state.selectedRecordName !== recordName || state.dirty || state.saveFlightCount > 0 || !state.editor) return false;
    state.selectedRecord = record;
    if (!replaceActiveEditorDocument(recordName, documentValue)) return false;
    const note = state.notes.find(function (item) { return item.recordName === recordName; });
    state.bodyDirty = false;
    state.dirty = false;
    state.draftBaseline = null;
    clearDraft(recordName);
    rememberSyncBaseline(recordName, documentValue);
    state.editorHistoryBaseline = captureEditorHistorySnapshot({ editorBodyChanged: true });
    hideDraftBanner();
    clearSaveProblem(recordName);
    if (note) renderNoteDate(note);
    renderAboutPanel();
    return true;
  }

  async function refreshZoneRecords(session) {
    if (!accountSessionCurrent(session) || state.prepareInitialNotes || !state.nativeZoneID || document.visibilityState === "hidden") return;
    if (state.realtimeSyncPromise) return state.realtimeSyncPromise;
    if (noteSelectionOperation?.optimisticArchive) return;
    const database = state.database;
    const zoneID = state.nativeZoneID;
    const nativeSchema = state.nativeSchema;
    state.realtimeSyncPromise = (async function () {
      let token = state.syncToken;
      let more = true;
      let safety = 0;
      const changedNames = new Set();
      const cachedMetadataChanges = new Set();
      const deletedNames = new Set();
      while (more && safety < 1000) {
        if (!accountSessionCurrent(session) || database !== state.database || zoneID !== state.nativeZoneID) return;
        const options = cloudKitWebZone.metadataChangeOptions(nativeSchema, zoneID);
        if (token) options.syncToken = token;
        let response;
        try { response = assertResponse(await database.fetchRecordZoneChanges(options)); }
        catch (error) {
          const message = cloudKitErrorText(error);
          if (token && /CHANGE.?TOKEN|SYNC.?TOKEN|TOKEN.*EXPIRED|EXPIRED.*TOKEN/i.test(message)) {
            token = null;
            state.syncToken = null;
            more = true;
            continue;
          }
          throw error;
        }
        if (!accountSessionCurrent(session)) return;
        const zones = response.zones || [];
        const changes = zones.find(function (zone) {
          const id = zone.zoneID || {};
          return id.zoneName === zoneID.zoneName;
        }) || zones[0];
        if (!changes) break;
        (changes.records || []).forEach(function (record) {
          if (!cloudKitWebZone.isLibraryRecord(record, nativeSchema)) return;
          deletedNames.delete(record.recordName);
          const previous = state.records.get(record.recordName);
          if (previous?.recordChangeTag && previous.recordChangeTag === record.recordChangeTag) return;
          if (noteMetadata.isPermanentlyDeletedNote(previous) && !noteMetadata.isPermanentlyDeletedNote(record)) return;
          if (noteMetadata.isPermanentlyDeletedNote(record)) {
            changedNames.delete(record.recordName);
            cachedMetadataChanges.delete(record.recordName);
            deletedNames.add(record.recordName);
            state.pendingRemoteRecords.delete(record.recordName);
            applyLibraryRecord(record);
            return;
          }
          changedNames.add(record.recordName);
          if (record.recordName === state.selectedRecordName && (state.dirty || state.saveFlightCount > 0)) {
            state.pendingRemoteRecords.set(record.recordName, record);
            return;
          }
          if (sameWebBody(previous, record) && state.bodyCache.has(record.recordName)) {
            cachedMetadataChanges.add(record.recordName);
          } else cachedMetadataChanges.delete(record.recordName);
          applyLibraryRecord(record);
        });
        (changes.deletedRecords || []).forEach(function (record) {
          const recordName = record.recordName;
          if (noteMetadata.isPermanentlyDeletedNote(state.records.get(recordName))) return;
          changedNames.delete(recordName);
          cachedMetadataChanges.delete(recordName);
          deletedNames.add(recordName);
          if (recordName === state.selectedRecordName && noteEditInProgress(recordName)) {
            state.pendingRemoteRecords.set(recordName, null);
            return;
          }
          state.records.delete(recordName);
          state.bodyCache.delete(recordName);
          state.previewCache.delete(recordName);
          state.warmPreviewBodies.delete(recordName);
          state.previewLoadErrors.delete(recordName);
          state.previewCacheRevision.delete(recordName);
          state.previewStaleNames.delete(recordName);
          state.previewRetryBlocks.delete(recordName);
        });
        token = changes.syncToken || token;
        state.syncToken = token;
        more = Boolean(changes.moreComing);
        safety += 1;
      }
      if (!accountSessionCurrent(session)) return;
      if (changedNames.size || deletedNames.size) arborsBeta?.libraryChanged();
      const selectedName = state.selectedRecordName;
      const selectedChanged = selectedName &&
        !deletedNames.has(selectedName) && (changedNames.has(selectedName) || state.pendingRemoteRecords.has(selectedName)) &&
        !state.dirty && state.saveFlightCount === 0;
      let selectedDocument = null;
      let selectedRecord = null;
      if (selectedChanged && cachedMetadataChanges.has(selectedName) && !state.pendingRemoteRecords.has(selectedName)) {
        state.selectedRecord = state.records.get(selectedName);
      } else if (selectedChanged) {
        const fullResponse = assertResponse(await database.fetchRecords([selectedName], { zoneID: zoneID }));
        selectedRecord = (fullResponse.records || []).find(function (record) { return record.recordName === selectedName; });
        if (selectedRecord) {
          selectedDocument = await documentFromCloudKitRecord(selectedRecord, session, database, zoneID);
          if (!accountSessionCurrent(session)) return;
          if (state.dirty || state.saveFlightCount > 0) {
            state.pendingRemoteRecords.set(selectedName, selectedRecord);
          } else {
            state.records.set(selectedName, selectedRecord);
            const bodyText = isNativeModelRecord(selectedRecord, "CapturedNote")
              ? selectedDocument.body
              : selectedDocument.title + "\n\n" + selectedDocument.body;
            rememberRecordBody(selectedName, bodyText, session);
            state.pendingRemoteRecords.delete(selectedName);
          }
        }
      }
      if (changedNames.size || deletedNames.size || selectedRecord) {
        syncDerivedCollections();
        const selectedCurrent = state.records.get(state.selectedRecordName);
        if (deletedNames.has(state.selectedRecordName) &&
            (!selectedCurrent || (noteMetadata.isPermanentlyDeletedNote(selectedCurrent) && !noteEditInProgress(state.selectedRecordName)))) {
          const remaining = restoreOpenTabsForLoadedNotes();
          state.skipNextListTransition = true;
          selectRestoredNote(remaining.note);
        }
        if (selectedRecord && selectedDocument && !state.dirty && state.saveFlightCount === 0) {
          applyRemoteDocumentToActiveEditor(selectedRecord, selectedDocument);
        } else if (selectedChanged && cachedMetadataChanges.has(selectedName) && state.selectedRecordName === selectedName) {
          const note = state.notes.find(item => item.recordName === selectedName);
          if (note) {
            applyNoteFontStyle(note);
            renderNoteDate(note);
            renderAboutPanel();
          }
        }
        // Sync can finish during a click. Keep surviving rows interactive.
        state.skipNextListTransition = true;
        renderAll();
        enqueueChangedVisiblePreviews(changedNames);
        queueLibraryTextFill(session);
        scheduleLibraryCacheWrite();
      }
      if (accountSessionCurrent(session)) setConnection("Using your Apple Account.", true);
    })().catch(function (error) {
      if (accountSessionCurrent(session)) {
        const message = readableError(error);
        setConnection("Connected · waiting to sync", false);
        console.warn("Arbor could not refresh notes from iCloud.", message);
      }
    }).finally(function () { state.realtimeSyncPromise = null; });
    return state.realtimeSyncPromise;
  }

  function startRealtimeSync(session) {
    window.clearInterval(state.realtimeSyncTimer);
    state.realtimeSyncTimer = null;
    if (!accountSessionCurrent(session) || (!state.nativeZoneID && !richReady)) return;
    const refresh = function () {
      void refreshZoneRecords(session);
      const handle = activeRichNote;
      const editor = state.editor;
      const canPaint = () => accountSessionCurrent(session) && richLibrary?.current() &&
        handle === activeRichNote && editor === state.editor && document.visibilityState === "visible" && editor?.canPaintRich?.();
      if (handle && canPaint()) {
        // Background reads are retried by the next foreground tick. The local
        // journal and editor stay untouched when an account or revision changes.
        handle.refresh(canPaint, editor.replaceRichDocument)?.catch(() => {});
      }
    };
    refresh();
    // Leave room for autosave acknowledgement and a paint within the two-second
    // foreground sync target. Hidden tabs skip the CloudKit request.
    state.realtimeSyncTimer = window.setInterval(refresh, 1200);
  }

  async function configureRealtimeNotifications(session) {
    const container = state.container;
    const database = state.database;
    if (!container || !database || typeof database.saveSubscriptions !== "function" ||
        typeof container.addNotificationListener !== "function" || typeof container.registerForNotifications !== "function") return;
    try {
      if (!state.realtimeNotificationListenerAdded) {
        container.addNotificationListener(function () {
          if (state.database && !state.accountCacheSuspended) refreshZoneRecords(state.accountSession);
        });
        state.realtimeNotificationListenerAdded = true;
      }
      const zone = state.nativeZoneID;
      if (!zone || !accountSessionCurrent(session)) return;
      const subscription = {
        subscriptionType: "zone",
        subscriptionID: "arbor-active-note-sync-v1",
        zoneID: { zoneName: zone.zoneName, ownerName: zone.ownerName }
      };
      assertResponse(await database.saveSubscriptions(subscription));
      if (!accountSessionCurrent(session)) return;
      await container.registerForNotifications();
    } catch (error) {
      // CloudKit notifications improve latency but are not required for sync;
      // the foreground change-token refresh remains the reliable fallback.
      console.info("Arbor is using foreground iCloud refresh for live updates.", readableError(error));
    }
  }

  function ensureFullNativeRecord(note) {
    if (typeof fieldValue(note.record, "text") === "string" || fieldValue(note.record, "text_ckAsset")) return Promise.resolve(note.record);
    if (note.recordPromise) return note.recordPromise;
    const session = state.accountSession;
    const database = state.database;
    if (!database) return Promise.resolve(note.record);
    const requestRevision = previewRecordRevision(state.records.get(note.recordName) || note.record);
    note.recordPromise = database.fetchRecords([note.recordName], { zoneID: state.nativeZoneID }).then(function (response) {
      assertResponse(response);
      const fetched = (response.records || []).find(function (item) { return item.recordName === note.recordName; });
      if (!fetched) throw new Error("CloudKit could not find this note.");
      if (!accountSessionCurrent(session)) return note.record;
      const current = state.records.get(note.recordName);
      if (!current || !state.notes.some(function (item) { return item.recordName === note.recordName; })) return null;
      if (previewRecordRevision(current) !== requestRevision) return current;
      note.record = fetched;
      state.records.set(fetched.recordName, fetched);
      if (state.selectedRecordName === note.recordName) state.selectedRecord = fetched;
      return fetched;
    }).finally(function () { note.recordPromise = null; });
    return note.recordPromise;
  }

  async function ensureFullNativeRecordForBatch(note, batch) {
    if (typeof fieldValue(note.record, "text") === "string" || fieldValue(note.record, "text_ckAsset")) return note.record;
    if (!noteSelectionBatchContextCurrent(batch)) return null;
    const response = assertResponse(await batch.database.fetchRecords([note.recordName], { zoneID: batch.nativeZoneID }));
    if (!noteSelectionBatchContextCurrent(batch)) return null;
    const fetched = (response.records || []).find(function (item) { return item.recordName === note.recordName; });
    if (!fetched) throw new Error("CloudKit could not find this note.");
    note.record = fetched;
    state.records.set(fetched.recordName, fetched);
    if (state.selectedRecordName === note.recordName) state.selectedRecord = fetched;
    return fetched;
  }

  async function loadNativeTextAsset(note, session) {
    const record = await ensureFullNativeRecord(note);
    if (session != null && !accountSessionCurrent(session)) return "";
    return loadNativeRecordBody(record, true);
  }

  async function loadNativeRecordBody(record, cacheAsset) {
    const text = fieldValue(record, "text");
    if (typeof text === "string" && text.length) return text;
    const asset = fieldValue(record, "text_ckAsset");
    if (!asset) return typeof text === "string" ? text : "";
    const body = await readTextAsset(asset);
    if (cacheAsset) {
      if (!record.fields) record.fields = {};
      record.fields.CD_text = field(body);
    }
    return body;
  }

  function noteIsStillLoaded(recordName) {
    return state.records.has(recordName) && state.notes.some(function (item) { return item.recordName === recordName; });
  }

  function previewResultCanOpen(note, result, session) {
    if (!note || !result || typeof result.body !== "string" || result.session !== session ||
        !accountSessionCurrent(session) || !noteIsStillLoaded(note.recordName)) return false;
    const currentRecord = state.records.get(note.recordName);
    return result.requestRevision === previewRecordRevision(currentRecord) &&
      result.requestRevision === previewRecordRevision(result.record);
  }

  function useWarmPreviewBody(note) {
    if (noteBodyLoaded(note)) return;
    const result = state.warmPreviewBodies.get(note.recordName);
    if (!result) return;
    state.warmPreviewBodies.delete(note.recordName);
    const session = state.accountSession;
    if (!previewResultCanOpen(note, result, session)) return;
    state.records.set(note.recordName, result.record);
    if (setOpenedBody(note, result.record, result.body, state.nativeSchema)) {
      rememberRecordBody(note.recordName, result.body, session);
    }
  }

  function setOpenedBody(note, record, body, nativeSchema) {
    const currentNote = state.notes.find(function (item) { return item.recordName === note.recordName; });
    if (!currentNote) return false;
    const apply = function (target) {
      target.record = record;
      target.body = body;
      target.editorBody = body;
      if (nativeSchema) {
        target.preview = previewText(body);
        if (!fieldValue(record, "userTitle") && !fieldValue(record, "generatedTitle") && (!target.title || target.title === "Untitled")) {
          target.title = firstLineTitle(body);
        }
      } else {
        const parts = splitDocument(body);
        target.title = parts.title;
        target.editorBody = parts.body;
        target.preview = previewText(parts.body);
      }
      target.previewUnavailable = false;
    };
    apply(currentNote);
    if (currentNote !== note) apply(note);
    if (state.selectedRecordName === note.recordName) state.selectedRecord = record;
    return true;
  }

  async function loadForegroundBodyForEditor(note, nativeSchema, session, retry) {
    const recordName = note.recordName;
    if (!accountSessionCurrent(session) || !noteIsStillLoaded(recordName)) return "";
    if (state.bodyCache.has(recordName)) {
      const cached = state.bodyCache.get(recordName);
      setOpenedBody(note, state.records.get(recordName), cached, nativeSchema);
      return cached;
    }
    const baseRecord = state.records.get(recordName);
    if (!baseRecord) return "";
    const baseRevision = previewRecordRevision(baseRecord);
    const database = state.database;
    const zoneID = nativeSchema ? state.nativeZoneID : (state.nativeZoneID || cloudKitWebZone.ARBOR_WEB_ZONE_ID);
    const response = assertResponse(await database.fetchRecords([recordName], { zoneID: zoneID }));
    if (!accountSessionCurrent(session) || !noteIsStillLoaded(recordName)) return "";
    const liveRecord = state.records.get(recordName);
    if (previewRecordRevision(liveRecord) !== baseRevision) {
      if ((retry || 0) < 1) return loadForegroundBodyForEditor(note, nativeSchema, session, (retry || 0) + 1);
      throw new Error("This note changed while it was opening. Try again.");
    }
    const fetched = (response.records || []).find(function (record) { return record.recordName === recordName; });
    if (!fetched) throw new Error("CloudKit could not find this note.");

    state.records.set(recordName, fetched);
    state.previewRetryBlocks.delete(recordName);
    syncDerivedCollections(recordName);
    if (!noteIsStillLoaded(recordName)) return "";

    const body = nativeSchema
      ? await loadNativeRecordBody(fetched, true)
      : fieldValue(fetched, "bodyStorageRaw") === "asset"
        ? await loadAssetBody(fetched)
        : String(fieldValue(fetched, "body") || "");

    if (!accountSessionCurrent(session) || !noteIsStillLoaded(recordName)) return "";
    const currentRecord = state.records.get(recordName);
    const fetchedRevision = previewRecordRevision(fetched);
    if (previewRecordRevision(currentRecord) !== fetchedRevision) {
      if ((retry || 0) < 1) return loadForegroundBodyForEditor(note, nativeSchema, session, (retry || 0) + 1);
      throw new Error("This note changed while it was opening. Try again.");
    }
    const currentNote = state.notes.find(function (item) { return item.recordName === recordName; });
    if (!currentNote || !setOpenedBody(note, fetched, body, nativeSchema)) return "";
    rememberRecordBody(recordName, body, session);
    return body;
  }

  function ensureNativeTextBody(note) {
    if (state.bodyCache.has(note.recordName)) {
      note.body = state.bodyCache.get(note.recordName); note.editorBody = note.body;
      return Promise.resolve(note.body);
    }
    if (note.bodyPromise) return note.bodyPromise;
    if (note.previewPromise) {
      const session = state.accountSession;
      note.bodyPromise = Promise.resolve(note.previewPromise).then(function (result) {
        if (previewResultCanOpen(note, result, session)) {
          state.records.set(note.recordName, result.record);
          if (setOpenedBody(note, result.record, result.body, true)) {
            rememberRecordBody(note.recordName, result.body, session);
            return result.body;
          }
        }
        return loadForegroundBodyForEditor(note, true, session, 0);
      }, function () { return loadForegroundBodyForEditor(note, true, session, 0); })
        .finally(function () { note.bodyPromise = null; });
      return note.bodyPromise;
    }
    const session = state.accountSession;
    if (!state.database) return Promise.reject(new Error("This note is not connected to iCloud."));
    note.bodyPromise = loadNativeTextAsset(note, session).then(function (body) {
      if (!accountSessionCurrent(session) || !noteIsStillLoaded(note.recordName)) return "";
      const currentRecord = state.records.get(note.recordName);
      if (currentRecord && note.record && previewRecordRevision(currentRecord) !== previewRecordRevision(note.record)) {
        return loadForegroundBodyForEditor(note, true, session, 0);
      }
      note.body = body; note.editorBody = body; note.preview = previewText(body);
      if (!fieldValue(note.record, "userTitle") && !fieldValue(note.record, "generatedTitle") && (!note.title || note.title === "Untitled")) note.title = firstLineTitle(body);
      rememberRecordBody(note.recordName, body, session);
      if (state.selectedRecordName === note.recordName) state.selectedRecord = note.record;
      return body;
    }).finally(function () { note.bodyPromise = null; });
    return note.bodyPromise;
  }

  function ensureWebTextBody(note) {
    if (!note || !state.database) return Promise.reject(new Error("This note is not connected to iCloud."));
    if (state.bodyCache.has(note.recordName)) {
      const cachedBody = state.bodyCache.get(note.recordName);
      rememberRecordBody(note.recordName, cachedBody, state.accountSession);
      return Promise.resolve(cachedBody);
    }
    if (note.bodyPromise) return note.bodyPromise;
    if (noteBodyLoaded(note)) {
      const body = String(fieldValue(note.record, "body"));
      rememberRecordBody(note.recordName, body, state.accountSession);
      return Promise.resolve(body);
    }
    if (note.previewPromise) {
      const session = state.accountSession;
      note.bodyPromise = Promise.resolve(note.previewPromise).then(function (result) {
        if (previewResultCanOpen(note, result, session)) {
          state.records.set(note.recordName, result.record);
          if (setOpenedBody(note, result.record, result.body, false)) {
            rememberRecordBody(note.recordName, result.body, session);
            return result.body;
          }
        }
        return loadForegroundBodyForEditor(note, false, session, 0);
      }, function () { return loadForegroundBodyForEditor(note, false, session, 0); })
        .finally(function () { note.bodyPromise = null; });
      return note.bodyPromise;
    }
    const session = state.accountSession;
    const zoneID = state.nativeZoneID || cloudKitWebZone.ARBOR_WEB_ZONE_ID;
    const requestRevision = previewRecordRevision(state.records.get(note.recordName) || note.record);
    note.bodyPromise = state.database.fetchRecords([note.recordName], { zoneID: zoneID }).then(async function (response) {
      assertResponse(response);
      const fetched = (response.records || []).find(function (record) { return record.recordName === note.recordName; });
      if (!fetched) throw new Error("CloudKit could not find this note.");
      if (!accountSessionCurrent(session) || !noteIsStillLoaded(note.recordName)) return "";
      if (previewRecordRevision(state.records.get(note.recordName)) !== requestRevision) {
        return loadForegroundBodyForEditor(note, false, session, 0);
      }
      note.record = fetched;
      state.records.set(fetched.recordName, fetched);
      if (state.selectedRecordName === note.recordName) state.selectedRecord = fetched;
      const body = fieldValue(fetched, "bodyStorageRaw") === "asset"
        ? await loadAssetBody(fetched)
        : String(fieldValue(fetched, "body") || "");
      if (!accountSessionCurrent(session) || !noteIsStillLoaded(note.recordName)) return "";
      if (previewRecordRevision(state.records.get(note.recordName)) !== previewRecordRevision(fetched)) {
        return loadForegroundBodyForEditor(note, false, session, 0);
      }
      rememberRecordBody(note.recordName, body, session);
      return body;
    }).finally(function () { note.bodyPromise = null; });
    return note.bodyPromise;
  }

  async function hydrateInlineBodies() {
    const assets = state.notes.filter(function (note) {
      return fieldValue(note.record, "bodyStorageRaw") === "asset" && !note.body;
    });
    await Promise.all(assets.map(async function (note) {
      try {
        note.body = await loadAssetBody(note.record);
        const parts = splitDocument(note.body);
        note.editorBody = parts.body;
        note.title = parts.title;
        note.preview = previewText(parts.body);
      } catch (_) {
        note.preview = "Text stored as an asset could not be loaded.";
      }
    }));
  }

  const FIRST_READY_NOTES = 1000;
  const LIBRARY_LOOKUP_BATCH = 25;
  const LIBRARY_ASSET_CONCURRENCY = 4;
  const LIBRARY_BATCH_TIMEOUT_MS = 20_000;
  const LIBRARY_TEXT_RETRY_MS = 30_000;

  function orderedLibraryNotes() {
    const sorted = noteSorting.sortNotes(state.notes, state.preferences.noteSortOrder);
    const active = [];
    const archived = [];
    for (const note of sorted) (isArchived(note.record) ? archived : active).push(note);
    return active.concat(archived);
  }

  function libraryTextContext(session) {
    const database = state.database;
    const zoneID = state.nativeZoneID;
    return {
      database: database,
      zoneID: zoneID,
      nativeSchema: state.nativeSchema,
      current: function () {
        return accountSessionCurrent(session) && !state.accountCacheSuspended &&
          database === state.database && zoneID === state.nativeZoneID;
      }
    };
  }

  async function readLibraryBodyBatch(jobs, context) {
    const response = await context.database.fetchRecords(jobs.map(function (job) { return job.name; }), { zoneID: context.zoneID });
    if (!context.current()) return [];
    const records = new Map((response && response.records || []).map(function (record) { return [record.recordName, record]; }));
    const texts = [];
    for (let index = 0; index < jobs.length && context.current(); index += LIBRARY_ASSET_CONCURRENCY) {
      const group = jobs.slice(index, index + LIBRARY_ASSET_CONCURRENCY);
      const results = await Promise.allSettled(group.map(async function (job) {
        const record = records.get(job.name);
        if (!record || job.revision !== previewRecordRevision(record)) return null;
        const body = context.nativeSchema
          ? await loadNativeRecordBody(record, false)
          : fieldValue(record, "bodyStorageRaw") === "asset"
            ? await loadAssetBody(record)
            : String(fieldValue(record, "body") || "");
        return { name: job.name, revision: job.revision, body: body };
      }));
      for (const result of results) {
        if (result.status === "fulfilled" && result.value) texts.push(result.value);
      }
    }
    return texts;
  }

  async function fillLibraryBodies(notes, session, progress) {
    const context = libraryTextContext(session);
    const names = notes.map(function (note) { return note.recordName; });
    for (let index = 0; index < names.length; index += LIBRARY_LOOKUP_BATCH) {
      if (!context.current() || browserOffline()) break;
      const jobs = [];
      let reusedInline = false;
      for (const name of names.slice(index, index + LIBRARY_LOOKUP_BATCH)) {
        const record = state.records.get(name);
        if (!record || state.bodyCache.has(name) || state.pendingNewNoteRecords.has(name)) continue;
        if (noteBodyLoaded({ recordName: name, record: record })) {
          const body = fieldValue(record, context.nativeSchema ? "text" : "body");
          rememberRecordBody(name, body, session, true);
          updatePreviewRow(name);
          reusedInline = true;
        } else jobs.push({ name: name, revision: previewRecordRevision(record) });
      }
      if (reusedInline) {
        scheduleLibraryCacheWrite();
        if (progress) progress();
      }
      if (!jobs.length) continue;
      let timer;
      let cancelled = false;
      const batchContext = { ...context, current: function () { return !cancelled && context.current(); } };
      try {
        const results = await Promise.race([
          readLibraryBodyBatch(jobs, batchContext),
          new Promise(function (_, reject) {
            timer = window.setTimeout(function () { reject(new Error("iCloud note download timed out.")); }, LIBRARY_BATCH_TIMEOUT_MS);
          })
        ]);
        if (!context.current()) return false;
        for (const result of results) {
          if (state.bodyCache.has(result.name) || result.revision !== previewRecordRevision(state.records.get(result.name))) continue;
          if (state.selectedRecordName === result.name && noteEditInProgress(result.name)) continue;
          rememberRecordBody(result.name, result.body, session, true);
          updatePreviewRow(result.name);
        }
        scheduleLibraryCacheWrite();
        if (progress) progress();
        else rerenderActiveSearch();
      } catch (_) {
        break;
      } finally {
        cancelled = true;
        window.clearTimeout(timer);
      }
    }
    return context.current() && names.every(function (name) {
      return !state.records.has(name) || state.bodyCache.has(name);
    });
  }

  async function prepareFirstNotes(session, updateProgress) {
    const notes = orderedLibraryNotes().filter(function (note) { return !isArchived(note.record); }).slice(0, FIRST_READY_NOTES);
    const showProgress = function () {
      const ready = notes.filter(function (note) { return state.bodyCache.has(note.recordName); }).length;
      updateProgress(ready, notes.length);
    };
    showProgress();
    return fillLibraryBodies(notes, session, showProgress);
  }

  function queueLibraryTextFill(session) {
    if (!accountSessionCurrent(session) || state.prepareInitialNotes || !state.previewHydrationReady ||
        state.loadingRecords || state.libraryTextFill || state.libraryTextRetryTimer || browserOffline()) return;
    const missing = orderedLibraryNotes().filter(function (note) {
      return !state.bodyCache.has(note.recordName) && !state.pendingNewNoteRecords.has(note.recordName);
    });
    if (!missing.length) return;
    const filling = fillLibraryBodies(missing, session);
    state.libraryTextFill = filling;
    filling.then(function (complete) {
      if (state.libraryTextFill !== filling) return;
      state.libraryTextFill = null;
      if (!accountSessionCurrent(session)) return;
      if (complete) queueLibraryTextFill(session);
      else {
        state.libraryTextRetryTimer = window.setTimeout(function () {
          state.libraryTextRetryTimer = null;
          queueLibraryTextFill(session);
        }, LIBRARY_TEXT_RETRY_MS);
      }
    });
  }

  async function connectUser(identity) {
    if (!identity) return;
    const userID = String(identity.userRecordName || "").trim();
    if (state.database && state.connectionUserID === userID && !state.accountCacheSuspended) return;
    if (state.user && state.connectionUserID !== userID) {
      pendingSharedInvite = null;
      resetSharedNote();
    }
    stopAppearanceSync();
    filingUI?.reset();
    firstFilingHandle = null;
    const session = ++state.accountSession;
    if (captureDraft && state.connectionUserID && state.connectionUserID !== userID) clearCapture();
    const pendingSetup = ["import", "personalize"].includes(firstRunProgress(userID));
    const keepCachedLibrary = !pendingSetup && state.paintedFromCache && state.connectionUserID === userID;
    if (!keepCachedLibrary) showWelcomeChecking();
    setWelcomeStatus("Preparing your private notes…", true);
    const accountPreparationSlowTimer = window.setTimeout(function () {
      if (session !== state.accountSession) return;
      setWelcomeStatus("Arbor is still preparing your private notes on this browser. Your notes will load from iCloud next; keep this page open.", true);
    }, NOTE_LOAD_SLOW_NOTICE_MS);
    let ready = false;
    try {
      await enqueueAccountPersistence(async function () {
        if (session !== state.accountSession) return;
        const cache = await loadAccountCache();
        if (session !== state.accountSession) return;
        if (!userID) {
          state.accountCacheSuspended = true;
          state.cacheKey = null;
        } else {
          const stored = cache.readStoredAccountRecordName(window.localStorage);
          if (cache.accountNeedsClear(stored, userID)) {
            const hadUnsaved = state.dirty || state.saveFlightCount > 0 || hasStoredDrafts();
            state.accountCacheSuspended = true;
            state.cacheKey = null;
            state.database = null;
            state.shortcutStorageKey = "";
            state.shortcutOperations = [];
            state.shortcutBindings = window.ArborShortcuts ? window.ArborShortcuts.resolveShortcutBindings([]) : [];
            state.shortcutSyncStatus = "Loading shortcut preferences…";
            state.shortcutSyncError = null;
            renderSettingsShortcuts();
            discardInMemoryLibrary();
            renderAll();
            await detachUndoHistory();
            if (session !== state.accountSession) return;
            await cache.clearAccountCaches(accountCacheEnvironment());
            if (hadUnsaved) showToast("Switched accounts. Unsaved edits on this browser were removed.", true);
            if (session !== state.accountSession) return;
          }
          cache.rememberAccountRecordName(window.localStorage, userID);
          state.accountCacheSuspended = false;
          state.cacheKey = libraryCacheKey(userID);
          state.shortcutStorageKey = shortcutPreferenceStorageKey(userID);
          state.shortcutOperations = keyboardShortcutPreferences
            ? keyboardShortcutPreferences.normalizeOperations(loadStoredArray(state.shortcutStorageKey))
            : [];
          state.shortcutBindings = window.ArborShortcuts
            ? window.ArborShortcuts.resolveShortcutBindings(state.shortcutOperations)
            : [];
          state.shortcutSyncStatus = "Loading shortcut preferences…";
          state.shortcutSyncError = null;
        }
        if (session !== state.accountSession) return;
        state.user = identity;
        state.connectionUserID = userID;
        loadNoteHistory(libraryCacheKey(userID));
        state.database = state.container.privateCloudDatabase;
        state.nativeSchema = config.schemaMode === "native";
        state.nativeZoneID = null;
        state.nativeZoneExists = false;
        ready = true;
      });
    } catch (error) {
      window.clearTimeout(accountPreparationSlowTimer);
      if (session !== state.accountSession) return;
      setConnection("Signed in · Sync needs attention", false);
      showApp();
      renderAll();
      showToast(readableError(error), true);
      return;
    }
    window.clearTimeout(accountPreparationSlowTimer);
    if (!ready || session !== state.accountSession) return;
    if (config.environment === "production" && state.arborCloudKitTransport) {
      const transport = state.arborCloudKitTransport;
      const isCurrent = () => accountSessionCurrent(session) && state.connectionUserID === userID &&
        state.arborCloudKitTransport === transport && Boolean(browserLibraryOwner());
      stopStorageMeter?.();
      void import("./storage-usage.mjs").then(({ accountStorage, renderStorage }) => {
        if (!isCurrent()) return;
        const client = scope => new window.ArborCloudKitWebServices.CloudKitEncryptedWebServices({
          containerIdentifier: config.containerIdentifier, environment: config.environment, apiToken: config.apiToken,
          databaseScope: scope,
          authTokenStore: {
            getToken: key => isCurrent() ? transport.authTokenStore.getToken(key) : null,
            putToken: (...args) => { if (isCurrent()) transport.authTokenStore.putToken(...args); }
          },
          fetchImpl: (url, init) => transport.fetchForSession(url, init, isCurrent)
        });
        const read = accountStorage(client("private"), client("shared"), userID, isCurrent);
        const meter = $("storage-meter");
        // All current Web accounts use the Free plan.
        const plan = "Free";
        let busy = false, timer;
        const events = new AbortController();
        async function refresh() {
          if (!isCurrent() || events.signal.aborted) return;
          if (!busy && !document.hidden) {
            busy = true;
            try { const usage = await read(); if (isCurrent() && !events.signal.aborted) renderStorage(meter, usage, plan); }
            catch { if (isCurrent()) renderStorage(meter, null, plan); }
            finally { busy = false; }
          }
        }
        function schedule() { clearTimeout(timer); timer = setTimeout(refresh, 700); }
        for (const event of ["focus", "online", "arbor-storage-changed"]) window.addEventListener(event, schedule, {signal: events.signal});
        document.addEventListener("visibilitychange", schedule, {signal: events.signal});
        const interval = setInterval(refresh, 60000);
        stopStorageMeter = () => {
          events.abort(); clearInterval(interval); clearTimeout(timer); renderStorage(meter, null, plan);
          stopStorageMeter = null;
        };
        schedule();
      });
      Promise.all([prepareRichLibrary(), import("./private-rich-notes.mjs")]).then(async ([library, module]) => {
        if (!library?.current() || !isCurrent()) return;
        module.bindPrivateRichNotes({ config, transport, isCurrent, accountID: userID });
        const store = await module.openPrivateRichNotes();
        if (!library.current() || !isCurrent()) return;
        library.connect(store);
        void discoverPrivateRichNotes();
        void library.retry();
      }).catch(error => { if (isCurrent()) showToast(readableError(error), true); });
    }
    startAppearanceSync(session, userID).catch(() => {});
    state.loadingRecords = true;
    state.libraryLoadSlow = false;
    state.libraryLoadSlowMessage = "";
    state.loadRecordsErrorMessage = "";
    setConnection("Preparing your private notes…", false);
    updateArborName();
    if (keepCachedLibrary) showApp();
    renderAll();
    let preparationSlowTimer = window.setTimeout(function () {
      if (session !== state.accountSession || !state.loadingRecords) return;
      state.libraryLoadSlow = true;
      state.libraryLoadSlowMessage = state.notes.length
        ? "Still preparing your notes on this browser. Notes already loaded remain available."
        : "Still preparing your notes on this browser. They will appear here as soon as they are ready.";
      setConnection("Still preparing your notes…", false);
      renderAll();
    }, NOTE_LOAD_SLOW_NOTICE_MS);
    loadEditQueue();
    try { await openUndoHistoryForAccount(state.cacheKey, false); }
    catch (_) { showToast("Undo history could not be loaded from this browser.", true); }
    if (session !== state.accountSession) return;
    try {
      const restored = await restoreLibraryCache();
      if (session !== state.accountSession) return;
      if (!restored) state.prepareInitialNotes = !firstRunComplete(userID);
      if (restored && !state.prepareInitialNotes && !pendingSetup) {
        showApp();
        syncDerivedCollections(); renderAll();
        const restoredState = restoreOpenTabsForLoadedNotes();
        const paintedNote = keepCachedLibrary
          ? state.notes.find(function (item) { return item.recordName === state.selectedRecordName; })
          : null;
        if (state.preferences.tabsEnabled && restoredState.note) selectRestoredNote(restoredState.note);
        else if (restoredState.hidden) selectRestoredNote(null);
        else if (currentNoteFromHistory()) selectRestoredNote(currentNoteFromHistory());
        else if (paintedNote) selectRestoredNote(paintedNote);
        else selectRestoredNote(null);
        setConnection("Connected · refreshing notes…", true);
      } else {
        if (!state.prepareInitialNotes && !pendingSetup) showApp();
        setConnection("Loading your notes from iCloud…", false);
        setWelcomeStatus("Preparing your notes…", true);
      }
      if (session !== state.accountSession) return;
      window.clearTimeout(preparationSlowTimer);
      preparationSlowTimer = null;
      state.libraryLoadSlow = false;
      state.libraryLoadSlowMessage = "";
      await loadConnectedLibrary(session, userID);
    } catch (error) {
      if (session !== state.accountSession) return;
      window.clearTimeout(preparationSlowTimer);
      showApp();
      if (state.loadingRecords) {
        state.loadingRecords = false;
        state.libraryLoadSlow = false;
        state.libraryLoadSlowMessage = "";
        state.loadRecordsErrorMessage = readableError(error);
        renderAll();
        setListMessage(state.loadRecordsErrorMessage, true, true, true);
      }
      setConnection("Signed in · Sync needs attention", false);
      if (!state.notes.length && !state.loadingRecords) setListMessage(readableError(error), true, true, true);
      showToast(readableError(error), true);
    }
  }

  async function loadConnectedLibrary(session, userID) {
    const available = $("welcome-open-available");
    const retry = $("welcome-retry");
    const updatePreparation = state.prepareInitialNotes ? startWelcomePreparation(session) : null;
    const retryPreparation = function (message) {
      setWelcomeStatus(message, false);
      retry.textContent = "Try Again";
      retry.hidden = false;
      state.retryInitialNotes = function () {
        if (!accountSessionCurrent(session)) return;
        retry.hidden = true;
        available.hidden = true;
        setWelcomeStatus("Preparing your notes…", true);
        return loadConnectedLibrary(session, userID);
      };
    };
    if (!(await loadZoneRecordsWithFeedback(session))) {
      if (!accountSessionCurrent(session)) return;
      if (state.prepareInitialNotes) {
        retryPreparation(state.loadRecordsErrorMessage || "Arbor couldn’t load your notes from iCloud.");
      } else showApp();
      return;
    }
    if (!accountSessionCurrent(session)) return;
    if (state.prepareInitialNotes) {
      const ready = await prepareFirstNotes(session, updatePreparation);
      if (!accountSessionCurrent(session)) return;
      if (!ready) {
        retryPreparation("Some notes couldn’t download. Try again or open the notes already available.");
        available.hidden = false;
        available.onclick = function () {
          available.hidden = true;
          if (!accountSessionCurrent(session)) return;
          state.retryInitialNotes = null;
          finishLibraryConnection(session, userID).catch(function (error) {
            if (accountSessionCurrent(session)) showToast(readableError(error), true);
          });
        };
        return;
      }
    }
    await finishLibraryConnection(session, userID);
  }

  async function finishLibraryConnection(session, userID) {
    if (state.prepareInitialNotes) {
      state.prepareInitialNotes = false;
      selectLoadedLibraryNote();
      scheduleLibraryCacheWrite(0);
    }
    if (restorePendingNoteCreations()) {
      syncDerivedCollections();
      renderAll();
    }
    state.previewHydrationReady = true;
    queueLibraryTextFill(session);
    queueNativePreview();
    flushPendingEdits().then(() => queueNoteVersionSync(0)).catch(() => {});
    startRealtimeSync(session);
    configureRealtimeNotifications(session);
    const progress = firstRunProgress(userID);
    if (progress === "import" || progress === "personalize") {
      showWelcomeStep(progress);
    } else if (state.notes.length || state.folders.length || firstRunComplete(userID)) {
      setFirstRunProgress(userID, "1");
      showApp();
    } else {
      advanceWelcome("import");
    }
    await syncPersonalDictionary(session);
    if (!accountSessionCurrent(session)) return;
    reconcileDisplayNameDictionary();
    await syncKeyboardShortcutPreferences(session);
    if (!accountSessionCurrent(session)) return;
    setConnection("Using your Apple Account.", true);
    retryVisibleCapture();
  }

  const NOTE_LOAD_SLOW_NOTICE_MS = 10_000;

  async function loadZoneRecordsWithFeedback(session) {
    const slowNoticeTimer = window.setTimeout(function () {
      if (!accountSessionCurrent(session) || !state.loadingRecords) return;
      state.libraryLoadSlow = true;
      state.libraryLoadSlowMessage = state.notes.length
        ? "Your loaded notes remain available while Arbor checks iCloud for updates. This is taking longer than usual."
        : "Still loading your notes from iCloud. This is taking longer than usual; Arbor will show them here as soon as they arrive.";
      setConnection(state.notes.length ? "Still checking iCloud for note updates…" : "Still loading your notes from iCloud…", false);
      renderAll();
    }, NOTE_LOAD_SLOW_NOTICE_MS);
    try {
      await loadZoneRecords(session);
      if (!accountSessionCurrent(session)) return false;
      state.libraryLoadSlow = false;
      state.libraryLoadSlowMessage = "";
      return true;
    } catch (error) {
      if (!accountSessionCurrent(session)) return false;
      if (error && !error.operation && state.libraryLoadOperation) error = withCloudKitOperation(error, state.libraryLoadOperation);
      state.loadingRecords = false;
      state.libraryLoadSlow = false;
      state.libraryLoadSlowMessage = "";
      state.libraryLoadOperation = "";
      state.loadRecordsErrorMessage = readableError(error);
      renderAll();
      setListMessage(state.loadRecordsErrorMessage, true, true, true);
      setConnection("Signed in · Sync needs attention", false);
      showToast(readableError(error), true);
      return false;
    } finally {
      window.clearTimeout(slowNoticeTimer);
    }
  }

  async function retryNoteLoad() {
    const session = state.accountSession;
    if (!accountSessionCurrent(session) || state.loadingRecords) return;
    setConnection("Refreshing notes…", false);
    if (!(await loadZoneRecordsWithFeedback(session))) return;
    if (session !== state.accountSession) return;
    await finishLibraryConnection(session, state.connectionUserID, false);
  }

  const AUTH_RESTORE_TIMEOUT_MS = 15_000;
  const AUTH_RESTORE_SLOW_NOTICE_MS = 10_000;
  let authRestoreAttempt = 0;

  function showCachedSignInFailure(message) {
    state.loadRecordsErrorMessage = message;
    setConnection("Couldn’t reach iCloud. Showing notes saved in this browser.", false);
    setListMessage(message, true, true, true);
    if (state.selectedRecordName && !state.editor && $("note-title").readOnly) {
      renderUnavailableNoteBody(state.selectedRecordName);
    }
    showApp();
  }

  function openCachedSignInRecovery() {
    if (browserOffline()) return;
    if (!state.container) {
      window.location.reload();
      return;
    }
    showWelcomeStep("auth");
    $("welcome-auth-title").textContent = "Reconnect to iCloud.";
    $("welcome-auth-back").hidden = true;
    $("welcome-auth-description").textContent = "Sign in with the Apple Account used for these notes. Signing in with a different account clears this browser’s saved copy to keep accounts separate.";
    const returnButton = $("welcome-retry");
    returnButton.dataset.action = "return-to-cache";
    returnButton.textContent = "Back to saved notes";
    returnButton.hidden = false;
    restoreAppleSession(true);
  }

  function restoreAppleSession(reconnecting, redirectReturn) {
    const attempt = ++authRestoreAttempt;
    const session = state.accountSession;
    const isCurrent = function () {
      return attempt === authRestoreAttempt && session === state.accountSession;
    };
    const offerPopupAfterReturn = function () {
      if (!redirectReturn || !isCurrent()) return false;
      const store = state.arborCloudKitTransport.authTokenStore;
      if (store.getToken(config.containerIdentifier) !== redirectReturn) return false;
      store.putToken(config.containerIdentifier, null);
      showWelcomeStep("auth");
      setWelcomeStatus("Arbor couldn’t finish signing in. Try the Apple pop-up.", false);
      return true;
    };
    const showFailure = function () {
      if (offerPopupAfterReturn()) return;
      setConnection("Sign-in needs attention", false);
      if (state.paintedFromCache) {
        showCachedSignInFailure("Arbor couldn’t restore its iCloud session. These notes are the unencrypted copy saved in this browser. Try again to reconnect.");
      } else showWelcomeCheckError();
    };
    if (reconnecting) setWelcomeStatus("Checking your Apple Account session…", true);
    const slowTimer = window.setTimeout(function () {
      if (!isCurrent() || $("welcome-screen").hidden) return;
      setWelcomeStatus("Still checking your Apple Account session. This is taking longer than usual; keep this page open.", true);
    }, AUTH_RESTORE_SLOW_NOTICE_MS);
    const timeout = window.setTimeout(function () {
      if (isCurrent()) showFailure();
    }, AUTH_RESTORE_TIMEOUT_MS);

    return Promise.resolve().then(function () {
      return state.container.setUpAuth();
    }).then(function (identity) {
      if (!isCurrent()) return;
      if (identity) connectUser(identity);
      else if (offerPopupAfterReturn()) return;
      else if (reconnecting && !$("welcome-screen").hidden) {
        setWelcomeStatus("Sign in to open notes stored in iCloud. Your saved browser copy is still available below.", false);
      } else if (state.paintedFromCache) {
        showCachedSignInFailure("This browser is not signed in to iCloud. These notes are the unencrypted copy saved in this browser. Sign in again to reconnect.");
      } else {
        setConnection("Not connected", false);
        showWelcomeSignedOut();
      }
    }, function () {
      if (isCurrent()) showFailure();
    }).finally(function () {
      window.clearTimeout(slowTimer);
      window.clearTimeout(timeout);
    });
  }

  const APPLE_REDIRECT_PENDING = "arbor.web.apple-redirect-pending";
  const APPLE_REDIRECT_RETURN = "arbor.web.apple-redirect-return";
  // A previous release could start sign-in in this tab. Accept only the
  // callback's validated, short-lived handoff while those attempts finish.
  function takeAppleRedirectReturn(store) {
    try {
      const raw = sessionStorage.getItem(APPLE_REDIRECT_RETURN);
      sessionStorage.removeItem(APPLE_REDIRECT_RETURN);
      sessionStorage.removeItem(APPLE_REDIRECT_PENDING);
      if (!raw || store.getToken(config.containerIdentifier)) return null;
      const result = JSON.parse(raw);
      const age = Date.now() - result.receivedAt;
      if (!Number.isFinite(age) || age < 0 || age > 60_000 ||
          typeof result.token !== "string" || !result.token || result.token.length > 4096 ||
          /[\s\u0000-\u001f\u007f]/.test(result.token)) return null;
      store.putToken(config.containerIdentifier, result.token);
      return store.getToken(config.containerIdentifier) === result.token ? result.token : null;
    } catch (_) { return null; }
  }

  // CloudKit JS opens a new window synchronously from its sign-in control.
  // That window inherits a copy of this origin's sessionStorage. Remove the
  // opener's copy after the click, keeping the expected nonce only in memory.
  function enableApplePopupReturn(store) {
    const container = config.containerIdentifier;
    const callbackPath = new URL("./auth-callback.html", document.baseURI).pathname;
    const key = "arbor.web.apple-popup-attempt";
    const buttonHost = $("apple-sign-in-button");
    buttonHost.addEventListener("click", function (event) {
      if (!event.isTrusted || !event.target.closest(".apple-auth-button") || state.user || state.database) return;
      const session = state.accountSession;
      const expires = Date.now() + 10 * 60 * 1000;
      let nonce;
      try {
        if (store.getToken(container)) return;
        nonce = crypto.randomUUID();
        sessionStorage.setItem(key, nonce);
      } catch (_) { return; }
      window.setTimeout(function () { sessionStorage.removeItem(key); }, 0);
      window.arborFinishApplePopup = function (popup, attempt, token) {
        if (attempt !== nonce || Date.now() >= expires || session !== state.accountSession
            || state.user || state.database || store.getToken(container)
            || popup.opener !== window || popup.top !== popup
            || popup.location.origin !== location.origin || popup.location.pathname !== callbackPath
            || popup.location.search || popup.location.hash
            || typeof token !== "string" || !token || token.length > 4096 || /[\s\u0000-\u001f\u007f]/.test(token)) return false;
        delete window.arborFinishApplePopup;
        store.putToken(container, token);
        if (store.getToken(container) !== token) return false;
        // Let the existing whenUserSignsIn listener connect only after Apple's
        // private current-user check. Keep the original tab and its drafts.
        function failedReturn() {
          if (session !== state.accountSession) return;
          if (store.getToken(container) === token) store.putToken(container, null);
          if (state.paintedFromCache) showCachedSignInFailure("Arbor couldn’t reconnect to iCloud. Your saved browser copy is still available.");
          else showWelcomeCheckError();
        }
        setWelcomeStatus("Checking your Apple Account session…", true);
        state.container.setUpAuth().then(function (identity) {
          if (!identity) failedReturn();
        }, failedReturn);
        return true;
      };
    }, true);
  }

  function initializeCloudKit() {
    if (demoMode) {
      initializeDemo();
      return;
    }
    const token = String(config.apiToken || "");
    if (!config.containerIdentifier || !token || token.indexOf("PASTE_") === 0) {
      showSetup("Paste your CloudKit API token into app/cloudkit-config.js, save the file, and reload this page.");
      return;
    }
    if (!window.CloudKit) {
      const message = "Arbor couldn’t load Apple’s sign-in service. Check your connection, then reload.";
      if (state.paintedFromCache) showCachedSignInFailure(message);
      else {
        showWelcomeCheckError();
        setWelcomeStatus(message, false);
      }
      return;
    }
    try {
      let redirectReturn = null;
      if (window.ArborCloudKitWebServices && typeof window.ArborCloudKitWebServices.createCloudKitAuthTransport === "function") {
        state.arborCloudKitTransport = window.ArborCloudKitWebServices.createCloudKitAuthTransport({
          containerIdentifier: config.containerIdentifier
        });
        redirectReturn = takeAppleRedirectReturn(state.arborCloudKitTransport.authTokenStore);
      }
      CloudKit.configure({
        locale: "en-us",
        services: state.arborCloudKitTransport ? {
          authTokenStore: state.arborCloudKitTransport.authTokenStore,
          fetch: state.arborCloudKitTransport.fetch
        } : undefined,
        containers: [{
          containerIdentifier: config.containerIdentifier,
          apiTokenAuth: {
            apiToken: token,
            persist: true,
            signInButton: { id: "apple-sign-in-button", theme: "black" },
            signOutButton: { id: "apple-sign-out-button", theme: "black" }
          },
          environment: config.environment || "development"
        }]
      });
      state.container = CloudKit.getDefaultContainer();
      if (state.arborCloudKitTransport) enableApplePopupReturn(state.arborCloudKitTransport.authTokenStore);
      if (state.paintedFromCache) setConnection("Checking your Apple Account…", false);
      else {
        setConnection("Checking your Apple Account session…", false);
        showWelcomeChecking();
      }
      state.container.whenUserSignsIn().then(function (identity) {
        connectUser(identity);
      });
      restoreAppleSession(false, redirectReturn);
      state.container.whenUserSignsOut().then(function () {
        if (state.accountCacheSuspended && !state.connectionUserID) return;
        const hadUnsaved = state.dirty || state.saveFlightCount > 0 || hasStoredDrafts() || state.editQueue.length > 0;
        clearDrafts();
        const session = resetSignedOutAccount();
        persistAccountSettings();
        if (hadUnsaved) showToast("Signed out. Unsaved edits on this browser were removed.", true);
        return enqueueAccountPersistence(async function () {
          if (session !== state.accountSession) return;
          const cache = await loadAccountCache();
          if (session === state.accountSession) await cache.clearAccountCaches(accountCacheEnvironment());
        });
      });
      window.addEventListener("online", function () {
        if (state.database && !state.accountCacheSuspended && !state.prepareInitialNotes) {
          window.clearTimeout(state.libraryTextRetryTimer);
          state.libraryTextRetryTimer = null;
          queueLibraryTextFill(state.accountSession);
          refreshZoneRecords(state.accountSession);
          syncPersonalDictionary(state.accountSession);
          syncKeyboardShortcutPreferences(state.accountSession);
          state.previewLoadErrors.clear();
          state.previewRetryBlocks.clear();
          state.previewVisibleNames.forEach(updatePreviewRow);
          queueNativePreview();
        }
      });
      window.addEventListener("offline", function () {
        state.previewVisibleNames.forEach(updatePreviewRow);
        if (state.selectedRecordName && $("rich-editor").querySelector(".editor-note-loading")) {
          renderUnavailableNoteBody(state.selectedRecordName);
        }
      });
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible" && state.database && !state.accountCacheSuspended && !state.prepareInitialNotes) {
          queueLibraryTextFill(state.accountSession);
          refreshZoneRecords(state.accountSession);
          syncPersonalDictionary(state.accountSession);
          syncKeyboardShortcutPreferences(state.accountSession);
        }
      });
      window.addEventListener("focus", function () {
        if (state.database && !state.accountCacheSuspended) {
          refreshZoneRecords(state.accountSession);
          syncKeyboardShortcutPreferences(state.accountSession);
        }
      });
      window.addEventListener("storage", function (event) {
        if (!keyboardShortcutPreferences || !event.key || event.key !== state.shortcutStorageKey || !state.connectionUserID || state.accountCacheSuspended) return;
        const operations = loadStoredArray(event.key);
        applyShortcutOperations(keyboardShortcutPreferences.mergeOperations(state.shortcutOperations, operations));
        syncKeyboardShortcutPreferences(state.accountSession);
      });
      if (!state.shortcutSyncTimer) {
        state.shortcutSyncTimer = window.setInterval(function () {
          if (document.visibilityState === "visible" && state.database && !state.accountCacheSuspended) {
            syncKeyboardShortcutPreferences(state.accountSession);
          }
        }, SHORTCUT_SYNC_INTERVAL_MS);
      }
    } catch (error) {
      showSetup("CloudKit could not be configured: " + readableError(error));
    }
  }

  function demoFolderRecord(path, index) {
    const now = new Date();
    const uuid = "DEMO-FOLDER-" + index;
    return {
      recordName: "Folder-" + uuid,
      recordType: "ArborFolder",
      fields: {
        folderUUID: field(uuid),
        relativePath: field(path),
        createdAt: field(now),
        modifiedAt: field(now),
        lastModifiedDeviceID: field("demo-device"),
        lastModifiedDeviceName: field("Sample preview"),
        schemaEpoch: field(1)
      }
    };
  }

  function demoNoteRecord(id, title, content, folderPath, daysAgo, hour) {
    const sampleNow = new Date();
    const modifiedAt = new Date(sampleNow);
    modifiedAt.setDate(modifiedAt.getDate() - daysAgo);
    modifiedAt.setHours(hour, 43, 0, 0);
    if (modifiedAt > sampleNow) modifiedAt.setTime(sampleNow.getTime());
    const createdAt = new Date(modifiedAt.getTime() - 45 * 60 * 1000);
    const body = title + "\n\n" + content;
    const filename = cleanFilenameStem(title) + ".md";
    return {
      recordName: "Demo-Note-" + id,
      recordType: "ArborNote",
      recordChangeTag: "demo-revision-1",
      fields: {
        noteUUID: field("DEMO-NOTE-" + id),
        relativePath: field((folderPath ? folderPath + "/" : "") + filename),
        bodyStorageRaw: field("inline"),
        body: field(body),
        bodyAsset: field(null),
        contentFingerprint: field(""),
        previousContentFingerprint: field(null),
        contentVersion: field(1),
        previousContentVersion: field(null),
        createdAt: field(createdAt),
        modifiedAt: field(modifiedAt),
        archivedAt: field(null),
        isStarred: field(id === 1 ? 1 : 0),
        lastModifiedDeviceID: field("demo-device"),
        lastModifiedDeviceName: field("Sample preview"),
        schemaEpoch: field(1)
      }
    };
  }

  function seedMetadataFixtureRecords() {
    const fixture = state.metadataFixture;
    const now = Date.UTC(2026, 10, 27, 12, 0, 0);
    function addFolder(id, name, path, parentID) {
      const record = state.nativeSchema ? {
        recordName: "CD_NoteFolder_" + id,
        recordType: "CD_NoteFolder",
        recordChangeTag: "folder-revision-1",
        fields: {
          CD_entityName: field("NoteFolder"), CD_id: field(id), CD_name: field(name),
          CD_parentID: field(parentID || null), CD_createdAt: field(now)
        }
      } : {
        recordName: "Fixture-Folder-" + id,
        recordType: "ArborFolder",
        recordChangeTag: "folder-revision-1",
        fields: { folderUUID: field(id), relativePath: field(path), createdAt: field(now), modifiedAt: field(now) }
      };
      fixture.serverRecords.set(record.recordName, cloneRecord(record));
      state.records.set(record.recordName, cloneRecord(record));
    }
    addFolder("folder-home", "Home", "Home", null);
    addFolder("folder-projects", "Projects", "Home/Projects", "folder-home");

    const sources = [
      { id: "inline", title: "Inline Note", body: "# Inline Note\n\nExact inline text must remain untouched during a location update.", storage: "inline" },
      { id: "asset", title: "Asset Note", body: "# Asset Note\n\nAsset-backed text must remain untouched during a location update.", storage: "asset" },
      { id: "unloaded", title: "Unloaded Note", body: "# Unloaded Note\n\nUnopened server text must remain untouched during a location update.", storage: "inline" }
    ];
    if (new URLSearchParams(window.location.search).get("count") === "600") {
      for (let index = sources.length; index < 600; index++) {
        sources.push({ id: "bulk-" + index, title: "Bulk note " + index, body: "Synthetic bulk note body " + index, storage: "inline" });
      }
    }
    for (const source of sources) {
      let record;
      let projection;
      if (state.nativeSchema) {
        record = {
          recordName: "CD_CapturedNote_" + source.id,
          recordType: "CD_CapturedNote",
          recordChangeTag: "note-revision-1",
          fields: {
            CD_entityName: field("CapturedNote"),
            CD_id: field("note-" + source.id),
            CD_noteUUID: field("note-" + source.id),
            CD_userTitle: field(source.title),
            CD_generatedTitle: field("Generated " + source.title),
            CD_createdAt: field(now), CD_modifiedAt: field(now), CD_archivedAt: field(null),
            CD_folderID: field("folder-projects")
          }
        };
        if (source.storage === "asset") {
          record.fields.CD_text = field(null);
          record.fields.CD_text_ckAsset = field({ downloadURL: "https://fixture.invalid/native-" + source.id + ".md", fileChecksum: "asset-checksum-" + source.id });
        } else {
          record.fields.CD_text = field(source.body);
        }
        projection = cloneRecord(record);
        delete projection.fields.CD_text;
        delete projection.fields.CD_text_ckAsset;
      } else {
        const path = "Home/Projects/" + cleanFilenameStem(source.title) + ".md";
        record = {
          recordName: "Fixture-Note-" + source.id,
          recordType: "ArborNote",
          recordChangeTag: "note-revision-1",
          fields: {
            noteUUID: field("note-" + source.id), relativePath: field(path),
            bodyStorageRaw: field(source.storage), body: field(source.storage === "asset" ? null : source.body),
            bodyAsset: field(source.storage === "asset" ? { downloadURL: "https://fixture.invalid/web-" + source.id + ".md", fileChecksum: "asset-checksum-" + source.id } : null),
            contentFingerprint: field("fingerprint-" + source.id), previousContentFingerprint: field("previous-" + source.id),
            contentVersion: field(7), previousContentVersion: field(6), createdAt: field(now), modifiedAt: field(now),
            archivedAt: field(null), lastModifiedDeviceID: field("synthetic-device"), lastModifiedDeviceName: field("Synthetic fixture"), schemaEpoch: field(1)
          }
        };
        projection = cloneRecord(record);
        delete projection.fields.body;
        delete projection.fields.bodyAsset;
      }
      fixture.serverRecords.set(record.recordName, cloneRecord(record));
      state.records.set(record.recordName, projection);
    }
  }

  const LARGE_DEMO_NOTE_COUNT = 600;
  const LARGE_DEMO_SPEAKERS = ["Mara Vale", "Amara Flores", "Micah Chen", "Jonah Reed", "Elena Park", "Ruth Ellis"];
  const LARGE_DEMO_CONTEXTS = [
    "an evening walk", "the commute home", "a quiet lunch break", "a conversation after a meeting", "rereading an older journal page",
    "a Sunday discussion group", "the first week of a new routine", "a phone call with a friend", "a difficult decision at work", "a slower weekend morning",
    "a question I heard from someone else", "the end of a busy month", "a draft I almost deleted", "a long drive across town", "a conversation I wanted to revisit",
    "a day when I felt uncertain", "a small change in my plans", "a note I found while cleaning my desk", "a walk before breakfast", "a moment when I needed to ask for help",
    "a family dinner", "the afternoon after a hard week", "a project review with the team", "a book I was reading slowly", "a quiet moment before bed"
  ];
  const LARGE_DEMO_TOPICS = [
    { label: "Wisdom", folder: "Faith", first: "I used to think a wise choice was one I could defend with certainty.", next: "I am beginning to think careful action and honest questions can belong together.", quote: "Wisdom can leave room for a question while we take the next faithful step.", response: "I like that image, though I do not know yet when waiting becomes avoidance.", question: "When does asking for more certainty help, and when does it keep me from acting?", reference: "James 1:5" },
    { label: "Jesus", folder: "Faith", first: "I want to notice what the story says before I decide what I expected it to say.", next: "Reading slowly leaves me with questions I had missed when I rushed to the application.", quote: "Stay with the details of the story before turning it into a lesson.", response: "I am trying to separate what I read from what I brought with me.", question: "Which part of the passage am I seeing clearly, and which part am I filling in?", reference: "Mark 4:35–41" },
    { label: "Love", folder: "Faith", first: "I have sometimes treated love as agreement, even when I was unsure.", next: "I am trying to make room for care and honest disagreement in the same conversation.", quote: "A loving answer can be truthful without being hurried.", response: "I agree about taking time, but I do not want kindness to become a reason to avoid the truth.", question: "How can I disagree without reducing the other person to the disagreement?", reference: "1 Corinthians 13:4–7" },
    { label: "Bible reading", folder: "Faith", first: "I often look for a sentence to carry away before I understand the whole passage.", next: "Context changed what I thought a familiar line was doing in the conversation.", quote: "Notice who is speaking, who is listening, and what happened just before this.", response: "That makes me want to read the surrounding chapter before writing a conclusion.", question: "What changes when I read this passage alongside its surrounding story?", reference: "Luke 10:38–42" },
    { label: "Prayer", folder: "Faith", first: "Some days I wait for the right words before I begin to pray.", next: "A short, honest sentence felt more possible than trying to sound resolved.", quote: "Silence can be part of prayer; it does not have to be filled immediately.", response: "I want to remember this without turning it into a rule for every day.", question: "What am I able to say honestly right now, even if I have no conclusion?", reference: "Psalm 13" },
    { label: "Service", folder: "Faith", first: "I have offered help before asking what would actually be useful.", next: "Asking first made it clearer whether to bring something, listen, or give space.", quote: "Let the person asking describe what help would mean to them.", response: "My eagerness to help can make me stop listening too soon.", question: "What might change if I ask one more question before I volunteer?", reference: "Mark 10:45" },
    { label: "Courage", folder: "Faith", first: "I thought courage meant waiting until fear was gone.", next: "I said the difficult thing while still afraid, and I was able to stay kind.", quote: "Fear may still be present when someone chooses to act.", response: "I have heard that before, but I am not sure I live as if it is true.", question: "What is the next small step I could take without pretending to feel fearless?", reference: "Joshua 1:9" },
    { label: "Patience", folder: "Faith", first: "I used to think patience meant staying quiet until the problem passed.", next: "I can wait thoughtfully and still name what needs to change.", quote: "Waiting is not always the same as refusing to act.", response: "I am still learning how to tell the difference in my own choices.", question: "What am I waiting for, and what would make waiting wise here?", reference: "James 5:7–8" },
    { label: "Friendship", folder: "Relationships", first: "I have tried to be available every time a friend asked, even when I was worn out.", next: "A clear boundary made it easier for me to listen well when we did talk.", quote: "A dependable friendship can include an honest no and a real yes later.", response: "I still worry that a boundary will sound like rejection.", question: "How can I describe my limits while making the care in this friendship clear?", reference: null },
    { label: "Listening", folder: "Relationships", first: "I often prepared my reply while the other person was still talking.", next: "Repeating what I heard changed the conversation more than giving quick advice.", quote: "Check what you understood before deciding what the other person needs.", response: "I noticed how often I had been answering a different question.", question: "What could I ask to make sure I understand before I respond?", reference: null },
    { label: "Forgiveness", folder: "Relationships", first: "I have treated forgiveness as if it required pretending the hurt was small.", next: "I can name the harm honestly without deciding today what reconciliation requires.", quote: "Forgiveness and restored trust are related, but they are not the same decision.", response: "I want to remember that distinction before making promises for someone else.", question: "Which part of this situation is mine to decide, and which is not?", reference: null },
    { label: "Family", folder: "Relationships", first: "I sometimes assume my family knows what I meant because they know me well.", next: "A direct question cleared up more than another round of guessing.", quote: "Familiarity does not always make an unspoken expectation clear.", response: "I want to ask plainly instead of testing whether someone notices.", question: "What am I expecting them to infer that I could say directly?", reference: null },
    { label: "Grief", folder: "Relationships", first: "I expected grief to move forward in a straight line if I kept busy.", next: "A familiar song brought the loss back, and that did not erase the steadier days.", quote: "Missing someone can return without meaning that every earlier step disappeared.", response: "I felt relieved, though I do not want to turn that into a timetable.", question: "What kind of support feels useful today, without setting a deadline for grief?", reference: null },
    { label: "Home", folder: "Personal", first: "I thought home was mostly about having a place where nothing could interrupt me.", next: "Some of my best evenings at home included someone else changing the plan.", quote: "A home can make room for people to arrive unfinished.", response: "I like that, though I also need quiet sometimes.", question: "What balance of company and quiet makes this place feel like home?", reference: null },
    { label: "Leadership", folder: "Work", first: "I thought leading meant having an answer before the meeting began.", next: "I can lead by naming what we do not know and asking who has seen it directly.", quote: "Make room for the people closest to the evidence.", response: "That sounds right, but I still feel pressure to be decisive.", question: "What do I know firsthand, and what should I ask the team to clarify?", reference: null },
    { label: "Ambition", folder: "Work", first: "I thought ambition meant always choosing the larger opportunity.", next: "I turned one opportunity down to keep doing work I value.", quote: "Growth can include deciding what not to pursue.", response: "That gave me permission to ask what I want the work to make possible.", question: "What am I hoping this opportunity will make possible, and what might it cost?", reference: null },
    { label: "Collaboration", folder: "Work", first: "I assumed a good teammate would notice where I needed help.", next: "Naming the stuck point gave the team something concrete to solve together.", quote: "Make the work visible early enough for someone else to contribute.", response: "I had waited until I felt behind before saying anything.", question: "What part of this work could I share before it becomes urgent?", reference: null },
    { label: "Money", folder: "Work", first: "I thought a careful budget meant avoiding every surprise.", next: "Planning for what matters helped more than trying to predict every expense.", quote: "A budget should leave room for the life it is meant to support.", response: "I still want a safety margin, but I do not want fear to make every choice.", question: "What is this plan meant to support, beyond avoiding mistakes?", reference: null },
    { label: "Creativity", folder: "Learning", first: "I kept waiting for a clear idea before starting the draft.", next: "The first rough page often showed me what the idea actually was.", quote: "Make a small version before deciding what it means.", response: "I had treated the blank page like a test instead of a place to find out.", question: "What could I make in ten minutes that would help me learn what I think?", reference: null },
    { label: "Attention", folder: "Learning", first: "I kept telling myself I could listen while checking messages.", next: "When I put the phone away, I remembered more of what my friend said.", quote: "Attention can show another person that what they say matters.", response: "I want to notice whether I am present before I promise to help.", question: "What is pulling my attention away from the person or task in front of me?", reference: null },
    { label: "Discipline", folder: "Learning", first: "I treated discipline as following the exact schedule I made on Sunday.", next: "A smaller practice I can return to after a hard week is more useful than a perfect plan I abandon.", quote: "A routine should survive an ordinary difficult day.", response: "I want consistency, but I do not want to punish myself for being tired.", question: "What is the smallest version of this practice I can return to tomorrow?", reference: null },
    { label: "Failure", folder: "Learning", first: "I took the missed deadline as proof I was not suited for this work.", next: "The miss showed me where the plan was unrealistic, not what I can do forever.", quote: "A failed attempt describes an attempt, not a whole person.", response: "I want to believe that when I look at the unfinished project.", question: "What did this attempt teach me about the plan, without deciding everything about me?", reference: null },
    { label: "Curiosity", folder: "Learning", first: "I sometimes avoid basic questions because I think I should already know the answer.", next: "Asking the question showed that several people had made the same assumption.", quote: "A useful question can reveal where an explanation stopped working.", response: "I want to remember that before I mistake silence for understanding.", question: "What assumption could I check by asking the simple version of the question?", reference: null }
  ];

  function largeDemoNoteContent(topic, variant, speaker) {
    const context = LARGE_DEMO_CONTEXTS[variant % LARGE_DEMO_CONTEXTS.length];
    switch (variant % 5) {
      case 0:
        return "## Personal reflection\n" + topic.first + "\n\nI wrote this after " + context + ". I am keeping it because I want to see whether my answer changes as I live with the question. This is one moment in a longer story, not a final position.";
      case 1:
        return "## Talk notes\nSpeaker: " + speaker + "\nContext: " + context + ".\n\n“" + topic.quote + "”\n\n## My response\n" + topic.response + " This is what I wrote down afterward; the speaker's words and my response are separate.";
      case 2:
        return "## Returning to " + topic.label.toLowerCase() + "\n" + topic.next + "\n\nThis came back to me after " + context + ". I am comparing it with an earlier note rather than assuming that one sentence settles the subject. I may still change my mind.";
      case 3:
        return "## Open question\n" + topic.question + "\n\nI wrote this question after " + context + ". I do not have a settled answer yet. I want to keep the uncertainty visible instead of turning this question into a belief I have not claimed.";
      default:
        return "## Reading reference\n" + (topic.reference ? "Reference only: " + topic.reference + ". No verse text is copied into this note." : "Reading note for " + topic.label.toLowerCase() + ".") + "\n\nI saved this pointer after " + context + ". It does not record what the source says or claim that I agree with it.";
    }
  }

  function createLargeDemoNotes(existingCount) {
    const notes = [];
    const generatedCount = Math.max(0, LARGE_DEMO_NOTE_COUNT - existingCount);
    for (let index = 0; index < generatedCount; index += 1) {
      const topicIndex = index % LARGE_DEMO_TOPICS.length;
      const topic = LARGE_DEMO_TOPICS[topicIndex];
      const variant = Math.floor(index / LARGE_DEMO_TOPICS.length);
      const kind = ["reflection", "talk notes", "returning note", "open question", "reading reference"][variant % 5];
      const ordinal = String(variant + 1).padStart(2, "0");
      const title = topic.label + " — " + kind + " " + ordinal;
      const daysAgo = (index * 17 + topicIndex * 31) % 1460;
      const hour = (index * 7 + topicIndex * 3) % 24;
      const speaker = LARGE_DEMO_SPEAKERS[(topicIndex + variant) % LARGE_DEMO_SPEAKERS.length];
      notes.push(demoNoteRecord(existingCount + index + 1, title, largeDemoNoteContent(topic, variant, speaker), topic.folder, daysAgo, hour));
    }
    return notes;
  }

  function initializeDemo() {
    state.demo = true;
    state.largeDemo = largeDemoMode;
    state.nativeSchema = metadataFixtureMode && new URLSearchParams(window.location.search).get("schema") === "native";
    state.nativeZoneID = state.nativeSchema
      ? { zoneName: "com.apple.coredata.cloudkit.zone", ownerName: "_defaultOwner" }
      : null;
    state.nativeZoneExists = state.nativeSchema;
    state.dictionaryEntries = [];
    state.dictionaryPending = [];
    state.dictionarySyncStatus = "Preview only; dictionary changes are not synced.";
    state.dictionarySyncError = null;
    loadNoteHistory("sample-preview");
    state.user = { nameComponents: { givenName: "Noah" } };
    openUndoHistoryForAccount("sample-preview", true).catch(function () {});
    state.records = new Map();
    state.metadataFixture = metadataFixtureMode ? {
      serverRecords: new Map(),
      operations: [],
      nextRevision: 1,
      failNextMetadataUpdate: false,
      failMetadataUpdateAfter: null,
      holdMetadataUpdate: null,
      metadataUpdateStarted: false,
      holdSave: null,
      saveStarted: false
    } : null;
    if (state.metadataFixture) {
      window.__arborMetadataFixture = {
        serverRecords: state.metadataFixture.serverRecords,
        operations: state.metadataFixture.operations,
        archiveBatches: [],
        retryArchiveNames: new Set(),
        failArchiveNames: new Set(),
        holdArchiveAfter: Infinity,
        holdArchiveBatch: null,
        getLocalRecord: function (recordName) { return state.records.get(recordName) || null; },
        holdMetadataUpdate: null,
        metadataUpdateStarted: false,
        failNextMetadataUpdate: false,
        failMetadataUpdateAfter: null,
        holdSave: null,
        saveStarted: false
      };
    }
    state.database = {
      saveRecords: async function (records) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          throw new Error("You are offline. This edit is still on this browser.");
        }
        const list = Array.isArray(records) ? records : [records];
        const saved = [];
        for (const record of list) {
          const copy = cloneRecord(record);
          if (state.metadataFixture) {
            const existing = state.metadataFixture.serverRecords.get(copy.recordName);
            if (existing && copy.recordChangeTag && copy.recordChangeTag !== existing.recordChangeTag) {
              const conflict = new Error("Synthetic stale record revision.");
              conflict.code = "SERVER_RECORD_CHANGED";
              throw conflict;
            }
            if (state.metadataFixture.holdSave || window.__arborMetadataFixture.holdSave) {
              state.metadataFixture.saveStarted = true;
              window.__arborMetadataFixture.saveStarted = true;
              await (window.__arborMetadataFixture.holdSave || state.metadataFixture.holdSave);
            }
            copy.recordChangeTag = "save-revision-" + (++state.metadataFixture.nextRevision);
            state.metadataFixture.serverRecords.set(copy.recordName, cloneRecord(copy));
          }
          state.records.set(copy.recordName, copy);
          saved.push(copy);
        }
        return { records: saved };
      },
      fetchRecords: async function (recordNames) {
        const names = Array.isArray(recordNames) ? recordNames : [recordNames];
        const source = state.metadataFixture ? state.metadataFixture.serverRecords : state.records;
        return { records: names.map(function (name) { return source.get(String(name)) || null; }).filter(Boolean).map(cloneRecord) };
      },
      updateMetadataRecord: async function (operation) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          throw new Error("You are offline. This edit is still on this browser.");
        }
        const fixture = state.metadataFixture;
        if (fixture) {
          fixture.operations.push(structuredClone(operation));
          const hold = window.__arborMetadataFixture.holdMetadataUpdate || fixture.holdMetadataUpdate;
          if (hold) {
            fixture.metadataUpdateStarted = true;
            window.__arborMetadataFixture.metadataUpdateStarted = true;
            await hold;
          }
          if (window.__arborMetadataFixture.failNextMetadataUpdate || fixture.failNextMetadataUpdate) {
            window.__arborMetadataFixture.failNextMetadataUpdate = false;
            fixture.failNextMetadataUpdate = false;
            const failure = new Error("Synthetic metadata update failure.");
            failure.code = "SERVER_RECORD_CHANGED";
            throw failure;
          }
          if (Number.isInteger(window.__arborMetadataFixture.failMetadataUpdateAfter)) {
            if (window.__arborMetadataFixture.failMetadataUpdateAfter === 0) {
              window.__arborMetadataFixture.failMetadataUpdateAfter = null;
              const failure = new Error("Synthetic metadata update failure after a prior update.");
              failure.code = "SERVER_RECORD_CHANGED";
              throw failure;
            }
            window.__arborMetadataFixture.failMetadataUpdateAfter -= 1;
          }
        }
        const input = operation.record;
        const current = fixture ? fixture.serverRecords.get(input.recordName) : state.records.get(input.recordName);
        if (!current || current.recordType !== input.recordType || current.recordChangeTag !== input.recordChangeTag) {
          const conflict = new Error("Synthetic stale record revision.");
          conflict.code = "SERVER_RECORD_CHANGED";
          throw conflict;
        }
        const next = cloneRecord(current);
        next.fields = Object.assign({}, current.fields, input.fields);
        next.recordChangeTag = fixture
          ? "metadata-revision-" + (++fixture.nextRevision)
          : "demo-revision-" + Date.now();
        if (fixture) fixture.serverRecords.set(next.recordName, next);
        else state.records.set(next.recordName, next);
        return {
          recordName: next.recordName,
          recordType: next.recordType,
          recordChangeTag: next.recordChangeTag,
          fields: structuredClone(input.fields)
        };
      },
      updateMetadataRecords: async function (operations) {
        const fixture = state.metadataFixture && window.__arborMetadataFixture;
        if (fixture) {
          fixture.archiveBatches.push(operations.map(function (operation) { return operation.record.recordName; }));
          if (fixture.archiveBatches.length > fixture.holdArchiveAfter && fixture.holdArchiveBatch) await fixture.holdArchiveBatch;
        }
        const records = await Promise.all(operations.map(async (operation) => {
          const recordName = operation.record.recordName;
          if (fixture?.retryArchiveNames.delete(recordName)) return { recordName: recordName, serverErrorCode: "TRY_AGAIN_LATER" };
          if (fixture?.failArchiveNames.has(recordName)) return { recordName: recordName, serverErrorCode: "SERVER_RECORD_CHANGED" };
          try {
            return await this.updateMetadataRecord(operation);
          } catch (error) {
            return { recordName: recordName, serverErrorCode: error.code || "REQUEST_FAILED" };
          }
        }));
        return { records: records };
      },
      deleteRecords: async function (recordNames) {
        (Array.isArray(recordNames) ? recordNames : [recordNames]).forEach(function (record) { state.records.delete(String(record && record.recordName || record)); });
        return { recordsDeleted: recordNames };
      }
    };

    if (metadataFixtureMode) {
      seedMetadataFixtureRecords();
    } else {
      ["Work", "Personal", "Home", "Home/Projects"].forEach(function (path, index) {
        const record = demoFolderRecord(path, index + 1);
        state.records.set(record.recordName, record);
      });
    }

    const sampleNotes = metadataFixtureMode ? [] : [
      demoNoteRecord(1, "Demo Website — Product Knowledge", "A sample project note showing how a longer document reads in Arbor.\n\n## Purpose\nGive visitors the details they need in a calm, easy-to-scan place.\n\n## Sections\n- Welcome and overview\n- Schedule and location\n- Questions and useful links\n\n## Next step\nReview the mobile layout and trim anything that does not help a visitor.", "Home/Projects", 0, 20),
      demoNoteRecord(2, "Project Runway — Project Knowledge", "A fictional product brief for the preview library.\n\n## Goal\nMake the first version useful in a few quiet, dependable steps.\n\n## Notes\n- Keep the main action obvious.\n- Let people edit immediately.\n- Prefer clear defaults over setup work.", "Home/Projects", 4, 14),
      demoNoteRecord(3, "An Analysis on Ed Sheeran’s Composition", "A sample research note with a short observation and a few supporting points.\n\n## Observation\nSmall changes in rhythm and repetition can make a chorus feel familiar before the listener notices why.\n\n## Listen for\n- Repeated melodic shapes\n- Contrast between verse and chorus\n- How the arrangement builds over time", "Home/Projects", 6, 11),
      demoNoteRecord(4, "How the Apple Computer Changed the World", "A sample history note saved in a project folder.\n\nThe personal computer moved from specialist equipment into homes, schools, and creative work. Its biggest change was not a single machine, but making computing feel ordinary and useful.", "Home/Projects", 18, 9)
    ];
    if (largeDemoMode) {
      ["Faith", "Relationships", "Learning", "Reading"].forEach(function (path, index) {
        const existing = Array.from(state.records.values()).some(function (record) { return fieldValue(record, "relativePath") === path; });
        if (!existing) {
          const record = demoFolderRecord(path, index + 5);
          state.records.set(record.recordName, record);
        }
      });
      sampleNotes.push.apply(sampleNotes, createLargeDemoNotes(sampleNotes.length));
    }
    sampleNotes.forEach(function (record) { state.records.set(record.recordName, record); });

    state.selectedFolder = largeDemoMode ? "" : "Home/Projects";
    syncDerivedCollections();
    showApp();
    const authButtons = document.querySelector(".auth-buttons");
    if (authButtons) authButtons.hidden = true;
    const badge = $("demo-badge");
    if (badge) {
      badge.hidden = false;
      badge.textContent = metadataFixtureMode ? "Synthetic metadata fixture · resets on reload" : (largeDemoMode ? LARGE_DEMO_NOTE_COUNT + " fictional notes · resets on reload" : "Sample data · resets on reload");
    }
    setConnection(metadataFixtureMode ? "Synthetic metadata fixture · resets on reload" : (largeDemoMode ? LARGE_DEMO_NOTE_COUNT + " fictional notes · resets on reload" : "Sample data · resets on reload"), false);
    renderAll();
    const first = noteSorting.sortNotes(state.notes.filter(function (note) { return !isArchived(note.record); }), state.preferences.noteSortOrder)[0];
    const restoredState = restoreOpenTabsForLoadedNotes();
    if (metadataFixtureMode) selectNote(null);
    else if (state.preferences.tabsEnabled && restoredState.note) selectNote(restoredState.note);
    else if (restoredState.hidden) selectNote(null);
    else if (currentNoteFromHistory()) selectNote(currentNoteFromHistory());
    else if (first && !metadataFixtureMode) selectNote(first);
    reconcileDisplayNameDictionary();
  }

  function currentEditorBodyMarkdown() {
    if (sharedPage && state.editor) return state.editor.getMarkdown();
    const selectedNote = state.notes.find(function (note) { return note.recordName === state.selectedRecordName; });
    if (!state.bodyDirty || !state.editor) {
      // A library refresh can replace the list entry while its text is being saved.
      const saves = state.noteSaveFlights.get(state.selectedRecordName);
      if (state.editor && saves?.length) return saves[saves.length - 1].body;
      if (selectedNote && typeof selectedNote.editorBody === "string") return selectedNote.editorBody;
      const storedBody = state.nativeSchema
        ? fieldValue(state.selectedRecord, "text")
        : fieldValue(state.selectedRecord, "body");
      if (typeof storedBody !== "string") return "";
      return state.nativeSchema ? storedBody : splitDocument(storedBody).body;
    }
    return String(state.editor.getMarkdown() || "");
  }

  function currentMarkdown() {
    const title = $("note-title").value.trim() || "Untitled";
    const body = currentEditorBodyMarkdown();
    if (state.nativeSchema) return { title: title, body: body };
    return title + "\n\n" + body;
  }

  const DRAFT_STORAGE_KEY = "arbor.web.drafts.v1";
  const LOCAL_EDIT_SAVE_FAILURE = "This browser couldn’t store your latest edit. Keep this note open until it saves to iCloud.";
  const EDIT_WRITER = crypto.randomUUID();
  const editWriterLock = writer => "arbor.note-edit-writer." + writer;
  let editWriterLockHeld = false;
  let editRevision = 0;
  let editRetryTimer;
  let editRetryDelay = 1000;
  const reviewOnlyEditVersions = new Set();

  function normalizedTitle(value) {
    const text = String(value || "").trim();
    return text || "Untitled";
  }

  function documentForSaveBody(body, record) {
    if (isNativeModelRecord(record, "CapturedNote")) {
      const source = body && typeof body === "object" ? body : splitDocument(body);
      return { title: normalizedTitle(source.title), body: String(source.body || "") };
    }
    return splitDocument(typeof body === "string" ? body : String(body && body.body || ""));
  }

  function saveBodyForDocument(document, record) {
    if (isNativeModelRecord(record, "CapturedNote")) return { title: document.title, body: document.body };
    return document.title + "\n\n" + document.body;
  }

  function rememberSyncBaseline(recordName, document) {
    if (!recordName || !document || typeof document.title !== "string" || typeof document.body !== "string") return;
    state.syncBaselines.set(recordName, { title: document.title, body: document.body });
  }

  async function documentFromCloudKitRecord(record, session, database, zoneID) {
    if (!record) throw new Error("CloudKit returned no current note version.");
    requireWritableNoteFormat(record);
    if (noteMetadata.isPermanentlyDeletedNote(record) || noteMetadata.isPermanentlyDeletedNote(state.records.get(record.recordName))) {
      throw new Error("This note was permanently deleted in iCloud.");
    }
    if (isNativeModelRecord(record, "CapturedNote")) {
      let body = fieldValue(record, "text");
      if (typeof body !== "string") {
        const asset = fieldValue(record, "text_ckAsset");
        const url = asset && (asset.downloadURL || asset.url);
        if (!url) throw new Error("The newer iCloud note text could not be loaded safely.");
        const response = await fetch(url);
        if (!response.ok) throw new Error("The newer iCloud note text could not be downloaded safely.");
        body = await (await response.blob()).text();
      }
      return {
        title: normalizedTitle(fieldValue(record, "userTitle") || fieldValue(record, "generatedTitle") || firstLineTitle(body)),
        body: body
      };
    }
    let body = fieldValue(record, "body");
    if (typeof body !== "string") {
      try { body = await loadAssetBody(record); }
      catch (_) { throw new Error("The newer iCloud note text could not be loaded safely."); }
    }
    return splitDocument(body);
  }

  async function fetchCurrentNoteRecord(record, historyContext) {
    const database = historyContext ? historyContext.database : state.database;
    const nativeSchema = historyContext ? historyContext.nativeSchema : state.nativeSchema;
    const zoneID = nativeSchema
      ? (historyContext ? historyContext.nativeZoneID : state.nativeZoneID)
      : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
    const response = assertResponse(await database.fetchRecords([record.recordName], { zoneID: zoneID }));
    const current = (response.records || []).find(function (item) { return item.recordName === record.recordName; });
    if (!current) throw new Error("CloudKit could not find the newer version of this note.");
    return current;
  }

  const UNCONFIRMED_CREATION = "iCloud already has another version of this note. Your draft is available in Settings → Account.";

  async function retryConflictedNoteSave(record, body, options, historyContext, attempt, originalError, operationContext) {
    if (attempt >= 2 || !isCloudKitRecordConflict(originalError)) throw originalError;
    const context = historyContext || operationContext;
    const session = context ? context.session : state.accountSession;
    const isCurrent = function () {
      return historyContext ? historyContextCurrent(historyContext)
        : operationContext ? noteSelectionBatchContextCurrent(operationContext)
          : accountSessionCurrent(session);
    };
    if (!isCurrent()) return record;
    const current = await fetchCurrentNoteRecord(record, context);
    if (!isCurrent()) return current;
    const currentDocument = await documentFromCloudKitRecord(current, session,
      context ? context.database : state.database,
      context ? context.nativeZoneID : state.nativeZoneID);
    if (!isCurrent()) return current;
    if (!record.recordChangeTag || record.recordType !== current.recordType || (noteUUID(record) && noteUUID(record) !== noteUUID(current))) {
      // A queued create has no acknowledged base to merge. Only adopt an
      // exact receipt for this identity; never update a different version with its freshly fetched tag.
      if (!record.recordChangeTag && record.recordType === current.recordType && noteUUID(record) && noteUUID(record) === noteUUID(current) &&
          sameSyncDocument(documentForSaveBody(body, record), currentDocument)) {
        if (!historyContext) {
          rememberSyncBaseline(record.recordName, currentDocument);
          state.records.set(record.recordName, current);
          syncDerivedCollections(record.recordName);
        }
        return current;
      }
      throw Object.assign(new Error(UNCONFIRMED_CREATION), { arborPreservedDraft: true });
    }
    const baseline = state.syncBaselines.get(record.recordName) || await documentFromCloudKitRecord(record, session,
      context ? context.database : state.database,
      context ? context.nativeZoneID : state.nativeZoneID);
    if (!isCurrent()) return current;
    const localDocument = documentForSaveBody(body, record);
    const merged = noteSync.mergeDocument(baseline, localDocument, currentDocument);
    if (merged.conflict && noteSync.preferLocalEdit(options.editedAt, fieldValue(current, "modifiedAt"))) {
      return saveRecord(current, saveBodyForDocument(localDocument, current), options, historyContext, attempt + 1, operationContext);
    }
    if (merged.conflict) await discardConflictedNoteVersion(record.recordName, options.editRevision);
    if (merged.conflict || (merged.merged.title === currentDocument.title && merged.merged.body === currentDocument.body)) {
      if (!historyContext && (operationContext ? noteSelectionBatchContextCurrent(operationContext) : accountSessionCurrent(session))) {
        state.records.set(record.recordName, current);
        if (state.saveFlightCount === 0) state.pendingRemoteRecords.delete(record.recordName);
        rememberSyncBaseline(record.recordName, currentDocument);
        syncDerivedCollections();
      }
      return current;
    }
    const cloudEditedAt = noteSync.editMillis(fieldValue(current, "modifiedAt"));
    const mergedEditedAt = Math.max(options.editedAt ?? 0, cloudEditedAt ?? 0) || null;
    return saveRecord(current, saveBodyForDocument(merged.merged, current), { ...options, editedAt: mergedEditedAt }, historyContext, attempt + 1, operationContext);
  }

  function draftAccountKey() {
    if (state.demo) return "demo";
    if (!state.connectionUserID) return "";
    return libraryCacheKey(state.connectionUserID);
  }

  function readDraftStore() {
    try {
      const value = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) || "null");
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch (_) { return {}; }
  }

  function writeDraftStore(store) {
    try {
      if (!store || !Object.keys(store).length) localStorage.removeItem(DRAFT_STORAGE_KEY);
      else localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(store));
    } catch (_) {}
  }

  function hasStoredDrafts() {
    try { if (Object.keys(localStorage).some(key => key.startsWith(launchLibrary.EDIT_JOURNAL_PREFIX))) return true; }
    catch (_) {}
    const store = readDraftStore();
    return Object.keys(store).some(function (key) {
      const bucket = store[key];
      return bucket && typeof bucket === "object" && Object.keys(bucket).length > 0;
    });
  }

  function editorDraftParts() {
    const titleField = $("note-title");
    const title = normalizedTitle(titleField ? titleField.value : "");
    const body = currentEditorBodyMarkdown();
    return { title: title, body: String(body || "") };
  }

  function writeDraft(recordName, parts, updatedAt) {
    const account = draftAccountKey();
    if (!account || !recordName || !parts) return;
    const store = readDraftStore();
    const bucket = store[account] && typeof store[account] === "object" ? store[account] : {};
    bucket[recordName] = {
      recordName: recordName,
      title: normalizedTitle(parts.title),
      body: String(parts.body || ""),
      updatedAt: Number(updatedAt) || Date.now()
    };
    store[account] = bucket;
    writeDraftStore(store);
  }

  function persistCurrentDraft() {
    if (!state.dirty || !state.selectedRecordName) return true;
    const recordName = state.selectedRecordName;
    const parts = editorDraftParts();
    const previous = state.draftBaseline?.recovered;
    if (state.recoveredEditNames.has(recordName) && previous) {
      if (!browserLibraryOwner()) return false;
      if (sameSyncDocument(parts, previous)) return true;
      if (!sameSyncDocument(recoveredDraftFor(recordName), previous)) {
        showSaveProblem("The recovered copy changed in another tab. Keep this tab open to copy your latest words.", recordName);
        return false;
      }
      const saved = persistRecoveredPendingEdit(recordName, parts, previous);
      if (saved) state.draftBaseline.recovered = parts;
      if (!$("settings-modal").hidden) renderRecoveredEdits();
      return saved;
    }
    return rememberPendingEdit(recordName, saveBodyForDocument(parts, state.selectedRecord));
  }

  function persistDraftSnapshot(recordName, parts) {
    if (!recordName || !parts || pendingEditFor(recordName)?.revision) return;
    if (state.selectedRecordName === recordName && state.dirty) return;
    writeDraft(recordName, parts, parts.editedAt);
  }

  function draftFor(recordName) {
    const account = draftAccountKey();
    if (!account || !recordName) return null;
    const entry = pendingEditFor(recordName);
    const persisted = entry?.revision && storedJournalEdit(account, entry);
    if (persisted) return recoveredEditDocument(persisted);
    const draft = readDraftStore()[account]?.[recordName];
    return typeof draft?.body === "string" ? draft : null;
  }

  function clearDraft(recordName) {
    const account = draftAccountKey();
    if (!account || !recordName) return;
    const store = readDraftStore();
    const bucket = store[account];
    if (!bucket || !bucket[recordName]) return;
    delete bucket[recordName];
    if (!Object.keys(bucket).length) delete store[account];
    writeDraftStore(store);
  }

  function editQueueStorageKey() {
    // Earlier account-only keys cannot establish a container or environment.
    // Their separately scoped editor drafts remain available for local rescue.
    return launchLibrary.editQueueKey(draftAccountKey());
  }

  function storedJournalEdit(account, edit) {
    try {
      const stored = JSON.parse(localStorage.getItem(launchLibrary.journalKey(account, edit)));
      return stored?.revision === edit.revision ? stored : null;
    } catch (_) { return null; }
  }

  function readLegacyEditQueue() {
    try {
      return launchLibrary.normalizeEditQueue(JSON.parse(localStorage.getItem(editQueueStorageKey()) || "null"));
    } catch (_) { return []; }
  }

  function readJournal() {
    try { return launchLibrary.readJournal(localStorage, draftAccountKey()); }
    catch (_) { return []; }
  }

  function readEditQueue() {
    const journal = readJournal().sort((left, right) => left.updatedAt - right.updatedAt);
    const own = journal.filter(edit => edit.writer === EDIT_WRITER);
    return launchLibrary.normalizeEditQueue([...readLegacyEditQueue(), ...journal, ...own]);
  }

  function loadEditQueue() {
    const unsaved = state.editQueue.filter(edit => state.editsStartedHere.has(edit.recordName));
    state.editQueue = launchLibrary.normalizeEditQueue([...readEditQueue(), ...unsaved]);
    const drafts = readDraftStore()[draftAccountKey()] || {};
    const names = [...Object.keys(drafts), ...state.editQueue.map(edit => edit.recordName)];
    state.recoveredEditNames = new Set(names.filter(name => !state.editsStartedHere.has(name)));
  }

  function restorePendingNoteCreations() {
    let added = false;
    for (const edit of state.editQueue) {
      const record = edit.creation;
      if (!record || state.records.has(edit.recordName) || record.recordName !== edit.recordName ||
          record.recordType !== (state.nativeSchema ? "CD_CapturedNote" : "ArborNote")) continue;
      const document = recoveredEditDocument(edit);
      if (!document) continue;
      state.records.set(edit.recordName, cloneRecord(record));
      state.pendingNewNoteRecords.add(edit.recordName);
      // Render the draft text from the journal. The original record remains
      // available as the create template with its stable identity and folder.
      state.bodyCache.set(edit.recordName, state.nativeSchema ? document.body : edit.body);
      added = true;
    }
    return added;
  }

  function recoveredEditDocument(edit) {
    if (!edit) return null;
    if (typeof edit.body !== "string") return Object.assign({}, edit.body, { updatedAt: edit.updatedAt });
    const separator = edit.body.indexOf("\n\n");
    return separator < 0 ? null : {
      title: edit.body.slice(0, separator), body: edit.body.slice(separator + 2), updatedAt: edit.updatedAt
    };
  }

  function recoveredDraftFor(recordName, edit) {
    const draft = draftFor(recordName);
    const entry = edit || pendingEditFor(recordName);
    const queued = recoveredEditDocument(entry?.revision && state.recoveredEditNames.has(recordName)
      ? storedJournalEdit(draftAccountKey(), entry) : entry);
    if (!draft) return queued;
    if (!queued || sameSyncDocument(draft, queued)) return draft;
    return Number(queued.updatedAt) > Number(draft.updatedAt) ? queued : draft;
  }

  function persistRecoveredPendingEdit(recordName, parts, previous) {
    const queue = readEditQueue();
    const pending = queue.find(edit => edit.recordName === recordName);
    const latest = recoveredDraftFor(recordName, pending);
    if (!latest || !sameSyncDocument(latest, previous)) return false;

    const latestUpdatedAt = Number(latest.updatedAt) || 0;
    const pendingUpdatedAt = Number(pending && pending.updatedAt) || 0;
    const updatedAt = Math.max(Date.now(), latestUpdatedAt + 1, pendingUpdatedAt + 1);
    const base = pending && pending.base;
    if (pending && base && base.recordChangeTag && typeof base.title === "string" && typeof base.body === "string") {
      const body = typeof pending.body === "string"
        ? normalizedTitle(parts.title) + "\n\n" + String(parts.body || "")
        : { title: normalizedTitle(parts.title), body: String(parts.body || "") };
      const revised = Object.assign({}, pending, {
        title: normalizedTitle(parts.title), body: body, updatedAt: updatedAt
      });
      state.editQueue = launchLibrary.normalizeEditQueue(queue.map(edit =>
        edit.recordName === recordName ? revised : edit));
      if (pending.revision) {
        const revision = newJournalEdit(revised);
        state.editQueue = launchLibrary.upsertPendingEdit(state.editQueue, revision);
        if (!storeEditQueue(recordName)) {
          state.editQueue = queue;
          return false;
        }
        if (pending.writer !== revision.writer) removeStoredJournalEdit(pending);
        reviewOnlyEditVersions.add(revision.revision);
        return true;
      }
      storeLegacyEditQueue(recordName);
      const stored = readLegacyEditQueue().find(edit => edit.recordName === recordName);
      if (stored && stored.updatedAt === updatedAt &&
          JSON.stringify(stored.base) === JSON.stringify(base) &&
          sameSyncDocument(recoveredEditDocument(stored), parts)) {
        writeDraft(recordName, parts, updatedAt);
        return sameSyncDocument(recoveredDraftFor(recordName, stored), parts);
      }
    }

    writeDraft(recordName, parts, updatedAt);
    return sameSyncDocument(recoveredDraftFor(recordName), parts);
  }

  function renderRecoveredEdits() {
    const section = $("recovered-edits");
    const list = $("recovered-edit-list");
    list.replaceChildren();
    const owner = browserLibraryOwner();
    if (owner) {
      const queue = readEditQueue();
      const journal = readJournal();
      const versions = Array.from(state.recoveredEditNames).flatMap(name => {
        const edit = queue.find(item => item.recordName === name);
        const others = journal.filter(item => item.recordName === name && item.revision !== edit?.revision);
        return [{ name, edit, primary: true }, ...others.map(edit => ({ name, edit, primary: false }))];
      });
      for (const { name, edit, primary } of versions) {
        const queued = recoveredEditDocument(edit);
        const draft = primary ? recoveredDraftFor(name, edit) || queued : queued;
        if (!draft) continue;
        const row = document.createElement("div");
        row.className = "settings-setting-row";
        const label = document.createElement("span");
        label.textContent = draft.title;
        const download = document.createElement("button");
        download.type = "button";
        download.textContent = "Download Markdown";
        download.onclick = async function () {
          try {
            const files = await import("./markdown-export.mjs?v=arb-20-zip-paths-20261126-a");
            if (owner !== browserLibraryOwner()) return;
            files.downloadFile(files.downloadName(exportStem(draft.title), ".md"),
              new Blob([draft.body], { type: "text/markdown;charset=utf-8" }));
          } catch (error) { showToast(readableError(error), true); }
        };
        row.append(label, download);
        const currentRecord = state.records.get(name);
        if (primary && !noteMetadata.isPermanentlyDeletedNote(currentRecord) &&
            (edit?.creation || (edit?.base?.recordChangeTag && currentRecord)) &&
            sameSyncDocument(draft, queued) && state.nativeZoneExists && state.database && navigator.locks) {
          const sync = document.createElement("button");
          sync.type = "button";
          sync.textContent = "Check and sync";
          sync.onclick = function () { syncRecoveredEdit(owner, edit, draft); };
          row.append(sync);
        }
        list.append(row);
      }
    }
    section.hidden = !list.childElementCount;
  }

  async function recoveryDocument(record) {
    if (isNativeModelRecord(record, "CapturedNote")) return documentFromCloudKitRecord(record);
    const body = fieldValue(record, "bodyStorageRaw") === "asset" ? await loadAssetBody(record) : fieldValue(record, "body");
    // Compare the actual web file, including its line endings and title prefix.
    return typeof body === "string" ? recoveredEditDocument({ body }) : null;
  }

  async function syncRecoveredEdit(owner, edit, draft, automatically = false) {
    const name = edit.recordName;
    const session = state.accountSession;
    const database = state.database;
    function checkRecovery() {
      const pending = edit.revision ? storedJournalEdit(owner, edit) : readLegacyEditQueue().find(item => item.recordName === name);
      if (browserOffline() || browserLibraryOwner() !== owner || !accountSessionCurrent(session) || state.database !== database ||
          !state.recoveredEditNames.has(name) || !pending || pending.updatedAt !== edit.updatedAt ||
          JSON.stringify(pending.base) !== JSON.stringify(edit.base) ||
          (state.selectedRecordName === name && state.dirty && !sameSyncDocument(editorDraftParts(), draft)) ||
          !sameSyncDocument(recoveredEditDocument(pending), draft) ||
          !sameSyncDocument(recoveredDraftFor(name, pending), draft)) {
        throw new Error("This edit changed. Review the current copy before syncing.");
      }
    }
    function parkEdit(message) {
      if (edit.revision) reviewOnlyEditVersions.add(edit.revision);
      throw new Error(message);
    }
    try {
      return await navigator.locks.request("arbor.recover-edit." + JSON.stringify([owner, name]), { ifAvailable: true }, async function (lock) {
        if (!lock) return;
        checkRecovery();
        const removedMessage = "The original note was permanently deleted. Download your Markdown to keep your edits.";
        if (noteMetadata.isPermanentlyDeletedNote(state.records.get(name))) parkEdit(removedMessage);
        let record;
        if (edit.creation) {
          try { record = await fetchCurrentRecordAfterCreateConflict(name); }
          catch (error) {
            if (![error?.serverErrorCode, error?.code, error?.errorCode].includes("UNKNOWN_ITEM")) throw error;
          }
          checkRecovery();
        } else {
          record = await fetchCurrentNoteRecord(edit);
          checkRecovery();
        }
        if (noteMetadata.isPermanentlyDeletedNote(record)) parkEdit(removedMessage);
        if (usesUnsupportedNoteFormat(record)) parkEdit(UNSUPPORTED_NOTE_FORMAT);
        const template = record || edit.creation;
        const native = isNativeModelRecord(template, "CapturedNote");
        if (!template || isArchived(template) || (state.nativeSchema ? !native : template.recordType !== "ArborNote") ||
            native !== (typeof edit.body === "object") ||
            (record && (!record.recordChangeTag || (edit.creation && noteUUID(record) !== noteUUID(edit.creation))))) {
          parkEdit("The original note could not be verified. Download your Markdown to keep a copy.");
        }

        const current = record && await recoveryDocument(record);
        checkRecovery();
        if (record && !current) throw new Error("Arbor could not verify the current iCloud note.");
        if (record && edit.creation && !edit.base?.recordChangeTag && !sameSyncDocument(current, draft)) {
          parkEdit(UNCONFIRMED_CREATION);
        }
        let saved = record;
        let document = draft;
        let editedAt = noteSync.editMillis(edit.updatedAt);
        let usedCloudEdit = false;
        if (!sameSyncDocument(current, draft)) {
          if (record && (record.recordChangeTag !== edit.base?.recordChangeTag || !sameSyncDocument(current, edit.base))) {
            const cloudEditedAt = noteSync.editMillis(fieldValue(record, "modifiedAt"));
            const merged = edit.base?.recordChangeTag && noteSync.mergeDocument(edit.base, draft, current);
            if (merged && !merged.conflict) {
              document = merged.merged;
              editedAt = Math.max(editedAt ?? 0, cloudEditedAt ?? 0) || null;
            } else if (!noteSync.preferLocalEdit(editedAt, cloudEditedAt)) {
              document = current;
              usedCloudEdit = true;
            }
          }
          if (!sameSyncDocument(current, document)) {
            const write = await saveRecord(template, saveBodyForDocument(document, template), {
              checkRecovery, createOnly: !record, editedAt
            });
            checkRecovery();
            saved = automatically ? write : await fetchCurrentNoteRecord(edit);
            checkRecovery();
            const confirmed = await recoveryDocument(saved);
            checkRecovery();
            if (saved.recordType !== template.recordType || !saved.recordChangeTag || !sameSyncDocument(confirmed, document)) {
              throw new Error("iCloud has not confirmed the recovered text. Your Markdown is still here.");
            }
          }
        }

        if (usedCloudEdit) {
          await discardConflictedNoteVersion(name, edit.revision);
        } else {
          await keepAcknowledgedNoteVersion(name, edit.revision);
        }
        checkRecovery();
        const entry = pendingEditFor(name);
        if (!entry || entry.revision !== edit.revision || entry.updatedAt !== edit.updatedAt) {
          // Another tab already used this revision or a new edit replaced it.
          if (edit.revision) removeStoredJournalEdit(edit);
          return;
        }
        state.records.set(name, saved);
        state.pendingNewNoteRecords.delete(name);
        state.pendingNewNoteNavigation.delete(name);
        rememberSyncBaseline(name, document);
        rememberRecordBody(name, native ? document.body : saveBodyForDocument(document, template), session);
        dropPendingEdit(name, edit);
        clearDraft(name);
        state.recoveredEditNames.delete(name);
        if (state.selectedRecordName === name) {
          state.dirty = false;
          state.bodyDirty = false;
          applyRemoteDocumentToActiveEditor(saved, document);
          hideDraftBanner();
          clearSaveProblem(name);
        }
        syncDerivedCollections(name);
        scheduleLibraryCacheWrite();
        if (!automatically) showToast(usedCloudEdit ? "The iCloud edit is active." : "Your recovered edit is in iCloud.");
        return true;
      });
    } catch (error) {
      if (!automatically && owner === browserLibraryOwner()) showToast(readableError(error), true);
      if (automatically && accountSessionCurrent(session) && (retryableEditFailure(error) || isCloudKitRecordConflict(error))) {
        scheduleEditRetry();
      }
      return false;
    } finally {
      if (!$("settings-modal").hidden) renderRecoveredEdits();
    }
  }

  function storeLegacyEditQueue(recordName, entry = pendingEditFor(recordName)) {
    try {
      const key = editQueueStorageKey();
      const others = readLegacyEditQueue().filter(edit => edit.recordName !== recordName);
      const queue = entry ? others.concat(entry) : others;
      if (queue.length) localStorage.setItem(key, JSON.stringify(queue));
      else localStorage.removeItem(key);
    } catch (_) {}
  }

  function newJournalEdit(entry) {
    if (!editWriterLockHeld && navigator.locks) {
      editWriterLockHeld = true;
      // The browser releases this lock if the document closes or crashes.
      navigator.locks.request(editWriterLock(EDIT_WRITER), () => new Promise(() => {})).catch(() => {});
    }
    return Object.assign({}, entry, { writer: EDIT_WRITER, revision: EDIT_WRITER + ":" + ++editRevision });
  }

  function storeEditQueue(recordName) {
    const entry = pendingEditFor(recordName);
    if (!entry?.revision) return false;
    const account = draftAccountKey();
    try {
      if (!account || (!state.demo && browserLibraryOwner() !== account)) return false;
      localStorage.setItem(launchLibrary.journalKey(account, entry), JSON.stringify(entry));
      return true;
    } catch (_) { return false; }
  }

  function removeStoredJournalEdit(edit) {
    try { return launchLibrary.removeJournalVersion(localStorage, draftAccountKey(), edit); }
    catch (_) { return false; }
  }

  function jsonSafeModifiedAt(value) {
    if (value instanceof Date) return value.toISOString();
    if (value == null) return "";
    if (typeof value === "object") return "";
    return String(value);
  }

  function baseDocumentForEdit(recordName, record) {
    const baseline = state.syncBaselines.get(recordName);
    if (baseline && typeof baseline.title === "string" && typeof baseline.body === "string") {
      return { title: baseline.title, body: baseline.body };
    }
    const cached = state.bodyCache.get(recordName);
    if (typeof cached !== "string") return { title: "", body: "" };
    if (record && isNativeModelRecord(record, "CapturedNote")) {
      return {
        title: normalizedTitle(fieldValue(record, "userTitle") || fieldValue(record, "generatedTitle") || firstLineTitle(cached)),
        body: cached
      };
    }
    return splitDocument(cached);
  }

  function captureEditBase(recordName) {
    const record = state.records.get(recordName) || (state.selectedRecordName === recordName ? state.selectedRecord : null);
    const documentValue = baseDocumentForEdit(recordName, record);
    return {
      recordChangeTag: String(record && record.recordChangeTag || ""),
      modifiedAt: jsonSafeModifiedAt(record ? fieldValue(record, "modifiedAt") : ""),
      contentFingerprint: String(record ? fieldValue(record, "contentFingerprint") || "" : ""),
      title: documentValue.title,
      body: documentValue.body
    };
  }

  function rememberPendingEdit(recordName, body, editedAt) {
    if (!launchLibrary || !recordName || body == null || state.recoveredEditNames.has(recordName)) return false;
    state.editsStartedHere.add(recordName);
    const record = state.records.get(recordName) || state.selectedRecord;
    const documentValue = documentForSaveBody(body, record);
    const existing = pendingEditFor(recordName);
    if (existing?.revision && sameSyncDocument(recoveredEditDocument(existing), documentValue)) {
      return Boolean(storedJournalEdit(draftAccountKey(), existing)) || storeEditQueue(recordName);
    }
    const creation = existing?.creation || (state.pendingNewNoteRecords.has(recordName) && !record?.recordChangeTag
      ? cloneRecord(record) : null);
    const edit = newJournalEdit({
      recordName: recordName,
      title: documentValue.title,
      body: body,
      updatedAt: editedAt ?? Math.max(Date.now(), (existing?.updatedAt || 0) + 1),
      base: existing?.base || captureEditBase(recordName),
      creation
    });
    state.editQueue = launchLibrary.upsertPendingEdit(state.editQueue, edit);
    return storeEditQueue(recordName);
  }

  function pendingEditFor(recordName) {
    return state.editQueue.find(function (edit) { return edit.recordName === recordName; }) || null;
  }

  function rememberPendingEditBaseline(edit) {
    if (!edit || !edit.base || !edit.base.recordChangeTag) return;
    if (typeof edit.base.title !== "string" || typeof edit.base.body !== "string") return;
    rememberSyncBaseline(edit.recordName, { title: edit.base.title, body: edit.base.body });
  }

  function adoptSavedPendingBase(recordName, saved, savedDocument) {
    if (!launchLibrary || !recordName || !saved || !saved.recordChangeTag || !savedDocument) return;
    const pending = pendingEditFor(recordName);
    if (!pending || (pending.writer && pending.writer !== EDIT_WRITER)) return;
    state.editQueue = launchLibrary.rebasePendingEdit(state.editQueue, recordName, {
      recordChangeTag: String(saved.recordChangeTag),
      modifiedAt: jsonSafeModifiedAt(fieldValue(saved, "modifiedAt")),
      contentFingerprint: String(fieldValue(saved, "contentFingerprint") || ""),
      title: savedDocument.title,
      body: savedDocument.body
    });
    const rebased = pendingEditFor(recordName);
    if (rebased?.creation) delete rebased.creation;
    storeEditQueue(recordName);
  }

  function recordForPendingEdit(record, edit) {
    if (!record) return null;
    const base = edit && edit.base;
    if (!base || !base.recordChangeTag) return record.recordChangeTag ? null : record;
    const copy = cloneRecord(record);
    copy.recordChangeTag = base.recordChangeTag;
    if (base.modifiedAt) setField(copy, "modifiedAt", base.modifiedAt);
    if (base.contentFingerprint && (record.recordType === "ArborNote" || fieldValue(record, "contentFingerprint") != null)) {
      setField(copy, "contentFingerprint", base.contentFingerprint);
    }
    return copy;
  }

  function dropPendingEdit(recordName, expected = pendingEditFor(recordName)) {
    if (!launchLibrary || !recordName || !expected) return;
    const current = pendingEditFor(recordName);
    if (!current || current.revision !== expected.revision || current.updatedAt !== expected.updatedAt) return;
    if (expected.revision) removeStoredJournalEdit(expected);
    else storeLegacyEditQueue(recordName, null);
    state.editsStartedHere.delete(recordName);
    state.editQueue = launchLibrary.removePendingEdit(state.editQueue, recordName);
  }

  function browserOffline() {
    return typeof navigator !== "undefined" && navigator.onLine === false;
  }

  function clearDrafts() {
    try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch (_) {}
    state.editsStartedHere.clear();
    state.recoveredEditNames.clear();
    state.editQueue = [];
    try {
      localStorage.removeItem(editQueueStorageKey());
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(launchLibrary.EDIT_JOURNAL_PREFIX)) localStorage.removeItem(key);
      }
    } catch (_) {}
    reviewOnlyEditVersions.clear();
    window.clearTimeout(editRetryTimer);
    editRetryTimer = undefined;
    editRetryDelay = 1000;
    window.clearTimeout(state.saveTimer);
    state.saveTimer = undefined;
    state.saveGeneration += 1;
    state.dirty = false;
    state.bodyDirty = false;
    state.draftBaseline = null;
    hideDraftBanner();
  }

  function draftDiffers(draft, note) {
    return normalizedTitle(draft.title) !== normalizedTitle(note.title) ||
      String(draft.body || "") !== String(note.editorBody || "");
  }

  function revealRecoveredDraft(note, originalBodyLoaded = true) {
    hideDraftBanner();
    const draft = recoveredDraftFor(note.recordName);
    if (!draft) return false;
    if (!draftDiffers(draft, note) && !state.recoveredEditNames.has(note.recordName)) {
      if (!state.noteSaveFlights.has(note.recordName)) clearDraft(note.recordName);
      return false;
    }
    const saves = state.noteSaveFlights.get(note.recordName);
    const savingDraft = !state.recoveredEditNames.has(note.recordName) && sameSyncDocument(saves?.[saves.length - 1], draft);
    state.draftBaseline = savingDraft ? null : {
      recordName: note.recordName,
      title: note.title,
      body: note.body,
      editorBody: note.editorBody || "",
      originalBodyLoaded,
      recovered: { title: draft.title, body: draft.body }
    };
    const title = normalizedTitle(draft.title);
    state.bodyDirty = String(draft.body || "") !== String(note.editorBody || "");
    note.title = title;
    note.body = draft.body;
    note.editorBody = draft.body;
    note.preview = previewText(draft.body);
    advanceSemanticRevision(note);
    $("note-title").value = title === "Untitled" ? "" : title;
    fitTitle();
    if (state.editor) { state.editor.destroy(); state.editor = null; }
    createEditor(draft.body);
    state.dirty = !savingDraft;
    if (savingDraft) return true;
    if (browserOffline()) showSaveProblem(OFFLINE_UNSAVED_MESSAGE, note.recordName);
    showDraftBanner();
    window.clearTimeout(state.saveTimer);
    state.saveTimer = undefined;
    return true;
  }

  function discardRecoveredDraft() {
    const recordName = state.selectedRecordName;
    const baseline = state.draftBaseline;
    if (state.recoveredEditNames.has(recordName) &&
        (!browserLibraryOwner() || !sameSyncDocument(recoveredDraftFor(recordName), baseline?.recovered))) {
      showToast("The recovered edit changed in another tab. Reopen it before discarding.", true);
      return;
    }
    const discardedDraft = captureEditorHistorySnapshot();
    window.clearTimeout(state.saveTimer);
    state.saveTimer = undefined;
    state.saveGeneration += 1;
    state.dirty = false;
    state.bodyDirty = false;
    if (recordName) {
      dropPendingEdit(recordName);
      clearDraft(recordName);
      state.recoveredEditNames.delete(recordName);
    }
    hideDraftBanner();
    state.draftBaseline = null;
    if (!baseline || baseline.recordName !== recordName) {
      clearSaveProblem(recordName);
      return;
    }
    const note = state.notes.find(function (item) { return item.recordName === recordName; });
    if (note) {
      note.title = baseline.title;
      note.body = baseline.body;
      note.editorBody = baseline.editorBody;
      note.preview = previewText(baseline.editorBody);
      advanceSemanticRevision(note);
    }
    if (baseline.originalBodyLoaded === false && note) {
      selectNote(note);
      clearSaveProblem(recordName);
      return;
    }
    const title = normalizedTitle(baseline.title);
    $("note-title").value = title === "Untitled" ? "" : baseline.title;
    fitTitle();
    if (state.editor) { state.editor.destroy(); state.editor = null; }
    createEditor(baseline.editorBody || "");
    const restoredSnapshot = captureEditorHistorySnapshot();
    if (discardedDraft && restoredSnapshot && !sameEditorContent(discardedDraft, restoredSnapshot)) {
      recordUndoAction({
        kind: "editor", target: recordName, label: "Discard recovered draft",
        before: discardedDraft, after: restoredSnapshot, updatedAt: Date.now()
      });
    }
    clearSaveProblem(recordName);
    renderNotes();
  }

  function editorTextUnchanged() {
    if (!state.editor || !state.selectedRecordName) return false;
    const note = state.notes.find(function (item) { return item.recordName === state.selectedRecordName; });
    if (!note) return false;
    const titleField = $("note-title");
    const title = normalizedTitle(titleField ? titleField.value : "");
    return title === normalizedTitle(note.title) && String(state.editor.getMarkdown() || "") === String(note.editorBody || "");
  }

  function scheduleSave(bodyChanged, historyOptions) {
    if (activeRichNote) { persistRichInput(historyOptions); return; }
    if (sharedPage) { sharedNoteDialog?.change(); return; }
    if (!state.selectedRecord) return;
    const history = historyOptions || {};
    const recordName = state.selectedRecordName;
    const pendingCreation = state.pendingNewNoteRecords.has(recordName);
    const nextEditorState = captureEditorHistorySnapshot({ editorBodyChanged: bodyChanged !== false });
    const versionBefore = history.before || state.editorHistoryBaseline;
    if (nextEditorState) {
      if (history.pairCaret) nextEditorState.pairCaret = history.pairCaret;
      const literal = history.literalBefore;
      const pending = pendingCreation && state.pendingNewNoteNavigation.get(recordName);
      const alreadyFormatted = Boolean(pending && pending.firstListLiteral);
      if (literal && pending && !alreadyFormatted) pending.firstListLiteral = literal;
      const initialListEdits = Boolean(pending && pending.firstListLiteral);
      const previousEditorState = literal || history.before || state.editorHistoryBaseline;
      if (literal && (!pendingCreation || alreadyFormatted) && state.editorHistoryBaseline && !sameEditorContent(state.editorHistoryBaseline, literal)) {
        recordUndoAction({ kind: "editor", target: recordName, label: "Edit note", groupKey: "editor:" + recordName,
          before: state.editorHistoryBaseline, after: literal, initialListEdit: initialListEdits, updatedAt: Date.now() });
      }
      if (pendingCreation && !initialListEdits && previousEditorState && !sameEditorContent(previousEditorState, nextEditorState)) {
        state.editorHistoryBaseline = nextEditorState;
        const pendingNavigation = state.pendingNewNoteNavigation.get(recordName);
        if (pendingNavigation && !pendingNavigation.historyRecorded) {
          recordNoteHistory(recordName);
          pendingNavigation.historyRecorded = true;
        }
      } else if (!state.replayingHistory && previousEditorState &&
          (literal || !sameEditorContent(previousEditorState, nextEditorState))) {
        recordUndoAction({
          kind: "editor",
          target: nextEditorState.recordName,
          label: history.label || "Edit note",
          ...(initialListEdits ? { initialListEdit: true } : {}),
          groupKey: Object.prototype.hasOwnProperty.call(history, "groupKey") ? history.groupKey : "editor:" + nextEditorState.recordName,
          before: previousEditorState,
          after: nextEditorState,
          updatedAt: Date.now()
        });
      }
      state.editorHistoryBaseline = nextEditorState;
    }
    state.dirty = true;
    if (bodyChanged !== false) state.bodyDirty = true;
    const note = state.notes.find(function (item) { return item.recordName === state.selectedRecordName; });
    if (note && state.editor) {
      note.title = normalizedTitle($("note-title").value);
      note.body = currentEditorBodyMarkdown();
      note.editorBody = note.body;
      note.preview = previewText(note.body);
      advanceSemanticRevision(note);
    }
    const durable = persistCurrentDraft();
    const pendingVersionEdit = durable ? pendingEditFor(recordName) : null;
    if (state.demo || pendingVersionEdit?.revision) {
      trackNoteVersion(recordName, versionBefore, nextEditorState, history.versionKind, pendingVersionEdit);
    }
    if (!durable) showSaveProblem(LOCAL_EDIT_SAVE_FAILURE, recordName);
    else if (browserOffline()) showSaveProblem(OFFLINE_UNSAVED_MESSAGE, recordName);
    // Anchor the timer on the first keystroke in a burst. Continuous typing
    // should keep uploading snapshots while every newer edit stays local.
    if (state.saveTimer === undefined) {
      state.saveTimer = window.setTimeout(function () { flushSave().catch(function () {}); }, 350);
    }
    if (pendingCreation && note) {
      const row = document.getElementById("note-row-" + recordName.replace(/[^A-Za-z0-9_-]/g, ""));
      if (Boolean(row) !== noteVisible(note)) {
        state.skipNextListTransition = true;
        renderNotes();
      } else if (row) updatePreviewRow(recordName);
      if (bodyChanged === false) renderOpenNoteTabs();
    }
  }

  function setField(record, name, value) {
    const key = record && String(record.recordType || "").startsWith("CD_") ? "CD_" + name : name;
    record.fields[key] = field(value);
  }
  function setNullableField(record, name, value) {
    const key = record && String(record.recordType || "").startsWith("CD_") ? "CD_" + name : name;
    record.fields[key] = field(value === undefined ? null : value);
  }

  function saveToDatabase(records, historyContext, operationContext) {
    if ([records].flat().some(record => noteMetadata.isPermanentlyDeletedNote(state.records.get(record?.recordName)))) {
      throw new Error("This note was permanently deleted in iCloud.");
    }
    const context = historyContext || operationContext;
    const nativeSchema = context ? context.nativeSchema : state.nativeSchema;
    const database = context ? context.database : state.database;
    const zoneID = nativeSchema ? (context ? context.nativeZoneID : state.nativeZoneID) : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
    return database.saveRecords(records, { zoneID: zoneID });
  }

  function isNoteMetadataRecord(record) {
    return Boolean(record && (record.recordType === "CD_CapturedNote" || record.recordType === "ArborNote"));
  }

  function metadataChangesForRecordPatch(record, names) {
    const changes = {};
    names.forEach(function (name) {
      const key = String(record.recordType || "").startsWith("CD_") ? "CD_" + name : name;
      if (record.fields && Object.prototype.hasOwnProperty.call(record.fields, key)) changes[name] = record.fields[key];
    });
    return changes;
  }

  function createOnlyToDatabase(record) {
    const nativeSchema = state.nativeSchema;
    const zoneID = nativeSchema ? state.nativeZoneID : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
    const createRecord = Object.assign({}, record);
    // Use CloudKit JS's explicit create operation. Omit change-tag metadata;
    // an existing record name must fail with EXISTS instead of being updated.
    delete createRecord.recordChangeTag;
    return state.database.newRecordsBatch({ zoneID: zoneID }).create(createRecord).commit();
  }

  async function fetchCurrentRecordAfterCreateConflict(recordName) {
    const zoneID = state.nativeSchema ? state.nativeZoneID : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
    const response = assertResponse(await state.database.fetchRecords([recordName], { zoneID: zoneID }));
    return Array.isArray(response && response.records)
      ? response.records.find(record => record.recordName === recordName) || null
      : null;
  }

  function cloudKitCode(error) {
    return [error && error.serverErrorCode, error && error.code, error && error.errorCode]
      .find(value => typeof value === "string" && /^[A-Z_]+$/.test(value)) || "";
  }

  function recordFieldValuesMatch(expected, actual) {
    if (!expected || !actual || !expected.fields || !actual.fields) return false;
    return Object.entries(expected.fields).every(([name, expectedField]) => {
      const actualField = actual.fields[name];
      if (!actualField || !Object.prototype.hasOwnProperty.call(expectedField || {}, "value") ||
          !Object.prototype.hasOwnProperty.call(actualField, "value")) return false;
      const expectedValue = expectedField.value;
      const actualValue = actualField.value;
      if (expectedValue instanceof Date || actualValue instanceof Date) {
        const expectedTime = new Date(expectedValue).getTime();
        const actualTime = new Date(actualValue).getTime();
        return Number.isFinite(expectedTime) && expectedTime === actualTime;
      }
      return Object.is(expectedValue, actualValue);
    });
  }

  function sameImportedNoteIdentity(existing, expected) {
    if (!existing || existing.recordName !== expected.recordName || existing.recordType !== expected.recordType) return false;
    const idField = state.nativeSchema ? "id" : "noteUUID";
    return Boolean(fieldValue(expected, idField)) && fieldValue(existing, idField) === fieldValue(expected, idField);
  }

  function sameImportedFolderIdentity(existing, plan, parentUUID) {
    if (!existing || existing.recordName !== plan.recordName ||
        existing.recordType !== (state.nativeSchema ? "CD_NoteFolder" : "ArborFolder")) return false;
    if (state.nativeSchema) {
      return fieldValue(existing, "id") === plan.uuid &&
        fieldValue(existing, "name") === plan.name &&
        String(fieldValue(existing, "parentID") || "") === String(parentUUID || "");
    }
    return fieldValue(existing, "folderUUID") === plan.uuid && fieldValue(existing, "relativePath") === plan.path;
  }

  function fingerprint(body) {
    const bytes = new TextEncoder().encode(body);
    return crypto.subtle.digest("SHA-256", bytes).then(function (hash) {
      return Array.from(new Uint8Array(hash)).map(function (byte) { return byte.toString(16).padStart(2, "0"); }).join("");
    });
  }

  function cloneRecord(record) {
    const copy = Object.assign({}, record);
    copy.fields = Object.assign({}, record.fields || {});
    return copy;
  }

  function currentPathForTitle(title, recordName, previousPath) {
    const wasArchived = /^Archive\//i.test(previousPath);
    const cleaned = previousPath.replace(/^Archive\//i, "");
    const folder = parentPath(cleaned);
    const taken = new Set(state.notes.filter(function (note) {
      return note.recordName !== recordName && parentPath(note.path.replace(/^Archive\//i, "")) === folder;
    }).map(function (note) { return note.path.split("/").pop().toLowerCase(); }));
    const filename = uniqueFilename(title, taken);
    return (wasArchived ? "Archive/" : "") + (folder ? folder + "/" : "") + filename;
  }

  function truncatePathComponent(value, maxBytes, maxCodeUnits = value.length) {
    const encoder = new TextEncoder();
    let result = "";
    let bytes = 0;
    for (const character of value) {
      bytes += encoder.encode(character).length;
      if (bytes > maxBytes || result.length + character.length > maxCodeUnits) break;
      result += character;
    }
    return result;
  }

  function cleanFilenameStem(title) {
    let value = String(title || "").replace(/[\/:\\\u0000-\u001f\u007f]/g, " ");
    value = value.split(/\s+/).filter(Boolean).join(" ");
    while (value.startsWith(".")) value = value.slice(1);
    value = value.trim() || "Untitled";
    return truncatePathComponent(value, 252).trim() || "Untitled";
  }

  function uniqueFilename(title, taken) {
    const stem = cleanFilenameStem(title);
    const base = stem + ".md";
    if (!taken.has(base.toLowerCase())) return base;
    let counter = 2;
    while (counter < 10000) {
      const suffix = " -" + counter;
      const shortStem = truncatePathComponent(stem, 252 - suffix.length);
      const candidate = shortStem + suffix + ".md";
      if (!taken.has(candidate.toLowerCase())) return candidate;
      counter += 1;
    }
    return stem + "-" + Date.now() + ".md";
  }

  function confirmsNoteVersion(result, submitted) {
    if (usesUnsupportedNoteFormat(result) || !result || result.deleted || result.recordName !== submitted.recordName ||
        result.recordType !== submitted.recordType || (!state.demo && !result.recordChangeTag)) return false;
    if (submitted.recordType === "CD_CapturedNote") {
      const text = fieldValue(result, "text");
      return typeof text === "string" && text === fieldValue(submitted, "text") &&
        fieldValue(result, "userTitle") === fieldValue(submitted, "userTitle");
    }
    if (fieldValue(result, "bodyStorageRaw") !== fieldValue(submitted, "bodyStorageRaw")) return false;
    const body = fieldValue(submitted, "body");
    if (typeof body === "string") return fieldValue(result, "body") === body;
    const asset = fieldValue(result, "bodyAsset");
    return Boolean((asset?.downloadURL || asset?.url || (state.demo && asset instanceof Blob)) &&
      fieldValue(result, "contentFingerprint") === fieldValue(submitted, "contentFingerprint"));
  }

  async function submitNoteVersion(record, historyContext, options, isCurrent, operationContext) {
    if (!isCurrent()) throw new Error("The account changed before this edit could save.");
    if (options.checkRecovery) options.checkRecovery();
    const response = options.createOnly
      ? await createOnlyToDatabase(record)
      : await saveToDatabase(record, historyContext, operationContext);
    if (response?.errors?.length) throw response.errors[0];
    if (options.checkRecovery) options.checkRecovery();
    const records = Array.isArray(response?.records) ? response.records : [];
    const acknowledged = records.find(function (item) {
      return confirmsNoteVersion(item, record);
    });
    if (acknowledged) {
      const old = state.records.get(record.recordName);
      const location = r => isNativeModelRecord(r,"CapturedNote") ? state.folders.find(f=>f.uuid === fieldValue(r,"folderID"))?.path :
        parentPath(recordPath(r) || "");
      const path = location(acknowledged);
      const sameBase = old && old.recordChangeTag === record.recordChangeTag && location(old) === path;
      if (path && (sameBase || options.createOnly) && !ownedShareRecord(acknowledged)) {
        void rememberFilingRevision(record.recordName,sameBase && record.recordChangeTag,acknowledged.recordChangeTag,path,options.createOnly,state.accountSession);
      }
      return acknowledged;
    }

    // A write can reach iCloud without returning its saved record. Read it
    // once before treating an incomplete acknowledgement as a failure.
    if (isCurrent() && !options.checkRecovery) {
      const current = await fetchCurrentNoteRecord(record, historyContext || operationContext).catch(function () { return null; });
      if (isCurrent() && confirmsNoteVersion(current, record)) return current;
    }
    throw new Error("iCloud did not confirm this edit.");
  }

  async function saveRecord(record, body, options, historyContext, mergeAttempt, operationContext) {
    requireWritableNoteFormat(record);
    requireWritableNoteFormat(state.records.get(record.recordName));
    if (ownedShareRecord(record)) throw new Error("This note saves through iCloud collaboration.");
    const opts = Object.assign({}, options);
    opts.editedAt = opts.editedAt === undefined ? Date.now() : noteSync.editMillis(opts.editedAt);
    const attempt = Number(mergeAttempt) || 0;
    const context = historyContext || operationContext;
    const session = context ? context.session : state.accountSession;
    const isCurrent = function () {
      return historyContext ? historyContextCurrent(historyContext)
        : operationContext ? noteSelectionBatchContextCurrent(operationContext)
          : accountSessionCurrent(session);
    };
    if (!isCurrent()) throw new Error("The account or source collection changed before the note could be saved.");
    const next = cloneRecord(record);
    if (isNativeModelRecord(record, "CapturedNote")) {
      const now = new Date(opts.editedAt ?? Date.now());
      const draft = body && typeof body === "object" ? body : splitDocument(body);
      const title = String(draft.title || "Untitled");
      const noteBody = String(draft.body || "");
      setField(next, "text", noteBody);
      const currentDisplayTitle = String(fieldValue(record, "userTitle") || fieldValue(record, "generatedTitle") || firstLineTitle(fieldValue(record, "text")));
      if (title !== currentDisplayTitle) setField(next, "userTitle", title);
      if (Object.prototype.hasOwnProperty.call(opts, "userTitle")) setNullableField(next, "userTitle", opts.userTitle);
      setField(next, "modifiedAt", now);
      if (Object.prototype.hasOwnProperty.call(opts, "folderID")) setNullableField(next, "folderID", opts.folderID);
      if (historyContext) assertHistoryContext(historyContext);
      else if (operationContext && !isCurrent()) throw new Error("The account or source collection changed before the note could be saved.");
      let saved;
      try { saved = await submitNoteVersion(next, historyContext, opts, isCurrent, operationContext); }
      catch (error) {
        if (opts.checkRecovery || !isCurrent()) throw error;
        return retryConflictedNoteSave(record, body, opts, historyContext, attempt, error, operationContext);
      }
      if (!isCurrent()) return saved;
      state.records.set(saved.recordName, saved);
      if (state.saveFlightCount === 0) state.pendingRemoteRecords.delete(saved.recordName);
      rememberSyncBaseline(saved.recordName, documentForSaveBody(body, saved));
      syncDerivedCollections(saved.recordName);
      return saved;
    }
    const oldBodyFingerprint = String(fieldValue(record, "contentFingerprint") || "");
    const nextFingerprint = await fingerprint(body);
    const bodyChanged = oldBodyFingerprint !== nextFingerprint;
    const oldVersion = Number(fieldValue(record, "contentVersion") || 1);
    const now = new Date(opts.editedAt ?? Date.now());
    const split = splitDocument(body);
    const oldPath = recordPath(record);
    const nextPath = opts.relativePath || currentPathForTitle(split.title, record.recordName, oldPath);
    const isAsset = new TextEncoder().encode(body).length > 262144;

    setField(next, "relativePath", nextPath);
    setField(next, "modifiedAt", now);
    setField(next, "bodyStorageRaw", isAsset ? "asset" : "inline");
    setField(next, "contentFingerprint", nextFingerprint);
    setField(next, "lastModifiedDeviceID", state.deviceID);
    setField(next, "lastModifiedDeviceName", "Arbor Web");
    setField(next, "schemaEpoch", 1);
    if (bodyChanged) {
      setNullableField(next, "previousContentFingerprint", oldBodyFingerprint || null);
      setField(next, "contentVersion", oldVersion + 1);
      setNullableField(next, "previousContentVersion", oldVersion);
    }
    if (isAsset) {
      setField(next, "body", null);
      setField(next, "bodyAsset", new Blob([body], { type: "text/markdown;charset=utf-8" }));
    } else {
      setField(next, "body", body);
      setField(next, "bodyAsset", null);
    }

    if (historyContext) assertHistoryContext(historyContext);
    else if (operationContext && !isCurrent()) throw new Error("The account or source collection changed before the note could be saved.");
    let saved;
    try { saved = await submitNoteVersion(next, historyContext, opts, isCurrent, operationContext); }
    catch (error) {
      if (opts.checkRecovery || !isCurrent()) throw error;
      return retryConflictedNoteSave(record, body, opts, historyContext, attempt, error, operationContext);
    }
    if (!isCurrent()) return saved;
    state.records.set(saved.recordName, saved);
    if (state.saveFlightCount === 0) state.pendingRemoteRecords.delete(saved.recordName);
    rememberSyncBaseline(saved.recordName, documentForSaveBody(body, saved));
    syncDerivedCollections(saved.recordName);
    return saved;
  }

  function retryableEditFailure(error) {
    return launchLibrary.isNetworkSaveFailure(error) ||
      /did not confirm|has not confirmed|SERVICE_UNAVAILABLE|TRY_AGAIN_LATER|THROTTL|timed? ?out/i.test(
        [error?.message, error?.reason, error?.serverErrorCode].filter(Boolean).join(" "));
  }

  function scheduleEditRetry() {
    if (editRetryTimer !== undefined || browserOffline() || !state.database || !browserLibraryOwner()) return;
    editRetryTimer = window.setTimeout(() => {
      editRetryTimer = undefined;
      flushPendingEdits().catch(() => {});
    }, editRetryDelay);
    editRetryDelay = Math.min(editRetryDelay * 2, 30000);
  }

  async function replayRecoveredEdits(session) {
    const owner = browserLibraryOwner();
    if (!navigator.locks || !owner) return;
    const journal = readJournal();
    const countByNote = new Map();
    for (const edit of journal) countByNote.set(edit.recordName, (countByNote.get(edit.recordName) || 0) + 1);
    for (const edit of state.editQueue.slice()) {
      if (!accountSessionCurrent(session) || browserOffline()) return;
      if (!edit.revision || reviewOnlyEditVersions.has(edit.revision) || edit.writer === EDIT_WRITER ||
          !state.recoveredEditNames.has(edit.recordName) || countByNote.get(edit.recordName) !== 1 ||
          noteMetadata.isPermanentlyDeletedNote(state.records.get(edit.recordName)) ||
          (!edit.creation && (!edit.base?.recordChangeTag || !state.records.has(edit.recordName)))) continue;
      try {
        await navigator.locks.request(editWriterLock(edit.writer), { ifAvailable: true }, async lock => {
          if (lock && accountSessionCurrent(session) && !browserOffline()) {
            await syncRecoveredEdit(owner, edit, recoveredEditDocument(edit), true);
          }
        });
      } catch (_) {}
    }
  }

  async function flushPendingEdits() {
    if (browserOffline() || !state.database || (!state.demo && !state.nativeZoneExists) || !state.editQueue.length) return;
    const session = state.accountSession;
    if (state.pendingEditFlush?.session === session) return state.pendingEditFlush.promise;
    const flight = { session };
    state.pendingEditFlush = flight;
    flight.promise = sendPendingEdits(session).then(() => replayRecoveredEdits(session)).finally(function () {
      if (state.pendingEditFlush === flight) state.pendingEditFlush = null;
    });
    return flight.promise;
  }

  async function sendPendingEdits(session) {
    const pending = state.editQueue.slice();
    for (let index = 0; index < pending.length; index += 1) {
      if (!accountSessionCurrent(session) || browserOffline()) return;
      const edit = pending[index];
      if (pendingEditFor(edit.recordName)?.revision !== edit.revision || reviewOnlyEditVersions.has(edit.revision)) continue;
      if (!state.editsStartedHere.has(edit.recordName) || state.recoveredEditNames.has(edit.recordName)) continue;
      if (state.selectedRecordName === edit.recordName && state.dirty) {
        await flushSave().catch(() => {});
        continue;
      }
      if (state.noteSaveFlights.has(edit.recordName)) continue;
      const record = state.records.get(edit.recordName);
      if (!record) continue;
      const based = recordForPendingEdit(record, edit);
      if (!based) {
        if (state.selectedRecordName === edit.recordName) {
          showSaveProblem("This note changed in iCloud. Arbor kept your edits on this browser.", edit.recordName);
        }
        continue;
      }
      try {
        rememberPendingEditBaseline(edit);
        state.pendingEditFlush.recordName = edit.recordName;
        const recordSaved = await saveRecord(based, edit.body, { editedAt: edit.updatedAt, editRevision: edit.revision });
        if (!accountSessionCurrent(session)) return;
        await keepAcknowledgedNoteVersion(edit.recordName, edit.revision);
        if (!accountSessionCurrent(session)) return;
        const saved = state.syncBaselines.get(edit.recordName);
        const latest = pendingEditFor(edit.recordName);
        if (!latest || latest.revision !== edit.revision) {
          if (sameSyncDocument(saved, recoveredEditDocument(edit))) adoptSavedPendingBase(edit.recordName, recordSaved, saved);
          continue;
        }
        state.pendingNewNoteRecords.delete(edit.recordName);
        state.pendingNewNoteNavigation.delete(edit.recordName);
        dropPendingEdit(edit.recordName, edit);
        clearDraft(edit.recordName);
        if (saved) rememberRecordBody(edit.recordName, state.nativeSchema ? saved.body : saved.title + "\n\n" + saved.body, session);
        if (state.selectedRecordName === edit.recordName && !state.dirty) clearSaveProblem(edit.recordName);
      } catch (error) {
        if (!accountSessionCurrent(session)) return;
        if (retryableEditFailure(error) || browserOffline()) {
          scheduleEditRetry();
          if (state.selectedRecordName === edit.recordName) showSaveProblem(saveProblemMessage(error), edit.recordName);
          return;
        }
        if (error && error.arborPreservedDraft || isCloudKitRecordConflict(error)) {
          reviewOnlyEditVersions.add(edit.revision);
          showSaveProblem(saveProblemMessage(error), edit.recordName);
          continue;
        }
        showSaveProblem(saveProblemMessage(error), edit.recordName);
      } finally {
        if (state.pendingEditFlush?.session === session) {
          state.pendingEditFlush.recordName = null;
          if (state.selectedRecordName === edit.recordName && state.dirty && state.saveTimer === undefined &&
              pendingEditFor(edit.recordName)?.revision !== edit.revision) {
            state.saveTimer = window.setTimeout(() => flushSave().catch(() => {}), 350);
          }
        }
      }
    }
  }

  async function flushSave(operationContext) {
    window.clearTimeout(state.saveTimer);
    state.saveTimer = undefined;
    if (state.recoveredEditNames.has(state.selectedRecordName) ||
        (state.pendingEditFlush?.recordName && state.pendingEditFlush.recordName === state.selectedRecordName)) return;
    if (operationContext && !noteSelectionBatchContextCurrent(operationContext)) return state.savePromise.catch(function () {});
    if (browserOffline()) {
      const durable = persistCurrentDraft();
      if (!durable) showSaveProblem(LOCAL_EDIT_SAVE_FAILURE, state.selectedRecordName);
      else if (state.dirty || state.editQueue.length) showSaveProblem(OFFLINE_UNSAVED_MESSAGE, state.selectedRecordName);
      return state.savePromise.catch(function () {});
    }
    if (!state.dirty || !state.selectedRecord || !state.database) return state.savePromise.catch(function () {});
    const recordName = state.selectedRecordName;
    const recordSnapshot = state.selectedRecord;
    const queuedEdit = pendingEditFor(recordName);
    const basedRecord = recordForPendingEdit(state.records.get(recordName) || recordSnapshot, queuedEdit);
    if (!basedRecord) {
      showSaveProblem("This note changed in iCloud. Arbor kept your edits on this browser.", recordName);
      return state.savePromise.catch(function () {});
    }
    const isFirstSaveForNewNote = state.pendingNewNoteRecords.has(recordName);
    const session = state.accountSession;
    const parts = editorDraftParts();
    parts.editedAt = queuedEdit?.updatedAt ?? draftFor(recordName)?.updatedAt ?? Date.now();
    const generation = state.saveGeneration;
    const superseded = function () {
      return generation !== state.saveGeneration || (operationContext
        ? !noteSelectionBatchContextCurrent(operationContext)
        : !accountSessionCurrent(session));
    };
    state.dirty = false;
    const noteSaveFlights = state.noteSaveFlights;
    const flights = noteSaveFlights.get(recordName) || [];
    const previous = flights[flights.length - 1];
    if (previous?.generation === generation && !previous.started && !previous.operationContext && !operationContext) {
      // Keep the newest editor snapshot if the previous one has yet to start.
      previous.title = parts.title;
      previous.body = parts.body;
      previous.editedAt = parts.editedAt;
      previous.edit = queuedEdit;
      return state.savePromise;
    }
    parts.generation = generation;
    parts.edit = queuedEdit;
    parts.operationContext = operationContext;
    flights.push(parts);
    noteSaveFlights.set(recordName, flights);
    state.saveFlightCount += 1;
    state.savePromise = state.savePromise.catch(function () {}).then(async function () {
      try {
        if (generation !== state.saveGeneration) return;
        parts.started = true;
        let documentToSave = parts;
        let editedAtToSave = parts.editedAt;
        // An earlier write may have merged remote text while this edit was queued.
        let committedWinner = null;
        if (previous?.savedDocument && !sameSyncDocument(previous, previous.savedDocument)) {
          const rebased = noteSync.mergeDocument(previous, parts, previous.savedDocument);
          if (!rebased.conflict) {
            documentToSave = rebased.merged;
            editedAtToSave = Math.max(editedAtToSave, noteSync.editMillis(fieldValue(previous.savedRecord, "modifiedAt")) ?? 0);
          } else if (!noteSync.preferLocalEdit(parts.editedAt, fieldValue(previous.savedRecord, "modifiedAt"))) {
            committedWinner = previous.savedRecord;
            documentToSave = previous.savedDocument;
          }
        }
        const selectedNote = state.notes.find(function (note) { return note.recordName === recordName; });
        const nativeSchema = operationContext ? operationContext.nativeSchema : state.nativeSchema;
        if (nativeSchema && selectedNote) {
          if (operationContext) await ensureFullNativeRecordForBatch(selectedNote, operationContext);
          else await ensureFullNativeRecord(selectedNote);
        }
        if (superseded()) return;
        const pendingNow = pendingEditFor(recordName);
        const liveRecord = state.records.get(recordName) || recordSnapshot;
        // A save chained behind this one captured its tag before the previous
        // save finished. Once that save is stored, use its tag. The snapshot
        // from when this save was scheduled is only a fallback for a pending
        // edit that still names the pre-save revision.
        const latest = previous?.savedRecord || (pendingNow
          ? (recordForPendingEdit(liveRecord, pendingNow) || basedRecord)
          : (liveRecord || basedRecord));
        if (previous?.savedDocument) rememberSyncBaseline(recordName, previous.savedDocument);
        else rememberPendingEditBaseline(pendingNow);
        const body = saveBodyForDocument(documentToSave, latest);
        const submittedDocument = documentForSaveBody(body, latest);
        if (committedWinner) await discardConflictedNoteVersion(recordName, parts.edit?.revision);
        if (superseded()) return;
        const saved = committedWinner || await saveRecord(latest, body, {
          editedAt: editedAtToSave, editRevision: parts.edit?.revision
        }, null, undefined, operationContext);
        if (superseded()) return;
        if (!committedWinner) await keepAcknowledgedNoteVersion(recordName, parts.edit?.revision);
        if (superseded()) return;
        const savedDocument = state.syncBaselines.get(recordName) || submittedDocument;
        parts.savedRecord = saved;
        parts.savedDocument = savedDocument;
        const savedMarkdown = state.nativeSchema ? savedDocument.body : savedDocument.title + "\n\n" + savedDocument.body;
        rememberRecordBody(recordName, savedMarkdown, session);
        const active = state.selectedRecordName === recordName;
        const storedDraft = draftFor(recordName);
        const pendingEdit = pendingEditFor(recordName);
        let newerDraft = (storedDraft && !sameSyncDocument(storedDraft, parts)) ||
          (pendingEdit && (pendingEdit.revision !== parts.edit?.revision ||
            !sameSyncDocument(recoveredEditDocument(pendingEdit), parts)));
        const documentChanged = !sameSyncDocument(parts, savedDocument);
        if (!newerDraft || !documentChanged) adoptSavedPendingBase(recordName, saved, savedDocument);
        const queuedFollowUp = flights.length > 1;
        let newerEdit = active && state.dirty;
        if (active && !queuedFollowUp && !newerEdit && documentChanged) {
          replaceActiveEditorDocument(recordName, savedDocument);
        } else if (newerEdit && !queuedFollowUp && documentChanged) {
          const currentDocument = editorDraftParts();
          const combined = noteSync.mergeDocument(parts, currentDocument, savedDocument);
          const currentEditedAt = pendingEditFor(recordName)?.updatedAt ?? storedDraft?.updatedAt;
          const useLocal = !combined.conflict || noteSync.preferLocalEdit(currentEditedAt, fieldValue(saved, "modifiedAt"));
          if (useLocal) {
            const nextEditor = combined.conflict ? currentDocument : combined.merged;
            const nextEditedAt = combined.conflict ? currentEditedAt
              : Math.max(currentEditedAt ?? 0, noteSync.editMillis(fieldValue(saved, "modifiedAt")) ?? 0) || undefined;
            replaceActiveEditorDocument(recordName, nextEditor);
            state.dirty = true;
            state.bodyDirty = nextEditor.body !== savedDocument.body;
            state.editorHistoryBaseline = captureEditorHistorySnapshot({ editorBodyChanged: true });
            rememberSyncBaseline(recordName, savedDocument);
            writeDraft(recordName, nextEditor, nextEditedAt);
            adoptSavedPendingBase(recordName, saved, savedDocument);
            rememberPendingEdit(recordName, currentMarkdown(), nextEditedAt);
            window.clearTimeout(state.saveTimer);
            state.saveTimer = window.setTimeout(function () { flushSave().catch(function () {}); }, 350);
          } else {
            await discardConflictedNoteVersion(recordName, pendingEdit?.revision);
            if (superseded()) return;
            if (state.selectedRecordName === recordName && flights.length === 1 &&
                pendingEditFor(recordName)?.revision === pendingEdit?.revision &&
                sameSyncDocument(editorDraftParts(), currentDocument)) {
              replaceActiveEditorDocument(recordName, savedDocument);
              state.dirty = false;
              newerEdit = false;
              newerDraft = false;
            }
          }
        }
        if (isFirstSaveForNewNote && state.pendingNewNoteRecords.has(recordName)) {
          state.pendingNewNoteRecords.delete(recordName);
          const pendingNavigation = state.pendingNewNoteNavigation.get(recordName) || {};
          state.pendingNewNoteNavigation.delete(recordName);
          const firstContent = pendingNavigation.firstListLiteral || parts;
          const content = { title: normalizedTitle(firstContent.title), body: String(firstContent.body || ""), userTitle: normalizedTitle(firstContent.title) };
          if (pendingNavigation.firstListLiteral) content.listLiteral = pendingNavigation.firstListLiteral.listLiteral;
          recordUndoAction({
            ...(pendingNavigation.firstListLiteral ? { beforePendingEdits: true } : {}),
            kind: "created-record", target: recordName, label: "Create note",
            record: cloneRecord(saved), content: content,
            signature: creationSignature(saved, content),
            navigationBefore: pendingNavigation.navigationBefore || { note: null, folder: state.selectedFolder, archive: false },
            navigationAfter: { note: recordName, folder: state.selectedFolder, archive: false },
            updatedAt: Date.now()
          });
          if (newerEdit && !pendingNavigation.firstListLiteral) {
            const latestEditorState = captureEditorHistorySnapshot({ editorBodyChanged: true });
            const savedEditorState = Object.assign({}, latestEditorState || {}, {
              recordName: recordName, title: content.title, body: content.body
            });
            if (latestEditorState && !sameEditorContent(savedEditorState, latestEditorState)) {
              recordUndoAction({
                kind: "editor", target: recordName, label: "Edit note",
                groupKey: "editor:" + recordName,
                before: savedEditorState, after: latestEditorState, updatedAt: Date.now()
              });
            }
            if (latestEditorState) state.editorHistoryBaseline = latestEditorState;
          }
          scheduleLibraryCacheWrite();
        }
        if (!newerEdit && !newerDraft && !queuedFollowUp) {
          clearDraft(recordName);
          dropPendingEdit(recordName, pendingEdit);
        }
        if (state.selectedRecordName === recordName) {
          state.selectedRecord = saved;
          if (!newerEdit && !queuedFollowUp) state.bodyDirty = false;
          const updated = state.notes.find(function (note) { return note.recordName === recordName; });
          if (updated) {
            advanceSemanticRevision(updated);
            renderNoteDate(updated);
          }
          if (!state.dirty && !queuedFollowUp) {
            hideDraftBanner();
            state.draftBaseline = null;
            clearSaveProblem(recordName);
          }
          renderAll();
        }
      } catch (error) {
        if (superseded()) return;
        const newerEdit = state.selectedRecordName === recordName && state.dirty;
        const storedDraft = draftFor(recordName);
        if (!newerEdit && (!storedDraft || sameSyncDocument(storedDraft, parts))) persistDraftSnapshot(recordName, parts);
        if (state.selectedRecordName === recordName) state.dirty = true;
        if (error?.arborPreservedDraft || isCloudKitRecordConflict(error)) {
          const edit = pendingEditFor(recordName);
          if (edit?.revision) reviewOnlyEditVersions.add(edit.revision);
        } else if (retryableEditFailure(error)) scheduleEditRetry();
        showSaveProblem(storedJournalEdit(draftAccountKey(), pendingEditFor(recordName) || {}) || draftFor(recordName)
          ? saveProblemMessage(error) : LOCAL_EDIT_SAVE_FAILURE, recordName);
        throw error;
      } finally {
        flights.shift();
        if (!flights.length) noteSaveFlights.delete(recordName);
        state.saveFlightCount = Math.max(0, state.saveFlightCount - 1);
        if (noteVersionContext?.deferred.has(recordName)) queueNoteVersionSync(0);
        if (state.saveFlightCount === 0 && state.pendingRemoteRecords.has(recordName) && accountSessionCurrent(session)) {
          window.setTimeout(function () { refreshZoneRecords(session); }, 0);
        }
      }
    });
    try { await state.savePromise; } catch (_) {}
    return state.savePromise;
  }

  function makeNewNoteRecord(id, body, folderPath) {
    const now = new Date();
    const title = splitDocument(body).title;
    const path = (folderPath ? folderPath + "/" : "") + uniqueFilename(title, new Set());
    return {
      recordName: "Note-" + id,
      recordType: "ArborNote",
      fields: {
        noteUUID: field(id),
        relativePath: field(path),
        bodyStorageRaw: field("inline"),
        body: field(body),
        bodyAsset: field(null),
        contentFingerprint: field(""),
        previousContentFingerprint: field(null),
        contentVersion: field(1),
        previousContentVersion: field(null),
        createdAt: field(now),
        modifiedAt: field(now),
        archivedAt: field(null),
        isStarred: field(0),
        lastModifiedDeviceID: field(state.deviceID),
        lastModifiedDeviceName: field("Arbor Web"),
        schemaEpoch: field(1)
      }
    };
  }

  async function createPendingBlankNote() {
    if (usesRichComposition()) return openRichComposition(crypto.randomUUID(), state.selectedFolder, ++noteOpenRequest);
    const cachedOwner = state.paintedFromCache && browserLibraryOwner();
    if (!state.database && !cachedOwner) { showToast("Sign in with Apple before creating notes.", true); return; }
    if (!state.demo && !state.nativeZoneExists && !cachedOwner) { showToast("Arbor is still connecting to iCloud. Try again when the library has finished loading.", true); return; }
    const session = state.accountSession;
    const current = () => accountSessionCurrent(session) ||
      (session === state.accountSession && cachedOwner && browserLibraryOwner() === cachedOwner);
    const navigationBefore = navigationSnapshot();
    try {
      if (!(await prepareEditorNavigation()) || !current()) return;
      const id = crypto.randomUUID().toUpperCase();
      const recordName = state.nativeSchema ? "CD_CapturedNote_" + id : "Note-" + id;
      let record;
      if (state.nativeSchema) {
        const folder = state.folders.find(function (item) { return item.path === state.selectedFolder; });
        record = {
          recordName: recordName,
          recordType: "CD_CapturedNote",
          fields: {
            CD_entityName: field("CapturedNote"), CD_id: field(id), CD_text: field(""),
            CD_derivedAssociations: field(""), CD_userTitle: field("Untitled"),
            CD_createdAt: field(new Date()), CD_modifiedAt: field(new Date())
          }
        };
        if (folder) record.fields.CD_folderID = field(folder.uuid);
      } else {
        record = makeNewNoteRecord(id, "Untitled\n\n", state.selectedFolder);
      }
      state.records.set(recordName, record);
      state.pendingNewNoteRecords.add(recordName);
      state.pendingNewNoteNavigation.set(recordName, { navigationBefore: navigationBefore, historyRecorded: false });
      syncDerivedCollections(recordName);
      state.skipNextListTransition = true;
      const opened = await openNote(recordName, { tabIntent: "new", skipHistory: true });
      if (!opened || !current()) return;
      const body = $("note-body");
      if (!body) return;
      body.focus({ preventScroll: true });
      placeEditorCaretAtEnd(body);
    } catch (error) {
      showToast(readableError(error), true);
    }
  }

  function matchesSubmittedCapture(current, expected, draft) {
    if (!current || current.deleted || current.serverErrorCode || current.recordName !== expected.recordName ||
        current.recordType !== expected.recordType || noteUUID(current) !== draft.id) return false;
    const native = expected.recordType === "CD_CapturedNote";
    return (!native || fieldValue(current, "userTitle") === fieldValue(expected, "userTitle")) &&
      fieldValue(current, native ? "text" : "body") === fieldValue(expected, native ? "text" : "body");
  }

  async function findSubmittedCapture(record, draft, session) {
    // A timed-out create may already exist. Read that exact identity before issuing another write.
    const zoneID = state.nativeSchema ? state.nativeZoneID : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
    let response;
    try {
      response = assertResponse(await state.database.fetchRecords([record.recordName], { zoneID: zoneID }));
    } catch (error) {
      if ([error?.serverErrorCode, error?.code, error?.errorCode].includes("UNKNOWN_ITEM")) return null;
      throw error;
    }
    if (!accountSessionCurrent(session) || draft !== captureDraft) return null;
    const current = response?.records?.find(item => item.recordName === record.recordName);
    if (!current) throw new Error("Arbor couldn’t confirm whether this note was saved. Retry when connected.");
    if (!matchesSubmittedCapture(current, record, draft)) {
      throw new Error("The saved note differs from this capture. Copy your text before closing it and check the note in your library.");
    }
    return current;
  }

  async function createNote(initialBody, focusBody, initialTitle, importOptions) {
    const session = state.accountSession;
    const navigationBefore = navigationSnapshot();
    // Keep the existing individual-Markdown importer API while accepting validated
    // manifest metadata as an options object.
    const options = typeof importOptions === "string"
      ? { importFolder: importOptions }
      : (importOptions && typeof importOptions === "object" ? importOptions : {});
    const { draft, importFolder, importID, createdAt, modifiedAt, importTarget,
      sourceAccountID, sourceID, importFolderUUID } = options;
    const importing = typeof importFolder === "string";
    const folderPath = importFolder ?? draft?.folder ?? state.selectedFolder;
    try {
      if (draft && browserOffline()) throw new Error("You’re offline. Press Enter to retry after reconnecting.");
      if (!state.database) throw new Error("Sign in with Apple before creating notes.");
      if (!state.demo && !state.nativeZoneExists) throw new Error("Arbor is still connecting to iCloud. Try again when the library has finished loading.");
      if (importTarget && !manifestImportDestinationCurrent(importTarget)) {
        showToast("The selected import destination changed or no longer exists. Choose it again; nothing was imported.", true);
        return false;
      }
      await flushSave();
      if (!accountSessionCurrent(session)) return false;
      if (importTarget && !manifestImportDestinationCurrent(importTarget)) {
        showToast("The selected import destination changed or no longer exists. Choose it again; nothing was imported.", true);
        return false;
      }
      if (importing && folderPath && !state.folders.some(item => item.path === folderPath)) {
        showToast("The imported folder no longer exists. Nothing was written there.", true);
        return false;
      }
      const id = importID || (draft ? draft.id : crypto.randomUUID().toUpperCase());
      const requestedTitle = String(initialTitle || "").trim();
      const noteTitle = (importing ? requestedTitle.replace(/[\r\n]+/g, " ") : requestedTitle.slice(0, 180)) || "Untitled";
      const noteBody = String(initialBody || "");
      const legacyBody = noteTitle + "\n\n" + noteBody;
      let record;
      if (state.nativeSchema) {
        const folder = state.folders.find(function (item) { return item.path === folderPath; });
        record = {
          recordName: "CD_CapturedNote_" + id,
          recordType: "CD_CapturedNote",
          fields: {
            CD_entityName: field("CapturedNote"),
            CD_id: field(id),
            CD_text: field(noteBody),
            CD_derivedAssociations: field(""),
            CD_userTitle: field(noteTitle),
            CD_createdAt: field(createdAt ? new Date(createdAt) : new Date()),
            CD_modifiedAt: field(modifiedAt ? new Date(modifiedAt) : new Date())
          }
        };
        if (folder) record.fields.CD_folderID = field(folder.uuid);
      } else {
        record = makeNewNoteRecord(id, legacyBody, folderPath);
        if (importing) setField(record, "relativePath", currentPathForTitle(noteTitle, record.recordName, recordPath(record)));
        if (createdAt) setField(record, "createdAt", new Date(createdAt));
        if (modifiedAt) setField(record, "modifiedAt", new Date(modifiedAt));
        setField(record, "contentFingerprint", await fingerprint(legacyBody));
      }
      if (!accountSessionCurrent(session)) return false;
      if (importTarget && !manifestImportDestinationCurrent(importTarget)) {
        showToast("The selected import destination changed or no longer exists. Choose it again; nothing was imported.", true);
        return false;
      }
      if (importing && folderPath && !state.folders.some(item => item.path === folderPath)) {
        showToast("The imported folder no longer exists. Nothing was written there.", true);
        return false;
      }
      let saved;
      const createOnly = Boolean(importID || (importing && typeof state.database.newRecordsBatch === "function"));
      if (createOnly) {
        let response;
        try {
          response = assertResponse(await createOnlyToDatabase(record));
        } catch (error) {
          if (importID && cloudKitCode(error) === "EXISTS" && accountSessionCurrent(session)) {
            let existing = null;
            try { existing = await fetchCurrentRecordAfterCreateConflict(record.recordName); }
            catch { /* Keep the original create conflict if the confirming read also fails. */ }
            if (accountSessionCurrent(session) && sameImportedNoteIdentity(existing, record)) {
              // A prior request may have committed but lost its response. Adopt only
              // the fetched record; never write the source body over later user edits.
              state.records.set(existing.recordName, existing);
              syncDerivedCollections();
              renderAll();
              return { alreadyPresent: true };
            }
          }
          throw error;
        }
        if (!accountSessionCurrent(session)) return false;
        saved = Array.isArray(response?.records) ? response.records.find(item => item.recordName === record.recordName) : null;
        if (!saved || saved.recordType !== record.recordType || !recordFieldValuesMatch(record, saved)) {
          throw new Error(`CloudKit did not confirm the complete imported note “${noteTitle}”. The import stopped; check the library before retrying.`);
        }
      } else {
        saved = draft?.submitted ? await findSubmittedCapture(record, draft, session) : null;
        if (!accountSessionCurrent(session) || (draft && captureDraft !== draft)) return false;
        if (draft?.owner && browserLibraryOwner() !== draft.owner) { clearCapture(); return false; }
        if (!saved) {
          if (draft) {
            draft.submitted = true;
            // Persist the identity and ambiguous-write flag before the request can leave this tab.
            if (draft.claim && !persistCapture(draft)) throw new Error("Arbor couldn’t store the capture for a safe retry.");
          }
          const response = assertResponse(await saveToDatabase(record));
          if (!accountSessionCurrent(session) || (draft && captureDraft !== draft)) return false;
          if (draft?.owner && browserLibraryOwner() !== draft.owner) { clearCapture(); return false; }
          saved = response?.records?.find(item => item.recordName === record.recordName);
          if (draft && !matchesSubmittedCapture(saved, record, draft)) {
            saved = await findSubmittedCapture(record, draft, session);
            if (!accountSessionCurrent(session) || captureDraft !== draft) return false;
            if (draft.owner && browserLibraryOwner() !== draft.owner) { clearCapture(); return false; }
            if (!saved) throw new Error("Arbor couldn’t confirm whether this note was saved. Press Enter to check again.");
          }
          saved = saved || record;
        }
        if (draft) clearCapture();
      }
      state.records.set(saved.recordName, saved);
      syncDerivedCollections();
      const content = { title: noteTitle, body: noteBody, userTitle: noteTitle };
      recordUndoAction({
        kind: "created-record", target: saved.recordName, label: "Create note",
        record: cloneRecord(saved), content: content,
        signature: creationSignature(saved, content),
        navigationBefore: navigationBefore,
        navigationAfter: { note: saved.recordName, folder: folderPath, archive: false },
        updatedAt: Date.now()
      });
      state.skipNextListTransition = true;
      renderAll();
      if (importing) {
        if (createOnly && folderPath === "" && saved.recordChangeTag && !state.demo) {
          options.createdIds?.push(saved.recordName);
          const { rememberNewImport } = await import("./filing-eligibility.mjs");
          if (accountSessionCurrent(session)) rememberNewImport(localStorage, {
            accountId: draftAccountKey(), noteId: saved.recordName, revision: saved.recordChangeTag,
            folder: folderPath, created: true
          });
        }
        if (importID) {
          return {
            created: true,
            recordName: saved.recordName,
            title: noteTitle,
            sourceAccountID: String(sourceAccountID || ""),
            sourceID: String(sourceID || ""),
            folderPath: folderPath || "",
            folderUUID: String(importFolderUUID || "")
          };
        }
        return true;
      }
      const opened = await openNote(saved.recordName, { tabIntent: "new" });
      if (!opened) return false;
      if (!accountSessionCurrent(session)) return false;
      if (focusBody) {
        const body = $("note-body"); body.focus();
        placeEditorCaretAtEnd(body);
      } else {
        $("note-title").focus(); $("note-title").select();
      }
      return true;
    } catch (error) {
      if (draft || importID) throw error;
      showToast(readableError(error), true);
      return false;
    }
  }

  async function importRichMarkdown(file, source, target) {
    // The filename supplies the title. Only use an authored heading as that
    // title when it matches exactly and exporting reproduces the input bytes.
    const title = file.name.replace(/\.(md|markdown)$/i, "");
    if (!usesRichComposition() || state.demo || !source.startsWith("# " + title + "\n")) return null;
    const [{ importLegacyBody }, { portableMarkdown }, privateNotes] = await Promise.all([
      import("./rich-document/import-markdown.mjs"), import("./rich-document/writer.mjs"), import("./private-rich-notes.mjs")
    ]);
    const bytes = importLegacyBody(new TextEncoder().encode(source));
    if (!bytes || portableMarkdown(bytes).markdown !== source) return null;
    const library = await prepareRichLibrary(), store = await privateNotes.openPrivateRichNotes();
    if (!library?.current() || !manifestImportDestinationCurrent(target)) throw new Error("The selected import destination changed.");
    const owner = browserLibraryOwner();
    const hash = await fingerprint(JSON.stringify([target.folder,file.name,source]));
    const key = "arbor.web.rich-import.v1." + encodeURIComponent(owner) + "." + hash;
    if (!manifestImportDestinationCurrent(target) || browserLibraryOwner() !== owner) throw Error("The import account changed.");
    const id = localStorage.getItem(key) || crypto.randomUUID();
    localStorage.setItem(key,id);
    const saved = await store.create(id,bytes,target.folder);
    if (saved.createdHere && saved.folder !== target.folder) throw Error("iCloud returned a different import destination.");
    const name = "rich-note-" + id;
    if (!accountSessionCurrent(target.session)) return { name };
    const { rememberNewImport } = await import("./filing-eligibility.mjs");
    if (!accountSessionCurrent(target.session)) return { name };
    const receipt = { accountId:browserLibraryOwner(), noteId:name, revision:saved.revision, folder:target.folder, created:saved.createdHere === true };
    rememberNewImport(localStorage, receipt);
    if (receipt.created && target.folder) void rememberFilingRevision(name,null,saved.revision,target.folder,true,target.session);
    if (localStorage.getItem(key) === id) localStorage.removeItem(key);
    try { await library.discover(true); } catch { /* The create is already acknowledged. */ }
    return { name, adopted:!receipt.created, eligible:receipt.created && !receipt.folder };
  }

  async function importMarkdownFiles(files, target, report = showToast) {
    if (!files.length || !target || !accountSessionCurrent(target.session)) return;
    const session = target.session;
    const destination = target.folder;
    const button = $("import-markdown");
    if (button.disabled) return;
    button.disabled = true;
    let imported = 0, alreadyPresent = 0;
    const createdIds = [];
    try {
      for (const file of files) {
        if (!/\.(md|markdown)$/i.test(file.name)) throw new Error("Choose .md or .markdown files.");
        const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
        const body = decoder.decode(await file.arrayBuffer());
        if (!accountSessionCurrent(session)) return;
        const rich = await importRichMarkdown(file, body, target);
        if (rich?.eligible) createdIds.push(rich.name);
        if (!rich && !await createNote(body, false, file.name.replace(/\.(md|markdown)$/i, ""), { importFolder: destination, createdIds })) {
          if (!accountSessionCurrent(session)) return;
          throw new Error($("toast").textContent || "The note could not be created.");
        }
        if (rich?.adopted) alreadyPresent++;
        else imported++;
      }
      if (accountSessionCurrent(session)) report("Imported " + imported + (imported === 1 ? " note." : " notes.") +
        (alreadyPresent ? " " + alreadyPresent + " already saved." : ""));
    } catch (error) {
      if (accountSessionCurrent(session)) report("Imported " + imported + " of " + files.length + ". Could not import " + files[imported + alreadyPresent].name + ": " + readableError(error), true);
    } finally {
      button.disabled = false;
    }
    fileNewImports(createdIds, target);
    return imported;
  }

  async function manifestImportFolderPlan(notes, destination, adapter) {
    const accountNames = new Map();
    for (const note of notes) {
      if (!accountNames.has(note.sourceAccountID)) accountNames.set(note.sourceAccountID, note.sourceAccountName || "Account");
    }
    const sameNameAccounts = new Map();
    for (const [accountID, name] of accountNames) {
      const key = cleanFolderName(name).toLocaleLowerCase();
      sameNameAccounts.set(key, (sameNameAccounts.get(key) || 0) + 1);
    }

    const pathFolderIDs = new Map();
    for (const note of notes) {
      if (!note.sourceFolderID || !note.folderPath.length) continue;
      const pathKey = `${note.sourceAccountID}\u0000${note.folderPath.join("\u0000")}`;
      if (!pathFolderIDs.has(pathKey)) pathFolderIDs.set(pathKey, new Set());
      pathFolderIDs.get(pathKey).add(note.sourceFolderID);
    }

    const nodes = new Map();
    function addNode(node) {
      if (!nodes.has(node.key)) nodes.set(node.key, node);
      return nodes.get(node.key);
    }
    for (const [accountID, sourceName] of accountNames) {
      const duplicateName = sameNameAccounts.get(cleanFolderName(sourceName).toLocaleLowerCase()) > 1;
      const suffix = duplicateName ? ` (${accountID.slice(-6)})` : "";
      const key = `account:${accountID}`;
      addNode({ key, parentKey: destination ? `destination:${destination}` : "", rawName: cleanFolderName(sourceName) + suffix, sourceName, depth: 1, sourceKey: accountID });
    }
    const noteFolderKeys = new Map();
    for (const note of notes) {
      let parentKey = `account:${note.sourceAccountID}`;
      let path = [];
      for (let index = 0; index < note.folderPath.length; index++) {
        const name = cleanFolderName(note.folderPath[index]);
        if (!name) throw new Error(`Unsupported empty folder name in ${note.outputPath}.`);
        path = path.concat(note.folderPath[index]);
        const pathKey = `${note.sourceAccountID}\u0000${path.join("\u0000")}`;
        const ids = pathFolderIDs.get(pathKey);
        const folderID = index === note.folderPath.length - 1 && note.sourceFolderID ? note.sourceFolderID : (ids && ids.size === 1 ? Array.from(ids)[0] : "");
        const key = folderID
          ? `folder:${note.sourceAccountID}:${folderID}`
          : `path:${note.sourceAccountID}:${path.join("\u0000")}`;
        const distinctIDs = ids && ids.size > 1 ? Array.from(ids).sort() : [];
        const distinctSuffix = distinctIDs.length ? ` (${String(folderID || "folder").slice(-6)})` : "";
        addNode({ key, parentKey, rawName: name + distinctSuffix, sourceName: note.folderPath[index], depth: index + 2, sourceKey: note.sourceAccountID, sourceFolderID: folderID });
        parentKey = key;
      }
      noteFolderKeys.set(`${note.sourceAccountID}\u0000${note.sourceID}`, parentKey);
    }

    const nodesByDepth = Array.from(nodes.values()).sort((a, b) => a.depth - b.depth || a.key.localeCompare(b.key));
    const allPlans = [];
    const pathsByKey = new Map();
    const folderIDsByKey = new Map();
    const plannedSiblingPaths = new Set();
    const incomingByParentName = new Map();
    for (const node of nodesByDepth) {
      const groupKey = `${node.parentKey}\u0000${node.rawName.toLocaleLowerCase()}`;
      if (!incomingByParentName.has(groupKey)) incomingByParentName.set(groupKey, []);
      incomingByParentName.get(groupKey).push(node);
    }
    for (const node of nodesByDepth) {
      const uuid = await adapter.stableImportUUID("folder", node.key);
      const recordName = state.nativeSchema ? "CD_NoteFolder_" + uuid : "Folder-" + uuid;
      const existingFolder = state.folders.find(folder => folder.uuid === uuid);
      const parentPath = node.parentKey.startsWith("destination:") ? node.parentKey.slice("destination:".length) : (pathsByKey.get(node.parentKey) || "");
      let name = existingFolder?.path.split("/").pop() || cleanFolderName(node.rawName) || "Imported";
      const siblings = incomingByParentName.get(`${node.parentKey}\u0000${node.rawName.toLocaleLowerCase()}`) || [];
      let path = existingFolder?.path || (parentPath ? parentPath + "/" + name : name);
      const pathIsTaken = candidate => {
        const candidatePath = parentPath ? parentPath + "/" + candidate : candidate;
        const normalizedPath = candidatePath.toLocaleLowerCase();
        return state.folders.some(folder => folder.path.toLocaleLowerCase() === normalizedPath) || plannedSiblingPaths.has(normalizedPath);
      };
      if (!existingFolder && (siblings.length > 1 || pathIsTaken(name))) {
        name = adapter.uniqueSafeFolderComponent(node.rawName, uuid, pathIsTaken);
        path = parentPath ? parentPath + "/" + name : name;
      }
      if (!existingFolder && pathIsTaken(name)) throw new Error("Could not reserve a unique safe folder name. The import stopped before creating this folder.");
      pathsByKey.set(node.key, path);
      folderIDsByKey.set(node.key, uuid);
      plannedSiblingPaths.add(path.toLocaleLowerCase());
      allPlans.push({
        key: node.key, parentKey: node.parentKey, uuid, recordName, name: path.split("/").pop(), path,
        existing: Boolean(existingFolder), sourceName: node.sourceName || "",
        normalizedName: Boolean(node.sourceName && cleanFolderName(node.sourceName) !== node.sourceName)
      });
    }
    return {
      folders: allPlans,
      notes: notes.map(note => ({ ...note, folderPath: pathsByKey.get(noteFolderKeys.get(`${note.sourceAccountID}\u0000${note.sourceID}`)) || destination || "", folderUUID: folderIDsByKey.get(noteFolderKeys.get(`${note.sourceAccountID}\u0000${note.sourceID}`)) || "" }))
    };
  }

  function notesExporterFolderRecord(plan, parentUUID, now = new Date()) {
    if (state.nativeSchema) {
      const record = {
        recordChangeTag: null,
        recordName: plan.recordName,
        recordType: "CD_NoteFolder",
        fields: { CD_entityName: field("NoteFolder"), CD_id: field(plan.uuid), CD_name: field(plan.name), CD_createdAt: field(now) }
      };
      if (parentUUID) record.fields.CD_parentID = field(parentUUID);
      return record;
    }
    return {
      recordChangeTag: null,
      recordName: plan.recordName,
      recordType: "ArborFolder",
      fields: {
        folderUUID: field(plan.uuid), relativePath: field(plan.path), createdAt: field(now), modifiedAt: field(now),
        lastModifiedDeviceID: field(state.deviceID), lastModifiedDeviceName: field("Arbor Web"), schemaEpoch: field(1)
      }
    };
  }

  function manifestImportDestinationCurrent(target) {
    if (!target || !accountSessionCurrent(target.session) || state.showingArchive || state.selectedFolder !== target.folder) return false;
    return !target.folder || state.folders.some(folder => folder.path === target.folder);
  }

  async function importNotesExporterFolder(files, target, report = showToast) {
    if (!files.length || !target) return { status: "empty", newlyCreated: [] };
    if (!manifestImportDestinationCurrent(target)) {
      if (accountSessionCurrent(target.session)) report("The selected import destination changed or no longer exists. Choose it again; nothing was imported.", true);
      return { status: "stale", newlyCreated: [] };
    }
    const button = $("import-notes-exporter");
    if (button.disabled) return { status: "busy", newlyCreated: [] };
    button.disabled = true;
    let createdFolders = 0;
    let imported = 0;
    const newlyCreated = [];
    try {
      const manifestFile = files.find(file => (file.webkitRelativePath || file.name).split("/").pop() === "manifest.json");
      if (!manifestFile) throw new Error("Choose an export folder containing manifest.json at its root.");
      const manifestRelative = manifestFile.webkitRelativePath || manifestFile.name;
      const manifestSegments = manifestRelative.split("/");
      if (manifestSegments.length > 2 || manifestSegments.at(-1) !== "manifest.json") {
        throw new Error("Choose an export folder containing manifest.json at its root.");
      }
      const rootPrefix = manifestSegments.length === 2 ? manifestSegments[0] + "/" : "";
      const manifestBytes = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await manifestFile.arrayBuffer());
      let manifest;
      try { manifest = JSON.parse(manifestBytes); }
      catch { throw new Error("manifest.json is not valid JSON."); }
      const markdownPaths = new Set(Array.isArray(manifest?.notes)
        ? manifest.notes.map(note => note?.outputs?.md?.path).filter(path => typeof path === "string")
        : []);
      const entries = files
        .filter(file => file !== manifestFile)
        .map(file => {
          const filePath = file.webkitRelativePath || file.name;
          const relativePath = filePath.startsWith(rootPrefix) ? filePath.slice(rootPrefix.length) : "";
          return { path: relativePath, bytes: markdownPaths.has(relativePath) ? file.arrayBuffer() : null };
        });
      const materialized = await Promise.all(entries.map(async entry => ({ path: entry.path, bytes: entry.bytes ? await entry.bytes : null })));
      const adapter = await import("./notes-exporter-manifest.mjs?v=arb-20-manifest-filters-date-20261127-a");
      const prepared = await adapter.prepareNotesExporterImport(manifest, materialized);
      if (!prepared.notes.length) throw new Error("No current Markdown outputs passed manifest validation. " + prepared.skipped.map(item => item.reason).slice(0, 3).join("; "));
      if (!manifestImportDestinationCurrent(target)) throw new Error("The selected import destination changed or no longer exists. Choose it again; nothing was imported.");

      const recordsByID = new Map(state.records);
      const pendingNotes = [];
      let alreadyImported = 0;
      for (const note of prepared.notes) {
        const importID = await adapter.stableImportUUID("note", note.sourceAccountID + "\u0000" + note.sourceID);
        const recordName = state.nativeSchema ? "CD_CapturedNote_" + importID : "Note-" + importID;
        if (recordsByID.has(recordName)) { alreadyImported++; continue; }
        pendingNotes.push({ ...note, importID, recordName });
      }
      const folderPlan = await manifestImportFolderPlan(pendingNotes, target.folder, adapter);
      if (!manifestImportDestinationCurrent(target)) throw new Error("The selected import destination changed or no longer exists. Choose it again; nothing was imported.");
      const metadataWarnings = prepared.notes.reduce((count, note) => count + note.unsupportedMetadata.length, 0);
      const invalidDateFields = prepared.notes.reduce((count, note) => count + note.dateWarnings.length, 0);
      const collisionNames = folderPlan.folders.filter(folder => !folder.existing && / \([A-F0-9]{6}(?:-\d+)?\)$/i.test(folder.name));
      const normalizedFolders = folderPlan.folders.filter(folder => folder.normalizedName);
      const skippedPreview = prepared.skipped.slice(0, 12).map(item => `• ${item.id}: ${item.reason}`);
      const metadataPreview = Array.from(new Set(prepared.notes.flatMap(note => note.unsupportedMetadata))).sort();
      const possibleExistingMatches = pendingNotes.filter(note => state.notes.some(existing => existing.title.toLocaleLowerCase() === note.title.toLocaleLowerCase())).length;
      const filterPreview = [
        ...(prepared.filters.length ? [
          "Exporter filters applied (this is a scoped snapshot, not the whole library):",
          ...prepared.filters.map(item => `• ${item.label}: ${item.value}`)
        ] : []),
        ...(prepared.filtersUnrecognized ? ["Additional or unsupported exporter filter criteria are present; review the source scope before importing."] : []),
        ...(!prepared.filters.length && !prepared.filtersUnrecognized ? ["No exporter filters are recorded in this manifest."] : [])
      ];
      const preview = [
        `Manifest status: ${prepared.status}${prepared.mode ? ` (${prepared.mode})` : ""}`,
        ...filterPreview,
        `Verified current notes: ${prepared.notes.length}`,
        `New Arbor notes: ${pendingNotes.length}`,
        `Already imported source identities: ${alreadyImported}`,
        `Skipped or stale entries: ${prepared.skipped.length}`,
        `Folders to create: ${folderPlan.folders.filter(folder => !folder.existing).length}`,
        `Name collisions requiring separate folders: ${collisionNames.length}`,
        ...(collisionNames.length ? ["Separate folder paths:", ...collisionNames.slice(0, 12).map(folder => `• ${folder.path}`)] : []),
        `Folder names requiring Arbor-safe normalization: ${normalizedFolders.length}`,
        ...(normalizedFolders.length ? ["Normalized folder paths:", ...normalizedFolders.slice(0, 12).map(folder => `• ${folder.sourceName} → ${folder.path}`)] : []),
        `Existing title matches (review only; title matching will not deduplicate): ${possibleExistingMatches}`,
        `Source date fields using current-time fallback: ${invalidDateFields}`,
        `Notes with unmapped metadata or attachments: ${metadataWarnings}`,
        ...(metadataPreview.length ? [`Unmapped fields: ${metadataPreview.join(", ")}`] : []),
        ...(skippedPreview.length ? ["Skipped entry details:", ...skippedPreview] : []),
        ...prepared.warnings
      ].join("\n");
      if (!window.confirm("Review notes-exporter import\n\n" + preview + "\n\nArbor will not overwrite existing notes or apply manifest deletions.")) {
        return { status: "cancelled", newlyCreated: [] };
      }
      if (!manifestImportDestinationCurrent(target)) throw new Error("The selected import destination changed or no longer exists. Choose it again; nothing was imported.");

      for (const folder of folderPlan.folders) {
        if (!manifestImportDestinationCurrent(target)) throw new Error(`The import destination changed. Import stopped after ${createdFolders} folder(s) and ${imported} note(s).`);
        if (folder.existing || state.records.has(folder.recordName)) continue;
        const destinationParent = folder.parentKey.startsWith("destination:")
          ? state.folders.find(item => item.path === folder.parentKey.slice("destination:".length))?.uuid
          : "";
        const parentUUID = destinationParent || (folder.parentKey ? folderPlan.folders.find(item => item.key === folder.parentKey)?.uuid : "");
        const record = notesExporterFolderRecord(folder, parentUUID);
        let response;
        try {
          response = assertResponse(await createOnlyToDatabase(record));
        } catch (error) {
          if (cloudKitCode(error) === "EXISTS" && manifestImportDestinationCurrent(target)) {
            let existing = null;
            try { existing = await fetchCurrentRecordAfterCreateConflict(folder.recordName); }
            catch { /* Preserve the original create conflict if confirmation fails. */ }
            if (manifestImportDestinationCurrent(target) && sameImportedFolderIdentity(existing, folder, parentUUID)) {
              // A previous create may have reached iCloud without an acknowledgement.
              // Reuse the current folder identity and leave any mismatch untouched.
              state.records.set(existing.recordName, existing);
              syncDerivedCollections();
              continue;
            }
          }
          throw error;
        }
        if (!manifestImportDestinationCurrent(target)) throw new Error(`The import destination changed. Import stopped after ${createdFolders} folder(s) and ${imported} note(s).`);
        const saved = response?.records?.find(item => item.recordName === folder.recordName);
        if (!saved || !sameImportedFolderIdentity(saved, folder, parentUUID) || !recordFieldValuesMatch(record, saved)) {
          throw new Error(`Arbor did not confirm folder ${folder.name}. ${imported} notes were imported before the interruption.`);
        }
        state.records.set(saved.recordName, saved);
        syncDerivedCollections();
        createdFolders++;
      }
      for (const note of folderPlan.notes) {
        if (!manifestImportDestinationCurrent(target)) throw new Error(`The import destination changed. Import stopped after ${createdFolders} folder(s) and ${imported} note(s).`);
        if (state.records.has(note.recordName)) { alreadyImported++; continue; }
        const createdAt = note.createdAt ? new Date(note.createdAt) : null;
        const modifiedAt = note.modifiedAt ? new Date(note.modifiedAt) : null;
        const created = await createNote(note.markdown, false, note.title, {
          importFolder: note.folderPath,
          importID: note.importID,
          importTarget: target,
          createdAt,
          modifiedAt,
          sourceAccountID: note.sourceAccountID,
          sourceID: note.sourceID,
          importFolderUUID: note.folderUUID
        });
        if (!created) throw new Error(`Could not save ${note.title}. ${imported} notes were imported before the interruption.`);
        if (created.alreadyPresent) alreadyImported++;
        else {
          if (created.created !== true || !created.recordName || !created.sourceAccountID || !created.sourceID) {
            throw new Error(`Arbor could not confirm the new record identity for ${note.title}. The import stopped safely.`);
          }
          newlyCreated.push(created);
          imported++;
        }
      }
      if (!manifestImportDestinationCurrent(target)) throw new Error(`The import destination changed. Import stopped after ${createdFolders} folder(s) and ${imported} note(s).`);
      syncDerivedCollections();
      renderAll();
      report(`Imported ${imported} notes from manifest v1. ${alreadyImported} were already present. ${createdFolders} folders created.`);
      return { status: "complete", newlyCreated: newlyCreated.slice() };
    } catch (error) {
      if (accountSessionCurrent(target.session)) {
        report(`Manifest import stopped safely after saving ${imported} note(s) and ${createdFolders} folder(s): ` + readableError(error), true);
      }
      return {
        status: manifestImportDestinationCurrent(target) ? "partial" : "stale",
        newlyCreated: manifestImportDestinationCurrent(target) ? newlyCreated.slice() : []
      };
    } finally {
      button.disabled = false;
    }
  }

  function publishManifestNewNotes(result, target) {
    if (result?.newlyCreated?.length && manifestImportDestinationCurrent(target)) {
      if (result.status === "complete") fileNewImports(result.newlyCreated.filter(row => row.folderPath === "").map(row => row.recordName), target);
      document.dispatchEvent(new CustomEvent("arbor:manifest-notes-created", { detail: result.newlyCreated }));
    }
  }

  function exportStem(title) {
    const stem = cleanFilenameStem(title).replace(/[<>:"|?*]/g, "-").replace(/[. ]+$/, "") || "Untitled";
    return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? "_" + stem : stem;
  }

  async function exportMarkdownNotes(notes, folder) {
    if (!notes.length) { showToast("This folder has no notes to export."); return; }
    const session = state.accountSession;
    try {
      const files = await import("./markdown-export.mjs?v=arb-20-zip-paths-20261126-a");
      const entries = [];
      for (const note of notes) {
        if (!accountSessionCurrent(session)) return;
        const editing = note.recordName === state.selectedRecordName;
        const title = editing && state.dirty ? $("note-title").value : note.title;
        let text;
        if (editing && state.bodyDirty) text = currentEditorBodyMarkdown();
        else if (isNativeModelRecord(note.record, "CapturedNote")) text = await ensureNativeTextBody(note);
        else {
          // An earlier opened-body cache can outlive a completed inline save.
          // Download the record's exact bytes, including imported line endings.
          const record = state.records.get(note.recordName) || note.record;
          const inline = fieldValue(record, "body");
          let source;
          if (fieldValue(record, "bodyStorageRaw") === "asset" && fieldValue(record, "bodyAsset")) {
            source = await loadAssetBody(record);
          } else if (typeof inline === "string") {
            source = inline;
          } else {
            source = await ensureWebTextBody(note);
          }
          text = files.webFileBody(source);
        }
        if (!accountSessionCurrent(session)) return;
        entries.push({ folder: folder ? note.folderPath.slice(folder.length + 1) : "", title, text });
      }
      if (folder) {
        const name = files.downloadName(exportStem(folder.split("/").pop()), ".zip");
        files.downloadFile(name, files.markdownArchive(entries, exportStem));
      } else {
        const name = files.downloadName(exportStem(entries[0].title), ".md");
        files.downloadFile(name, new Blob([entries[0].text], { type: "text/markdown;charset=utf-8" }));
      }
    } catch (error) {
      if (accountSessionCurrent(session)) showToast("Markdown export failed: " + readableError(error), true);
    }
  }

  function cleanFolderName(name) {
    const cleaned = String(name || "").replace(/[\/:\\\u0000-\u001f\u007f]/g, " ").split(/\s+/).filter(Boolean).join(" ").replace(/^\.+/, "").trim();
    return truncatePathComponent(cleaned, 255, 120).trimEnd();
  }

  function uniqueFolderName(name, taken) {
    let candidate = truncatePathComponent(name, 255);
    for (let index = 2; taken.has(candidate.toLocaleLowerCase()); index++) {
      const suffix = " -" + index;
      candidate = truncatePathComponent(name, 255 - suffix.length).trimEnd() + suffix;
    }
    return candidate;
  }

  function requestFolderName(parent, options = {}) {
    const { currentName = "", selectedCount = 0 } = options;
    const renaming = currentName !== "";
    const dialog = $("folder-create-dialog");
    if (dialog.open) return Promise.resolve(null);
    const form = $("folder-create-form");
    const input = $("folder-create-name");
    const error = $("folder-create-error");
    const cancelButton = $("folder-create-cancel");
    const invoker = document.activeElement?.closest(".folder-row");
    const fromKeyboard = invoker && !invoker.classList.contains("is-pointer-focus");

    function clearError() {
      input.removeAttribute("aria-invalid");
      error.textContent = "";
    }

    input.value = currentName;
    $("folder-create-title").textContent = renaming ? "Rename Folder" : "New Folder";
    $("folder-create-submit").textContent = renaming ? "Rename Folder" : "Create Folder";
    clearError();
    $("folder-create-parent").textContent = parent ? parent.split("/").join(" / ") : "Top level";
    $("folder-create-selection").textContent = selectedCount
      ? " · Move " + selectedCount + " selected " + (selectedCount === 1 ? "note" : "notes") : "";

    return new Promise(function (resolve) {
      // Close events are queued. Settle this request before a new dialog can open.
      function finish(name) {
        form.removeEventListener("submit", submit);
        input.removeEventListener("input", clearError);
        dialog.removeEventListener("cancel", cancel);
        cancelButton.removeEventListener("click", cancel);
        cancelFolderNameRequest = null;
        dialog.close();
        focusFolderRow(invoker, fromKeyboard);
        resolve(name);
      }
      function cancel(event) {
        event?.preventDefault();
        finish(null);
      }
      function submit(event) {
        event.preventDefault();
        const name = cleanFolderName(input.value);
        if (name) {
          finish(name);
          return;
        }
        input.setAttribute("aria-invalid", "true");
        error.textContent = "Enter a folder name.";
        input.focus();
      }
      cancelFolderNameRequest = cancel;
      form.addEventListener("submit", submit);
      input.addEventListener("input", clearError);
      dialog.addEventListener("cancel", cancel);
      cancelButton.addEventListener("click", cancel);
      dialog.showModal();
      if (renaming) input.select();
    });
  }

  async function createFolder(parentOverride, options) {
    const settings = options || {};
    const operationContext = settings.operationContext || null;
    const database = operationContext ? operationContext.database : state.database;
    const nativeSchema = operationContext ? operationContext.nativeSchema : state.nativeSchema;
    const session = operationContext ? operationContext.session : state.accountSession;
    const isCurrent = function () {
      return operationContext ? noteSelectionBatchContextCurrent(operationContext) : accountSessionCurrent(session);
    };
    function result(path, error, canceled) {
      return settings.details ? { path: path || null, error: error || "", canceled: Boolean(canceled) } : (path || null);
    }
    if (!database || operationContext && !isCurrent()) {
      const error = "Sign in with Apple before creating folders.";
      if (!settings.silent) showToast(error, true);
      return result(null, error);
    }
    if (!state.demo && !state.nativeZoneExists) {
      const error = "Arbor is still connecting to iCloud. Try again when the library has finished loading.";
      if (!settings.silent) showToast(error, true);
      return result(null, error);
    }
    const navigationBefore = navigationSnapshot();
    const parent = typeof parentOverride === "string" ? parentOverride : state.selectedFolder;
    const originalParent = state.folders.find(function (folder) { return folder.path === parent; });
    const label = await requestFolderName(parent, { selectedCount: operationContext?.selection.selectedIds.length });
    if (label === null) return result(null, "", true);
    if (!isCurrent()) return result(null, "The account or source collection changed before the folder could be saved.");
    const parentFolder = state.folders.find(function (folder) { return folder.path === parent; });
    if (parent && (!parentFolder || (originalParent && originalParent.uuid !== parentFolder.uuid))) {
      const error = "The destination folder is no longer available.";
      if (!settings.silent) showToast(error, true);
      return result(null, error);
    }
    const taken = new Set(state.folders.filter(function (folder) { return parentPath(folder.path) === parent; }).map(function (folder) { return folder.path.split("/").pop().toLocaleLowerCase(); }));
    const name = uniqueFolderName(label, taken);
    const path = parent ? parent + "/" + name : name;
    const uuid = crypto.randomUUID().toUpperCase();
    const now = new Date();
    const record = nativeSchema ? {
      recordName: "CD_NoteFolder_" + uuid,
      recordType: "CD_NoteFolder",
      fields: {
        CD_entityName: field("NoteFolder"),
        CD_id: field(uuid),
        CD_name: field(name),
        CD_createdAt: field(now)
      }
    } : {
      recordName: "Folder-" + uuid,
      recordType: "ArborFolder",
      fields: {
        folderUUID: field(uuid),
        relativePath: field(path),
        createdAt: field(now),
        modifiedAt: field(now),
        lastModifiedDeviceID: field(state.deviceID),
        lastModifiedDeviceName: field("Arbor Web"),
        schemaEpoch: field(1)
      }
    };
    if (nativeSchema && parentFolder) record.fields.CD_parentID = field(parentFolder.uuid);
    try {
      if (!isCurrent()) return result(null, "The account or source collection changed before the folder could be saved.");
      const savedResponse = assertResponse(await saveToDatabase(record, null, operationContext));
      if (!isCurrent()) return result(null, "The account or source collection changed before the folder could be saved.");
      const saved = savedResponse.records && savedResponse.records[0] ? savedResponse.records[0] : record;
      state.records.set(saved.recordName, saved);
      syncDerivedCollections();
      if (!settings.preserveSelection) {
        state.selectedFolder = path;
        state.showingUnfiled = false;
        state.showingArchive = false;
      }
      renderAll();
      recordUndoAction({
        kind: "created-record", target: saved.recordName, label: "Create folder",
        record: cloneRecord(saved), content: null,
        signature: creationSignature(saved, null),
        navigationBefore: navigationBefore,
        navigationAfter: navigationSnapshot(),
        updatedAt: Date.now()
      });
      if (!settings.silent) {
        focusFolderRow(folderRowAt(path), settings.fromKeyboard ?? document.activeElement?.matches(":focus-visible"));
        showToast("Folder created.");
      }
      return result(path);
    } catch (error) {
      const message = readableError(error);
      if (!settings.silent && isCurrent()) showToast(message, true);
      return result(null, message);
    }
  }

  function folderPathIsWithin(path, root) {
    return path === root || path.indexOf(root + "/") === 0;
  }

  function folderSubtreePaths(root) {
    return state.folders.filter(function (folder) { return folderPathIsWithin(folder.path, root); })
      .map(function (folder) { return folder.path; })
      .sort(function (left, right) { return left.split("/").length - right.split("/").length || left.localeCompare(right); });
  }

  function rebaseFolderPath(path, source, destination) {
    const value = String(path || "");
    const archived = /^Archive\//i.test(value);
    const relative = archived ? value.slice("Archive/".length) : value;
    if (!folderPathIsWithin(relative, source)) return null;
    return (archived ? "Archive/" : "") + destination + relative.slice(source.length);
  }

  function folderPatchRecord(record, names, values) {
    const next = cloneRecord(record);
    names.forEach(function (name) { setNullableField(next, name, values[name]); });
    return next;
  }

  function uniqueDestinationPath(parent, leaf, excludedRoot) {
    const taken = new Set(state.folders.filter(function (folder) {
      return folder.path !== excludedRoot && !folderPathIsWithin(folder.path, excludedRoot) && parentPath(folder.path) === parent;
    }).map(function (folder) { return folder.path.split("/").pop().toLocaleLowerCase(); }));
    const unique = uniqueFolderName(leaf, taken);
    return parent ? parent + "/" + unique : unique;
  }

  function uniqueMovedNotePaths(notes, movingNames, source, destination, archiveUnfiled) {
    const moving = new Set(movingNames);
    const occupied = new Set();
    state.notes.forEach(function (note) {
      if (moving.has(note.recordName)) return;
      occupied.add(note.path.toLocaleLowerCase());
    });
    const result = new Map();
    notes.forEach(function (note) {
      let candidate;
      if (archiveUnfiled) candidate = "Archive/" + note.path.split("/").pop();
      else candidate = rebaseFolderPath(note.path, source, destination);
      if (!candidate) return;
      const archived = /^Archive\//i.test(candidate);
      const relative = archived ? candidate.slice("Archive/".length) : candidate;
      const parent = parentPath(relative);
      const taken = new Set();
      occupied.forEach(function (path) {
        const normalized = path.replace(/^archive\//i, "");
        if (parentPath(normalized) === parent && /^archive\//i.test(path) === archived) taken.add(normalized.split("/").pop());
      });
      const unique = uniqueFilename(relative.split("/").pop().replace(/\.md$/i, ""), taken);
      const nextPath = (archived ? "Archive/" : "") + (parent ? parent + "/" : "") + unique;
      const next = nextPath.toLocaleLowerCase();
      occupied.add(next);
      result.set(note.recordName, nextPath);
    });
    return result;
  }

  function makeFolderChangeAction(label, targetPath, updates, deletedRecords, navigationBefore, navigationAfter, preferencesBefore, preferencesAfter) {
    return {
      kind: "folder-change",
      target: "folder-tree:" + String(targetPath || (updates[0] && updates[0].record.recordName) || Date.now()),
      label: label,
      patches: updates.map(function (update) {
        return {
          recordName: update.record.recordName,
          fields: update.fields.slice(),
          before: patchForRecord(update.beforeRecord, update.fields),
          after: patchForRecord(update.record, update.fields)
        };
      }),
      deletedRecords: (deletedRecords || []).map(cloneRecord),
      navigationBefore: navigationBefore,
      navigationAfter: navigationAfter,
      preferencesBefore: preferencesBefore || null,
      preferencesAfter: preferencesAfter || null,
      updatedAt: Date.now()
    };
  }

  async function commitFolderMutation(label, targetPath, updates, deletedRecords, navigationBefore, navigationAfter, preferencesBefore, preferencesAfter) {
    const session = state.accountSession;
    await flushSave();
    if (!accountSessionCurrent(session)) return false;
    const metadataContext = captureNoteMetadataContext();
    const savedUpdates = [];
    try {
      const noteUpdates = updates.filter(function (update) { return isNoteMetadataRecord(update.record); });
      const otherUpdates = updates.filter(function (update) { return !isNoteMetadataRecord(update.record); });
      for (const update of noteUpdates) {
        const saved = await updateNoteMetadata(update.record.recordName,
          metadataChangesForRecordPatch(update.record, update.fields), metadataContext);
        if (!accountSessionCurrent(session)) return false;
        savedUpdates.push({ record: saved, beforeRecord: update.beforeRecord, fields: update.fields, metadataOnly: true });
      }
      if (otherUpdates.length) {
        const response = assertResponse(await saveToDatabase(otherUpdates.map(function (update) { return update.record; })));
        if (!accountSessionCurrent(session)) return false;
        const savedByName = new Map((response.records || []).map(function (record) { return [record.recordName, record]; }));
        otherUpdates.forEach(function (update) {
          const saved = savedByName.get(update.record.recordName) || update.record;
          savedUpdates.push({ record: saved, beforeRecord: update.beforeRecord, fields: update.fields, metadataOnly: false });
          state.records.set(saved.recordName, saved);
        });
      }
      if (deletedRecords && deletedRecords.length) {
        if (typeof state.database.deleteRecords !== "function") throw new Error("This CloudKit connection cannot archive folders yet.");
        const zoneID = state.nativeSchema ? state.nativeZoneID : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
        assertResponse(await state.database.deleteRecords(deletedRecords, { zoneID: zoneID }));
        if (!accountSessionCurrent(session)) return false;
        deletedRecords.forEach(function (record) { state.records.delete(record.recordName); });
      }
      if (preferencesAfter) {
        state.preferences = Object.assign({}, state.preferences, preferencesAfter);
        normalizeSettingsPreferences();
        persistSettingsPreferences();
      }
      syncDerivedCollections();
      restoreHistoryNavigation(navigationAfter);
      if (updates.length || (deletedRecords && deletedRecords.length)) {
        recordUndoAction(makeFolderChangeAction(label, targetPath, savedUpdates, deletedRecords, navigationBefore, navigationAfter, preferencesBefore, preferencesAfter));
      }
      return true;
    } catch (error) {
      if (!accountSessionCurrent(session)) return false;
      if (savedUpdates.length) {
        try {
          for (const update of savedUpdates.filter(function (item) { return item.metadataOnly; }).reverse()) {
            const changes = metadataChangesForRecordPatch(update.beforeRecord, update.fields);
            await updateNoteMetadata(update.record.recordName, changes, metadataContext);
          }
          const rollback = savedUpdates.filter(function (item) { return !item.metadataOnly; }).map(function (update) {
            const record = cloneRecord(update.record);
            update.fields.forEach(function (name) { setNullableField(record, name, fieldValue(update.beforeRecord, name)); });
            return record;
          });
          if (rollback.length) {
            const response = assertResponse(await saveToDatabase(rollback));
            (response.records || rollback).forEach(function (record) { state.records.set(record.recordName, record); });
          }
        } catch (_) {}
      }
      if (deletedRecords && deletedRecords.length) {
        try {
          const restore = deletedRecords.map(function (record) {
            const copy = cloneRecord(record);
            delete copy.recordChangeTag; delete copy.created; delete copy.modified; delete copy.deleted;
            return copy;
          });
          const response = assertResponse(await saveToDatabase(restore));
          (response.records || restore).forEach(function (record) { state.records.set(record.recordName, record); });
        } catch (_) {}
      }
      syncDerivedCollections();
      renderAll();
      showToast(readableError(error), true);
      return false;
    }
  }

  function legacyFolderRebaseUpdates(source, destination, paths) {
    const updates = [];
    const affectedFolders = new Set(paths);
    for (const record of state.records.values()) {
      if (record.recordType === "ArborFolder") {
        const oldPath = folderPathFromRecord(record);
        if (!affectedFolders.has(oldPath)) continue;
        const nextPath = rebaseFolderPath(oldPath, source, destination);
        if (!nextPath) continue;
        const beforeRecord = cloneRecord(record);
        updates.push({ record: folderPatchRecord(record, ["relativePath", "modifiedAt", "lastModifiedDeviceID", "lastModifiedDeviceName"], {
          relativePath: nextPath, modifiedAt: new Date(), lastModifiedDeviceID: state.deviceID, lastModifiedDeviceName: "Arbor Web"
        }), beforeRecord: beforeRecord, fields: ["relativePath", "modifiedAt", "lastModifiedDeviceID", "lastModifiedDeviceName"] });
      }
    }
    const affectedNotes = state.notes.filter(function (note) { return folderPathIsWithin(note.folderPath, source); });
    const movingNames = affectedNotes.map(function (note) { return note.recordName; });
    const movePaths = uniqueMovedNotePaths(affectedNotes, movingNames, source, destination, false);
    affectedNotes.forEach(function (note) {
      const beforeRecord = cloneRecord(note.record);
      const finalPath = movePaths.get(note.recordName);
      const fields = ["relativePath", "modifiedAt", "lastModifiedDeviceID", "lastModifiedDeviceName"];
      const record = folderPatchRecord(note.record, fields, {
        relativePath: finalPath,
        modifiedAt: new Date(), lastModifiedDeviceID: state.deviceID, lastModifiedDeviceName: "Arbor Web"
      });
      updates.push({ record: record, beforeRecord: beforeRecord, fields: fields });
    });
    return updates;
  }

  async function renameFolder(path, fromKeyboard) {
    const session = state.accountSession;
    await flushSave();
    if (!accountSessionCurrent(session)) return;
    const original = state.folders.find(function (item) { return item.path === path; });
    if (!original || !state.database) return;
    const parent = parentPath(path);
    const cleaned = await requestFolderName(parent, { currentName: path.split("/").pop() });
    if (cleaned === null || !accountSessionCurrent(session)) return;
    const folder = state.folders.find(function (item) { return item.path === path; });
    if (!folder || original.uuid !== folder.uuid || original.record?.recordName !== folder.record?.recordName) {
      showToast("The folder changed before it could be renamed.", true);
      return;
    }
    const target = uniqueDestinationPath(parent, cleaned, path);
    if (target === path) return;
    const navigationBefore = navigationSnapshot();
    const navigationAfter = Object.assign({}, navigationBefore);
    if (navigationAfter.folder && folderPathIsWithin(navigationAfter.folder, path)) navigationAfter.folder = target + navigationAfter.folder.slice(path.length);
    const updates = [];
    if (state.nativeSchema) {
      if (!folder.record) { showToast("This folder can’t be renamed in this iCloud schema.", true); return; }
      const fields = ["name"];
      updates.push({ record: folderPatchRecord(folder.record, fields, { name: target.split("/").pop() }), beforeRecord: cloneRecord(folder.record), fields: fields });
    } else {
      updates.push.apply(updates, legacyFolderRebaseUpdates(path, target, folderSubtreePaths(path)));
    }
    const success = await commitFolderMutation("Rename folder", path, updates, [], navigationBefore, navigationAfter);
    if (success) {
      focusFolderRow(folderRowAt(target), fromKeyboard);
      showToast("Folder renamed.");
    }
  }

  async function moveFolder(path, parent, fromKeyboard) {
    const session = state.accountSession;
    await flushSave();
    if (!accountSessionCurrent(session)) return;
    const folder = state.folders.find(function (item) { return item.path === path; });
    if (!folder || !state.database || (parent && !state.folders.some(function (item) { return item.path === parent; }))) return;
    if (folderPathIsWithin(parent, path)) { showToast("A folder can’t be moved inside itself.", true); return; }
    if (parentPath(path) === parent) return;
    const target = uniqueDestinationPath(parent, path.split("/").pop(), path);
    const navigationBefore = navigationSnapshot();
    const navigationAfter = Object.assign({}, navigationBefore);
    if (navigationAfter.folder && folderPathIsWithin(navigationAfter.folder, path)) navigationAfter.folder = target + navigationAfter.folder.slice(path.length);
    const updates = [];
    if (state.nativeSchema) {
      if (!folder.record) { showToast("This folder can’t be moved in this iCloud schema.", true); return; }
      const newParent = state.folders.find(function (item) { return item.path === parent; });
      const fields = ["parentID", "name"];
      updates.push({ record: folderPatchRecord(folder.record, fields, { parentID: newParent ? newParent.uuid : null, name: target.split("/").pop() }), beforeRecord: cloneRecord(folder.record), fields: fields });
    } else {
      updates.push.apply(updates, legacyFolderRebaseUpdates(path, target, folderSubtreePaths(path)));
    }
    const success = await commitFolderMutation("Move folder", path, updates, [], navigationBefore, navigationAfter);
    if (success) {
      focusFolderRow(folderRowAt(target), fromKeyboard);
      showToast("Folder moved.");
    }
  }

  function openFolderArchiveConfirmation(path) {
    folderArchivePendingPath = path;
    if (!state.preferences.confirmFolderArchive) {
      archiveFolder(path, false);
      return;
    }
    const dialog = $("folder-archive-dialog");
    $("folder-archive-title").textContent = "Archive “" + path.split("/").pop() + "”?";
    $("folder-archive-skip").checked = false;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else if (window.confirm("Archive this folder and its notes? The notes will remain in Archive.")) archiveFolder(path, false);
  }

  async function archiveFolder(path, skipConfirmationNextTime) {
    const session = state.accountSession;
    await flushSave();
    if (!accountSessionCurrent(session)) return;
    const folder = state.folders.find(function (item) { return item.path === path; });
    if (!folder || !state.database) return;
    const navigationBefore = navigationSnapshot();
    const navigationAfter = { note: navigationBefore.note, folder: "", archive: true };
    const paths = folderSubtreePaths(path);
    const deletedRecords = state.folders.filter(function (item) { return paths.includes(item.path) && item.record; }).map(function (item) { return cloneRecord(item.record); });
    const affectedNotes = state.notes.filter(function (note) { return folderPathIsWithin(note.folderPath, path); });
    const updates = [];
    if (state.nativeSchema) {
      const archivedAt = new Date();
      affectedNotes.forEach(function (note) {
        const fields = ["archivedAt", "folderID"];
        updates.push({ record: folderPatchRecord(note.record, fields, { archivedAt: archivedAt, folderID: null }), beforeRecord: cloneRecord(note.record), fields: fields });
      });
    } else {
      const movingNames = affectedNotes.map(function (note) { return note.recordName; });
      const archivePaths = uniqueMovedNotePaths(affectedNotes, movingNames, path, "", true);
      affectedNotes.forEach(function (note) {
        const filename = note.path.split("/").pop();
        const archivedName = archivePaths.get(note.recordName) || filename;
        const fields = ["relativePath", "archivedAt", "modifiedAt", "lastModifiedDeviceID", "lastModifiedDeviceName"];
        updates.push({ record: folderPatchRecord(note.record, fields, {
          relativePath: "Archive/" + archivedName.split("/").pop(),
          archivedAt: fieldValue(note.record, "archivedAt") || new Date(), modifiedAt: new Date(),
          lastModifiedDeviceID: state.deviceID, lastModifiedDeviceName: "Arbor Web"
        }), beforeRecord: cloneRecord(note.record), fields: fields });
      });
    }
    const preferencesBefore = skipConfirmationNextTime ? Object.assign({}, state.preferences) : null;
    const preferencesAfter = skipConfirmationNextTime ? Object.assign({}, state.preferences, { confirmFolderArchive: false }) : null;
    const done = await commitFolderMutation("Archive folder", path, updates, deletedRecords, navigationBefore, navigationAfter,
      preferencesBefore, preferencesAfter);
    if (done) showToast("Folder archived. Its notes are in Archive.");
  }

  async function moveNote(recordName, folderPath, options) {
    const settings = options || {};
    const operationContext = settings.operationContext || null;
    const session = operationContext ? operationContext.session : state.accountSession;
    const nativeSchema = operationContext ? operationContext.nativeSchema : state.nativeSchema;
    const isCurrent = function () {
      return operationContext ? noteSelectionBatchContextCurrent(operationContext) : accountSessionCurrent(session);
    };
    if (!isCurrent()) return { ok: false, error: "The account or source collection changed before the move started." };
    if (!operationContext) await flushSave();
    if (!isCurrent()) return { ok: false, error: "The account or source collection changed before the move finished." };
    if (state.dirty) return { ok: false, error: "Your latest edit is still on this browser. Sync it before moving this note." };
    if (config.adaptiveFilingEnabled === true && richLibrary?.notes.has(recordName)) {
      try {
        const c = await filingContext();
        if (!c?.current() || !isCurrent()) throw Error("Reconnect to move this note.");
        const {filingSnapshot} = await import("./filing-snapshot.mjs");
        const lib = await filingSnapshot({...c,noteIds:new Set([recordName])});
        const source = lib.sources.get(recordName);
        const from = source?.folderId ? lib.folders.find(f => f.id === source.folderId)?.path : "";
        const destination = folderPath && lib.folders.find(f => f.path === folderPath);
        if (!source || from === undefined || folderPath && !destination) throw Error("The note or folder is unavailable.");
        if (from === folderPath) return {ok:true,skipped:true};
        const moveId = crypto.randomUUID(), revision = source.projection.revision;
        const active = () => isCurrent() && c.current();
        const saved = await c.richLibrary.withFilingHandle(recordName.slice(10),async handle =>
          await handle.relocate({revision,approvedRevision:revision,from,to:folderPath,moveId,allowed:active,
            validate:async()=> active() && await c.privateNote(source.record,true) && await lib.unchanged() && active()}) &&
          handle.undoRevision(moveId));
        if (!saved) throw Error("The note changed. Review its current folder.");
        if (active()) {
          const rejected = c.feedback.read().find(f=>f.noteId === recordName && f.folderId === source.folderId && f.disposition === "pending");
          if (rejected) c.feedback.record(recordName,source.folderId,"undo",source.projection.title + " " + source.projection.body);
          if (destination) await c.markers.record(recordName,saved,destination.id,"manual",moveId).catch(()=>false);
        }
        renderAll();
        return {ok:true};
      } catch (error) {
        if (isCurrent() && !settings.silent) showToast(readableError(error),true);
        return {ok:false,error:readableError(error)};
      }
    }
    const note = state.notes.find(function (item) { return item.recordName === recordName; });
    if (!note) return { ok: false, error: "The note is no longer available in this account." };
    if (note.folderPath === folderPath) return { ok: true, skipped: true };
    if (folderPath && !state.folders.some(function (folder) { return folder.path === folderPath; })) {
      return { ok: false, error: "The destination folder is no longer available." };
    }
    const navigationBefore = navigationSnapshot();
    const owner = browserLibraryOwner();
    const previous = state.folders.find(f => f.path === note.folderPath)?.uuid;
    const destinationId = state.folders.find(f => f.path === folderPath)?.uuid;
    async function rememberPlacement(saved) {
      if (!owner || config.adaptiveFilingEnabled !== true) return;
      try {
        const { filingFeedback } = await import("./filing-profiles.mjs");
        if (!isCurrent() || browserLibraryOwner() !== owner) return;
        const feedback = filingFeedback(localStorage,owner);
        const rejected = feedback.read().find(f => f.folderId === previous && f.noteId === recordName && f.disposition === "pending");
        if (rejected) feedback.record(recordName,previous,"undo",rejected.terms.join(" "));
        if (destinationId) {
          const c = await filingContext();
          if (isCurrent() && c?.current() && await c.privateNote(saved,true)) {
            await c.markers.record(recordName,saved.recordChangeTag,destinationId,"manual",crypto.randomUUID());
          }
        }
      } catch { /* Optional local learning cannot fail a completed move. */ }
    }
    const fields = nativeSchema ? ["folderID"] : ["relativePath"];
    const beforePatch = patchForRecord(note.record, fields);
    try {
      if (nativeSchema) {
        const destination = state.folders.find(function (folder) { return folder.path === folderPath; });
        const saved = await updateNoteMetadata(recordName, { folderID: field(destination ? destination.uuid : null) }, operationContext);
        if (!isCurrent()) return { ok: false, error: "The account or source collection changed before the move finished." };
        renderAll();
        void rememberPlacement(saved);
      recordPatchHistory(recordName, "Move note", fields, beforePatch, patchForRecord(saved, fields), navigationBefore, navigationSnapshot());
        if (!settings.silent) showToast("Note moved to " + (folderPath || "All Notes") + ".");
        return { ok: true };
      }
      const filename = note.path.split("/").pop();
      const baseName = filename.replace(/\.md$/i, "");
      const taken = new Set(state.notes.filter(function (item) {
        return item.recordName !== recordName && parentPath(item.path.replace(/^Archive\//i, "")) === folderPath;
      }).map(function (item) { return item.path.split("/").pop().toLocaleLowerCase(); }));
      const unique = uniqueFilename(baseName, taken);
      const path = (folderPath ? folderPath + "/" : "") + unique;
      const saved = await updateNoteMetadata(recordName, { relativePath: field(path) }, operationContext);
      if (!isCurrent()) return { ok: false, error: "The account or source collection changed before the move finished." };
      renderAll();
      void rememberPlacement(saved);
      recordPatchHistory(recordName, "Move note", fields, beforePatch, patchForRecord(saved, fields), navigationBefore, navigationSnapshot());
      if (!settings.silent) showToast("Note moved to " + (folderPath || "All Notes") + ".");
      return { ok: true };
    } catch (error) {
      const message = readableError(error);
      if (!settings.silent && isCurrent()) showToast(message, true);
      return { ok: false, error: message };
    }
  }

  async function archiveCurrentNote(recordName, options) {
    const settings = options || {};
    const operationContext = settings.operationContext || null;
    const name = typeof recordName === "string" ? recordName : (state.selectedRecordName || state.listCursor);
    let note = state.notes.find(function (item) { return item.recordName === name; });
    const session = operationContext ? operationContext.session : state.accountSession;
    const isCurrent = function () {
      return operationContext ? noteSelectionBatchContextCurrent(operationContext) : accountSessionCurrent(session);
    };
    if (!note || !(operationContext ? operationContext.database : state.database) || !isCurrent()) {
      return { ok: false, error: "The note is no longer available in this account." };
    }
    const navigationBefore = navigationSnapshot();
    try {
      if (!operationContext) await flushSave();
      if (!isCurrent()) return { ok: false, error: "The account or source collection changed before archiving finished." };
      if (state.dirty) return { ok: false, error: "Your latest edit is still on this browser. Sync it before archiving this note." };
      note = state.notes.find(function (item) { return item.recordName === name; });
      if (!note) return { ok: false, error: "The note is no longer available in this account." };
      const changes = noteMetadata.noteArchiveChanges(note.record.recordType, note.path, Date.now());
      const fields = Object.keys(changes);
      const beforePatch = patchForRecord(note.record, fields);
      const saved = await updateNoteMetadata(name, changes, operationContext);
      if (!isCurrent()) return { ok: false, error: "The account or source collection changed before archiving finished." };
      closeNoteActions();
      if (state.listCursor === name) state.listCursor = null;
      if (state.selectedRecordName === name && !state.preferences.tabsEnabled) {
        state.selectedRecordName = null;
        selectNote(null);
      }
      renderAll();
      recordPatchHistory(name, "Archive note", fields, beforePatch, patchForRecord(saved, fields), navigationBefore, navigationSnapshot());
      if (!settings.silent) showToast("Note moved to Archive.");
      return { ok: true };
    } catch (error) {
      const message = readableError(error);
      if (!settings.silent && isCurrent()) showToast(message, true);
      return { ok: false, error: message };
    }
  }

  function enterNoteSelection(recordName, rangeEnd) {
    if (state.noteSelectionBusy) return;
    const visible = orderedVisibleNotes();
    const scope = currentNoteSelectionScope(visible);
    const target = rangeEnd || recordName;
    if (!scope.ids.includes(target)) return;
    const anchor = scope.ids.includes(recordName) ? recordName : target;
    noteSelection.enter(scope);
    noteSelection.toggle(anchor, false);
    if (target !== anchor) noteSelection.extendTo(target);
    state.listCursor = target;
    state.noteSelectionResult = "";
    state.noteSelectionSelectedIDs = new Set();
    renderNoteSelectionControls(visible);
    applyListCursor();
  }

  function exitNoteSelection() {
    if (state.noteSelectionBusy) return;
    noteSelection.exit();
    state.noteSelectionResult = "";
    state.noteSelectionSelectedIDs = new Set();
    renderNoteSelectionControls(orderedVisibleNotes());
    applyListCursor();
  }

  function captureNoteMetadataContext(batch) {
    if (batch) return batch;
    return {
      session: state.accountSession,
      database: state.database,
      nativeSchema: state.nativeSchema,
      nativeZoneID: state.nativeZoneID,
      metadataTransport: state.arborCloudKitTransport
    };
  }

  function noteMetadataContextCurrent(context) {
    if (!context) return false;
    return noteMetadataAccountContextCurrent(context) &&
      (!context.selection || noteSelectionBatchContextCurrent(context));
  }

  function noteMetadataAccountContextCurrent(context) {
    return Boolean(context && context.session === state.accountSession && context.database === state.database &&
      context.database && !state.accountCacheSuspended &&
      context.nativeSchema === state.nativeSchema && context.nativeZoneID === state.nativeZoneID &&
      context.metadataTransport === state.arborCloudKitTransport);
  }

  function noteMetadataClient(context) {
    const services = window.ArborCloudKitWebServices;
    const transport = context.metadataTransport;
    if (!services || typeof services.CloudKitEncryptedWebServices !== "function" || !transport) {
      throw new Error("This CloudKit connection cannot safely update note location metadata.");
    }
    return new services.CloudKitEncryptedWebServices({
      containerIdentifier: config.containerIdentifier,
      environment: config.environment || "development",
      apiToken: String(config.apiToken || ""),
      authTokenStore: transport.authTokenStore,
      fetchImpl: transport.fetch
    });
  }

  async function updateNoteMetadata(recordName, changes, operationContext) {
    const context = captureNoteMetadataContext(operationContext);
    if (!noteMetadataContextCurrent(context)) throw new Error("The account or source collection changed before the note metadata could be updated.");
    const current = state.records.get(recordName);
    if (!current) throw new Error("The note is no longer available in this account.");
    const operation = noteMetadata.createNoteMetadataUpdate(current, changes);
    const zoneID = context.nativeSchema ? context.nativeZoneID : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
    let acknowledgement;
    if (typeof context.database.updateMetadataRecord === "function") {
      acknowledgement = await context.database.updateMetadataRecord(operation, zoneID);
    } else {
      acknowledgement = await noteMetadataClient(context).updateMetadataRecord(operation, zoneID);
    }
    if (!noteMetadataAccountContextCurrent(context)) throw new Error("The account changed while the note metadata was updating.");
    const saved = noteMetadata.mergeNoteMetadataAcknowledgement(current, operation, acknowledgement);
    state.records.set(saved.recordName, saved);
    if (state.selectedRecordName === recordName) state.selectedRecord = saved;
    syncDerivedCollections(recordName);
    if (context.selection && !noteSelectionBatchContextCurrent(context)) {
      throw new Error("The source collection changed while the note metadata was updating.");
    }
    return saved;
  }

  function captureSelectedNoteBatch() {
    const scope = currentNoteSelectionScope(orderedVisibleNotes());
    return {
      batch: Object.freeze(Object.assign({}, captureNoteSelectionBatch(noteSelection.snapshot(), {
        session: state.accountSession,
        database: state.database,
        available: Boolean(state.database && !state.accountCacheSuspended),
        nativeSchema: state.nativeSchema,
        nativeZoneID: state.nativeZoneID,
        metadataTransport: state.arborCloudKitTransport
      }), { navigationRevision: state.noteSelectionNavigationRevision })),
      scope: scope
    };
  }

  function noteSelectionBatchContextCurrent(batch) {
    const selection = noteSelection.snapshot();
    const scope = currentNoteSelectionScope(orderedVisibleNotes());
    return batch.navigationRevision === state.noteSelectionNavigationRevision && noteSelectionBatchIsCurrent(batch, {
      selectionActive: selection.active && selection.scopeKey === batch.scopeKey,
      scopeKey: scope.key,
      session: state.accountSession,
      database: state.database,
      available: Boolean(state.database && !state.accountCacheSuspended),
      nativeSchema: state.nativeSchema,
      nativeZoneID: state.nativeZoneID,
      metadataTransport: state.arborCloudKitTransport
    });
  }

  const ARCHIVE_BATCH_SIZE = 100;

  async function archiveSelectedBatch(recordNames, batch) {
    const zoneID = batch.nativeSchema ? batch.nativeZoneID : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
    const database = batch.database;
    const client = typeof database.updateMetadataRecords === "function" ? null : noteMetadataClient(batch);
    const isCurrent = function () { return noteSelectionBatchContextCurrent(batch); };
    const transport = {
      write: function (operations) {
        return client ? client.modifyRecords(operations, zoneID, false) : database.updateMetadataRecords(operations);
      },
      lookup: function (names, fields) {
        return client ? client.lookupRecords(names, zoneID, fields) : database.fetchRecords(names, { zoneID: zoneID });
      },
      isCurrent: isCurrent,
      wait: function (delay) { return new Promise(function (resolve) { window.setTimeout(resolve, delay); }); }
    };
    const fields = batch.nativeSchema ? ["archivedAt"] : ["archivedAt", "relativePath"];
    const archivedAt = Date.now();
    const navigationBefore = navigationSnapshot();
    const results = [];
    const confirmed = [];
    for (let index = 0; index < recordNames.length && isCurrent(); index += ARCHIVE_BATCH_SIZE) {
      const before = new Map();
      const operations = [];
      for (const recordName of recordNames.slice(index, index + ARCHIVE_BATCH_SIZE)) {
        try {
          if (browserOffline()) throw new Error("You are offline. Reconnect to archive this note.");
          const record = state.records.get(recordName);
          if (!record) throw new Error("The note is no longer available in this account.");
          if (isArchived(record)) {
            results.push({ recordName: recordName, status: "unchanged" });
            continue;
          }
          if (noteEditInProgress(recordName)) throw new Error("Sync the open edit before archiving this note.");
          const changes = noteMetadata.noteArchiveChanges(record.recordType, recordPath(record), archivedAt);
          operations.push(noteMetadata.createNoteMetadataUpdate(record, changes));
          before.set(recordName, record);
        } catch (error) {
          results.push({ recordName: recordName, status: "failed", error: readableError(error) });
        }
      }
      const outcomes = await noteMetadata.writeNoteMetadataBatch(operations, transport);
      for (const operation of operations) {
        const recordName = operation.record.recordName;
        const outcome = outcomes.get(recordName);
        if (!outcome) continue;
        try {
          if (outcome.error) throw outcome.error;
          const original = before.get(recordName);
          const saved = noteMetadata.mergeNoteMetadataAcknowledgement(original, operation, outcome.record);
          if (!isArchived(saved)) throw new Error("iCloud did not confirm this note was archived.");
          confirmed.push({ original: original, operation: operation, outcome: outcome, saved: saved });
          results.push({ recordName: recordName, status: outcome.recovered ? "unchanged" : "succeeded" });
        } catch (error) {
          results.push({ recordName: recordName, status: "failed", error: readableError(error) });
        }
      }
    }
    if (!noteMetadataAccountContextCurrent(batch) || !confirmed.length) return results;

    const archived = new Set();
    const history = [];
    for (const { original, operation, outcome, saved } of confirmed) {
      const latest = state.records.get(saved.recordName);
      if (!latest || (latest.recordChangeTag !== original.recordChangeTag && latest.recordChangeTag !== saved.recordChangeTag)) continue;
      state.records.set(saved.recordName, noteMetadata.mergeNoteMetadataAcknowledgement(latest, operation, outcome.record));
      archived.add(saved.recordName);
      if (!outcome.recovered) history.push({ original: original, saved: saved });
    }
    if (!archived.size) return results;
    if (archived.has(state.listCursor)) state.listCursor = null;
    if (archived.has(state.selectedRecordName)) {
      state.selectedRecord = state.records.get(state.selectedRecordName);
      if (!state.preferences.tabsEnabled && !noteEditInProgress(state.selectedRecordName)) selectNote(null);
    }
    syncDerivedCollections();
    scheduleLibraryCacheWrite();
    if (history.length) {
      const navigationAfter = navigationSnapshot();
      recordUndoAction(history.map(function ({ original, saved }) {
        return makeRecordPatchAction(saved.recordName, "Archive note", fields,
          patchForRecord(original, fields), patchForRecord(saved, fields), navigationBefore, navigationAfter);
      }));
    }
    return results;
  }

  function beginNoteSelectionOperation(batch, status, optimisticArchive) {
    if (!noteSelectionBatchContextCurrent(batch) || state.noteSelectionBusy) return null;
    const operation = { optimisticArchive: Boolean(optimisticArchive) };
    noteSelectionOperation = operation;
    state.noteSelectionBusy = true;
    state.noteSelectionResult = status;
    renderNoteSelectionControls(orderedVisibleNotes());
    return operation;
  }

  function finishNoteSelectionOperation(operation, batch, exitSelection) {
    if (!operation || noteSelectionOperation !== operation) return false;
    noteSelectionOperation = null;
    state.noteSelectionBusy = false;
    const current = noteSelectionBatchContextCurrent(batch);
    if (!current) {
      noteSelection.exit();
      state.noteSelectionSelectedIDs = new Set();
      state.noteSelectionResult = "";
      renderNoteSelectionControls(orderedVisibleNotes());
      return false;
    }
    if (exitSelection) {
      noteSelection.exit();
      state.noteSelectionSelectedIDs = new Set();
      state.noteSelectionResult = "";
      renderNoteSelectionControls(orderedVisibleNotes());
      applyListCursor();
    } else {
      renderNoteSelectionControls(orderedVisibleNotes());
    }
    return true;
  }

  async function performSelectedNoteBatch(action, destinationLabel, snapshotOverride) {
    const batch = snapshotOverride || captureSelectedNoteBatch().batch;
    const captured = batch.selection;
    const recordNames = captured.selectedIds.slice();
    if (!recordNames.length || !batch.database || state.noteSelectionBusy || !noteSelectionBatchContextCurrent(batch)) return;
    const originalNotes = new Map(state.notes.map(function (note) { return [note.recordName, note.title]; }));
    const status = action.applyBatch ? "" : action.label + " 0 of " + recordNames.length + " notes…";
    const operation = beginNoteSelectionOperation(batch, status, action.applyBatch);
    if (!operation) return;
    if (operation.optimisticArchive) {
      state.pendingArchiveIDs = new Set(recordNames);
      arborsBeta?.libraryChanged();
      state.skipNextListTransition = true;
      renderNotes();
    }
    let results = [];
    let summary = "";
    let summaryIsError = false;
    let exitSelection = false;
    let operationStillCurrent = false;
    try {
      // Flush the active editor independently of the captured list scope. A
      // folder/filter change should cancel the batch, but must not cancel or
      // discard the user's already-open draft.
      await flushSave();
      await new Promise(function (resolve) { window.setTimeout(resolve, 0); });
      if (!noteSelectionBatchContextCurrent(batch)) return;
      if (state.dirty || state.saveFlightCount > 0) {
        throw new Error("Your latest edit is still on this browser. Sync it before changing selected notes.");
      }
      if (action.applyBatch) {
        // Let a previously started change-feed refresh settle before collecting revisions.
        await state.realtimeSyncPromise;
        if (!noteSelectionBatchContextCurrent(batch)) return;
        results = await action.applyBatch(recordNames, batch);
      } else {
        let completed = 0;
        results = await runSnapshotBatch(recordNames, async function (recordName) {
          if (!noteSelectionBatchContextCurrent(batch)) return { ok: false, error: "The account or source collection changed." };
          const note = state.notes.find(function (item) { return item.recordName === recordName; });
          if (!note) return { ok: false, error: "The note is no longer available in this account." };
          const result = await action.apply(recordName, note, batch);
          if (noteSelectionBatchContextCurrent(batch)) {
            state.noteSelectionResult = action.label + " " + ++completed + " of " + recordNames.length + " notes…";
            renderNoteSelectionResult();
          }
          return result;
        }, function () {
          return noteSelectionBatchContextCurrent(batch);
        });
      }

      if (!noteSelectionBatchContextCurrent(batch)) {
        const attempted = results.some(function (result) { return result.status !== "not-attempted"; });
        if (attempted && state.accountSession === batch.session && state.database === batch.database) {
          showToast("The source collection changed while a note update was in progress. No later selected notes were processed.", true);
        }
        return;
      }
      const successful = results.filter(function (result) { return result.status === "succeeded"; });
      const unchanged = results.filter(function (result) { return result.status === "unchanged"; });
      const failed = results.filter(function (result) { return result.status === "failed"; });
      const skipped = results.filter(function (result) { return result.status === "not-attempted"; });
      if (!operation.optimisticArchive) renderAll();
      noteSelection.replace(failed.map(function (result) { return result.recordName; }));
      state.noteSelectionResult = "";
      renderNoteSelectionControls(orderedVisibleNotes());
      if (!failed.length) exitSelection = true;
      else {
        state.noteSelectionResult = failed.length + " notes failed and remain selected. " + failed.slice(0, 3).map(function (result) {
          return (originalNotes.get(result.recordName) || result.recordName) + ": " + result.error;
        }).join(" ");
        if (failed.length > 3) state.noteSelectionResult += " " + (failed.length - 3) + " more failed.";
        renderNoteSelectionControls(orderedVisibleNotes());
        applyListCursor();
      }

      if (operation.optimisticArchive) {
        if (failed.length === 1) summary = "1 note couldn't be archived and is back in the list.";
        if (failed.length > 1) summary = failed.length + " notes couldn't be archived and are back in the list.";
      } else {
        summary = action.successLabel + " " + successful.length + " of " + recordNames.length + " selected notes to " + destinationLabel + ".";
        if (unchanged.length) summary += " " + unchanged.length + " were already there.";
        if (failed.length) summary += " " + failed.length + " failed and remain available.";
        if (skipped.length) summary += " " + skipped.length + " were not attempted after the account or folder scope changed.";
      }
      summaryIsError = Boolean(failed.length || skipped.length);
    } catch (error) {
      if (noteSelectionBatchContextCurrent(batch)) {
        summary = (operation.optimisticArchive ? "Archive" : action.successLabel) + " failed: " + readableError(error);
        summaryIsError = true;
      }
    } finally {
      const restoreArchiveRows = operation.optimisticArchive && noteSelectionOperation === operation;
      if (restoreArchiveRows) {
        state.pendingArchiveIDs.clear();
        arborsBeta?.libraryChanged();
      }
      operationStillCurrent = finishNoteSelectionOperation(operation, batch, exitSelection);
      if (restoreArchiveRows) {
        state.skipNextListTransition = true;
        renderAll();
        refreshZoneRecords(batch.session);
      }
    }
    if (operationStillCurrent && summary) showToast(summary, summaryIsError);
  }

  async function confirmMoveSelectedNotes(folderPath) {
    const capturedContext = captureSelectedNoteBatch();
    const batch = capturedContext.batch;
    const captured = batch.selection;
    if (!captured.selectedIds.length || state.noteSelectionBusy || !batch.available) return;
    const destination = folderPath || "All Notes";
    const dialog = $("note-selection-move-confirm");
    $("note-selection-move-copy").textContent = "Move " + captured.selectedIds.length + " selected notes from " + capturedContext.scope.label + " to " + destination + "?";
    dialog.returnValue = "";
    dialog.showModal();
    await new Promise(function (resolve) { dialog.addEventListener("close", resolve, { once: true }); });
    if (dialog.returnValue !== "move") return;
    if (!noteSelectionBatchContextCurrent(batch)) {
      if (state.accountSession === batch.session && state.database === batch.database) {
        showToast("The source collection changed. No selected notes were moved.", true);
      }
      return;
    }
    await performSelectedNoteBatch({
      label: "Moving",
      successLabel: "Moved",
      apply: function (recordName, note, operationContext) {
        if (note.folderPath === folderPath) return Promise.resolve({ ok: true, skipped: true });
        return moveNote(recordName, folderPath, { silent: true, operationContext: operationContext });
      }
    }, destination, batch);
  }

  async function createFolderWithSelectedNotes() {
    const capturedContext = captureSelectedNoteBatch();
    const batch = capturedContext.batch;
    const captured = batch.selection;
    if (!captured.selectedIds.length || !batch.available || state.noteSelectionBusy) return;
    const parent = state.selectedFolder;
    const operation = beginNoteSelectionOperation(batch, "Creating a folder for " + captured.selectedIds.length + " selected notes…");
    if (!operation) return;
    let folderResult;
    let operationStillCurrent = false;
    try {
      // Keep an active editor save attached to the account even if the visible
      // folder/filter changes while the save is in flight. The batch context
      // is checked again before creating a folder or moving any selected note.
      await flushSave();
      await new Promise(function (resolve) { window.setTimeout(resolve, 0); });
      if (!noteSelectionBatchContextCurrent(batch)) return;
      if (state.dirty || state.saveFlightCount > 0) {
        throw new Error("Your latest edit is still on this browser. Sync it before creating a folder for selected notes.");
      }
      folderResult = await createFolder(parent, {
        preserveSelection: true,
        silent: true,
        details: true,
        operationContext: batch
      });
    } catch (error) {
      folderResult = { path: null, error: readableError(error), canceled: false };
    } finally {
      operationStillCurrent = finishNoteSelectionOperation(operation, batch, false);
    }
    if (!operationStillCurrent) return;
    if (!folderResult.path) {
      state.noteSelectionResult = folderResult.canceled
        ? "Folder creation was canceled. The selected notes were not moved."
        : "Folder creation failed: " + folderResult.error + " The selected notes were not moved.";
      renderNoteSelectionControls(orderedVisibleNotes());
      if (!folderResult.canceled) showToast(state.noteSelectionResult, true);
      return;
    }
    const folderPath = folderResult.path;
    await performSelectedNoteBatch({
      label: "Moving to the new folder",
      successLabel: "Moved",
      apply: function (recordName, note, operationContext) {
        if (note.folderPath === folderPath) return Promise.resolve({ ok: true, skipped: true });
        return moveNote(recordName, folderPath, { silent: true, operationContext: operationContext });
      }
    }, "new folder " + folderPath, batch);
  }

  async function confirmDeleteSelectedNotes() {
    const capturedContext = captureSelectedNoteBatch();
    const batch = capturedContext.batch;
    const captured = batch.selection;
    if (!captured.selectedIds.length || state.showingArchive || state.noteSelectionBusy || !batch.available) return;
    const dialog = $("note-selection-delete-confirm");
    $("note-selection-delete-copy").textContent = "Move " + captured.selectedIds.length + " selected notes from " + capturedContext.scope.label + " to Archive? You can restore them from Archive.";
    dialog.returnValue = "";
    dialog.showModal();
    await new Promise(function (resolve) { dialog.addEventListener("close", resolve, { once: true }); });
    if (dialog.returnValue !== "archive") return;
    if (!noteSelectionBatchContextCurrent(batch)) {
      if (state.accountSession === batch.session && state.database === batch.database) {
        showToast("The source collection changed. No selected notes were archived.", true);
      }
      return;
    }
    await performSelectedNoteBatch({
      applyBatch: archiveSelectedBatch
    }, null, batch);
  }

  async function restoreArchivedNote(recordName) {
    const name = typeof recordName === "string" ? recordName : state.actionMenuRecordName;
    let note = state.notes.find(function (item) { return item.recordName === name; });
    if (!note || !isArchived(note.record) || !state.database) return;
    const context = captureNoteMetadataContext();
    const navigationBefore = navigationSnapshot();
    try {
      await flushSave();
      if (!noteMetadataContextCurrent(context)) return;
      if (state.dirty) throw new Error("Your latest edit is still on this browser. Sync it before restoring this note.");
      note = state.notes.find(function (item) { return item.recordName === name; });
      if (!note || !isArchived(note.record)) return;
      const changes = noteMetadata.noteArchiveChanges(note.record.recordType, note.path, null);
      const fields = Object.keys(changes);
      const beforePatch = patchForRecord(note.record, fields);
      const saved = await updateNoteMetadata(name, changes, context);
      if (!noteMetadataContextCurrent(context)) return;
      closeNoteActions();
      if (state.listCursor === name) state.listCursor = null;
      if (state.selectedRecordName === name && !state.preferences.tabsEnabled) {
        state.selectedRecordName = null;
        selectNote(null);
      }
      renderAll();
      showToast("Note restored from Archive.");
      recordPatchHistory(name, "Restore note", fields, beforePatch, patchForRecord(saved, fields), navigationBefore, navigationSnapshot());
    } catch (error) { showToast(readableError(error), true); }
  }

  async function toggleStar(recordName) {
    const name = typeof recordName === "string" ? recordName : (state.actionMenuRecordName || state.selectedRecordName);
    let noteToStar = state.notes.find(function (item) { return item.recordName === name; });
    if (!noteToStar || state.nativeSchema || isArchived(noteToStar.record)) return;
    const session = state.accountSession;
    try {
      await flushSave();
      if (!accountSessionCurrent(session)) return;
      noteToStar = state.notes.find(function (item) { return item.recordName === name; });
      if (!noteToStar || state.nativeSchema || isArchived(noteToStar.record)) return;
      const navigationBefore = navigationSnapshot();
      const beforePatch = patchForRecord(noteToStar.record, ["isStarred"]);
      const record = cloneRecord(noteToStar.record);
      const value = Number(fieldValue(record, "isStarred") || 0) === 0 ? 1 : 0;
      setField(record, "isStarred", value);
      setField(record, "modifiedAt", new Date());
      const response = assertResponse(await saveToDatabase(record));
      if (!accountSessionCurrent(session)) return;
      const saved = response.records && response.records[0] ? response.records[0] : record;
      state.records.set(saved.recordName, saved);
      syncDerivedCollections();
      const note = state.notes.find(function (item) { return item.recordName === saved.recordName; });
      if (state.selectedRecordName === saved.recordName) selectNote(note);
      closeNoteActions();
      renderAll();
      recordPatchHistory(name, Number(beforePatch.isStarred || 0) ? "Unstar note" : "Star note", ["isStarred"], beforePatch, patchForRecord(saved, ["isStarred"]), navigationBefore, navigationSnapshot());
    } catch (error) {
      showToast(readableError(error), true);
    }
  }

  function pendingListCreationIsNext(history) {
    const pending = state.pendingNewNoteNavigation.get(state.selectedRecordName);
    if (!pending || !pending.firstListLiteral || !history) return false;
    const redo = history.peekRedo();
    const undo = history.peekUndo();
    return Boolean(redo && redo.initialListEdit && redo.target === state.selectedRecordName &&
      !(undo && undo.initialListEdit && undo.target === redo.target));
  }

  function updateUndoControls() {
    const history = state.undoHistory;
    const unavailable = !state.database || state.accountCacheSuspended;
    const commandRunning = Boolean(state.historyCommandPromise);
    const undo = $("undo-action-button");
    const redo = $("redo-action-button");
    if (undo) {
      const pendingCreate = pendingListCreationIsNext(history);
      undo.disabled = unavailable || commandRunning || !history || (!history.canUndo && !pendingCreate);
      undo.title = pendingCreate ? "Undo Create note" : history && history.undoLabel ? "Undo " + history.undoLabel : "Undo";
      undo.setAttribute("aria-label", undo.title);
    }
    if (redo) {
      redo.disabled = unavailable || commandRunning || !history || !history.canRedo;
      redo.title = history && history.redoLabel ? "Redo " + history.redoLabel : "Redo";
      redo.setAttribute("aria-label", redo.title);
    }
  }

  function historyValuesEqual(left, right) {
    if (left instanceof Date || right instanceof Date) {
      const leftTime = left instanceof Date ? left.getTime() : new Date(left || 0).getTime();
      const rightTime = right instanceof Date ? right.getTime() : new Date(right || 0).getTime();
      return leftTime === rightTime;
    }
    return JSON.stringify(left === undefined ? null : left) === JSON.stringify(right === undefined ? null : right);
  }

  function navigationSnapshot() {
    return { note: state.selectedRecordName, folder: state.selectedFolder, archive: Boolean(state.showingArchive), unfiled: state.showingUnfiled };
  }

  function restoreHistoryNavigation(snapshot) {
    const target = snapshot || {};
    state.selectedFolder = String(target.folder || "");
    state.showingArchive = Boolean(target.archive);
    state.showingUnfiled = !!target.unfiled && !state.showingArchive && !state.selectedFolder;
    closeNoteActions();
    const note = target.note && state.notes.find(function (item) { return item.recordName === target.note && !isArchived(item.record); });
    state.selectedRecordName = note ? note.recordName : null;
    renderAll();
    selectNote(note || null);
  }

  function capturePreferences() {
    return {
      layout: Object.assign({}, state.layout),
      appearance: Object.assign({}, state.appearance),
      preferences: Object.assign({}, state.preferences),
      accountSettings: Object.assign({}, state.accountSettings, {
        nameDictionary: Object.assign({}, state.accountSettings.nameDictionary || {})
      })
    };
  }

  function recordPreferenceChange(before, label, groupKey) {
    const after = capturePreferences();
    if (!before || JSON.stringify(before) === JSON.stringify(after)) return;
    recordUndoAction({ kind: "preferences", target: "preferences", label: label || "Change settings", groupKey: groupKey || "", before: before, after: after, updatedAt: Date.now() });
  }

  function applyPreferences(snapshot) {
    const value = snapshot || {};
    const previousNoteSortOrder = state.preferences.noteSortOrder;
    const previousWeekStart = state.preferences.weekStart;
    const previousSharedAppearance = sharedAppearanceValues();
    state.layout = Object.assign({}, state.layout, value.layout || {});
    state.appearance = Object.assign({}, state.appearance, value.appearance || {});
    state.preferences = Object.assign({}, state.preferences, value.preferences || {});
    state.accountSettings = Object.assign({}, state.accountSettings, value.accountSettings || {});
    normalizeSettingsPreferences();
    persistLayout();
    persistAppearance();
    if (!sameSharedAppearance(previousSharedAppearance, sharedAppearanceValues())) queueWebAppearanceSync();
    persistSettingsPreferences();
    persistAccountSettings();
    reconcileDisplayNameDictionary();
    reconcileNoteTabPreference();
    applyLayout();
    applyAppearanceWithMotion();
    syncSettingsControls();
    if (previousNoteSortOrder !== state.preferences.noteSortOrder || previousWeekStart !== state.preferences.weekStart) renderNotes();
  }

  function historyContextCurrent(context) {
    return Boolean(context && context.session === state.accountSession && context.history === state.undoHistory &&
      context.accountKey === state.undoHistoryAccountKey && context.database === state.database &&
      context.database && !state.accountCacheSuspended);
  }

  function assertHistoryContext(context) {
    if (!historyContextCurrent(context)) throw new Error("Undo stopped because the signed-in account changed.");
  }

  function historyZoneID(context) {
    return context.nativeSchema ? context.nativeZoneID : cloudKitWebZone.ARBOR_WEB_ZONE_ID;
  }

  async function fetchLatestHistoryRecord(recordName, context) {
    assertHistoryContext(context);
    if (state.demo) return state.records.get(recordName) || null;
    const response = assertResponse(await context.database.fetchRecords([recordName], { zoneID: historyZoneID(context) }));
    assertHistoryContext(context);
    return (response.records || []).find(function (record) { return record.recordName === recordName; }) || null;
  }

  async function readRecordEditorContent(record) {
    let body;
    let title;
    if (isNativeModelRecord(record, "CapturedNote")) {
      body = fieldValue(record, "text");
      if (typeof body !== "string") {
        const asset = fieldValue(record, "text_ckAsset");
        const url = asset && (asset.downloadURL || asset.url);
        if (!url) body = "";
        else {
          const response = await fetch(url);
          if (!response.ok) throw new Error("Could not read this note before undoing it.");
          body = await (await response.blob()).text();
        }
      }
      title = String(fieldValue(record, "userTitle") || fieldValue(record, "generatedTitle") || firstLineTitle(body));
      return { title: normalizedTitle(title), body: String(body || "") };
    }
    body = fieldValue(record, "body");
    if (typeof body !== "string") {
      const asset = fieldValue(record, "bodyAsset");
      const url = asset && (asset.downloadURL || asset.url);
      if (!url) body = "";
      else {
        const response = await fetch(url);
        if (!response.ok) throw new Error("Could not read this note before undoing it.");
        body = await (await response.blob()).text();
      }
    }
    const parts = splitDocument(body);
    return { title: normalizedTitle(parts.title), body: parts.body };
  }

  function editorContentMatches(left, right) {
    return Boolean(left && right && normalizedTitle(left.title) === normalizedTitle(right.title) && String(left.body || "") === String(right.body || ""));
  }

  function patchForRecord(record, names) {
    const values = {};
    (names || []).forEach(function (name) { values[name] = fieldValue(record, name); });
    return values;
  }

  function patchMatches(left, right, names) {
    return (names || []).every(function (name) { return historyValuesEqual(left && left[name], right && right[name]); });
  }

  function makeRecordPatchAction(recordName, label, fields, before, after, navigationBefore, navigationAfter) {
    return {
      kind: "record-patch", target: recordName, label: label,
      fields: fields.slice(), before: before, after: after,
      navigationBefore: navigationBefore || navigationSnapshot(),
      navigationAfter: navigationAfter || navigationSnapshot(),
      updatedAt: Date.now()
    };
  }

  function recordPatchHistory(recordName, label, fields, before, after, navigationBefore, navigationAfter) {
    if (patchMatches(before, after, fields)) return;
    recordUndoAction(makeRecordPatchAction(recordName, label, fields, before, after, navigationBefore, navigationAfter));
  }

  async function historyConflict(action, message) {
    if (state.undoHistory) await state.undoHistory.discardTarget(action.target);
    throw new Error(message || "This item changed in iCloud. Its undo history was cleared to protect the newer version.");
  }

  // Restore the typed delimiters as literal text while the surrounding source
  // still goes through the ordinary Markdown loader.
  function renderEditorHistoryBody(body, snapshot) {
    const text = snapshot.body, literal = snapshot.listLiteral;
    if (!literal || typeof literal.text !== "string" || !Number.isSafeInteger(literal.start) ||
        text.slice(literal.start, literal.start + literal.text.length) !== literal.text) {
      renderEditableMarkdown(body, text);
      syncDuplicateTitleHeading(body, $("note-title") && $("note-title").value);
      return null;
    }
    let token = "ArborTypingHistory";
    while (text.includes(token)) token += "X";
    renderEditableMarkdown(body, text.slice(0, literal.start) + token + text.slice(literal.start + literal.text.length));
    let restored = null;
    if (literal.inline) {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const index = node.data.indexOf(token);
        if (index < 0) continue;
        const typed = node.splitText(index);
        typed.splitText(token.length);
        typed.data = literal.text;
        restored = typed;
        break;
      }
    } else {
      const paragraph = Array.from(body.querySelectorAll("p")).find(function (p) { return p.textContent === token; });
      if (paragraph) {
        paragraph.textContent = literal.text;
        paragraph.dataset.listLiteral = literal.text;
        restored = paragraph.firstChild;
      }
    }
    if (!restored) renderEditableMarkdown(body, text);
    syncDuplicateTitleHeading(body, $("note-title") && $("note-title").value);
    return restored;
  }

  async function applyEditorHistory(action, direction, context) {
    assertHistoryContext(context);
    const expected = direction === "undo" ? action.after : action.before;
    const desired = direction === "undo" ? action.before : action.after;
    const note = state.notes.find(function (item) { return item.recordName === action.target; });
    if (!note) return historyConflict(action, "This note is no longer available in this library.");
    const isSelected = state.selectedRecordName === note.recordName && Boolean(state.editor);
    const actual = isSelected
      ? { title: $("note-title").value || "Untitled", body: currentEditorBodyMarkdown() }
      : { title: note.title, body: String(note.editorBody || "") };
    const desiredContent = { title: desired.title, body: desired.body };
    const expectedContent = { title: expected.title, body: expected.body };
    if (!editorContentMatches(actual, expectedContent) && !editorContentMatches(actual, desiredContent)) {
      return historyConflict(action, "This note changed since the last edit. Its undo history was cleared to protect the newer text.");
    }

    const wasAlreadyApplied = editorContentMatches(actual, desiredContent);
    // Canonical Markdown can stay identical while typed delimiters change
    // between literal text and formatting.
    if (wasAlreadyApplied && !expected.listLiteral && !desired.listLiteral) return;
    if (!isSelected && state.dirty) flushSave().catch(function () {});
    state.replayingHistory = true;
    try {
      note.title = desiredContent.title;
      note.body = desiredContent.body;
      note.editorBody = desiredContent.body;
      note.preview = previewText(desiredContent.body);
      state.bodyCache.set(note.recordName, state.nativeSchema
        ? String(desiredContent.body || "")
        : normalizedTitle(desiredContent.title) + "\n\n" + String(desiredContent.body || ""));
      advanceSemanticRevision(note);
      writeDraft(note.recordName, { title: desiredContent.title, body: desiredContent.body });

      let literalBlock = null;
      if (isSelected) {
        const liveEditorState = captureEditorHistorySnapshot({ editorBodyChanged: true });
        const activeBody = $("note-body");
        const scrollTop = activeBody ? activeBody.scrollTop : 0;
        const titleInput = $("note-title");
        titleInput.value = editorTitleValue(note);
        fitTitle();
        literalBlock = activeBody && renderEditorHistoryBody(activeBody, desired);
        if (activeBody) activeBody.scrollTop = scrollTop;
        state.bodyDirty = false;
        renderNoteDate(note);
        renderNotes();
        rerenderActiveSearch();
        restoreEditorSnapshotSelection(desired, liveEditorState);
      } else {
        assertHistoryContext(context);
        selectNote(note);
        const activeBody = $("note-body");
        if (activeBody && desired.listLiteral) literalBlock = renderEditorHistoryBody(activeBody, desired);
        restoreEditorSnapshotSelection(desired);
      }
      if (literalBlock && desired.focused === "body") window.getSelection().collapse(literalBlock, literalBlock.length);
      else if (desired.pairCaret && desired.focused === "body") {
        const body = $("note-body");
        const point = editorPointAtTextOffset(body, desired.pairCaret.offset);
        const format = point.node.parentElement?.closest(desired.pairCaret.tag);
        if (format && body.contains(format)) placeTypedPairCaret(format);
      }
      if (wasAlreadyApplied) state.editorHistoryBaseline = captureEditorHistorySnapshot();
      else scheduleSave(false);
    } finally { state.replayingHistory = false; }
  }

  async function applyRecordPatchHistory(action, direction, context) {
    assertHistoryContext(context);
    const expected = direction === "undo" ? action.after : action.before;
    const desired = direction === "undo" ? action.before : action.after;
    const latest = await fetchLatestHistoryRecord(action.target, context);
    if (!latest) return historyConflict(action, "This item is no longer in iCloud. Its undo history was cleared.");
    const current = patchForRecord(latest, action.fields);
    if (!patchMatches(current, expected, action.fields) && !patchMatches(current, desired, action.fields)) {
      return historyConflict(action, "This item changed in iCloud. Its undo history was cleared to protect the newer version.");
    }
    if (!patchMatches(current, desired, action.fields)) {
      assertHistoryContext(context);
      const next = cloneRecord(latest);
      (action.fields || []).forEach(function (name) { setNullableField(next, name, desired[name]); });
      setField(next, "modifiedAt", new Date());
      const response = assertResponse(await saveToDatabase(next, context));
      assertHistoryContext(context);
      const saved = response.records && response.records[0] ? response.records[0] : next;
      state.records.set(saved.recordName, saved);
      syncDerivedCollections();
    } else {
      state.records.set(latest.recordName, latest);
      syncDerivedCollections();
    }
    closeNoteActions();
    const navigation = direction === "undo" ? action.navigationBefore : action.navigationAfter;
    restoreHistoryNavigation(navigation);
  }

  async function applyFolderChangeHistory(action, direction, context) {
    assertHistoryContext(context);
    const expectedKey = direction === "undo" ? "after" : "before";
    const desiredKey = direction === "undo" ? "before" : "after";
    const latestByName = new Map();
    const patches = action.patches || [];
    for (const patch of patches) {
      const latest = await fetchLatestHistoryRecord(patch.recordName, context);
      assertHistoryContext(context);
      if (!latest) return historyConflict(action, "A folder or note changed in iCloud. This folder action was stopped to protect the newer version.");
      const current = patchForRecord(latest, patch.fields);
      if (!patchMatches(current, patch[expectedKey], patch.fields) && !patchMatches(current, patch[desiredKey], patch.fields)) {
        return historyConflict(action, "A folder or note changed in iCloud. This folder action was stopped to protect the newer version.");
      }
      latestByName.set(latest.recordName, latest);
    }
    const deleted = action.deletedRecords || [];
    const deletedLatest = new Map();
    for (const snapshot of deleted) {
      const latest = await fetchLatestHistoryRecord(snapshot.recordName, context);
      assertHistoryContext(context);
      if (direction === "undo") {
        if (latest && !signaturesEqual(await createdRecordSignature(latest), await createdRecordSignature(snapshot))) {
          return historyConflict(action, "A folder with this identity changed in iCloud. Folder undo was stopped to protect it.");
        }
      } else {
        if (!latest || !signaturesEqual(await createdRecordSignature(latest), await createdRecordSignature(snapshot))) {
          return historyConflict(action, "A folder in this tree changed in iCloud. Folder redo was stopped to protect it.");
        }
      }
      deletedLatest.set(snapshot.recordName, latest);
    }

    const writes = [];
    patches.forEach(function (patch) {
      const latest = latestByName.get(patch.recordName);
      const current = patchForRecord(latest, patch.fields);
      if (patchMatches(current, patch[desiredKey], patch.fields)) return;
      const next = cloneRecord(latest);
      patch.fields.forEach(function (name) { setNullableField(next, name, patch[desiredKey][name]); });
      writes.push(next);
    });
    if (direction === "undo") {
      deleted.forEach(function (snapshot) {
        if (deletedLatest.get(snapshot.recordName)) return;
        const restored = cloneRecord(snapshot);
        delete restored.recordChangeTag; delete restored.created; delete restored.modified; delete restored.deleted;
        writes.push(restored);
      });
    }
    if (writes.length) {
      assertHistoryContext(context);
      const response = assertResponse(await saveToDatabase(writes, context));
      assertHistoryContext(context);
      const savedByName = new Map((response.records || []).map(function (record) { return [record.recordName, record]; }));
      writes.forEach(function (record) { state.records.set(record.recordName, savedByName.get(record.recordName) || record); });
    }
    if (direction === "redo" && deleted.length) {
      assertHistoryContext(context);
      if (typeof context.database.deleteRecords !== "function") throw new Error("This CloudKit connection cannot redo folder archive yet.");
      const records = deleted.map(function (snapshot) { return deletedLatest.get(snapshot.recordName); }).filter(Boolean);
      assertResponse(await context.database.deleteRecords(records, { zoneID: historyZoneID(context) }));
      assertHistoryContext(context);
      records.forEach(function (record) { state.records.delete(record.recordName); });
    }
    const preferences = direction === "undo" ? action.preferencesBefore : action.preferencesAfter;
    if (preferences) {
      state.preferences = Object.assign({}, state.preferences, preferences);
      normalizeSettingsPreferences();
      persistSettingsPreferences();
    }
    syncDerivedCollections();
    restoreHistoryNavigation(direction === "undo" ? action.navigationBefore : action.navigationAfter);
  }

  async function createdRecordSignature(record) {
    if (isNativeModelRecord(record, "CapturedNote")) {
      const content = await readRecordEditorContent(record);
      return { kind: "note", title: content.title, body: content.body, folderID: fieldValue(record, "folderID") };
    }
    if (isNativeModelRecord(record, "NoteFolder")) {
      return { kind: "folder", id: fieldValue(record, "id"), name: fieldValue(record, "name"), parentID: fieldValue(record, "parentID") };
    }
    if (record.recordType === "ArborNote") {
      const content = await readRecordEditorContent(record);
      return { kind: "note", title: content.title, body: content.body, path: recordPath(record) };
    }
    return { kind: "folder", id: fieldValue(record, "folderUUID"), path: fieldValue(record, "relativePath") };
  }

  function creationSignature(record, content) {
    if (isNativeModelRecord(record, "CapturedNote")) {
      return { kind: "note", title: normalizedTitle(content && content.title || fieldValue(record, "userTitle") || fieldValue(record, "generatedTitle")), body: String(content && content.body != null ? content.body : fieldValue(record, "text") || ""), folderID: fieldValue(record, "folderID") };
    }
    if (isNativeModelRecord(record, "NoteFolder")) {
      return { kind: "folder", id: fieldValue(record, "id"), name: fieldValue(record, "name"), parentID: fieldValue(record, "parentID") };
    }
    if (record.recordType === "ArborNote") {
      const parts = content || splitDocument(fieldValue(record, "body") || "");
      return { kind: "note", title: normalizedTitle(parts.title), body: String(parts.body || ""), path: recordPath(record) };
    }
    return { kind: "folder", id: fieldValue(record, "folderUUID"), path: fieldValue(record, "relativePath") };
  }

  function signaturesEqual(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }

  function folderHasChildren(action) {
    const signature = action.signature || {};
    const folder = state.folders.find(function (item) { return item.uuid === signature.id || item.path === signature.path; });
    if (!folder) return false;
    const prefix = folder.path + "/";
    return state.notes.some(function (note) { return note.folderPath === folder.path || note.folderPath.indexOf(prefix) === 0; }) ||
      state.folders.some(function (item) { return item.path !== folder.path && item.path.indexOf(prefix) === 0; });
  }

  function recordForRedo(action) {
    const record = cloneRecord(action.record);
    delete record.recordChangeTag;
    delete record.created;
    delete record.modified;
    delete record.deleted;
    const content = action.content;
    if (content && isNativeModelRecord(record, "CapturedNote")) {
      setField(record, "text", String(content.body || ""));
      setNullableField(record, "text_ckAsset", null);
      setNullableField(record, "userTitle", content.userTitle || null);
      setField(record, "modifiedAt", new Date());
    } else if (content && record.recordType === "ArborNote") {
      const markdown = normalizedTitle(content.title) + "\n\n" + String(content.body || "");
      setField(record, "body", markdown);
      setNullableField(record, "bodyAsset", null);
      setField(record, "bodyStorageRaw", "inline");
      setField(record, "contentFingerprint", "");
      setField(record, "modifiedAt", new Date());
    }
    if (record.fields) {
      delete record.fields.CD_text_ckAsset;
      delete record.fields.text_ckAsset;
      if (content && record.recordType === "ArborNote") delete record.fields.bodyAsset;
    }
    return record;
  }

  async function deleteHistoryRecord(record, context) {
    assertHistoryContext(context);
    if (typeof context.database.deleteRecords !== "function") throw new Error("This CloudKit connection cannot safely undo creation yet.");
    const response = assertResponse(await context.database.deleteRecords([record], { zoneID: historyZoneID(context) }));
    assertHistoryContext(context);
    return response;
  }

  async function applyCreatedRecordHistory(action, direction, context) {
    assertHistoryContext(context);
    // An immediate second Undo follows Format list before its inverse reaches
    // storage. Verify Create against that saved inverse, on the same record.
    if (direction === "undo" && action.beforePendingEdits && state.selectedRecordName === action.target) {
      await flushSave();
      assertHistoryContext(context);
      if (state.dirty || pendingEditFor(action.target)) throw new Error("Waiting for this note’s edits to save before undoing its creation.");
    }
    const latest = await fetchLatestHistoryRecord(action.target, context);
    if (direction === "undo") {
      if (!latest) return;
      if (action.signature && !signaturesEqual(await createdRecordSignature(latest), action.signature)) {
        assertHistoryContext(context);
        return historyConflict(action, "This item changed in iCloud. Its undo history was cleared to protect the newer version.");
      }
      assertHistoryContext(context);
      if (action.signature && action.signature.kind === "folder" && folderHasChildren(action)) {
        throw new Error("Move the folder’s contents before undoing its creation.");
      }
      await deleteHistoryRecord(latest, context);
      state.records.delete(action.target);
      state.bodyCache.delete(action.target);
      syncDerivedCollections();
    } else {
      if (latest) {
        if (action.signature && signaturesEqual(await createdRecordSignature(latest), action.signature)) return;
        return historyConflict(action, "An item with this identity changed in iCloud. Redo was stopped to protect it.");
      }
      const record = recordForRedo(action);
      if (action.content && record.recordType === "ArborNote") {
        const markdown = normalizedTitle(action.content.title) + "\n\n" + String(action.content.body || "");
        setField(record, "contentFingerprint", await fingerprint(markdown));
      }
      assertHistoryContext(context);
      const response = assertResponse(await saveToDatabase(record, context));
      assertHistoryContext(context);
      const saved = response.records && response.records[0] ? response.records[0] : record;
      state.records.set(saved.recordName, saved);
      if (action.content) state.bodyCache.set(saved.recordName, state.nativeSchema
        ? String(action.content.body || "")
        : normalizedTitle(action.content.title) + "\n\n" + String(action.content.body || ""));
      syncDerivedCollections();
    }
    closeNoteActions();
    restoreHistoryNavigation(direction === "undo" ? action.navigationBefore : action.navigationAfter);
    if (direction === "redo" && action.content?.listLiteral && state.selectedRecordName === action.target) {
      const body = $("note-body");
      const block = renderEditorHistoryBody(body, action.content);
      if (block) {
        body.focus({ preventScroll: true });
        window.getSelection().collapse(block, block.length);
      }
    }
  }

  async function applyHistoryAction(action, direction, context) {
    assertHistoryContext(context);
    if (action.kind === "rich-editor") {
      const id = action.target.slice("rich-note-".length);
      if (!richLibrary?.current() || !await openRichComposition(id, undefined, ++noteOpenRequest)) {
        throw new Error("Open this rich note to replay its edit.");
      }
      assertHistoryContext(context);
      if (activeRichNote?.id !== id || !state.editor?.canPaintRich()) throw new Error("Finish editing before using Undo or Redo.");
      const expected = direction === "undo" ? action.after : action.before;
      const desired = direction === "undo" ? action.before : action.after;
      state.editor.replaceRichDocument(activeRichNote.restore(expected, desired));
      return;
    }
    if (action.kind === "editor") return applyEditorHistory(action, direction, context);
    if (action.kind === "record-patch") return applyRecordPatchHistory(action, direction, context);
    if (action.kind === "folder-change") return applyFolderChangeHistory(action, direction, context);
    if (action.kind === "created-record") return applyCreatedRecordHistory(action, direction, context);
    if (action.kind === "preferences") {
      applyPreferences(direction === "undo" ? action.before : action.after);
      return;
    }
    throw new Error("Arbor cannot replay this action yet.");
  }

  function performHistoryCommand(direction) {
    if (sharedPage) { sharedNoteDialog?.undoRedo(direction); return; }
    const requestedHistory = state.undoHistory;
    const requestedSession = state.accountSession;
    const requestedDatabase = state.database;
    const requestedAccountKey = state.undoHistoryAccountKey;
    const execute = async function () {
      const history = requestedHistory;
      if (!history || state.undoHistory !== history || state.accountSession !== requestedSession ||
          state.database !== requestedDatabase || state.undoHistoryAccountKey !== requestedAccountKey ||
          !requestedDatabase || state.accountCacheSuspended) return false;
      const context = {
        session: requestedSession,
        accountKey: requestedAccountKey,
        history: history,
        database: requestedDatabase,
        nativeSchema: state.nativeSchema,
        nativeZoneID: state.nativeZoneID
      };
      const apply = async function (action, command) {
        assertHistoryContext(context);
        await applyHistoryAction(action, command, context);
        assertHistoryContext(context);
      };
      try {
        // If the first format was already undone, the next action is Create
        // even while its first save is debounced. Never undo an unrelated item.
        if (direction === "undo" && pendingListCreationIsNext(history)) {
          const target = state.selectedRecordName;
          await flushSave();
          assertHistoryContext(context);
          if (state.selectedRecordName !== target || state.pendingNewNoteRecords.has(target)) return false;
        }
        const action = direction === "undo" ? history.peekUndo() : history.peekRedo();
        if (!action) return false;
        if (direction === "undo") await history.undo(apply);
        else await history.redo(apply);
        if (action) showToast((direction === "undo" ? "Undid " : "Redid ") + String(action.label || "change").toLocaleLowerCase() + ".");
        return true;
      } catch (error) {
        showToast(readableError(error), true);
        return false;
      }
    };
    const previous = state.historyCommandPromise || Promise.resolve();
    const command = previous.catch(function () {}).then(execute);
    state.historyCommandPromise = command;
    updateUndoControls();
    const clear = function () {
      if (state.historyCommandPromise !== command) return;
      state.historyCommandPromise = null;
      updateUndoControls();
    };
    command.then(clear, clear);
    return command;
  }

  function setMobileNavigationOpen(open) {
    const wasOpen = frame.classList.contains("sidebar-open");
    const expanded = Boolean(open);
    const isDrawerLayout = overlayNavigation.matches;
    const sidebar = $("sidebar");
    const scrim = $("mobile-sidebar-scrim");
    const notesTrigger = $("mobile-menu-button");
    const arborsTrigger = $("arbors-workspace").querySelector(".arbors-beta-menu");
    const trigger = frame.classList.contains("is-arbors-open") ? arborsTrigger : notesTrigger;
    frame.classList.toggle("mobile-sidebar-open", expanded);
    frame.classList.toggle("sidebar-open", expanded);
    if (sidebar) sidebar.inert = isDrawerLayout && !expanded;
    if (scrim) {
      scrim.inert = !isDrawerLayout || !expanded;
      scrim.setAttribute("aria-hidden", String(!isDrawerLayout || !expanded));
    }
    for (const button of [notesTrigger, arborsTrigger]) {
      button.setAttribute("aria-expanded", String(isDrawerLayout && expanded));
      button.setAttribute("aria-label", isDrawerLayout && expanded ? "Close navigation" : "Open navigation");
    }
    if (!isDrawerLayout) return;
    updateSidebarBrand(expanded, expanded ? "Close navigation" : "Open navigation");
    if (expanded) {
      window.requestAnimationFrame(function () {
        const first = $("all-notes-button");
        if (first) first.focus({ preventScroll: true });
      });
    } else if (wasOpen && trigger) {
      trigger.focus({ preventScroll: true });
    }
  }

  function closeMobileNavigation() { setMobileNavigationOpen(false); }

  function synchronizeMobileNavigationBreakpoint() {
    const isDrawerLayout = overlayNavigation.matches;
    const expanded = isDrawerLayout && frame.classList.contains("sidebar-open");
    setMobileNavigationOpen(expanded);
    applyLayout();
  }

  const focusStack = [];

  function pushFocus() {
    const node = document.activeElement;
    focusStack.push(node && node !== document.body ? node : null);
  }

  function popFocus(fallback) {
    const node = focusStack.pop();
    if (node && node.isConnected) node.focus();
    else if (fallback && fallback.focus) fallback.focus();
  }

  function isTypingTarget(target) {
    if (!target || target.nodeType !== 1) return false;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (target.isContentEditable) return true;
    return Boolean(target.closest && target.closest("[contenteditable='true']"));
  }

  function isNativeTextEditingTarget(target) {
    if (!target || target.nodeType !== 1) return false;
    if (target.tagName === "TEXTAREA" || target.isContentEditable || (target.closest && target.closest("[contenteditable='true']"))) return true;
    if (target.tagName !== "INPUT") return false;
    return !["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"].includes(String(target.type || "text").toLowerCase());
  }

  function listNavigationAllowed(target) {
    if (!target || target === document.body || target === document.documentElement) return true;
    if (target.closest && target.closest("#sidebar, #note-actions-button, #about-note-panel, .settings-window, .settings-backdrop, .pane-resizer, dialog, .shortcut-sheet")) return false;
    return true;
  }

  function focusableIn(container) {
    return Array.from(container.querySelectorAll("button, [href], input, select, textarea, summary, [tabindex]")).filter(function (el) {
      if (el.disabled || el.tabIndex < 0) return false;
      if (el.closest("[hidden], [inert]") || !el.getClientRects().length) return false;
      const style = window.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden";
    });
  }

  function trapFocus(event, container) {
    if (event.key !== "Tab" || !container) return;
    const items = focusableIn(container);
    if (!items.length) { event.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const outside = !container.contains(active);
    if (event.shiftKey && (active === first || outside)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || outside)) { event.preventDefault(); first.focus(); }
  }

  function clearSettingsSearch() {
    $("settings-search").value = "";
    const results = $("settings-search-results");
    results.replaceChildren();
    results.hidden = true;
    $("settings-modal").querySelector(".settings-sections").hidden = false;
  }

  function focusSettingsStart() {
    const selected = $("settings-modal").querySelector(".settings-sections button.is-selected");
    if (selected) selected.focus();
  }

  function accountPhotoSession() {
    const account = sharedNoteSession();
    return account?.transport?.hasToken() ? account : null;
  }

  function showSidebarProfilePhoto(url) {
    const photo = $("settings-avatar-photo");
    photo.hidden = !url;
    $("settings-avatar-fallback").toggleAttribute("hidden", Boolean(url));
    if (url) photo.src = url;
    else photo.removeAttribute("src");
  }

  async function refreshAccountProfilePhoto(oncePerSession = false) {
    if (oncePerSession && !accountPhotoSession()) return;
    try {
      const { bindAccountProfilePhoto, createAccountProfilePhoto } = await import("./account-profile-photo.mjs");
      accountPhotoControls ||= bindAccountProfilePhoto(
        $("settings-profile-photo"),
        accountPhotoSession,
        (account, current) => createAccountProfilePhoto(new window.ArborCloudKitWebServices.CloudKitEncryptedWebServices({
          containerIdentifier: config.containerIdentifier,
          environment: config.environment,
          apiToken: account.apiToken,
          authTokenStore: account.transport.authTokenStore,
          fetchImpl: account.transport.fetch,
        }), current, account.accountID),
        showSidebarProfilePhoto
      );
      void accountPhotoControls.refresh(oncePerSession);
    } catch (_) {
      $("settings-profile-photo-status").textContent = "Couldn’t open profile photos. Reopen Account to try again.";
    }
  }

  function openSettings() {
    syncArborsBetaUI();
    $("settings-open-setup").disabled = !state.database && !state.demo;
    const modal = $("settings-modal");
    if (!modal.hidden) { focusSettingsStart(); return; }
    $("export-note-markdown").disabled = !state.selectedRecordName && !activeRichNote;
    $("export-folder-markdown").disabled = !state.selectedFolder || state.showingArchive;
    pushFocus();
    renderRecoveredEdits();
    renderSettingsShortcuts();
    syncAutoFilingControls();
    setMotionVisibility(modal, true);
    document.body.classList.add("settings-open");
    frame.inert = true;
    focusSettingsStart();
    if (!$("settings-page-account").hidden) void refreshAccountProfilePhoto();
  }

  function closeSettings(afterClose) {
    filingUI?.closePreview();
    const modal = $("settings-modal");
    if (modal.hidden) return;
    state.shortcutRecordingId = "";
    document.body.classList.remove("settings-open");
    setMotionVisibility(modal, false, function () {
      if (!$("settings-page-release-notes").hidden) {
        $("settings-page-release-notes").hidden = true;
        $("settings-page-general").hidden = false;
        $("settings-content").scrollTop = 0;
      }
      clearSettingsSearch();
      frame.inert = false;
      popFocus($("settings-open"));
      if (typeof afterClose === "function") afterClose();
    });
  }

  function renderShortcutHelp() {
    const api = window.ArborShortcuts;
    const body = $("shortcut-help-rows");
    if (!api || !body) return;
    const apple = api.usesCommandModifier((navigator.platform || "") + " " + (navigator.userAgent || ""));
    body.replaceChildren();
    api.shortcutHelpRows(apple, state.shortcutBindings).forEach(function (row) {
      const tr = document.createElement("tr");
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = row.label;
      const keys = document.createElement("td");
      keys.textContent = row.chords.join("  or  ");
      tr.append(name, keys);
      body.appendChild(tr);
    });
    updateUndoControls();
  }

  function shortcutPlatformIsApple() {
    const api = window.ArborShortcuts;
    return Boolean(api && api.usesCommandModifier((navigator.platform || "") + " " + (navigator.userAgent || "")));
  }

  function setShortcutSyncStatus(message, error) {
    state.shortcutSyncStatus = String(message || "");
    state.shortcutSyncError = error ? String(error) : null;
    const status = $("settings-shortcut-status");
    if (status) {
      status.textContent = state.shortcutSyncStatus;
      status.dataset.state = error ? "error" : "ready";
      if (error) status.title = error;
      else status.removeAttribute("title");
    }
  }

  function renderSettingsShortcuts() {
    const api = window.ArborShortcuts;
    const list = $("settings-shortcut-rows");
    if (!api || !list) return;
    const apple = shortcutPlatformIsApple();
    const query = String($("settings-shortcut-search") && $("settings-shortcut-search").value || "").trim().toLowerCase();
    list.replaceChildren();
    api.shortcutHelpRows(apple, state.shortcutBindings).forEach(function (row) {
      const chord = row.chords.join(" or ");
      if (query && !(row.label + " " + row.id + " " + chord).toLowerCase().includes(query)) return;
      const line = document.createElement("div");
      line.className = "settings-shortcut-row";
      const label = document.createElement("span");
      label.textContent = row.label;
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.shortcutId = row.id;
      button.classList.toggle("is-recording", state.shortcutRecordingId === row.id);
      button.textContent = state.shortcutRecordingId === row.id ? "Press shortcut…" : chord;
      button.setAttribute("aria-label", state.shortcutRecordingId === row.id ? "Recording a shortcut for " + row.label + ". Press Escape to cancel." : "Change shortcut for " + row.label + ": " + chord);
      line.append(label, button);
      list.appendChild(line);
    });
    if (!list.childElementCount) {
      const empty = document.createElement("p");
      empty.className = "settings-shortcut-empty";
      empty.textContent = query ? "No Arbor commands match that search." : "No shortcut commands are available.";
      list.appendChild(empty);
    }
    const reset = $("settings-shortcut-reset");
    if (reset) reset.disabled = !state.shortcutOperations.some(function (operation) { return !operation.reset; });
    setShortcutSyncStatus(state.shortcutSyncStatus, state.shortcutSyncError);
  }

  function persistShortcutOperations() {
    if (state.demo || !state.connectionUserID || !state.shortcutStorageKey) return false;
    try {
      window.localStorage.setItem(state.shortcutStorageKey, JSON.stringify(state.shortcutOperations));
      return true;
    } catch (_) {
      return false;
    }
  }

  function applyShortcutOperations(operations) {
    const api = window.ArborShortcuts;
    state.shortcutOperations = keyboardShortcutPreferences.normalizeOperations(operations);
    state.shortcutBindings = api ? api.resolveShortcutBindings(state.shortcutOperations) : [];
    persistShortcutOperations();
    renderSettingsShortcuts();
  }

  function saveShortcutOperation(id, binding, reset) {
    const timestamps = state.shortcutOperations.map(function (operation) { return operation.modifiedAt; });
    const newest = timestamps.length ? Math.max.apply(Math, timestamps) : 0;
    const operation = keyboardShortcutPreferences.createOperation(id, binding, reset, newest + 1);
    applyShortcutOperations(keyboardShortcutPreferences.mergeOperations(state.shortcutOperations, [operation]));
    if (state.demo) {
      setShortcutSyncStatus("Preview only. Shortcut changes reset when you reload.");
      return;
    }
    setShortcutSyncStatus("Saved on this browser. Syncing with iCloud…");
    if (state.database && !state.accountCacheSuspended) syncKeyboardShortcutPreferences(state.accountSession);
  }

  async function syncKeyboardShortcutPreferences(session) {
    if (state.demo) return true;
    if (!state.database || state.accountCacheSuspended || session !== state.accountSession || !keyboardShortcutSync) return false;
    if (state.shortcutSyncPromise) return state.shortcutSyncPromise;
    const database = state.database;
    const run = (async function () {
      try {
        const result = await keyboardShortcutSync.synchronize(database, state.shortcutOperations);
        if (session !== state.accountSession || database !== state.database) return false;
        const merged = keyboardShortcutPreferences.mergeOperations(result.operations || [], state.shortcutOperations);
        const hasPending = !keyboardShortcutPreferences.sameSnapshot(merged, result.operations || []);
        applyShortcutOperations(merged);
        setShortcutSyncStatus(hasPending ? "Synced newer changes; sending the latest shortcut edit…" : "Synced with your Apple Account.");
        if (hasPending) window.setTimeout(function () { syncKeyboardShortcutPreferences(session); }, 0);
        return !hasPending;
      } catch (error) {
        if (session !== state.accountSession || database !== state.database) return false;
        setShortcutSyncStatus("Saved on this browser. Waiting for iCloud.", readableError(error));
        renderSettingsShortcuts();
        return false;
      }
    })();
    state.shortcutSyncPromise = run.finally(function () {
      state.shortcutSyncPromise = null;
      renderSettingsShortcuts();
    });
    return state.shortcutSyncPromise;
  }

  function beginShortcutRecording(id) {
    state.shortcutRecordingId = id;
    setShortcutSyncStatus("Press the key combination you want. Press Escape to cancel.");
    renderSettingsShortcuts();
    const button = Array.from($("settings-shortcut-rows").querySelectorAll("[data-shortcut-id]")).find(function (item) { return item.dataset.shortcutId === id; });
    if (button) button.focus();
  }

  function openShortcutHelp() {
    renderShortcutHelp();
    const dialog = $("shortcut-help");
    if (!dialog.open) {
      window.clearTimeout(shortcutCloseTimer);
      shortcutCloseTimer = 0;
      dialog.classList.remove("is-closing");
      dialog.showModal();
    }
    $("shortcut-help-close").focus();
  }

  function closeShortcutHelp() {
    const dialog = $("shortcut-help");
    if (!dialog.open || dialog.classList.contains("is-closing")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dialog.close();
      return;
    }
    dialog.classList.add("is-closing");
    const card = dialog.querySelector(".shortcut-sheet-card");
    const durationValue = getComputedStyle(document.documentElement).getPropertyValue("--motion-fade-duration").trim();
    const duration = Number.parseFloat(durationValue) * (durationValue.endsWith("ms") ? 1 : 1000);
    const finishClose = function () {
      if (!dialog.open || !dialog.classList.contains("is-closing")) return;
      window.clearTimeout(shortcutCloseTimer);
      shortcutCloseTimer = 0;
      dialog.classList.remove("is-closing");
      dialog.close();
    };
    const onAnimationEnd = function (event) {
      if (event.animationName !== "arbor-shortcut-sheet-exit") return;
      card.removeEventListener("animationend", onAnimationEnd);
      finishClose();
    };
    card.addEventListener("animationend", onAnimationEnd);
    shortcutCloseTimer = window.setTimeout(finishClose, (Number.isFinite(duration) && duration > 0 ? duration : 200) + 100);
  }

  function toggleShortcutHelp() {
    if ($("shortcut-help").open) closeShortcutHelp();
    else openShortcutHelp();
  }

  function surfaceBlocksCommands() {
    return !$("settings-modal").hidden || $("shortcut-help").open || $("capture-dialog").open || $("search-dialog").open || $("folder-archive-dialog").open;
  }

  function closeNoteActions(restoreFocus) {
    const menu = $("note-action-menu");
    if (menu) setMotionVisibility(menu, false);
    closeFolderSubmenu(false);
    setMotionVisibility($("note-context-menu"), false);
    const trigger = $("note-actions-button");
    if (trigger) trigger.setAttribute("aria-expanded", String(Boolean($("about-note-panel") && $("about-note-panel").classList.contains("is-open"))));
    document.querySelectorAll(".note-row[aria-expanded='true']").forEach(function (row) { row.setAttribute("aria-expanded", "false"); });
    const invoker = state.actionMenuInvoker;
    state.actionMenuRecordName = null;
    state.actionMenuInvoker = null;
    state.actionMenuSelection = false;
    if (restoreFocus && invoker && invoker.isConnected && typeof invoker.focus === "function") invoker.focus();
  }

  function openNoteActionMenu(recordName, clientX, clientY, invoker) {
    const note = state.notes.find(function (item) { return item.recordName === recordName; });
    if (!note) return;
    closeNoteActions(false);
    const menu = $("note-action-menu");
    const archived = isArchived(note.record);
    state.actionMenuRecordName = recordName;
    state.actionMenuInvoker = invoker || document.activeElement;
    $("note-open-button").hidden = state.selectedRecordName === recordName;
    $("folder-action").hidden = archived;
    $("folder-select").innerHTML = '<option value="">Unfiled</option>' + state.folders.map(function (folder) {
      return '<option value="' + escapeHTML(folder.path) + '">' + escapeHTML(folder.path) + "</option>";
    }).join("");
    $("folder-select").value = note.folderPath || "";
    $("star-button").hidden = state.nativeSchema || archived;
    $("star-button").classList.toggle("is-starred", note.starred);
    $("star-button").textContent = note.starred ? "Unstar note" : "Star note";
    $("archive-note-button").textContent = archived ? "Restore from Archive" : "Move to Archive";
    $("archive-note-button").setAttribute("aria-label", archived ? "Restore note from Archive" : "Move note to Archive");
    setMotionVisibility(menu, true);
    const zoom = Number.parseFloat(getComputedStyle(document.body).zoom) || 1;
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const maxLeft = Math.max(8, window.innerWidth / zoom - width - 8);
    const maxTop = Math.max(8, window.innerHeight / zoom - height - 8);
    menu.style.left = Math.max(8, Math.min(maxLeft, Number(clientX || 8) / zoom)) + "px";
    menu.style.top = Math.max(8, Math.min(maxTop, Number(clientY || 8) / zoom)) + "px";
    const firstControl = Array.from(menu.querySelectorAll("select, button")).find(function (control) { return control.getClientRects().length > 0; });
    if (firstControl) firstControl.focus();
    const row = document.getElementById("note-row-" + String(recordName).replace(/[^A-Za-z0-9_-]/g, ""));
    if (row) row.setAttribute("aria-expanded", "true");
    if (state.selectedRecordName === recordName) $("note-actions-button").setAttribute("aria-expanded", String(Boolean($("about-note-panel") && $("about-note-panel").classList.contains("is-open"))));
  }

  function closeFolderSubmenu(restoreFocus) {
    const submenu = $("note-folder-submenu");
    if (submenu) setMotionVisibility(submenu, false);
    coverNoteContextMenu(false);
    const trigger = $("context-move-folder");
    if (trigger) {
      trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus && !trigger.hidden && typeof trigger.focus === "function" && document.activeElement !== trigger) {
        trigger.dataset.suppressOpenOnFocus = "true";
        trigger.focus();
      }
    }
  }

  function coverNoteContextMenu(covered) {
    const menu = $("note-context-menu");
    if (!menu || menu.classList.contains("is-covered") === covered) return;
    menu.classList.toggle("is-covered", covered);
    menu.inert = covered;
    menu.setAttribute("aria-hidden", String(covered));
  }

  function positionNoteContextMenu(menu, clientX, clientY) {
    const zoom = Number.parseFloat(getComputedStyle(document.body).zoom) || 1;
    const inset = 12;
    const x = clientX ?? (Number.parseFloat(menu.style.left) || 0) * zoom;
    const y = clientY ?? (Number.parseFloat(menu.style.top) || 0) * zoom;
    menu.style.left = Math.max(inset, Math.min(x, window.innerWidth - menu.offsetWidth * zoom - inset)) / zoom + "px";
    menu.style.top = Math.max(inset, Math.min(y, window.innerHeight - menu.offsetHeight * zoom - inset)) / zoom + "px";
  }

  function positionFolderSubmenu(allowReplace = true) {
    const menu = $("note-context-menu");
    const trigger = $("context-move-folder");
    const submenu = $("note-folder-submenu");
    if (!menu || !trigger || !submenu || submenu.hidden) return;
    const zoom = Number.parseFloat(getComputedStyle(document.body).zoom) || 1;
    const menuLeft = (Number.parseFloat(menu.style.left) || 0) * zoom;
    const menuTop = (Number.parseFloat(menu.style.top) || 0) * zoom;
    const menuWidth = menu.offsetWidth * zoom;
    const triggerTop = menuTop + (trigger.offsetTop - menu.scrollTop) * zoom;
    const width = submenu.offsetWidth * zoom;
    const gap = 10;
    const inset = 12;
    const leftOption = menuLeft - width - gap;
    const rightOption = menuLeft + menuWidth + gap;
    const canPlaceLeft = leftOption >= inset;
    const canPlaceRight = rightOption + width <= window.innerWidth - inset;
    const replace = window.matchMedia("(any-pointer: coarse)").matches || (!canPlaceLeft && !canPlaceRight);
    if (replace && !allowReplace) return false;
    submenu.dataset.placement = replace ? "replace" : "side";
    $("context-folder-back").hidden = !replace;
    const height = submenu.offsetHeight * zoom;
    const left = Math.max(inset, Math.min(replace ? menuLeft : (canPlaceRight ? rightOption : leftOption), window.innerWidth - width - inset));
    const top = Math.max(inset, Math.min(replace ? menuTop : triggerTop, window.innerHeight - height - inset));
    submenu.style.left = left / zoom + "px";
    submenu.style.top = top / zoom + "px";
    const moveFocus = replace && menu.contains(document.activeElement);
    coverNoteContextMenu(replace);
    if (moveFocus) $("context-folder-back").focus({ preventScroll: true });
    return true;
  }

  function openFolderSubmenu(focusFirst) {
    const trigger = $("context-move-folder");
    const submenu = $("note-folder-submenu");
    if (!trigger || trigger.hidden || !submenu || $("note-context-menu").hidden) return;
    if (!focusFirst && window.matchMedia("(any-pointer: coarse)").matches) return;
    trigger.setAttribute("aria-expanded", "true");
    setMotionVisibility(submenu, true);
    if (!positionFolderSubmenu(focusFirst)) {
      closeFolderSubmenu(false);
      return;
    }
    if (focusFirst) {
      const first = submenu.querySelector('[role="menuitem"]:not([hidden])');
      if (first) first.focus();
    }
  }

  function closeFolderContextMenu(restoreFocus) {
    const menu = $("folder-context-menu");
    const submenu = $("folder-move-submenu");
    if (!menu || menu.hidden) return;
    setMotionVisibility(submenu, false);
    $("folder-context-move").setAttribute("aria-expanded", "false");
    setMotionVisibility(menu, false);
    const invoker = folderActionInvoker;
    folderActionPath = "";
    folderActionInvoker = null;
    if (restoreFocus) focusFolderRow(invoker, folderActionFromKeyboard);
  }

  function positionFolderMoveSubmenu() {
    const menu = $("folder-context-menu");
    const trigger = $("folder-context-move");
    const submenu = $("folder-move-submenu");
    if (!menu || menu.hidden || !trigger || trigger.hidden || !submenu || submenu.hidden) return;
    const zoom = Number.parseFloat(getComputedStyle(document.body).zoom) || 1;
    const menuLeft = (Number.parseFloat(menu.style.left) || 0) * zoom;
    const menuTop = (Number.parseFloat(menu.style.top) || 0) * zoom;
    const menuWidth = menu.offsetWidth * zoom;
    const menuHeight = menu.offsetHeight * zoom;
    const triggerTop = menuTop + trigger.offsetTop * zoom;
    const width = submenu.offsetWidth * zoom;
    const height = submenu.offsetHeight * zoom;
    const gap = 8;
    const leftOption = menuLeft - width - gap;
    const rightOption = menuLeft + menuWidth + gap;
    const canPlaceLeft = leftOption >= 8;
    const canPlaceRight = rightOption + width <= window.innerWidth - 8;
    let left;
    let top;
    if (!canPlaceLeft && !canPlaceRight) {
      submenu.dataset.placement = "below";
      left = Math.max(8, Math.min(menuLeft, window.innerWidth - width - 8));
      top = menuTop + menuHeight + gap;
      if (top + height > window.innerHeight - 8) top = menuTop - height - gap;
    } else {
      submenu.dataset.placement = "side";
      left = canPlaceRight ? rightOption : leftOption;
      top = triggerTop;
    }
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - height - 8));
    submenu.style.left = left / zoom + "px";
    submenu.style.top = top / zoom + "px";
  }

  function openFolderMoveSubmenu(focusFirst) {
    const menu = $("folder-context-menu");
    const trigger = $("folder-context-move");
    const submenu = $("folder-move-submenu");
    const source = folderActionPath;
    if (!source || !menu || menu.hidden || !submenu) return;
    const sourceParent = parentPath(source);
    const blocked = new Set(folderSubtreePaths(source));
    const folders = state.folders.filter(function (folder) { return !blocked.has(folder.path) && folder.path !== sourceParent; });
    const leafNames = new Map();
    folders.forEach(function (folder) {
      const leaf = folder.path.split("/").pop();
      leafNames.set(leaf, (leafNames.get(leaf) || 0) + 1);
    });
    const destinations = [{ path: "", label: "All Notes", depth: 0, count: state.notes.filter(function (note) { return !isArchived(note.record) && !note.folderPath; }).length }].concat(folders.map(function (folder) {
      const depth = Math.max(0, folder.path.split("/").length - 1);
      const leaf = folder.path.split("/").pop();
      const count = state.notes.filter(function (note) {
        return !isArchived(note.record) && (note.folderPath === folder.path || note.folderPath.indexOf(folder.path + "/") === 0);
      }).length;
      return { path: folder.path, label: leafNames.get(leaf) > 1 ? folder.path : leaf, depth: depth, count: count };
    }));
    submenu.replaceChildren();
    destinations.forEach(function (destination) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "note-folder-item";
      button.setAttribute("role", "menuitem");
      button.tabIndex = -1;
      button.dataset.folderDestination = destination.path;
      button.dataset.depth = String(destination.depth);
      button.style.paddingLeft = "calc(var(--space-3) + " + destination.depth + "rem)";
      const label = document.createElement("span");
      label.textContent = destination.label;
      button.appendChild(label);
      const count = document.createElement("span");
      count.className = "note-folder-item-count";
      count.textContent = String(destination.count);
      button.appendChild(count);
      submenu.appendChild(button);
    });
    if (!destinations.length) {
      const empty = document.createElement("div");
      empty.className = "note-folder-empty";
      empty.textContent = "No available folders.";
      submenu.appendChild(empty);
    }
    trigger.setAttribute("aria-expanded", "true");
    setMotionVisibility(submenu, true);
    positionFolderMoveSubmenu();
    if (focusFirst) {
      const first = submenu.querySelector('[role="menuitem"]');
      if (first) first.focus();
    }
  }

  function openFolderContextMenu(path, clientX, clientY, invoker, fromKeyboard = false) {
    clearFolderDropTarget();
    closeNoteActions(false);
    closeFolderContextMenu(false);
    folderActionPath = path || "";
    folderActionInvoker = invoker || document.activeElement;
    folderActionFromKeyboard = fromKeyboard;
    const menu = $("folder-context-menu");
    const hasFolder = Boolean(folderActionPath);
    $("folder-context-create").hidden = hasFolder;
    $("folder-context-subfolder").hidden = !hasFolder;
    $("folder-context-rename").hidden = !hasFolder;
    $("folder-context-move").hidden = !hasFolder;
    $("folder-context-archive").hidden = !hasFolder;
    $("folder-context-move").setAttribute("aria-expanded", "false");
    setMotionVisibility($("folder-move-submenu"), false);
    setMotionVisibility(menu, true);
    const zoom = Number.parseFloat(getComputedStyle(document.body).zoom) || 1;
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const maxLeft = Math.max(8, window.innerWidth / zoom - width - 8);
    const maxTop = Math.max(8, window.innerHeight / zoom - height - 8);
    menu.style.left = Math.max(8, Math.min(maxLeft, Number(clientX || 8) / zoom)) + "px";
    menu.style.top = Math.max(8, Math.min(maxTop, Number(clientY || 8) / zoom)) + "px";
    const first = menu.querySelector('[role="menuitem"]:not([hidden]):not(:disabled)');
    if (first) first.focus({ preventScroll: true });
  }

  function openNoteContextMenu(recordName, clientX, clientY, invoker) {
    const note = state.notes.find(function (item) { return item.recordName === recordName; }) ||
      (config.adaptiveFilingEnabled === true && richLibrary?.notes.get(recordName));
    if (!note || note.rich && note.shared !== false) return;
    closeNoteActions(false);
    const menu = $("note-context-menu");
    const submenu = $("note-folder-submenu");
    const folderButton = $("context-move-folder");
    const archiveButton = $("context-archive-note");
    const openButton = $("context-open-note");
    const archived = isArchived(note.record);
    const fromRail = Boolean(invoker && invoker.classList.contains("note-card"));
    const selected = fromRail && state.noteSelectionSelectedIDs.has(recordName);
    if (fromRail && !selected && noteSelection.snapshot().active) {
      if (state.noteSelectionBusy) return;
      exitNoteSelection();
    }
    state.actionMenuRecordName = recordName;
    state.actionMenuInvoker = invoker || document.activeElement;
    state.actionMenuSelection = selected;
    menu.setAttribute("aria-label", selected ? "Selected note actions" : "Note actions");
    openButton.hidden = selected;
    folderButton.hidden = archived;
    folderButton.disabled = selected && (state.noteSelectionBusy || !state.database);
    archiveButton.hidden = selected || !!note.rich;
    $("context-select-note").hidden = selected || !fromRail || !!note.rich;
    $("context-select-note").disabled = state.noteSelectionBusy;
    const scope = noteSelection.snapshot();
    const selectAll = $("note-selection-select-all");
    selectAll.hidden = !selected || scope.selectedIds.length === scope.scopeIds.length;
    selectAll.disabled = state.noteSelectionBusy;
    $("note-selection-done").hidden = !selected;
    $("note-selection-done").disabled = state.noteSelectionBusy;
    for (const id of ["note-selection-new-folder", "note-selection-delete"]) {
      const action = $(id);
      action.hidden = !selected || archived;
      action.disabled = state.noteSelectionBusy || !state.database;
    }
    folderButton.setAttribute("aria-expanded", "false");
    const openLabel = state.preferences.tabsEnabled ? "Open in New Tab" : "Open Note";
    openButton.querySelector("span").textContent = openLabel;
    openButton.setAttribute("aria-label", openLabel);
    archiveButton.querySelector("span").textContent = archived ? "Restore from Archive" : "Move to Archive";
    archiveButton.setAttribute("aria-label", archived ? "Restore note from Archive" : "Move note to Archive");
    const folders = state.folders.slice().sort(function (left, right) { return left.path.localeCompare(right.path); });
    const leafNames = new Map();
    folders.forEach(function (folder) {
      const name = folder.path.split("/").pop();
      leafNames.set(name, (leafNames.get(name) || 0) + 1);
    });
    const rootDestination = selected || note.rich && note.folderPath ? '<button class="note-folder-item" type="button" role="menuitem" tabindex="-1" data-folder-path=""><span>All Notes</span></button>' : "";
    const back = '<button class="context-menu-item" id="context-folder-back" type="button" role="menuitem" tabindex="-1" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"></path></svg><span>Back to Note Actions</span></button>';
    submenu.innerHTML = back + rootDestination + (folders.length ? folders.map(function (folder) {
      const descendants = folder.path + "/";
      const count = state.notes.filter(function (candidate) {
        return !isArchived(candidate.record) && (candidate.folderPath === folder.path || candidate.folderPath.indexOf(descendants) === 0);
      }).length;
      const leaf = folder.path.split("/").pop();
      const label = leafNames.get(leaf) > 1 ? folder.path : leaf;
      const depth = Math.max(0, folder.path.split("/").length - 1);
      const current = !selected && note.folderPath === folder.path ? ' aria-current="true"' : "";
      return '<button class="note-folder-item" type="button" role="menuitem" tabindex="-1" data-depth="' + depth + '" style="padding-left:calc(var(--space-3) + ' + depth + 'rem)" data-folder-path="' + escapeHTML(folder.path) + '"' + current + '><span>' + escapeHTML(label) + '</span><span class="note-folder-item-count">' + count + '</span></button>';
    }).join("") : selected ? "" : '<div class="note-folder-empty">No folders yet.</div>');
    setMotionVisibility(submenu, false);
    setMotionVisibility(menu, true);
    menu.scrollTop = 0;
    positionNoteContextMenu(menu, clientX, clientY);
    const row = document.getElementById("note-row-" + String(recordName).replace(/[^A-Za-z0-9_-]/g, ""));
    if (row) row.setAttribute("aria-expanded", "true");
    const first = menu.querySelector('[role="menuitem"]:not([hidden]):not(:disabled)');
    if (first === folderButton) folderButton.dataset.suppressOpenOnFocus = "true";
    if (first) first.focus({ preventScroll: true });
    delete folderButton.dataset.suppressOpenOnFocus;
  }

  function archiveTargetName() {
    const active = document.activeElement;
    if (active && active.closest && active.closest(".note-card")) return active.dataset.recordName;
    return state.selectedRecordName || state.listCursor;
  }

  function dismissTopSurface() {
    if ($("folder-archive-dialog").open) { $("folder-archive-dialog").close(); return true; }
    if ($("shortcut-help").open) { closeShortcutHelp(); return true; }
    if (!$("settings-modal").hidden) { closeSettings(); return true; }
    if ($("capture-dialog").open) { $("capture-dialog").close(); return true; }
    if ($("search-dialog").open) { closeSearchResults(); return true; }
    if (!$("global-search-input").hidden) { collapseSearchField(); return true; }
    const contextMenu = $("note-context-menu");
    if (contextMenu && !contextMenu.hidden) {
      if (!$("note-folder-submenu").hidden) closeFolderSubmenu(true);
      else closeNoteActions(true);
      return true;
    }
    const folderMenu = $("folder-context-menu");
    if (folderMenu && !folderMenu.hidden) {
      if (!$("folder-move-submenu").hidden) {
        setMotionVisibility($("folder-move-submenu"), false);
        $("folder-context-move").setAttribute("aria-expanded", "false");
      } else closeFolderContextMenu(true);
      return true;
    }
    const menu = $("note-action-menu");
    if (menu && !menu.hidden) { closeNoteActions(true); return true; }
    if (frame.classList.contains("has-about-note")) { toggleAboutPanel(false); return true; }
    if (frame.classList.contains("mobile-sidebar-open") || frame.classList.contains("sidebar-open")) {
      closeMobileNavigation();
      return true;
    }
    return false;
  }

  function handleShortcut(event) {
    if ($("folder-create-dialog").open || $("shared-note-dialog").open) return;
    if (event.key === "Tab" && !$("settings-modal").hidden && !$("shortcut-help").open) trapFocus(event, $("settings-modal"));
    const api = window.ArborShortcuts;
    if (state.shortcutRecordingId && api) {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation();
        state.shortcutRecordingId = "";
        setShortcutSyncStatus("Shortcut recording canceled.");
        renderSettingsShortcuts();
        return;
      }
      if (["Alt", "AltGraph", "Control", "Meta", "Shift"].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      const captured = api.captureShortcut(event, shortcutPlatformIsApple());
      if (!captured.binding) {
        setShortcutSyncStatus(captured.error || "Arbor could not record that shortcut.", captured.error);
        return;
      }
      const validation = api.validateShortcut(state.shortcutRecordingId, captured.binding, state.shortcutBindings, shortcutPlatformIsApple());
      if (validation) {
        setShortcutSyncStatus(validation, validation);
        return;
      }
      const id = state.shortcutRecordingId;
      state.shortcutRecordingId = "";
      saveShortcutOperation(id, captured.binding, false);
      setShortcutSyncStatus(state.demo ? "Shortcut changed for this preview." : "Shortcut changed. Syncing with iCloud…");
      renderSettingsShortcuts();
      return;
    }
    if (event.key === "Escape" && !event.isComposing && $("note-context-menu") && !$("note-context-menu").hidden && !$("note-folder-submenu").hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeFolderSubmenu(true);
      return;
    }
    if (!api) {
      if (event.key === "Escape" && !event.isComposing) dismissTopSurface();
      return;
    }
    const target = event.target;
    const id = api.matchArborShortcut(event, {
      applePlatform: api.usesCommandModifier((navigator.platform || "") + " " + (navigator.userAgent || "")),
      bindings: state.shortcutBindings,
      typing: isTypingTarget(target),
      listNavigation: listNavigationAllowed(target)
    });
    if (!id) return;
    if (id === "undo" || id === "redo") {
      const target = event.target;
      if (sharedPage && (target?.id === "note-title" || target?.closest?.("#note-body"))) {
        event.preventDefault();
        sharedNoteDialog?.undoRedo(id);
        return;
      }
      const noteEditor = target && ((target.id === "note-title") || (target.closest && target.closest("#note-body")));
      if (isNativeTextEditingTarget(target) && !noteEditor) return;
      const history = state.undoHistory;
      if (!history || (!state.historyCommandPromise && (id === "undo" ? !history.canUndo && !pendingListCreationIsNext(history) : !history.canRedo))) return;
      event.preventDefault();
      event.stopPropagation();
      performHistoryCommand(id);
      return;
    }
    if (id === "dismiss") {
      if (!$("global-search-input").hidden || $("search-dialog").open) { dismissTopSurface(); event.preventDefault(); return; }
      if (noteSelection.snapshot().active) { exitNoteSelection(); event.preventDefault(); return; }
      if (dismissTopSurface()) event.preventDefault();
      return;
    }
    if (id !== "list-previous" && id !== "list-next" && id !== "open-note") event.preventDefault();
    if (id === "focus-search" && $("search-dialog").open) { openSearch(); return; }
    if (surfaceBlocksCommands() && id !== "help" && id !== "save") return;
    if (id === "help") { toggleShortcutHelp(); return; }
    if (id === "save") { flushSave().catch(function () {}); return; }
    if (id === "new-note") { openCapture(); return; }
    if (id === "new-folder") { createFolder(undefined, { fromKeyboard: true }); return; }
    if (id === "focus-search" && !frame.hidden) { openSearch(); return; }
    if (id === "settings") { openSettings(); return; }
    if (id === "archive-note") { archiveCurrentNote(archiveTargetName()); return; }
    if (id === "list-previous" || id === "list-next") {
      event.preventDefault();
      moveListCursor(id === "list-next" ? 1 : -1);
      return;
    }
    if (id === "open-note") {
      if (target && target.closest && target.closest(".note-card")) return;
      event.preventDefault();
      const notes = orderedVisibleNotes();
      if (!notes.length) return;
      syncListCursor(notes);
      if (state.listCursor) openNote(state.listCursor);
    }
  }

  function wireEvents() {
    $("settings-reorganize").addEventListener("click", () => {
      void filingControlsReady().then(ui => ui.reorganize()).catch(() => showToast("Couldn’t open folder organization.", true));
    });
    for (const id of ["welcome-suggest-folders","settings-suggest-folders"]) {
      $(id).addEventListener("change", event => {
        const enabled = event.currentTarget.checked, account = autoFilingAccountID();
        if (suggestionPreference.write(autoFilingStorage(),account,enabled)) suggestionSessionOptOut = null;
        else {
          if (!enabled) suggestionSessionOptOut = account;
          showToast("This browser couldn’t save the folder suggestion preference.",true);
        }
        syncAutoFilingControls();
        refreshProposals(true);
      });
    }
    for (const id of ["welcome-auto-filing-enabled", "settings-auto-filing-enabled"]) {
      $(id).addEventListener("change", event => saveAutoFilingPreference(event.currentTarget));
    }
    window.addEventListener("storage", event => {
      if (event.key === suggestionPreference.keyForAccount(autoFilingAccountID()) ||
          event.key?.startsWith("arbor.web.folder-proposal.v1." + encodeURIComponent(browserLibraryOwner()) + ".")) {
        syncAutoFilingControls();
        refreshProposals(true);
      }
      if (event.key === autoFilingPreference?.keyForAccount(autoFilingAccountID())) {
        if (event.newValue === "false") filingUI?.stopPending();
        syncAutoFilingControls();
      }
    });
    $("expanded-search-results").addEventListener("pointerdown", function (event) {
      if (!event.isPrimary || event.button !== 0) return;
      const row = event.target.closest("[data-search-note-id]");
      if (row) searchPress = { row: row, session: state.accountSession, pointerId: event.pointerId };
    });
    window.addEventListener("pointerup", releaseSearchPress, true);
    window.addEventListener("pointercancel", releaseSearchPress, true);
    window.addEventListener("blur", releaseSearchPress);

    bindCorrectionPopover();
    wireWelcomeControls();
    wireGlassControls();
    document.addEventListener("keydown", function (event) {
      if (event.key === "Tab" || event.metaKey || event.ctrlKey || event.altKey || !isTypingTarget(event.target)) {
        document.documentElement.classList.add("keyboard-navigation");
      }
    }, true);
    document.addEventListener("pointerdown", function () {
      document.documentElement.classList.remove("keyboard-navigation");
    }, true);

    const richEditorElement = $("rich-editor");
    wireNoteFontControls();
    setAboutTab("information", false);
    $("note-actions-button").addEventListener("click", function (event) {
      if (sharedPage?.guest) { sharedNoteDialog?.showOptions(); return; }
      toggleAboutPanel(undefined, { focus: event.detail === 0 });
    });
    $("about-share-button").addEventListener("click", function () { void openOwnedSharing(); });
    $("about-history-more").addEventListener("click", function () {
      if (!noteVersionView || noteVersionView.noteId !== historyNoteId()) return;
      noteVersionView.expanded = !noteVersionView.expanded;
      renderAboutHistory();
    });
    $("about-note-tabs").addEventListener("click", function (event) {
      const tab = event.target.closest('[role="tab"]');
      if (tab) setAboutTab(tab.id.slice("about-tab-".length), false);
    });
    $("about-note-tabs").addEventListener("keydown", function (event) {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = ABOUT_TABS.indexOf(state.aboutActiveTab);
      const next = event.key === "Home" ? 0 : event.key === "End" ? ABOUT_TABS.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + ABOUT_TABS.length) % ABOUT_TABS.length;
      setAboutTab(ABOUT_TABS[next], true);
    });
    document.addEventListener("selectionchange", function () {
      paintEditorSelection();
      rememberInspectorSelection();
      syncAboutFormatting();
    });
    $("note-actions-button").addEventListener("pointerdown", rememberInspectorSelection);
    $("about-formatting").addEventListener("mousedown", function (event) {
      if (event.target.closest("[data-inspector-format], #about-formatting-font button") && liveInspectorRange($("note-body"))) event.preventDefault();
    });
    $("about-formatting").addEventListener("click", function (event) {
      const button = event.target.closest("[data-inspector-format]");
      if (button && !button.disabled) {
        const label = button.lastElementChild?.textContent || button.textContent;
        applyInspectorFormatting(button.dataset.inspectorFormat, label.trim());
      }
    });
    $("about-note-panel").addEventListener("click", function (event) {
      if (event.target.closest("#about-make-default")) {
        const note = state.notes.find(function (item) { return item.recordName === state.selectedRecordName; });
        if (note) setNoteFontDefaults(noteFontValue(note.record, "header"), noteFontValue(note.record, "body"));
      }
      if (event.target.closest("#about-style-undo")) undoNoteFontOverrides();
    });
    richEditorElement.addEventListener("focusin", function () { $("note-pane").classList.add("is-writing"); });
    richEditorElement.addEventListener("focusout", function (event) {
      if (!richEditorElement.contains(event.relatedTarget) && !$("editor-formatting-tools").contains(event.relatedTarget)) $("note-pane").classList.remove("is-writing");
    });
    $("editor-formatting-tools").querySelectorAll("[data-rich-format]").forEach(function (button) {
      button.addEventListener("mousedown", function (event) { event.preventDefault(); });
      button.addEventListener("click", function () { applyRichFormat(button.dataset.richFormat); });
    });
    for (const id of ["all-notes-button", "unfiled-notes-button"]) $(id).addEventListener("click", function () {
      state.noteSelectionNavigationRevision += 1;
      flushSave().finally(function () {
        state.showingArchive = false;
        state.showingUnfiled = id === "unfiled-notes-button";
        state.selectedFolder = "";
        closeNoteActions();
        if (!state.preferences.tabsEnabled) selectNote(null);
        renderAll();
        closeMobileNavigation();
      });
    });
    $("archive-notes-button").addEventListener("click", function () {
      state.noteSelectionNavigationRevision += 1;
      flushSave().finally(function () {
        state.showingUnfiled = false;
        state.showingArchive = true;
        state.selectedFolder = "";
        closeNoteActions();
        if (!state.preferences.tabsEnabled) selectNote(null);
        renderAll();
        closeMobileNavigation();
      });
    });
    $("new-folder-button").addEventListener("click", function (event) {
      createFolder(undefined, { fromKeyboard: event.detail === 0 });
    });
    $("context-select-note").addEventListener("click", function () {
      const name = state.actionMenuRecordName;
      closeNoteActions(true);
      if (name) enterNoteSelection(name);
    });
    $("note-selection-select-all").addEventListener("click", function () {
      closeNoteActions(true);
      if (state.noteSelectionBusy) return;
      noteSelection.selectAll();
      renderNoteSelectionControls(orderedVisibleNotes());
      applyListCursor();
    });
    $("note-selection-done").addEventListener("click", function () {
      closeNoteActions(true);
      exitNoteSelection();
    });
    $("note-selection-new-folder").addEventListener("click", function () {
      closeNoteActions(true);
      createFolderWithSelectedNotes();
    });
    $("note-selection-delete").addEventListener("click", function () {
      closeNoteActions(true);
      confirmDeleteSelectedNotes();
    });
    // Sync can shrink the list and scroll a pressed row away from a stationary mouse.
    $("note-list").addEventListener("pointerdown", function (event) {
      const row = event.target.closest(".note-row");
      if (row && event.pointerType === "mouse" && event.button === 0 && event.isTrusted) {
        row.setPointerCapture(event.pointerId);
      }
    });
    $("note-list").addEventListener("pointermove", function (event) {
      const row = event.target.closest(".note-row");
      if (event.pointerType === "mouse" && (event.movementX || event.movementY) && row?.hasPointerCapture(event.pointerId)) {
        row.releasePointerCapture(event.pointerId);
      }
    });
    $("note-list").addEventListener("keydown", function (event) {
      if (state.noteSelectionBusy || !noteSelection.snapshot().active || !event.shiftKey || isTypingTarget(event.target)) return;
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      event.stopPropagation();
      moveListCursor(event.key === "ArrowDown" ? 1 : -1);
      noteSelection.extendTo(state.listCursor);
      renderNoteSelectionControls(orderedVisibleNotes());
      applyListCursor();
    });
    $("folder-tree").addEventListener("contextmenu", function (event) {
      if (event.target.closest(".folder-row")) return;
      event.preventDefault();
      openFolderContextMenu("", event.clientX, event.clientY, this);
    });
    let markdownImportTarget;
    $("import-markdown").addEventListener("click", function () {
      markdownImportTarget = { session: state.accountSession, folder: state.showingArchive ? "" : state.selectedFolder };
      $("import-markdown-files").click();
    });
    $("import-markdown-files").addEventListener("change", function () {
      const files = Array.from(this.files);
      this.value = "";
      importMarkdownFiles(files, markdownImportTarget);
      markdownImportTarget = null;
    });
    let notesExporterImportTarget;
    $("import-notes-exporter").addEventListener("click", function () {
      notesExporterImportTarget = { session: state.accountSession, folder: state.showingArchive ? "" : state.selectedFolder };
      $("import-notes-exporter-files").click();
    });
    $("import-notes-exporter-files").addEventListener("change", function () {
      const files = Array.from(this.files);
      this.value = "";
      const target = notesExporterImportTarget;
      notesExporterImportTarget = null;
      importNotesExporterFolder(files, target).then(result => publishManifestNewNotes(result, target));
    });
    $("export-note-markdown").addEventListener("click", async function () {
      if (activeRichNote) {
        const handle = activeRichNote;
        const files = await import("./markdown-export.mjs?v=arb-20-zip-paths-20261126-a");
        if (activeRichNote !== handle || !richLibrary?.current() || !persistRichInput()) return;
        const { markdown, omissions } = handle.markdown();
        files.downloadFile(files.downloadName(exportStem($("note-title").value), ".md"), new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
        if (omissions.length) showToast("Markdown export omits: " + omissions.join(", ") + ".");
        return;
      }
      const note = state.notes.find(function (item) { return item.recordName === state.selectedRecordName; });
      if (note) exportMarkdownNotes([note], "");
    });
    $("export-folder-markdown").addEventListener("click", function () {
      const path = state.selectedFolder;
      if (!path) return;
      const notes = state.notes.filter(function (note) {
        return !isArchived(note.record) && (note.folderPath === path || note.folderPath.startsWith(path + "/"));
      });
      exportMarkdownNotes(notes, path);
    });
    $("folder-context-create").addEventListener("click", function () {
      const fromKeyboard = folderActionFromKeyboard;
      closeFolderContextMenu(true);
      createFolder("", { fromKeyboard });
    });
    $("folder-context-subfolder").addEventListener("click", function () {
      const path = folderActionPath;
      const fromKeyboard = folderActionFromKeyboard;
      closeFolderContextMenu(true);
      createFolder(path, { fromKeyboard });
    });
    $("folder-context-rename").addEventListener("click", function () {
      const path = folderActionPath;
      const fromKeyboard = folderActionFromKeyboard;
      closeFolderContextMenu(true);
      if (path) renameFolder(path, fromKeyboard);
    });
    $("folder-context-archive").addEventListener("click", function () {
      const path = folderActionPath;
      closeFolderContextMenu(true);
      if (path) openFolderArchiveConfirmation(path);
    });
    $("folder-context-move").addEventListener("pointerenter", function () { openFolderMoveSubmenu(false); });
    $("folder-context-move").addEventListener("focus", function () { openFolderMoveSubmenu(false); });
    $("folder-context-move").addEventListener("click", function () {
      if ($("folder-move-submenu").hidden) openFolderMoveSubmenu(true);
      else {
        const first = $("folder-move-submenu").querySelector('[role="menuitem"]');
        if (first) first.focus();
      }
    });
    $("folder-context-menu").addEventListener("pointerover", function (event) {
      if (!event.target.closest("#folder-context-move")) {
        setMotionVisibility($("folder-move-submenu"), false);
        $("folder-context-move").setAttribute("aria-expanded", "false");
      }
    });
    $("folder-context-menu").addEventListener("focusin", function (event) {
      if (!event.target.closest("#folder-context-move")) {
        setMotionVisibility($("folder-move-submenu"), false);
        $("folder-context-move").setAttribute("aria-expanded", "false");
      }
    });
    $("folder-context-menu").addEventListener("keydown", function (event) {
      const items = Array.from(this.querySelectorAll('[role="menuitem"]')).filter(function (item) { return !item.hidden && item.getClientRects().length; });
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!items.length) return;
        event.preventDefault();
        const index = items.indexOf(document.activeElement);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        items[(index + delta + items.length) % items.length].focus();
      } else if (event.key === "ArrowRight" && document.activeElement === $("folder-context-move")) {
        event.preventDefault();
        openFolderMoveSubmenu(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeFolderContextMenu(true);
      }
    });
    $("folder-move-submenu").addEventListener("click", function (event) {
      const destination = event.target.closest("[data-folder-destination]");
      if (!destination) return;
      const path = folderActionPath;
      const parent = destination.dataset.folderDestination;
      const fromKeyboard = folderActionFromKeyboard;
      closeFolderContextMenu(true);
      if (path) moveFolder(path, parent, fromKeyboard);
    });
    $("folder-move-submenu").addEventListener("keydown", function (event) {
      const items = Array.from(this.querySelectorAll('[role="menuitem"]')).filter(function (item) { return item.getClientRects().length; });
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!items.length) return;
        event.preventDefault();
        const index = items.indexOf(document.activeElement);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        items[(index + delta + items.length) % items.length].focus();
      } else if (event.key === "ArrowLeft" || event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMotionVisibility($("folder-move-submenu"), false);
        $("folder-context-move").setAttribute("aria-expanded", "false");
        $("folder-context-move").focus();
      }
    });
    document.addEventListener("click", function (event) {
      if (!event.target.closest("#folder-context-menu") && !event.target.closest("#folder-move-submenu")) closeFolderContextMenu();
    });
    $("folder-archive-cancel").addEventListener("click", function () { $("folder-archive-dialog").close(); });
    $("folder-archive-form").addEventListener("submit", function (event) {
      event.preventDefault();
      const path = folderArchivePendingPath;
      const skip = $("folder-archive-skip").checked;
      folderArchivePendingPath = "";
      $("folder-archive-dialog").close();
      if (path) archiveFolder(path, skip);
    });
    $("folder-archive-dialog").addEventListener("click", function (event) {
      if (event.target === this) this.close();
    });
    $("folder-archive-dialog").addEventListener("close", function () { folderArchivePendingPath = ""; });
    $("new-note-button").addEventListener("click", openCapture);
    $("empty-new-note-button").addEventListener("click", openCapture);
    $("star-button").addEventListener("click", toggleStar);
    $("context-open-note").addEventListener("click", function () {
      const recordName = state.actionMenuRecordName;
      closeNoteActions();
      if (recordName) openNote(recordName, { tabIntent: state.preferences.tabsEnabled ? "new" : "replace" });
    });
    $("context-move-folder").addEventListener("pointerenter", function (event) {
      if (event.pointerType !== "touch") openFolderSubmenu(false);
    });
    $("context-move-folder").addEventListener("focus", function () {
      if (this.dataset.suppressOpenOnFocus === "true") {
        delete this.dataset.suppressOpenOnFocus;
        return;
      }
      openFolderSubmenu(false);
    });
    $("context-move-folder").addEventListener("click", function () { openFolderSubmenu(true); });
    const dismissFolderOnPointer = function (event) {
      const submenu = $("note-folder-submenu");
      if (submenu.hidden || submenu.inert || event.target.closest("#context-move-folder")) return;
      const focus = document.activeElement;
      const navigatingFolders = focus === $("context-move-folder") || submenu.contains(focus);
      // Animating the parent beneath a stationary pointer can dispatch pointerover
      // after Arrow Right has already moved keyboard focus into the submenu.
      if (navigatingFolders && !event.movementX && !event.movementY) return;
      closeFolderSubmenu(false);
    };
    $("note-context-menu").addEventListener("pointerover", dismissFolderOnPointer);
    $("note-context-menu").addEventListener("pointermove", dismissFolderOnPointer);
    $("note-context-menu").addEventListener("focusin", function (event) {
      if (!event.target.closest("#context-move-folder")) closeFolderSubmenu(false);
    });
    $("note-context-menu").addEventListener("keydown", function (event) {
      const items = Array.from(this.querySelectorAll('[role="menuitem"]')).filter(function (item) { return !item.hidden && !item.disabled && item.getClientRects().length; });
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!items.length) return;
        event.preventDefault();
        const index = items.indexOf(document.activeElement);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        items[(index + delta + items.length) % items.length].focus();
      } else if (event.key === "ArrowRight" && document.activeElement === $("context-move-folder")) {
        event.preventDefault();
        openFolderSubmenu(true);
      } else if (event.key === "ArrowLeft" && !$("note-folder-submenu").hidden) {
        event.preventDefault();
        closeFolderSubmenu(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeNoteActions(true);
      }
    });
    $("note-folder-submenu").addEventListener("click", function (event) {
      if (event.target.closest("#context-folder-back")) {
        closeFolderSubmenu(true);
        return;
      }
      const folder = event.target.closest("[data-folder-path]");
      if (!folder) return;
      const recordName = state.actionMenuRecordName;
      const folderPath = folder.dataset.folderPath;
      const selected = state.actionMenuSelection;
      closeNoteActions(true);
      if (selected && state.noteSelectionSelectedIDs.has(recordName)) confirmMoveSelectedNotes(folderPath);
      else if (!selected && recordName) moveNote(recordName, folderPath);
    });
    $("note-folder-submenu").addEventListener("keydown", function (event) {
      const items = Array.from(this.querySelectorAll('[role="menuitem"]')).filter(function (item) { return !item.hidden && item.getClientRects().length; });
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!items.length) return;
        event.preventDefault();
        const index = items.indexOf(document.activeElement);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        items[(index + delta + items.length) % items.length].focus();
      } else if (event.key === "ArrowLeft" || event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeFolderSubmenu(true);
      }
    });
    $("context-archive-note").addEventListener("click", function () {
      const recordName = state.actionMenuRecordName;
      const note = state.notes.find(function (item) { return item.recordName === recordName; });
      closeNoteActions();
      if (!note) return;
      if (isArchived(note.record)) restoreArchivedNote(recordName);
      else archiveCurrentNote(recordName);
    });
    window.addEventListener("resize", function () {
      if (!$("folder-context-menu").hidden) {
        const folderMenu = $("folder-context-menu");
        const zoom = Number.parseFloat(getComputedStyle(document.body).zoom) || 1;
        const maxLeft = Math.max(8, window.innerWidth / zoom - folderMenu.offsetWidth - 8);
        const maxTop = Math.max(8, window.innerHeight / zoom - folderMenu.offsetHeight - 8);
        folderMenu.style.left = Math.max(8, Math.min(maxLeft, Number.parseFloat(folderMenu.style.left) || 8)) + "px";
        folderMenu.style.top = Math.max(8, Math.min(maxTop, Number.parseFloat(folderMenu.style.top) || 8)) + "px";
        if (!$("folder-move-submenu").hidden) positionFolderMoveSubmenu();
      }
      if (!$("note-context-menu").hidden) {
        positionNoteContextMenu($("note-context-menu"));
        if (!$("note-folder-submenu").hidden) positionFolderSubmenu();
      }
    });
    $("note-open-button").addEventListener("click", function () {
      const recordName = state.actionMenuRecordName;
      closeNoteActions();
      if (recordName) openNote(recordName);
    });
    $("note-version-restore-form").addEventListener("submit", event => {
      event.preventDefault();
      restoreNoteVersion();
    });
    $("note-version-restore-cancel").addEventListener("click", () => $("note-version-restore").close());
    $("note-version-restore").addEventListener("close", () => {
      noteVersionConfirmation = null;
      $("note-version-restore-status").textContent = "";
    });
    $("note-title").addEventListener("input", function () { fitTitle(); syncDuplicateTitleHeading($("note-body"), this.value); scheduleSave(false); });
    $("draft-review").addEventListener("click", function () {
      openSettings();
      $("settings-tab-account").click();
      $("recovered-edits").scrollIntoView({ block: "nearest" });
    });
    const discardDraftButton = $("draft-discard");
    if (discardDraftButton) discardDraftButton.addEventListener("click", discardRecoveredDraft);
    window.addEventListener("beforeunload", function (event) {
      if (richInputProblem && richLibrary?.current()) { event.preventDefault(); event.returnValue = ""; return; }
      const durable = persistCurrentDraft();
      const unprotectedCapture = hasUnsavedCapture() && captureDraft.persistedText !== $("capture-input").value;
      const unprotectedFlight = [...state.noteSaveFlights].some(([name, flights]) => {
        const latest = flights.at(-1);
        return latest && !sameSyncDocument(draftFor(name), latest);
      });
      if (durable && !unprotectedFlight && !unprotectedCapture && !(state.demo && state.dirty)) return;
      event.preventDefault();
      event.returnValue = "";
    });
    let listDay = new Date().toDateString();
    let midnightTimer;
    function scheduleCalendarRefresh() {
      const now = new Date();
      if (listDay !== now.toDateString()) {
        listDay = now.toDateString();
        renderNotes();
      }
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      clearTimeout(midnightTimer);
      midnightTimer = setTimeout(scheduleCalendarRefresh, nextMidnight - now);
    }
    scheduleCalendarRefresh();
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        captureActiveNoteVersion();
        pauseSemanticWorkerForHiddenTab();
        persistCurrentDraft();
        if (state.dirty) flushSave().catch(function () {});
        return;
      }
      scheduleCalendarRefresh();
      if (accountPhotoSession()) void refreshAccountProfilePhoto();
      const searchIsOpen = $("search-dialog").open;
      const query = state.searchQuery;
      if (searchIsOpen && query.trim().length >= 2 && !state.semanticWorkerUnavailable) scheduleSemanticSearch(query);
      requestSemanticPreparation();
      flushPendingEdits().then(() => queueNoteVersionSync(0)).catch(() => {});
    });
    window.addEventListener("pagehide", function () {
      captureActiveNoteVersion();
      persistCurrentDraft();
      if (state.dirty) flushSave().catch(function () {});
    });
    $("search-nav-button").addEventListener("click", function () { openSearch(this); });
    $("shared-note-dialog").addEventListener("close", () => { void loadAboutMembership(true); });
    $("settings-avatar-photo").addEventListener("error", () => showSidebarProfilePhoto(""));
    window.addEventListener("online", () => { if (accountPhotoSession()) void refreshAccountProfilePhoto(); });
    window.addEventListener("focus", function () { void refreshOwnedShares(); void loadAboutMembership(true); });
    window.addEventListener("hashchange", function () {
      const invite = readSharedInvite();
      if (invite === null) return;
      pendingSharedInvite = invite;
      showPendingSharedInvite();
    });
    document.addEventListener("input", noteSemanticActivity, true);
    document.addEventListener("scroll", noteSemanticActivity, true);
    document.addEventListener("pointerdown", noteSemanticActivity, true);
    window.addEventListener("arbor:semantic-index-reset", function () {
      stopSemanticWorker();
      state.semanticRequestedQuery = "";
      state.semanticSearchQuery = "";
      state.semanticLoadingQuery = "";
      state.semanticErrorQuery = "";
      state.semanticProgress = null;
      state.semanticQueryVectors = null;
      state.semanticScores = new Map();
      state.semanticPassages = new Map();
      state.semanticResultRevisions = new Map();
      state.semanticPendingNoteIds = new Set();
      state.semanticCurrentRequest = null;
      rerenderActiveSearch();
    });
    $("capture-form").addEventListener("submit", function (event) { event.preventDefault(); commitCapture(); });
    $("capture-input").addEventListener("input", function () {
      resizeCaptureInput();
      if (!captureDraft) return;
      captureDraft.retryOnReconnect = false;
      if (captureDraft.claim && !persistCapture(captureDraft) && captureDraft) {
        $("capture-status").textContent = "Browser storage is unavailable. Keep this tab open to preserve your text.";
      }
    });
    $("capture-input").addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); commitCapture(); }
      if (event.key === "Escape") $("capture-dialog").close();
    });
    $("capture-dialog").addEventListener("click", function (event) { if (event.target === $("capture-dialog")) $("capture-dialog").close(); });
    $("capture-dialog").addEventListener("close", function () {
      if (!$("capture-dialog").open && (!captureDraft?.attempted || !$("capture-input").value.trim())) clearCapture();
      if (captureResizeAnimation) {
        captureResizeAnimation.cancel();
        captureResizeAnimation = null;
      }
    });
    const searchForm = $("search-form");
    const searchInput = $("global-search-input");
    const searchDialog = $("search-dialog");
    const searchResults = $("expanded-search-results");
    searchForm.addEventListener("submit", function (event) {
      event.preventDefault();
      if (searchInput.hidden || !searchInput.value.trim()) openSearch($("search-open"));
      else openSearchResults(searchInput.value);
    });
    searchInput.addEventListener("input", sizeSearchField);
    searchForm.addEventListener("focusout", function () {
      window.requestAnimationFrame(function () {
        if (!searchDialog.open && !searchForm.contains(document.activeElement) && !searchInput.hidden) {
          collapseSearchField({ restoreFocus: false });
        }
      });
    });
    document.fonts.ready.then(sizeSearchField);
    const searchPosition = new ResizeObserver(positionSearchResults);
    searchPosition.observe(frame);
    searchPosition.observe($("note-pane"));
    window.addEventListener("resize", positionSearchResults);
    $("search-results-close").addEventListener("click", function () { closeSearchResults(); });
    searchDialog.addEventListener("cancel", function (event) {
      event.preventDefault();
      closeSearchResults();
    });
    searchDialog.addEventListener("click", function (event) {
      if (event.target !== searchDialog) return;
      const box = searchDialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeSearchResults();
    });
    searchResults.addEventListener("keydown", function (event) {
      if (event.isComposing || event.target !== searchResults) return;
      const count = state.searchItems.length;
      if (!count) return;
      if (event.key === "Enter") {
        event.preventDefault();
        openSearchResult(state.searchItems[Math.max(0, state.searchActiveIndex)].id);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        state.searchActiveIndex = state.searchActiveIndex < 0 ? (delta > 0 ? 0 : count - 1) : (state.searchActiveIndex + delta + count) % count;
        updateSearchResultSelection(true);
      }
    });
    searchResults.addEventListener("click", function (event) {
      const result = event.target.closest("[data-search-note-id]");
      if (result) openSearchResult(result.dataset.searchNoteId);
    });
    $("mobile-menu-button").addEventListener("click", function () {
      setMobileNavigationOpen(!frame.classList.contains("sidebar-open"));
    });
    $("mobile-sidebar-scrim").addEventListener("click", closeMobileNavigation);
    $("arbors-beta-launch").addEventListener("click", openArborsBeta);
    $("arbors-workspace").querySelector(".arbors-beta-menu").addEventListener("click", function () {
      setMobileNavigationOpen(!frame.classList.contains("sidebar-open"));
    });
    $("sidebar").addEventListener("click", function (event) {
      if (event.target.closest("#all-notes-button, #unfiled-notes-button, #archive-notes-button, .folder-row")) arborsBeta?.leave();
    }, true);
    $("settings-arbors-beta").addEventListener("change", function () {
      const scope = arborsBetaScope();
      if (scope) {
        arborsOptInScope = this.checked ? scope : "";
        try {
          const key = ARBORS_BETA_PREFIX + encodeURIComponent(scope);
          if (this.checked) localStorage.setItem(key, "enabled");
          else localStorage.removeItem(key);
        } catch (_) {}
      }
      syncArborsBetaUI();
    });
    window.addEventListener("storage", function (event) {
      const scope = arborsBetaScope();
      if (event.key !== null && event.key !== ARBORS_BETA_PREFIX + encodeURIComponent(scope)) return;
      arborsOptInScope = "";
      syncArborsBetaUI();
    });
    if (overlayNavigation.addEventListener) overlayNavigation.addEventListener("change", synchronizeMobileNavigationBreakpoint);
    else if (overlayNavigation.addListener) overlayNavigation.addListener(synchronizeMobileNavigationBreakpoint);
    synchronizeMobileNavigationBreakpoint();
    $("note-pane").addEventListener("focusin", function (event) {
      if (event.target.id === "note-title" || event.target.closest("#note-body")) {
        frame.classList.add("mobile-note-open", "mobile-editor-open");
      }
    });
    $("back-to-list-button").addEventListener("click", function () {
      flushSave().finally(function () { frame.classList.remove("mobile-note-open", "mobile-editor-open"); });
    });
    const toggleSidebar = function () { setSidebarCollapsed(!state.layout.sidebarCollapsed); };
    $("collapse-sidebar-button").addEventListener("click", toggleSidebar);
    $("sidebar-brand").addEventListener("click", function () {
      if (overlayNavigation.matches) closeMobileNavigation();
      else toggleSidebar();
    });
    [[$("sidebar-resizer"), "sidebar"], [$("list-resizer"), "list"]].forEach(function (entry) {
      const resizer = entry[0]; const pane = entry[1];
      const reset = function () {
        const before = capturePreferences();
        resizePane(pane, defaultLayout[pane + "Width"]);
        recordPreferenceChange(before, "Reset pane width");
      };
      resizer.addEventListener("dblclick", reset);
      resizer.addEventListener("pointerdown", function (event) { beginPaneResize(event, pane); });
      resizer.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          reset();
          return;
        }
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const before = capturePreferences();
        const current = pane === "sidebar" ? state.layout.sidebarWidth : state.layout.listWidth;
        resizePane(pane, current + (event.key === "ArrowRight" ? 12 : -12));
        recordPreferenceChange(before, "Resize panes");
      });
    });
    $("settings-open").addEventListener("click", () => {
      openSettings();
      if (state.user && !state.demo) $("settings-tab-account").click();
    });
    $("settings-close").addEventListener("click", closeSettings);
    const shortcutHelpOpen = $("shortcut-help-open");
    if (shortcutHelpOpen) shortcutHelpOpen.addEventListener("click", openShortcutHelp);
    $("shortcut-help-close").addEventListener("click", closeShortcutHelp);
    $("undo-action-button").addEventListener("click", function () { performHistoryCommand("undo"); });
    $("redo-action-button").addEventListener("click", function () { performHistoryCommand("redo"); });
    $("shortcut-help").addEventListener("cancel", function (event) {
      event.preventDefault();
      closeShortcutHelp();
    });
    $("settings-modal").addEventListener("click", function (event) {
      if (event.target === $("settings-modal")) closeSettings();
    });
    function activateSettingsSection(button) {
      const section = button.dataset.settingsSection;
      document.querySelectorAll("[data-settings-section]").forEach(function (item) {
        const selected = item === button;
        item.classList.toggle("is-selected", selected);
        item.setAttribute("aria-selected", String(selected));
        item.tabIndex = selected ? 0 : -1;
      });
      const activePage = $("settings-page-" + section);
      if (activePage.hidden) {
        document.querySelectorAll("[data-settings-page]").forEach(function (page) {
          page.hidden = page !== activePage;
        });
        $("settings-content").scrollTop = 0;
      }
      clearSettingsSearch();
      if (section === "account") void refreshAccountProfilePhoto();
    }
    const settingsTabs = Array.from(document.querySelectorAll("[data-settings-section]"));
    const settingsSectionsNav = document.querySelector(".settings-sections");
    const compactSettings = window.matchMedia("(max-width: 760px)");
    function syncSettingsTabOrientation() {
      settingsSectionsNav.setAttribute("aria-orientation", compactSettings.matches ? "horizontal" : "vertical");
    }
    syncSettingsTabOrientation();
    compactSettings.addEventListener("change", syncSettingsTabOrientation);
    settingsTabs.forEach(function (button, index) {
      button.addEventListener("click", function () { activateSettingsSection(button); });
      button.addEventListener("keydown", function (event) {
        let nextIndex = index;
        const rtl = compactSettings.matches && getComputedStyle(settingsSectionsNav).direction === "rtl";
        const forward = compactSettings.matches ? (rtl ? "ArrowLeft" : "ArrowRight") : "ArrowDown";
        const backward = compactSettings.matches ? (rtl ? "ArrowRight" : "ArrowLeft") : "ArrowUp";
        if (event.key === forward) nextIndex = (index + 1) % settingsTabs.length;
        else if (event.key === backward) nextIndex = (index - 1 + settingsTabs.length) % settingsTabs.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = settingsTabs.length - 1;
        else return;
        event.preventDefault();
        activateSettingsSection(settingsTabs[nextIndex]);
        settingsTabs[nextIndex].focus();
      });
    });
    const settingsSearch = $("settings-search");
    const settingsSearchResults = $("settings-search-results");
    function focusSettingTarget(target) {
      if (!target) return;
      target.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      const focusable = focusableIn(target)[0];
      if (focusable) focusable.focus({ preventScroll: true });
      else {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    }
    function renderSettingsSearch() {
      if (!settingsSearch || !settingsSearchResults) return;
      const query = settingsSearch.value.trim().toLowerCase();
      settingsSearchResults.replaceChildren();
      settingsSearchResults.hidden = !query;
      if (settingsSectionsNav) settingsSectionsNav.hidden = Boolean(query);
      if (!query) return;
      const matches = Array.from(document.querySelectorAll("[data-setting-label]"))
        .filter(function (item) { return !item.hidden && !(item.id === "pwa-settings-field" && item.hidden); })
        .map(function (item) {
          const page = item.closest("[data-settings-page]");
          const section = page && page.dataset.settingsPage;
          const tab = settingsTabs.find(function (button) { return button.dataset.settingsSection === section; });
          const category = tab ? tab.textContent.trim() : "Settings";
          const text = [item.dataset.settingLabel, item.dataset.settingSearch, category].join(" ").toLowerCase();
          return text.includes(query) ? { item: item, section: section, category: category, label: item.dataset.settingLabel } : null;
        }).filter(Boolean).slice(0, 10);
      if (!matches.length) {
        const empty = document.createElement("p");
        empty.className = "settings-search-empty";
        empty.textContent = "No settings match that search.";
        settingsSearchResults.appendChild(empty);
        return;
      }
      matches.forEach(function (match) {
        const result = document.createElement("button");
        result.type = "button";
        result.className = "settings-search-result";
        const title = document.createElement("strong");
        title.textContent = match.label;
        const category = document.createElement("small");
        category.textContent = match.category;
        result.append(title, category);
        result.addEventListener("click", function () {
          const tab = settingsTabs.find(function (button) { return button.dataset.settingsSection === match.section; });
          if (tab) activateSettingsSection(tab);
          window.requestAnimationFrame(function () { focusSettingTarget(match.item); });
        });
        settingsSearchResults.appendChild(result);
      });
    }
    settingsSearch.addEventListener("input", renderSettingsSearch);
    settingsSearch.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && settingsSearch.value) { event.preventDefault(); event.stopPropagation(); clearSettingsSearch(); return; }
      if (event.key === "ArrowDown") {
        const first = settingsSearchResults.querySelector(".settings-search-result");
        if (first) { event.preventDefault(); first.focus(); }
      } else if (event.key === "Enter") {
        const results = settingsSearchResults.querySelectorAll(".settings-search-result");
        if (results.length === 1) { event.preventDefault(); results[0].click(); }
      }
    });
    settingsSearchResults.addEventListener("keydown", function (event) {
      const result = event.target.closest(".settings-search-result");
      if (!result) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        clearSettingsSearch();
        settingsSearch.focus();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const next = event.key === "ArrowDown" ? result.nextElementSibling : result.previousElementSibling;
        if (next) next.focus();
        else if (event.key === "ArrowUp") settingsSearch.focus();
      }
    });
    $("settings-shortcut-search").addEventListener("input", renderSettingsShortcuts);
    $("settings-shortcut-rows").addEventListener("click", function (event) {
      const button = event.target.closest("[data-shortcut-id]");
      if (!button) return;
      const id = button.dataset.shortcutId;
      if (state.shortcutRecordingId === id) {
        state.shortcutRecordingId = "";
        setShortcutSyncStatus("Shortcut recording canceled.");
        renderSettingsShortcuts();
      } else beginShortcutRecording(id);
    });
    $("settings-shortcut-reset").addEventListener("click", function () {
      const api = window.ArborShortcuts;
      if (!api) return;
      let timestamp = Math.max(Date.now(), ...state.shortcutOperations.map(function (operation) { return operation.modifiedAt + 1; }));
      const resets = api.SHORTCUT_BINDINGS.map(function (binding) {
        const operation = keyboardShortcutPreferences.createOperation(binding.id, null, true, timestamp);
        timestamp = operation.modifiedAt + 1;
        return operation;
      });
      state.shortcutRecordingId = "";
      applyShortcutOperations(keyboardShortcutPreferences.mergeOperations(state.shortcutOperations, resets));
      setShortcutSyncStatus(state.demo ? "Preview only. Shortcut changes reset when you reload." : "Saved on this browser. Syncing with iCloud…");
      if (!state.demo && state.database) syncKeyboardShortcutPreferences(state.accountSession);
    });
    document.querySelectorAll("[data-setting-group]").forEach(function (button) {
      button.addEventListener("click", function () {
        const group = button.dataset.settingGroup;
        const value = button.dataset.settingValue;
        if (group === "interfaceMaterial") {
          if (selectedSettingsValue(group) !== value) {
            saveGlassMaterial({ ...state.appearance.glass, enabled: value === "glass" }, "Change interface material", "settings-material");
          }
          return;
        }
        if (group === "glassPreset") {
          if (state.appearance.glass.preset === value) return;
          const material = selectGlassPreset(state.appearance.glass, value);
          saveGlassMaterial(material, "Change glass preset", "settings-glass-preset");
          return;
        }
        if (selectedSettingsValue(group) === value) { syncSettingGroup(group); return; }
        const before = capturePreferences();
        if (group === "theme") state.appearance.theme = value;
        else if (group === "uiScale") state.appearance.uiScale = value;
        else if (group === "textSize") {
          state.appearance.textSize = value;
          state.appearance.bodySize = TEXT_SIZE_OPTIONS[value];
        } else if (group === "margins") {
          state.appearance.margins = value;
          state.appearance.bodyWidth = MARGIN_OPTIONS[value];
        } else if (group === "tabs") state.preferences.tabsEnabled = value === "enabled";
        if (group === "tabs") {
          persistSettingsPreferences();
          reconcileNoteTabPreference();
        }
        else {
          persistAppearance();
          if (group === "textSize" || group === "margins") queueWebAppearanceSync();
        }
        if (group === "theme") applyAppearanceWithMotion();
        else applyAppearance();
        syncSettingsControls();
        const labels = { theme: "Change color theme", uiScale: "Change UI scale", textSize: "Change note text size", margins: "Change note margins", tabs: "Change note tabs preference" };
        recordPreferenceChange(before, labels[group], "settings-" + group);
      });
      button.addEventListener("keydown", function (event) {
        const group = button.dataset.settingGroup;
        const items = Array.from(document.querySelectorAll('[data-setting-group="' + group + '"]'));
        const index = items.indexOf(button);
        let nextIndex = index;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % items.length;
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + items.length) % items.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = items.length - 1;
        else return;
        event.preventDefault();
        items[nextIndex].click();
        items[nextIndex].focus();
      });
    });
    const noteSortOrder = $("note-sort-order");
    if (noteSortOrder) noteSortOrder.addEventListener("change", function () {
      const value = noteSorting.normalizeOrder(noteSortOrder.value);
      if (state.preferences.noteSortOrder === value) return;
      const before = capturePreferences();
      state.preferences.noteSortOrder = value;
      persistSettingsPreferences();
      syncSettingsControls();
      renderNotes();
      recordPreferenceChange(before, "Change note list sorting", "settings-note-sort");
    });
    $("week-start").addEventListener("change", function (event) {
      const before = capturePreferences();
      state.preferences.weekStart = noteSorting.normalizeWeekStart(Number(event.target.value));
      persistSettingsPreferences();
      renderNotes();
      recordPreferenceChange(before, "Change start of week", "settings-week-start");
    });
    const autoCorrect = $("proofreading-autocorrect");
    const grammarSuggestions = $("proofreading-grammar-suggestions");
    const sentenceCapitalization = $("proofreading-sentence-capitalization");
    const dictionaryInput = $("personal-dictionary-input");
    const dictionaryAdd = $("personal-dictionary-add");
    const dictionaryList = $("personal-dictionary-entries");
    function addDictionaryFromSettings() {
      if (!dictionaryInput || !dictionaryInput.value.trim()) return;
      const value = dictionaryInput.value;
      dictionaryInput.value = "";
      claimManualDictionaryTerm(value);
      queuePersonalDictionaryOperation(value, false);
    }
    if (dictionaryAdd) dictionaryAdd.addEventListener("click", addDictionaryFromSettings);
    if (dictionaryInput) dictionaryInput.addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      event.preventDefault();
      addDictionaryFromSettings();
    });
    const learningList = $("proofreading-learning-entries");
    const learningReset = $("proofreading-learning-reset");
    if (learningList) learningList.addEventListener("click", function (event) {
      const button = event.target.closest("[data-learning-undo]");
      if (button) undoLearnedProofreading(button);
    });
    if (learningReset) learningReset.addEventListener("click", resetLearnedProofreading);
    if (dictionaryList) dictionaryList.addEventListener("click", function (event) {
      const button = event.target.closest("[data-dictionary-remove]");
      if (!button) return;
      suppressAutoDictionaryTerm(button.dataset.dictionaryRemove);
      queuePersonalDictionaryOperation(button.dataset.dictionaryRemove, true);
    });
    if (autoCorrect) {
      autoCorrect.addEventListener("change", function () {
        const before = capturePreferences();
        state.preferences.autoCorrectHighConfidence = autoCorrect.checked;
        persistSettingsPreferences();
        syncSettingsControls();
        recordPreferenceChange(before, "Change automatic spelling correction", "proofreading-autocorrect");
      });
    }
    if (grammarSuggestions) {
      grammarSuggestions.addEventListener("change", function () {
        const before = capturePreferences();
        state.preferences.checkGrammarSuggestions = grammarSuggestions.checked;
        persistSettingsPreferences();
        syncSettingsControls();
        recordPreferenceChange(before, "Change grammar suggestions", "proofreading-grammar-suggestions");
        if (!grammarSuggestions.checked) {
          window.clearTimeout(state.cascadeTimer);
          state.cascadeGeneration += 1;
          state.cascadeSentences.clear();
        }
        const body = $("note-body");
        if (body) {
          scheduleProofreading(body, 0);
          if (grammarSuggestions.checked) scheduleCascadeProofreading(body, 0);
        }
      });
    }
    if (sentenceCapitalization) {
      sentenceCapitalization.addEventListener("change", function () {
        const before = capturePreferences();
        state.preferences.checkSentenceCapitalization = sentenceCapitalization.checked;
        if (!sentenceCapitalization.checked) {
          window.clearTimeout(state.capitalizationContextTimer);
          window.clearTimeout(state.capitalizationContextTimeout);
          state.capitalizationContextRequestId += 1;
          state.capitalizationContextPending = null;
          state.capitalizationContextRerun = false;
          state.capitalizationContextLastKey = "";
          state.capitalizationContextCache.clear();
        }
        persistSettingsPreferences();
        syncSettingsControls();
        recordPreferenceChange(before, "Change sentence capitalization checking", "proofreading-sentence-capitalization");
        const body = $("note-body");
        if (body) scheduleProofreading(body, 0);
      });
    }
    const settingsName = $("settings-display-name");
    let accountSettingsBefore = null;
    settingsName.value = settingsAccountName();
    settingsName.addEventListener("focus", function () { accountSettingsBefore = capturePreferences(); });
    settingsName.addEventListener("input", function () {
      state.accountSettings.name = this.value.slice(0, 80);
      persistAccountSettings();
      updateArborName();
      scheduleNameDictionaryReconcile();
    });
    settingsName.addEventListener("change", function () {
      window.clearTimeout(state.nameDictionaryTimer);
      reconcileDisplayNameDictionary();
      recordPreferenceChange(accountSettingsBefore, "Change account display name", "settings-account-name");
      accountSettingsBefore = null;
    });
    syncSettingsControls();
    const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");
    const onThemeMedia = function () { if (appearanceTheme() === "system") applyAppearanceWithMotion(); };
    if (themeMedia.addEventListener) themeMedia.addEventListener("change", onThemeMedia);
    else if (themeMedia.addListener) themeMedia.addListener(onThemeMedia);
    $("note-page").addEventListener("contextmenu", function (event) {
      event.preventDefault();
      if (state.selectedRecordName) openNoteContextMenu(state.selectedRecordName, event.clientX, event.clientY, document.activeElement);
    });
    $("folder-select").addEventListener("change", function () {
      const recordName = state.actionMenuRecordName; const folderPath = this.value; closeNoteActions();
      if (recordName) moveNote(recordName, folderPath);
    });
    $("archive-note-button").addEventListener("click", function () {
      const recordName = state.actionMenuRecordName;
      const note = state.notes.find(function (item) { return item.recordName === recordName; });
      closeNoteActions();
      if (!note) return;
      if (isArchived(note.record)) restoreArchivedNote(recordName);
      else archiveCurrentNote(recordName);
    });
    document.addEventListener("click", function (event) {
      if (!event.target.closest(".note-action-menu") && !event.target.closest("#note-context-menu") && !event.target.closest("#note-folder-submenu") && !event.target.closest("#note-actions-button")) closeNoteActions();
    });
    document.addEventListener("keydown", handleShortcut);
  }

  // Another tab can clear or replace the shared Apple account while this
  // tab is offline or downloading bodies. Drop its in-memory copy too.
  window.addEventListener("storage", function (event) {
    const account = state.connectionUserID;
    if (account && event.key === ownerRootKey(account)) {
      const previouslyOwned = ownedShareRecord(state.selectedRecord);
      loadOwnedRoots(true);
      if (!previouslyOwned && ownedShareRecord(state.selectedRecord)) {
        if (state.dirty) persistCurrentDraft();
        const note = state.notes.find(item => item.recordName === state.selectedRecordName);
        if (note) selectNote(note);
      }
      return;
    }
    if (!account || state.demo || (event.key !== null && event.oldValue !== account)) return;
    const session = state.accountSession;
    loadAccountCache().then(function (cache) {
      if (session !== state.accountSession || state.connectionUserID !== account) return;
      if (event.key !== cache.ACCOUNT_RECORD_NAME_KEY && event.key !== null) return;
      if (event.newValue === account) return;
      resetSignedOutAccount();
      return enqueueAccountPersistence(releaseAccountCacheConnections);
    }).catch(function () {});
  });

  const welcomeRetry = $("welcome-retry");
  if (welcomeRetry) welcomeRetry.addEventListener("click", function () {
    if (welcomeRetry.dataset.action === "return-to-cache") {
      welcomeRetry.dataset.action = "";
      welcomeRetry.textContent = "Reload Arbor";
      welcomeRetry.hidden = true;
      showApp();
      return;
    }
    const retryPreparation = state.retryInitialNotes;
    if (retryPreparation) {
      state.retryInitialNotes = null;
      Promise.resolve(retryPreparation()).catch(function (error) {
        setWelcomeStatus(readableError(error), false);
        welcomeRetry.textContent = "Reload Arbor";
        welcomeRetry.hidden = false;
      });
      return;
    }
    window.location.reload();
  });
  const listRetry = $("list-message-retry");
  if (listRetry) listRetry.addEventListener("click", function () {
    if (!state.database) {
      if (state.container) openCachedSignInRecovery();
      else window.location.reload();
      return;
    }
    retryNoteLoad();
  });
  wireEvents();
  window.addEventListener("storage", function (event) {
    if (richLibrary && !richLibrary.current()) {
      if (activeRichNote) selectNote(null);
      richLibrary = richReady = null;
      renderNotes();
    } else if (richLibrary && event.key?.startsWith(richLibrary.prefix)) {
      richLibrary.loadIndex();
      renderNotes();
    }
    if (!$("settings-modal").hidden) renderRecoveredEdits();
    if (!state.demo && (event.key === null || event.key === "arbor.web.account-id") && !browserLibraryOwner()) resetNoteVersions();
    if ((state.recoveredEditNames.has(state.selectedRecordName) || state.editQueue.length) &&
        !state.demo && !browserLibraryOwner()) {
      window.clearTimeout(state.saveTimer);
      state.saveTimer = undefined;
      state.dirty = false;
      selectNote(null);
    }
    if (captureDraft?.owner && (event.key === null || event.key === "arbor.web.account-id") &&
        (!event.newValue || event.newValue !== state.connectionUserID)) clearCapture();
  });
  window.addEventListener("focus", discoverPrivateRichNotes);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void discoverPrivateRichNotes();
  });
  window.addEventListener("online", function () {
    if (!richLibrary?.current()) return;
    void discoverPrivateRichNotes();
    void richLibrary.retry();
  });
  window.addEventListener("online", retryVisibleCapture);
  function retryVisibleCapture() {
    if (captureDraft?.retryOnReconnect && captureDraft.owner && browserLibraryOwner() === captureDraft.owner &&
        state.database && state.nativeZoneExists && $("capture-dialog").open) commitCapture();
  }
  window.addEventListener("online", function () {
    if (!state.accountCacheSuspended) {
      window.clearTimeout(editRetryTimer);
      editRetryTimer = undefined;
      editRetryDelay = 1000;
      flushPendingEdits().then(() => queueNoteVersionSync(0)).catch(() => {});
    }
  });
  async function prepareForShellUpdate() {
    const capture = $("capture-dialog");
    if (hasUnsavedCapture()) return { ok: false, reason: "capture" };
    if (state.demo && state.dirty) return { ok: false, reason: "sample" };
    if (activeRichNote && richInputProblem && !persistRichInput()) return { ok: false, reason: "save" };

    frame.inert = true;
    capture.inert = true;
    $("search-dialog").inert = true;
    stopSemanticWorker();
    try {
      if (state.dirty) persistCurrentDraft();
      await flushSave();
      if (state.dirty || state.saveFlightCount !== 0) {
        cancelShellUpdatePreparation();
        return { ok: false, reason: "save" };
      }
      return { ok: true };
    } catch (_) {
      cancelShellUpdatePreparation();
      return { ok: false, reason: "save" };
    }
  }

  function cancelShellUpdatePreparation() {
    frame.inert = false;
    $("capture-dialog").inert = false;
    $("search-dialog").inert = false;
    if (state.semanticLoadingQuery && $("search-dialog").open) {
      state.semanticRequestedQuery = "";
      scheduleSemanticSearch(state.searchQuery);
    }
    requestSemanticPreparation();
  }

  function arborsBetaScope() {
    if (state.demo) return "sample";
    return state.accountCacheSuspended ? "" : state.cacheKey || "";
  }

  function arborsBetaEnabled() {
    const scope = arborsBetaScope();
    if (!scope) return false;
    if (arborsOptInScope === scope) return true;
    try { return localStorage.getItem(ARBORS_BETA_PREFIX + encodeURIComponent(scope)) === "enabled"; }
    catch (_) { return false; }
  }

  function syncArborsBetaUI() {
    const enabled = arborsBetaEnabled();
    $("arbors-beta-launch").hidden = !enabled;
    $("settings-arbors-beta").checked = enabled;
    if (enabled) arborsBeta?.syncSourceReturn();
    else {
      arborsBeta?.reset();
      stopSavedArborSync();
    }
  }

  function isActiveArborNote(recordName) {
    // Scope at the record boundary, before reading titles or text. This also
    // covers an archive that has been confirmed locally and is awaiting iCloud.
    const record = state.records.get(recordName);
    if (!record || record.deleted || isArchived(record) || state.pendingArchiveIDs.has(recordName)) return false;
    if (!state.pendingRemoteRecords.has(recordName)) return true;
    const incoming = state.pendingRemoteRecords.get(recordName);
    return Boolean(incoming && !incoming.deleted && !isArchived(incoming));
  }

  function readArborNote(note) {
    if (!note || !isActiveArborNote(note.recordName) || !noteBodyLoaded(note)) return null;
    const editing = note.recordName === state.selectedRecordName && state.dirty;
    return {
      noteId: note.recordName,
      title: editing ? $("note-title").value || note.title : note.title,
      body: editing ? currentEditorBodyMarkdown() : note.editorBody,
      createdAt: note.createdAt
    };
  }

  function readArborLibrary() {
    const notes = [];
    let total = 0;
    if (!arborsBetaEnabled()) return { notes, total };
    for (const note of state.notes) {
      if (!isActiveArborNote(note.recordName)) continue;
      total += 1;
      const source = readArborNote(note);
      if (source) notes.push(source);
    }
    return { notes, total };
  }

  function readArborSource(recordName) {
    if (!arborsBetaEnabled() || !isActiveArborNote(recordName)) return null;
    return readArborNote(state.notes.find(note => note.recordName === recordName));
  }

  async function openArborSource(anchor, current) {
    if (!current()) return false;
    const session = state.accountSession;
    const eligible = () => session === state.accountSession && current();
    const index = window.ArborPassageAnchor;
    const source = readArborSource(anchor.noteId);
    if (!source) return false;
    const verified = await index.resolvePassageAnchor(anchor, { exists: true, noteId: anchor.noteId, body: source.body });
    if (!eligible() || verified.resolutionStatus !== "resolved") return false;
    closeSearchResults(false);
    state.showingArchive = false;
    state.showingUnfiled = false;
    state.selectedFolder = "";
    if (!await openNote(anchor.noteId, { eligible }) || !eligible()) return false;
    renderAll();
    const body = currentEditorBodyMarkdown();
    const resolved = body === source.body ? verified
      : await index.resolvePassageAnchor(anchor, { exists: true, noteId: anchor.noteId, body });
    if (!eligible() || state.selectedRecordName !== anchor.noteId || currentEditorBodyMarkdown() !== body) return false;
    return resolved.resolutionStatus === "resolved" && selectSearchPassage(resolved);
  }

  function stopSavedArborSync() {
    arborsSavedSync?.dispose();
    arborsSavedSync = null;
    state.arborSyncStatus = null;
  }

  function sharedAppearanceValues() {
    return {
      headerFont: state.appearance.headerFont,
      bodyFont: state.appearance.bodyFont,
      textSize: state.appearance.textSize,
      margins: state.appearance.margins
    };
  }

  function sameSharedAppearance(left, right) {
    return left && right && left.headerFont === right.headerFont && left.bodyFont === right.bodyFont &&
      left.textSize === right.textSize && left.margins === right.margins;
  }

  function withSharedAppearance({ headerFont, bodyFont, textSize, margins }) {
    return {
      ...state.appearance,
      headerFont,
      bodyFont,
      textSize,
      margins,
      font: bodyFont,
      bodyWidth: MARGIN_OPTIONS[margins],
      bodySize: TEXT_SIZE_OPTIONS[textSize]
    };
  }

  function applySharedAppearance(appearance) {
    hasAccountAppearance = true;
    state.appearance = withSharedAppearance(appearance);
    persistAppearance();
    applyAppearance();
  }

  function queueWebAppearanceSync() {
    if (state.demo || !state.connectionUserID || state.accountCacheSuspended) return;
    const payload = sharedAppearanceValues();
    if (appearanceSavedSync?.accountId === state.connectionUserID) {
      appearanceSavedSync.queue(payload);
      return;
    }
    pendingAppearanceSyncAccount = state.connectionUserID;
    pendingAppearanceSyncPayload = payload;
  }

  function stopAppearanceSync(preservePending = false) {
    if (!preservePending && (hasAccountAppearance || pendingAppearanceSyncAccount)) {
      state.appearance = withSharedAppearance(browserAppearanceStarter);
      applyAppearance();
      hasAccountAppearance = false;
    }
    appearanceSavedSync?.dispose();
    appearanceSavedSync = null;
    appearanceSyncStart = null;
    if (!preservePending) {
      pendingAppearanceSyncAccount = "";
      pendingAppearanceSyncPayload = null;
    }
  }

  function loadAppearanceSyncModule() {
    appearanceSyncModule ||= import("./appearance-sync.mjs?v=arb-308-appearance-sync").catch(error => {
      appearanceSyncModule = null;
      throw error;
    });
    return appearanceSyncModule;
  }

  async function startAppearanceSync(session, accountId) {
    if (state.demo || !accountId || !state.database || !state.arborCloudKitTransport) return null;
    if (appearanceSavedSync?.accountId === accountId) return appearanceSavedSync;
    if (appearanceSyncStart?.accountId === accountId && appearanceSyncStart.session === session) return appearanceSyncStart.promise;
    stopAppearanceSync(true);
    const promise = (async function () {
      try {
        const { createAppearanceSync, readLocalAppearance } = await loadAppearanceSyncModule();
        if (!accountSessionCurrent(session) || state.connectionUserID !== accountId) return null;
        const transport = state.arborCloudKitTransport;
        const client = new window.ArborCloudKitWebServices.CloudKitEncryptedWebServices({
          containerIdentifier: config.containerIdentifier,
          environment: config.environment || "development",
          apiToken: String(config.apiToken || ""),
          authTokenStore: transport.authTokenStore,
          fetchImpl: transport.fetch
        });
        const manager = createAppearanceSync({
          accountId,
          storage: window.localStorage,
          client,
          getAppearance: sharedAppearanceValues,
          isCurrent: () => accountSessionCurrent(session) && state.connectionUserID === accountId && state.arborCloudKitTransport === transport,
          onRemote(appearance) {
            if (!accountSessionCurrent(session) || state.connectionUserID !== accountId) return;
            applySharedAppearance(appearance);
          }
        });
        appearanceSavedSync = manager;
        if (pendingAppearanceSyncAccount === accountId && pendingAppearanceSyncPayload) {
          manager.queue(pendingAppearanceSyncPayload);
          pendingAppearanceSyncAccount = "";
          pendingAppearanceSyncPayload = null;
        }
        const local = manager.getPending() || readLocalAppearance(window.localStorage, accountId);
        if (local) applySharedAppearance(local);
        manager.start().sync().catch(function () {});
        return manager;
      } catch (_) {
        return null;
      }
    })();
    appearanceSyncStart = { accountId, session, promise };
    promise.finally(function () {
      if (appearanceSyncStart?.promise === promise) appearanceSyncStart = null;
    }).catch(function () {});
    return promise;
  }

  function setArborsWorkspaceVisible(visible) {
    frame.classList.toggle("is-arbors-open", visible);
    const launch = $("arbors-beta-launch");
    launch.classList.toggle("is-selected", visible);
    if (visible) {
      launch.setAttribute("aria-current", "page");
      $("all-notes-button").classList.remove("is-active", "is-selected");
      $("all-notes-button").removeAttribute("aria-current");
    } else launch.removeAttribute("aria-current");
  }

  async function savedArborContext() {
    const session = state.accountSession;
    const accountId = state.demo ? "sample-preview" : state.connectionUserID;
    if (!arborsBetaEnabled() || !accountId) return null;
    if (!state.demo && state.database && state.arborCloudKitTransport && arborsSavedSync?.accountId !== accountId) {
      try {
        arborsSyncModule ||= import("./arbor-cloudkit-sync.mjs");
        const { createArborStateSync } = await arborsSyncModule;
        if (session !== state.accountSession || !arborsBetaEnabled() || accountId !== state.connectionUserID) return null;
        if (arborsSavedSync?.accountId !== accountId) {
          stopSavedArborSync();
          const transport = state.arborCloudKitTransport;
          const client = new window.ArborCloudKitWebServices.CloudKitEncryptedWebServices({
            containerIdentifier: config.containerIdentifier,
            environment: config.environment || "development",
            apiToken: String(config.apiToken || ""),
            authTokenStore: transport.authTokenStore,
            fetchImpl: transport.fetch
          });
          arborsSavedSync = createArborStateSync({
            storage: window.localStorage,
            accountId, client,
            isCurrent: () => accountSessionCurrent(session) && arborsBetaEnabled(),
            onStatus(status) {
              state.arborSyncStatus = status;
              document.dispatchEvent(new CustomEvent("arbor:sync-status-changed", { detail: status }));
            },
            onState() { document.dispatchEvent(new Event("arbor:state-sync-updated")); }
          });
          arborsSavedSync.start();
        }
      } catch (_) {
        arborsSyncModule = null;
        state.arborSyncStatus = { status: "error", message: "Saved Arbors are available in this browser. iCloud sync couldn’t start." };
      }
    }
    if (session !== state.accountSession || !arborsBetaEnabled()) return null;
    const notes = [];
    for (const note of state.notes) {
      if (!isActiveArborNote(note.recordName)) continue;
      const source = readArborNote(note);
      if (!source) continue;
      notes.push({ ...source, recordName: source.noteId, bodyAvailable: true, modifiedAt: note.modifiedAt, path: note.path });
    }
    return { accountId, session, ready: true, demo: state.demo, notes };
  }

  async function openArborsBeta() {
    if (!arborsBetaEnabled()) return;
    const session = state.accountSession;
    try {
      arborsBetaModule ||= import("./arbors-beta.mjs");
      const { mountArborsBeta } = await arborsBetaModule;
      if (session !== state.accountSession || !arborsBetaEnabled()) return;
      arborsBeta ||= mountArborsBeta({
        workspace: $("arbors-workspace"),
        onVisibility: setArborsWorkspaceVisible,
        savedAPI: {
          getArborContext: savedArborContext,
          isActive: isActiveArborNote,
          getArborStateStore: context => arborsSavedSync?.accountId === context.accountId && context.session === state.accountSession
            ? arborsSavedSync.store : null,
          getArborSyncStatus: () => state.arborSyncStatus
        },
        launch: $("arbors-beta-launch"),
        returnButton: $("arbors-beta-return"),
        isEnabled: arborsBetaEnabled,
        readLibrary: readArborLibrary,
        readSource: readArborSource,
        isActive: isActiveArborNote,
        selectedNote: () => state.selectedRecordName,
        openSource: openArborSource
      });
      closeMobileNavigation();
      closeSearchResults(false);
      arborsBeta.open();
    } catch (_) {
      arborsBetaModule = null;
      showToast("Arbors couldn’t open. Try again.", true);
    }
  }

  function getArborContext() {
    const userRecordName = state.user && state.user.userRecordName ? String(state.user.userRecordName).trim() : "";
    const accountId = state.demo ? "sample-preview" : userRecordName;
    const ready = Boolean(accountId && (state.demo || (state.database && !state.accountCacheSuspended)));
    const notes = state.notes.map(function (note) {
      const fieldBody = state.nativeSchema ? fieldValue(note.record, "text") : note.editorBody;
      const cachedBody = state.bodyCache.get(note.recordName);
      const canonicalBody = typeof fieldBody === "string" ? fieldBody : (typeof cachedBody === "string" ? cachedBody : "");
      const bodyAvailable = typeof fieldBody === "string" || typeof cachedBody === "string";
      const bodyHasUnsavedChanges = state.selectedRecordName === note.recordName && state.dirty;
      return {
        noteId: note.recordName,
        recordName: note.recordName,
        title: note.title,
        body: canonicalBody,
        bodyAvailable: bodyAvailable && !bodyHasUnsavedChanges,
        createdAt: note.createdAt,
        modifiedAt: note.modifiedAt,
        archived: isArchived(note.record),
        path: note.path
      };
    });
    return {
      accountId: accountId,
      session: state.accountSession,
      ready: ready,
      demo: state.demo,
      notes: notes
    };
  }

  function noteBodyReady(note) {
    return noteBodyLoaded(note);
  }

  async function paintCachedLibrary() {
    if (demoMode || state.paintedFromCache) return Boolean(state.paintedFromCache);
    try {
      const cache = await loadAccountCache();
      const stored = cache.readStoredAccountRecordName(window.localStorage);
      if (!stored) return false;
      state.connectionUserID = stored;
      state.cacheKey = libraryCacheKey(stored);
      state.accountCacheSuspended = false;
      loadNoteHistory(state.cacheKey);
      loadEditQueue();
      const restored = await restoreLibraryCache();
      state.loadingRecords = false;
      let cachedRich;
      try {
        cachedRich = await prepareRichLibrary();
      } catch (error) {
        console.warn("Could not restore the rich-note library from this browser.", error);
      }
      if (state.connectionUserID !== stored || state.accountCacheSuspended || state.prepareInitialNotes) return false;
      const hasLegacyNotes = restored && state.records.size > 0 &&
        launchLibrary?.cachedLibraryIsPaintable({ records: Array.from(state.records.values()) });
      if (!hasLegacyNotes && !cachedRich?.notes.size) return false;
      state.paintedFromCache = true;
      syncDerivedCollections();
      showApp();
      renderAll();
      const restoredState = restoreOpenTabsForLoadedNotes();
      let note = state.preferences.tabsEnabled ? restoredState.note : currentNoteFromHistory();
      if (!note) note = orderedLibraryNotes().find(noteBodyReady) || null;
      if (note && !note.rich && !noteBodyReady(note)) note = null;
      selectRestoredNote(note || null);
      setConnection("Showing notes saved in this browser…", false);
      const session = state.accountSession;
      loadAppearanceSyncModule().then(({ readLocalAppearance }) => {
        if (session !== state.accountSession || state.connectionUserID !== stored || state.accountCacheSuspended || appearanceSavedSync) return;
        const local = readLocalAppearance(window.localStorage, stored);
        if (local) applySharedAppearance(local);
      }).catch(() => {});
      return true;
    } catch (_) {
      state.loadingRecords = false;
      return false;
    }
  }

  async function finishStartup(cloudKitError) {
    if (state.startupFinished) return;
    state.startupFinished = true;
    if (state.paintPromise) await state.paintPromise;
    if (demoMode || (!cloudKitError && window.CloudKit)) {
      initializeCloudKit();
      return;
    }
    const scriptFailure = cloudKitError && /^APPLE_CLOUDKIT_/.test(String(cloudKitError.code || ""));
    const message = scriptFailure
      ? "Arbor couldn’t load Apple’s sign-in service. Check your connection, then reload."
      : "Arbor couldn’t restore its iCloud session. Your browser may still be signed in to Apple; reload Arbor to retry.";
    if (state.paintedFromCache) showCachedSignInFailure(message);
    else if (!window.CloudKit) {
      showWelcomeCheckError();
      setWelcomeStatus(message, false);
    } else initializeCloudKit();
  }

  state.paintPromise = demoMode ? Promise.resolve(false) : paintCachedLibrary();
  window.arborWeb = {
    clearDrafts: clearDrafts,
    prepareForShellUpdate: prepareForShellUpdate,
    cancelShellUpdatePreparation: cancelShellUpdatePreparation,
    getArborContext: getArborContext,
    finishStartup: finishStartup
  };
  if (!window.__arborStartFromBootstrap) {
    state.paintPromise.then(function () { return finishStartup(window.__arborCloudKitStartupError || null); });
  }
})();
