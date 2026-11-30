'use client';
import { useActionState } from 'react';
import { Anchor, ArrowRight } from 'lucide-react';
import { signIn } from './actions';
export default function LoginForm() {
  const [state, action, pending] = useActionState(signIn, { error: '' });
  return <main className="center-page login-page"><form action={action} className="panel login-card"><span className="brand-icon"><Anchor size={28} /></span><span className="eyebrow">OCEANQUOTE WORKSPACE</span><h1>Chào mừng trở lại</h1><p>Đăng nhập tài khoản Sales / Pricing để quản lý báo giá.</p><label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>{state.error && <p role="alert" className="field-error">{state.error}</p>}<button className="button button-primary" disabled={pending}>{pending ? 'Đang đăng nhập…' : 'Đăng nhập'}<ArrowRight size={16} /></button></form></main>;
}
