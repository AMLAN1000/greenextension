// Enhanced Background Service Worker - Green Computing Focus
// Advanced monitoring with 2-day monitoring period before enforcement

const DEFAULT_WARNING_MIN = 15;
const DEFAULT_CLOSE_MIN = 20;
const CHECK_INTERVAL_MIN = 0.05;
const MONITORING_INTERVAL = 2000;
const MONITORING_PERIOD_DAYS = 2; // Monitor for 2 days before enforcing

// Energy consumption constants (estimated watts per tab state)
const ENERGY_CONSTANTS = {
  ACTIVE_TAB: 3.5,
  IDLE_TAB: 0.8,
  VIDEO_PLAYING: 8.0,
  AUDIO_PLAYING: 2.5,
  HEAVY_SITE: 5.0,
  BASE_BROWSER: 2.0,
  CARBON_INTENSITY: 475, // grams CO2 per kWh
};

let tabData = {};
let performanceData = {};
let activeAlerts = new Set();
let greenMetrics = {
  totalEnergySaved: 0,
  totalCO2Saved: 0,
  tabsClosed: 0,
  sessionStart: Date.now(),
  energyByDomain: {},
  peakMemoryUsage: 0,
  monitoringStartTime: null,
  isMonitoringPeriod: true,
  monitoringEndTime: null,
  lastSave: 0,
};

let systemMetrics = {
  totalTabs: 0,
  totalActiveTime: 0,
  totalIdleTime: 0,
  totalEstimatedSize: 0,
  totalIdleTabs: 0,
  currentEnergyUsage: 0,
  browserInfo: {},
};

let settings = {
  warningMin: DEFAULT_WARNING_MIN,
  closeMin: DEFAULT_CLOSE_MIN,
  enabled: true,
  monitoringEnabled: true,
  activityThreshold: 300,
  sizeThreshold: 5,
  showDesktopAlerts: true,
  aggressiveMode: false,
  smartSuspend: true,
  ecoMode: false,
  monitoringPeriodDays: MONITORING_PERIOD_DAYS,
  skipMonitoringPeriod: false,
};

let monitoringInterval = null;
const notificationMap = {};

// Load settings and initialize
chrome.storage.sync.get(
  {
    warningMin: DEFAULT_WARNING_MIN,
    closeMin: DEFAULT_CLOSE_MIN,
    enabled: true,
    monitoringEnabled: true,
    activityThreshold: 300,
    sizeThreshold: 5,
    showDesktopAlerts: true,
    aggressiveMode: false,
    smartSuspend: true,
    ecoMode: false,
    monitoringPeriodDays: MONITORING_PERIOD_DAYS,
    skipMonitoringPeriod: false,
  },
  (items) => {
    settings = items;
    console.log("✅ Settings loaded:", settings);

    // Load saved green metrics
    chrome.storage.local.get(["greenMetrics"], (result) => {
      if (result.greenMetrics) {
        greenMetrics = { ...greenMetrics, ...result.greenMetrics };

        // Initialize monitoring period if this is first run
        if (!greenMetrics.monitoringStartTime) {
          greenMetrics.monitoringStartTime = Date.now();
          greenMetrics.monitoringEndTime =
            Date.now() + settings.monitoringPeriodDays * 24 * 60 * 60 * 1000;
          greenMetrics.isMonitoringPeriod = !settings.skipMonitoringPeriod;
          saveGreenMetrics();
        } else {
          // Check if monitoring period has ended
          const now = Date.now();
          if (
            greenMetrics.monitoringEndTime &&
            now >= greenMetrics.monitoringEndTime
          ) {
            greenMetrics.isMonitoringPeriod = false;
            saveGreenMetrics();
          }
        }

        console.log("🌱 Green metrics loaded:", greenMetrics);
        console.log(
          `📊 Monitoring Period: ${
            greenMetrics.isMonitoringPeriod ? "ACTIVE" : "COMPLETE"
          }`
        );

        if (greenMetrics.isMonitoringPeriod) {
          const timeLeft = greenMetrics.monitoringEndTime - Date.now();
          const hoursLeft = Math.floor(timeLeft / (1000 * 60 * 60));
          console.log(
            `⏳ Time remaining in monitoring period: ${hoursLeft} hours`
          );
        }
      } else {
        // First time setup
        greenMetrics.monitoringStartTime = Date.now();
        greenMetrics.monitoringEndTime =
          Date.now() + settings.monitoringPeriodDays * 24 * 60 * 60 * 1000;
        greenMetrics.isMonitoringPeriod = !settings.skipMonitoringPeriod;
        saveGreenMetrics();
      }
    });

    requestNotificationPermission();
    startAdvancedMonitoring();

    // Initialize all existing tabs
    chrome.tabs.query({}, (tabs) => {
      console.log(`🔄 Initializing ${tabs.length} existing tabs...`);
      tabs.forEach((tab) => {
        if (tab.id) {
          markTabActive(tab.id, { url: tab.url, title: tab.title });
        }
      });
    });
  }
);

