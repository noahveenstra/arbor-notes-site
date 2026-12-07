import { changeSetting, defaultSettings, effectiveRules, loadSettings, resetSetting, RULES } from "./trigger-settings.mjs";
import { matchPrefix, matchPair } from "./markdown-typing-rules.mjs";
import { markdownPreferenceDelta } from "./writing-preference-sync.mjs";

const storageKey = "arbor.web.markdown-typing.v1";
const control = name => document.getElementById("markdown-typing-" + name);
const form = control("form"), rule = control("rule"), trigger = control("trigger"), enabled = control("enabled");
const status = control("status");

function readSettings(fallback) {
  try { return loadSettings(localStorage.getItem(storageKey)); }
  catch { return fallback; }
}

let profile = readSettings(defaultSettings());
let rules = effectiveRules(profile);
let pairRules = activePairs();
let sessionOnly = false;
let writeAccountSettings = null;

function activePairs() {
  return rules.filter(item => item.enabled && item.form === "pair");
}

function setProfile(next) {
  if (!Object.keys(markdownPreferenceDelta(profile, next)).length) return;
  profile = next;
  rules = effectiveRules(profile);
  pairRules = activePairs();
  window.dispatchEvent(new Event("arbor-markdown-typing-changed"));
}

function showRule() {
  const selected = rules.find(item => item.id === rule.value);
  control("availability").textContent = selected.form === "pair"
    ? "Type the trigger before and after the text to format it."
    : "Type the trigger at the start of a paragraph, then press Space.";
  const hint = {
    number: "Use {n} for the list number.",
    line: "Enter the characters before the space.",
    pair: "Use the same trigger on both sides of the words.",
  };
  control("hint").textContent = hint[selected.form] + " Default: " + selected.defaultTrigger;
  trigger.value = selected.trigger;
  trigger.removeAttribute("aria-invalid");
  trigger.removeAttribute("aria-errormessage");
  enabled.checked = selected.enabled;
}

function update(action, resetIDs = []) {
  let next;
  try {
    // Account state already includes any explicit edits waiting for iCloud.
    const current = writeAccountSettings || sessionOnly ? profile : readSettings(profile);
    next = action(current);
    if (writeAccountSettings) {
      const delta = markdownPreferenceDelta(current, next);
      for (const id of resetIDs) delta["markdown:" + id] = null;
      const durable = writeAccountSettings(delta);
      showRule();
      status.textContent = durable ? "Typing shortcut updated." : "Typing shortcut applied for this visit.";
      return;
    }
  } catch (error) {
    trigger.setAttribute("aria-invalid", "true");
    trigger.setAttribute("aria-errormessage", status.id);
    status.textContent = error.message;
    return;
  }
  setProfile(next);
  showRule();
  try {
    if (Object.keys(next.overrides).length) localStorage.setItem(storageKey, JSON.stringify(next));
    else localStorage.removeItem(storageKey);
    sessionOnly = false;
    status.textContent = "Typing shortcut settings saved in this browser.";
  } catch {
    sessionOnly = true;
    status.textContent = "Settings applied for this visit. Browser storage is unavailable.";
  }
}

for (const item of RULES) rule.append(new Option(item.label, item.id));
rule.addEventListener("change", () => { showRule(); status.textContent = ""; });
form.addEventListener("submit", event => {
  event.preventDefault();
  update(current => changeSetting(current, rule.value, { trigger: trigger.value, enabled: enabled.checked }));
});
control("reset").addEventListener("click", () => update(current => resetSetting(current, rule.value), [rule.value]));
control("reset-all").addEventListener("click", () => update(defaultSettings, RULES.map(item => item.id)));
window.addEventListener("storage", event => {
  if (writeAccountSettings || event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null)) return;
  const previous = rules.find(item => item.id === rule.value);
  const hasDraft = trigger.value !== previous.trigger || enabled.checked !== previous.enabled;
  sessionOnly = false;
  setProfile(readSettings(defaultSettings()));
  if (!hasDraft) showRule();
  status.textContent = hasDraft
    ? "Settings changed in another tab. Apply to save your edits."
    : "Typing shortcut settings updated from another tab.";
});

showRule();
form.hidden = false;
status.textContent = "";
window.ArborMarkdownTyping = Object.freeze({
  browserSettings: () => readSettings(sessionOnly ? profile : defaultSettings()),
  bindAccount(next, save) {
    const switchingAccount = writeAccountSettings !== save;
    const previous = rules.find(item => item.id === rule.value);
    const hasDraft = trigger.value !== previous.trigger || enabled.checked !== previous.enabled;
    writeAccountSettings = save;
    const effective = next ?? readSettings(defaultSettings());
    const changed = Object.keys(markdownPreferenceDelta(profile, effective)).length > 0;
    setProfile(effective);
    if (switchingAccount || !hasDraft) showRule();
    if (switchingAccount) status.textContent = "";
    else if (changed && hasDraft) status.textContent = "Settings changed on another device. Apply to save your edits.";
  },
  matchPrefix: marker => matchPrefix(marker, rules),
  matchPair: (source, end, typed) => matchPair(source, end, typed, pairRules),
  canClosePair: data => pairRules.some(item => item.trigger.endsWith(data)),
});
