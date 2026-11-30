import { z } from 'zod';
import { publicQuotationSchema, type Company } from '../quotations/public-schema.ts';
import { calculateCustomerQuotation } from '../quotations/customer-math.ts';
import { dateLabel, usd, vnd } from '../format.ts';
const companySchema = z.object({ name: z.string(), address: z.string(), email: z.string() });
export const envelopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['MANUAL','RATE_UPDATE','FOLLOW_UP']), company: companySchema,
    quotation: publicQuotationSchema, quoteUrl: z.string().url(), from: z.string(), recipient: z.string().email() }),
  z.object({ kind: z.literal('INTERNAL_REMINDER'), company: companySchema, quoteCode: z.string(),
    internalUrl: z.string().url(), period: z.string(), reason: z.string(), from: z.string(), recipient: z.string().email() }),
]);
export type EmailEnvelope = z.infer<typeof envelopeSchema>;
export function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]!);
}
function cleanSubject(text: string) { return text.replace(/[\r\n]/g, ' ').slice(0, 180); }
function shell(company: Company, heading: string, body: string, url: string, button: string) {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"></head><body style="margin:0;background:#f3f6f4;font-family:Arial,sans-serif;color:#243c31"><table role="presentation" width="100%"><tr><td style="padding:32px 12px"><table role="presentation" width="600" style="max-width:100%;margin:auto;background:white;border:1px solid #e0e9e3;border-radius:10px"><tr><td style="padding:30px"><p style="color:#176c5b;font-size:22px;font-weight:bold">${escapeHtml(company.name)}</p><h1 style="font-size:22px">${escapeHtml(heading)}</h1>${body}<p style="margin:28px 0"><a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 20px;background:#176c5b;color:white;text-decoration:none;border-radius:6px">${escapeHtml(button)}</a></p><p style="font-size:11px;color:#839388">${escapeHtml(company.address)}<br>${escapeHtml(company.email)}</p></td></tr></table></td></tr></table></body></html>`;
}
export function renderEmail(input: EmailEnvelope) {
  const email = envelopeSchema.parse(input);
  if (email.kind === 'INTERNAL_REMINDER') {
    const subject = cleanSubject(`[Cần duyệt] ${email.quoteCode} · Kỳ ${email.period}`);
    const text = `${email.reason}\nBáo giá: ${email.quoteCode}\nKỳ giá: ${email.period}\nKiểm tra và duyệt tại ${email.internalUrl}\nHệ thống chưa gửi bảng giá này cho khách hàng.`;
    return { subject, text, html: shell(email.company, 'Bảng giá cần được kiểm tra', `<p>${escapeHtml(email.reason)}</p><p>Báo giá <strong>${escapeHtml(email.quoteCode)}</strong> · Kỳ ${escapeHtml(email.period)}</p><p>Hệ thống chưa gửi bảng giá này cho khách hàng.</p>`, email.internalUrl, 'Mở báo giá nội bộ') };
  }
  const quote = email.quotation;
  const totals = calculateCustomerQuotation(quote).totals;
  const heading = email.kind === 'FOLLOW_UP' ? 'Nhắc thời hạn báo giá' : email.kind === 'RATE_UPDATE' ? 'Cập nhật giá vận tải biển' : 'Báo giá vận tải biển';
  const subject = cleanSubject(`${heading} · ${quote.quote_code} · ${quote.pol} → ${quote.pod}`);
  const rows = `<table width="100%" style="border-collapse:collapse;font-size:14px"><tr><td style="padding:10px 0;color:#849486">Tuyến vận chuyển</td><td style="text-align:right">${escapeHtml(quote.pol)} → ${escapeHtml(quote.pod)}</td></tr><tr><td style="padding:10px 0;color:#849486">Loại hàng</td><td style="text-align:right">${quote.shipment_type} · ${quote.incoterm}</td></tr><tr><td style="padding:10px 0;color:#849486">Hiệu lực đến</td><td style="text-align:right">${dateLabel(quote.valid_until)}</td></tr><tr><td style="padding:16px 0;border-top:1px solid #dfe8e2">Tổng gồm VAT</td><td style="text-align:right;font-weight:bold;color:#176c5b;border-top:1px solid #dfe8e2">${escapeHtml(quote.currency === 'VND' ? vnd(totals.total_vnd) : usd(totals.total_usd))}</td></tr></table>`;
  const text = `Kính gửi ${quote.customer_name},\n${heading}: ${quote.quote_code}\n${quote.pol} → ${quote.pod}\nHiệu lực đến ${dateLabel(quote.valid_until)}\nTổng gồm VAT: ${usd(totals.total_usd)} / ${vnd(totals.total_vnd)}\nCác khoản AT COST thanh toán theo thực tế.\nXem báo giá: ${email.quoteUrl}\nNgười phụ trách: ${quote.sales_person}`;
  return { subject, text, html: shell(email.company, heading, `<p>Kính gửi ${escapeHtml(quote.customer_name)},</p><p>Chúng tôi trân trọng gửi thông tin báo giá <strong>${escapeHtml(quote.quote_code)}</strong>.</p>${rows}<p style="font-size:12px;color:#89968d">Các khoản AT COST chưa cộng vào tổng tiền. Chi tiết phí và điều khoản nằm trong báo giá và PDF đính kèm.</p><p>Người phụ trách: ${escapeHtml(quote.sales_person)}</p>`, email.quoteUrl, 'Xem báo giá & điều khoản') };
}