function requestNotificationPermission() {
  if (!settings.showDesktopAlerts) return;

  const statusMessage = greenMetrics.isMonitoringPeriod
    ? "Monitoring mode - Learning your habits (no tabs will be closed)"
    : "Active - Managing tabs and saving energy";

  chrome.notifications.create("setup", {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: greenMetrics.isMonitoringPeriod
      ? "📊 Green Tab Manager - Monitoring Mode"
      : "🌱 Green Tab Manager Active",
    message: statusMessage,
    priority: 1,
    requireInteraction: false,
  });

  setTimeout(() => chrome.notifications.clear("setup"), 5000);
}

// Advanced monitoring with energy calculations
async function startAdvancedMonitoring() {
  if (!settings.monitoringEnabled) {
    console.log("⏸️ Monitoring disabled");
    return;
  }

  if (monitoringInterval) clearInterval(monitoringInterval);

  console.log("🔬 Starting advanced green computing monitoring...");

  monitoringInterval = setInterval(async () => {
    try {
      // Check if monitoring period has ended
      checkMonitoringPeriodStatus();

      const tabs = await chrome.tabs.query({});
      const now = Date.now();

      let totalEnergyUsage = ENERGY_CONSTANTS.BASE_BROWSER;
      let totalIdleTabs = 0;
      let highResourceTabs = [];

      for (const tab of tabs) {
        if (!tab.id) continue;

        // Initialize data structures
        if (!performanceData[tab.id]) {
          performanceData[tab.id] = {
            history: [],
            alerts: [],
            createdAt: now,
            totalInteractions: 0,
            lastInteractionTime: now,
            pageLoadCount: 0,
            navigationCount: 0,
            estimatedSize: 0,
            activityScore: 100,
            lastAlertTime: 0,
            energyUsed: 0,
            co2Produced: 0,
            suspended: false,
          };
        }

        if (!tabData[tab.id]) {
          tabData[tab.id] = {
            lastSeen: now,
            url: tab.url,
            title: tab.title,
            warned: false,
            dismissed: false,
          };
        }

        const perf = performanceData[tab.id];
        const tabInfo = tabData[tab.id];
        const idleTime = now - (tabInfo.lastSeen || now);
        const idleSeconds = Math.floor(idleTime / 1000);

        if (idleSeconds > 60) totalIdleTabs++;

        // Calculate energy consumption for this tab
        const tabEnergy = calculateTabEnergy(tab, perf, idleSeconds);
        totalEnergyUsage += tabEnergy;

        // Track energy over time (convert monitoring interval to hours)
        const timeDeltaHours = MONITORING_INTERVAL / (1000 * 60 * 60);
        const energyUsedWh = tabEnergy * timeDeltaHours;
        perf.energyUsed += energyUsedWh;

        // FIX: Calculate CO2 properly (kWh to Wh conversion)
        // CARBON_INTENSITY is in g/kWh, so we need to convert Wh to kWh
        const co2ProducedGrams =
          (energyUsedWh / 1000) * ENERGY_CONSTANTS.CARBON_INTENSITY;
        perf.co2Produced += co2ProducedGrams;

        // Track energy by domain
        if (tab.url) {
          const domain = extractDomain(tab.url);
          if (!greenMetrics.energyByDomain[domain]) {
            greenMetrics.energyByDomain[domain] = 0;
          }
          greenMetrics.energyByDomain[domain] += energyUsedWh;
        }

        // Enhanced size estimation
        const estimatedSize = calculateTabSize(tab, perf, now, tab.audible);
        perf.estimatedSize = Math.round(estimatedSize);

        // Update peak memory tracking
        if (perf.estimatedSize > greenMetrics.peakMemoryUsage) {
          greenMetrics.peakMemoryUsage = perf.estimatedSize;
        }

        // Enhanced activity score
        const activityScore = calculateActivityScore(
          tab.active,
          idleSeconds < 60,
          tab.audible,
          tab.pinned,
          idleSeconds
        );
        perf.activityScore = Math.min(100, Math.round(activityScore));

        // Smart suspend detection (only if not in monitoring period or if explicitly enabled)
        if (settings.smartSuspend && shouldSuspendTab(tab, perf, idleSeconds)) {
          if (!perf.suspended && !greenMetrics.isMonitoringPeriod) {
            await suspendTab(tab.id);
            perf.suspended = true;
          }
        }

        // Create performance snapshot
        const snapshot = {
          timestamp: now,
          idleTime: idleSeconds,
          activityScore: perf.activityScore,
          estimatedSize: perf.estimatedSize,
          energyUsage: tabEnergy,
          isActive: tab.active,
          hasAudio: tab.audible,
          isPinned: tab.pinned,
          suspended: perf.suspended,
        };

        perf.history.push(snapshot);
        if (perf.history.length > 120) perf.history.shift();

        // Calculate moving averages
        const recent = perf.history.slice(-10);
        perf.avgActivityScore = Math.round(
          recent.reduce((sum, s) => sum + s.activityScore, 0) / recent.length
        );
        perf.avgEstimatedSize = Math.round(
          recent.reduce((sum, s) => sum + s.estimatedSize, 0) / recent.length
        );
        perf.avgEnergyUsage = (
          recent.reduce((sum, s) => sum + s.energyUsage, 0) / recent.length
        ).toFixed(2);

        // Enhanced alert system (always show alerts, even in monitoring period)
        await checkAndCreateAlerts(tab, perf, idleSeconds, now);

        // Check for high resource usage
        if (perf.inactivityAlert || perf.sizeAlert || perf.energyAlert) {
          highResourceTabs.push({
            tab,
            type: perf.energyAlert
              ? "energy"
              : perf.sizeAlert
              ? "size"
              : "inactivity",
            value: perf.energyAlert
              ? tabEnergy
              : perf.sizeAlert
              ? perf.estimatedSize
              : idleSeconds,
          });
        }
      }

      // Update system metrics
      systemMetrics.totalTabs = tabs.length;
      systemMetrics.activeTabs = tabs.filter((t) => t.active).length;
      systemMetrics.totalEstimatedSize = tabs.reduce(
        (sum, t) => sum + (performanceData[t.id]?.estimatedSize || 0),
        0
      );
      systemMetrics.totalIdleTabs = totalIdleTabs;
      systemMetrics.highResourceTabs = highResourceTabs.length;
      systemMetrics.currentEnergyUsage = totalEnergyUsage.toFixed(2);
      systemMetrics.lastUpdate = now;

      // Save green metrics periodically
      if (now - (greenMetrics.lastSave || 0) > 30000) {
        saveGreenMetrics();
      }

      // Clean up closed tabs
      const activeTabIds = new Set(tabs.map((t) => t.id));
      Object.keys(performanceData).forEach((tabId) => {
        if (!activeTabIds.has(parseInt(tabId))) {
          delete performanceData[tabId];
          activeAlerts.delete(tabId);
        }
      });
      Object.keys(tabData).forEach((tabId) => {
        if (!activeTabIds.has(parseInt(tabId))) {
          delete tabData[tabId];
        }
      });

      // Update badges
      tabs.forEach((tab) => {
        if (performanceData[tab.id]) {
          updateMonitoringBadge(tab.id);
        }
      });

      const modeLabel = greenMetrics.isMonitoringPeriod
        ? "[MONITORING]"
        : "[ACTIVE]";
      console.log(
        `🌱 ${modeLabel} Monitor: ${
          tabs.length
        } tabs, ${totalEnergyUsage.toFixed(
          1
        )}W, ${totalIdleTabs} idle, CO2: ${greenMetrics.totalCO2Saved.toFixed(
          2
        )}g`
      );
    } catch (error) {
      console.error("❌ Monitoring error:", error);
    }
  }, MONITORING_INTERVAL);
}

