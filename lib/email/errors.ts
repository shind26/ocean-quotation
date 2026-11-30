/** Explicit, public-safe diagnostics. Never return a provider's raw message. */
export const EMAIL_ERROR_MESSAGES = {
  FORBIDDEN_ORIGIN: 'Địa chỉ đang mở không khớp APP_URL. Kiểm tra localhost/127.0.0.1 hoặc domain và khởi động lại ứng dụng.',
  UNAUTHORIZED: 'Phiên đăng nhập đã hết hạn. Đăng nhập lại rồi thử gửi.',
  NOT_FOUND: 'Không tìm thấy báo giá trong tài khoản của bạn.',
  INVALID_INPUT: 'Dữ liệu gửi chưa hợp lệ. Tải lại báo giá và thử lại.',
  EMAIL_DISABLED: 'Email chưa được bật trong cấu hình máy chủ.',
  EMAIL_CONFIGURATION_MISSING: 'Cấu hình email chưa hợp lệ. Kiểm tra APP_URL, RESEND_API_KEY và EMAIL_FROM rồi khởi động lại ứng dụng.',
  EMAIL_DATABASE_MISSING: 'Chưa có cấu hình Supabase phía server để gửi email.',
  EMAIL_SCHEMA_MISSING: 'Thiếu bảng, cột hoặc hàm gửi email. Chạy đủ ba migration SQL trong Supabase.',
  EMAIL_DATABASE_ACCESS: 'Không truy cập được dữ liệu gửi email. Kiểm tra kết nối và SUPABASE_SERVICE_ROLE_KEY.',
  QUOTE_NOT_READY: 'Duyệt báo giá còn hạn và bật chia sẻ trước khi gửi.',
  QUOTE_UNAVAILABLE: 'Không đọc được báo giá. Kiểm tra kết nối và các migration Supabase.',
  RESEND_SENDER_DOMAIN_UNVERIFIED: 'Domain EMAIL_FROM chưa được xác minh trên Resend. Không dùng Gmail cá nhân làm người gửi; dùng onboarding@resend.dev để gửi thử hoặc domain riêng đã xác minh.',
  RESEND_TEST_RECIPIENT_RESTRICTED: 'Địa chỉ onboarding@resend.dev chỉ gửi thử đến email đăng ký Resend của bạn. Đổi email khách hoặc xác minh domain riêng.',
  RESEND_INVALID_API_KEY: 'Resend từ chối API key. Kiểm tra key đang hoạt động và quyền gửi email.',
  RESEND_RATE_LIMITED: 'Resend đang giới hạn lượt gửi. Chờ rồi thử lại bằng cùng báo giá.',
  RESEND_QUOTA_EXCEEDED: 'Tài khoản Resend đã đạt hạn mức gửi. Kiểm tra hạn mức trong Resend dashboard.',
  RESEND_REJECTED: 'Resend từ chối yêu cầu gửi. Kiểm tra domain người gửi, người nhận và quyền API key trong Resend dashboard.',
  EMAIL_PDF_FAILED: 'Chưa tạo được PDF đính kèm. Kiểm tra font PDF và cấu hình máy chủ.',
  EMAIL_DELIVERY_RECORD_FAILED: 'Chưa xác nhận được trạng thái gửi. Hãy kiểm tra sổ giao nhận trước khi gửi lại.',
  EMAIL_UNAVAILABLE: 'Chưa gửi được email. Kiểm tra kết nối máy chủ và cấu hình email.',
} as const;
export type EmailErrorCode = keyof typeof EMAIL_ERROR_MESSAGES;
export class EmailFailure extends Error {
  readonly code: EmailErrorCode;
  constructor(code: EmailErrorCode) { super(code); this.name='EmailFailure'; this.code=code; }
}
export function emailErrorMessage(code: unknown) {
  return typeof code==='string' && Object.hasOwn(EMAIL_ERROR_MESSAGES,code)
    ? EMAIL_ERROR_MESSAGES[code as EmailErrorCode] : EMAIL_ERROR_MESSAGES.EMAIL_UNAVAILABLE;
}
export function classifyResendError(error: { name?:string; message?:string; statusCode?:number|null }): EmailErrorCode {
  const message=error.message??'';
  if (/only send testing emails|own email address/i.test(message)) return 'RESEND_TEST_RECIPIENT_RESTRICTED';
  if (/domain.*not verified|verify your domain|verify.*domain/i.test(message)) return 'RESEND_SENDER_DOMAIN_UNVERIFIED';
  if (/api key.*invalid|api key.*not active|missing api key/i.test(message) || error.name==='suspended_api_key') return 'RESEND_INVALID_API_KEY';
  if (/quota|daily.*limit|monthly.*limit/i.test(message)) return 'RESEND_QUOTA_EXCEEDED';
  if (error.statusCode===429 || error.name==='rate_limit_exceeded') return 'RESEND_RATE_LIMITED';
  return 'RESEND_REJECTED';
}
