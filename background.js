const TOTAL_TABS = 20;
const COOLDOWN_MS = 15000;

/** @type {Map<number, { pathname: string | null, index: number }>} */
const spawnedTabs = new Map();

/** @type {Map<string, number>} */
const cooldowns = new Map();

/** @type {Set<Promise<void>>} */
const inFlightSpawns = new Set();

let terminating = false;

/**
 * Update the toolbar action badge and tooltip with the active spawned tab count.
 */
function updateActionUI() {
  if (!browser.action) {
    return;
  }

  const count = spawnedTabs.size;
  browser.action.setBadgeText({ text: count > 0 ? String(count) : "" }).catch(() => {});
  browser.action.setBadgeBackgroundColor({ color: "#dc2626" }).catch(() => {});
  if (typeof browser.action.setBadgeTextColor === "function") {
    browser.action.setBadgeTextColor({ color: "#ffffff" }).catch(() => {});
  }
  browser.action
    .setTitle({
      title:
        count > 0
          ? `OF-Br3aker — Click to close ${count} spawned tab${count === 1 ? "" : "s"}`
          : "OF-Br3aker — No spawned tabs open",
    })
    .catch(() => {});
}

/**
 * Close all currently tracked spawned tabs (including any finishing in-flight).
 */
async function terminateSpawnedTabs() {
  if (terminating) {
    return;
  }
  terminating = true;

  try {
    const allIds = [];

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
 * Open `count` background tabs of sourceTab and record each tab's target fingerprint.
 */
async function spawnBackgroundTabs(sourceTab, target, count) {
  const createdIds = [];
  const promises = [];

  for (let i = 0; i < count; i += 1) {
    const spawnPromise = openBackgroundTab(sourceTab)
      .then((newTab) => {
        if (newTab && typeof newTab.id === "number") {
          spawnedTabs.set(newTab.id, target);
          createdIds.push(newTab.id);
          updateActionUI();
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

      const openedIds = await spawnBackgroundTabs(sourceTab, message.target, TOTAL_TABS - 1);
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

  return undefined;
});

browser.tabs.onRemoved.addListener((tabId) => {
  if (spawnedTabs.delete(tabId)) {
    updateActionUI();
  }
});

browser.action.onClicked.addListener(() => {
  terminateSpawnedTabs();
});

updateActionUI();
