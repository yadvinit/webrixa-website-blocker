const params = new URLSearchParams(window.location.search);
const siteId = params.get('siteId');
const reason = params.get('reason');

const titleEl = document.getElementById('title');
const subtitleEl = document.getElementById('subtitle');
const detailsEl = document.getElementById('details');
const actionsEl = document.getElementById('actions');

function fmtHMS(totalSec) {
  const s = Math.floor(totalSec % 60);
  const m = Math.floor((totalSec / 60) % 60);
  const h = Math.floor(totalSec / 3600);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function send(type, payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, ...payload }, resolve);
  });
}

function renderDaily(info) {
  titleEl.textContent = 'Daily time limit reached';
  subtitleEl.textContent = `You have used your allowed time on ${info.site.host} for today.`;

  detailsEl.innerHTML = `
    <div class="muted">Time used today</div>
    <div style="font-size:1.25rem;font-weight:600;margin:4px 0 12px">${fmtHMS(info.usedSeconds)}</div>
    <div class="muted">Allowance today</div>
    <div style="font-weight:500">${fmtHMS(info.limitSeconds)}</div>
    <div class="muted" style="margin-top:10px">Resets at midnight (next: ${info.nextResetLabel})</div>
  `;

  actionsEl.innerHTML = `
    <div>
      <label for="extendMin">Extend today’s allowance</label>
      <div class="inline-row">
        <input type="number" id="extendMin" min="5" max="480" value="30" style="width:100px" />
        <span class="muted">minutes</span>
        <button type="button" id="btnExtend">Extend and continue</button>
      </div>
      <div id="extendMsg" class="err"></div>
    </div>
    <button type="button" class="secondary" id="btnClose">Close tab</button>
  `;

  document.getElementById('btnExtend').addEventListener('click', async () => {
    const msg = document.getElementById('extendMsg');
    msg.textContent = '';
    const minutes = Number(document.getElementById('extendMin').value) || 0;
    const r = await send('EXTEND', { siteId, minutes });
    if (r?.ok) {
      msg.className = 'ok';
      msg.textContent = 'Opening the site…';
      setTimeout(() => {
        const u = document.referrer;
        const target = u && u.startsWith('http') ? u : `https://${info.site.host}/`;
        window.location.href = target;
      }, 400);
    } else {
      msg.textContent = 'Could not extend. Try again.';
    }
  });

  document.getElementById('btnClose').addEventListener('click', () => window.close());
}

function renderStrict(info) {
  titleEl.textContent = 'Strict block';
  subtitleEl.textContent = `${info.site.host} is blocked until you enter the correct password.`;

  detailsEl.innerHTML = `
    <p class="muted" style="margin:0">There is no time limit in this mode. The site stays blocked until unlocked with your strict password (temporary access, then it locks again).</p>
    ${info.hasPwd ? '' : '<p class="err" style="margin:10px 0 0">No strict password set yet. Open Webrixa options and save a password.</p>'}
  `;

  if (!info.hasPwd) {
    actionsEl.innerHTML =
      '<button type="button" class="secondary" id="btnOpt">Open options</button>';
    document.getElementById('btnOpt').addEventListener('click', () => chrome.runtime.openOptionsPage());
    return;
  }

  actionsEl.innerHTML = `
    <div>
      <label for="pwd">Strict password</label>
      <input type="password" id="pwd" autocomplete="off" />
      <button type="button" id="btnUnlock" style="margin-top:10px">Unlock for ${15} minutes</button>
      <div id="pwdMsg" class="err"></div>
    </div>
    <button type="button" class="secondary" id="btnClose">Close tab</button>
  `;

  document.getElementById('btnUnlock').addEventListener('click', async () => {
    const msg = document.getElementById('pwdMsg');
    msg.textContent = '';
    const password = document.getElementById('pwd').value;
    const r = await send('VERIFY_STRICT', { siteId, password });
    if (r?.ok) {
      msg.className = 'ok';
      msg.textContent = 'Unlocked. Opening the site…';
      setTimeout(() => {
        const u = document.referrer;
        const target = u && u.startsWith('http') ? u : `https://${info.site.host}/`;
        window.location.href = target;
      }, 300);
    } else if (r?.error === 'wrong_password') {
      msg.textContent = 'Incorrect password.';
    } else {
      msg.textContent = 'Could not verify.';
    }
  });

  document.getElementById('btnClose').addEventListener('click', () => window.close());
}

async function main() {
  if (!siteId || !reason) {
    titleEl.textContent = 'Blocked';
    subtitleEl.textContent = 'Missing block details.';
    return;
  }

  const info = await send('GET_BLOCKED_INFO', { siteId });
  if (!info || info.error) {
    titleEl.textContent = 'Blocked';
    subtitleEl.textContent = 'This site is not in your list anymore, or data is unavailable.';
    return;
  }

  if (reason === 'strict') renderStrict(info);
  else renderDaily(info);
}

main();
