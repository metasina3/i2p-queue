export type Role = 'staff' | 'admin'
export type Status = 'idle' | 'called' | 'presenting' | 'absent'
export type Action = 'next' | 'present' | 'absent' | 'undo' | 'reset'

export interface PublicFaculty {
  faculty_id: number
  name: string
  presentation_room?: string
  position: number
  number: number
  status: Status
  revision: number
  call_revision?: number
  awaiting_attendance?: boolean
}

export interface Faculty extends PublicFaculty {
  active: boolean
  can_undo: boolean
  archived_at?: number
}

export interface AdminFaculty extends Faculty {
  sessions: { id: string, client: string, created_at: number, last_seen: number, online: boolean }[]
  password_available: boolean
  invite_expires_at: number
  recent_attendance: { number: number, status: Status }[]
  absences: { id: number, number: number }[]
}

export interface TimelineTicket {
  day: string
  faculty_name?: string
  presentation_room?: string
  id: number
  faculty_id: number
  number: number
  round: number
  status: Status
  called_at: number
  attendance_at?: number
  current: boolean
}

export interface QueueEvent {
  id: number
  name: string
  action: Action
  number: number
  status: Status
  created_at: number
}

export const numberFormat = new Intl.NumberFormat('fa-IR', { useGrouping: false, numberingSystem: 'arabext' })
export const fa = (value: number) => numberFormat.format(value)
// Convert individual digits so a room identifier such as 007 keeps its zeros.
export const roomText = (room: string) => room.replace(/[0-9٠-٩]/g, digit => fa(digit.charCodeAt(0) & 15))
// PINs are identifiers: preserve leading zeroes, and accept Persian/Arabic digits.
export const asciiDigits = (value: string) => value.replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15))
export const normalizeStaffPassword = (value: string) => /^[0-9۰-۹٠-٩]{6}$/.test(value) ? asciiDigits(value) : value
export const numberText = (f: PublicFaculty) => f.status === 'idle' ? '—' : fa(f.number)
export const statusLabel: Record<Status, string> = { idle: 'آماده', called: 'فراخوانده‌شده', presenting: 'در جلسه', absent: 'غایب' }
export const actionLabel: Record<Action, string> = { next: 'نوبت بعدی', present: 'وارد شد', absent: 'حضور نیافت', undo: 'بازگشت به عقب', reset: 'بازنشانی شمارنده' }

export const url = (relative = '') => new URL(relative, document.baseURI).pathname

export const attendanceRequired = 'ابتدا وضعیت حضور تیم فعلی را مشخص کنید.'

const errorText: Record<string, string> = {
  attendance_required: attendanceRequired,
  unauthorized: 'اطلاعات ورود درست نیست یا نشست پایان یافته است',
  forbidden: 'دسترسی به این بخش مجاز نیست',
  stale_revision: 'وضعیت تغییر کرده است. اطلاعات تازه را بررسی کنید',
  action_unavailable: 'این عملیات در وضعیت فعلی ممکن نیست',
  credential_in_use: 'این رمز پیش‌تر برای یک دانشکده ثبت شده است؛ رمز دیگری انتخاب کنید',
  invite_unavailable: 'رمزینه قبلی قابل بازیابی نیست. برای نمایش، رمزینه تازه بسازید',
  too_many_attempts: 'تعداد تلاش‌ها زیاد است. پنج دقیقه دیگر دوباره امتحان کنید',
  invalid_input: 'اطلاعات واردشده را بررسی کنید',
  operation_reused: 'این درخواست پیش‌تر با اطلاعات دیگری ثبت شده است',
  recent_admin_login_required: 'رمز مدیر درست نیست',
  password_unavailable: 'رمز قدیمی قابل بازیابی نیست. از مدیر بخواهید رمز تازه‌ای تعیین کند',
  not_found: 'رکورد پیدا نشد',
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(errorText[code] ?? 'ارتباط با سامانه برقرار نشد')
  }
}

async function send(path: string, method: string, body?: object): Promise<Response> {
  const response = await fetch(new URL('api/' + path, document.baseURI), {
    method,
    cache: 'no-store',
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new ApiError(response.status, error.code)
  }
  return response
}

export async function api<T>(path: string, method = 'GET', body?: object, idempotentCommand = false): Promise<T> {
  // Retry only reads and explicitly idempotent commands with an unchanged operation ID.
  // Never replay login, invite, export or other non-idempotent operations.
  const safe = method === 'GET' || idempotentCommand
  const started = Date.now()
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await send(path, method, body)
      return response.status === 204 ? undefined as T : await response.json()
    } catch (err) {
      // Keep outages bounded: a full request timeout is surfaced instead of adding
      // another long wait. Fast, transient network changes get two short retries.
      if (!safe || attempt >= 2 || Date.now() - started > 2500 ||
          (err instanceof ApiError && err.status < 500)) throw err
      await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 300 : 800))
    }
  }
}

export async function download(path: string, body: object) {
  return (await send(path, 'POST', body)).blob()
}

export const errorMessage = (err: unknown) => err instanceof ApiError ? err.message : 'ارتباط با سامانه برقرار نشد'
