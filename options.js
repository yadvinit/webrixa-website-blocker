function normalizeHost(input) {
  let h = input.trim().toLowerCase();
  h = h.replace(/^https?:\/\//, '');
  h = h.split('/')[0].split(':')[0];
  if (h.startsWith('www.')) h = h.slice(4);
  return h;
}

const hostEl = document.getElementById('host');
const modeEl = document.getElementById('mode');
const limitRow = document.getElementById('rowLimit');
const limitMinEl = document.getElementById('limitMin');
const btnAdd = document.getElementById('btnAdd');
const addMsg = document.getElementById('addMsg');
const siteList = document.getElementById('siteList');
const pwd1 = document.getElementById('pwd1');
const pwd2 = document.getElementById('pwd2');
const btnSavePwd = document.getElementById('btnSavePwd');
const pwdMsg = document.getElementById('pwdMsg');
const chkIncognitoPreferred = document.getElementById('chkIncognitoPreferred');
const incognitoHintOff = document.getElementById('incognitoHintOff');
const incognitoStatus = document.getElementById('incognitoStatus');
const incognitoWarn = document.getElementById('incognitoWarn');
const btnOpenExt = document.getElementById('btnOpenExt');

function isAllowedIncognitoAccess() {
  return new Promise((resolve) => {
    chrome.extension.isAllowedIncognitoAccess((allowed) => resolve(allowed));
  });
}

async function getIncognitoPreferred() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  if (settings.incognitoPreferred === undefined) return true;
  return !!settings.incognitoPreferred;
}

async function setIncognitoPreferred(value) {
  const { settings = {} } = await chrome.storage.local.get('settings');
  settings.incognitoPreferred = value;
  await chrome.storage.local.set({ settings });
}

async function refreshIncognitoUi() {
  if (!chkIncognitoPreferred || !incognitoStatus) return;

  const preferred = await getIncognitoPreferred();
  chkIncognitoPreferred.checked = preferred;

  const allowed = await isAllowedIncognitoAccess();

  if (!preferred) {
    incognitoHintOff.style.display = 'block';
    incognitoStatus.textContent = '';
    incognitoWarn.style.display = 'none';
    return;
  }

  incognitoHintOff.style.display = 'none';

  if (allowed) {
    incognitoStatus.textContent = 'Incognito blocking is on (Chrome allows this extension in Incognito).';
    incognitoWarn.style.display = 'none';
  } else {
    incognitoStatus.textContent = 'Incognito blocking is not active yet in private windows.';
    incognitoWarn.style.display = 'block';
  }
}

if (chkIncognitoPreferred) {
  chkIncognitoPreferred.addEventListener('change', async () => {
    await setIncognitoPreferred(chkIncognitoPreferred.checked);
    await refreshIncognitoUi();
  });
}

if (btnOpenExt) {
  btnOpenExt.addEventListener('click', () => {
    const id = chrome.runtime.id;
    chrome.tabs.create({ url: `chrome://extensions/?id=${id}` });
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshIncognitoUi();
});

modeEl.addEventListener('change', () => {
  limitRow.style.display = modeEl.value === 'normal' ? 'flex' : 'none';
});

async function loadSites() {
  const { sites = [] } = await chrome.storage.local.get('sites');
  return sites;
}

async function saveSites(sites) {
  await chrome.storage.local.set({ sites });
}

function renderList(sites) {
  if (!sites.length) {
    siteList.innerHTML = '<span class="muted">No sites yet.</span>';
    return;
  }
  siteList.innerHTML = '';
  sites.forEach((s) => {
    const div = document.createElement('div');
    div.className = 'site-item';
    const left = document.createElement('div');
    left.innerHTML = `<div class="site-host">${escapeHtml(s.host)}</div>
      <div class="muted" style="font-size:12px;margin-top:4px">
        ${s.mode === 'strict' ? '<span class="badge strict">Strict</span>' : `<span class="badge">Normal · ${s.dailyLimitMinutes} min/day</span>`}
      </div>`;

    if (s.mode === 'normal') {
      const editRow = document.createElement('div');
      editRow.className = 'inline-row';
      editRow.style.marginTop = '8px';
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = '0';
      inp.max = '720';
      inp.value = String(s.dailyLimitMinutes);
      inp.style.width = '76px';
      inp.title = 'Daily limit (minutes)';
      const lbl = document.createElement('span');
      lbl.className = 'muted';
      lbl.textContent = 'min/day';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'secondary';
      saveBtn.textContent = 'Update limit';
      saveBtn.addEventListener('click', async () => {
        const v = Math.max(0, Math.min(720, Number(inp.value) || s.dailyLimitMinutes));
        const all = await loadSites();
        const item = all.find((x) => x.id === s.id);
        if (!item) return;
        item.dailyLimitMinutes = v;
        await saveSites(all);
        renderList(all);
      });
      editRow.appendChild(inp);
      editRow.appendChild(lbl);
      editRow.appendChild(saveBtn);
      left.appendChild(editRow);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'danger';
    btn.textContent = 'Remove';
    btn.addEventListener('click', async () => {
      const next = (await loadSites()).filter((x) => x.id !== s.id);
      await saveSites(next);
      renderList(next);
    });
    div.appendChild(left);
    div.appendChild(btn);
    siteList.appendChild(div);
  });
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

btnAdd.addEventListener('click', async () => {
  addMsg.textContent = '';
  const host = normalizeHost(hostEl.value);
  if (!host || !/^[a-z0-9.-]+$/.test(host) || host.startsWith('.')) {
    addMsg.textContent = 'Enter a valid domain (letters, numbers, dots, hyphens).';
    return;
  }
  const mode = modeEl.value;
  const dailyLimitMinutes =
    mode === 'normal'
      ? Math.max(0, Math.min(720, Number(limitMinEl.value) || 0))
      : 0;
  const sites = await loadSites();
  if (sites.some((x) => x.host === host)) {
    addMsg.textContent = 'That domain is already listed.';
    return;
  }
  sites.push({
    id: crypto.randomUUID(),
    host,
    mode,
    dailyLimitMinutes,
  });
  await saveSites(sites);
  hostEl.value = '';
  renderList(sites);
});

btnSavePwd.addEventListener('click', async () => {
  pwdMsg.textContent = '';
  pwdMsg.className = '';
  const a = pwd1.value;
  const b = pwd2.value;
  if (a.length < 4) {
    pwdMsg.className = 'err';
    pwdMsg.textContent = 'Password should be at least 4 characters.';
    return;
  }
  if (a !== b) {
    pwdMsg.className = 'err';
    pwdMsg.textContent = 'Passwords do not match.';
    return;
  }
  const saltB64 = randomSaltB64();
  const hashB64 = await hashPassword(a, saltB64);
  await chrome.storage.local.set({ pwd: { saltB64, hashB64 } });
  pwd1.value = '';
  pwd2.value = '';
  pwdMsg.className = 'ok';
  pwdMsg.textContent = 'Password saved.';
});

(async function init() {
  limitRow.style.display = modeEl.value === 'normal' ? 'flex' : 'none';
  await refreshIncognitoUi();
  const sites = await loadSites();
  renderList(sites);
})();