function checkMonitoringPeriodStatus() {
  if (!greenMetrics.isMonitoringPeriod) return;

  const now = Date.now();
  if (greenMetrics.monitoringEndTime && now >= greenMetrics.monitoringEndTime) {
    console.log(
      "🎉 Monitoring period complete! Switching to active enforcement mode."
    );
    greenMetrics.isMonitoringPeriod = false;
    saveGreenMetrics();

    // Show notification about transition
    if (settings.showDesktopAlerts) {
      chrome.notifications.create("monitoring-complete", {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "🎉 Monitoring Period Complete!",
        message:
          "Green Tab Manager will now actively manage your tabs to save energy. Check your insights!",
        priority: 2,
        requireInteraction: true,
      });
    }
  }
}

function calculateTabEnergy(tab, perf, idleSeconds) {
  let energy = 0;

  if (perf.suspended) {
    return 0.1;
  }

  if (tab.active) {
    energy += ENERGY_CONSTANTS.ACTIVE_TAB;
  } else if (idleSeconds > 300) {
    energy += ENERGY_CONSTANTS.IDLE_TAB * 0.5;
  } else {
    energy += ENERGY_CONSTANTS.IDLE_TAB;
  }

  if (tab.audible) {
    energy += ENERGY_CONSTANTS.AUDIO_PLAYING;
  }

  if (tab.url) {
    if (
      tab.url.includes("youtube.com") ||
      tab.url.includes("twitch.tv") ||
      tab.url.includes("netflix.com") ||
      tab.url.includes("vimeo.com")
    ) {
      energy += ENERGY_CONSTANTS.VIDEO_PLAYING;
    }

    const heavySites = [
      "facebook.com",
      "twitter.com",
      "x.com",
      "instagram.com",
      "discord.com",
      "slack.com",
      "figma.com",
      "notion.so",
    ];

    if (heavySites.some((site) => tab.url.includes(site))) {
      energy += ENERGY_CONSTANTS.HEAVY_SITE;
    }
  }

  if (settings.ecoMode && !tab.active) {
    energy *= 0.6;
  }

  return energy;
}

