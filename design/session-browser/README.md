# session-browser 应用图标原始素材

用户提供的应用图标原件（2026-12-20 更换），按**原始文件名、原始字节**归档，避免改名后丢失来源：

| 文件 | 说明 |
|---|---|
| `session-browser.svg` | 矢量源文件（1544 B） |
| `session-browser.ico` | 多尺寸 Windows 图标（16/20/24/32/40/48/64/96/128/256，53454 B） |
| `session-browser.png` | 1024×1024 PNG 主图（84746 B） |

运行时资源（`src/main/assets/`）与本目录的对应关系：

| 运行时文件 | 来源 | 用途 |
|---|---|---|
| `icon.svg` | 同 `session-browser.svg` | 源文件留档 |
| `icon.ico` | 同 `session-browser.ico` | Windows 窗口/任务栏与托盘图标 |
| `icon.png` | 同 `session-browser.png` | Linux 窗口/任务栏图标、Linux 打包图标 |
| `tray.png` | 由 `session-browser.png` 缩放为 64×64 | 非 Windows 托盘图标 |

更新图标时：替换本目录原始素材 → 同步更新 `src/main/assets/` 对应文件（以及重新生成 `tray.png`）→ 在 `docs/变更记录.md` 记录。
