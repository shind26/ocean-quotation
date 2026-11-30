import { z } from 'zod';
import { scaled } from '../money.ts';

import { groups, statuses, units, incoterms, publicQuotationSchema, type PublicQuotation } from './public-schema.ts';
export * from './public-schema.ts';
const decimal = (digits: number, places: number) => z.number().finite().nonnegative().lt(10 ** digits)
  .refine(n => { try { scaled(n, places, digits, 'value'); return true; } catch { return false; } }, `Tối đa ${places} chữ số thập phân`);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Chọn ngày hợp lệ')
  .refine(s => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s, 'Ngày không hợp lệ');
export const itemSchema = z.object({
  charge_group: z.enum(groups), charge_name: z.string().trim().min(1, 'Nhập tên phí').max(200),
  unit: z.enum(units), qty: decimal(8, 4).refine(n => n > 0, 'Số lượng phải lớn hơn 0'), is_at_cost: z.boolean(),
  buying_unit_price: decimal(12, 4), selling_unit_price: decimal(12, 4),
  vat_rate: z.union([z.literal(0), z.literal(8), z.literal(10)]),
});
const headerSchema = z.object({
  customer_name: z.string().trim().min(1, 'Nhập tên khách hàng').max(200),
  customer_email: z.string().trim().email('Email không hợp lệ'),
  sales_person: z.string().trim().min(1, 'Nhập người phụ trách').max(200),
  shipment_type: z.enum(['FCL', 'LCL']), incoterm: z.enum(incoterms),
  pol: z.string().trim().min(1, 'Nhập cảng đi').max(200), pod: z.string().trim().min(1, 'Nhập cảng đến').max(200),
  pickup_address: z.string().max(1000), commodity: z.string().max(500), carrier: z.string().max(200),
  etd: z.union([date, z.literal('')]), transit_time: z.string().max(200), valid_until: date,
  container_type: z.string().max(50), container_qty: z.number().int().min(1).max(99999999),
  dem_det_free_days: z.string().max(200), packages: z.number().int().min(1).max(2147483647),
  gross_weight_kg: decimal(10, 4), volume_cbm: decimal(8, 4),
  currency: z.enum(['USD', 'VND']), exchange_rate: decimal(12, 6).refine(n => n > 0, 'Tỷ giá phải lớn hơn 0'),
  show_vat_included: z.boolean(), payment_term: z.string().max(1000),
  status: z.enum(statuses), public_enabled: z.boolean(),
  remarks: z.string().max(10000), exclusions: z.string().max(10000),
});
export const editorSchema = headerSchema.extend({ items: z.array(itemSchema).min(1, 'Thêm ít nhất một dòng phí').max(200) })
  .superRefine((quote, ctx) => {
    if (quote.incoterm === 'EXW' && !quote.pickup_address.trim()) ctx.addIssue({ code: 'custom', path: ['pickup_address'], message: 'EXW cần địa chỉ lấy hàng' });
    if (quote.shipment_type === 'FCL' && !quote.container_type.trim()) ctx.addIssue({ code: 'custom', path: ['container_type'], message: 'Chọn loại container' });
    quote.items.forEach((item, index) => {
      if ((item.unit === 'CONT' && quote.shipment_type !== 'FCL') || (item.unit === 'CBM' && quote.shipment_type !== 'LCL')) {
        ctx.addIssue({ code: 'custom', path: ['items', index, 'unit'], message: 'Đơn vị không phù hợp loại lô hàng' });
      }
    });
    if (quote.public_enabled && !['APPROVED', 'SENT', 'ACCEPTED'].includes(quote.status)) {
      ctx.addIssue({ code: 'custom', path: ['public_enabled'], message: 'Cần duyệt báo giá trước khi chia sẻ' });
    }
  });
export type EditorValues = z.infer<typeof editorSchema>;

/** Safe preview projection. Never spread the internal object into a public prop. */
export function toPublicQuotation(values: EditorValues, quote_code: string): PublicQuotation {
  return publicQuotationSchema.parse({ ...values, quote_code,
    chargeable_cbm: values.shipment_type === 'LCL' ? Math.max(1, values.volume_cbm) : null,
    items: values.items.map(({ charge_group, charge_name, unit, qty, is_at_cost, selling_unit_price, vat_rate }) =>
      ({ charge_group, charge_name, unit, qty, is_at_cost, selling_unit_price: is_at_cost ? null : selling_unit_price, vat_rate })),
  });
}
