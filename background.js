const DEFAULT_SETTINGS = {
  enabled: true,
  totalTabs: 20,
  muteSpawned: true,
  staggerMs: 300,
};

const COOLDOWN_MS = 15000;

/** @type {Map<number, { pathname: string | null, index: number }>} */
const spawnedTabs = new Map();

/** @type {Map<string, number>} */
const cooldowns = new Map();

/** @type {Set<Promise<void>>} */
const inFlightSpawns = new Set();

let cachedSettings = null;
let terminating = false;
let spawnGeneration = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULT_SETTINGS.enabled,
    totalTabs: clampInt(src.totalTabs, 2, 100, DEFAULT_SETTINGS.totalTabs),
    muteSpawned:
      typeof src.muteSpawned === "boolean" ? src.muteSpawned : DEFAULT_SETTINGS.muteSpawned,
    staggerMs: clampInt(src.staggerMs, 0, 5000, DEFAULT_SETTINGS.staggerMs),
  };
}

async function getSettings() {
  if (cachedSettings) {
    return cachedSettings;
  }
  try {
    const stored = await browser.storage.local.get(DEFAULT_SETTINGS);
    cachedSettings = sanitizeSettings(stored);
  } catch {
    cachedSettings = { ...DEFAULT_SETTINGS };
  }
  return cachedSettings;
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = sanitizeSettings({ ...current, ...(partial || {}) });
  cachedSettings = next;
  try {
    await browser.storage.local.set(next);
  } catch (err) {
    console.warn("[OF-Br3aker] Failed to save settings:", err);
  }
  updateActionUI();
  return next;
}

/**
 * Update the toolbar action badge and tooltip with active spawned tab count / ON-OFF status.
 */
function updateActionUI() {
  if (!browser.action) {
    return;
  }

  const count = spawnedTabs.size;
  const enabled = cachedSettings ? cachedSettings.enabled : true;

  if (count > 0) {
    browser.action.setBadgeText({ text: String(count) }).catch(() => {});
    browser.action.setBadgeBackgroundColor({ color: "#dc2626" }).catch(() => {});
    if (typeof browser.action.setBadgeTextColor === "function") {
      browser.action.setBadgeTextColor({ color: "#ffffff" }).catch(() => {});
    }
    browser.action
      .setTitle({
        title: `OF-Br3aker — ${count} spawned tab${count === 1 ? "" : "s"} open`,
      })
      .catch(() => {});
    return;
  }

  if (!enabled) {
    browser.action.setBadgeText({ text: "OFF" }).catch(() => {});
    browser.action.setBadgeBackgroundColor({ color: "#475569" }).catch(() => {});
    if (typeof browser.action.setBadgeTextColor === "function") {
      browser.action.setBadgeTextColor({ color: "#ffffff" }).catch(() => {});
    }
    browser.action.setTitle({ title: "OF-Br3aker — Paused (OFF)" }).catch(() => {});
    return;
  }

  browser.action.setBadgeText({ text: "" }).catch(() => {});
  browser.action.setTitle({ title: "OF-Br3aker — Ready" }).catch(() => {});
}

/**
 * Cancel any active staggered spawning and close all currently tracked spawned tabs.
 */
async function terminateSpawnedTabs() {
  spawnGeneration += 1;

  if (terminating) {
    return { ok: true, closedCount: 0 };
  }
  terminating = true;

  const allIds = [];
  try {
    const initialIds = Array.from(spawnedTabs.keys());
    if (initialIds.length > 0) {
      spawnedTabs.clear();
      updateActionUI();
      allIds.push(...initialIds);
      await Promise.allSettled(initialIds.map((id) => browser.tabs.remove(id)));
    }

    if (inFlightSpawns.size > 0) {
      await Promise.allSettled([...inFlightSpawns]);
      const stragglerIds = Array.from(spawnedTabs.keys());
      if (stragglerIds.length > 0) {
        spawnedTabs.clear();
        updateActionUI();
        allIds.push(...stragglerIds);
        await Promise.allSettled(stragglerIds.map((id) => browser.tabs.remove(id)));
      }
    }

    console.info("[OF-Br3aker] Terminated spawned tabs:", {
      count: allIds.length,
      tabIds: allIds,
    });
    return { ok: true, closedCount: allIds.length };
  } finally {
    terminating = false;
    updateActionUI();
  }
}

/**
 * Build a stable per-page + per-video fingerprint key for cooldown tracking.
 */
function getFingerprintKey(target, url) {
  let pageKey = url;
  try {
    const parsed = new URL(url);
    pageKey = `${parsed.origin}${parsed.pathname}`;
  } catch {
    // Keep raw url fallback if URL parsing fails
  }

  if (target && target.pathname) {
    return `${pageKey}::path:${target.pathname}`;
  }
  const index = target && Number.isInteger(target.index) ? target.index : -1;
  return `${pageKey}::index:${index}`;
}

/**
 * Remove expired entries from the cooldown map.
 */
function pruneCooldowns(now) {
  for (const [key, timestamp] of cooldowns.entries()) {
    if (now - timestamp >= COOLDOWN_MS) {
      cooldowns.delete(key);
    }
  }
}

/**
 * Open a background copy of sourceTab. Uses tabs.duplicate for file:// URLs
 * because Firefox forbids tabs.create with file:// URLs.
 */
