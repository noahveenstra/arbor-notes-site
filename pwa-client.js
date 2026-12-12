import { releaseNotesView } from "./release-notes-view.mjs";
import { isVersion } from "./release-notes.mjs";

// Install affordance and explicit, user-initiated app-shell updates.

export const IOS_HINT_DISMISSED_KEY = "arbor.web.pwa-install-hint.dismissed";
export const INSTALL_PROMPT_DISMISSED_KEY = "arbor.web.pwa-install-prompt.dismissed";

const INSTALL_COPY = "Install Arbor on this device. This stores the app shell in this browser. It does not copy your notes.";
const IOS_HINT_COPY = "To install Arbor, tap Share, then Add to Home Screen.";
const UPDATE_COPY = "A new version of Arbor is ready.";
const UPDATE_CHECK_INTERVAL_MS = 5 * 60_000;
const UPDATE_CHECK_COOLDOWN_MS = 60_000;

export function isStandaloneDisplay(matchMedia, navigatorLike) {
  try {
    if (matchMedia && matchMedia("(display-mode: standalone)").matches) return true;
  } catch (_) {}
  return Boolean(navigatorLike && navigatorLike.standalone === true);
}

export function isIosSafari(userAgent, platform, maxTouchPoints) {
  const ua = String(userAgent || "");
  const ipadOsDesktop = platform === "MacIntel" && Number(maxTouchPoints) > 1;
  const iosDevice = /iPad|iPhone|iPod/.test(ua) || ipadOsDesktop;
  if (!iosDevice) return false;
  if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\/|FBAN|FBAV/.test(ua)) return false;
  return /Safari/.test(ua);
}

export function installNoticeModel(input) {
  if (input.standalone) return { kind: "hidden", copy: "", actionLabel: "" };
  if (input.hasInstallPrompt && !input.promptDismissed) {
    return { kind: "prompt", copy: INSTALL_COPY, actionLabel: "Install Arbor" };
  }
  if (input.iosSafari && !input.hintDismissed) {
    return { kind: "ios-hint", copy: IOS_HINT_COPY, actionLabel: "" };
  }
  return { kind: "hidden", copy: "", actionLabel: "" };
}

export function shouldShowUpdateToast(hasActiveRelease, workerState) {
  return Boolean(hasActiveRelease) && workerState === "installed";
}

export function readDismissed(storage, key) {
  if (!storage) return false;
  try { return storage.getItem(key) === "1"; } catch (_) { return false; }
}

export function writeDismissed(storage, key) {
  if (!storage) return;
  try { storage.setItem(key, "1"); } catch (_) {}
}

function show(el, visible) {
  if (el) el.hidden = !visible;
}

export function applyInstallNotice(doc, model) {
  const notice = doc.getElementById("pwa-notice");
  const copy = doc.getElementById("pwa-notice-copy");
  const action = doc.getElementById("pwa-notice-action");
  const dismiss = doc.getElementById("pwa-notice-dismiss");
  const settings = doc.getElementById("pwa-settings-field");
  const settingsCopy = doc.getElementById("pwa-settings-copy");
  const settingsAction = doc.getElementById("pwa-settings-install");
  const visible = model.kind !== "hidden";
  if (copy) copy.textContent = model.copy;
  if (settingsCopy) settingsCopy.textContent = model.copy;
  show(notice, visible);
  show(settings, visible);
  show(action, Boolean(model.actionLabel));
  show(settingsAction, Boolean(model.actionLabel));
  if (action && model.actionLabel) action.textContent = model.actionLabel;
  if (settingsAction && model.actionLabel) settingsAction.textContent = model.actionLabel;
  show(dismiss, model.kind === "ios-hint" || model.kind === "prompt");
}

