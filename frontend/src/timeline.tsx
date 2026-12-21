import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, errorMessage, fa, roomText, type AdminFaculty, type Status, type TimelineTicket } from './api'
import { clock, dayInstant, dayTitle, shiftDay, showDay } from './dates'
import { PersianDates } from './history-filters'
import { numberStyle, type StateColors } from './palette'

const labels: Record<Status, string> = { called: 'در انتظار', presenting: 'حاضر', absent: 'غایب', idle: 'بلاتکلیف' }

function TimelineCard({ ticket, facultyName, colors, newRound }: { ticket: TimelineTicket, facultyName: string, colors: StateColors, newRound: boolean }) {
  return <li className={'timeline-ticket' + (ticket.current ? ' timeline-current' : '') + (newRound ? ' timeline-round' : '')}
    style={numberStyle(colors[ticket.status])} data-number={ticket.number} data-round={ticket.round}>
    <div className="timeline-ticket-top">
      <strong>{fa(ticket.number)}</strong>
      {ticket.current && <span className="timeline-now">فعلی</span>}
    </div>
    <div className="timeline-state">{labels[ticket.status]}</div>
    <small>{showDay(ticket.day)}</small>
    {ticket.faculty_name && ticket.faculty_name !== facultyName && <small><bdi>{ticket.faculty_name}</bdi></small>}
    {ticket.presentation_room && <small><bdi>{roomText(ticket.presentation_room)}</bdi></small>}
    <div className="timeline-times">
      <div><span>فراخوان</span><time dateTime={new Date(ticket.called_at * 1000).toISOString()} dir="ltr">{clock.format(ticket.called_at * 1000)}</time></div>
      {ticket.attendance_at !== undefined && <div><span>ثبت</span><time title={dayTitle.format(ticket.attendance_at * 1000)} dateTime={new Date(ticket.attendance_at * 1000).toISOString()} dir="ltr">{clock.format(ticket.attendance_at * 1000)}</time></div>}
    </div>
    {newRound && <span className="timeline-round-label">دور {fa(ticket.round)}</span>}
  </li>
}

