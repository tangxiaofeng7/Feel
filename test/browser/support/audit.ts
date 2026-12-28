import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

/** 从这个宽度起按电脑对待：鼠标不方便横向滚动，内容必须直接看得到。与 styles.css 的断点一致。 */
const DESKTOP_WIDTH = 720;

/**
 * 检查当前页面或最上层面板的布局，返回发现的问题。
 * 按文字的实际位置判断，不依赖具体样式，换一种写法造成的同类问题也能发现。
 */
export function auditLayout(page: Page): Promise<string[]> {
  return page.evaluate((desktopWidth) => {
    const problems = new Set<string>();
    const screen = document.documentElement.clientWidth;
    const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
    const describe = (element: Element) =>
      element.tagName.toLowerCase() + [...element.classList].map((name) => `.${name}`).join('');
    // 至少要看得到四个字，否则等于没有显示。
    const legibleWidth = (element: Element) => parseFloat(getComputedStyle(element).fontSize) * 4;

    for (const element of [document.documentElement, root]) {
      if (element.scrollWidth > element.clientWidth) problems.add(`横向溢出：${describe(element)}`);
    }
    for (const element of root.querySelectorAll('*')) {
      const canScroll = /auto|scroll/.test(getComputedStyle(element).overflowX);
      if (screen >= desktopWidth && canScroll && element.scrollWidth > element.clientWidth + 1) {
        problems.add(`要横向滚动才能看全：${describe(element)}`);
      }
    }

    // 宽屏上同一行的卡片一样高，内容少的卡片不能把标题和各行拉开。
    for (const card of root.querySelectorAll('.card')) {
      const heading = card.querySelector('h2');
      if (heading && heading.getBoundingClientRect().top - card.getBoundingClientRect().top > 40) {
        problems.add(`卡片标题没有靠上：${heading.textContent}`);
      }
    }

    // 下拉框和日期的文字被截断，而控件本身还有变宽的余地。
    const pen = document.createElement('canvas').getContext('2d')!;
    for (const control of root.querySelectorAll<HTMLSelectElement | HTMLInputElement>('select, input[type=date]')) {
      const style = getComputedStyle(control);
      pen.font = style.font;
      const text = control instanceof HTMLSelectElement ? (control.selectedOptions[0]?.text ?? '') : '2026/12/28';
      // 日期右侧有日历图标。
      const icon = control instanceof HTMLSelectElement ? 0 : 24;
      const room = control.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - icon;
      const canGrow = control.offsetWidth < control.parentElement!.clientWidth - 1;
      if (pen.measureText(text).width > room + 1 && canGrow) problems.add(`控件太窄，显示不全：“${text}”`);
    }

    // 输入框被旁边的内容挤没了，就点不到，也看不到自己输入的内容。
    for (const input of root.querySelectorAll('textarea, input:not([type]), input[type=text], input[type=search]')) {
      const style = getComputedStyle(input);
      const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const name = input.getAttribute('aria-label') ?? input.closest('label')?.textContent ?? describe(input);
      if (room < legibleWidth(input)) problems.add(`输入框太窄：“${name}”`);
    }

    // 搜索框旁边放得下时，按钮不应该换到下一行。
    // 按钮的宽度随字体和文字变化，在这台电脑上不换行不代表别处也不换行，所以改成放得下的最大宽度来试。
    for (const bar of root.querySelectorAll('.toolbar')) {
      const input = bar.querySelector('input')!;
      const [search, button] = [...bar.children] as [HTMLElement, HTMLElement];
      const narrowest = search.offsetWidth - input.clientWidth + legibleWidth(input);
      const widest = bar.clientWidth - parseFloat(getComputedStyle(bar).columnGap) - narrowest - 4;
      button.style.width = `${widest}px`;
      if (button.offsetWidth <= widest && button.offsetTop > search.offsetTop) problems.add('排序按钮不必要地换行');
      button.style.width = '';
    }

    const texts: { text: string; box: DOMRect }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement!;
      const text = node.textContent!.trim();
      if (!text || parent.closest('.visually-hidden, option, script, style')) continue;
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()].filter((line) => line.width > 1 && line.height > 1);
      if (lines.length === 0) continue;
      const left = Math.min(...lines.map((line) => line.left));
      const right = Math.max(...lines.map((line) => line.right));
      const label = `“${text.slice(0, 16)}”`;

      // 逐行的高度不同是正常的，这里只数有多少个不同的行。
      const rows = new Set(lines.map((line) => Math.round(line.top))).size;
      const widest = Math.max(...lines.map((line) => line.width));
      if (rows > 3 && widest < parseFloat(getComputedStyle(parent).fontSize) * 5) problems.add(`文字被挤成窄条：${label}`);

      // 物品名称可以在任何位置换行，按钮和导航上的英文单词不行。
      if (parent.closest('.button, .tab-bar, .metrics')) {
        for (const { 0: word, index } of node.textContent!.matchAll(/[A-Za-z]+/g)) {
          range.setStart(node, index);
          range.setEnd(node, index + word.length);
          if (range.getClientRects().length > 1) problems.add(`单词被断开：“${word}”`);
        }
      }

      let visible: { left: number; right: number } | null = { left, right };
      for (let box: Element | null = parent; box && root.contains(box); box = box.parentElement) {
        const style = getComputedStyle(box);
        const { left: start, right: end } = box.getBoundingClientRect();
        const isClipping = style.overflowX !== 'visible';
        if (isClipping && style.textOverflow === 'ellipsis') {
          visible = { left: Math.max(left, start), right: Math.min(right, end) };
          // 方框与文字一样宽时，取整后可能差不到 1 像素。
          const shortest = Math.min(right - left, legibleWidth(parent)) - 1;
          if (visible.right - visible.left < shortest) problems.add(`文字被截断得太短：${label}`);
          break;
        }
        // 窄屏上可以用手指横向滑动。
        if (/auto|scroll/.test(style.overflowX) && box !== root && box.scrollWidth > box.clientWidth) {
          visible = null;
          break;
        }
        const isSurface = box.matches('.card, .tile, .sheet, .issues, .notice, button, a, label > span');
        if ((isClipping || isSurface) && (left < start - 1 || right > end + 1)) {
          problems.add(`文字超出 ${describe(box)}：${label}`);
          break;
        }
      }
      if (!visible) continue;
      if (visible.left < -1 || visible.right > screen + 1) problems.add(`文字超出屏幕：${label}`);
      if (parent.closest('.tab-bar')) continue;
      for (const line of lines) {
        const start = Math.max(line.left, visible.left);
        texts.push({ text, box: new DOMRect(start, line.top, Math.min(line.right, visible.right) - start, line.height) });
      }
    }

    texts.forEach((first, index) => {
      for (const second of texts.slice(index + 1)) {
        const width = Math.min(first.box.right, second.box.right) - Math.max(first.box.left, second.box.left);
        const height = Math.min(first.box.bottom, second.box.bottom) - Math.max(first.box.top, second.box.top);
        // 行高大于字高，相邻两行的方框本来就会略微重叠。
        if (first.text !== second.text && width > 2 && height > Math.min(first.box.height, second.box.height) * 0.4) {
          problems.add(`文字重叠：“${first.text.slice(0, 16)}”和“${second.text.slice(0, 16)}”`);
        }
      }
    });
    return [...problems];
  }, DESKTOP_WIDTH);
}

/** 无障碍检查。除默认规则外，还要求读屏名称包含按钮上可见的文字，否则语音控制找不到按钮。 */
export async function auditAccessibility(page: Page): Promise<string[]> {
  // axe 内部用定时器分段执行，时钟停住时不会结束。
  await page.clock.resume();
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const { axe } = window as unknown as { axe: typeof import('axe-core') };
    const { violations } = await axe.run(document, {
      resultTypes: ['violations'], rules: { 'label-content-name-mismatch': { enabled: true } },
    });
    return violations.flatMap(({ id, help, nodes }) =>
      nodes.slice(0, 3).map((node) => `${id}（${help}）：${node.html.slice(0, 160)}`));
  });
}
