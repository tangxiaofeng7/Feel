/**
 * 编译安卓安装包 build/Feel.apk。直接调用 Android SDK 里的工具，不需要 Gradle。
 * 加 --debug 时可用 Chrome 的 chrome://inspect 调试网页。
 * 加 --lint 时检查有没有用到旧系统没有的接口和主题，需要 SDK 里的 Command-line Tools。
 * 加 --release 时用发布密钥签名，见 CONTRIBUTING.md。
 * 需要：Android SDK（platforms、build-tools）和 JDK 11 以上。
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  androidSDK, buildNumber, buildPages, exe, filesUnder, findVersion, firstExisting, isWindows, output, root, run, version,
  zipEntries,
} from './common.mjs';
import { makeZip, readZip } from './zip.mjs';

const MIN_SDK = 26;
const TARGET_SDK = 36;
/** 编译时直接在电脑上测试的类，见 test/android。它们几乎不依赖安卓系统，用到的系统类在那里有替身。 */
const TESTED = ['LibraryFiles', 'PickedFiles', 'ExportedFile', 'PageSettings', 'FileInputs'];
/** 发布用的签名证书的 SHA-256。安卓只允许同一证书签名的新版覆盖旧版，换了证书，所有用户都要卸载重装。 */
const RELEASE_CERTIFICATE = '9c9a2ec47cffe5b24028322f03f18d691a3497b582296a582b537822765977c2';

const isDebug = process.argv.includes('--debug');
const isRelease = process.argv.includes('--release');
// 可调试的安装包能被电脑读出全部数据，不能带有发布签名。
if (isDebug && isRelease) throw new Error('--debug 和 --release 不能同时使用。');
const source = join(root, 'native/android');
const work = join(output, 'android');
const sdk = androidSDK();

const buildTools = findVersion(join(sdk, 'build-tools'), TARGET_SDK);
const platform = firstExisting([join(findVersion(join(sdk, 'platforms'), TARGET_SDK) ?? '', 'android.jar')]);
if (!buildTools) throw new Error('Android SDK 里没有 build-tools，请在 SDK Manager 中安装。');
if (!platform) throw new Error('Android SDK 里没有任何平台，请在 SDK Manager 中安装 Android 14 以上的 SDK Platform。');

const jdk = firstExisting([
  process.env['JAVA_HOME'],
  isWindows && join(process.env['ProgramFiles'] ?? '', 'Android/Android Studio/jbr'),
  '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
]);
/** @param {string} name */
const java = (name) => (jdk ? join(jdk, 'bin', name + exe) : name);
/** @param {string} name */
const tool = (name) => join(buildTools, name + exe);

buildPages();
await rm(work, { recursive: true, force: true });
await mkdir(join(work, 'dex'), { recursive: true });

console.log('编译资源…');
run(tool('aapt2'), ['compile', '--dir', join(source, 'res'), '-o', join(work, 'resources.zip')]);
// 输出为一个文件再读取内容：在 Windows 上，aapt2 的 --output-to-dir 不会创建子目录，写入会失败。
const linked = join(work, 'linked.apk');
run(tool('aapt2'), [
  'link', '-o', linked, '-I', platform,
  '--manifest', join(source, 'AndroidManifest.xml'), '--java', join(work, 'generated'),
  '--min-sdk-version', String(MIN_SDK), '--target-sdk-version', String(TARGET_SDK),
  '--version-code', String(buildNumber), '--version-name', version,
  ...(isDebug ? ['--debug-mode'] : []),
  join(work, 'resources.zip'),
]);

console.log('测试外壳…');
const tests = join(work, 'test-classes');
run(java('javac'), [
  '-encoding', 'UTF-8', '-d', tests,
  ...TESTED.map((name) => join(source, `java/cn/txf7/feel/${name}.java`)),
  ...await filesUnder(join(root, 'test/android')),
]);
for (const name of TESTED.map((tested) => `${tested}Test`)) {
  run(java('java'), [
    // 手机上一个 App 能用的内存很少。限制在 64 MB，把大文件整个读进内存的写法会在这里出错。
    '-Xmx64m', '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8',
    '-cp', tests, `cn.txf7.feel.${name}`, join(work, 'test-data', name),
  ], { isUTF8: true });
}

console.log('编译 Java…');
run(java('javac'), [
  '--release', '11', '-encoding', 'UTF-8', '-Xlint:all,-options,-deprecation,-serial', '-Werror',
  '-classpath', platform, '-d', join(work, 'classes'),
  ...await filesUnder(join(source, 'java')), ...await filesUnder(join(work, 'generated')),
]);
if (process.argv.includes('--lint')) await checkOldSystems();
const compiler = join(buildTools, 'lib/d8.jar');
run(java('java'), [
  '-cp', compiler, 'com.android.tools.r8.D8', '--release',
  '--min-api', String(MIN_SDK), '--lib', platform, '--output', join(work, 'dex'),
  ...await filesUnder(join(work, 'classes')),
]);
// javac 使用电脑上 JDK 的接口，安卓没有的方法也能编译通过，到了手机上才会崩溃。
run(java('java'), [
  '-cp', compiler, 'com.android.tools.r8.tracereferences.TraceReferences', '--check',
  '--lib', platform, '--source', join(work, 'dex/classes.dex'),
]);

