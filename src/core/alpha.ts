/** The ledger counts millionths. A cost or receipt must show every one. */
export function exactAlpha(u: bigint): string {
  if (u < 0n) return '-' + exactAlpha(-u);
  const fraction = (u % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return (u / 1_000_000n).toLocaleString('en-US') + (fraction ? '.' + fraction : '');
}

/** Return the precise number of millionths, or the reason to stop.
 * Pasted digits are checked, never truncated or rounded to another sum. */
export function readAlpha(raw: string, available: bigint): bigint | string {
  const value = raw.trim();
  if (!value) return 'Enter the amount of alpha.';
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return 'Use digits and a decimal point, as in 1.5.';
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > 6) return 'Use at most six digits after the decimal point.';
  const digits = (whole + fraction.padEnd(6, '0')).replace(/^0+/, '');
  if (!digits) return 'Enter at least 0.000001 α.';
  // Bound the integer conversion even when a huge value was pasted.
  if (digits.length <= available.toString().length) {
    const amount = BigInt(digits);
    if (amount <= available) return amount;
  }
  return `Only ${exactAlpha(available)} α available.`;
}
