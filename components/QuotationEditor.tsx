'use client';

import { useEffect, useRef, useState } from 'react';
import { FormProvider, useFieldArray, useForm, useFormContext, type FieldPath } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Anchor, ArrowLeft, ArrowRight, Check, ChevronRight, CircleHelp, Copy, Eye, FileText, Layers, Plus, Save, Ship, Trash2, TriangleAlert, X } from 'lucide-react';
import CustomerView from '@/components/CustomerView';
import EmailControls, { type ScheduleSummary } from '@/components/quotations/EmailControls';
import { Button } from '@/components/ui/button';
import { calculateQuotation, getDefaultQuantity, getDefaultVatRate, type ChargeUnit } from '@/lib/quotation-math';
import { editorSchema, GROUP_LABELS, groups, incoterms, STATUS_LABELS, statuses, toPublicQuotation, units, type Company, type EditorValues, type PublicQuotation } from '@/lib/quotations/schema';
import { usd, vnd } from '@/lib/format';
import type { SaveResult } from '@/lib/quotations/action-types';

interface Props {
  initialValues: EditorValues; company: Company; quotationId?: string;
  quoteCode?: string; updatedAt?: string; publicToken?: string; demo?: boolean;
  onSave?: (values: EditorValues, id?: string, updatedAt?: string) => Promise<SaveResult>;
  emailSchedules?: ScheduleSummary[];
}

