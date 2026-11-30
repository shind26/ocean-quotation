import { z } from 'zod';
import { scaled } from '../money.ts';

// This module is safe for customer bundles: no internal field definitions.
export const groups = ['OCEAN_FREIGHT', 'DESTINATION_LOCAL_CHARGES', 'ORIGIN_EXW_CHARGES'] as const;
export const statuses = ['DRAFT', 'APPROVED', 'SENT', 'ACCEPTED', 'EXPIRED'] as const;
export const units = ['CONT', 'CBM', 'BILL', 'SET', 'TRUCK'] as const;
export const incoterms = ['FOB', 'EXW', 'CIF', 'CFR', 'DDP'] as const;
const decimal = (digits: number, places: number) => z.number().finite().nonnegative().lt(10 ** digits)
  .refine(n => { try { scaled(n, places, digits, 'value'); return true; } catch { return false; } });
export const publicItemSchema = z.object({
  charge_group: z.enum(groups), charge_name: z.string().trim().min(1).max(200), unit: z.enum(units),
  qty: decimal(8, 4).refine(n => n > 0), is_at_cost: z.boolean(),
  selling_unit_price: decimal(12, 4).nullable(), vat_rate: z.union([z.literal(0), z.literal(8), z.literal(10)]),
});
export const publicQuotationSchema = z.object({
  quote_code: z.string(), customer_name: z.string().max(200), sales_person: z.string().max(200),
  shipment_type: z.enum(['FCL', 'LCL']), incoterm: z.enum(incoterms), pol: z.string(), pod: z.string(),
  pickup_address: z.string().nullable(), commodity: z.string(), carrier: z.string(),
  etd: z.string().nullable(), transit_time: z.string().nullable(), valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  container_type: z.string().nullable(), container_qty: z.number().nullable(), dem_det_free_days: z.string().nullable(),
  packages: z.number().nullable(), gross_weight_kg: z.number().nullable(), volume_cbm: z.number().nullable(),
  chargeable_cbm: z.number().nullable(), currency: z.enum(['USD', 'VND']),
  exchange_rate: decimal(12, 6).refine(n => n > 0), show_vat_included: z.boolean(),
  payment_term: z.string(), status: z.enum(statuses), remarks: z.string(), exclusions: z.string(),
  items: z.array(publicItemSchema).max(200),
});
export type PublicQuotation = z.infer<typeof publicQuotationSchema>;
export interface Company { name: string; address: string; email: string }
export const GROUP_LABELS: Record<typeof groups[number], string> = {
  OCEAN_FREIGHT: 'Cước vận tải biển', DESTINATION_LOCAL_CHARGES: 'Phí tại cảng đích', ORIGIN_EXW_CHARGES: 'Phí đầu xuất / EXW',
};
export const STATUS_LABELS: Record<typeof statuses[number], string> = {
  DRAFT: 'Bản nháp', APPROVED: 'Đã duyệt', SENT: 'Đã gửi', ACCEPTED: 'Đã chấp nhận', EXPIRED: 'Hết hạn',
};
