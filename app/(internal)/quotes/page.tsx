import Link from 'next/link';
import { Anchor, ArrowRight, Plus } from 'lucide-react';
import { requireUser } from '@/lib/quotations/server';
import { STATUS_LABELS, type EditorValues } from '@/lib/quotations/schema';
import { dateLabel } from '@/lib/format';
import { signOut } from '@/app/login/actions';
export default async function Quotes() {
  const { client, user } = await requireUser();
  const { data, error } = await client.from('quotations').select('id, quote_code, customer_name, pol, pod, shipment_type, status, valid_until').eq('owner_id', user.id).order('created_at', { ascending: false }).limit(100);
  if (error) throw new Error('Unable to load quotations');
  return <main className="list-page"><header><Link className="brand" href="/"><span className="brand-icon"><Anchor size={22} /></span><strong>OceanQuote</strong></Link><form action={signOut}><button className="button button-ghost">Đăng xuất</button></form></header>
    <div className="list-heading"><div><span className="eyebrow">PRICING WORKSPACE</span><h1>Báo giá của bạn</h1><p>100 báo giá gần nhất · {user.email}</p></div><Link className="button button-primary" href="/quotes/new"><Plus size={16} />Tạo báo giá</Link></div>
    <div className="panel table-scroll"><table className="list-table"><thead><tr><th>Báo giá / Khách hàng</th><th>Tuyến vận chuyển</th><th>Loại hàng</th><th>Hiệu lực</th><th>Trạng thái</th><th /></tr></thead><tbody>{data?.map(q => <tr key={q.id}><td><Link href={`/quotes/${q.id}/edit`}><strong>{q.quote_code}</strong><small>{q.customer_name}</small></Link></td><td>{q.pol} → {q.pod}</td><td>{q.shipment_type}</td><td>{dateLabel(q.valid_until)}</td><td><span className={`status-pill status-${q.status.toLowerCase()}`}>{STATUS_LABELS[q.status as EditorValues['status']]}</span></td><td><Link aria-label={`Sửa ${q.quote_code}`} href={`/quotes/${q.id}/edit`}><ArrowRight size={16} /></Link></td></tr>)}</tbody></table>{!data?.length && <p className="empty-list">Chưa có báo giá. Tạo báo giá đầu tiên để bắt đầu.</p>}</div>
  </main>;
}