export default function QuotationEditor({ initialValues, company, quotationId, quoteCode = 'Báo giá mới', updatedAt, publicToken, demo = false, onSave, emailSchedules }: Props) {
  const router = useRouter();
  const form = useForm<EditorValues>({ resolver: zodResolver(editorSchema), defaultValues: initialValues, mode: 'onBlur' });
  const { register, control, watch, getValues, setValue, handleSubmit, reset, formState } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const values = watch();
  const [preview, setPreview] = useState<PublicQuotation | null>(null);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(updatedAt);
  const [recordId, setRecordId] = useState(quotationId);
  const [savedStatus, setSavedStatus] = useState(initialValues.status);
  const [savedPublic, setSavedPublic] = useState(initialValues.public_enabled);
  const [hydrated, setHydrated] = useState(false);
  const closePreview = useRef<HTMLButtonElement>(null);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const shipment = values.shipment_type === 'FCL'
    ? { shipment_type: 'FCL' as const, container_qty: values.container_qty }
    : { shipment_type: 'LCL' as const, volume_cbm: values.volume_cbm };
  const previousShipment = useRef({ type: initialValues.shipment_type, qty: initialValues.container_qty, cbm: initialValues.volume_cbm });
  const previousServerRevision = useRef(updatedAt);

  // Prevent early typing into SSR inputs before RHF has registered their values.
  useEffect(() => { setHydrated(true); }, []);
  useEffect(() => {
    // Sending an email changes the persisted status/revision. Refresh a clean form
    // without overwriting unsaved edits if another operation updated the record.
    if (updatedAt === previousServerRevision.current) return;
    previousServerRevision.current = updatedAt;
    if (updatedAt && updatedAt !== revision && !formState.isDirty && !saving) {
      reset(initialValues); setRevision(updatedAt);
      setSavedStatus(initialValues.status); setSavedPublic(initialValues.public_enabled);
    }
  }, [updatedAt, revision, initialValues, formState.isDirty, saving, reset]);

  useEffect(() => {
    const old = previousShipment.current;
    if (old.type === values.shipment_type && old.qty === values.container_qty && old.cbm === values.volume_cbm) return;
    previousShipment.current = { type: values.shipment_type, qty: values.container_qty, cbm: values.volume_cbm };
    const currentShipment = values.shipment_type === 'FCL'
      ? { shipment_type: 'FCL' as const, container_qty: values.container_qty }
      : { shipment_type: 'LCL' as const, volume_cbm: values.volume_cbm };
    getValues('items').forEach((item, i) => {
      if (item.unit !== 'CONT' && item.unit !== 'CBM') return;
      const unit = values.shipment_type === 'FCL' ? 'CONT' : 'CBM';
      setValue(`items.${i}.unit`, unit, { shouldDirty: true });
      try { setValue(`items.${i}.qty`, getDefaultQuantity(unit, currentShipment), { shouldDirty: true }); } catch { /* Invalid transient numeric input is shown by form validation. */ }
    });
  }, [values.shipment_type, values.container_qty, values.volume_cbm, getValues, setValue]);

  useEffect(() => {
    if (!preview) return;
    closePreview.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreview(null);
      if (event.key === 'Tab') {
        const nodes = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] a[href]'));
        const first = nodes[0]; const last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKey); previewTrigger.current?.focus(); };
  }, [preview]);

  const calculation = (() => {
    try { return { result: calculateQuotation(values.items, { shipment, exchange_rate: values.exchange_rate, show_vat_included: values.show_vat_included }), error: '' }; }
    catch { return { result: null, error: 'Kiểm tra số lượng, giá và tỷ giá. Các giá trị phải là số hợp lệ, không âm.' }; }
  })();
  const result = calculation.result;
  const warnings = result?.lines.flatMap(line => line.warnings.map(w => ({ ...w, charge: line.charge_name }))) ?? [];
  const onInvalid = () => { setFailed(true); setNotice('Vui lòng kiểm tra các trường được đánh dấu trước khi tiếp tục.'); };

  async function save(data: EditorValues) {
    if (!onSave || demo) return;
    setSaving(true); setNotice(''); setFailed(false);
    try {
      const response = await onSave(data, recordId, revision);
      if (!response.ok) { setFailed(true); setNotice(response.message); return; }
      setRecordId(response.id); setRevision(response.updatedAt); setSavedStatus(data.status); setSavedPublic(data.public_enabled);
      reset(data); setNotice('Đã lưu báo giá.');
      if (!quotationId) router.replace(`/quotes/${response.id}/edit`);
      router.refresh();
    } catch { setFailed(true); setNotice('Chưa lưu được báo giá. Hãy thử lại.'); }
    finally { setSaving(false); }
  }
  async function copyLink() {
    if (!publicToken) return;
    try { await navigator.clipboard.writeText(`${window.location.origin}/q/${publicToken}`); setFailed(false); setNotice('Đã sao chép liên kết dành cho khách hàng.'); }
    catch { setFailed(true); setNotice('Không sao chép được. Hãy mở bản khách rồi sao chép địa chỉ trang.'); }
  }

  return <FormProvider {...form}><div className="workspace">
    <aside className="sidebar"><Link href="/" className="brand"><span className="brand-icon"><Anchor size={22} /></span><strong>Ocean<span>Quote</span></strong></Link>
      <div className="workspace-label">KHÔNG GIAN LÀM VIỆC</div><nav><Link href={demo ? '/demo' : '/quotes'} className="nav-item active"><FileText size={17} /> Báo giá <span className="nav-dot" /></Link></nav>
      <div className="sidebar-bottom"><span className="avatar">{values.sales_person?.trim().charAt(0) || 'S'}</span><div><strong>{values.sales_person || 'Sales / Pricing'}</strong><span>Không gian nội bộ</span></div></div>
    </aside>
    <div className="workspace-main"><header className="topbar"><div className="breadcrumb">Báo giá <ChevronRight size={14} /><span>{quoteCode}</span></div><span className="internal-tag"><span /> INTERNAL VIEW</span></header>
      <form onSubmit={handleSubmit(save, onInvalid)} noValidate>
        <fieldset className="editor-fieldset" disabled={!hydrated || saving} aria-label="Nội dung báo giá">
        <div className="editor-heading"><div><Link href={demo ? '/' : '/quotes'} className="back-link"><ArrowLeft size={14} /> Danh sách báo giá</Link><div className="title-row"><h1>{quoteCode}</h1><span className={`status-pill status-${values.status?.toLowerCase()}`}>{STATUS_LABELS[values.status]}</span></div><p>Tạo báo giá rõ ràng. Nắm chắc hiệu quả từng lô hàng.</p></div>
          <div className="heading-actions"><Button ref={previewTrigger} type="button" variant="outline" onClick={handleSubmit(data => { if (result) setPreview(toPublicQuotation(data, quoteCode)); }, onInvalid)} disabled={!result}><Eye size={16} /> Xem bản khách / PDF</Button>
            <Button type="submit" disabled={saving || demo || !result || !onSave}><Save size={16} />{saving ? 'Đang lưu…' : 'Lưu báo giá'}</Button></div>
        </div>
        {demo && <div className="notice demo-notice"><CircleHelp size={17} /><span>Chế độ demo · Bạn có thể sửa số liệu, xem bản khách và xuất PDF. Dữ liệu chưa được lưu lên hệ thống.</span><button type="button" onClick={() => { reset(initialValues); setNotice('Đã khôi phục dữ liệu demo.'); setFailed(false); }}>Khôi phục</button></div>}
        {notice && <div role={failed ? 'alert' : 'status'} className={`notice ${failed ? 'notice-error' : 'notice-success'}`}>{failed ? <TriangleAlert size={17} /> : <Check size={17} />}{notice}</div>}
        {calculation.error && <div role="alert" className="notice notice-error">{calculation.error}</div>}
        <div className="editor-grid"><div className="editor-content">
          <section className="panel"><SectionTitle icon={<Ship size={17} />} title="Thông tin lô hàng" description="Thông tin sẽ xuất hiện trên bản báo giá gửi khách." />
            <div className="form-grid cols-3"><FormField name="customer_name" label="Khách hàng" required /><FormField name="customer_email" label="Email khách hàng" type="email" required /><FormField name="sales_person" label="Sales phụ trách" required />
              <FormField name="shipment_type" label="Loại lô hàng" select><option value="FCL">FCL · Nguyên container</option><option value="LCL">LCL · Hàng lẻ</option></FormField>
              <FormField name="incoterm" label="Incoterm" select>{incoterms.map(v => <option key={v}>{v}</option>)}</FormField><FormField name="carrier" label="Hãng tàu" placeholder="VD: Yang Ming" />
              <FormField name="pol" label="Cảng đi · POL" required /><FormField name="pod" label="Cảng đến · POD" required /><FormField name="commodity" label="Hàng hóa" />
              <FormField name="etd" label="ETD dự kiến" type="date" /><FormField name="transit_time" label="Thời gian vận chuyển" placeholder="VD: 5–7 ngày" /><FormField name="valid_until" label="Hiệu lực đến" type="date" required />
              {values.incoterm === 'EXW' && <div className="span-full"><FormField name="pickup_address" label="Địa chỉ lấy hàng EXW" required /></div>}
            </div>
            <div className="cargo-strip">{values.shipment_type === 'FCL' ? <><FormField name="container_type" label="Loại container" select>{["20'DC", "40'DC", "40'HC", "20'RF", "40'RF"].map(v => <option key={v}>{v}</option>)}</FormField><FormField name="container_qty" label="Số container" numeric type="number" min={1} step={1} /><FormField name="dem_det_free_days" label="DEM / DET miễn phí" placeholder="14 DEM + 7 DET" /></> : <><FormField name="packages" label="Số kiện" numeric type="number" min={1} step={1} /><FormField name="gross_weight_kg" label="Trọng lượng (kg)" numeric type="number" /><FormField name="volume_cbm" label="Thể tích (CBM)" numeric type="number" /><div className="chargeable"><span>THỂ TÍCH TÍNH PHÍ</span><strong>{Math.max(1, values.volume_cbm || 0)} <small>CBM</small></strong><span>Tối thiểu 1 CBM</span></div></>}</div>
          </section>
          <section className="panel"><SectionTitle icon={<Layers size={17} />} title="Chi tiết phí" description="Giá nhập bằng USD. Giá vốn và lợi nhuận chỉ dùng trong nội bộ." />
            <div className="pricing-controls"><FormField name="exchange_rate" label="Tỷ giá · VND / USD" numeric type="number" min={0.000001} step="0.000001" /><FormField name="currency" label="Tiền tệ hiển thị" select><option value="USD">USD</option><option value="VND">VND</option></FormField><label className="check-label"><input type="checkbox" {...register('show_vat_included')} /><span>Hiển thị thành tiền gồm VAT</span></label></div>
            {groups.map((group, groupIndex) => <div className="editor-charge-group" key={group}><div className="charge-group-heading"><h3><span>{String(groupIndex + 1).padStart(2, '0')}</span>{GROUP_LABELS[group]}</h3><Button type="button" variant="ghost" size="sm" onClick={() => append({ charge_group: group, charge_name: '', unit: group === 'OCEAN_FREIGHT' ? (values.shipment_type === 'FCL' ? 'CONT' : 'CBM') : 'BILL', qty: group === 'OCEAN_FREIGHT' ? getDefaultQuantity(values.shipment_type === 'FCL' ? 'CONT' : 'CBM', shipment) : 1, is_at_cost: false, buying_unit_price: 0, selling_unit_price: 0, vat_rate: getDefaultVatRate(group) })}><Plus size={14} />Thêm phí</Button></div>
              <div className="table-scroll"><table className="editor-table"><thead><tr><th>Khoản phí</th><th>ĐVT</th><th>SL</th><th>Giá mua $</th><th>Giá bán $</th><th>VAT</th><th>{values.show_vat_included ? 'Tiền + VAT $' : 'Thành tiền $'}</th><th>Lãi $ / Margin</th><th>AT COST</th><th><span className="sr-only">Xóa</span></th></tr></thead><tbody>
                {fields.map((field, index) => {
                  if (values.items[index]?.charge_group !== group) return null;
                  const line = result?.lines[index]; const atCost = values.items[index]?.is_at_cost;
                  return <tr key={field.id} className={line?.warnings.some(w => w.severity === 'red') ? 'row-danger' : line?.warnings.length ? 'row-warning' : ''}>
                    <td><FormField name={`items.${index}.charge_name`} label={`Tên phí dòng ${index + 1}`} hideLabel placeholder="Tên khoản phí" />{line?.warnings.map(w => <span key={w.code} className={`line-warning ${w.severity}`} title={w.message}><TriangleAlert size={11} />{w.message}</span>)}</td>
                    <td><select aria-label={`Đơn vị dòng ${index + 1}`} {...register(`items.${index}.unit`, { onChange: event => {
                      try { setValue(`items.${index}.qty`, getDefaultQuantity(event.target.value as ChargeUnit, shipment), { shouldDirty: true }); } catch { /* Form reports invalid shipment. */ }
                    } })}>{units.filter(unit => unit !== (values.shipment_type === 'FCL' ? 'CBM' : 'CONT')).map(unit => <option key={unit}>{unit}</option>)}</select></td>
                    <td><FormField name={`items.${index}.qty`} label={`Số lượng dòng ${index + 1}`} hideLabel numeric type="number" min={0.0001} /></td>
                    <td><FormField name={`items.${index}.buying_unit_price`} label={`Giá mua dòng ${index + 1}`} hideLabel numeric type="number" readOnly={atCost} /></td>
                    <td><FormField name={`items.${index}.selling_unit_price`} label={`Giá bán dòng ${index + 1}`} hideLabel numeric type="number" readOnly={atCost} /></td>
                    <td><select aria-label={`VAT dòng ${index + 1}`} {...register(`items.${index}.vat_rate`, { valueAsNumber: true })}>{[0, 8, 10].map(v => <option key={v} value={v}>{v}%</option>)}</select></td>
                    <td className="amount-cell">{atCost ? <span className="at-cost">AT COST</span> : line ? usd(line.display_amount_usd) : '—'}</td>
                    <td className={`profit-cell ${line && line.margin_pct < 10 && !atCost ? 'negative' : ''}`}>{atCost ? '—' : line ? <>{usd(line.profit_usd)}<small>{line.margin_pct.toFixed(1)}%</small></> : '—'}</td>
                    <td className="center-cell"><input type="checkbox" aria-label={`AT COST dòng ${index + 1}`} {...register(`items.${index}.is_at_cost`)} /></td>
                    <td><Button type="button" size="icon" variant="ghost" aria-label={`Xóa dòng ${index + 1}`} onClick={() => remove(index)}><Trash2 size={14} /></Button></td>
                  </tr>;
                })}
                {!values.items.some(item => item.charge_group === group) && <tr><td colSpan={10} className="empty-group">Chưa có khoản phí. Chọn “Thêm phí” để bắt đầu.</td></tr>}
              </tbody></table></div>
            </div>)}
            {formState.errors.items?.root?.message && <p className="field-error">{formState.errors.items.root.message}</p>}
            <p className="table-footnote"><CircleHelp size={13} /> AT COST không cộng vào tổng tiền. Lợi nhuận tính trước VAT.</p>
          </section>
          <section className="panel"><SectionTitle icon={<FileText size={17} />} title="Điều khoản & chia sẻ" description="Kiểm tra điều khoản trước khi duyệt và bật liên kết khách hàng." />
            <div className="form-grid cols-2"><FormField name="payment_term" label="Điều khoản thanh toán" /><FormField name="status" label="Trạng thái" select>{statuses.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</FormField><FormField name="remarks" label="Ghi chú / Remarks" textarea /><FormField name="exclusions" label="Loại trừ / Exclusions" textarea /></div>
            <label className="check-label sharing-toggle"><input type="checkbox" {...register('public_enabled')} /><span>Bật liên kết báo giá dành cho khách hàng</span></label>{formState.errors.public_enabled && <p className="field-error">{formState.errors.public_enabled.message}</p>}
            {publicToken && savedPublic && ['APPROVED', 'SENT', 'ACCEPTED'].includes(savedStatus) && <div className="share-actions"><Button variant="outline" type="button" size="sm" onClick={copyLink}><Copy size={14} />Sao chép link đã lưu</Button><Link href={`/q/${publicToken}`} target="_blank" rel="noreferrer">Mở bản khách <ArrowRight size={13} /></Link></div>}
          </section>
          <EmailControls quotationId={recordId} dirty={formState.isDirty} demo={demo} email={values.customer_email} schedules={emailSchedules}/>
        </div><aside className="summary-column"><section className="panel summary-panel"><div className="summary-heading"><span className="eyebrow">HIỆU QUẢ BÁO GIÁ</span><span className="live-dot">Realtime</span></div><p className="summary-caption">Tổng doanh thu trước VAT</p><strong className="revenue-total" data-testid="revenue">{result ? usd(result.totals.selling_amount) : '—'}</strong><p className="summary-vnd">{result ? vnd(result.totals.total_vnd) : '—'} <span>gồm VAT</span></p>
          <dl className="summary-stats"><div><dt>Tổng giá vốn</dt><dd>{result ? usd(result.totals.buying_amount) : '—'}</dd></div><div><dt>VAT đầu ra</dt><dd>{result ? usd(result.totals.vat_amount_usd) : '—'}</dd></div><div className={`profit-highlight ${result && result.totals.margin_pct < 10 ? 'negative' : ''}`}><dt>Lợi nhuận gộp</dt><dd data-testid="profit">{result ? usd(result.totals.profit_usd) : '—'}</dd></div><div><dt>Biên lợi nhuận</dt><dd>{result ? result.totals.margin_pct.toFixed(1) + '%' : '—'}</dd></div></dl>
          <div className="group-shares"><h3>Tỷ trọng doanh thu</h3>{result?.groups.filter(g => g.selling_amount > 0).map((group, i) => <div key={group.charge_group}><div><span>{GROUP_LABELS[group.charge_group]}</span><strong>{group.revenue_share_pct.toFixed(0)}%</strong></div><div className="share-track"><span className={`share-bar share-${i}`} style={{ width: `${group.revenue_share_pct}%` }} /></div></div>)}</div>
          <div className="summary-security"><Anchor size={15} /><p>Giá vốn và lợi nhuận chỉ xuất hiện trong không gian nội bộ.</p></div>
        </section><section className={`guardrail-panel ${warnings.length ? 'has-warnings' : ''}`}><h3>{warnings.length ? <TriangleAlert size={16} /> : <Check size={16} />}{warnings.length ? `${warnings.length} điểm cần kiểm tra` : 'Số liệu đang ổn'}</h3>{warnings.length ? <ul>{warnings.map((w, i) => <li key={i} className={w.severity}><strong>{w.charge}</strong><span>{w.message}</span></li>)}</ul> : <p>Không có cảnh báo về giá vốn và biên lợi nhuận ở các dòng phí hiện tại.</p>}</section></aside></div>
        <footer className="editor-footer"><span>{formState.isDirty ? 'Có thay đổi chưa lưu' : demo ? 'Dữ liệu minh họa' : 'Nội dung đã đồng bộ với bản mở gần nhất'}</span><span>OceanQuote · Pricing workspace</span></footer>
        </fieldset>
      </form>
    </div>
    {preview && <div className="modal-backdrop"><section className="preview-modal" role="dialog" aria-modal="true" aria-label="Xem trước báo giá khách hàng"><div className="preview-header"><span><Eye size={16} /> Bản khách hàng {formState.isDirty && '· Chưa lưu'}</span><button type="button" ref={closePreview} className="button button-ghost button-icon" aria-label="Đóng xem trước" onClick={() => setPreview(null)}><X size={20} /></button></div><CustomerView quotation={preview} company={company} preview demo={demo} /></section></div>}
  </div></FormProvider>;
}

