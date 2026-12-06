(() => {
  const enabledToggle = document.getElementById("enabled-toggle");
  const spawnedCountEl = document.getElementById("spawned-count");
  const terminateBtn = document.getElementById("terminate-btn");
  const totalTabsInput = document.getElementById("total-tabs-input");
  const staggerInput = document.getElementById("stagger-input");
  const muteToggle = document.getElementById("mute-toggle");
  const totalTabsChips = Array.from(document.querySelectorAll("[data-total-tabs]"));
  const staggerChips = Array.from(document.querySelectorAll("[data-stagger]"));

  function renderStatus(data) {
    if (!data) {
      return;
    }

    const settings = data.settings || {};
    const count = Number.isFinite(data.spawnedCount) ? data.spawnedCount : 0;

    enabledToggle.checked = Boolean(settings.enabled);
    muteToggle.checked = Boolean(settings.muteSpawned);

    if (document.activeElement !== totalTabsInput) {
      totalTabsInput.value = String(settings.totalTabs ?? 20);
    }
    if (document.activeElement !== staggerInput) {
      staggerInput.value = String(settings.staggerMs ?? 300);
    }

    totalTabsChips.forEach((chip) => {
      chip.classList.toggle("active", Number(chip.dataset.totalTabs) === settings.totalTabs);
    });

    staggerChips.forEach((chip) => {
      chip.classList.toggle("active", Number(chip.dataset.stagger) === settings.staggerMs);
    });

    spawnedCountEl.textContent = String(count);
    spawnedCountEl.classList.toggle("active", count > 0);
    terminateBtn.disabled = count === 0;
    terminateBtn.textContent =
      count > 0 ? `Terminate All Tabs (${count})` : "Terminate All Tabs";
  }

  async function refreshStatus() {
    try {
      const response = await browser.runtime.sendMessage({ type: "GET_STATUS" });
      renderStatus(response);
    } catch {
      // Ignore transient popup close errors
    }
  }

  async function updateSettings(partial) {
    try {
      const response = await browser.runtime.sendMessage({
        type: "UPDATE_SETTINGS",
        settings: partial,
      });
      renderStatus(response);
    } catch {
      // Ignore transient errors
    }
  }

  enabledToggle.addEventListener("change", () => {
    updateSettings({ enabled: enabledToggle.checked });
  });

  muteToggle.addEventListener("change", () => {
    updateSettings({ muteSpawned: muteToggle.checked });
  });

  totalTabsInput.addEventListener("change", () => {
    updateSettings({ totalTabs: Number(totalTabsInput.value) });
  });

  staggerInput.addEventListener("change", () => {
    updateSettings({ staggerMs: Number(staggerInput.value) });
  });

  totalTabsChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const value = Number(chip.dataset.totalTabs);
      totalTabsInput.value = String(value);
      updateSettings({ totalTabs: value });
    });
  });

  staggerChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const value = Number(chip.dataset.stagger);
      staggerInput.value = String(value);
      updateSettings({ staggerMs: value });
    });
  });

  terminateBtn.addEventListener("click", async () => {
    terminateBtn.disabled = true;
    try {
      const response = await browser.runtime.sendMessage({ type: "TERMINATE_TABS" });
      renderStatus({
        settings: {
          enabled: enabledToggle.checked,
          totalTabs: Number(totalTabsInput.value),
          staggerMs: Number(staggerInput.value),
          muteSpawned: muteToggle.checked,
        },
        spawnedCount: response ? response.spawnedCount : 0,
      });
    } catch {
      await refreshStatus();
    }
  });

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes) {
      refreshStatus();
    }
  });

  refreshStatus();
  const pollId = window.setInterval(refreshStatus, 1000);
  window.addEventListener("unload", () => window.clearInterval(pollId));
})();
