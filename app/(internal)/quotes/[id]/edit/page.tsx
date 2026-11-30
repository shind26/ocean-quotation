import { notFound } from 'next/navigation';
import QuotationEditor from '@/components/QuotationEditor';
import { editorSchema } from '@/lib/quotations/schema';
import { emptyQuotation } from '@/lib/quotations/defaults';
import { companyIdentity, isUuid, requireUser } from '@/lib/quotations/server';
import { saveQuotation } from '@/lib/quotations/actions';
export default async function EditQuote({ params }: { params: Promise<{ id: string }> }) {
  const { client, user } = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { data, error } = await client.from('quotations').select('*, quotation_items(*)').eq('id', id).eq('owner_id', user.id).single();
  if (error?.code === 'PGRST116' || (!data && !error)) notFound();
  if (error) throw new Error('Unable to load internal quotation');
  const defaults = emptyQuotation();
  const values = editorSchema.parse({ ...data,
    pickup_address: data.pickup_address ?? '', etd: data.etd ?? '', transit_time: data.transit_time ?? '',
    container_type: data.container_type ?? defaults.container_type, container_qty: data.container_qty ?? 1,
    dem_det_free_days: data.dem_det_free_days ?? '', packages: data.packages ?? 1,
    gross_weight_kg: data.gross_weight_kg ?? 0, volume_cbm: data.volume_cbm ?? 1,
    items: data.quotation_items.sort((a: { position: number }, b: { position: number }) => a.position - b.position),
  });
  const { data: schedules } = await client.from('email_schedules').select('mode,cadence,enabled,recipients,rate_period_start').eq('quotation_id',id).eq('owner_id',user.id);
  return <QuotationEditor key={id} initialValues={values} company={companyIdentity()} quotationId={id} quoteCode={data.quote_code} updatedAt={data.updated_at} publicToken={data.public_token} onSave={saveQuotation} emailSchedules={schedules ?? []} />;
}