function calculateTabSize(tab, perf, now, hasAudio) {
  let estimatedSize = 0;

  if (tab.url) {
    estimatedSize += Math.min(tab.url.length / 100, 5);

    if (tab.url.includes("youtube.com") || tab.url.includes("video"))
      estimatedSize += 50;
    if (tab.url.includes("spotify") || tab.url.includes("music"))
      estimatedSize += 30;
    if (hasAudio) estimatedSize += 20;

    const heavySites = {
      "facebook.com": 40,
      "twitter.com": 35,
      "x.com": 35,
      "gmail.com": 30,
      "docs.google.com": 25,
      "sheets.google.com": 30,
      "slack.com": 45,
      "discord.com": 40,
      "figma.com": 60,
      "github.com": 20,
      "reddit.com": 35,
      "instagram.com": 45,
      "notion.so": 50,
      "trello.com": 35,
      "asana.com": 40,
    };

    for (const [site, size] of Object.entries(heavySites)) {
      if (tab.url.includes(site)) estimatedSize += size;
    }
  }

  const ageMinutes = (now - perf.createdAt) / 60000;
  estimatedSize += Math.min(ageMinutes / 10, 20);

  estimatedSize += Math.min(perf.totalInteractions * 0.5, 10);
  estimatedSize += Math.min(perf.pageLoadCount * 2, 15);

  return estimatedSize;
}

function calculateActivityScore(
  isActive,
  isRecentlyUsed,
  hasAudio,
  isPinned,
  idleSeconds
) {
  let score = 0;

  if (isActive) score += 40;
  if (isRecentlyUsed) score += 30;
  if (hasAudio) score += 20;
  if (isPinned) score += 10;

  if (idleSeconds < 60) {
    score += 20;
  } else if (idleSeconds < 300) {
    score += Math.max(0, 20 - (idleSeconds - 60) / 12);
  }

  return score;
}

function shouldSuspendTab(tab, perf, idleSeconds) {
  if (tab.active || tab.pinned || tab.audible) return false;
  if (perf.suspended) return true;

  if (settings.aggressiveMode && idleSeconds > 600) return true;
  if (idleSeconds > 1200) return true;
  if (perf.estimatedSize > 100 && idleSeconds > 300) return true;

  return false;
}

async function suspendTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url || tab.url.startsWith("chrome://")) return;

    console.log(`💤 Suspending tab ${tabId} to save energy`);

    if (performanceData[tabId]) {
      performanceData[tabId].suspendedUrl = tab.url;
      performanceData[tabId].suspendedTitle = tab.title;
    }

    await chrome.tabs.update(tabId, { url: "about:blank" });
  } catch (e) {
    console.error("Failed to suspend tab:", e);
  }
}

