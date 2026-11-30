# OceanQuote — Báo giá vận tải biển

Ứng dụng Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, button theo mẫu shadcn/ui, Zod và React Hook Form. Đã có schema, logic nghiệp vụ, editor, bản khách, PDF, Resend email và Vercel Cron. Chưa kết nối project Supabase thật hay deploy.

## Chạy thử giao diện

Yêu cầu Node 24 và npm. Chạy `npm.cmd ci`, sau đó `npm.cmd run dev` trên Windows PowerShell (shell khác dùng `npm ci`, `npm run dev`). Mở `http://127.0.0.1:3000/demo` cho editor hoặc `/demo/customer` cho bản khách.

Demo dùng dữ liệu minh họa, cho phép sửa realtime và xuất PDF, nút lưu được tắt rõ ràng. Không cần Supabase để xem demo. Bản khách demo là dữ liệu mẫu; dùng nút **Xem bản khách / PDF** trong editor để xem những thay đổi chưa lưu.

Để lưu thật, sao chép `.env.example` thành `.env.local`, điền `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` và tùy chọn thông tin công ty `COMPANY_NAME`, `COMPANY_ADDRESS`, `COMPANY_EMAIL`. Chạy cả ba migration theo thứ tự trên Supabase. Editor chỉ cần anonymous key + phiên đăng nhập; bộ xử lý email cần thêm service-role key phía server. Tạo tài khoản nội bộ trong Supabase Auth, rồi mở `/login`.

| Route | Chức năng |
| --- | --- |
| `/demo` | Editor minh họa, không lưu |
| `/demo/customer` | Bản khách minh họa độc lập |
| `/login` | Đăng nhập email/mật khẩu Supabase |
| `/quotes` | Danh sách báo giá của người đăng nhập |
| `/quotes/new` | Tạo báo giá, cần nhập tỷ giá thực tế |
| `/quotes/[id]/edit` | Sửa báo giá nội bộ, RLS theo owner |
| `/q/[token]` | Bản khách đọc bằng RPC công khai, không cache |

Editor có đầy đủ thông tin FCL/LCL/EXW, thêm/xóa phí theo nhóm, tự cập nhật quantity khi đổi lô hàng/đơn vị, VAT, AT COST, cảnh báo và tổng lợi nhuận. Form dùng Zod/RHF; số đang nhập chưa hợp lệ sẽ hiện cảnh báo thay vì làm hỏng màn hình.

Lưu qua Server Action và RPC `save_quotation` trong `202611280002_save_quotation.sql`: header và các dòng phí nằm trong cùng transaction, rollback nếu bất kỳ dòng nào sai. Kiểm tra `updated_at` ngăn ghi đè thay đổi từ phiên khác. RLS vẫn có hiệu lực vì RPC dùng `SECURITY INVOKER`. Giá trị tính lại ở server trước khi lưu; không nhận tổng tiền từ browser. Khi đổi shipment, những trường thuộc loại hàng kia được lưu thành `null` đúng constraint.

Để chia sẻ, đặt trạng thái **Đã duyệt**, bật liên kết khách và lưu. Sau khi lưu, editor có nút sao chép liên kết và mở bản khách. Khi sửa báo giá đang được chia sẻ, lần lưu tiếp theo cập nhật nội dung công khai; người phụ trách cần kiểm tra trạng thái và công tắc chia sẻ trước khi lưu. Quy trình phân quyền người duyệt riêng chưa nằm trong mô hình owner hiện tại.

**Export PDF** trên trang khách dùng `react-to-print`: mở hộp thoại in, chọn **Save as PDF / Lưu dưới dạng PDF**, khổ A4 và bỏ headers/footers trình duyệt. Chỉ tài liệu khách được đưa vào iframe in; không in editor hay giá vốn. Bảng lặp tiêu đề trên trang mới, tránh cắt dòng và hỗ trợ tiếng Việt bằng font hệ thống. PDF đính kèm email được tạo riêng phía server bằng `@react-pdf/renderer`, dùng cùng DTO và phép tính giá bán. Font Noto Sans được nhúng từ `public/fonts`, kèm giấy phép OFL; không tải font khi gửi email. Trình duyệt trong ứng dụng điện thoại có thể không hỗ trợ in; dùng Edge/Chrome/Safari đầy đủ.

## Cấu trúc

