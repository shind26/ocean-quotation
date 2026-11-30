import type { EditorValues } from './schema.ts';
import { today } from '../format.ts';
export function emptyQuotation(): EditorValues {
  return {
    customer_name: '', customer_email: '', sales_person: '', shipment_type: 'FCL', incoterm: 'FOB',
    pol: '', pod: '', pickup_address: '', commodity: '', carrier: '', etd: '', transit_time: '', valid_until: today(),
    container_type: "40'HC", container_qty: 1, dem_det_free_days: '', packages: 1, gross_weight_kg: 0, volume_cbm: 1,
    currency: 'USD', exchange_rate: 0, show_vat_included: false, payment_term: '', status: 'DRAFT',
    public_enabled: false, remarks: '', exclusions: '',
    items: [{ charge_group: 'OCEAN_FREIGHT', charge_name: 'Ocean freight', unit: 'CONT', qty: 1,
      is_at_cost: false, buying_unit_price: 0, selling_unit_price: 0, vat_rate: 0 }],
  };
}