export function startPwaClient(doc, win) {
  const pagePath = win.location && win.location.pathname || "/";
  const lastSegment = pagePath.split("/").pop() || "";
  const appScope = pagePath.endsWith("/")
    ? pagePath
    : lastSegment.includes(".")
      ? pagePath.slice(0, pagePath.lastIndexOf("/") + 1) || "/"
      : `${pagePath}/`;
  const state = {
    standalone: false,
    hasInstallPrompt: false,
    promptDismissed: readDismissed(win.sessionStorage, INSTALL_PROMPT_DISMISSED_KEY),
    hintDismissed: readDismissed(win.localStorage, IOS_HINT_DISMISSED_KEY),
    iosSafari: isIosSafari(win.navigator.userAgent, win.navigator.platform, win.navigator.maxTouchPoints)
  };
  let deferredPrompt = null;

  function render() {
    state.standalone = isStandaloneDisplay(win.matchMedia ? win.matchMedia.bind(win) : null, win.navigator);
    doc.documentElement.classList.toggle("is-standalone", state.standalone);
    applyInstallNotice(doc, installNoticeModel(state));
  }

  function dismiss() {
    const model = installNoticeModel(state);
    if (model.kind === "ios-hint") {
      state.hintDismissed = true;
      writeDismissed(win.localStorage, IOS_HINT_DISMISSED_KEY);
    } else if (model.kind === "prompt") {
      state.promptDismissed = true;
      writeDismissed(win.sessionStorage, INSTALL_PROMPT_DISMISSED_KEY);
    }
    render();
  }

  function install() {
    const promptEvent = deferredPrompt;
    if (!promptEvent || typeof promptEvent.prompt !== "function") return;
    Promise.resolve(promptEvent.prompt()).then(function () {
      return promptEvent.userChoice;
    }).then(function () {
      deferredPrompt = null;
      state.hasInstallPrompt = false;
      render();
    }).catch(function () {
      deferredPrompt = null;
      state.hasInstallPrompt = false;
      render();
    });
  }

  const action = doc.getElementById("pwa-notice-action");
  const settingsAction = doc.getElementById("pwa-settings-install");
  const dismissButton = doc.getElementById("pwa-notice-dismiss");
  if (action) action.addEventListener("click", install);
  if (settingsAction) settingsAction.addEventListener("click", install);
  if (dismissButton) dismissButton.addEventListener("click", dismiss);

  win.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredPrompt = event;
    state.hasInstallPrompt = true;
    render();
  });
  win.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    state.hasInstallPrompt = false;
    render();
  });

  const update = doc.getElementById("pwa-update");
  const updateCopy = doc.getElementById("pwa-update-copy");
  const updateApply = doc.getElementById("pwa-update-apply");
  const updateDismiss = doc.getElementById("pwa-update-dismiss");
  if (updateCopy) updateCopy.textContent = UPDATE_COPY;
  const settingsCheck = doc.getElementById("pwa-settings-check");
  const settingsStatus = doc.getElementById("pwa-settings-update-status");
  const setRunningBuild = releaseNotesView(doc);
  function status(message, icon = "") {
    if (settingsStatus && settingsStatus.textContent !== message) settingsStatus.textContent = message;
    doc.getElementById("pwa-status-icon").textContent = icon;
  }
  let offeredWorker = null;
  let dismissedWorker = null;
  let approvedWorker = null;
  let updateBusy = false;
  let updateRegistration = null;

  function setUpdateCopy(message) {
    if (updateCopy) updateCopy.textContent = message;
    status(message);
  }

  function setUpdateBusy(busy) {
    updateBusy = busy;
    if (updateApply) updateApply.disabled = busy;
    if (updateDismiss) updateDismiss.disabled = busy;
    if (settingsCheck) settingsCheck.disabled = busy;
  }

  function cancelAppPreparation() {
    const app = win.arborWeb;
    if (app && typeof app.cancelShellUpdatePreparation === "function") app.cancelShellUpdatePreparation();
  }

  function requestWorker(worker, type) {
    return new Promise(function (resolve) {
      const channel = new win.MessageChannel();
      const applying = type === "ARBOR_APPLY_UPDATE";
      let finished = false;
      function onStateChange() {
        if (worker.state === "activating" || worker.state === "activated") {
          finish({ type: "ARBOR_UPDATE_ACCEPTED" });
        }
      }
      const finish = function (result) {
        if (finished) return;
        finished = true;
        if (applying) worker.removeEventListener("statechange", onStateChange);
        win.clearTimeout(timer);
        channel.port1.close();
        resolve(result);
      };
      const timer = win.setTimeout(function () { finish({ type: "ARBOR_UPDATE_TIMEOUT" }); }, applying ? 30_000 : 8000);
      channel.port1.onmessage = function (event) { finish(event.data || { type: "ARBOR_UPDATE_REJECTED" }); };
      // Activation of this exact waiting worker also confirms the request when
      // its message port closes during takeover.
      if (applying) worker.addEventListener("statechange", onStateChange);
      try {
        worker.postMessage({ type }, [channel.port2]);
        if (applying) onStateChange();
      } catch (_) {
        channel.port2.close();
        finish({ type: "ARBOR_UPDATE_REJECTED" });
      }
    });
  }

  function waitForActivation(worker) {
    if (worker.state === "activated") return Promise.resolve(true);
    return new Promise(function (resolve) {
      let finished = false;
      const finish = function (activated) {
        if (finished) return;
        finished = true;
        win.clearTimeout(timeout);
        worker.removeEventListener("statechange", onStateChange);
        resolve(activated);
      };
      const onStateChange = function () {
        if (worker.state === "activated") finish(true);
        else if (worker.state === "redundant") finish(false);
      };
      // Bound the time the editor stays locked. The state listener for the
      // approved worker stays attached after this foreground wait ends.
      const timeout = win.setTimeout(function () { finish(false); }, 5000);
      worker.addEventListener("statechange", onStateChange);
      onStateChange();
    });
  }

  function followApprovedWorker(worker) {
    if (approvedWorker === worker) return;
    if (approvedWorker) approvedWorker.removeEventListener("statechange", finishLateUpdate);
    approvedWorker = worker;
    if (worker) worker.addEventListener("statechange", finishLateUpdate);
  }

  function finishLateUpdate() {
    if (approvedWorker?.state === "redundant") followApprovedWorker(null);
    else if (approvedWorker?.state === "activated" && dismissedWorker !== approvedWorker && !updateBusy) void applyUpdate();
  }

  async function applyUpdate() {
    if (updateBusy) return;
    setUpdateBusy(true);
    setUpdateCopy("Saving your note before updating…");
    let keepPreparationLocked = false;
    try {
      const app = win.arborWeb;
      if (!app || typeof app.prepareForShellUpdate !== "function") {
        setUpdateCopy("Arbor is still starting. Try again in a moment.");
        return;
      }
      const preparation = await app.prepareForShellUpdate();
      if (!preparation || !preparation.ok) {
        const messages = {
          capture: "Finish or submit quick capture before updating.",
          sample: "Sample preview edits reset on reload. Finish them before updating.",
          save: "Couldn't save this note. Resolve the save error, then retry."
        };
        setUpdateCopy(messages[preparation && preparation.reason] || "Arbor couldn't prepare safely. Try again in a moment.");
        return;
      }
      // A slow activation can finish after editing resumed. The preparation
      // above verifies any intervening edits before this tab reloads.
      if (approvedWorker?.state === "activated") {
        keepPreparationLocked = true;
        win.location.reload();
        return;
      }
      const serviceWorkers = win.navigator.serviceWorker;
      const registration = updateRegistration || win.__arborShellRegistration
        || (serviceWorkers && await serviceWorkers.getRegistration(appScope));
      const worker = registration && registration.waiting;
      if (!worker) {
        setUpdateCopy("The update is no longer waiting. Reopen Arbor to check again.");
        return;
      }

      const response = await requestWorker(worker, "ARBOR_APPLY_UPDATE");
      if (response.type === "ARBOR_UPDATE_BLOCKED") {
        cancelAppPreparation();
        setUpdateCopy("Close other Arbor tabs, then try again.");
        return;
      }
      // A missed acknowledgement leaves the outcome unknown. The browser can
      // still activate this worker after its message port has timed out.
      if (response.type !== "ARBOR_UPDATE_ACCEPTED" && response.type !== "ARBOR_UPDATE_TIMEOUT") {
        setUpdateCopy("Arbor couldn't start the update. Keep this tab open and try again.");
        return;
      }

      followApprovedWorker(worker);
      setUpdateCopy("Applying update…");
      if (await waitForActivation(worker)) {
        keepPreparationLocked = true;
        win.location.reload();
        return;
      }
      setUpdateCopy(worker.state === "redundant" ? "The update couldn’t finish. Check for updates again."
        : "The update is still applying. You can keep writing.");
    } catch (error) {
      console.warn("Arbor could not apply its app-shell update.", error);
      setUpdateCopy("Arbor couldn't apply the update. Keep this tab open and try again.");
    } finally {
      if (!keepPreparationLocked) {
        cancelAppPreparation();
        setUpdateBusy(false);
      }
    }
  }

  if (updateApply) updateApply.addEventListener("click", applyUpdate);
  if (updateDismiss && update) {
    updateDismiss.addEventListener("click", function () {
      if (updateBusy) return;
      dismissedWorker = offeredWorker;
      update.hidden = true;
      if (settingsCheck) settingsCheck.textContent = "Check for Updates";
    });
  }

  if (win.navigator.serviceWorker && win.location && win.location.protocol !== "file:") {
    // The controller serving this document owns its release. A waiting worker may be newer.
    const controller = win.navigator.serviceWorker.controller;
    if (controller && win.MessageChannel) {
      requestWorker(controller, "ARBOR_GET_RUNNING_BUILD").then(function (reply) {
        const digest = /^arbor-shell-([a-f0-9]{64})$/.exec(reply.cacheName);
        setRunningBuild(reply.version, digest?.[1]);
      });
    }
    function registerUpdates() {
      const registrationPromise = win.__arborShellRegistration
        ? Promise.resolve(win.__arborShellRegistration)
        : win.navigator.serviceWorker.register(new URL("sw.js", new URL(appScope, win.location.origin)).pathname, { scope: appScope, updateViaCache: "none" });
      registrationPromise.then(function (registration) {
        win.__arborShellRegistration = registration;
        updateRegistration = registration;
        if (settingsCheck) settingsCheck.disabled = false;
        const download = doc.getElementById("pwa-settings-download");
        const progress = doc.getElementById("pwa-settings-progress");
        const percent = doc.getElementById("pwa-settings-percent");
        let progressPort = null;
        let watchedWorker = null;
        let checking = false;
        let lastUpdateCheck = -Infinity;

        function watchProgress(worker) {
          if (!download) return;
          progressPort?.close();
          progressPort = null;
          download.hidden = !worker;
          percent.textContent = "";
          progress.removeAttribute("value");
          progress.removeAttribute("aria-valuetext");
          if (!worker || !win.MessageChannel) return;
          const { port1, port2 } = new win.MessageChannel();
          progressPort = port1;
          port1.onmessage = function ({ data }) {
            if (progressPort !== port1 || worker !== registration.installing) return;
            progress.max = data.total;
            progress.value = data.completed;
            const label = Math.floor(progress.position * 100) + "%";
            if (percent.textContent !== label) percent.textContent = label;
            progress.setAttribute("aria-valuetext", label + ", " + data.completed + " of " + data.total + " files processed");
          };
          try {
            worker.postMessage({ type: "ARBOR_WATCH_UPDATE" }, [port2]);
          } catch (_) {
            // The worker can finish between reading registration.installing and posting.
            port1.close();
          }
        }

        function syncUpdate(event) {
          const installing = registration.installing;
          if (watchedWorker !== installing) {
            if (watchedWorker) watchedWorker.removeEventListener("statechange", syncUpdate);
            watchedWorker = installing;
            watchProgress(registration.active && !registration.waiting && !approvedWorker ? installing : null);
            if (installing) installing.addEventListener("statechange", syncUpdate);
          }
          const worker = approvedWorker || registration.waiting;
          const ready = Boolean(approvedWorker) || shouldShowUpdateToast(registration.active, worker?.state);
          if (ready) {
            if (worker !== offeredWorker) {
              setUpdateCopy(UPDATE_COPY);
              if (win.MessageChannel) requestWorker(worker, "ARBOR_GET_RUNNING_BUILD").then(reply => {
                if (offeredWorker === worker && !updateBusy && settingsStatus?.textContent === UPDATE_COPY && isVersion(reply.version)) {
                  status("Arbor v" + reply.version + " is ready to install.", "↑");
                }
              });
            }
            offeredWorker = worker;
            const visible = dismissedWorker !== worker;
            show(update, visible);
            if (settingsCheck) settingsCheck.textContent = visible ? "Reload to update" : "Check for Updates";
          } else if (!updateBusy) {
            if (settingsStatus) {
              if (event?.target?.state === "redundant") status("The update couldn’t finish downloading. Check again.", "!");
              else if (installing) status("Downloading the update…", "↓");
              else if (offeredWorker) status("Arbor checks for updates automatically.");
            }
            offeredWorker = null;
            dismissedWorker = null;
            show(update, false);
            if (settingsCheck) settingsCheck.textContent = "Check for Updates";
          }
          return ready;
        }

        async function checkForUpdate(manual = false) {
          if (manual) dismissedWorker = null;
          // A suspended page can miss updatefound/statechange. Read the current
          // registration before any network, visibility, or cooldown guard.
          if (syncUpdate()) return;
          if (doc.hidden || !registration.active || typeof registration.update !== "function") return;
          if (win.navigator.onLine === false) {
            if (settingsStatus) status("Connect to the internet to check for updates.", "!");
            return;
          }
          if (registration.installing || checking) return;
          if (manual && settingsStatus) status("Checking for updates…", "↻");
          const now = Date.now();
          if (!manual && now - lastUpdateCheck < UPDATE_CHECK_COOLDOWN_MS) return;
          lastUpdateCheck = now;
          checking = true;
          try {
            await registration.update();
            if (!syncUpdate() && settingsStatus) {
              status(registration.installing ? "Downloading the update…" : "Arbor is up to date.", registration.installing ? "↓" : "✓");
            }
          } catch (_) {
            if (!syncUpdate() && settingsStatus) status("Couldn’t check for updates. Try again.", "!");
          } finally {
            checking = false;
          }
        }
        registration.addEventListener("updatefound", syncUpdate);
        if (settingsCheck) settingsCheck.addEventListener("click", function () {
          if (offeredWorker && !update?.hidden) void applyUpdate();
          else void checkForUpdate(true);
        });
        function resumeChecks() { void checkForUpdate(); }
        doc.addEventListener("visibilitychange", resumeChecks);
        win.addEventListener("pageshow", resumeChecks);
        win.addEventListener("focus", resumeChecks);
        win.addEventListener("online", resumeChecks);
        win.setInterval(resumeChecks, UPDATE_CHECK_INTERVAL_MS);
        resumeChecks();
      }).catch(function (error) {
        status("Couldn’t check for updates. Try again.", "!");
        if (settingsCheck) {
          settingsCheck.disabled = false;
          settingsCheck.addEventListener("click", registerUpdates, { once: true });
        }
        console.warn("Arbor could not register the app shell.", error);
      });
    }
    registerUpdates();
  } else {
    status("Update checks are unavailable in this browser.");
  }

  try {
    const media = win.matchMedia("(display-mode: standalone)");
    if (media && typeof media.addEventListener === "function") media.addEventListener("change", render);
  } catch (_) {}
  render();
}

if (typeof document !== "undefined") startPwaClient(document, window);
