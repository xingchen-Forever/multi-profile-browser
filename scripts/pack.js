// 可复用打包脚本：Windows / Linux（x64）目录结构可执行程序 + 发布归档
//   npm run package:linux    → dist/multi-profile-browser-linux-x64/ + .tar.gz
//   npm run package:win      → dist/multi-profile-browser-win32-x64/ + .zip
//   npm run package:all      → 两者都打
// 参数：
//   --platform linux|win|all   目标平台（默认 all）
//   --zip-dir <目录>           离线/加速：目录内放 electron-vX.Y.Z-<platform>-x64.zip
//   --no-archive               只打目录不生成归档
//   --archive-only             不对现有目录重新打包，只重新生成归档
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { packager } = require('@electron/packager');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const APP_NAME = 'multi-profile-browser';
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');

const TARGETS = {
  linux: {
    platform: 'linux',
    arch: 'x64',
    icon: path.join(PROJECT_ROOT, 'src', 'main', 'assets', 'icon.png'),
    dirName: `${APP_NAME}-linux-x64`,
    archiveName: `${APP_NAME}-linux-x64.tar.gz`,
  },
  win: {
    platform: 'win32',
    arch: 'x64',
    icon: path.join(PROJECT_ROOT, 'src', 'main', 'assets', 'icon.ico'),
    dirName: `${APP_NAME}-win32-x64`,
    archiveName: `${APP_NAME}-win32-x64.zip`,
  },
};

/* ---------------- 打包（@electron/packager） ---------------- */

// packager 传入的路径在不同平台/版本可能是“绝对路径”或“带前导 / 的项目根相对路径”，统一转成相对路径
function toRelPath(filePath) {
  const norm = filePath.split(path.sep).join('/');
  const root = PROJECT_ROOT.split(path.sep).join('/');
  if (norm === root) return '';
  if (norm.startsWith(`${root}/`)) return norm.slice(root.length + 1);
  return norm.replace(/^\/+/, '');
}

// 只打包运行时需要的 package.json + src/（不含 node_modules、docs、smoke、dist、scripts 等）
function shouldIgnore(filePath) {
  const norm = toRelPath(filePath);
  if (!norm) return false; // 项目根目录本身
  if (norm.startsWith('..')) return true;
  const keep = norm === 'package.json' || norm === 'src' || norm.startsWith('src/');
  if (!keep) return true;
  return /(^|\/)(\.DS_Store|Thumbs\.db)$/.test(norm);
}

function electronVersion() {
  return require(path.join(PROJECT_ROOT, 'node_modules', 'electron', 'package.json')).version;
}

async function buildTarget(target, zipDir) {
  const appPaths = await packager({
    dir: PROJECT_ROOT,
    name: APP_NAME,
    executableName: APP_NAME,
    platform: target.platform,
    arch: target.arch,
    electronVersion: electronVersion(),
    out: DIST_DIR,
    overwrite: true,
    prune: true,
    asar: false,
    ...(zipDir ? { electronZipDir: zipDir } : {}),
    icon: target.icon,
    ignore: shouldIgnore,
  });
  const appPath = appPaths[0];
  console.log(`[packaged] ${appPath}`);
  return appPath;
}

/* ---------------- Linux tar.gz（纯 Node，显式写权限位） ---------------- */

function tarField(buf, str, offset, length) {
  buf.write(str, offset, length, 'utf8');
}

function tarHeader(entryName, size, mode, mtime, typeflag) {
  const buf = Buffer.alloc(512);
  let name = entryName;
  let prefix = '';
  if (Buffer.byteLength(name) > 100) {
    // ustar prefix 字段 155 字节：尽量在 / 处拆成 prefix + name
    const slash = name.lastIndexOf('/', 155);
    if (slash <= 0) throw new Error('path too long for tar: ' + name);
    prefix = name.slice(0, slash);
    name = name.slice(slash + 1);
    if (Buffer.byteLength(prefix) > 155 || Buffer.byteLength(name) > 100) {
      throw new Error('path too long for tar: ' + entryName);
    }
  }
  tarField(buf, name, 0, 100);
  tarField(buf, `${mode.toString(8).padStart(7, '0')}\0`, 100, 8);
  tarField(buf, '0000000\0', 108, 8);
  tarField(buf, '0000000\0', 116, 8);
  tarField(buf, `${size.toString(8).padStart(11, '0')}\0`, 124, 12);
  tarField(buf, `${Math.floor(mtime / 1000).toString(8).padStart(11, '0')}\0`, 136, 12);
  buf.write('        ', 148, 8, 'ascii'); // 校验和先按空格
  tarField(buf, typeflag, 156, 1);
  tarField(buf, 'ustar\0', 257, 6);
  tarField(buf, '00', 263, 2);
  tarField(buf, 'root', 265, 32);
  tarField(buf, 'root', 297, 32);
  if (prefix) tarField(buf, prefix, 345, 155);
  let sum = 0;
  for (const byte of buf) sum += byte;
  tarField(buf, `${sum.toString(8).padStart(6, '0')}\0 `, 148, 8);
  return buf;
}