async function checkAndCreateAlerts(tab, perf, idleSeconds, now) {
  const timeSinceLastAlert = now - perf.lastAlertTime;
  const minAlertInterval = 60000;

  // Inactivity alert
  if (
    settings.activityThreshold &&
    idleSeconds > settings.activityThreshold &&
    !tab.active &&
    timeSinceLastAlert > minAlertInterval
  ) {
    if (!perf.inactivityAlert) {
      perf.inactivityAlert = true;
      perf.lastAlertTime = now;
      createActivityAlert(tab, "inactivity", idleSeconds);
    }
  } else if (idleSeconds <= settings.activityThreshold) {
    perf.inactivityAlert = false;
  }

  // Size alert
  const sizeThresholdMB = settings.sizeThreshold * 10;
  if (
    settings.sizeThreshold &&
    perf.estimatedSize > sizeThresholdMB &&
    timeSinceLastAlert > minAlertInterval
  ) {
    if (!perf.sizeAlert) {
      perf.sizeAlert = true;
      perf.lastAlertTime = now;
      createActivityAlert(tab, "size", perf.estimatedSize);
    }
  } else if (perf.estimatedSize <= sizeThresholdMB) {
    perf.sizeAlert = false;
  }

  // Energy alert
  const energyUsage = calculateTabEnergy(tab, perf, idleSeconds);
  if (energyUsage > 10 && timeSinceLastAlert > minAlertInterval * 2) {
    if (!perf.energyAlert) {
      perf.energyAlert = true;
      perf.lastAlertTime = now;
      createActivityAlert(tab, "energy", energyUsage);
    }
  } else if (energyUsage <= 10) {
    perf.energyAlert = false;
  }
}

function updateMonitoringBadge(tabId) {
  const perf = performanceData[tabId];
  if (!perf || !settings.monitoringEnabled) return;

  // Show monitoring mode badge if in monitoring period
  if (greenMetrics.isMonitoringPeriod) {
    chrome.action.setBadgeText({ text: "📊", tabId: tabId });
    chrome.action.setBadgeBackgroundColor({ color: "#3b82f6", tabId: tabId });
    return;
  }

  if (perf.suspended) {
    chrome.action.setBadgeText({ text: "💤", tabId: tabId });
    chrome.action.setBadgeBackgroundColor({ color: "#6b7280", tabId: tabId });
  } else if (perf.inactivityAlert || perf.sizeAlert || perf.energyAlert) {
    chrome.action.setBadgeText({ text: "⚠️", tabId: tabId });
    chrome.action.setBadgeBackgroundColor({ color: "#f59e0b", tabId: tabId });
  } else if (perf.activityScore < 30) {
    chrome.action.setBadgeText({ text: "💤", tabId: tabId });
    chrome.action.setBadgeBackgroundColor({ color: "#6b7280", tabId: tabId });
  }
}

function createActivityAlert(tab, type, value) {
  if (!settings.showDesktopAlerts) return;

  let message = "";
  let title = "⚠️ Tab Alert";

  if (type === "inactivity") {
    const minutes = Math.floor(value / 60);
    title = "💤 Inactive Tab";
    message = `"${tab.title}" inactive for ${minutes}m`;
    if (greenMetrics.isMonitoringPeriod) {
      message += " (Monitoring only - won't close)";
    }
  } else if (type === "size") {
    title = "💾 High Memory";
    message = `"${tab.title}" using ~${value}MB`;
  } else if (type === "energy") {
    title = "⚡ High Energy Usage";
    message = `"${tab.title}" using ${value.toFixed(1)}W`;
  }

  const notifId = `alert-${tab.id}-${Date.now()}`;

  chrome.notifications.create(notifId, {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: title,
    message: message,
    priority: 1,
    requireInteraction: false,
  });

  notificationMap[notifId] = tab.id;

  setTimeout(() => {
    chrome.notifications.clear(notifId);
    delete notificationMap[notifId];
  }, 10000);
}

function markTabActive(tabId, info = {}) {
  const now = Date.now();
  if (!tabData[tabId]) tabData[tabId] = {};

  tabData[tabId].lastSeen = now;
  tabData[tabId].warned = false;
  tabData[tabId].dismissed = false;
  if (info.url) tabData[tabId].url = info.url;
  if (info.title) tabData[tabId].title = info.title;

  if (performanceData[tabId]) {
    performanceData[tabId].totalInteractions++;
    performanceData[tabId].lastInteractionTime = now;
    performanceData[tabId].inactivityAlert = false;
    performanceData[tabId].lowActivityAlert = false;
    performanceData[tabId].suspended = false;
  }

  if (tabData[tabId].countdownInterval) {
    clearInterval(tabData[tabId].countdownInterval);
    delete tabData[tabId].countdownInterval;
  }

  updateBadge(tabId);
}

