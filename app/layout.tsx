import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'OceanQuote · Báo giá vận tải biển', description: 'Quản lý báo giá FCL và LCL', robots: { index: false, follow: false } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="vi"><body>{children}</body></html>;
}