```text
app/
  (internal)/quotes/          # Danh sách, tạo mới, editor đã đăng nhập
  q/[token]/                  # Server Component chỉ đọc RPC công khai
  demo/                       # Editor và bản khách minh họa
  login/                      # Đăng nhập / đăng xuất
  api/cron/send-quotes/        # Cron có CRON_SECRET
  api/quotes/                 # Gửi ngay / lưu lịch, yêu cầu đăng nhập và origin đúng
  api/public/quotes/[token]/   # JSON công khai, DTO theo allowlist
components/
  QuotationEditor.tsx          # Form, bảng phí, summary và preview nội bộ
  CustomerView.tsx             # Bản khách và nút Export PDF
  ui/button.tsx               # Button theo mẫu shadcn/ui
lib/
  quotation-math.ts            # Đã triển khai, hàm thuần, không có I/O
  money.ts                    # Phép toán decimal dùng chung
  supabase/server.ts          # Auth client và public client riêng biệt
  quotations/                 # Schema, customer-math, actions, demo, defaults
  email/                      # Templates, PDF, delivery ledger adapter, scheduler
types/                        # Dự kiến: Supabase generated types
supabase/
  migrations/202611280001_initial_schema.sql
  migrations/202611280002_save_quotation.sql
  migrations/202611280003_email_delivery.sql
  tests/security.sql          # Kiểm tra SQL trong transaction, tự rollback
tests/quotation-math.test.ts
tests/customer-quotation.test.ts
tests/e2e/quotation.spec.ts
```

Các thư mục đánh dấu “Dự kiến” chỉ giữ chỗ bằng `.gitkeep`.

## SQL Supabase

Chạy toàn bộ `supabase/migrations/202611280001_initial_schema.sql` một lần trên project Supabase mới qua SQL Editor (role `postgres`), hoặc dùng Supabase CLI migrations khi đã liên kết project. Script dùng `auth.users`, `auth.uid()` và các role có sẵn của Supabase; không dùng trực tiếp trên PostgreSQL trống.

- `quotations`: FCL/LCL, EXW bắt buộc pickup, tỷ giá, VAT display, token UUID và công tắc chia sẻ mặc định tắt. Mã `QT-YYYY-NNNN` dùng bộ đếm theo năm, tăng nguyên tử khi tạo đồng thời, không cắt số khi vượt 9999. Năm và hạn công khai theo giờ Việt Nam.
- `quotation_items`: giá USD, quantity, nhóm phí và VAT; trigger điền quantity/VAT khi bỏ trống. Không lưu tổng tiền để tránh lệch số giữa các bản dữ liệu.
- `terms_templates`: ba bộ điều khoản mẫu dùng chung chỉ đọc; người dùng có thể quản lý template riêng. Chép `remarks`/`exclusions` vào báo giá khi chọn mẫu.
- `email_schedules`: một lịch cập nhật giá và một lịch follow-up cho mỗi báo giá; bật/tắt và sửa tần suất trong editor. Cron kiểm tra trạng thái, kỳ duyệt, hạn hiệu lực và chia sẻ trước khi gửi.

RLS cho phép tài khoản đã đăng nhập chỉ CRUD báo giá/lịch của chính mình và dòng phí thuộc báo giá đó. Đây là mô hình theo người sở hữu, chưa có chia sẻ theo team hay phân quyền người duyệt riêng; Sales tự quản lý trạng thái báo giá của mình. Chỉ cấp tài khoản nội bộ theo quy trình của doanh nghiệp.

`anon` không có quyền đọc trực tiếp bảng. Khách dùng `get_public_quotation(p_token uuid)`; hàm `SECURITY DEFINER` có `search_path` rỗng, truy vấn và trả JSON theo danh sách trường cho phép, không đọc giá vốn/lợi nhuận/biên lợi nhuận. Hàm chỉ trả báo giá bật `public_enabled`, trạng thái `APPROVED`/`SENT`/`ACCEPTED` và còn hạn. Token sai, bị tắt, hết hạn hay bản nháp trả `null`. Có thể thu hồi link bằng `public_enabled=false` hoặc đổi token. Token là quyền đọc: chỉ chia sẻ cho người nhận dự kiến.