// 顶层可执行/动态库 755，目录 755，其余 644（与 Electron 官方 Linux 包一致）
function linuxMode(relBase, isDir) {
  if (isDir) return 0o755;
  const name = path.basename(relBase);
  if (!relBase.includes('/')) {
    if (name === APP_NAME || name === 'chrome-sandbox' || name === 'chrome_crashpad_handler') return 0o755;
    if (name.endsWith('.so') || name.includes('.so.')) return 0o755;
  }
  return 0o644;
}

function writeTarBuffer(stream, buf) {
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    stream.once('error', onError);
    const ok = stream.write(buf, () => {
      stream.removeListener('error', onError);
      resolve();
    });
    if (ok) return;
    stream.once('drain', () => {
      stream.removeListener('error', onError);
      resolve();
    });
  });
}

async function archiveLinux(dirName, archivePath) {
  const sourceDir = path.join(DIST_DIR, dirName);
  if (!fs.existsSync(sourceDir)) throw new Error('missing build dir: ' + sourceDir);
  const gzip = zlib.createGzip({ level: 6 });
  const out = fs.createWriteStream(archivePath);
  gzip.pipe(out);
  const finished = new Promise((resolve, reject) => {
    out.on('finish', resolve);
    out.on('error', reject);
    gzip.on('error', reject);
  });

  const walk = async (absDir, relDir) => {
    const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absPath = path.join(absDir, entry.name);
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
      const st = fs.statSync(absPath);
      const arcPath = `${dirName}/${relPath}`;
      if (entry.isDirectory()) {
        await writeTarBuffer(gzip, tarHeader(`${arcPath}/`, 0, 0o755, st.mtimeMs, '5'));
        await walk(absPath, relPath);
      } else if (entry.isFile()) {
        await writeTarBuffer(gzip, tarHeader(arcPath, st.size, linuxMode(relPath, false), st.mtimeMs, '0'));
        const data = fs.readFileSync(absPath);
        await writeTarBuffer(gzip, data);
        const pad = (512 - (st.size % 512)) % 512;
        if (pad) await writeTarBuffer(gzip, Buffer.alloc(pad));
      } else {
        throw new Error('unsupported file type in package: ' + absPath);
      }
    }
  };

  await writeTarBuffer(gzip, tarHeader(`${dirName}/`, 0, 0o755, Date.now(), '5'));
  await walk(sourceDir, '');
  await writeTarBuffer(gzip, Buffer.alloc(1024)); // 两个 512 字节 NUL 结束块
  gzip.end();
  await finished;
  console.log(`[archive] ${archivePath} (${(fs.statSync(archivePath).size / 1024 / 1024).toFixed(1)} MB)`);
}

/* ---------------- Windows zip（bsdtar / zip 命令） ---------------- */

function archiveWindows(dirName, archivePath) {
  const sourceDir = path.join(DIST_DIR, dirName);
  if (!fs.existsSync(sourceDir)) throw new Error('missing build dir: ' + sourceDir);
  if (fs.existsSync(archivePath)) fs.rmSync(archivePath);
  const attempts =
    process.platform === 'win32'
      ? [[path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', archivePath, '-C', DIST_DIR, dirName]]]
      : [['zip', ['-r', '-q', archivePath, dirName]], ['bsdtar', ['-a', '-cf', archivePath, '-C', DIST_DIR, dirName]]];
  let ok = false;
  let lastErr = null;
  for (const [cmd, args] of attempts) {
    const res = spawnSync(cmd, args, { stdio: 'inherit' });
    if (res.status === 0 && fs.existsSync(archivePath)) {
      ok = true;
      break;
    }
    lastErr = res.error || new Error(`${cmd} exited with ${res.status}`);
  }
  if (!ok) throw new Error('failed to create zip archive: ' + (lastErr && lastErr.message));
  console.log(`[archive] ${archivePath} (${(fs.statSync(archivePath).size / 1024 / 1024).toFixed(1)} MB)`);
}

/* ---------------- CLI ---------------- */

function parseArgs(argv) {
  const opts = { platforms: ['linux', 'win'], zipDir: null, noArchive: false, archiveOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--platform') {
      const value = argv[i + 1];
      i += 1;
      if (value === 'all') opts.platforms = ['linux', 'win'];
      else if (value === 'linux' || value === 'win') opts.platforms = [value];
      else throw new Error('unknown platform: ' + value);
    } else if (arg === '--zip-dir') {
      opts.zipDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--no-archive') {
      opts.noArchive = true;
    } else if (arg === '--archive-only') {
      opts.archiveOnly = true;
    } else if (arg === '--') {
      continue;
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(DIST_DIR, { recursive: true });
  for (const key of opts.platforms) {
    const target = TARGETS[key];
    if (!opts.archiveOnly) await buildTarget(target, opts.zipDir);
    if (!opts.noArchive) {
      if (target.archiveName.endsWith('.tar.gz')) await archiveLinux(target.dirName, path.join(DIST_DIR, target.archiveName));
      else archiveWindows(target.dirName, path.join(DIST_DIR, target.archiveName));
    }
  }
}

main().catch((error) => {
  console.error('[pack] failed:', error);
  process.exit(1);
});
