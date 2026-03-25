importScripts('crypto-utils.js');

const REDIRECT_RULE_BASE = 10000;
const BYPASS_MINUTES = 15;

/** @type {{ tabId?: number, siteId?: string, since?: number }} */
let tracking = {};

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function nextMidnightMs() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function hostMatchesSite(hostname, siteHost) {
  const h = hostname.toLowerCase();
  const s = siteHost.toLowerCase();
  return h === s || h.endsWith('.' + s);
}

function requestDomainsForHost(host) {
  const h = host.toLowerCase();
  const set = new Set([h, `www.${h}`]);
  return Array.from(set);
}

function tabHostname(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

async function ensureDayRolled() {
  const data = await chrome.storage.local.get(['lastResetDate']);
  const t = todayStr();
  if (data.lastResetDate === t) return;
  await chrome.storage.local.set({
    usage: {},
    extras: {},
    lastResetDate: t,
  });
}

async function loadSitesUsageExtrasBypassPwd() {
  const data = await chrome.storage.local.get([
    'sites',
    'usage',
    'extras',
    'bypassUntil',
    'pwd',
    'lastResetDate',
  ]);
  return {
    sites: data.sites || [],
    usage: data.usage || {},
    extras: data.extras || {},
    bypassUntil: data.bypassUntil || {},
    pwd: data.pwd || null,
  };
}

function getUsageSeconds(usage, siteId, dateStr) {
  const row = usage[siteId];
  if (!row || row.date !== dateStr) return 0;
  return row.seconds || 0;
}

function effectiveLimitSeconds(site, extras) {
  const base = (site.dailyLimitMinutes ?? 180) * 60;
  const extra = extras[site.id] || 0;
  return base + extra;
}

function isNormalOverLimit(site, usage, extras, dateStr) {
  const used = getUsageSeconds(usage, site.id, dateStr);
  const lim = effectiveLimitSeconds(site, extras);
  return used >= lim;
}

function isStrictBlocked(site, bypassUntil) {
  const until = bypassUntil[site.id];
  return !until || Date.now() >= until;
}

async function refreshDynamicRules() {
  await ensureDayRolled();
  const dateStr = todayStr();
  const { sites, usage, extras, bypassUntil } = await loadSitesUsageExtrasBypassPwd();

  const addRules = [];
  let idx = 0;

  for (const site of sites) {
    const domains = requestDomainsForHost(site.host);
    let shouldRedirect = false;
    let reason = 'daily';

    if (site.mode === 'strict') {
      if (isStrictBlocked(site, bypassUntil)) {
        shouldRedirect = true;
        reason = 'strict';
      }
    } else {
      if (isNormalOverLimit(site, usage, extras, dateStr)) {
        shouldRedirect = true;
        reason = 'daily';
      }
    }

    if (!shouldRedirect) continue;

    const id = REDIRECT_RULE_BASE + idx;
    idx += 1;
    const path = `/blocked.html?siteId=${encodeURIComponent(site.id)}&reason=${encodeURIComponent(reason)}`;

    addRules.push({
      id,
      priority: 1,
      action: {
        type: 'redirect',
        redirect: {
          extensionPath: path,
        },
      },
      condition: {
        requestDomains: domains,
        resourceTypes: ['main_frame'],
      },
    });
  }

  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map((r) => r.id);

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules,
  });
}

async function scheduleMidnightAlarm() {
  await chrome.alarms.clear('daily-reset');
  const when = nextMidnightMs();
  await chrome.alarms.create('daily-reset', { when });
}

async function dailyReset() {
  const t = todayStr();
  await chrome.storage.local.set({
    usage: {},
    extras: {},
    lastResetDate: t,
  });
  await refreshDynamicRules();
}

async function flushTracking() {
  const siteId = tracking.siteId;
  const since = tracking.since;
  if (!siteId || !since) return;
  const sec = (Date.now() - since) / 1000;
  if (sec < 0.25) return;
  tracking.since = Date.now();

  await ensureDayRolled();
  const { sites } = await loadSitesUsageExtrasBypassPwd();
  const site = sites.find((s) => s.id === siteId);
  if (!site || site.mode !== 'normal') return;

  const dateStr = todayStr();
  const usage = (await chrome.storage.local.get('usage')).usage || {};
  const row = usage[siteId] && usage[siteId].date === dateStr ? usage[siteId] : { date: dateStr, seconds: 0 };
  row.seconds = (row.seconds || 0) + sec;
  usage[siteId] = row;
  await chrome.storage.local.set({ usage });

  const extras = (await chrome.storage.local.get('extras')).extras || {};
  const lim = (site.dailyLimitMinutes ?? 180) * 60 + (extras[siteId] || 0);
  if (row.seconds >= lim) {
    await refreshDynamicRules();
  }
}

async function setTrackingFromTab(tab) {
  await flushTracking();
  tracking = {};

  if (!tab?.id || !tab.url) return;

  const host = tabHostname(tab.url);
  if (!host) return;

  const { sites } = await loadSitesUsageExtrasBypassPwd();
  const site = sites.find((s) => hostMatchesSite(host, s.host));
  if (!site || site.mode !== 'normal') return;

  tracking = { tabId: tab.id, siteId: site.id, since: Date.now() };
}

