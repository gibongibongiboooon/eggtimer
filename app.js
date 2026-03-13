(() => {
  const PRESETS = {
    soft: 6 * 60,
    medium: 8 * 60,
    hard: 10 * 60,
  };

  const DIAL_CIRCUMFERENCE = 2 * Math.PI * 46; // r=46 in SVG

  const $ = (id) => document.getElementById(id);
  const dialProgress = document.querySelector(".dial__progress");

  const timeText = $("timeText");
  const hintText = $("hintText");
  const pillState = $("pillState");
  const pillMode = $("pillMode");
  const customMin = $("customMin");
  const customSec = $("customSec");
  const applyCustom = $("applyCustom");
  const startPause = $("startPause");
  const reset = $("reset");
  const notify = $("notify");
  const soundState = $("soundState");
  const toggleSound = $("toggleSound");

  let totalSeconds = PRESETS.soft;
  let remainingSeconds = totalSeconds;
  let isRunning = false;
  let endTimeMs = 0;
  let tickIntervalId = null;
  let modeLabel = "Preset";
  let soundEnabled = true;
  let hasNotifiedPermission = false;
  let audioCtx = null;

  function clampInt(value, min, max) {
    const n = Number.parseInt(String(value), 10);
    if (Number.isNaN(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function formatMMSS(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function setPills() {
    pillState.textContent = isRunning ? "Running" : remainingSeconds === 0 ? "Done" : "Ready";
    pillMode.textContent = modeLabel;
  }

  function setStartPauseLabel() {
    startPause.textContent = isRunning ? "Pause" : "Start";
  }

  function setProgress() {
    const pct = totalSeconds <= 0 ? 0 : remainingSeconds / totalSeconds;
    const dash = DIAL_CIRCUMFERENCE;
    const offset = dash * (1 - pct);
    dialProgress.style.strokeDasharray = String(dash);
    dialProgress.style.strokeDashoffset = String(offset);
  }

  function render() {
    timeText.textContent = formatMMSS(remainingSeconds);
    setPills();
    setStartPauseLabel();
    setProgress();
    document.body.classList.toggle("isRunning", isRunning);
    document.body.classList.toggle("isDone", remainingSeconds === 0);
    soundState.textContent = `Sound: ${soundEnabled ? "on" : "off"}`;
  }

  function stopLoop() {
    if (tickIntervalId != null) clearInterval(tickIntervalId);
    tickIntervalId = null;
  }

  function stop() {
    isRunning = false;
    endTimeMs = 0;
    stopLoop();
    render();
  }

  function resetTo(seconds, label) {
    totalSeconds = Math.max(0, Math.floor(seconds));
    remainingSeconds = totalSeconds;
    modeLabel = label;
    stop();
    hintText.textContent = "Press Start when you're ready.";
    try {
      localStorage.setItem("eggClock:lastSeconds", String(totalSeconds));
      localStorage.setItem("eggClock:lastLabel", String(modeLabel));
    } catch {
      // ignore
    }
    render();
  }

  function updateRemainingFromClock() {
    if (!isRunning) return;
    if (!endTimeMs) return;
    const msLeft = endTimeMs - Date.now();
    const nextRemaining = Math.max(0, Math.ceil(msLeft / 1000));
    if (nextRemaining !== remainingSeconds) {
      remainingSeconds = nextRemaining;
      render();
    }
    if (remainingSeconds === 0) onDone();
  }

  function start() {
    if (remainingSeconds === 0) remainingSeconds = totalSeconds;
    if (totalSeconds === 0) return;
    isRunning = true;
    endTimeMs = Date.now() + remainingSeconds * 1000;
    hintText.textContent = "Counting down...";
    setPills();
    if (tickIntervalId == null) tickIntervalId = setInterval(updateRemainingFromClock, 250);
    updateRemainingFromClock();
    render();
  }

  async function ensureAudio() {
    if (!soundEnabled) return null;
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") await audioCtx.resume();
    return audioCtx;
  }

  async function beepPattern() {
    if (!soundEnabled) return;
    const ctx = await ensureAudio();
    if (!ctx) return;

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    gain.connect(ctx.destination);

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(660, now + 0.22);
    osc.frequency.setValueAtTime(880, now + 0.44);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.62);
  }

  async function onDone() {
    remainingSeconds = 0;
    isRunning = false;
    stopLoop();
    endTimeMs = 0;
    hintText.textContent = "Done. Your eggs are ready.";
    render();
    await beepPattern();
    if (navigator.vibrate) navigator.vibrate([120, 80, 120, 80, 180]);
    await tryNotify();
  }

  function sanitizeInputs() {
    customMin.value = String(clampInt(customMin.value, 0, 999));
    customSec.value = String(clampInt(customSec.value, 0, 59));
  }

  function setFromCustom() {
    sanitizeInputs();
    const mins = clampInt(customMin.value, 0, 999);
    const secs = clampInt(customSec.value, 0, 59);
    resetTo(mins * 60 + secs, "Custom");
  }

  async function tryNotify() {
    if (!("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    try {
      new Notification("Egg Clock", { body: "Timer finished." });
    } catch {
      // ignore
    }
  }

  async function requestNotifyPermission() {
    if (!("Notification" in window)) {
      hintText.textContent = "Notifications aren't supported in this browser.";
      render();
      return;
    }
    try {
      const result = await Notification.requestPermission();
      hasNotifiedPermission = result === "granted";
      hintText.textContent =
        result === "granted"
          ? "Notifications enabled."
          : result === "denied"
            ? "Notifications blocked."
            : "Notifications not enabled.";
      render();
    } catch {
      hintText.textContent = "Couldn't request notifications.";
      render();
    }
  }

  function hookEvents() {
    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-preset");
        resetTo(PRESETS[key], "Preset");
        hintText.textContent = `${btn.textContent} selected. Press Start.`;
        render();
      });
    });

    applyCustom.addEventListener("click", setFromCustom);
    customMin.addEventListener("blur", sanitizeInputs);
    customSec.addEventListener("blur", sanitizeInputs);
    customMin.addEventListener("keydown", (e) => {
      if (e.key === "Enter") setFromCustom();
    });
    customSec.addEventListener("keydown", (e) => {
      if (e.key === "Enter") setFromCustom();
    });

    startPause.addEventListener("click", async () => {
      if (isRunning) {
        stop();
        hintText.textContent = "Paused.";
        render();
        return;
      }
      // iOS/Safari requires audio to be created after a user gesture.
      await ensureAudio();
      start();
    });

    reset.addEventListener("click", () => {
      remainingSeconds = totalSeconds;
      stop();
      hintText.textContent = "Reset. Press Start.";
      render();
    });

    toggleSound.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      try {
        localStorage.setItem("eggClock:sound", soundEnabled ? "1" : "0");
      } catch {
        // ignore
      }
      render();
    });

    notify.addEventListener("click", async () => {
      await requestNotifyPermission();
      if (hasNotifiedPermission) await tryNotify();
    });

    window.addEventListener("keydown", async (e) => {
      if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        await ensureAudio();
        if (isRunning) {
          stop();
          hintText.textContent = "Paused.";
          render();
        } else {
          start();
        }
      } else if (e.key.toLowerCase() === "r") {
        remainingSeconds = totalSeconds;
        stop();
        hintText.textContent = "Reset. Press Start.";
        render();
      }
    });

    document.addEventListener("visibilitychange", () => {
      // Ensure we catch up as soon as the tab becomes visible again.
      if (document.visibilityState === "visible") updateRemainingFromClock();
    });
  }

  function restoreState() {
    try {
      const savedSeconds = localStorage.getItem("eggClock:lastSeconds");
      const savedLabel = localStorage.getItem("eggClock:lastLabel");
      const savedSound = localStorage.getItem("eggClock:sound");
      if (savedSound === "0") soundEnabled = false;
      if (savedSeconds != null) {
        const n = Number.parseInt(savedSeconds, 10);
        if (!Number.isNaN(n) && n >= 0) {
          totalSeconds = n;
          remainingSeconds = n;
          modeLabel = savedLabel || modeLabel;
        }
      }
    } catch {
      // ignore
    }
  }

  // Init
  dialProgress.style.strokeDasharray = String(DIAL_CIRCUMFERENCE);
  dialProgress.style.strokeDashoffset = String(DIAL_CIRCUMFERENCE);
  restoreState();
  hookEvents();
  render();
})();
