/**
 * 精确的十进制数：值 = units / 10^scale。金额只用它计算和存储，不经过二进制浮点。
 */
export class Decimal {
  static readonly zero = new Decimal(0n, 0);
  static readonly one = new Decimal(1n, 0);

  /** 能解析的最大长度。真实金额远没有这么长，过长的数字只会拖慢计算。 */
  private static readonly maxLength = 40;
  /** 除不尽时保留的小数位，远高于展示精度。 */
  private static readonly divisionScale = 20;

  private readonly units: bigint;
  private readonly scale: number;

  private constructor(units: bigint, scale: number) {
    // 去掉末尾的 0，保证相等的数有相同的内部表示。
    while (scale > 0 && units % 10n === 0n) {
      units /= 10n;
      scale -= 1;
    }
    this.units = units;
    this.scale = scale;
  }

  static fromInt(value: number): Decimal {
    return new Decimal(BigInt(value), 0);
  }

  /** 严格解析 `-?\d+(\.\d+)?`，拒绝指数、千位分隔符和其他多余字符。 */
  static parse(text: string): Decimal | null {
    const match = text.length <= Decimal.maxLength && /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
    if (!match) return null;
    const fraction = match[3] ?? '';
    const units = BigInt(`${match[2]}${fraction}`);
    return new Decimal(match[1] ? -units : units, fraction.length);
  }

  plus(other: Decimal): Decimal {
    const scale = Math.max(this.scale, other.scale);
    return new Decimal(this.unitsAt(scale) + other.unitsAt(scale), scale);
  }

  minus(other: Decimal): Decimal {
    return this.plus(new Decimal(-other.units, other.scale));
  }

  times(other: Decimal): Decimal {
    return new Decimal(this.units * other.units, this.scale + other.scale);
  }

  /** 除不尽时四舍五入到 20 位小数。除数不能为 0。 */
  dividedBy(other: Decimal): Decimal {
    const scale = Decimal.divisionScale;
    const numerator = this.units * 10n ** BigInt(scale + other.scale);
    const denominator = other.units * 10n ** BigInt(this.scale);
    return new Decimal(divideRounding(numerator, denominator), scale);
  }

  /** 商向上取整。直接用整数相除，整除时不会因误差多出 1。 */
  dividedByCeil(other: Decimal): Decimal {
    const scale = Math.max(this.scale, other.scale);
    const a = this.unitsAt(scale);
    const b = other.unitsAt(scale);
    const quotient = a / b;
    const roundsUp = a % b !== 0n && a < 0n === b < 0n;
    return new Decimal(roundsUp ? quotient + 1n : quotient, 0);
  }

  /** 四舍五入（.5 远离 0）。 */
  rounded(digits: number): Decimal {
    if (this.scale <= digits) return this;
    return new Decimal(divideRounding(this.units, 10n ** BigInt(this.scale - digits)), digits);
  }

  compare(other: Decimal): number {
    const scale = Math.max(this.scale, other.scale);
    const a = this.unitsAt(scale);
    const b = other.unitsAt(scale);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  equals(other: Decimal): boolean {
    return this.compare(other) === 0;
  }

  get isPositive(): boolean {
    return this.units > 0n;
  }

  get isNegative(): boolean {
    return this.units < 0n;
  }

  get isInteger(): boolean {
    return this.scale === 0;
  }

  /** 向 0 取整，并夹在 `0...upperBound`。 */
  toClampedInt(upperBound = 1_000_000_000): number {
    const whole = this.units / 10n ** BigInt(this.scale);
    if (whole <= 0n) return 0;
    return whole >= BigInt(upperBound) ? upperBound : Number(whole);
  }

  /** 仅用于图表坐标和进度条等绘制场景，绝不用于金额计算或存储。 */
  toPlotValue(): number {
    return Number(this.toString());
  }

  toFixed(digits: number): string {
    const units = this.rounded(digits).unitsAt(digits);
    const text = (units < 0n ? -units : units).toString().padStart(digits + 1, '0');
    const sign = units < 0n ? '-' : '';
    if (digits === 0) return `${sign}${text}`;
    return `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}`;
  }

  toString(): string {
    return this.toFixed(this.scale);
  }

  /** 写入 JSON 时使用字符串，避免变成二进制浮点。 */
  toJSON(): string {
    return this.toString();
  }

  private unitsAt(scale: number): bigint {
    return this.units * 10n ** BigInt(scale - this.scale);
  }
}

function divideRounding(numerator: bigint, denominator: bigint): bigint {
  const isNegative = numerator < 0n !== denominator < 0n;
  const a = numerator < 0n ? -numerator : numerator;
  const b = denominator < 0n ? -denominator : denominator;
  const quotient = (a * 2n + b) / (b * 2n);
  return isNegative ? -quotient : quotient;
}

export function sum(values: Iterable<Decimal>): Decimal {
  let total = Decimal.zero;
  for (const value of values) total = total.plus(value);
  return total;
}
