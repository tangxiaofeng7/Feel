import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, dayFromNumber, dayNumber, dayOf, daysBetween, parseDay } from '../../src/core/day.ts';
import { Decimal } from '../../src/core/decimal.ts';
import { editableAmount, isAmount, MoneyFormatter, numberStyleOf, parseAmount } from '../../src/core/money.ts';
import { day, dec } from './support.ts';

test('日期：拒绝不存在的日期', () => {
  for (const text of ['2023-02-29', '1900-02-29', '2024-13-01', '2024-04-31', '2024-4-1', '0000-01-01', '2024-00-10']) {
    assert.equal(parseDay(text), null, text);
  }
  assert.equal(parseDay('2024-02-29'), '2024-02-29');
  assert.equal(parseDay('2000-02-29'), '2000-02-29');
  assert.equal(parseDay('0001-01-01'), '0001-01-01');
});

test('日期：闰年间隔', () => {
  assert.equal(daysBetween(day('2024-02-28'), day('2024-03-01')), 2);
  assert.equal(daysBetween(day('2023-02-28'), day('2023-03-01')), 1);
  assert.equal(daysBetween(day('2024-01-01'), day('2025-01-01')), 366);
  assert.equal(daysBetween(day('2025-01-01'), day('2024-01-01')), -366);
});

test('日期：十万天逐日往返一致且连续', () => {
  let previous = dayFromNumber(-40_001);
  for (let number = -40_000; number <= 60_000; number += 1) {
    const value = dayFromNumber(number);
    assert.equal(dayNumber(value), number);
    assert.ok(value > previous);
    previous = value;
  }
});

test('日期：越界时夹到边界', () => {
  assert.equal(addDays(day('2024-01-01'), Number.MAX_SAFE_INTEGER), '9999-12-31');
  assert.equal(addDays(day('2024-01-01'), -Number.MAX_SAFE_INTEGER), '0001-01-01');
});

test('日期：同一瞬间在不同时区是不同的日子，夏令时切换当天不出错', () => {
  const original = process.env['TZ'];
  try {
    const instant = new Date('2023-12-31T16:00:00Z');
    process.env['TZ'] = 'Asia/Shanghai';
    assert.equal(dayOf(instant), '2024-01-01');
    process.env['TZ'] = 'America/Los_Angeles';
    assert.equal(dayOf(instant), '2023-12-31');
    // 这些地区曾在午夜切换夏令时，当天的零点并不存在。
    for (const zone of ['America/Sao_Paulo', 'Asia/Beirut', 'Pacific/Apia']) {
      process.env['TZ'] = zone;
      for (let offset = 0; offset < 400; offset += 1) {
        const value = addDays(day('2018-01-01'), offset);
        assert.equal(daysBetween(day('2018-01-01'), value), offset, zone);
      }
    }
  } finally {
    if (original === undefined) delete process.env['TZ'];
    else process.env['TZ'] = original;
  }
});

test('金额：解析常见输入', () => {
  const cases: [string, string][] = [
    ['10499', '10499'], ['¥ 10,499.50', '10499.5'], ['￥１２３．４', '123.4'], ['.5', '0.5'], ['12.', '12'], ['0', '0'],
  ];
  for (const [text, expected] of cases) assert.equal(parseAmount(text)?.toString(), expected, text);
  assert.equal(parseAmount('1.234,56', numberStyleOf('de-DE'))?.toString(), '1234.56');
});

test('金额：拒绝无效输入', () => {
  for (const text of ['', ' ', 'abc', '12abc', '1.2.3', '-5', '1e5', 'NaN', '1000000000000']) {
    assert.equal(parseAmount(text), null, text);
  }
});

test('金额：输入框文本往返一致', () => {
  const german = numberStyleOf('de-DE');
  for (const text of ['0', '0.01', '245000', '7999.99', '999999999999.99']) {
    assert.equal(parseAmount(editableAmount(dec(text), german), german)?.toString(), text);
  }
});

test('小数：没有二进制浮点误差', () => {
  assert.equal(dec('0.1').plus(dec('0.2')).toString(), '0.3');
  assert.equal(dec('1.1').times(dec('1.1')).toString(), '1.21');
  assert.equal(dec('-12.50').toString(), '-12.5');
  assert.equal(JSON.stringify({ amount: dec('7499.90') }), '{"amount":"7499.9"}');
});

test('小数：除法与取整', () => {
  assert.equal(dec(1).dividedBy(dec(3)).toString(), '0.33333333333333333333');
  assert.equal(dec('-2').dividedBy(dec(3)).toFixed(2), '-0.67');
  assert.equal(dec('0.3').dividedByCeil(dec('0.1')).toString(), '3');
  assert.equal(dec(1000).dividedByCeil(dec(3)).toString(), '334');
  assert.equal(dec('-7').dividedByCeil(dec(2)).toString(), '-3');
  assert.equal(dec('2.5').rounded(0).toString(), '3');
  assert.equal(dec('-2.5').rounded(0).toString(), '-3');
  assert.equal(dec('0.004').toFixed(2), '0.00');
  assert.equal(dec('-0.004').toFixed(2), '0.00');
  assert.equal(dec('999999999999').toClampedInt(), 1_000_000_000);
});

test('小数：严格解析', () => {
  for (const text of ['12abc', '', '-', '1.', '.1', '1,000', '+1', 'NaN', '1e3', `0.${'1'.repeat(100)}x`]) {
    assert.equal(Decimal.parse(text), null, text);
  }
});

test('小数：过长时舍去末尾，不进位', () => {
  assert.equal(dec(`-0.${'9'.repeat(100)}`).toString(), `-0.${'9'.repeat(20)}`);
  // 进位会让允许的金额变成上限，也就是无效的金额。
  assert.ok(isAmount(dec(`999999999999.${'9'.repeat(100)}`)));
});

test('金额：展示格式', () => {
  const whole = new MoneyFormatter({ currencyCode: 'CNY', fractionDigits: 0 });
  assert.equal(whole.amount(dec(245000)), '¥245,000');
  assert.equal(whole.unitCost(dec('3.456')), '¥3.46');
  assert.equal(whole.amount(dec(-1234567)), '-¥1,234,567');
  assert.equal(whole.amount(dec(100)), '¥100');
});
