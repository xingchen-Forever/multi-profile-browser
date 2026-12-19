// 窗口模式由命令行参数控制（不设置环境变量，不污染系统）：
//   --native-titlebar = 上一版行为（系统原生标题栏 + 保留默认应用菜单），用于卡顿对比
//   缺省               = 隐藏系统标题栏 + titleBarOverlay
function isNativeTitlebarMode() {
  return process.argv.includes('--native-titlebar');
}

module.exports = { isNativeTitlebarMode };
