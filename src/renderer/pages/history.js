const listEl = document.getElementById('list');
const emptyEl = document.getElementById('empty');
const countEl = document.getElementById('count');
const filterEl = document.getElementById('filter');
const clearEl = document.getElementById('clear');

let items = [];
let armTimer = null;

const pad = (n) => String(n).padStart(2, '0');

function formatTime(time) {
  const d = new Date(time);
  const now = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}

function render() {
  const q = filterEl.value.trim().toLowerCase();
  const shown = q
    ? items.filter(
        (it) =>
          String(it.title || '').toLowerCase().includes(q) || String(it.url || '').toLowerCase().includes(q),
      )
    : items;

  countEl.textContent = `仅显示当前会话的记录 · 共 ${items.length} 条`;

  listEl.replaceChildren(
    ...shown.map((item) => {
      const a = document.createElement('a');
      a.className = 'entry';
      a.href = item.url;
      a.title = item.url;

      const dot = document.createElement('span');
      dot.className = 'dot';

      const main = document.createElement('div');
      main.className = 'main';
      const title = document.createElement('div');
      title.className = 'title';
      title.textContent = item.title || item.url;
      const url = document.createElement('div');
      url.className = 'url';
      url.textContent = item.url;
      main.append(title, url);

      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = formatTime(item.time);

      a.append(dot, main, time);
      return a;
    }),
  );

  emptyEl.hidden = shown.length > 0;
  emptyEl.textContent = items.length === 0 ? '暂无历史记录' : '没有匹配的记录';
  listEl.hidden = shown.length === 0;
}

async function load() {
  try {
    const res = await fetch('mprofile://api/history');
    const data = await res.json();
    items = Array.isArray(data.items) ? data.items : [];
  } catch {
    items = [];
  }
  render();
}

clearEl.addEventListener('click', async () => {
  if (!clearEl.classList.contains('is-arming')) {
    clearEl.classList.add('is-arming');
    clearEl.textContent = '再点一次确认清除';
    armTimer = setTimeout(() => {
      clearEl.classList.remove('is-arming');
      clearEl.textContent = '清除历史记录';
    }, 3000);
    return;
  }

  clearTimeout(armTimer);
  clearEl.classList.remove('is-arming');
  clearEl.textContent = '清除历史记录';
  try {
    await fetch('mprofile://api/history/clear', { method: 'POST' });
  } catch {
    /* 忽略 */
  }
  items = [];
  render();
});

filterEl.addEventListener('input', render);

load();
