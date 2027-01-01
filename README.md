# MCHOSE HUB（Plugin API v3）

通过 USB 有线或 2.4G USB 接收器连接，在 **米家 Desktop（Plugin API v3，宿主 ≥ 0.1.11）** 中查看和调节兼容的迈从（MCHOSE）鼠标与键盘。

- **当前版本**：`0.1.1`（升级至 Plugin API v3 纯 QuickJS-NG ESM 运行时，无需 WASM / 原生 `.exe`）
- **平台支持**：Windows（x64 / ARM64，需 `hid` 与 `storage` 权限，桌面卡片支持为可选权限）
- **型号覆盖**：完整保留 9 套硬件协议族、145 个型号与 61 张型号配图，自动接入首页卡片、大卡片调参、Windows 桌面固定卡片、原生积木详情页与内置 MCP 发现/读写/L1 控制。

## 安装

0.1.1 需要米家 Desktop 0.1.11 或更高版本。旧版客户端请继续使用 [0.1.0](https://github.com/ALittlePandaMan/mijia-desktop-plugin-MCHOSE-HUB/releases/tag/v0.1.0)。升级客户端后，请重新安装并授权新版插件。

### 从插件商店安装

打开 **设置 → 插件 → 商店**，搜索 **MCHOSE HUB** 或 **迈从**，点击 **安装**。

### 通过 GitHub 链接或 ZIP 安装

1. 在 [GitHub Releases](https://github.com/ALittlePandaMan/mijia-desktop-plugin-MCHOSE-HUB/releases) 下载 `mijia-plugin.zip`，或在插件商店粘贴 Release 压缩包链接并点击 **查看插件**；
2. 或在 **设置 → 插件 → 商店** 点击 **本地上传** 选择 `mijia-plugin.zip`。

### 本地开发挂载

在 **设置 → 插件 → 商店** 点击 **本地目录**，直接选择本仓库下的 `mchose-hub/` 目录即可启用并支持热重载。

## 本地测试与打包

```bash
npx esbuild@0.28.2 src/index.mjs --bundle --format=esm --target=es2022 --outfile=mchose-hub/dist/index.mjs
node --test tests/protocols.test.mjs
python3 package.py mchose-hub
```

## 支持范围

- 鼠标按型号提供电量、DPI、挡位增删与逐挡调节、回报率、按键消抖、抬升高度、传感器模式/休眠、Motion Sync / 直线修正 / 波纹控制与 DPI 灯效。
- 键盘按型号提供电量、灯效、背光亮度、灯效速度、回报率、休眠时间、键位模式（Windows / macOS）、Win 键锁定、Top Speed 与磁轴优化项。
- 详细型号与协议验证依据见 [逐型号兼容表](mchose-hub/COMPATIBILITY.md)。

## 许可

本插件由第三方独立维护，使用 MIT 许可。MCHOSE 名称归其权利人所有。 [MIT 许可](LICENSE)