function updateBadge(tabId) {
  if (!tabData[tabId] || !settings.enabled) {
    chrome.action.setBadgeText({ text: "", tabId: tabId });
    return;
  }

  // Don't show countdown badges during monitoring period
  if (greenMetrics.isMonitoringPeriod) {
    updateMonitoringBadge(tabId);
    return;
  }

  const now = Date.now();
  const idleTime = now - (tabData[tabId].lastSeen || now);
  const warningMs = settings.warningMin * 60 * 1000;
  const closeMs = settings.closeMin * 60 * 1000;

  if (idleTime >= warningMs && idleTime < closeMs) {
    const remainingMs = closeMs - idleTime;
    const remainingSec = Math.ceil(remainingMs / 1000);

    if (remainingSec < 60) {
      chrome.action.setBadgeText({ text: `${remainingSec}`, tabId: tabId });
    } else {
      const remainingMin = Math.ceil(remainingMs / 60000);
      chrome.action.setBadgeText({ text: `${remainingMin}m`, tabId: tabId });
    }
    chrome.action.setBadgeBackgroundColor({ color: "#ef4444", tabId: tabId });
  } else if (idleTime >= closeMs) {
    chrome.action.setBadgeText({ text: "❌", tabId: tabId });
    chrome.action.setBadgeBackgroundColor({ color: "#dc2626", tabId: tabId });
  } else {
    updateMonitoringBadge(tabId);
  }
}

function extractDomain(url) {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname;
  } catch (e) {
    return "unknown";
  }
}

function saveGreenMetrics() {
  greenMetrics.lastSave = Date.now();
  chrome.storage.local.set({ greenMetrics }, () => {
    console.log(
      "🌱 Green metrics saved - CO2:",
      greenMetrics.totalCO2Saved.toFixed(2),
      "g"
    );
  });
}

// Event listeners
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    markTabActive(activeInfo.tabId, { url: tab.url, title: tab.title });
  } catch (e) {
    console.error("Error in onActivated:", e);
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" || changeInfo.url) {
    markTabActive(tabId, { url: tab.url, title: tab.title });

    if (performanceData[tabId]) {
      performanceData[tabId].pageLoadCount++;
      if (changeInfo.url) {
        performanceData[tabId].navigationCount++;
      }
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (performanceData[tabId]) {
    const energySaved = performanceData[tabId].energyUsed || 0;
    const co2Saved = performanceData[tabId].co2Produced || 0;

    greenMetrics.totalEnergySaved += energySaved;
    greenMetrics.totalCO2Saved += co2Saved;
    greenMetrics.tabsClosed++;

    console.log(
      `Tab ${tabId} closed - Energy saved: ${energySaved.toFixed(
        2
      )}Wh, CO2 saved: ${co2Saved.toFixed(2)}g`
    );
    saveGreenMetrics();
  }

  if (tabData[tabId]?.countdownInterval) {
    clearInterval(tabData[tabId].countdownInterval);
  }
  delete tabData[tabId];
  delete performanceData[tabId];
  activeAlerts.delete(`${tabId}`);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!sender.tab && message.type === "user-activity") {
    sendResponse({ success: false });
    return true;
  }

  if (message.type === "user-activity") {
    markTabActive(sender.tab.id, {
      url: sender.tab.url,
      title: sender.tab.title,
    });
    sendResponse({ success: true });
    return true;
  } else if (message.type === "get-tab-data") {
    chrome.tabs.query({}, (allTabs) => {
      const now = Date.now();
      const openTabIds = new Set(allTabs.map((t) => t.id));

      const result = Object.entries(tabData)
        .filter(([id]) => openTabIds.has(parseInt(id)))
        .map(([id, data]) => {
          const perf = performanceData[id] || {};
          return {
            tabId: parseInt(id),
            title: data.title || "Unknown",
            url: data.url || "",
            idleMinutes: Math.floor((now - (data.lastSeen || now)) / 60000),
            idleSeconds: Math.floor((now - (data.lastSeen || now)) / 1000),
            warned: data.warned || false,
            dismissed: data.dismissed || false,
            activityScore: perf.activityScore || 0,
            estimatedSize: perf.estimatedSize || 0,
            energyUsage: calculateTabEnergy(
              allTabs.find((t) => t.id === parseInt(id)) || {},
              perf,
              Math.floor((now - (data.lastSeen || now)) / 1000)
            ),
            energyUsed: perf.energyUsed || 0,
            co2Produced: perf.co2Produced || 0,
            suspended: perf.suspended || false,
            inactivityAlert: perf.inactivityAlert || false,
            sizeAlert: perf.sizeAlert || false,
            energyAlert: perf.energyAlert || false,
            totalInteractions: perf.totalInteractions || 0,
            pageLoadCount: perf.pageLoadCount || 0,
            createdAt: perf.createdAt || now,
            ageMinutes: perf.createdAt
              ? Math.floor((now - perf.createdAt) / 60000)
              : 0,
          };
        });

      systemMetrics.totalTabs = allTabs.length;

      sendResponse({
        tabs: result,
        settings: settings,
        systemMetrics: systemMetrics,
        greenMetrics: greenMetrics,
        performanceData: performanceData,
        monitoringSupported: true,
      });
    });
    return true;
  } else if (message.type === "update-settings") {
    settings = { ...settings, ...message.settings };
    chrome.storage.sync.set(settings);

    if (message.settings.monitoringEnabled !== undefined) {
      if (message.settings.monitoringEnabled) {
        startAdvancedMonitoring();
      } else if (monitoringInterval) {
        clearInterval(monitoringInterval);
        monitoringInterval = null;
      }
    }

    // Handle skip monitoring period option
    if (message.settings.skipMonitoringPeriod !== undefined) {
      greenMetrics.isMonitoringPeriod = !message.settings.skipMonitoringPeriod;
      saveGreenMetrics();
    }

    sendResponse({ success: true });
    return true;
  } else if (message.type === "dismiss-warning") {
    const tabId = message.tabId;
    if (tabData[tabId]) {
      tabData[tabId].dismissed = true;
      tabData[tabId].lastSeen = Date.now();
      tabData[tabId].warned = false;
      if (tabData[tabId].countdownInterval) {
        clearInterval(tabData[tabId].countdownInterval);
        delete tabData[tabId].countdownInterval;
      }
      updateBadge(tabId);
    }

    if (performanceData[tabId]) {
      performanceData[tabId].inactivityAlert = false;
      performanceData[tabId].sizeAlert = false;
      performanceData[tabId].energyAlert = false;
    }

    sendResponse({ success: true });
    return true;
  } else if (message.type === "reset-green-metrics") {
    greenMetrics = {
      totalEnergySaved: 0,
      totalCO2Saved: 0,
      tabsClosed: 0,
      sessionStart: Date.now(),
      energyByDomain: {},
      peakMemoryUsage: 0,
      monitoringStartTime: Date.now(),
      monitoringEndTime:
        Date.now() + settings.monitoringPeriodDays * 24 * 60 * 60 * 1000,
      isMonitoringPeriod: !settings.skipMonitoringPeriod,
      lastSave: 0,
    };
    saveGreenMetrics();
    sendResponse({ success: true });
    return true;
  } else if (message.type === "end-monitoring-period") {
    // NEW: Allow manual end of monitoring period
    greenMetrics.isMonitoringPeriod = false;
    greenMetrics.monitoringEndTime = Date.now();
    saveGreenMetrics();

    if (settings.showDesktopAlerts) {
      chrome.notifications.create("monitoring-ended", {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "✅ Monitoring Period Ended",
        message: "Green Tab Manager is now actively managing tabs!",
        priority: 1,
        requireInteraction: false,
      });
    }

    sendResponse({ success: true });
    return true;
  }

  sendResponse({ success: false });
  return true;
});

