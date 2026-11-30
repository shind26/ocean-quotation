/** Decimal primitives shared by internal and selling-only calculations. */
export function scaled(value: number, places: number, integerDigits: number, name: string): bigint {
  if (!Number.isFinite(value) || value < 0 || value >= 10 ** integerDigits) {
    throw new RangeError(`${name} must be finite, non-negative and < 10^${integerDigits}`);
  }
  const [coefficient, exponentText = '0'] = String(value).toLowerCase().split('e');
  const [whole, fraction = ''] = coefficient.split('.');
  const shift = places + Number(exponentText) - fraction.length;
  let digits = BigInt(whole + fraction);
  if (shift >= 0) digits *= 10n ** BigInt(shift);
  else {
    const divisor = 10n ** BigInt(-shift);
    if (digits % divisor !== 0n) throw new RangeError(`${name}: maximum ${places} decimal places`);
    digits /= divisor;
  }
  return digits;
}
export function divideRound(value: bigint, divisor: bigint): bigint {
  const sign = value < 0n ? -1n : 1n;
  return sign * ((sign * value + divisor / 2n) / divisor);
}
export function safeNumber(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new RangeError('Amount exceeds safe numeric range');
  return result;
}
export function cents(value: number): bigint { return BigInt(Math.round(value * 100)); }
export function dollars(value: bigint): number {
  const result = safeNumber(value) / 100;
  if (cents(result) !== value) throw new RangeError('USD amount cannot preserve cents as a JavaScript number');
  return result;
}
export const toVnd = (value: bigint, rate: bigint): number => safeNumber(divideRound(value * rate, 100_000_000n));