console.log('打包并签名…');
const unsigned = join(work, 'unsigned.apk');
await writeFile(unsigned, makeZip([
  // aapt2 标明了哪些文件不能压缩：安卓 11 以上要求 resources.arsc 不压缩并按 4 字节对齐。
  ...readZip(await readFile(linked)),
  { name: 'classes.dex', data: await readFile(join(work, 'dex/classes.dex')) },
  ...await zipEntries(join(root, 'dist'), 'assets/web/'),
]));
const aligned = join(work, 'aligned.apk');
run(tool('zipalign'), ['-f', '4', unsigned, aligned]);

const { keystore, password } = await signingKey();
const apk = join(output, isDebug ? 'Feel-debug.apk' : 'Feel.apk');
const signer = join(buildTools, 'lib/apksigner.jar');
run(java('java'), [
  // 密码用环境变量传递。写在命令里，电脑上的其他程序也能看到。
  '-jar', signer, 'sign', '--ks', keystore, '--ks-pass', 'env:FEEL_KEYSTORE_PASSWORD', '--v4-signing-enabled', 'false',
  '--out', apk, aligned,
], { env: { ...process.env, FEEL_KEYSTORE_PASSWORD: password } });
if (isRelease) checkCertificate();
console.log(`完成：${apk}`);

/** 用错了密钥也能编译成功，要等发布后用户无法升级才会发现。 */
function checkCertificate() {
  const report = execFileSync(java('java'), ['-jar', signer, 'verify', '--print-certs', apk], { encoding: 'utf8' });
  const certificate = /certificate SHA-256 digest: ([\da-f]{64})/.exec(report)?.[1];
  if (certificate !== RELEASE_CERTIFICATE) throw new Error(`${keystore} 不是发布密钥，它的证书是 ${certificate}`);
}

/** 编译时用的是最新的 SDK，用到旧系统没有的东西也不会报错，到了旧手机上才会崩溃。 */
async function checkOldSystems() {
  console.log('检查旧系统兼容性…');
  const lint = join(sdk, 'cmdline-tools/latest/lib/lint-classpath.jar');
  if (!existsSync(lint)) throw new Error('Android SDK 里没有 Command-line Tools，请在 SDK Manager 中安装。');
  // lint 从清单文件读取最低版本，而我们在链接时才写入。
  const project = join(work, 'lint');
  const manifest = await readFile(join(source, 'AndroidManifest.xml'), 'utf8');
  const versions = `<uses-sdk android:minSdkVersion="${MIN_SDK}" android:targetSdkVersion="${TARGET_SDK}" />`;
  // SDK 不完整时，lint 什么都不查，也报告没有问题。放一处已知的问题，确认它真的查得出来。
  const known = join(project, 'known-problem');
  await mkdir(join(known, 'values'), { recursive: true });
  await writeFile(join(known, 'values/styles.xml'),
    '<resources><style name="KnownProblem" parent="@android:style/Theme.DeviceDefault.DayNight" /></resources>');
  await writeFile(join(project, 'AndroidManifest.xml'), manifest.replace('<application', `${versions}\n    <application`));
  const report = join(project, 'report.txt');
  run(java('java'), [
    '-cp', lint, 'com.android.tools.lint.Main', '--check', 'NewApi', '--quiet', '--offline', '--text', report,
    '--sdk-home', sdk, '--compile-sdk-version', String(TARGET_SDK), '--java-language-level', '11',
    '--sources', join(source, 'java'), '--sources', join(work, 'generated'), '--classpath', join(work, 'classes'),
    '--resources', join(source, 'res'), '--resources', known, project,
  ]);
  const problems = (await readFile(report, 'utf8')).split('\n').filter((line) => line.includes('[NewApi]'));
  const unexpected = problems.filter((line) => !line.includes('known-problem'));
  if (unexpected.length > 0) throw new Error(`用到了旧系统没有的接口或主题：\n${unexpected.join('\n')}`);
  if (problems.length === 0) throw new Error('lint 没有查出故意放进去的问题。请在 SDK Manager 中重新安装 SDK Platform。');
}

/**
 * 默认使用本机的安卓调试密钥，没有就创建。换了密钥，新安装包就无法覆盖旧版本。
 * 需要固定签名时，设置 FEEL_KEYSTORE 和 FEEL_KEYSTORE_PASSWORD。密钥不要放进仓库。
 */
async function signingKey() {
  const chosen = process.env['FEEL_KEYSTORE'];
  if (chosen) return { keystore: chosen, password: process.env['FEEL_KEYSTORE_PASSWORD'] ?? '' };
  if (isRelease) {
    const folder = join(homedir(), '.feel');
    const keystore = join(folder, 'release.keystore');
    if (!existsSync(keystore)) throw new Error(`找不到发布密钥 ${keystore}，见 CONTRIBUTING.md。`);
    return { keystore, password: (await readFile(join(folder, 'release.password'), 'utf8')).trim() };
  }
  // 安卓工具约定的公开口令，并非秘密。
  const password = 'android';
  const keystore = join(homedir(), '.android/debug.keystore');
  if (!existsSync(keystore)) {
    await mkdir(join(homedir(), '.android'), { recursive: true });
    run(java('keytool'), [
      '-genkeypair', '-keystore', keystore, '-storepass', password, '-keypass', password,
      '-alias', 'androiddebugkey', '-dname', 'CN=Android Debug,O=Android,C=US',
      '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10950',
    ]);
  }
  return { keystore, password };
}
