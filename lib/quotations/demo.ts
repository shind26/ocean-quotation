import { emptyQuotation } from './defaults.ts';
import { toPublicQuotation } from './schema.ts';
export function demoQuotation() {
  const future = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  return { ...emptyQuotation(), customer_name: 'Công ty TNHH An Phát', customer_email: 'purchasing@example.com',
    sales_person: 'Nguyễn Minh Anh', exchange_rate: 25000, pol: 'Shanghai, China', pod: 'Cát Lái, Việt Nam', carrier: 'Yang Ming',
    commodity: 'Hàng tiêu dùng / General cargo', container_qty: 2, etd: future, valid_until: future,
    transit_time: '5–7 ngày', dem_det_free_days: '14 DEM + 7 DET', payment_term: 'Thanh toán trước khi nhận D/O',
    remarks: 'Giá phụ thuộc tình trạng chỗ và vỏ container tại thời điểm đặt chỗ.\nLịch tàu dự kiến có thể thay đổi theo thông báo của hãng tàu.',
    exclusions: 'Chưa bao gồm thuế nhập khẩu, VAT hàng nhập khẩu, kiểm hóa, lưu kho và lưu container ngoài thời gian miễn phí.',
    items: [
      { charge_group: 'OCEAN_FREIGHT' as const, charge_name: 'Ocean freight', unit: 'CONT' as const, qty: 2, is_at_cost: false, buying_unit_price: 330, selling_unit_price: 420, vat_rate: 0 as const },
      { charge_group: 'DESTINATION_LOCAL_CHARGES' as const, charge_name: 'THC', unit: 'CONT' as const, qty: 2, is_at_cost: false, buying_unit_price: 110, selling_unit_price: 125, vat_rate: 8 as const },
      { charge_group: 'DESTINATION_LOCAL_CHARGES' as const, charge_name: 'D/O & Documentation', unit: 'BILL' as const, qty: 1, is_at_cost: false, buying_unit_price: 30, selling_unit_price: 45, vat_rate: 8 as const },
      { charge_group: 'DESTINATION_LOCAL_CHARGES' as const, charge_name: 'Cleaning fee', unit: 'CONT' as const, qty: 2, is_at_cost: true, buying_unit_price: 0, selling_unit_price: 0, vat_rate: 8 as const },
    ],
  };
}
// Called only in server pages. The internal fixture never enters the public client bundle.
export function demoCustomerQuotation() { return toPublicQuotation(demoQuotation(), 'DEMO-2026-001'); }
