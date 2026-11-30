'use client';
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main className="center-page"><h1>Chưa thể tải dữ liệu</h1><p>Vui lòng thử lại hoặc liên hệ người phụ trách báo giá.</p><button className="button button-primary" onClick={reset}>Thử lại</button></main>;
}