// Auto-close alarm (only runs if NOT in monitoring period)
chrome.alarms.create("checkTabs", { periodInMinutes: CHECK_INTERVAL_MIN });

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "checkTabs" || !settings.enabled) return;

  // Skip auto-close if in monitoring period
  if (greenMetrics.isMonitoringPeriod) {
    console.log("📊 In monitoring period - tabs will not be auto-closed");
    return;
  }

  const tabs = await chrome.tabs.query({});
  const now = Date.now();
  const warningMs = settings.warningMin * 60 * 1000;
  const closeMs = settings.closeMin * 60 * 1000;

  for (const tab of tabs) {
    if (
      !tab.url ||
      tab.url.startsWith("chrome://") ||
      tab.url.startsWith("chrome-extension://") ||
      tab.url.startsWith("edge://") ||
      tab.url.startsWith("about:")
    ) {
      continue;
    }

    if (tab.active) {
      markTabActive(tab.id, { url: tab.url, title: tab.title });
      continue;
    }

    if (!tabData[tab.id]) {
      tabData[tab.id] = {
        lastSeen: now,
        url: tab.url,
        title: tab.title,
        warned: false,
        dismissed: false,
      };
      continue;
    }

    const data = tabData[tab.id];
    const idleTime = now - (data.lastSeen || now);

    updateBadge(tab.id);

    if (idleTime >= closeMs && !data.dismissed) {
      const idleMin = Math.floor(idleTime / 60000);
      console.log(`🔴 AUTO-CLOSING tab ${tab.id}: ${tab.title}`);

      // Track energy saved
      if (performanceData[tab.id]) {
        const energySaved = performanceData[tab.id].energyUsed || 0;
        const co2Saved = performanceData[tab.id].co2Produced || 0;
        greenMetrics.totalEnergySaved += energySaved;
        greenMetrics.totalCO2Saved += co2Saved;
        greenMetrics.tabsClosed++;

        console.log(
          `💚 Closing tab - Energy: ${energySaved.toFixed(
            2
          )}Wh, CO2: ${co2Saved.toFixed(2)}g`
        );
        saveGreenMetrics();
      }

      const notifId = `closed-${tab.id}-${now}`;
      await chrome.notifications.create(notifId, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "🌱 Tab Closed - Energy Saved!",
        message: `"${tab.title}" closed after ${idleMin}m\n💡 Saved ~${(
          performanceData[tab.id]?.energyUsed || 0
        ).toFixed(2)}Wh | ${(performanceData[tab.id]?.co2Produced || 0).toFixed(
          1
        )}g CO₂`,
        priority: 2,
        requireInteraction: false,
      });

      setTimeout(async () => {
        try {
          await chrome.tabs.remove(tab.id);
          delete tabData[tab.id];
          delete performanceData[tab.id];
        } catch (e) {
          console.error("Error closing tab:", e);
        }
      }, 1500);
    } else if (idleTime >= warningMs && !data.warned && !data.dismissed) {
      data.warned = true;
      const remainingMs = closeMs - idleTime;
      const remainingSec = Math.ceil(remainingMs / 1000);

      console.log(
        `⚠️ WARNING tab ${tab.id}: ${tab.title} - ${remainingSec}s left`
      );

      const warningWindow = await chrome.windows.create({
        url: chrome.runtime.getURL("warning.html"),
        type: "popup",
        width: 420,
        height: 320,
        focused: true,
      });

      const notifId = `warning-${tab.id}-${now}`;
      await chrome.notifications.create(notifId, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "⚠️ Tab Closing Soon!",
        message: `"${tab.title}"\n\n⏱️ ${remainingSec}s remaining\nClick to keep open`,
        priority: 2,
        requireInteraction: true,
        buttons: [{ title: "✓ Keep Open" }, { title: "👁️ View Tab" }],
      });

      notificationMap[notifId] = tab.id;

      if (data.countdownInterval) {
        clearInterval(data.countdownInterval);
      }

      data.countdownInterval = setInterval(async () => {
        const currentIdleTime = Date.now() - (data.lastSeen || Date.now());
        const remaining = Math.max(
          0,
          Math.ceil((closeMs - currentIdleTime) / 1000)
        );

        if (remaining <= 0 || data.dismissed) {
          clearInterval(data.countdownInterval);
          delete data.countdownInterval;
          return;
        }

        updateBadge(tab.id);
      }, 1000);
    }
  }
});

