/*
 * 会话开启「页面保持可见 / 保持聚焦」时注入到页面主世界：
 * window.__kf = { visible, focus }；对应开关为 true 时让页面拿到"前台"信号。
 */
(() => {
  if (window.__kfGuard) return;
  window.__kfGuard = true;
  if (!window.__kf) window.__kf = { visible: false, focus: false };

  const patch = (proto, prop, overrideValue, flagName) => {
    try {
      const desc = Object.getOwnPropertyDescriptor(proto, prop);
      Object.defineProperty(proto, prop, {
        configurable: true,
        get() {
          if (window.__kf && window.__kf[flagName]) return overrideValue;
          return desc && desc.get ? desc.get.call(this) : undefined;
        },
      });
    } catch (e) {
      /* 属性不可配置时跳过 */
    }
  };

  patch(Document.prototype, 'visibilityState', 'visible', 'visible');
  patch(Document.prototype, 'hidden', false, 'visible');
  patch(Document.prototype, 'webkitVisibilityState', 'visible', 'visible');
  patch(Document.prototype, 'webkitHidden', false, 'visible');

  try {
    const origHasFocus = Document.prototype.hasFocus;
    Document.prototype.hasFocus = function hasFocus() {
      if (window.__kf && window.__kf.focus) return true;
      return origHasFocus.call(this);
    };
  } catch (e) {
    /* ignore */
  }

  // 开启可见性伪装时，页面收不到"切到后台"的 visibilitychange
  document.addEventListener(
    'visibilitychange',
    (event) => {
      if (window.__kf && window.__kf.visible) event.stopImmediatePropagation();
    },
    true,
  );
})();
