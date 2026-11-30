'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { today } from '@/lib/format';
import { emailErrorMessage } from '@/lib/email/errors';
export interface ScheduleSummary { mode:'RATE_UPDATE'|'AUTO_FOLLOW_UP'; cadence:'WEEKLY'|'MONTHLY'|null; enabled:boolean; recipients:string[]; rate_period_start:string|null }
export default function EmailControls({ quotationId, dirty, demo, email, schedules = [] }: {
  quotationId?:string; dirty:boolean; demo:boolean; email:string; schedules?:ScheduleSummary[];
}) {
  const router = useRouter();
  const [busy,setBusy] = useState(false); const [message,setMessage] = useState(''); const [error,setError] = useState(false);
  const [mode,setMode] = useState<'RATE_UPDATE'|'AUTO_FOLLOW_UP'>('RATE_UPDATE');
  const existing = schedules.find(schedule => schedule.mode === mode);
  const [cadence,setCadence] = useState<'WEEKLY'|'MONTHLY'>(existing?.cadence ?? 'WEEKLY');
  const [recipients,setRecipients] = useState(existing?.recipients.join(', ') ?? email);
  const [period,setPeriod] = useState(existing?.rate_period_start ?? today());
  const [enabled,setEnabled] = useState(existing?.enabled ?? false);
  const disabled = !quotationId || dirty || demo || busy;
  async function request(url:string, body:unknown) {
    setBusy(true); setMessage(''); setError(false);
    try {
      const response = await fetch(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) { setError(true); setMessage(data.state === 'review' ? 'Lần gửi trước cần kiểm tra trong sổ giao nhận trước khi thử lại.' : data.state === 'quota' ? 'Đã đạt giới hạn gửi email trong ngày.' : data.state === 'busy' ? 'Lượt gửi trước đang xử lý hoặc đang chờ thử lại sau 15 phút. Không cần bấm gửi liên tục.' : data.state === 'skipped' ? 'Báo giá hoặc lịch đã thay đổi trong lúc chuẩn bị email. Tải lại và kiểm tra trước khi gửi.' : emailErrorMessage(data.error)); return; }
      setMessage(url.endsWith('/send') ? data.state === 'already_sent' ? 'Bản báo giá này đã được gửi trước đó; không gửi trùng.' : 'Resend đã tiếp nhận email kèm PDF.' : 'Đã lưu lịch email.');
      router.refresh();
    } catch { setError(true);setMessage('Không kết nối được máy chủ. Vui lòng thử lại.'); }
    finally {setBusy(false);}
  }
  function changeMode(next:typeof mode) {
    const schedule = schedules.find(item=>item.mode===next); setMode(next);
    setEnabled(schedule?.enabled ?? false); setCadence(schedule?.cadence ?? 'WEEKLY');
    setRecipients(schedule?.recipients.join(', ') ?? email); setPeriod(schedule?.rate_period_start ?? today());
  }
  return <section className="panel email-panel"><div className="section-title"><div><span><Mail size={17}/></span><h2>Email & lịch gửi</h2></div><p>Email chỉ sử dụng nội dung đã lưu, kèm bản PDF dành cho khách.</p></div><div className="email-panel-content">
    <div className="email-send-row"><div><strong>Gửi ngay cho khách</strong><p>{email || 'Chưa có email khách hàng'}</p></div><Button type="button" variant="outline" disabled={disabled} onClick={()=>request('/api/quotes/send',{quotation_id:quotationId})}><Mail size={14}/>{busy?'Đang xử lý…':'Gửi email + PDF'}</Button></div>
    <div className="form-grid cols-2 email-schedule-fields">
      <label>Chế độ<select value={mode} disabled={disabled} onChange={event=>changeMode(event.target.value as typeof mode)}><option value="RATE_UPDATE">Cập nhật bảng giá định kỳ</option><option value="AUTO_FOLLOW_UP">Nhắc khách trước hết hạn 2 ngày</option></select></label>
      {mode==='RATE_UPDATE' && <><label>Tần suất<select value={cadence} disabled={disabled} onChange={event=>setCadence(event.target.value as typeof cadence)}><option value="WEEKLY">Hàng tuần</option><option value="MONTHLY">Hàng tháng</option></select></label><label>Ngày bắt đầu kỳ giá<input type="date" value={period} disabled={disabled} onChange={event=>setPeriod(event.target.value)}/></label></>}
      <label className="span-full">Email nhận (tối đa 10, cách nhau bằng dấu phẩy)<input type="text" value={recipients} disabled={disabled} onChange={event=>setRecipients(event.target.value)}/></label>
    </div><div className="email-schedule-actions"><label className="check-label"><input type="checkbox" checked={enabled} disabled={disabled} onChange={event=>setEnabled(event.target.checked)}/>Bật lịch gửi</label><Button type="button" size="sm" disabled={disabled} onClick={()=>request('/api/quotes/email-schedule',{quotation_id:quotationId,mode,cadence:mode==='RATE_UPDATE'?cadence:null,rate_period_start:mode==='RATE_UPDATE'?period:null,enabled,recipients:recipients.split(',').map(value=>value.trim()).filter(Boolean)})}><CalendarClock size={14}/>Lưu lịch</Button></div>
    {(dirty || !quotationId || demo) && <p className="email-hint">Lưu báo giá trước khi gửi email hoặc thiết lập lịch. Chế độ demo không gửi email.</p>}
    <p className="email-hint">Bảng giá kỳ mới cần được duyệt trong kỳ đó. Nếu chưa đủ điều kiện, hệ thống chỉ nhắc Sales.</p>
    {message && <p role={error?'alert':'status'} className={`notice ${error?'notice-error':'notice-success'}`}>{message}</p>}
  </div></section>;
}
