import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateItem, calculateQuotation, getChargeableCbm, getDefaultQuantity, getDefaultVatRate } from '../lib/quotation-math.ts';
import type { CalculationOptions, QuotationItemInput } from '../lib/quotation-math.ts';

const options: CalculationOptions = {
  shipment: { shipment_type: 'FCL', container_qty: 2 },
  exchange_rate: 25000, show_vat_included: false,
};
const item: QuotationItemInput = {
  charge_group: 'OCEAN_FREIGHT', charge_name: 'Ocean freight', unit: 'CONT',
  buying_unit_price: 80, selling_unit_price: 100,
};
test('FCL quantity, revenue, cost and margin follow the prompt', () => {
  const result = calculateItem(item, options);
  assert.equal(result.qty, 2);
  assert.equal(result.buying_amount, 160);
  assert.equal(result.selling_amount, 200);
  assert.equal(result.profit_usd, 40);
  assert.equal(result.margin_pct, 20);
  assert.equal(result.total_vnd, 5_000_000);
});
test('LCL applies minimum 1 CBM, not weight-based W/M', () => {
  assert.equal(getChargeableCbm(0), 1);
  assert.equal(getChargeableCbm(0.4), 1);
  assert.equal(getChargeableCbm(2.3456), 2.3456);
  assert.equal(calculateItem({ ...item, unit: 'CBM' }, {
    ...options, shipment: { shipment_type: 'LCL', volume_cbm: 0.4 },
  }).selling_amount, 100);
});
test('fixed units default to 1 and explicit quantity overrides remain possible', () => {
  for (const unit of ['BILL', 'SET', 'TRUCK'] as const) assert.equal(getDefaultQuantity(unit, options.shipment), 1);
  assert.equal(calculateItem({ ...item, qty: 3 }, options).selling_amount, 300);
});
test('VAT defaults by group, explicit zero is respected', () => {
  assert.equal(getDefaultVatRate('DESTINATION_LOCAL_CHARGES'), 8);
  assert.equal(getDefaultVatRate('ORIGIN_EXW_CHARGES'), 0);
  const local = { ...item, charge_group: 'DESTINATION_LOCAL_CHARGES' as const };
  assert.equal(calculateItem(local, options).vat_amount_usd, 16);
  assert.equal(calculateItem({ ...local, vat_rate: 0 }, options).vat_amount_usd, 0);
  assert.equal(calculateItem({ ...local, vat_rate: 10 }, options).total_usd, 220);
});
test('VAT toggle changes presentation while keeping payable total and profit', () => {
  const local = { ...item, vat_rate: 8 as const };
  const excluded = calculateItem(local, options);
  const included = calculateItem(local, { ...options, show_vat_included: true });
  assert.equal(excluded.display_amount_usd, 200);
  assert.equal(included.display_amount_usd, 216);
  assert.equal(included.display_amount_vnd, 5_400_000);
  assert.equal(excluded.total_usd, included.total_usd);
  assert.equal(excluded.profit_usd, included.profit_usd);
});
test('AT COST contributes zero amounts and produces no profit warnings', () => {
  const result = calculateItem({ ...item, charge_name: 'THC', buying_unit_price: 0, is_at_cost: true }, options);
  for (const key of ['buying_amount', 'selling_amount', 'vat_amount_usd', 'total_usd', 'total_vnd', 'profit_usd', 'margin_pct'] as const) {
    assert.equal(result[key], 0);
  }
  assert.equal(result.label, 'AT COST');
  assert.deepEqual(result.warnings, []);
});
test('agent costs with zero buying price warn yellow', () => {
  for (const charge_name of ['CFS fee', 'THC', 'Pick up', 'Pick-up', 'Pickup', 'Customs clearance']) {
    assert.ok(calculateItem({ ...item, charge_name, buying_unit_price: 0 }, options)
      .warnings.some(w => w.code === 'MISSING_BUYING_PRICE' && w.severity === 'yellow'));
  }
});
test('negative and low margins warn red; exactly 10% passes', () => {
  assert.equal(calculateItem({ ...item, buying_unit_price: 110 }, options).warnings[0].code, 'NEGATIVE_PROFIT');
  assert.equal(calculateItem({ ...item, buying_unit_price: 91 }, options).warnings[0].code, 'LOW_MARGIN');
  assert.deepEqual(calculateItem({ ...item, buying_unit_price: 90 }, options).warnings, []);
  const zeroSelling = calculateItem({ ...item, selling_unit_price: 0 }, options);
  assert.equal(zeroSelling.margin_pct, 0);
  assert.equal(zeroSelling.warnings[0].code, 'NEGATIVE_PROFIT');
});
test('decimal rounding handles half cents and binary floating point traps', () => {
  const result = calculateItem({ ...item, qty: 1, buying_unit_price: 0.1, selling_unit_price: 1.005 }, options);
  assert.equal(result.selling_amount, 1.01);
  assert.equal(result.profit_usd, 0.91);
  assert.equal(calculateItem({ ...item, qty: 3, selling_unit_price: 0.1 }, options).selling_amount, 0.3);
  assert.equal(calculateItem({ ...item, qty: 1, selling_unit_price: 1.005, vat_rate: 8 }, options).total_usd, 1.09);
});
test('exchange rate is supplied per quotation and supports six decimals', () => {
  assert.equal(calculateItem(item, { ...options, exchange_rate: 26000 }).total_vnd, 5_200_000);
  assert.equal(calculateItem({ ...item, qty: 1, selling_unit_price: 1 }, { ...options, exchange_rate: 25000.5 }).total_vnd, 25001);
});
test('totals and group shares aggregate rounded lines; margin is weighted', () => {
  const result = calculateQuotation([
    item, { ...item, charge_group: 'DESTINATION_LOCAL_CHARGES', qty: 1, buying_unit_price: 40, selling_unit_price: 50 },
    { ...item, is_at_cost: true },
  ], options);
  assert.equal(result.totals.selling_amount, 250);
  assert.equal(result.totals.buying_amount, 200);
  assert.equal(result.totals.profit_usd, 50);
  assert.equal(result.totals.margin_pct, 20);
  assert.equal(result.totals.vat_amount_usd, 4);
  assert.equal(result.totals.total_usd, 254);
  assert.equal(result.totals.total_vnd, 6_350_000);
  assert.deepEqual(result.groups.map(g => g.revenue_share_pct), [80, 20, 0]);
});
test('empty quotations return zero totals without NaN', () => {
  const result = calculateQuotation([], options);
  for (const value of Object.values(result.totals)) assert.equal(value, 0);
});
test('invalid amounts, precision, quantities, rates and units are rejected', () => {
  for (const price of [-1, NaN, Infinity, 0.00001, 1e12]) {
    assert.throws(() => calculateItem({ ...item, selling_unit_price: price }, options), RangeError);
  }
  assert.throws(() => calculateItem({ ...item, qty: 0 }, options));
  assert.throws(() => calculateItem({ ...item, vat_rate: 5 as never }, options));
  assert.throws(() => calculateItem({ ...item, unit: 'CBM' }, options));
  assert.throws(() => calculateItem(item, { ...options, shipment: { shipment_type: 'FCL', container_qty: 1.5 } }));
  assert.throws(() => calculateQuotation([], { ...options, exchange_rate: 0 }));
  assert.throws(() => getChargeableCbm(-1));
  assert.throws(() => calculateItem({ ...item, qty: 99999999, selling_unit_price: 999999999999 }, options), RangeError);
});
