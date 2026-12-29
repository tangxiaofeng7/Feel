# 参与贡献

感谢你愿意改进 Feel。

## 开始之前

- 修复小问题可以直接提交 Pull Request；较大的改动请先开 Issue 讨论。
- Feel 坚持本地优先：不接受引入账号、广告、统计 SDK 或强制联网的改动。
- 尽量不增加第三方依赖。确有必要时请在 Pull Request 中说明理由，并选择 MIT、Apache-2.0 等宽松协议。

## 代码约定

- 计算、筛选、统计和文件格式放在 `src/core`，并附单元测试；页面只负责展示和交互。
- 写入数据一律通过 `Library`，页面用 `perform((library) => …)` 调用，失败时才会有提示。
- `Library` 的方法只接收 ID 和改动，不接收整份旧数据；要参照现有内容时传入函数。前一个操作可能还没有保存完，屏幕上的数据不一定是最新的。
- 页面打开时不要把数据复制到 `useState` 里，只记录用户改过的内容。
- 读取会自己变化的外部数据用 `useStore`。不使用 `useEffect`，它在绘制之后才运行，期间的操作会丢失；请用 `useLayoutEffect`。
- 金额使用 `Decimal`，日期使用 `Day`。浮点数只允许用于图表坐标和进度比例。
- 界面文案写在 `src/i18n`；由手机系统显示的文案，例如相机的权限说明，写在外壳的资源文件里。中文和英文都要填写。
- 样式表只用 iOS 15.5 和 Chrome 105 都支持的写法，名单在 `test/project/styles.test.ts`。需要更新的写法时，用 `@supports` 给旧系统留一份备用的。
- 能用网页实现的功能不要写进外壳。修改通信协议时，三个外壳和 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 要一起更新。
- 改动数据格式时递增版本号。改动格式或新增校验后，`test/data/v1` 里的旧文件都要能读取，否则用户更新后数据就打不开了。
- 不要提交签名密钥、证书和 iPhone SDK。

## 提交前检查

```sh
npm run check                  # 类型检查、lint、单元测试和工程检查，与 CI 的第一步相同
npm run test:browser           # 改动界面时运行
npm run android -- --lint      # 改动安卓外壳时运行，同时检查旧系统兼容性
npm run harmony -- --compile   # 改动鸿蒙外壳时运行
```

浏览器测试与 CI 一样使用 Chrome，没有安装时使用 Windows 自带的 Edge。两个都有而想用 Edge 时，把环境变量 `FEEL_BROWSER` 设为 `msedge`。

`--lint` 需要在 Android Studio 的 SDK Manager 中勾选 Command-line Tools。最后一条需要公开的 OpenHarmony SDK 和 hvigor，安装步骤见 [ci.yml](.github/workflows/ci.yml) 的鸿蒙任务。在 Windows 上使用同一个压缩包里 `windows` 目录下的文件。不方便安装时，可以交给 GitHub Actions 检查。

Pull Request 会在 GitHub Actions 中再运行一遍，并在 Windows 上重复检查、编译安卓安装包和鸿蒙工程。

不要为了通过检查而跳过、删除或放宽测试，也不要忽略 lint 和类型错误。确有必要时，在旁边写明理由。

### 写测试

- 能靠类型防住的不写 lint 规则，能靠 lint 防住的不写测试，能用单元测试的不开浏览器。
- 预期的金额和天数要独立手算，不要调用 `src/core`，否则公式写错时测不出来。
- 浏览器测试等待具体的结果，不使用固定时长的等待。测试里的时钟是停住的，需要时用 `page.clock.runFor()` 推进。
- 浏览器测试使用电脑版的输入控件。手机浏览器内核特有的问题写在 `phone.spec.ts` 里。
- 修复故障时，先写出能稳定失败的测试，再把故障补进 [docs/REGRESSIONS.md](docs/REGRESSIONS.md)。

## 发布新版本

安装包在本机编译，再上传到 [Releases](https://github.com/tangxiaofeng7/Feel/releases)。不用 GitHub Actions 发布：签名密钥不离开发布者的电脑，iPhoneOS SDK 也不能放进仓库、CI 缓存或构建产物。

1. 运行 `npm version 1.2.3 --no-git-tag-version` 和 `npm run harmony` 更新版本号，把更新日志里的“未发布”改成新版本号。
2. 完成下面的检查，它们无法在 GitHub Actions 中进行：
   - `npm run ios`。
   - 用 DevEco Studio 编译 `native/harmony`。CI 使用公开的 OpenHarmony SDK，能发现代码和配置错误，但不包含 HarmonyOS 独有的部分。
   - 在安卓、iPhone 和鸿蒙真机上试用：安装和升级、拍照和相册、从网盘选择照片和备份、导出和恢复备份、返回手势、旋转屏幕、深色与浅色、大字号和读屏。没有试过的平台，写在 README 的“下载安装”里。
3. 提交并推送，等 GitHub Actions 全部通过。
4. 运行 `npm ci`，再运行 `npm run release`，期间不要运行其他编译和测试。它编译三个文件，核对安卓签名，并用 README 的“下载安装”和更新日志生成发布说明，放在 `build/release`。
5. 核对无误后，运行它最后给出的命令，用 [GitHub CLI](https://cli.github.com/) 发布。

安卓只允许同一把密钥签名的新版覆盖旧版。发布密钥是发布者电脑上的 `~/.feel/release.keystore`，密码在旁边的 `release.password` 里。两个文件都要另外备份：丢失任何一个，以后的版本都无法直接升级，用户只能卸载重装，数据也会随之删除。

## 反馈问题

请写明系统和版本、设备型号、复现步骤，以及预期和实际结果。备份文件包含个人数据，请勿直接上传。
