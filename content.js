// Content script - detects user activity

let activityTimer = null;
const THROTTLE_MS = 15000; // Report every 15 seconds max

function reportActivity() {
  try {
    chrome.runtime.sendMessage({ type: "user-activity" });
  } catch (e) {
    console.error("Failed to report activity:", e);
  }
}

function throttledReport() {
  if (activityTimer) return;

  reportActivity();
  activityTimer = setTimeout(() => {
    activityTimer = null;
  }, THROTTLE_MS);
}

// Listen to user interactions
const events = [
  "mousemove",
  "mousedown",
  "keydown",
  "scroll",
  "touchstart",
  "click",
  "wheel",
];
events.forEach((event) => {
  window.addEventListener(event, throttledReport, { passive: true });
});

// Visibility change
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    reportActivity();
  }
});

// Initial report
reportActivity();
