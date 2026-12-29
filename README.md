# Feel

**看看你拥有的东西，每天花你多少钱。**

Feel 是一款个人物品资产与日均成本管理 App，支持安卓、iPhone、iPad 和鸿蒙。录入汽车、手机、电脑、相机等物品后，它会算出总资产、日均成本、单次使用成本，以及离你的目标成本还差多少天或多少次。

- 纯本地：没有账号、服务器、广告、订阅、内购和埋点。安卓与鸿蒙版不申请联网权限，系统会直接阻止它访问网络
- 一套界面和公式，每个平台的原生代码只有三百到一千行
- 全部在 Windows 上开发；安卓和 iPhone 安装包在本机几秒内编译完成
- 简体中文与英文，深色、浅色和跟随系统
- MIT 协议

![首页、详情、趋势与外观设置](docs/images/screens.png)

## 下载安装

点文件名下载。全部版本见 [Releases](https://github.com/tangxiaofeng7/Feel/releases)。

| 设备 | 文件 | 安装 |
| --- | --- | --- |
| 安卓 8.0 以上 | [Feel.apk](https://github.com/tangxiaofeng7/Feel/releases/latest/download/Feel.apk) | 在手机上打开下载的文件，按提示允许安装未知来源的应用 |
| iPhone 和 iPad，iOS 15.5 以上 | [Feel-unsigned.ipa](https://github.com/tangxiaofeng7/Feel/releases/latest/download/Feel-unsigned.ipa) | 没有签名，不能直接打开，要用工具安装，见下文 |
| 电脑 | [Feel.html](https://github.com/tangxiaofeng7/Feel/releases/latest/download/Feel.html) | 双击，用 Chrome 或 Edge 打开。数据保存在浏览器里，要固定用同一个浏览器，清除浏览数据时会一起删除 |
| HarmonyOS 5.0 以上 | 暂不提供 | 需要用自己的华为账号签名，见[编译说明](https://github.com/tangxiaofeng7/Feel#鸿蒙) |

- **安卓首次安装**：手机会提醒应用来源未知，选择继续。如果 Google Play 保护机制建议扫描，点“扫描应用”，或展开“更多详情”，选“不扫描，直接安装”。
- **iPhone 和 iPad**：iOS 15.5 到 16.6.1 以及 17.0 可以用 [TrollStore](https://github.com/opa334/TrollStore) 安装，长期有效。其他版本用 [Sideloadly](https://sideloadly.io/) 或 [AltStore](https://altstore.io/)，使用免费的 Apple 账号时，每 7 天要重新签名一次。过期后 App 打不开，但数据还在：用原来的工具和账号重新签名就能继续使用，不要卸载。
- **安卓升级**：直接安装新版，数据会保留。如果装的是自己编译的版本，签名不同，不能直接覆盖：先在“设置 > 备份与恢复”里导出完整备份，确认文件已经存好，再卸载旧版、安装新版，然后从备份恢复。备份超过 200 MB 时，内存小的手机可能恢复不了，请改为在原来的电脑上编译新版，直接覆盖安装。
- 安卓打开后一片空白，通常是系统自带的浏览器内核太旧：请更新系统，或在应用商店更新 Android System WebView，安卓 8 和 9 则更新 Chrome。
- 卸载 App 会删除全部数据，请先导出备份。
- 安卓版在模拟器上试过，iPhone 版还没有在真机上试过。遇到问题请[提交 Issue](https://github.com/tangxiaofeng7/Feel/issues)，写明机型和系统版本。

## 功能

- **资产总览**：总资产、总日均成本、状态比例条；按分类和状态筛选，搜索名称、分类、标签和备注，六种排序，卡片与列表两种布局
- **物品管理**：增删改查、复制、置顶、归档；退役、卖出、恢复服役；删除后进入回收站，保留 30 天
- **成本模式**：按天、按次；按里程为实验功能，以当前里程为分母
- **附加费用与使用记录**：费用可选择是否计入成本；按次物品可在卡片上直接 +1，并能撤销
- **图片**：相册或拍照，支持裁剪、去除纯色背景和贴纸白边
- **心愿清单**：试算预计日均成本，一键转为正式资产
- **趋势统计**：资产与成本走势、分类占比、成本排行、闲置提醒、本月变动
- **数据**：JSON 完整备份与恢复（合并或覆盖）、CSV 清单导出、示例数据
- **定制**：主题、五种强调色、卡片样式、信息密度、首页模块与顺序、分类、币种、计算口径

## 快速开始

需要 [Node.js](https://nodejs.org/) 22.18 或更高版本。在 PowerShell 中运行：

```powershell
npm install
npm run dev
```

用浏览器打开 <http://127.0.0.1:5173>。改动源码后刷新页面即可看到效果，数据保存在浏览器里。

```powershell
npm run check          # 类型检查、lint 和单元测试，约半分钟
npm run test:browser   # 用电脑上已有的 Chrome 或 Edge 测试界面，一两分钟
```

`npm run standalone` 会把整个 App 合成一个文件 `build/Feel.html`，双击即可在 Chrome 或 Edge 中打开。

## 编译安装包

| 平台 | 命令 | 产物 | 需要安装 |
| --- | --- | --- | --- |
| 安卓 8.0 以上 | `npm run android` | `build/Feel.apk` | Android Studio |
| iOS 15.5 以上 | `npm run ios` | `build/Feel-unsigned.ipa` | 安卓 NDK、Rust、iPhoneOS SDK |
| HarmonyOS 5.0 以上 | `npm run harmony`，再用 DevEco Studio 编译 | HAP | DevEco Studio |

### 安卓

安装 [Android Studio](https://developer.android.com/studio)，在 SDK Manager 中勾选一个 SDK Platform 和 Build-Tools。脚本直接调用 SDK 里的工具，不需要 Gradle。SDK 不在默认位置时，设置环境变量 `ANDROID_HOME`。

安装到已连接的手机：`adb install -r build/Feel.apk`。

> 自己编译的安装包默认使用本机的安卓调试密钥签名，和 Releases 里的不同，和别的电脑上编译的也不同，互相不能覆盖：请先在 App 里导出备份，确认文件已经存好，再卸载重装。需要固定签名时，设置 `FEEL_KEYSTORE` 和 `FEEL_KEYSTORE_PASSWORD`。

`npm run android -- --debug` 会生成可用 `chrome://inspect` 调试的版本。

### iPhone 和 iPad

不需要 Mac。脚本用安卓 NDK 自带的 clang 编译，用 Rust 自带的 `ld64.lld` 链接：

1. 在 Android Studio 的 SDK Manager 中安装 NDK
2. 安装 [Rust](https://rustup.rs/)
3. 从 [theos/sdks](https://github.com/theos/sdks/releases/tag/master-146e41f) 下载 `iPhoneOS16.5.sdk.tar.xz`，解压到项目的 `.sdk/iPhoneOS16.5.sdk`。也可以用环境变量 `IPHONEOS_SDK` 指向已有的目录。压缩包里有符号链接，在 Windows 上要先打开系统设置里的“开发者模式”，再用系统自带的 `tar -xf` 解压
4. 运行 `npm run ios`

Rust 用其他方式安装也可以，只要 `rustc` 能在命令行中运行。工具不在默认位置时，用环境变量 `CLANG` 和 `LD64` 指定。

产物没有签名，需要用 TrollStore、Sideloadly、AltStore 等工具安装。上架 App Store 仍然需要用 Mac 或云端 Mac 上的 Xcode 重新构建和签名。

### 鸿蒙

1. 运行 `npm run harmony`，把网页放进鸿蒙工程
2. 用 [DevEco Studio](https://developer.huawei.com/consumer/cn/deveco-studio/) 打开 `native/harmony`
3. 在 File > Project Structure > Signing Configs 中登录华为账号，勾选自动签名
4. 连接手机或启动模拟器，点运行

每次改动网页后重新执行第 1 步。不要把 DevEco Studio 写入 `build-profile.json5` 的签名信息提交到仓库。

### 改成你自己的 App

替换以下位置的 `cn.txf7.feel`：`native/android`（清单、Java 包名）、`native/ios/Info.plist`、`native/harmony/AppScope/app.json5`。仓库地址在 `src/pages/settings.tsx` 顶部，发布用的签名证书在 `tools/android.mjs` 顶部。

## 计算公式

所有公式都在 [`src/core`](src/core) 中，并有单元测试。金额全程使用十进制类型，不经过浮点数。

### 单件物品

| 指标 | 公式 |
| --- | --- |
| 净投入 | 购入价格 + 计入成本的附加费用 − 卖出价格（仅已卖出时） |
| 持有天数 | max(终止日 − 购入日 + 1, 1)；设为“不计入购入当天”时为 max(终止日 − 购入日, 1) |
| 终止日 | 服役中为今天；已退役为退役日；已卖出为卖出日，若此前已退役则为退役日 |
| 日均成本 | 净投入 ÷ 持有天数 |
| 单次成本 | 净投入 ÷ max(使用次数, 1) |
| 使用次数 | 录入时已使用次数 + 使用记录之和 |

### 目标

| 指标 | 公式 |
| --- | --- |
| 所需总天数（次数） | ⌈净投入 ÷ 目标单位成本⌉ |
| 还剩天数（次数） | max(所需总量 − 已用量, 0) |
| 目标进度 | min(已用量 ÷ 所需总量, 1) |
| 预计达成日期 | 购入日 + 所需总天数 − 1；不计入购入当天时不减 1 |

净投入不大于 0（例如卖出赚了钱）时视为已达成。按次物品一次都没用过时，单次成本按 1 次计算，但进度为 0。

### 汇总

- **总资产**：默认只统计服役中的物品，可改为全部未卖出的物品。填写了当前估值的按估值计，否则按购入价格，也可改为一律按购入价格。
- **总日均成本**：只汇总服役中且按天计算的物品。
- **按次物品**：单独汇总，平均单次成本 = 净投入之和 ÷ 使用次数之和。
- 归档、回收站和心愿中的物品不参与以上任何汇总。

### 心愿试算

预计日均成本 = 预计价格 ÷ (预计年限 × 365.25，四舍五入到整天)

## 数据与隐私

- 数据保存在 App 的私有目录，不会离开你的设备，除非你主动导出。iPhone 的 iCloud 或电脑备份可能包含 App 数据，这由系统设置决定。
- 导入图片时会去除 EXIF 信息，包括拍摄位置。
- 导出的 JSON 和 CSV 没有加密，请妥善保管。
- 卸载 App 会删除全部数据，请先导出备份。

## 已知限制

- **去除背景**只适合纯色或接近纯色的背景，效果不好时可以保留原图。
- 界面依赖系统自带的浏览器内核。安卓需要 Android System WebView 105 以上，一般会自动更新。
- 安卓 8 不能读取 HEIC 照片，选用时会提示换一张。
- 手机内存不足时，安卓可能在拍照或选图期间关闭 Feel，编辑页里还没保存的内容会丢失。
- 恢复备份时要把整个文件读进内存。在 2 GB 内存的安卓设备上，192 MB 的备份可以恢复；466 MB 的会中断并回到首页，已有数据不受影响，要换内存更大的设备恢复。
- 趋势图根据日期回推。估值没有历史记录，过去的点沿用当前估值。
- 切换币种只改变符号，不换算汇率。
- 按里程模式只使用当前里程，暂无里程记录。
- 在浏览器里同时打开多个标签页时，一个标签页保存后，其他标签页要刷新才能继续保存，避免互相覆盖。

## 目录

```
src/core/      计算、筛选、统计、备份格式。不依赖界面和平台
src/data/      数据读写
src/platform/  与手机外壳通信、图片处理
src/pages/     各页面
src/ui/        通用界面组件
src/i18n/      中文与英文文案
native/        安卓、iPhone 和鸿蒙外壳
tools/         编译脚本
test/          单元测试、浏览器测试和工程检查
```

设计说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，出现过的故障和防止它们再次发生的检查见 [docs/REGRESSIONS.md](docs/REGRESSIONS.md)。

## Roadmap

- [ ] 里程记录
- [ ] 估值历史
- [ ] 闲置提醒通知
- [ ] 局域网或网盘同步（可选开启）

## 第三方依赖

| 依赖 | 用途 | 协议 |
| --- | --- | --- |
| [Preact](https://preactjs.com/) | 界面渲染，压缩后约 5 KB | MIT |
| [Lucide](https://lucide.dev/) | 图标，只打包用到的 | ISC |
| [esbuild](https://esbuild.github.io/) | 打包，仅开发时使用 | MIT |
| [TypeScript](https://www.typescriptlang.org/) | 类型检查，仅开发时使用 | Apache-2.0 |
| [Oxlint](https://oxc.rs/) | lint，仅开发时使用。支持 TypeScript 7 的类型信息 | MIT |
| [Playwright](https://playwright.dev/) | 浏览器测试，仅开发时使用 | Apache-2.0 |
| [axe-core](https://github.com/dequelabs/axe-core) | 无障碍检查，仅开发时使用 | MPL-2.0 |

安装包里只包含前两项。

## 参与贡献

欢迎提交 Issue 和 Pull Request，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 协议

[MIT](LICENSE)