async function openBackgroundTab(sourceTab) {
  if (sourceTab.url && sourceTab.url.startsWith("file:")) {
    return browser.tabs.duplicate(sourceTab.id, { active: false });
  }

  try {
    return await browser.tabs.create({
      url: sourceTab.url,
      active: false,
    });
  } catch {
    return browser.tabs.duplicate(sourceTab.id, { active: false });
  }
}

/**
 * Open background tabs of sourceTab (staggered or parallel) and record each tab's target fingerprint.
 */
async function spawnBackgroundTabs(sourceTab, target, settings) {
  const count = Math.max(1, settings.totalTabs - 1);
  const gen = spawnGeneration;
  const createdIds = [];
  const promises = [];

  const launchOne = () => {
    const spawnPromise = openBackgroundTab(sourceTab)
      .then((newTab) => {
        if (!newTab || typeof newTab.id !== "number") {
          return;
        }
        if (gen !== spawnGeneration) {
          browser.tabs.remove(newTab.id).catch(() => {});
          return;
        }
        spawnedTabs.set(newTab.id, target);
        createdIds.push(newTab.id);
        updateActionUI();

        if (settings.muteSpawned) {
          browser.tabs.update(newTab.id, { muted: true }).catch(() => {});
        }
      })
      .catch((error) => {
        console.warn("[OF-Br3aker] Failed to spawn background tab:", error);
      })
      .finally(() => {
        inFlightSpawns.delete(spawnPromise);
      });

    inFlightSpawns.add(spawnPromise);
    promises.push(spawnPromise);
  };

  for (let i = 0; i < count; i += 1) {
    if (gen !== spawnGeneration) {
      break;
    }

    launchOne();

    if (settings.staggerMs > 0 && i < count - 1) {
      await sleep(settings.staggerMs);
      if (gen !== spawnGeneration) {
        break;
      }
    }
  }

  await Promise.allSettled(promises);
  return createdIds;
}

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message.type !== "string") {
    return undefined;
  }

  if (message.type === "GET_TARGET_VIDEO") {
    return (async () => {
      const tabId = sender.tab && typeof sender.tab.id === "number" ? sender.tab.id : null;
      if (tabId === null) {
        return { isSpawned: false, target: null };
      }

      if (!spawnedTabs.has(tabId) && inFlightSpawns.size > 0) {
        await Promise.allSettled([...inFlightSpawns]);
      }

      if (!spawnedTabs.has(tabId)) {
        return { isSpawned: false, target: null };
      }

      return {
        isSpawned: true,
        target: spawnedTabs.get(tabId) || null,
      };
    })();
  }

  if (message.type === "USER_PLAYED_VIDEO") {
    return (async () => {
      const settings = await getSettings();
      if (!settings.enabled) {
        return { ok: false, reason: "disabled" };
      }

      const sourceTab = sender.tab;
      if (
        !sourceTab ||
        typeof sourceTab.id !== "number" ||
        !sourceTab.url ||
        !message.target
      ) {
        return { ok: false, reason: "invalid_sender_or_target" };
      }

      if (spawnedTabs.has(sourceTab.id)) {
        return { ok: false, reason: "ignored_spawned_tab" };
      }

      const now = Date.now();
      pruneCooldowns(now);

      const fpKey = getFingerprintKey(message.target, sourceTab.url);
      console.info("[OF-Br3aker] USER_PLAYED_VIDEO received:", {
        tabId: sourceTab.id,
        fpKey,
        target: message.target,
      });

      const lastTriggered = cooldowns.get(fpKey);
      if (typeof lastTriggered === "number" && now - lastTriggered < COOLDOWN_MS) {
        console.info("[OF-Br3aker] Cooldown active, ignoring duplicate trigger:", fpKey);
        return { ok: false, reason: "cooldown_active" };
      }

      cooldowns.set(fpKey, now);

      const openedIds = await spawnBackgroundTabs(sourceTab, message.target, settings);
      console.info("[OF-Br3aker] Spawned background tabs:", {
        count: openedIds.length,
        tabIds: openedIds,
      });
      return {
        ok: true,
        openedCount: openedIds.length,
      };
    })();
  }

  if (message.type === "GET_STATUS") {
    return (async () => ({
      settings: await getSettings(),
      spawnedCount: spawnedTabs.size,
    }))();
  }

  if (message.type === "UPDATE_SETTINGS") {
    return (async () => ({
      ok: true,
      settings: await saveSettings(message.settings),
      spawnedCount: spawnedTabs.size,
    }))();
  }

  if (message.type === "TERMINATE_TABS") {
    return (async () => {
      const result = await terminateSpawnedTabs();
      return {
        ...result,
        spawnedCount: spawnedTabs.size,
      };
    })();
  }

  return undefined;
});

browser.tabs.onRemoved.addListener((tabId) => {
  if (spawnedTabs.delete(tabId)) {
    updateActionUI();
  }
});

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }
  const merged = { ...(cachedSettings || DEFAULT_SETTINGS) };
  for (const [key, change] of Object.entries(changes)) {
    merged[key] = change.newValue;
  }
  cachedSettings = sanitizeSettings(merged);
  updateActionUI();
});

browser.commands.onCommand.addListener(async (command) => {
  if (command === "terminate-tabs") {
    await terminateSpawnedTabs();
  } else if (command === "toggle-enabled") {
    const current = await getSettings();
    const next = await saveSettings({ enabled: !current.enabled });
    console.info("[OF-Br3aker] Toggled enabled via shortcut:", next.enabled);
  }
});

getSettings().then(() => updateActionUI());
