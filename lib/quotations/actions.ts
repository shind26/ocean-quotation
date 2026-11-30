'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from './server';
import { editorSchema, type EditorValues } from './schema';
import { calculateQuotation } from '../quotation-math';
import { today } from '../format';
import type { SaveResult } from './action-types';

export async function saveQuotation(input: EditorValues, id?: string, updatedAt?: string): Promise<SaveResult> {
  const { client } = await requireUser();
  const parsed = editorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: 'Dữ liệu chưa hợp lệ. Vui lòng kiểm tra lại các trường.' };
  if (id && (!z.string().uuid().safeParse(id).success || !updatedAt || !z.string().datetime({ offset: true }).safeParse(updatedAt).success)) {
    return { ok: false, message: 'Phiên bản báo giá không hợp lệ. Hãy tải lại trang.' };
  }
  const values = parsed.data;
  if (values.public_enabled && values.valid_until < today()) return { ok: false, message: 'Không thể chia sẻ báo giá đã hết hạn.' };
  try {
    calculateQuotation(values.items, { shipment: values.shipment_type === 'FCL'
      ? { shipment_type: 'FCL', container_qty: values.container_qty } : { shipment_type: 'LCL', volume_cbm: values.volume_cbm },
    exchange_rate: values.exchange_rate, show_vat_included: values.show_vat_included });
  } catch { return { ok: false, message: 'Số liệu vượt giới hạn hoặc độ chính xác hỗ trợ. Hãy kiểm tra giá, số lượng và tỷ giá.' }; }
  const { data, error } = await client.rpc('save_quotation', { p_values: values, p_id: id ?? null, p_expected_updated_at: updatedAt ?? null });
  if (error) return { ok: false, message: error.message.includes('QUOTE_CONFLICT')
    ? 'Báo giá đã được sửa ở phiên khác. Hãy tải lại trang trước khi lưu.'
    : 'Chưa lưu được báo giá. Kiểm tra kết nối và migration save_quotation trên Supabase.' };
  const result = z.object({ id: z.string().uuid(), updated_at: z.string() }).safeParse(data);
  if (!result.success) return { ok: false, message: 'Phản hồi lưu chưa hợp lệ. Hãy tải lại trang để kiểm tra.' };
  revalidatePath('/quotes'); revalidatePath(`/quotes/${result.data.id}/edit`);
  return { ok: true, id: result.data.id, updatedAt: result.data.updated_at };
}
