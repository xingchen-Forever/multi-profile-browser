const { Menu, clipboard } = require('electron');

const short = (text, max = 14) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
};

function canGoBack(wc) {
  return wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack();
}

function canGoForward(wc) {
  return wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward();
}

/**
 * 网页右键菜单。纯函数便于自检断言；items 与 click 都不依赖窗口状态。
 */
function buildPageMenuTemplate(params, actions) {
  const template = [];
  const flags = params.editFlags || {};

  // 链接
  if (params.linkURL) {
    template.push({ label: '在新标签页打开链接', click: () => actions.openTab(params.linkURL) });
    template.push({ label: '复制链接地址', click: () => clipboard.writeText(params.linkURL) });
  }

  // 图片
  if (params.mediaType === 'image' && params.srcURL) {
    if (params.hasImageContents) {
      template.push({
        label: '复制图片',
        click: () => actions.copyImage(Math.round(params.x || 0), Math.round(params.y || 0)),
      });
    }
    template.push({ label: '复制图片地址', click: () => clipboard.writeText(params.srcURL) });
    template.push({ label: '在新标签页打开图片', click: () => actions.openTab(params.srcURL) });
  }

  // 选中文字
  const selection = String(params.selectionText || '').trim();
  if (selection && !params.isEditable) {
    if (template.length) template.push({ type: 'separator' });
    template.push({ label: '复制', role: 'copy' });
    template.push({
      label: `用 Bing 搜索「${short(selection)}」`,
      click: () => actions.search(selection),
    });
  }

  // 可编辑区域
  if (params.isEditable) {
    if (template.length) template.push({ type: 'separator' });
    template.push({ label: '撤销', role: 'undo', enabled: !!flags.canUndo });
    template.push({ label: '重做', role: 'redo', enabled: !!flags.canRedo });
    template.push({ type: 'separator' });
    template.push({ label: '剪切', role: 'cut', enabled: !!flags.canCut });
    template.push({ label: '复制', role: 'copy', enabled: !!flags.canCopy });
    template.push({ label: '粘贴', role: 'paste', enabled: !!flags.canPaste });
    template.push({ label: '全选', role: 'selectAll' });
  }

  // 页面空白处
  if (template.length === 0) {
    template.push({ label: '后退', enabled: actions.canGoBack(), click: () => actions.back() });
    template.push({ label: '前进', enabled: actions.canGoForward(), click: () => actions.forward() });
    template.push({ label: '刷新', click: () => actions.reload() });
    template.push({ type: 'separator' });
    template.push({ label: '复制网页地址', click: () => clipboard.writeText(actions.currentUrl()) });
    template.push({ label: '检查元素', click: () => actions.inspect(params.x, params.y) });
  }

  return template;
}

function showPageMenu({ win, wc, params, actions }) {
  const template = buildPageMenuTemplate(params, actions);
  if (template.length === 0) return;
  Menu.buildFromTemplate(template).popup({ window: win });
}

/** 外壳里的可编辑控件（地址栏、弹窗输入框）右键菜单 */
function buildEditMenuTemplate(params) {
  const flags = params.editFlags || {};
  if (params.isEditable) {
    return [
      { label: '撤销', role: 'undo', enabled: !!flags.canUndo },
      { label: '重做', role: 'redo', enabled: !!flags.canRedo },
      { type: 'separator' },
      { label: '剪切', role: 'cut', enabled: !!flags.canCut },
      { label: '复制', role: 'copy', enabled: !!flags.canCopy },
      { label: '粘贴', role: 'paste', enabled: !!flags.canPaste },
      { label: '全选', role: 'selectAll' },
    ];
  }
  if (String(params.selectionText || '').trim()) {
    return [{ label: '复制', role: 'copy' }];
  }
  return [];
}

function showEditMenu(win, params) {
  const template = buildEditMenuTemplate(params);
  if (template.length === 0) return;
  Menu.buildFromTemplate(template).popup({ window: win });
}

module.exports = { buildPageMenuTemplate, showPageMenu, buildEditMenuTemplate, showEditMenu, canGoBack, canGoForward };
