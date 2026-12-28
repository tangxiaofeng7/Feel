/**
 * 把网页放进鸿蒙工程。之后用 DevEco Studio 打开 native/harmony 编译运行。
 *
 * 加 --compile 时改用公开的 OpenHarmony SDK 编译一遍，检查 ArkTS 代码、资源和工程配置，CI 使用这种方式。
 * 得到的安装包没有签名，也不能用于 HarmonyOS 手机。需要两个环境变量，安装方法见 .github/workflows/ci.yml：
 * OHOS_BASE_SDK_HOME 指向 SDK，HVIGOR_HOME 指向装有 @ohos/hvigor 的目录。
 */
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildNumber, buildPages, output, root, run, version } from './common.mjs';

const project = join(root, 'native/harmony');
const pages = join(project, 'entry/src/main/resources/rawfile/web');

buildPages();
await rm(pages, { recursive: true, force: true });
await cp(join(root, 'dist'), pages, { recursive: true });
await edit(join(project, 'AppScope/app.json5'), [
  [/"versionCode": \d+/, `"versionCode": ${buildNumber}`],
  [/"versionName": "[^"]*"/, `"versionName": "${version}"`],
]);
if (process.argv.includes('--compile')) await compile();
else console.log(`完成。请用 DevEco Studio 打开 ${project}`);

/** 在副本里编译，仓库里的工程仍然面向 HarmonyOS。 */
async function compile() {
  const hvigor = process.env['HVIGOR_HOME'];
  if (!hvigor || !process.env['OHOS_BASE_SDK_HOME']) throw new Error('请先设置环境变量 OHOS_BASE_SDK_HOME 和 HVIGOR_HOME。');
  const copy = join(output, 'harmony');
  await rm(copy, { recursive: true, force: true });
  await cp(project, copy, { recursive: true });
  await edit(join(copy, 'build-profile.json5'), [
    // "5.0.0(12)" 是 HarmonyOS 的写法，括号里是 OpenHarmony 的 API 版本。
    [/"compatibleSdkVersion": "[\d.]+\((\d+)\)"/, '"compileSdkVersion": $1, "compatibleSdkVersion": $1'],
    [/"runtimeOS": "HarmonyOS"/, '"runtimeOS": "OpenHarmony"'],
  ]);
  // OpenHarmony 把手机叫作 default。
  await edit(join(copy, 'entry/src/main/module.json5'), [[/"phone"/, '"default"']]);
  const modules = join(hvigor, 'node_modules');
  run(process.execPath, [
    join(modules, '@ohos/hvigor/bin/hvigor.js'), '--no-daemon', 'assembleHap', '-p', 'product=default', '-p', 'buildMode=release',
  ], { cwd: copy, env: { ...process.env, NODE_PATH: modules } });
  console.log('完成：鸿蒙工程可以编译。');
}

/**
 * @param {string} file
 * @param {readonly (readonly [pattern: RegExp, replacement: string])[]} changes
 */
async function edit(file, changes) {
  const text = await readFile(file, 'utf8');
  await writeFile(file, changes.reduce((current, [pattern, replacement]) => {
    if (!pattern.test(current)) throw new Error(`${file} 里找不到 ${pattern}`);
    return current.replace(pattern, replacement);
  }, text));
}
