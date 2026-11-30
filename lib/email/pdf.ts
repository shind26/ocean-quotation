import React from 'react';
import { Document, Page, View, Text, Font, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import path from 'node:path';
import { publicQuotationSchema, GROUP_LABELS, groups, type PublicQuotation, type Company } from '../quotations/public-schema.ts';
import { calculateCustomerQuotation } from '../quotations/customer-math.ts';
import { dateLabel, number, usd, vnd } from '../format.ts';

let fontsRegistered = false;
function registerFonts() {
  if (fontsRegistered) return;
  Font.register({ family: 'NotoSans', fonts: [
    { src: path.join(process.cwd(), 'public/fonts/NotoSans-Regular.ttf'), fontWeight: 400 },
    { src: path.join(process.cwd(), 'public/fonts/NotoSans-Bold.ttf'), fontWeight: 700 },
  ] });
  Font.registerHyphenationCallback(word => [word]);
  fontsRegistered = true;
}
const styles = StyleSheet.create({
  page: { padding: 34, paddingBottom: 44, fontFamily: 'NotoSans', fontSize: 9, color: '#243c31', lineHeight: 1.5 },
  header: { borderBottomWidth: 2, borderBottomColor: '#176c5b', paddingBottom: 12, marginBottom: 16 },
  brand: { fontSize: 20, fontWeight: 700, color: '#176c5b' }, title: { fontSize: 14, fontWeight: 700, marginTop: 8 },
  muted: { color: '#738878', fontSize: 8 }, route: { padding: 12, backgroundColor: '#eff5f1', marginVertical: 12, fontWeight: 700 },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#e5ece7', paddingVertical: 7 },
  head: { backgroundColor: '#eff5f1', fontSize: 7, fontWeight: 700 },
  cellName: { width: '27%', paddingHorizontal: 4 }, cell: { width: '12%', paddingHorizontal: 3, textAlign: 'right', fontSize: 7 },
  cellWide: { width: '16%', paddingHorizontal: 3, textAlign: 'right', fontSize: 7 },
  group: { fontWeight: 700, marginTop: 14, marginBottom: 5 }, totals: { marginTop: 16, padding: 12, backgroundColor: '#eff5f1' },
  total: { fontSize: 15, fontWeight: 700, color: '#176c5b', marginTop: 5 },
  notes: { marginTop: 16, fontSize: 8 }, footer: { position: 'absolute', bottom: 20, left: 34, right: 34, textAlign: 'right', fontSize: 7, color: '#849588' },
});
const h = React.createElement;
/** Only a sanitized public DTO reaches this renderer. No browser or internal query. */
export async function renderQuotationPdf(input: PublicQuotation, company: Company): Promise<Buffer> {
  registerFonts();
  const quote = publicQuotationSchema.parse(input);
  const { lines, totals } = calculateCustomerQuotation(quote);
  const tableRows = groups.flatMap(group => {
    const matches = lines.filter(line => line.charge_group === group);
    if (!matches.length) return [];
    return [h(Text, { key: `${group}-title`, style: styles.group, minPresenceAhead: 50 }, GROUP_LABELS[group]),
      h(View, { key: `${group}-head`, style: [styles.row, styles.head], wrap: false },
        h(Text, { style: styles.cellName }, 'Khoản phí'), h(Text, { style: styles.cell }, 'Giá USD'),
        h(Text, { style: styles.cell }, 'ĐVT / SL'), h(Text, { style: styles.cell }, 'VAT'),
        h(Text, { style: styles.cellWide }, 'Tiền USD'), h(Text, { style: styles.cellWide }, 'Tiền VND')),
      ...matches.map((line, index) => h(View, { key: `${group}-${index}`, style: styles.row, wrap: false },
        h(Text, { style: styles.cellName }, line.charge_name),
        h(Text, { style: styles.cell }, line.is_at_cost ? 'AT COST' : usd(line.selling_unit_price!)),
        h(Text, { style: styles.cell }, `${line.unit} / ${number(line.qty)}`), h(Text, { style: styles.cell }, `${line.vat_rate}%`),
        h(Text, { style: styles.cellWide }, line.is_at_cost ? 'AT COST' : usd(line.display_amount_usd)),
        h(Text, { style: styles.cellWide }, line.is_at_cost ? 'AT COST' : vnd(line.display_amount_vnd)))),
    ];
  });
  const document = h(Document, { title: `Báo giá ${quote.quote_code}`, author: company.name,
    creationDate: new Date(`${quote.valid_until}T00:00:00Z`), modificationDate: new Date(`${quote.valid_until}T00:00:00Z`) },
    h(Page, { size: 'A4', style: styles.page },
      h(View, { style: styles.header }, h(Text, { style: styles.brand }, company.name),
        h(Text, { style: styles.muted }, [company.address, company.email].filter(Boolean).join(' · ')),
        h(Text, { style: styles.title }, `BÁO GIÁ VẬN TẢI BIỂN · ${quote.quote_code}`)),
      h(Text, null, `Kính gửi: ${quote.customer_name}`), h(Text, { style: styles.muted }, `Hiệu lực đến: ${dateLabel(quote.valid_until)} · ${quote.shipment_type} / ${quote.incoterm}`),
      h(Text, { style: styles.route }, `${quote.pol} → ${quote.pod}`),
      h(Text, null, `Hãng tàu: ${quote.carrier || '—'} · ETD: ${dateLabel(quote.etd)} · Transit: ${quote.transit_time || '—'}`),
      h(Text, null, quote.shipment_type === 'FCL' ? `${quote.container_qty} × ${quote.container_type} · DEM/DET: ${quote.dem_det_free_days || '—'}`
        : `${quote.packages} kiện · ${number(quote.gross_weight_kg ?? 0)} kg · ${number(quote.chargeable_cbm ?? 1)} CBM tính phí`),
      ...(quote.incoterm === 'EXW' ? [h(Text, { key: 'pickup' }, `Lấy hàng: ${quote.pickup_address}`)] : []),
      h(Text, { style: styles.muted }, `1 USD = ${vnd(quote.exchange_rate)} · Thành tiền ${quote.show_vat_included ? 'đã' : 'chưa'} gồm VAT · Giá đơn vị chưa VAT`),
      ...tableRows,
      h(View, { style: styles.totals, wrap: false }, h(Text, null, `Cộng trước VAT: ${usd(totals.selling_amount)} · VAT: ${usd(totals.vat_amount_usd)}`),
        h(Text, { style: styles.total }, `Tổng thanh toán: ${quote.currency === 'VND' ? vnd(totals.total_vnd) : usd(totals.total_usd)}`),
        h(Text, { style: styles.muted }, quote.currency === 'VND' ? usd(totals.total_usd) : vnd(totals.total_vnd)),
        h(Text, { style: styles.muted }, 'AT COST: thanh toán theo thực tế, chưa cộng vào tổng tiền.')),
      h(View, { style: styles.notes }, h(Text, { style: { fontWeight: 700 } }, 'Thanh toán'), h(Text, null, quote.payment_term || 'Theo thỏa thuận.'),
        h(Text, { style: { fontWeight: 700, marginTop: 8 } }, 'Ghi chú'), h(Text, null, quote.remarks || '—'),
        h(Text, { style: { fontWeight: 700, marginTop: 8 } }, 'Loại trừ'), h(Text, null, quote.exclusions || '—'),
        h(Text, { style: { marginTop: 10 } }, `Người phụ trách: ${quote.sales_person}`)),
      h(Text, { fixed: true, style: styles.footer, render: ({ pageNumber, totalPages }) => `${quote.quote_code} · ${pageNumber}/${totalPages}` }),
    ));
  return renderToBuffer(document);
}
