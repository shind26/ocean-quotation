import { cents, divideRound, dollars, safeNumber, scaled, toVnd } from '../money.ts';
import { publicQuotationSchema } from './public-schema.ts';
import type { PublicQuotation } from './public-schema.ts';

/** Selling-only calculation. This module never accepts or reads internal prices. */
export function calculateCustomerQuotation(input: PublicQuotation) {
  const quote = publicQuotationSchema.parse(input);
  const rate = scaled(quote.exchange_rate, 6, 12, 'exchange_rate');
  const lines = quote.items.map(item => {
    if (!item.is_at_cost && item.selling_unit_price === null) throw new TypeError('Missing selling price');
    const amount = item.is_at_cost ? 0n : divideRound(
      scaled(item.qty, 4, 8, 'qty') * scaled(item.selling_unit_price!, 4, 12, 'selling_unit_price'), 1_000_000n);
    const vat = divideRound(amount * BigInt(item.vat_rate), 100n);
    const total = amount + vat;
    const display = quote.show_vat_included ? total : amount;
    return { ...item, selling_amount: dollars(amount), vat_amount_usd: dollars(vat),
      total_usd: dollars(total), total_vnd: toVnd(total, rate),
      display_amount_usd: dollars(display), display_amount_vnd: toVnd(display, rate) };
  });
  const sumUsd = (key: 'selling_amount' | 'vat_amount_usd' | 'total_usd') =>
    dollars(lines.reduce((sum, line) => sum + cents(line[key]), 0n));
  return { lines, totals: { selling_amount: sumUsd('selling_amount'), vat_amount_usd: sumUsd('vat_amount_usd'),
    total_usd: sumUsd('total_usd'), total_vnd: safeNumber(lines.reduce((sum, line) => sum + BigInt(line.total_vnd), 0n)) } };
}