chrome.notifications.onButtonClicked.addListener(async (notifId, btnIdx) => {
  const tabId = notificationMap[notifId];
  if (!tabId) return;

  if (btnIdx === 0) {
    if (tabData[tabId]) {
      tabData[tabId].dismissed = true;
      tabData[tabId].lastSeen = Date.now();
      tabData[tabId].warned = false;
      if (tabData[tabId].countdownInterval) {
        clearInterval(tabData[tabId].countdownInterval);
        delete tabData[tabId].countdownInterval;
      }
      updateBadge(tabId);
    }
  } else if (btnIdx === 1) {
    try {
      await chrome.tabs.update(tabId, { active: true });
      const tab = await chrome.tabs.get(tabId);
      await chrome.windows.update(tab.windowId, { focused: true });
      markTabActive(tabId, { url: tab.url, title: tab.title });
    } catch (e) {
      console.error("Error switching to tab:", e);
    }
  }

  chrome.notifications.clear(notifId);
  delete notificationMap[notifId];
});

chrome.notifications.onClicked.addListener(async (notifId) => {
  const tabId = notificationMap[notifId];
  if (!tabId) return;

  try {
    await chrome.tabs.update(tabId, { active: true });
    const tab = await chrome.tabs.get(tabId);
    await chrome.windows.update(tab.windowId, { focused: true });
    markTabActive(tabId, { url: tab.url, title: tab.title });
  } catch (e) {
    console.error("Error switching to tab:", e);
  }

  chrome.notifications.clear(notifId);
});

chrome.notifications.onClosed.addListener((notifId) => {
  delete notificationMap[notifId];
});

chrome.runtime.onInstalled.addListener(() => {
  console.log("🌱 Green Tab Manager Extension Installed");
  requestNotificationPermission();

  chrome.tabs.query({}, (tabs) => {
    tabs.forEach((tab) => {
      if (tab.id) {
        markTabActive(tab.id, { url: tab.url, title: tab.title });
      }
    });
  });
});

console.log("✅ Green Tab Manager with Advanced Monitoring Loaded");
