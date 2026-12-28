/** 把网页打包到 dist/。加 --serve 时启动本地预览，改动源码后刷新浏览器即可。 */
import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(await readFile(`${root}/package.json`, 'utf8'));
const isServing = process.argv.includes('--serve');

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
