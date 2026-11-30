import { scaled, divideRound, safeNumber, cents, dollars, toVnd } from './money.ts';

/** Pure domain logic. All unit prices are USD; currency selects display only.
 * USD amounts round half away from zero to cents, VND to whole dong.
 * Totals sum rounded lines. VAT is charged on rounded selling amounts.
 */
export const CHARGE_GROUPS = [
  'OCEAN_FREIGHT', 'DESTINATION_LOCAL_CHARGES', 'ORIGIN_EXW_CHARGES',
] as const;
export type ChargeGroup = typeof CHARGE_GROUPS[number];
export type ChargeUnit = 'CONT' | 'CBM' | 'BILL' | 'SET' | 'TRUCK';
export type VatRate = 0 | 8 | 10;
export type Shipment =
  | { shipment_type: 'FCL'; container_qty: number }
  | { shipment_type: 'LCL'; volume_cbm: number };
export interface QuotationItemInput {
  id?: string;
  charge_group: ChargeGroup;
  charge_name: string;
  unit: ChargeUnit;
  qty?: number;
  is_at_cost?: boolean;
  buying_unit_price: number;
  selling_unit_price: number;
  vat_rate?: VatRate;
}
export interface Guardrail {
  code: 'MISSING_BUYING_PRICE' | 'NEGATIVE_PROFIT' | 'LOW_MARGIN';
  severity: 'yellow' | 'red';
  message: string;
}
export interface ItemCalculation {
  qty: number;
  vat_rate: VatRate;
  buying_amount: number;
  selling_amount: number;
  vat_amount_usd: number;
  total_usd: number;
  total_vnd: number;
  profit_usd: number;
  margin_pct: number;
  display_amount_usd: number;
  display_amount_vnd: number;
  label: 'AT COST' | null;
  warnings: Guardrail[];
}
export interface CalculationOptions {
  shipment: Shipment;
  /** VND per USD, required even when displaying USD. */
  exchange_rate: number;
  show_vat_included: boolean;
}

export function getChargeableCbm(volume_cbm: number): number {
  scaled(volume_cbm, 4, 8, 'volume_cbm');
  return Math.max(1, volume_cbm);
}
export function getDefaultQuantity(unit: ChargeUnit, shipment: Shipment): number {
  if (shipment.shipment_type === 'FCL') {
    if (!Number.isSafeInteger(shipment.container_qty) || shipment.container_qty <= 0) {
      throw new RangeError('container_qty must be a positive integer');
    }
  } else if (shipment.shipment_type === 'LCL') getChargeableCbm(shipment.volume_cbm);
  else throw new TypeError('Unsupported shipment_type');
  switch (unit) {
    case 'CONT':
      if (shipment.shipment_type !== 'FCL') throw new TypeError('CONT requires FCL');
      return shipment.container_qty;
    case 'CBM':
      if (shipment.shipment_type !== 'LCL') throw new TypeError('CBM requires LCL');
      return getChargeableCbm(shipment.volume_cbm);
    case 'BILL': case 'SET': case 'TRUCK': return 1;
    default: throw new TypeError('Unsupported unit');
  }
}
export function getDefaultVatRate(group: ChargeGroup): VatRate {
  switch (group) {
    case 'DESTINATION_LOCAL_CHARGES': return 8;
    case 'OCEAN_FREIGHT': case 'ORIGIN_EXW_CHARGES': return 0;
    default: throw new TypeError('Unsupported charge group');
  }
}

