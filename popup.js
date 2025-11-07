// Green Tab Manager - Visual Dashboard with Monitoring Period

let updateInterval = null;

document.addEventListener("DOMContentLoaded", () => {
  console.log("🚀 Green Tab Manager Dashboard Loading...");
  updateData();

  // Update every 2 seconds for real-time data
  updateInterval = setInterval(updateData, 2000);

  console.log("✅ Dashboard Active");
});

async function updateData() {
  chrome.runtime.sendMessage({ type: "get-tab-data" }, (response) => {
    if (!response) {
      console.error("❌ Failed to get tab data");
      return;
    }

    const { tabs, systemMetrics, greenMetrics } = response;

    // Update timestamp
    const timestamp = new Date().toLocaleTimeString();
    document.getElementById(
      "timestamp"
    ).textContent = `Last update: ${timestamp}`;

    // Update monitoring period banner
    updateMonitoringPeriodBanner(greenMetrics);

    // Update environmental impact
    document.getElementById("energySaved").textContent = (
      greenMetrics.totalEnergySaved || 0
    ).toFixed(1);
    document.getElementById("co2Saved").textContent = (
      greenMetrics.totalCO2Saved || 0
    ).toFixed(1);
    document.getElementById("tabsClosed").textContent =
      greenMetrics.tabsClosed || 0;

    // Update current metrics
    document.getElementById("currentPower").textContent = `${
      systemMetrics.currentEnergyUsage || 0
    }W`;
    document.getElementById("totalTabs").textContent = tabs.length;
    document.getElementById("idleTabs").textContent =
      systemMetrics.totalIdleTabs || 0;
    document.getElementById("totalMemory").textContent = Math.round(
      systemMetrics.totalEstimatedSize || 0
    );

    // Update top energy consumers
    updateTopEnergyDomains(greenMetrics);

    // Update tabs list
    updateTabsList(tabs);
  });
}

function updateMonitoringPeriodBanner(greenMetrics) {
  const existingBanner = document.getElementById("monitoringPeriodBanner");

  if (greenMetrics.isMonitoringPeriod) {
    const now = Date.now();
    const timeLeft = greenMetrics.monitoringEndTime - now;
    const hoursLeft = Math.floor(timeLeft / (1000 * 60 * 60));
    const daysLeft = Math.floor(hoursLeft / 24);
    const remainingHours = hoursLeft % 24;

    let timeDisplay = "";
    if (daysLeft > 0) {
      timeDisplay = `${daysLeft}d ${remainingHours}h`;
    } else {
      timeDisplay = `${hoursLeft}h`;
    }

    if (!existingBanner) {
      const banner = document.createElement("div");
      banner.id = "monitoringPeriodBanner";
      banner.className = "monitoring-period-banner";
      banner.innerHTML = `
        <div class="monitoring-icon">📊</div>
        <div class="monitoring-content">
          <div class="monitoring-title">Monitoring Period Active</div>
          <div class="monitoring-desc">
            Learning your browsing habits. Tabs won't be auto-closed yet.
          </div>
          <div class="monitoring-time">
            <strong>${timeDisplay}</strong> remaining
          </div>
        </div>
        <button class="btn-end-monitoring" id="endMonitoringBtn">
          End Early & Activate
        </button>
      `;

      const content = document.querySelector(".content");
      content.insertBefore(banner, content.firstChild);

      // Add click handler for end monitoring button
      document
        .getElementById("endMonitoringBtn")
        .addEventListener("click", () => {
          if (
            confirm(
              "Are you sure you want to end the monitoring period early? The extension will start actively managing tabs."
            )
          ) {
            chrome.runtime.sendMessage(
              { type: "end-monitoring-period" },
              (response) => {
                if (response && response.success) {
                  console.log("✅ Monitoring period ended");
                }
              }
            );
          }
        });
    } else {
      // Update time remaining
      existingBanner.querySelector(".monitoring-time").innerHTML = `
        <strong>${timeDisplay}</strong> remaining
      `;
    }
  } else {
    // Remove banner if monitoring period is complete
    if (existingBanner) {
      existingBanner.remove();
    }
  }
}