function SectionTitle({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return <div className="section-title"><div><span>{icon}</span><h2>{title}</h2></div><p>{description}</p></div>;
}
function FormField({ name, label, numeric, select, textarea, hideLabel, required, ...props }: {
  name: FieldPath<EditorValues>; label: string; numeric?: boolean; select?: boolean; textarea?: boolean;
  hideLabel?: boolean; required?: boolean; children?: React.ReactNode;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const { register, getFieldState, formState } = useFormContext<EditorValues>();
  const { error } = getFieldState(name, formState);
  const id = `field-${name.replaceAll('.', '-')}`;
  const binding = register(name, { valueAsNumber: numeric });
  const a11y = { id, 'aria-invalid': !!error, 'aria-describedby': error ? `${id}-error` : undefined, 'aria-required': required };
  return <div className={`form-field ${error ? 'invalid' : ''}`}><label htmlFor={id} className={hideLabel ? 'sr-only' : ''}>{label}{required && <span> *</span>}</label>
    {select ? <select {...binding} {...a11y}>{props.children}</select> : textarea ? <textarea {...binding} {...a11y} rows={4} /> : <input {...props} {...binding} {...a11y} min={props.min ?? (numeric ? 0 : undefined)} step={props.step ?? (numeric ? '0.0001' : undefined)} />}
    {error && <span id={`${id}-error`} className="field-error">{error.message}</span>}
  </div>;
}
