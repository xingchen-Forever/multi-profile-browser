const fs = require('node:fs');
const path = require('node:path');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// 先写临时文件再重命名，避免进程在写一半时退出把 JSON 写坏
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

// Chromium 仍持有 session 目录内的文件句柄，运行期删不掉，只能延后到下次启动
function rmrf(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 });
    return null;
  } catch (err) {
    return err;
  }
}

module.exports = { readJson, writeJson, rmrf };
