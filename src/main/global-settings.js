const { app } = require('electron');

const P = require('./paths');
const { readJson, writeJson } = require('./store');

// 全局「后台节流」Chromium 启动开关。改完需要重启软件才生效。
const FLAGS = {
  rendererBackgrounding: {
    label: '禁止渲染进程后台降级',
    arg: '--disable-renderer-backgrounding',
  },
  backgroundTimerThrottling: {
    label: '禁止后台定时器节流',
    arg: '--disable-background-timer-throttling',
  },
  occludedWindowsBackgrounding: {
    label: '禁止遮挡窗口后台化',
    arg: '--disable-backgrounding-occluded-windows',
  },
  intensiveWakeUpThrottling: {
    label: '禁止强化唤醒节流',
    feature: 'IntensiveWakeUpThrottling',
  },
  nativeWinOcclusion: {
    label: '禁止原生窗口遮挡检测',
    feature: 'CalculateNativeWinOcclusion',
  },
};

const LABELS = Object.fromEntries(Object.entries(FLAGS).map(([key, def]) => [key, def.label]));

let cache = null;

function load() {
  if (cache) return cache;
  const data = readJson(P.settingsFile, { flags: {} });
  const saved = (data && data.flags) || {};
  const flags = {};
  for (const key of Object.keys(FLAGS)) flags[key] = !!saved[key];
  cache = { flags };
  return cache;
}

function getAll() {
  return { flags: { ...load().flags } };
}

function update(key, value) {
  if (!(key in FLAGS)) return null;
  const state = load();
  state.flags[key] = !!value;
  writeJson(P.settingsFile, { version: 1, flags: state.flags });
  return getAll();
}

/** 由设置计算启动参数（纯函数，便于自检） */
function commandLineFor(flags, platform = process.platform) {
  const args = [];
  const features = [];
  for (const [key, def] of Object.entries(FLAGS)) {
    if (!flags || !flags[key]) continue;
    // CalculateNativeWinOcclusion 是 Windows 专有特性，其他平台忽略
    if (key === 'nativeWinOcclusion' && platform !== 'win32') continue;
    if (def.arg) args.push(def.arg);
    if (def.feature) features.push(def.feature);
  }
  if (features.length) args.push(`--disable-features=${features.join(',')}`);
  return args;
}

/** 在 app ready 之前把当前全局开关写进 Chromium 命令行 */
function applyCommandLine() {
  const flags = load().flags;
  for (const [key, def] of Object.entries(FLAGS)) {
    if (!flags[key]) continue;
    if (def.arg) app.commandLine.appendSwitch(def.arg.replace(/^--/, ''));
  }
  const features = Object.entries(FLAGS)
    .filter(([key, def]) => flags[key] && def.feature)
    .map(([, def]) => def.feature);
  if (features.length) app.commandLine.appendSwitch('disable-features', features.join(','));
}

module.exports = { FLAGS, LABELS, getAll, update, commandLineFor, applyCommandLine };