export function calculateItem(item: QuotationItemInput, options: CalculationOptions): ItemCalculation {
  const defaultQty = getDefaultQuantity(item.unit, options.shipment);
  const qty = item.qty ?? defaultQty;
  const quantity = scaled(qty, 4, 8, 'qty');
  if (quantity === 0n) throw new RangeError('qty must be positive');
  const buyingPrice = scaled(item.buying_unit_price, 4, 12, 'buying_unit_price');
  const sellingPrice = scaled(item.selling_unit_price, 4, 12, 'selling_unit_price');
  const rate = scaled(options.exchange_rate, 6, 12, 'exchange_rate');
  if (rate === 0n) throw new RangeError('exchange_rate must be positive');
  const vat_rate = item.vat_rate ?? getDefaultVatRate(item.charge_group);
  getDefaultVatRate(item.charge_group); // Also validate group when VAT is explicit.
  if (![0, 8, 10].includes(vat_rate)) throw new RangeError('VAT must be 0, 8 or 10');
  const buying = item.is_at_cost ? 0n : divideRound(quantity * buyingPrice, 1_000_000n);
  const selling = item.is_at_cost ? 0n : divideRound(quantity * sellingPrice, 1_000_000n);
  const vat = divideRound(selling * BigInt(vat_rate), 100n);
  const total = selling + vat;
  const profit = selling - buying;
  const margin = selling > 0n ? Number(profit) / Number(selling) * 100 : 0;
  const display = options.show_vat_included ? total : selling;
  const warnings: Guardrail[] = [];
  const name = item.charge_name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!item.is_at_cost) {
    if (buyingPrice === 0n && /\b(cfs|thc|pick[\s-]*up|pickup|customs)\b/.test(name)) {
      warnings.push({ code: 'MISSING_BUYING_PRICE', severity: 'yellow', message: 'Kiểm tra giá vốn cho phí trả đại lý.' });
    }
    if (profit < 0n) warnings.push({ code: 'NEGATIVE_PROFIT', severity: 'red', message: 'Giá bán thấp hơn giá vốn.' });
    else if (margin < 10) warnings.push({ code: 'LOW_MARGIN', severity: 'red', message: 'Biên lợi nhuận dưới 10%.' });
  }
  return {
    qty, vat_rate, buying_amount: dollars(buying), selling_amount: dollars(selling),
    vat_amount_usd: dollars(vat), total_usd: dollars(total), total_vnd: toVnd(total, rate),
    profit_usd: dollars(profit), margin_pct: margin,
    display_amount_usd: dollars(display), display_amount_vnd: toVnd(display, rate),
    label: item.is_at_cost ? 'AT COST' : null, warnings,
  };
}

function summarize(lines: ItemCalculation[]) {
  const sum = (key: 'buying_amount' | 'selling_amount' | 'vat_amount_usd' | 'total_usd') =>
    lines.reduce((value, line) => value + cents(line[key]), 0n);
  const buying = sum('buying_amount');
  const selling = sum('selling_amount');
  const profit = selling - buying;
  return {
    buying_amount: dollars(buying), selling_amount: dollars(selling),
    vat_amount_usd: dollars(sum('vat_amount_usd')), total_usd: dollars(sum('total_usd')),
    total_vnd: safeNumber(lines.reduce((value, line) => value + BigInt(line.total_vnd), 0n)),
    profit_usd: dollars(profit), margin_pct: selling > 0n ? Number(profit) / Number(selling) * 100 : 0,
    display_amount_usd: dollars(lines.reduce((value, line) => value + cents(line.display_amount_usd), 0n)),
    display_amount_vnd: safeNumber(lines.reduce((value, line) => value + BigInt(line.display_amount_vnd), 0n)),
  };
}

export function calculateQuotation(items: QuotationItemInput[], options: CalculationOptions) {
  // Validate shared inputs even for an empty quotation.
  getDefaultQuantity('BILL', options.shipment);
  if (scaled(options.exchange_rate, 6, 12, 'exchange_rate') === 0n) throw new RangeError('exchange_rate must be positive');
  const lines = items.map(item => ({ ...item, ...calculateItem(item, options) }));
  const totals = summarize(lines);
  const groups = CHARGE_GROUPS.map(charge_group => {
    const groupTotals = summarize(lines.filter(line => line.charge_group === charge_group));
    return { charge_group, ...groupTotals, revenue_share_pct: totals.selling_amount > 0
      ? groupTotals.selling_amount / totals.selling_amount * 100 : 0 };
  });
  // Internal output contains prices and warnings. Never send it to public clients.
  return { lines, totals, groups };
}
