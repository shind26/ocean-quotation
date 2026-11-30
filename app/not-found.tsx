import Link from 'next/link';
import { Anchor } from 'lucide-react';
export default function NotFound() { return <main className="center-page"><Anchor size={36} /><h1>Không tìm thấy báo giá</h1><p>Liên kết không hợp lệ, đã được thu hồi hoặc báo giá đã hết hạn.</p><Link href="/" className="button button-outline">Về trang chính</Link></main>; }