export function QueueTimeline({ faculties, colors, online, received, revision, today, initialFaculty, facultyActions, expired }: {
  faculties: AdminFaculty[], colors: StateColors, online: boolean, received: boolean, revision: string, today: string, initialFaculty?: number, facultyActions: (faculty: AdminFaculty) => ReactNode, expired: () => void
}) {
  const [selected, setSelected] = useState<string>()
  const day = selected ?? today
  const [through, setThrough] = useState<string>()
  const [range, setRange] = useState(false)
  const [days, setDays] = useState<string[]>([])
  const [faculty, setFaculty] = useState(initialFaculty ?? 0)
  const [status, setStatus] = useState<Status | 'all' | 'pending'>('all')
  const [archives, setArchives] = useState(Boolean(initialFaculty))
  const key = through ? 'from=' + day + '&to=' + through : 'day=' + day
  const [data, setData] = useState<{ key: string, tickets: TimelineTicket[] }>()
  const [failed, setFailed] = useState('')
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const expiry = useRef(expired)
  expiry.current = expired


  useEffect(() => {
    if (!online || !received) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    setLoading(true)
    setFailed('')
    Promise.all([api<TimelineTicket[]>('admin/timeline?' + key), api<string[]>('admin/timeline/days')]).then(([tickets, available]) => {
      if (!disposed) {
        setData({ key, tickets })
        setDays(available)
      }
    }).catch(err => {
      if (disposed) return
      if (err instanceof ApiError && err.status === 401) expiry.current()
      else {
        setFailed(errorMessage(err))
        timer = setTimeout(() => setRetry(value => value + 1), 4000)
      }
    }).finally(() => { if (!disposed) setLoading(false) })
    return () => { disposed = true; clearTimeout(timer) }
  }, [key, online, received, revision, retry])

  const visibleFaculties = faculties.filter(f => (archives || !f.archived_at) && (!faculty || faculty === f.faculty_id))
  const ids = new Set(visibleFaculties.map(f => f.faculty_id))
  const tickets = data?.key === key ? data.tickets.filter(t => ids.has(t.faculty_id) &&
    (status === 'all' || t.status === status || (status === 'pending' && (t.status === 'called' || t.status === 'idle')))) : undefined
  const byFaculty = new Map<number, TimelineTicket[]>()
  for (const ticket of tickets ?? []) {
    const row = byFaculty.get(ticket.faculty_id)
    if (row) row.push(ticket)
    else byFaculty.set(ticket.faculty_id, [ticket])
  }
  function pick(value?: string) {
    setSelected(value === today ? undefined : value)
    setThrough(undefined)
  }
  const go = (delta: number) => pick(shiftDay(day, delta))
  function scroll(older: boolean) {
    const el = viewport.current
    if (el) el.scrollBy({ left: (older ? -1 : 1) * Math.max(128, el.clientWidth * .65), behavior: 'auto' })
  }

  return <section className="timeline" aria-label="نمای زنده نوبت‌های دانشکده‌ها">
    <div className="timeline-toolbar">
      <div className="timeline-day">
        <time dateTime={day}>{dayTitle.format(dayInstant(day))}</time>
        <small>{through ? `تا ${showDay(through)}` : day === today ? 'امروز' : 'سابقه روز انتخاب‌شده'}{tickets ? ' · ' + fa(tickets.length) + ' نوبت' : ''}</small>
      </div>
      <div className="timeline-day-controls" aria-label="انتخاب روز">
        <button onClick={() => go(-1)} aria-label="روز قبل" title="روز قبل"><ChevronRight aria-hidden="true" /></button>
        <button onClick={() => pick()} disabled={day === today && !through}>امروز</button>
        <button onClick={() => go(1)} disabled={day >= today} aria-label="روز بعد" title="روز بعد"><ChevronLeft aria-hidden="true" /></button>
      </div>
    </div>
    <div className="history-filters">
      <label>روزهای دارای سابقه<select value={through || !days.includes(day) ? '' : day} onChange={event => { if (event.target.value) pick(event.target.value) }}>
        <option value="">انتخاب روز</option>{days.map(value => <option key={value} value={value}>{showDay(value)}</option>)}
      </select></label>
      <button disabled={!days.length} onClick={() => pick(days[0])}>آخرین روز دارای سابقه</button>
      <button aria-pressed={range} onClick={() => { setRange(value => !value); if (range) pick(day) }}>{range ? 'انتخاب یک روز' : 'انتخاب بازه'}</button>
      <label>دانشکده<select value={faculty} onChange={event => setFaculty(Number(event.target.value))}>
        <option value={0}>همه</option>{faculties.map(f => <option key={f.faculty_id} value={f.faculty_id}>{f.name}</option>)}
      </select></label>
      <label>وضعیت<select value={status} onChange={event => setStatus(event.target.value as typeof status)}>
        <option value="all">همه</option><option value="presenting">حاضر</option><option value="absent">غایب</option><option value="pending">بلاتکلیف</option>
      </select></label>
      <label className="checkbox"><input type="checkbox" checked={archives} onChange={event => setArchives(event.target.checked)} />نمایش بایگانی</label>
    </div>
    <PersianDates key={key + range} from={day} to={through} range={range} apply={(from, to) => { setSelected(from); setThrough(to) }} />
    {tickets?.length === 0 && <p className="empty-panel">با این فیلترها نوبتی ثبت نشده است</p>}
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
    {visibleFaculties.length > 0 && <>
      <div className="timeline-scroll-controls">
        <button onClick={() => scroll(false)}><ChevronRight aria-hidden="true" />جدیدتر</button>
        <button onClick={() => scroll(true)}>قدیمی‌تر<ChevronLeft aria-hidden="true" /></button>
      </div>
      <div className="timeline-viewport" ref={viewport} key={key} tabIndex={0} role="region" aria-label="جدول نوبت‌ها؛ قابل پیمایش افقی">
        <table className="timeline-table">
          <thead><tr><th scope="col" className="timeline-faculty">دانشکده</th><th scope="col">نوبت‌ها</th></tr></thead>
          <tbody>{visibleFaculties.map(f => {
            const row = byFaculty.get(f.faculty_id) ?? []
            return <tr key={f.faculty_id} data-faculty={f.faculty_id}>
              <th scope="row" className="timeline-faculty">
                <strong><bdi>{f.name}</bdi></strong>
                {f.presentation_room && <small><bdi>{roomText(f.presentation_room)}</bdi></small>}
                {!f.active && <small className="timeline-inactive">{f.archived_at ? 'بایگانی‌شده' : 'غیرفعال'}</small>}
                <details className="timeline-actions"><summary>مدیریت دانشکده</summary>{facultyActions(f)}</details>
              </th>
              <td>
                {row.length > 0 ? <ul className="timeline-track" aria-label={'نوبت‌های ' + f.name}>{row.map((ticket, index) =>
                  <TimelineCard key={ticket.id} ticket={ticket} facultyName={f.name} colors={colors} newRound={ticket.round > 1 && (index === row.length - 1 || row[index + 1].round !== ticket.round)} />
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
