const fs = require('node:fs');
const path = require('node:path');

const GUARD_SCRIPT = fs.readFileSync(
  path.join(__dirname, '..', 'renderer', 'foreground-guard.js'),
  'utf8',
);

/**
 * 给页面主世界安装/更新"前台伪装"守卫。
 * flags: { visible, focus } —— 两个独立开关，分别控制可见性与焦点感知。
 * 守卫本身幂等（window.__kfGuard），后续调用只更新 flags。
 */
function apply(wc, flags) {
  if (!wc || wc.isDestroyed()) return Promise.resolve();
  const visible = !!(flags && flags.visible);
  const focus = !!(flags && flags.focus);

  if (!visible && !focus) {
    // 没开任何一项：如果之前装过，把开关关掉即可；没装过就什么都不做
    return wc
      .executeJavaScript('if (window.__kfGuard) window.__kf = { visible: false, focus: false };', true)
      .catch(() => {});
  }

  const script = `${GUARD_SCRIPT}\n;window.__kf = { visible: ${visible}, focus: ${focus} };`;
  return wc.executeJavaScript(script, true).catch(() => {});
}

module.exports = { apply };
