import { Decimal } from './decimal.ts';

/** 单笔金额上限（不含），防止误输入撑破界面。 */
export const AMOUNT_LIMIT = Decimal.fromInt(1_000_000_000_000);

/** 数字输入习惯。例如德语区用逗号作小数点。 */
export interface NumberStyle {
  readonly decimal: string;
  readonly grouping: string;
}

export const plainNumbers: NumberStyle = { decimal: '.', grouping: ',' };

export function numberStyleOf(locale: string | undefined): NumberStyle {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.8);
  const find = (type: string) => parts.find((part) => part.type === type)?.value;
  return { decimal: find('decimal') ?? '.', grouping: find('group') ?? ',' };
}

/** 解析非负金额。允许空格、货币符号、全角数字和千位分隔符；无法识别时返回 null。 */
export function parseAmount(text: string, style: NumberStyle = plainNumbers): Decimal | null {
  let cleaned = toHalfWidth(text).replace(/[\s¥$€£'’]/g, '');
  if (style.grouping !== style.decimal) cleaned = cleaned.replaceAll(style.grouping, '');
  cleaned = cleaned.replaceAll(style.decimal, '.');
  if (cleaned.startsWith('.')) cleaned = `0${cleaned}`;
  if (cleaned.endsWith('.')) cleaned = cleaned.slice(0, -1);
  const value = Decimal.parse(cleaned);
  return value && isAmount(value) ? value : null;
}

export function isAmount(value: Decimal): boolean {
  return !value.isNegative && value.compare(AMOUNT_LIMIT) < 0;
}

/** 放回输入框的纯文本，不带货币符号和千位分隔符。 */
export function editableAmount(value: Decimal | null, style: NumberStyle = plainNumbers): string {
  return value ? value.toString().replace('.', style.decimal) : '';
}

/** 全角字符转半角，中文输入法下常见。 */
export function toHalfWidth(text: string): string {
  return text
    .replace(/[\uFF01-\uFF5E]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
    .replaceAll('￥', '¥')
    .replaceAll('。', '.')
    .replaceAll('\u3000', ' ');
}

const SYMBOLS: Record<string, string> = {
  CNY: '¥', USD: '$', EUR: '€', JPY: 'JP¥', HKD: 'HK$', TWD: 'NT$', GBP: '£', SGD: 'S$', KRW: '₩', AUD: 'A$', CAD: 'C$',
};

export const CURRENCIES = Object.keys(SYMBOLS);

/** 金额展示。 */
export class MoneyFormatter {
  readonly currencyCode: string;
  readonly fractionDigits: number;

  constructor(settings: { currencyCode: string; fractionDigits: number }) {
    this.currencyCode = settings.currencyCode;
    this.fractionDigits = settings.fractionDigits;
  }

  /** 总额、购入价等。 */
  amount(value: Decimal): string {
    return this.format(value, this.fractionDigits);
  }

  /** 日均、单次成本通常很小，至少保留两位小数。 */
  unitCost(value: Decimal): string {
    return this.format(value, Math.max(this.fractionDigits, 2));
  }

  private format(value: Decimal, digits: number): string {
    const text = value.toFixed(digits);
    const isNegative = text.startsWith('-');
    const [whole = '0', fraction] = text.replace('-', '').split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
    const symbol = SYMBOLS[this.currencyCode] ?? `${this.currencyCode} `;
    return `${isNegative ? '-' : ''}${symbol}${grouped}${fraction ? `.${fraction}` : ''}`;
  }
}
