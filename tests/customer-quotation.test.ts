import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoQuotation } from '../lib/quotations/demo.ts';
import { editorSchema, publicQuotationSchema, toPublicQuotation } from '../lib/quotations/schema.ts';
import { calculateQuotation } from '../lib/quotation-math.ts';
import { calculateCustomerQuotation } from '../lib/quotations/customer-math.ts';

test('public projection recursively strips cost, margin and private customer data', () => {
  const internal = { ...demoQuotation(), owner_id: 'secret', profit_usd: 100,
    items: demoQuotation().items.map(item => ({ ...item, margin_pct: 33, profit_usd: 55 })) };
  const dto = toPublicQuotation(internal, 'TEST-01');
  const wire = JSON.stringify(dto);
  for (const key of ['buying_', 'profit_', 'margin_', 'owner_id', 'customer_email', 'public_token']) assert.ok(!wire.includes(key), key);
  assert.equal(dto.items.find(item => item.is_at_cost)?.selling_unit_price, null);
});
test('public boundary strips unexpected fields returned by a changed RPC', () => {
  const dto = toPublicQuotation(demoQuotation(), 'TEST-01');
  const parsed = publicQuotationSchema.parse({ ...dto, buying_amount: 123,
    items: dto.items.map(item => ({ ...item, buying_unit_price: 900 })) });
  assert.ok(!JSON.stringify(parsed).includes('buying_'));
});
test('customer totals match internal rounding for FCL and LCL, all VAT rates and toggles', () => {
  for (const shipment_type of ['FCL', 'LCL'] as const) for (const show_vat_included of [true, false]) {
    const values = { ...demoQuotation(), shipment_type, show_vat_included, volume_cbm: 0.4,
      items: demoQuotation().items.map(item => ({ ...item, unit: item.unit === 'CONT' && shipment_type === 'LCL' ? 'CBM' as const : item.unit, selling_unit_price: 1.005 })) };
    const internal = calculateQuotation(values.items, { shipment: shipment_type === 'FCL'
      ? { shipment_type, container_qty: values.container_qty } : { shipment_type, volume_cbm: values.volume_cbm },
      exchange_rate: values.exchange_rate, show_vat_included });
    const customer = calculateCustomerQuotation(toPublicQuotation(values, 'TEST-01'));
    for (const key of ['selling_amount', 'vat_amount_usd', 'total_usd', 'total_vnd'] as const) assert.equal(customer.totals[key], internal.totals[key]);
    customer.lines.forEach((line, i) => assert.equal(line.display_amount_usd, internal.lines[i].display_amount_usd));
    assert.ok(!JSON.stringify(customer).match(/buying_|profit_|margin_/));
  }
});
test('editor validation requires EXW pickup, valid dates, compatible units and approval to publish', () => {
  const values = demoQuotation();
  assert.equal(editorSchema.safeParse(values).success, true);
  for (const patch of [
    { incoterm: 'EXW', pickup_address: '' }, { valid_until: '2026-02-30' },
    { public_enabled: true, status: 'DRAFT' }, { shipment_type: 'LCL' },
    { items: [] }, { exchange_rate: 0 },
  ]) assert.equal(editorSchema.safeParse({ ...values, ...patch }).success, false, JSON.stringify(patch));
});
test('customer calculations reject missing selling prices on chargeable items', () => {
  const dto = toPublicQuotation(demoQuotation(), 'TEST-01');
  dto.items[0].selling_unit_price = null;
  assert.throws(() => calculateCustomerQuotation(dto), /Missing selling price/);
});
