import { en } from './en.ts';
import { zh } from './zh.ts';

/** 新增语言时照此结构补一个文件，缺少或多出的条目会在类型检查时报错。 */
export type Messages = typeof zh;

export const isChinese = typeof navigator === 'undefined' || navigator.language.toLowerCase().startsWith('zh');

/** 跟随系统语言：中文环境用简体中文，其余用英文。 */
export const t: Messages = isChinese ? zh : en;

export const locale = isChinese ? 'zh-CN' : navigator.language;
