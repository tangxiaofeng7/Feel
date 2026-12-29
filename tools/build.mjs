/** 把网页打包到 dist/。加 --serve 时启动本地预览，改动源码后刷新浏览器即可。 */
import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version, dependencies } = JSON.parse(await readFile(`${root}/package.json`, 'utf8'));
const isServing = process.argv.includes('--serve');

/**
 * @param {string} name
 * @param {string} folder
 */
const license = async (name, folder) => `${name}\n\n${(await readFile(`${folder}/LICENSE`, 'utf8')).trim()}`;
// 协议要求分发的每一份副本都带有版权和协议全文。写在脚本里，各平台的安装包和网页版就都有。
const licenses = await Promise.all([
  license('Feel', root), ...Object.keys(dependencies).map((name) => license(name, `${root}/node_modules/${name}`)),
]);

/** @type {import('esbuild').BuildOptions} */
const options = {
  absWorkingDir: root,
  entryPoints: { app: 'src/main.tsx' },
  outdir: 'dist',
  bundle: true,
  // 普通脚本而非模块：手机外壳从本地文件加载时不受跨域规则影响。
  format: 'iife',
  target: ['safari15.4', 'chrome105'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  minify: !isServing,
  sourcemap: isServing,
  legalComments: 'none',
  banner: { js: `/*\n${licenses.join('\n\n---\n\n')}\n*/` },
  define: { __APP_VERSION__: JSON.stringify(version) },
  logLevel: 'info',
};

await rm(`${root}/dist`, { recursive: true, force: true });
await mkdir(`${root}/dist`, { recursive: true });
await cp(`${root}/web`, `${root}/dist`, { recursive: true });

if (isServing) {
  const server = await context(options);
  await server.watch();
  await server.serve({ servedir: `${root}/dist`, host: '127.0.0.1', port: 5173 });
} else {
  await build(options);
}
