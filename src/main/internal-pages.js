const fs = require('node:fs');
const path = require('node:path');

const history = require('./history');

const PAGES_DIR = path.join(__dirname, '..', 'renderer', 'pages');
const ALLOWED = new Set(['history.html', 'history.css', 'history.js']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/**
 * 内部页面：mprofile://page/history.html（静态页）+ mprofile://api/history（该会话的历史 JSON）。
 * 挂在每个会话自己的 protocol 上——同一个页面在不同会话里读到的历史是不同的。
 */
function attach(ses, profileId) {
  if (ses.__mprofileAttached) return;
  ses.__mprofileAttached = true;

  ses.protocol.handle('mprofile', async (request) => {
    try {
      const url = new URL(request.url);

      if (url.host === 'api') {
        if (url.pathname === '/history' && request.method === 'GET') {
          return json({ items: history.list(profileId, 300) });
        }
        if (url.pathname === '/history/clear' && request.method === 'POST') {
          history.clear(profileId);
          return json({ ok: true });
        }
        return json({ error: 'not found' }, 404);
      }

      if (url.host === 'page') {
        const name = path.basename(url.pathname);
        if (!ALLOWED.has(name)) return new Response('Not found', { status: 404 });
        const body = fs.readFileSync(path.join(PAGES_DIR, name));
        return new Response(body, {
          headers: { 'content-type': MIME[path.extname(name)] || 'application/octet-stream' },
        });
      }

      return new Response('Not found', { status: 404 });
    } catch (error) {
      return new Response('error: ' + error.message, { status: 500 });
    }
  });
}

module.exports = { attach };
