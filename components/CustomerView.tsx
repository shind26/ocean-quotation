'use client';

import { useRef, useState } from 'react';
import { useReactToPrint } from 'react-to-print';
import { Anchor, ArrowDownToLine, ArrowRight, Check, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { calculateCustomerQuotation } from '@/lib/quotations/customer-math';
import { GROUP_LABELS, groups, publicQuotationSchema, type PublicQuotation, type Company } from '@/lib/quotations/public-schema';
import { dateLabel, number, usd, vnd } from '@/lib/format';

export const PRINT_STYLES = `
  @page { size: A4 portrait; margin: 12mm; }
  @media print {
    html, body { background: #fff !important; margin: 0 !important; font-size: 10pt; }
    .quote-document { width: 100% !important; max-width: none !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; border-radius: 0 !important; }
    .quote-document, .quote-document * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .customer-group { overflow: visible !important; }
    .customer-table { width: 100%; min-width: 0 !important; table-layout: fixed; font-size: 8pt; }
    .customer-table th, .customer-table td { padding: 8px 5px !important; white-space: normal !important; overflow-wrap: anywhere; }
    .customer-table th:first-child { width: 26%; }
    .document-header { padding-bottom: 14px !important; }
    .document-intro { margin-top: 18px !important; }
    .route-card { margin: 16px 0 14px !important; padding: 14px 18px !important; }
    .shipment-details { gap: 9px 24px !important; margin-bottom: 18px !important; }
    .customer-group { margin-bottom: 14px !important; }
    .document-totals { padding-bottom: 16px !important; }
    .document-notes { padding: 16px 0 !important; }
    .document-signature { padding-top: 12px !important; }
    thead { display: table-header-group; }
    tr, .document-totals, .document-signature { break-inside: avoid; }
    .customer-group h3 { break-after: avoid; }
    .document-notes { break-inside: auto; }
    .no-print { display: none !important; }
    a { color: inherit; text-decoration: none; }
  }
`;

/** Props must be an allowlisted DTO. Never pass an internal query result here. */
export default function CustomerView({ quotation, company, preview = false, demo = false }: {
  quotation: PublicQuotation; company: Company; preview?: boolean; demo?: boolean;
}) {
  const documentRef = useRef<HTMLElement>(null);
  const [printError, setPrintError] = useState('');
  const quote = publicQuotationSchema.parse(quotation);
  const { lines, totals } = calculateCustomerQuotation(quote);
  const print = useReactToPrint({
    contentRef: documentRef, documentTitle: `${quote.quote_code}-Quotation`, pageStyle: PRINT_STYLES,
    onBeforePrint: async () => { setPrintError(''); },
    onPrintError: () => setPrintError('Không mở được hộp thoại in. Hãy dùng trình duyệt máy tính và cho phép in.'),
  });
  return <div className="customer-view">
    <div className="customer-toolbar no-print">
      <div><span className="eyebrow">OCEAN FREIGHT QUOTATION</span><p>{preview ? 'Xem trước bản dành cho khách hàng' : 'Báo giá dành cho bạn'}{demo && ' · Dữ liệu minh họa'}</p></div>
      <Button type="button" onClick={() => print()}><ArrowDownToLine size={16} /> Export PDF</Button>
    </div>
    <p className="print-hint no-print">Chọn “Lưu dưới dạng PDF / Save as PDF” trong hộp thoại in. Khổ A4, bỏ đầu trang và chân trang của trình duyệt.</p>
    {printError && <p role="alert" className="notice notice-error">{printError}</p>}
    <article ref={documentRef} className="quote-document" aria-label="Báo giá khách hàng">
      <header className="document-header">
        <div className="company-lockup"><span className="brand-icon"><Anchor size={24} /></span><div><strong>{company.name}</strong><span>OCEAN FREIGHT SOLUTIONS</span></div></div>
        <div className="document-code"><span>BÁO GIÁ VẬN TẢI BIỂN</span><strong>{quote.quote_code}</strong><small>Hiệu lực đến {dateLabel(quote.valid_until)}</small></div>
      </header>
      {(company.address || company.email) && <p className="company-contact">{[company.address, company.email].filter(Boolean).join(' · ')}</p>}
      <section className="document-intro"><div><span className="eyebrow">KÍNH GỬI</span><h1>{quote.customer_name}</h1><p>Cảm ơn Quý khách đã quan tâm. Chúng tôi trân trọng gửi báo giá cho lô hàng dưới đây.</p></div><span className="shipment-badge">{quote.shipment_type} · {quote.incoterm}</span></section>
      <section className="route-card" aria-label="Tuyến vận chuyển"><div><span>CẢNG ĐI / POL</span><strong>{quote.pol}</strong></div><ArrowRight size={22} /><div><span>CẢNG ĐẾN / POD</span><strong>{quote.pod}</strong></div></section>
      <dl className="shipment-details">
        <Detail label="Hãng tàu" value={quote.carrier} /><Detail label="Hàng hóa" value={quote.commodity} />
        <Detail label="ETD dự kiến" value={dateLabel(quote.etd)} /><Detail label="Thời gian vận chuyển" value={quote.transit_time} />
        {quote.shipment_type === 'FCL' ? <><Detail label="Quy cách" value={`${quote.container_qty} × ${quote.container_type}`} /><Detail label="DEM / DET" value={quote.dem_det_free_days} /></> : <><Detail label="Số kiện / Trọng lượng" value={`${quote.packages} kiện · ${number(quote.gross_weight_kg ?? 0)} kg`} /><Detail label="Thể tích tính phí" value={`${number(quote.chargeable_cbm ?? 1)} CBM (thực tế ${number(quote.volume_cbm ?? 0)} CBM)`} /></>}
        {quote.incoterm === 'EXW' && <Detail label="Địa chỉ lấy hàng" value={quote.pickup_address} />}
        <Detail label="Thanh toán" value={quote.payment_term} /><Detail label="Tỷ giá quy đổi" value={`1 USD = ${vnd(quote.exchange_rate)}`} />
      </dl>
      <div className="pricing-caption"><span>CHI TIẾT BÁO GIÁ</span><span>{quote.show_vat_included ? 'Thành tiền đã gồm VAT' : 'Thành tiền chưa gồm VAT'} · Giá đơn vị chưa VAT</span></div>
      {groups.map((group, index) => {
        const groupLines = lines.filter(line => line.charge_group === group);
        if (!groupLines.length) return null;
        return <section key={group} className="customer-group"><h3><span>{String(index + 1).padStart(2, '0')}</span>{GROUP_LABELS[group]}</h3>
          <table className="customer-table"><thead><tr><th>Khoản phí</th><th>Giá USD</th><th>ĐVT</th><th>SL</th><th>VAT</th><th>Tiền USD</th><th>Tiền VND</th></tr></thead>
            <tbody>{groupLines.map((line, i) => <tr key={`${group}-${i}`}><td>{line.charge_name}</td>
              <td>{line.is_at_cost ? 'AT COST' : usd(line.selling_unit_price!)}</td><td>{line.unit}</td><td>{number(line.qty)}</td><td>{line.vat_rate}%</td>
              <td>{line.is_at_cost ? 'AT COST' : usd(line.display_amount_usd)}</td><td>{line.is_at_cost ? 'AT COST' : vnd(line.display_amount_vnd)}</td></tr>)}</tbody>
          </table></section>;
      })}
      <section className="document-totals"><div className="totals-note"><Check size={16} /><p>Các khoản “AT COST” thanh toán theo thực tế, chưa được cộng vào tổng báo giá.</p></div><dl>
        <div><dt>Cộng trước VAT</dt><dd>{usd(totals.selling_amount)}</dd></div><div><dt>Thuế VAT</dt><dd>{usd(totals.vat_amount_usd)}</dd></div>
        <div className="grand-total"><dt>Tổng thanh toán</dt><dd>{quote.currency === 'VND' ? vnd(totals.total_vnd) : usd(totals.total_usd)}</dd></div>
        <div className="total-secondary"><dt>{quote.currency === 'VND' ? 'Tương đương USD' : 'Tương đương VND'}</dt><dd>{quote.currency === 'VND' ? usd(totals.total_usd) : vnd(totals.total_vnd)}</dd></div>
      </dl></section>
      <section className="document-notes"><div><h3>Ghi chú</h3><p>{quote.remarks || 'Theo thỏa thuận khi xác nhận đặt chỗ.'}</p></div><div><h3>Điều khoản loại trừ</h3><p>{quote.exclusions || 'Các dịch vụ ngoài danh sách phí được báo giá riêng.'}</p></div></section>
      <footer className="document-signature"><div><span>NGƯỜI PHỤ TRÁCH</span><strong>{quote.sales_person}</strong></div><p>Rất mong được đồng hành cùng Quý khách.</p></footer>
    </article>
    <p className="customer-footer no-print"><ShieldCheck size={14} /> Báo giá có hiệu lực theo thời hạn và điều khoản nêu trên.</p>
  </div>;
}
function Detail({ label, value }: { label: string; value: string | null }) {
  return <div><dt>{label}</dt><dd>{value || '—'}</dd></div>;
}