Trang khách chỉ gọi RPC này và kiểm tra DTO công khai bằng Zod ở server. DTO loại bỏ field lạ cả ở header và từng dòng phí. `CustomerView` dùng `customer-math.ts` chỉ tính giá bán; không gọi module tính nội bộ hay nhận giá vốn. Preview nội bộ cũng chiếu dữ liệu sang DTO an toàn trước khi đưa vào component. `service_role` bỏ qua RLS nên chỉ dùng phía server cho công việc quản trị/cron sau này. Hướng thiết kế dựa trên [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) và [Database functions](https://supabase.com/docs/guides/database/functions).

Kiểm tra sau khi migrate: chạy `supabase/tests/security.sql` bằng SQL Editor role `postgres`. Script tạo tài khoản kiểm thử trong transaction và rollback toàn bộ. Bộ kiểm thử Node đã chạy các migration/RLS bằng PostgreSQL cục bộ PGlite, với schema Auth giả lập; vẫn cần kiểm tra phiên Auth và quyền trên project Supabase thật.

## Email Resend & Vercel Cron

Các biến bổ sung trong `.env.example`:

| Biến | Cách dùng |
| --- | --- |
| `EMAIL_ENABLED` | Mặc định `false`; chỉ đặt `true` khi sẵn sàng gửi thật |
| `APP_URL` | Origin chính thức, ví dụ `https://quotes.example.com`; local dùng `http://localhost:3000` hoặc `http://127.0.0.1:3000` đúng URL đang mở |
| `RESEND_API_KEY` | Khóa Resend, chỉ phía server |
| `EMAIL_FROM` | Email thuộc domain đã xác minh với Resend, có thể dạng `Company <sales@example.com>` |
| `SUPABASE_SERVICE_ROLE_KEY` | Chỉ bộ xử lý email/cron dùng; không đặt tiền tố `NEXT_PUBLIC_` |
| `CRON_SECRET` | Chuỗi ngẫu nhiên ít nhất 32 ký tự, dùng trong `Authorization: Bearer ...` |
| `EMAIL_DAILY_LIMIT` | Ngân sách an toàn của ứng dụng, mặc định 90 lượt gửi mới/ngày theo giờ Việt Nam; chọn phù hợp hạn mức tài khoản Resend |

Nút **Gửi email + PDF** trong editor chỉ gửi bản đã lưu, được duyệt, còn hạn và đã bật chia sẻ. API xác minh Supabase user và quyền sở hữu bằng RLS trước khi dùng service key; email nhận lấy từ database, không nhận trường `to` tùy ý từ request. Thông báo thành công nghĩa là Resend đã tiếp nhận; không xác nhận thư đã vào hộp thư người nhận. Hệ thống chưa triển khai webhook theo dõi bounce/delivery.

Trong mục **Email & lịch gửi**, chọn chế độ, tần suất tuần/tháng, ngày bắt đầu kỳ giá và tối đa 10 địa chỉ nhận. Mỗi địa chỉ nhận một email riêng; không lộ danh sách khách hàng. Địa chỉ nhắc nội bộ lấy từ tài khoản Sales đang đăng nhập. Lịch dùng mốc 08:00 giờ Việt Nam; ngày 31 trong lịch tháng được dời về ngày cuối tháng ngắn, sau đó trở lại mốc gốc ở tháng tiếp theo.

`vercel.json` khai báo `0 1 * * *` (01:00 UTC, khoảng 08:00 Việt Nam), gọi `GET /api/cron/send-quotes`. Cron Hobby chỉ hỗ trợ chạy mỗi ngày và có thể trễ trong khung giờ; không dùng lịch mỗi phút. Vercel tự thêm bearer header khi cấu hình `CRON_SECRET`. Xem [Vercel Cron security](https://vercel.com/docs/cron-jobs/manage-cron-jobs) và [Hobby limits](https://vercel.com/docs/cron-jobs/usage-and-pricing).

- **Cập nhật bảng giá:** chỉ gửi khi `status === APPROVED`, `approved_at` nằm trong kỳ hiện tại, còn hiệu lực và bật chia sẻ. Mỗi lần Sales lưu trạng thái Đã duyệt sẽ ghi lại thời điểm duyệt. Giá cũ được duyệt ở kỳ trước không được gửi lại tự động. Nếu thiếu điều kiện, chỉ gửi nhắc Sales một lần/kỳ và kiểm tra lại vào ngày tiếp theo, không dời kỳ giá. Sau khi gửi hết người nhận mới chuyển báo giá sang `SENT` và dời lịch sang kỳ kế tiếp.
- **Follow-up:** nhắc khách khi còn hai ngày trước `valid_until`, chỉ cho `APPROVED`/`SENT`, bỏ qua `ACCEPTED`, bản nháp, hết hạn và link bị tắt. Nếu Cron bỏ lỡ một ngày, lần sau có thể gửi bù khi báo giá vẫn còn hạn; không gửi bù sau hết hạn. Gửi thành công thì tắt lịch follow-up.
- **Giới hạn lượt chạy:** mỗi invocation xét tối đa 5 lịch và 8 lượt giao nhận, ngân sách xử lý 45 giây trong function tối đa 60 giây. Phần chưa hoàn thành vẫn ở trạng thái chờ, tiếp tục ở lần gọi sau. Hệ thống phù hợp danh sách nhỏ; khi mở rộng cần tăng tần suất/gói hosting hoặc dùng hàng đợi riêng.

Sổ giao nhận `private.email_deliveries` chỉ truy cập qua RPC cấp quyền `service_role`, lưu key chống trùng, lease và snapshot DTO/email bất biến. Các lượt Cron trùng nhau hoặc bấm gửi lại cùng nội dung không tạo thư trùng. PDF có metadata ổn định để cùng snapshot tạo cùng bytes khi retry. Bộ đếm ngày được giữ trong cùng transaction khi đặt chỗ gửi.

Resend giữ idempotency key 24 giờ theo [tài liệu chính thức](https://resend.com/docs/dashboard/emails/idempotency-keys). Vì vậy sau 23 giờ kể từ lần thử đầu, một lượt chưa xác định thành công sẽ chuyển sang `REVIEW` thay vì tự gửi lại. Khi gặp trạng thái này, kiểm tra Resend dashboard và bảng `private.email_deliveries` bằng quyền quản trị trước khi xử lý thủ công; không xóa key để thử gửi mù. Lần thất bại mới có thể retry sau 15 phút bằng cùng key/snapshot; Cron hằng ngày không đảm bảo retry trong cửa sổ đó, nên có thể cần gọi lại endpoint có xác thực trong ngày.

## API và kiểm tra bảo mật

| Endpoint | Quyền / dữ liệu |
| --- | --- |
| `GET /api/public/quotes/[token]` | Anonymous, RPC `get_public_quotation`, trả JSON DTO công khai; `private, no-store` |
| `/q/[token]` | HTML/RSC dùng cùng bộ lọc DTO và quy tắc hiệu lực |
| `POST /api/quotes/send` | Session Auth + origin khớp `APP_URL` + chủ sở hữu; body chỉ có `quotation_id` |
| `POST /api/quotes/email-schedule` | Session Auth + origin khớp + chủ sở hữu, schema kiểm tra đầu vào |
| `GET /api/cron/send-quotes` | Bearer `CRON_SECRET`, không tin User-Agent hoặc query parameter |

Schema công khai nằm riêng trong `lib/quotations/public-schema.ts`, không định nghĩa các trường nội bộ. Không có truy vấn `quotation_items` hay giá vốn trong đường gửi email; cả HTML, JSON, email và PDF đều dùng allowlist. Lỗi API chỉ trả mã chung, không trả raw lỗi provider, khóa, email người nhận hay nội dung báo giá. Header `Referrer-Policy: no-referrer` giảm việc token bị gửi sang domain khác.

Kiểm thử bảo mật HTTP dùng upstream giả cố ý chèn `buying_unit_price`, `profit_usd`, `margin_pct` và giá vốn đặc trưng vào response RPC. Bộ test xác nhận những dữ liệu đó không có trong JSON, HTML, RSC và JavaScript của trang khách ở **bản production**. Bản `next dev` có trace debug của React cho các giá trị async trung gian; dùng `next start` để kiểm tra bản triển khai và không công khai dev server.

## Quy ước tính toán

Giá mua/bán luôn nhập và lưu bằng **USD**; `currency` là tiền tệ ưu tiên hiển thị, không thay đổi đơn vị giá đầu vào. `exchange_rate` bắt buộc, là số VND cho 1 USD. Nếu sau này nhập giá VND, form phải quy đổi rõ ràng trước khi lưu, không truyền giá VND thẳng vào module này.

`getDefaultQuantity` điền số cont cho `CONT`, `max(1, volume_cbm)` cho `CBM`, và 1 cho `BILL`/`SET`/`TRUCK`. Không áp dụng quy tắc W/M theo trọng lượng. `qty` truyền rõ ràng được xem là ghi đè có chủ đích; khi đổi số cont/CBM hoặc đơn vị trên form, cần gọi lại hàm để cập nhật quantity. Trigger SQL chỉ điền khi `qty` null, không tự sửa các dòng cũ khi thông tin lô hàng đổi.

`calculateItem` tính buying, selling, VAT, total USD/VND, profit trước VAT và margin trên doanh thu trước VAT. AT COST trả số tiền bằng 0, nhãn `AT COST` và bỏ cảnh báo lợi nhuận. VAT mặc định 0% cho ocean/origin và 8% cho destination; cho phép ghi đè 0/8/10. Đây là mặc định nghiệp vụ theo prompt, cần chọn mức phù hợp từng báo giá.

Số đầu vào hỗ trợ tối đa 4 chữ số thập phân cho giá/quantity, 6 cho tỷ giá, khớp SQL. Phép nhân dùng `bigint` để tránh sai số nhị phân. Giá vốn, doanh thu và VAT làm tròn từng dòng đến cent USD; VND làm tròn từng dòng đến đồng, quy tắc nửa đơn vị làm tròn ra xa 0. Tổng cộng là tổng dòng đã làm tròn; vì vậy có thể chênh vài đồng so với nhân tổng USD với tỷ giá một lần. Kết quả vượt phạm vi số nguyên an toàn của JavaScript bị từ chối.

`show_vat_included` chỉ chọn số tiền hiển thị (`display_amount_*`); `total_*` luôn là số tiền phải trả gồm VAT. `calculateQuotation` cộng từng nhóm, tính tỷ trọng doanh thu và margin tổng có trọng số; không lấy trung bình margin từng dòng. Kết quả chứa giá vốn và cảnh báo, chỉ dành cho nội bộ.

Guardrails: vàng khi CFS/THC/Pick up/Customs có giá vốn 0; đỏ khi lỗ hoặc margin dưới 10%. Nhận diện phí qua tên là heuristic, có thể mở rộng bằng mã danh mục phí ở bước sau.

```ts
import { calculateQuotation } from './lib/quotation-math';

const quotation = calculateQuotation([
  { charge_group: 'OCEAN_FREIGHT', charge_name: 'Ocean freight', unit: 'CONT',
    buying_unit_price: 80, selling_unit_price: 100 },
], {
  shipment: { shipment_type: 'FCL', container_qty: 2 },
  exchange_rate: 25000,
  show_vat_included: false,
});
// Doanh thu 200 USD, giá vốn 160 USD, lãi 40 USD, margin 20%.
```

## Kiểm tra

- `npm.cmd test`: kiểm thử tính toán, làm tròn, parity nội bộ/khách, loại bỏ giá vốn khỏi DTO và validation.
- `npm.cmd run typecheck`: TypeScript strict.
- `npm.cmd run build`: build production Next.js.
- `npm.cmd run test:e2e`: chạy sau build, Playwright dùng Microsoft Edge có sẵn trên máy và bản production. Kiểm tra realtime, FCL/LCL, EXW, preview, nút in, dữ liệu công khai và màn hình 390px. Nếu máy chưa có Edge, đổi `channel` trong `playwright.config.ts` sang trình duyệt đã cài. Script tự dừng server do nó khởi động khi kết thúc kiểm thử, hỗ trợ Windows.
- `npm.cmd run test:security`: chạy sau `npm.cmd run build`; dùng production Next server ở port 3101 và Supabase giả ở 3102, cố ý chèn dữ liệu giá vốn để kiểm tra lọc đầu ra và xác thực API. Không dùng khóa thật hay gửi email. Chạy tuần tự với dev server vì Next dùng chung thư mục `.next`.

Chưa xác minh đăng nhập, lưu và gửi mail trên các dịch vụ thật vì chưa cấu hình kết nối. Test dùng PostgreSQL/Auth giả lập, upstream HTTP giả và transport Resend mô phỏng; không có email thật được gửi trong kiểm thử. Kết nối Supabase, xác minh domain Resend, cấu hình Vercel và smoke test production là bước tiếp theo.