async function onTabActivated(activeInfo) {
  const tab = await chrome.tabs.get(activeInfo.tabId);
  await setTrackingFromTab(tab);
}

async function onTabUpdated(tabId, changeInfo, tab) {
  if (tracking.tabId === tabId && changeInfo.url) {
    await flushTracking();
    tracking = {};
  }
  if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
    const t = await chrome.tabs.get(tabId);
    await setTrackingFromTab(t);
  }
}

async function onWindowFocusChanged(windowId) {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    await flushTracking();
    tracking = {};
    return;
  }
  const w = await chrome.windows.get(windowId, { populate: true });
  const tab = w.tabs?.find((t) => t.active);
  if (tab) await setTrackingFromTab(tab);
}

async function syncFocusedTab() {
  try {
    const w = await chrome.windows.getLastFocused({ populate: true });
    const tab = w.tabs?.find((t) => t.active);
    if (tab) await setTrackingFromTab(tab);
  } catch {
    /* ignore */
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureDayRolled();
  await scheduleMidnightAlarm();
  await refreshDynamicRules();
  await syncFocusedTab();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureDayRolled();
  await scheduleMidnightAlarm();
  await refreshDynamicRules();
  await syncFocusedTab();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'daily-reset') {
    await dailyReset();
    await scheduleMidnightAlarm();
    return;
  }
  if (alarm.name.startsWith('bypass-')) {
    const siteId = alarm.name.slice('bypass-'.length);
    const data = await chrome.storage.local.get('bypassUntil');
    const b = data.bypassUntil || {};
    delete b[siteId];
    await chrome.storage.local.set({ bypassUntil: b });
    await refreshDynamicRules();
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (
    changes.sites ||
    changes.usage ||
    changes.extras ||
    changes.bypassUntil ||
    changes.lastResetDate
  ) {
    refreshDynamicRules();
  }
});

chrome.tabs.onActivated.addListener((info) => {
  onTabActivated(info);
});
chrome.tabs.onUpdated.addListener((tabId, ch, tab) => {
  onTabUpdated(tabId, ch, tab);
});
chrome.windows.onFocusChanged.addListener((wid) => {
  onWindowFocusChanged(wid);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (!message || !message.type) return;

    if (message.type === 'EXTEND') {
      await ensureDayRolled();
      const minutes = Math.max(1, Math.min(480, Number(message.minutes) || 0));
      const siteId = message.siteId;
      const data = await chrome.storage.local.get('extras');
      const extras = data.extras || {};
      extras[siteId] = (extras[siteId] || 0) + minutes * 60;
      await chrome.storage.local.set({ extras });
      await refreshDynamicRules();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'VERIFY_STRICT') {
      const siteId = message.siteId;
      const password = String(message.password || '');
      const data = await chrome.storage.local.get('pwd');
      const pwd = data.pwd;
      if (!pwd || !pwd.saltB64 || !pwd.hashB64) {
        sendResponse({ ok: false, error: 'no_password' });
        return;
      }
      const ok = await verifyPassword(password, pwd.saltB64, pwd.hashB64);
      if (!ok) {
        sendResponse({ ok: false, error: 'wrong_password' });
        return;
      }
      const until = Date.now() + BYPASS_MINUTES * 60 * 1000;
      const bypassData = await chrome.storage.local.get('bypassUntil');
      const bypassUntil = bypassData.bypassUntil || {};
      bypassUntil[siteId] = until;
      await chrome.storage.local.set({ bypassUntil });
      await chrome.alarms.clear(`bypass-${siteId}`);
      await chrome.alarms.create(`bypass-${siteId}`, { when: until });
      await refreshDynamicRules();
      sendResponse({ ok: true, until });
      return;
    }

    if (message.type === 'GET_BLOCKED_INFO') {
      await ensureDayRolled();
      const siteId = message.siteId;
      const { sites, usage, extras, pwd } = await loadSitesUsageExtrasBypassPwd();
      const site = sites.find((s) => s.id === siteId);
      if (!site) {
        sendResponse({ error: 'not_found' });
        return;
      }
      const dateStr = todayStr();
      const used = getUsageSeconds(usage, site.id, dateStr);
      const baseLim = (site.dailyLimitMinutes ?? 180) * 60;
      const extra = extras[site.id] || 0;
      const lim = baseLim + extra;
      const nextReset = new Date();
      nextReset.setDate(nextReset.getDate() + 1);
      nextReset.setHours(0, 0, 0, 0);
      sendResponse({
        site,
        usedSeconds: used,
        limitSeconds: lim,
        baseLimitSeconds: baseLim,
        extraSeconds: extra,
        hasPwd: !!(pwd && pwd.hashB64),
        today: dateStr,
        nextResetLabel: nextReset.toLocaleString(undefined, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      });
      return;
    }
  })().then(
    () => {},
    (e) => console.error(e)
  );
  return true;
});
