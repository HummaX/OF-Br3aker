(() => {
  const WAIT_TIMEOUT_MS = 15000;
  const PLAY_VERIFY_DELAY_MS = 1500;

  let isSpawnedTab = false;
  let isAutoClicking = false;

  /**
   * Strip query parameters/tokens and hash from a URL, returning only its pathname.
   */
  function extractCleanPathname(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") {
      return null;
    }

    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
      return null;
    }

    try {
      const parsed = new URL(trimmed, window.location.href);
      return parsed.pathname || null;
    } catch {
      return trimmed.split(/[?#]/)[0] || null;
    }
  }

  /**
   * Extract the clean pathname from the wrapper's thumbnail <img> or <video> poster.
   */
  function getWrapperPathname(wrapper) {
    if (!wrapper) {
      return null;
    }

    const img = wrapper.querySelector("img");
    if (img) {
      const imgSrc =
        img.getAttribute("src") ||
        img.currentSrc ||
        img.getAttribute("data-src") ||
        "";
      const path = extractCleanPathname(imgSrc);
      if (path) {
        return path;
      }
    }

    const video = wrapper.querySelector("video");
    if (video) {
      const posterSrc = video.getAttribute("poster") || video.poster || "";
      const path = extractCleanPathname(posterSrc);
      if (path) {
        return path;
      }
    }

    const posterEl = wrapper.querySelector(".vjs-poster");
    if (posterEl) {
      const bg = window.getComputedStyle(posterEl).backgroundImage || posterEl.style.backgroundImage || "";
      const match = bg.match(/url\(["']?([^"')]+)["']?\)/i);
      if (match && match[1]) {
        const path = extractCleanPathname(match[1]);
        if (path) {
          return path;
        }
      }
    }

    return null;
  }

  /**
   * Build the target fingerprint for a .video-wrapper element.
   */
  function getVideoFingerprint(wrapper) {
    const wrappers = Array.from(document.querySelectorAll(".video-wrapper"));
    return {
      pathname: getWrapperPathname(wrapper),
      index: wrappers.indexOf(wrapper),
    };
  }

  /**
   * Locate the matching .video-wrapper by clean pathname, falling back to index when allowed.
   */
  function findMatchingWrapper(target, allowIndexFallback) {
    if (!target) {
      return null;
    }

    const wrappers = Array.from(document.querySelectorAll(".video-wrapper"));
    if (target.pathname) {
      const byPath = wrappers.find((w) => getWrapperPathname(w) === target.pathname);
      if (byPath) {
        return byPath;
      }
    }

    if ((!target.pathname || allowIndexFallback) && Number.isInteger(target.index) && target.index >= 0) {
      return wrappers[target.index] || null;
    }

    return null;
  }

  /**
   * Scroll the target wrapper into view, click its play button, and verify playback after 1.5s.
   */
  function playWrapper(wrapper) {
    const playBtn = wrapper.querySelector("button.vjs-big-play-button");
    if (!playBtn) {
      return;
    }

    wrapper.scrollIntoView({ block: "center" });
    console.info("[OF-Br3aker] Clicking matching wrapper play button:", wrapper);

    isAutoClicking = true;
    try {
      playBtn.click();
    } finally {
      isAutoClicking = false;
    }

    window.setTimeout(async () => {
      const video = wrapper.querySelector("video");
      if (!video || !video.paused) {
        return;
      }

      try {
        await video.play();
        console.info("[OF-Br3aker] Resumed video playback after 1.5s check");
      } catch {
        try {
          video.muted = true;
          await video.play();
          console.info("[OF-Br3aker] Resumed video playback muted after autoplay block");
        } catch (err) {
          console.warn("[OF-Br3aker] Autoplay fallback failed:", err);
        }
      }
    }, PLAY_VERIFY_DELAY_MS);
  }

  // Capture-phase listener ensures fingerprinting runs before any page click handler alters the DOM.
  document.addEventListener(
    "click",
    (event) => {
      if (isSpawnedTab || isAutoClicking) {
        return;
      }

      const targetEl = event.target instanceof Element ? event.target : null;
      const playBtn = targetEl ? targetEl.closest("button.vjs-big-play-button") : null;
      if (!playBtn) {
        return;
      }

      const wrapper = playBtn.closest(".video-wrapper");
      if (!wrapper) {
        return;
      }

      const target = getVideoFingerprint(wrapper);
      console.info("[OF-Br3aker] User clicked video:", target);
      browser.runtime.sendMessage({ type: "USER_PLAYED_VIDEO", target }).catch(() => {});
    },
    true
  );

  async function initSpawnedTab() {
    let response;
    try {
      response = await browser.runtime.sendMessage({ type: "GET_TARGET_VIDEO" });
    } catch {
      return;
    }

    if (!response || !response.isSpawned || !response.target) {
      return;
    }

    isSpawnedTab = true;
    const target = response.target;
    console.info("[OF-Br3aker] Spawned tab waiting for target video:", target);

    const findReadyWrapper = (allowIndexFallback) => {
      const wrapper = findMatchingWrapper(target, allowIndexFallback);
      if (wrapper && wrapper.querySelector("button.vjs-big-play-button")) {
        return wrapper;
      }
      return null;
    };

    const immediate = findReadyWrapper(!target.pathname);
    if (immediate) {
      playWrapper(immediate);
      return;
    }

    let settled = false;
    let observer = null;
    let timeoutId = null;

    const cleanup = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const tryTrigger = (allowIndexFallback) => {
      if (settled) {
        return true;
      }
      const wrapper = findReadyWrapper(allowIndexFallback);
      if (!wrapper) {
        return false;
      }
      settled = true;
      cleanup();
      playWrapper(wrapper);
      return true;
    };

    observer = new MutationObserver(() => {
      tryTrigger(!target.pathname);
    });

    const observeRoot = document.documentElement || document.body;
    if (observeRoot) {
      observer.observe(observeRoot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src", "poster", "class"],
      });
    }

    timeoutId = window.setTimeout(() => {
      if (!settled) {
        const triggered = tryTrigger(true);
        if (!triggered) {
          settled = true;
          cleanup();
        }
      }
    }, WAIT_TIMEOUT_MS);
  }

  initSpawnedTab();
})();
