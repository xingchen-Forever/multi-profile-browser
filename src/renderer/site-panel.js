let data = {};
try {
  data = JSON.parse(new URLSearchParams(location.search).get('d') || '{}');
} catch {
  data = {};
}

const els = {
  host: document.getElementById('site-host'),
  url: document.getElementById('site-url'),
  connTitle: document.getElementById('conn-title'),
  connSub: document.getElementById('conn-sub'),
  cookieSub: document.getElementById('cookie-sub'),
  permList: document.getElementById('perm-list'),
  clear: document.getElementById('clear-site'),
  close: document.getElementById('panel-close'),
};

let armTimer = null;

function disarmClear() {
  if (armTimer) {
    clearTimeout(armTimer);
    armTimer = null;
  }
  els.clear.classList.remove('is-arming');
  els.clear.textContent = '清除';
}

function render(next) {
  data = next || data;
  els.host.textContent = data.host || '';
  els.url.textContent = data.url || '';

  els.connTitle.textContent = data.secure ? '连接安全' : '连接不安全';
  els.connTitle.className = 'row-title ' + (data.secure ? 'is-good' : 'is-warn');
  els.connSub.textContent = data.secure
    ? 'HTTPS 加密连接，数据在传输过程中受保护'
    : 'HTTP 明文传输，请勿在此输入密码等敏感信息';

  const count = Number(data.cookieCount || 0);
  els.cookieSub.textContent = data.cleared
    ? '已清除该站点在本会话中的 Cookie 与站点数据'
    : `当前会话中该站点有 ${count} 个 Cookie，清除只影响本会话`;
  if (data.cleared) disarmClear();
  els.clear.disabled = !!data.cleared;
  els.clear.style.opacity = data.cleared ? '0.45' : '1';

  els.permList.replaceChildren(
    ...(data.permissions || []).map((perm) => {
      const li = document.createElement('li');

      const name = document.createElement('span');
      name.className = 'perm-name';
      name.textContent = perm.label;

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'mini-switch';
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-checked', perm.allowed ? 'true' : 'false');
      toggle.setAttribute('aria-label', perm.label);
      toggle.title = perm.allowed ? '点击拒绝' : '点击允许';
      toggle.addEventListener('click', () => {
        toggle.setAttribute('aria-checked', perm.allowed ? 'false' : 'true');
        window.menuAPI.sitePermission(perm.key, !perm.allowed);
      });

      li.append(name, toggle);
      return li;
    }),
  );
}

render(data);

els.close.addEventListener('click', () => window.menuAPI.closePanel());
els.clear.addEventListener('click', () => {
  if (els.clear.disabled) return;
  if (!els.clear.classList.contains('is-arming')) {
    // 第一次点击只进入确认态，3 秒内再点一次才真正清除
    els.clear.classList.add('is-arming');
    els.clear.textContent = '确认清除';
    armTimer = setTimeout(disarmClear, 3000);
    return;
  }
  disarmClear();
  els.clear.disabled = true;
  els.clear.style.opacity = '0.45';
  window.menuAPI.siteClear();
});
window.menuAPI.onSiteData(render);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.menuAPI.closePanel();
});
