import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { root } from '../../tools/common.mjs';

/** 仓库里指定扩展名的文件，不含依赖和编译产物。 */
export function filesWith(...extensions: readonly string[]): string[] {
  const names = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
  const found = names.split('\n').filter((name) => extensions.some((extension) => name.endsWith(extension)));
  if (found.length === 0) throw new Error(`没有找到 ${extensions.join('、')} 文件`);
  return found;
}

export const readText = (name: string): string => readFileSync(join(root, name), 'utf8');

/** 一个 XML 片段：注释（内部不能有 --）、声明、标签、文字或转义字符。 */
const XML_TOKEN =
  /<!--(?:(?!--)[^])*-->|<\?[^]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([\w:.-]+)(?:\s+[\w:.-]+="[^"<&]*")*\s*(\/?)>|[^<&]+|&(?:amp|lt|gt|quot|apos);/y;

/** 检查 XML 是否合法，返回第一处问题。只接受本项目用到的写法，其余一律视为错误。 */
export function xmlProblem(text: string): string | null {
  const open: string[] = [];
  let position = 0;
  while (position < text.length) {
    XML_TOKEN.lastIndex = position;
    const token = XML_TOKEN.exec(text);
    const line = `第 ${text.slice(0, position).split('\n').length} 行`;
    if (!token) return `${line}格式不正确：${text.slice(position, position + 60).split('\n')[0]}`;
    const [, isClosing, name, isEmpty] = token;
    if (name && isClosing && open.pop() !== name) return `${line}的 </${name}> 没有对应的开始标签`;
    if (name && !isClosing && !isEmpty) open.push(name);
    position = XML_TOKEN.lastIndex;
  }
  return open.length > 0 ? `<${open.at(-1)}> 没有结束` : null;
}

/** JSON5 是 JavaScript 表达式的子集，直接求值即可，不需要另装解析器。 */
export const readJson5 = (name: string): unknown => runInNewContext(`(${readText(name)}\n)`, {}, { filename: name });
