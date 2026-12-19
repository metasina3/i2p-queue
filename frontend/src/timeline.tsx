import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorMessage, fa, roomText, type AdminFaculty, type Status, type TimelineTicket } from './api'
import { numberStyle, type StateColors } from './palette'

const zone = 'Asia/Tehran'
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit' })
const dayTitle = new Intl.DateTimeFormat('fa-IR', { timeZone: zone, calendar: 'persian', dateStyle: 'full' })
const clock = new Intl.DateTimeFormat('fa-IR', { timeZone: zone, numberingSystem: 'arabext', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const labels: Record<Status, string> = { called: 'در انتظار', presenting: 'حاضر', absent: 'غایب', idle: 'نامشخص' }

function todayKey() {
  const parts = dayKey.formatToParts(new Date())
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-')
}
function shift(day: string, delta: number) {
  const value = new Date(day + 'T12:00:00Z')
  value.setUTCDate(value.getUTCDate() + delta)
  return value.toISOString().slice(0, 10)
}

function TimelineCard({ ticket, colors, newRound }: { ticket: TimelineTicket, colors: StateColors, newRound: boolean }) {
  return <li className={'timeline-ticket' + (ticket.current ? ' timeline-current' : '') + (newRound ? ' timeline-round' : '')}
    style={numberStyle(colors[ticket.status])} data-number={ticket.number} data-round={ticket.round}>
    <div className="timeline-ticket-top">
      <strong>{fa(ticket.number)}</strong>
      {ticket.current && <span className="timeline-now">فعلی</span>}
    </div>
    <div className="timeline-state">{labels[ticket.status]}</div>
    <div className="timeline-times">
      <div><span>فراخوان</span><time dateTime={new Date(ticket.called_at * 1000).toISOString()} dir="ltr">{clock.format(ticket.called_at * 1000)}</time></div>
      {ticket.attendance_at !== undefined && <div><span>ثبت</span><time title={dayTitle.format(ticket.attendance_at * 1000)} dateTime={new Date(ticket.attendance_at * 1000).toISOString()} dir="ltr">{clock.format(ticket.attendance_at * 1000)}</time></div>}
    </div>
    {newRound && <span className="timeline-round-label">دور {fa(ticket.round)}</span>}
  </li>
}

export function QueueTimeline({ faculties, colors, online, received, revision, expired }: {
  faculties: AdminFaculty[], colors: StateColors, online: boolean, received: boolean, revision: string, expired: () => void
}) {
  const [today, setToday] = useState(todayKey)
  const [selected, setSelected] = useState<string>()
  const day = selected ?? today
  const [data, setData] = useState<{ day: string, tickets: TimelineTicket[] }>()
  const [failed, setFailed] = useState('')
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const expiry = useRef(expired)
  expiry.current = expired

  useEffect(() => {
    const interval = window.setInterval(() => setToday(todayKey()), 15000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    if (!online || !received) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    setLoading(true)
    setFailed('')
    api<TimelineTicket[]>('admin/timeline?day=' + encodeURIComponent(day)).then(tickets => {
      if (!disposed) setData({ day, tickets })
    }).catch(err => {
      if (disposed) return
      if (err instanceof ApiError && err.status === 401) expiry.current()
      else {
        setFailed(errorMessage(err))
        timer = setTimeout(() => setRetry(value => value + 1), 4000)
      }
    }).finally(() => { if (!disposed) setLoading(false) })
    return () => { disposed = true; clearTimeout(timer) }
  }, [day, online, received, revision, retry])

  const tickets = data?.day === day ? data.tickets : undefined
  const byFaculty = new Map<number, TimelineTicket[]>()
  for (const ticket of tickets ?? []) {
    const row = byFaculty.get(ticket.faculty_id)
    if (row) row.push(ticket)
    else byFaculty.set(ticket.faculty_id, [ticket])
  }
  const go = (delta: number) => {
    const next = shift(day, delta)
    setSelected(next === today ? undefined : next)
  }
  function scroll(older: boolean) {
    const el = viewport.current
    if (el) el.scrollBy({ left: (older ? -1 : 1) * Math.max(128, el.clientWidth * .65), behavior: 'auto' })
  }

  return <section className="timeline" aria-label="نمای زنده نوبت‌های دانشکده‌ها">
    <div className="timeline-toolbar">
      <div className="timeline-day">
        <time dateTime={day}>{dayTitle.format(new Date(day + 'T12:00:00Z'))}</time>
        <small>{day === today ? 'امروز' : 'سابقه روز انتخاب‌شده'}{tickets ? ' · ' + fa(tickets.length) + ' نوبت' : ''}</small>
      </div>
      <div className="timeline-day-controls" aria-label="انتخاب روز">
        <button onClick={() => go(-1)} aria-label="روز قبل" title="روز قبل"><ChevronRight aria-hidden="true" /></button>
        <button onClick={() => setSelected(undefined)} disabled={day === today}>امروز</button>
        <button onClick={() => go(1)} disabled={day >= today} aria-label="روز بعد" title="روز بعد"><ChevronLeft aria-hidden="true" /></button>
      </div>
    </div>
    <div className="timeline-guide">
      <div className="timeline-legend" aria-label="راهنمای وضعیت">
        {(['called', 'presenting', 'absent', 'idle'] as const).map(status =>
          <span key={status}><i style={numberStyle(colors[status])} aria-hidden="true" />{labels[status]}</span>)}
      </div>
      <small>ساعت ایران · جدیدترین نوبت از راست</small>
    </div>
    {(!online || failed) && <div className="timeline-notice" role="status">
      <span>{!online ? tickets ? 'اتصال برقرار نیست؛ آخرین اطلاعات معتبر نمایش داده می‌شود' : 'برای دریافت نوبت‌ها به اتصال نیاز است' : 'دریافت تاریخچه ناموفق بود؛ تلاش دوباره انجام می‌شود'}</span>
      {online && failed && <button onClick={() => setRetry(value => value + 1)}><RefreshCw aria-hidden="true" />تلاش دوباره</button>}
    </div>}
    {!tickets && online && !failed && <p className="timeline-notice" role="status">در حال دریافت نوبت‌ها</p>}
    {received && faculties.length === 0 && <p className="empty-panel">هنوز دانشکده‌ای ثبت نشده است</p>}
    {faculties.length > 0 && <>
      <div className="timeline-scroll-controls">
        <button onClick={() => scroll(false)}><ChevronRight aria-hidden="true" />جدیدتر</button>
        <button onClick={() => scroll(true)}>قدیمی‌تر<ChevronLeft aria-hidden="true" /></button>
      </div>
      <div className="timeline-viewport" ref={viewport} key={day} tabIndex={0} role="region" aria-label="جدول نوبت‌ها؛ قابل پیمایش افقی">
        <table className="timeline-table">
          <thead><tr><th scope="col" className="timeline-faculty">دانشکده</th><th scope="col">نوبت‌ها</th></tr></thead>
          <tbody>{faculties.map(f => {
            const row = byFaculty.get(f.faculty_id) ?? []
            return <tr key={f.faculty_id} data-faculty={f.faculty_id}>
              <th scope="row" className="timeline-faculty">
                <strong><bdi>{f.name}</bdi></strong>
                {f.presentation_room && <small><bdi>{roomText(f.presentation_room)}</bdi></small>}
                {!f.active && <small className="timeline-inactive">غیرفعال</small>}
              </th>
              <td>
                {row.length > 0 ? <ul className="timeline-track" aria-label={'نوبت‌های ' + f.name}>{row.map((ticket, index) =>
                  <TimelineCard key={ticket.id} ticket={ticket} colors={colors} newRound={ticket.round > 1 && (index === row.length - 1 || row[index + 1].round !== ticket.round)} />
                )}</ul> : <span className="timeline-empty">{tickets ? 'نوبتی در این روز ثبت نشده' : '—'}</span>}
              </td>
            </tr>
          })}</tbody>
        </table>
      </div>
    </>}
    {loading && tickets && <span className="sr-only" role="status">در حال به‌روزرسانی</span>}
  </section>
}