function updateTopEnergyDomains(greenMetrics) {
  const container = document.getElementById("topEnergyDomains");
  const energyByDomain = greenMetrics.energyByDomain || {};

  const sortedDomains = Object.entries(energyByDomain)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  if (sortedDomains.length === 0) {
    container.innerHTML = `
      <div class="no-data">
        <div class="no-data-icon">📊</div>
        <div>No domain data available yet</div>
        <div style="font-size: 12px; margin-top: 8px; opacity: 0.7;">Browse the web to see energy consumption by domain</div>
      </div>
    `;
    return;
  }

  let html = "";
  sortedDomains.forEach(([domain, energy]) => {
    const co2 = (energy * 0.475).toFixed(2);
    html += `
      <div class="domain-card">
        <div class="domain-info">
          <div class="domain-name">${escapeHtml(domain)}</div>
          <div class="domain-co2">${co2}g CO₂ produced</div>
        </div>
        <div class="domain-energy">${energy.toFixed(2)} Wh</div>
      </div>
    `;
  });

  container.innerHTML = html;
}

function updateTabsList(tabs) {
  const container = document.getElementById("tabList");

  if (tabs.length === 0) {
    container.innerHTML = `
      <div class="no-data">
        <div class="no-data-icon">📋</div>
        <div>No tabs being monitored</div>
        <div style="font-size: 12px; margin-top: 8px; opacity: 0.7;">Open some tabs to see them here</div>
      </div>
    `;
    return;
  }

  // Sort: warnings first, then by energy usage
  const sortedTabs = [...tabs].sort((a, b) => {
    const aAlert =
      a.warned || a.inactivityAlert || a.sizeAlert || a.energyAlert;
    const bAlert =
      b.warned || b.inactivityAlert || b.sizeAlert || b.energyAlert;

    if (aAlert && !bAlert) return -1;
    if (!aAlert && bAlert) return 1;

    return (b.energyUsage || 0) - (a.energyUsage || 0);
  });

  let html = "";

  sortedTabs.forEach((tab) => {
    const hasAlert =
      tab.warned || tab.inactivityAlert || tab.sizeAlert || tab.energyAlert;
    const itemClass = tab.warned ? "danger" : hasAlert ? "warning" : "";

    // Badges
    let badges = [];
    if (tab.suspended)
      badges.push('<span class="badge badge-gray">💤 Suspended</span>');
    if (tab.warned)
      badges.push('<span class="badge badge-red">⏰ Closing</span>');
    if (tab.energyAlert)
      badges.push('<span class="badge badge-yellow">⚡ High Energy</span>');

    // Activity score color
    const activityColor =
      tab.activityScore < 20
        ? "#ef4444"
        : tab.activityScore < 40
        ? "#f59e0b"
        : tab.activityScore < 60
        ? "#fb923c"
        : "#10b981";

    // Energy color
    const energyColor =
      tab.energyUsage > 8
        ? "#ef4444"
        : tab.energyUsage > 5
        ? "#f59e0b"
        : "#10b981";

    html += `
      <div class="tab-card ${itemClass}">
        <div class="tab-header">
          <div class="tab-title">${escapeHtml(tab.title)}</div>
          <div class="tab-badges">${badges.join("")}</div>
        </div>
        
        <div class="tab-url">${escapeHtml(tab.url)}</div>
        
        <div class="tab-metrics">
          <div class="mini-metric">
            <div class="mini-metric-label">Activity</div>
            <div class="mini-metric-value" style="color: ${activityColor}">${
      tab.activityScore || 0
    }</div>
          </div>
          <div class="mini-metric">
            <div class="mini-metric-label">Energy</div>
            <div class="mini-metric-value" style="color: ${energyColor}">${(
      tab.energyUsage || 0
    ).toFixed(1)}W</div>
          </div>
          <div class="mini-metric">
            <div class="mini-metric-label">Memory</div>
            <div class="mini-metric-value">${tab.estimatedSize || 0}MB</div>
          </div>
          <div class="mini-metric">
            <div class="mini-metric-label">Age</div>
            <div class="mini-metric-value">${tab.ageMinutes || 0}m</div>
          </div>
          <div class="mini-metric">
            <div class="mini-metric-label">Idle</div>
            <div class="mini-metric-value">${tab.idleMinutes || 0}m</div>
          </div>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// Cleanup on close
window.addEventListener("unload", () => {
  if (updateInterval) {
    clearInterval(updateInterval);
  }
});
