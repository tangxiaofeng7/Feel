/** 把整个 App 合成一个 HTML 文件 build/Feel.html，双击即可在浏览器中使用。 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildPages, output, root } from './common.mjs';

buildPages();
/** @param {string} name */
const text = (name) => readFile(join(root, 'dist', name), 'utf8');
const [page, script, style, icon] = await Promise.all([
  text('index.html'), text('app.js'), text('app.css'), readFile(join(root, 'dist/icon.png'), 'base64'),
]);

// 脚本内容里不能出现结束标签，否则浏览器会提前结束脚本。
const safeScript = script.replaceAll('</script', '<\\/script');
// 内容安全策略只放行这一段脚本。
const hash = createHash('sha256').update(safeScript).digest('base64');

const result = replaceOnce(page, [
  ["script-src 'self'", `script-src 'sha256-${hash}'`],
  ['href="icon.png"', `href="data:image/png;base64,${icon}"`],
  ['<link rel="stylesheet" href="app.css">', `<style>${style}</style>`],
  ['<script src="app.js"></script>', `<script>${safeScript}</script>`],
]);

await mkdir(output, { recursive: true });
const file = join(output, 'Feel.html');
await writeFile(file, result);
console.log(`完成：${file}`);

/**
 * @param {string} html
 * @param {readonly (readonly [from: string, to: string])[]} pairs
 */
function replaceOnce(html, pairs) {
  return pairs.reduce((current, [from, to]) => {
    if (!current.includes(from)) throw new Error(`web/index.html 里找不到 ${from}`);
    // 用函数传入替换内容，避免其中的 $ 被当作特殊符号。
    return current.replace(from, () => to);
  }, html);
}
