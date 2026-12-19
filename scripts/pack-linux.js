// 打包 Linux（x64）目录结构可执行程序到 dist/：
//   npm run package:linux
// 产物无需 Node/npm，直接运行 dist/multi-profile-browser-linux-x64/multi-profile-browser。
// 只打包运行时需要的文件：package.json + src/（不含 node_modules、docs、smoke 等）。
const path = require('node:path');
const { packager } = require('@electron/packager');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const APP_NAME = 'multi-profile-browser';

// packager 传入的路径在不同平台/版本可能是“绝对路径”或“带前导 / 的项目根相对路径”，统一转成相对路径
function toRelPath(filePath) {
  const norm = filePath.split(path.sep).join('/');
  const root = PROJECT_ROOT.split(path.sep).join('/');
  if (norm === root) return '';
  if (norm.startsWith(`${root}/`)) return norm.slice(root.length + 1);
  return norm.replace(/^\/+/, '');
}

function shouldIgnore(filePath) {
  const norm = toRelPath(filePath);
  if (!norm) return false; // 项目根目录本身
  if (norm.startsWith('..')) return true;
  const keep = norm === 'package.json' || norm === 'src' || norm.startsWith('src/');
  if (!keep) return true;
  return /(^|\/)(\.DS_Store|Thumbs\.db)$/.test(norm);
}

// 可选离线/加速：node scripts/pack-linux.js --zip-dir <存放 electron-vX.Y.Z-linux-x64.zip 的目录>
async function main() {
  const args = process.argv.slice(2);
  let electronZipDir = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--zip-dir' && args[i + 1]) {
      electronZipDir = path.resolve(args[i + 1]);
      i += 1;
    }
  }

  const electronVersion = require(path.join(
    PROJECT_ROOT,
    'node_modules',
    'electron',
    'package.json',
  )).version;
  const out = path.join(PROJECT_ROOT, 'dist');
  const appPaths = await packager({
    dir: PROJECT_ROOT,
    name: APP_NAME,
    executableName: APP_NAME,
    platform: 'linux',
    arch: 'x64',
    electronVersion,
    out,
    overwrite: true,
    prune: true,
    asar: false,
    ...(electronZipDir ? { electronZipDir } : {}),
    icon: path.join(PROJECT_ROOT, 'src', 'main', 'assets', 'icon.png'),
    ignore: shouldIgnore,
  });
  for (const appPath of appPaths) {
    console.log(`[packaged] ${appPath}`);
    console.log(`[run]      cd "${appPath}" && ./${APP_NAME}`);
  }
}

main().catch((error) => {
  console.error('[package:linux] failed:', error);
  process.exit(1);
});
