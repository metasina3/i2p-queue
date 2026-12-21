import { useState } from 'react'
import { ApiError, errorMessage, url, type AdminFaculty } from './api'
import { shiftDay, showDay } from './dates'
import { PersianDates } from './history-filters'

const kinds = {
  timeline: 'تایم‌لاین کامل نوبت‌ها',
  absent: 'فقط نوبت‌های غایب',
  presenting: 'فقط نوبت‌های حاضر',
  pending: 'نوبت‌های بلاتکلیف',
  faculty_stats: 'آمار تفکیکی دانشکده‌ها',
  total_stats: 'آمار کل جشنواره',
}

export function Reports({ faculties, today, initialFaculty, online }: {
  faculties: AdminFaculty[], today: string, initialFaculty?: number, online: boolean
}) {
  const [mode, setMode] = useState<'today' | 'yesterday' | 'day' | 'range' | 'all'>('today')
  const [selection, setSelection] = useState<{ from: string, to?: string }>()
  const [kind, setKind] = useState('timeline')
  const [ids, setIDs] = useState<number[]>(initialFaculty ? [initialFaculty] : [])
  const [includeArchived, setIncludeArchived] = useState(faculties.some(f => f.faculty_id === initialFaculty && Boolean(f.archived_at)))
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const visible = faculties.filter(f => includeArchived || !f.archived_at)
  const chosen = ids.filter(id => visible.some(f => f.faculty_id === id))

  async function get(format: 'xlsx' | 'pdf' | 'png') {
    if (working) return
    if ((mode === 'day' || mode === 'range') && !selection) {
      setError('ابتدا تاریخ گزارش را اعمال کنید.')
      return
    }
    setError('')
    setWorking(true)
    const from = mode === 'today' ? today : mode === 'yesterday' ? shiftDay(today, -1) : selection?.from
    try {
      const response = await fetch(url('api/admin/reports/' + format), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, faculty_ids: chosen, include_archived: includeArchived,
          ...(mode === 'all' ? {} : { from, to: selection?.to ?? from }) }),
        signal: AbortSignal.timeout(90_000),
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}))
        throw new ApiError(response.status, payload.code)
      }
      const blob = await response.blob()
      const href = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = href
      link.download = 'i2p-report.' + (blob.type === 'application/zip' ? 'zip' : format)
      link.click()
      setTimeout(() => URL.revokeObjectURL(href), 30_000)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setWorking(false)
    }
  }

  return <section className="report-panel" aria-label="گزارش‌ها و خروجی">
    <div className="history-filters">
      <label>نوع گزارش<select value={kind} onChange={event => setKind(event.target.value)}>
        {Object.entries(kinds).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <label>دورهٔ گزارش<select value={mode} onChange={event => { setMode(event.target.value as typeof mode); setSelection(undefined) }}>
        <option value="today">امروز</option><option value="yesterday">دیروز</option><option value="day">تاریخ مشخص</option>
        <option value="range">بازهٔ دلخواه</option><option value="all">تمام تاریخچه</option>
      </select></label>
    </div>
    {(mode === 'day' || mode === 'range') && <PersianDates key={mode} range={mode === 'range'} from={today}
      apply={(from, to) => { setSelection({ from, to }); setError('') }} />}
    {selection && <small>{showDay(selection.from)}{selection.to && ` تا ${showDay(selection.to)}`}</small>}
    <div className="buttons"><button onClick={() => setIDs([])} disabled={chosen.length === 0}>همهٔ دانشکده‌ها</button>
      <label className="checkbox"><input type="checkbox" checked={includeArchived} onChange={event => setIncludeArchived(event.target.checked)} />شامل بایگانی</label></div>
    <div className="report-faculties">{visible.map(f => <label key={f.faculty_id} className="checkbox">
      <input type="checkbox" checked={chosen.includes(f.faculty_id)} onChange={event => setIDs(event.target.checked
        ? [...chosen, f.faculty_id] : chosen.filter(id => id !== f.faculty_id))} /><bdi>{f.name}</bdi>
    </label>)}</div>
    <small>{chosen.length ? 'دانشکده‌های انتخاب‌شده در خروجی می‌آیند.' : 'همهٔ دانشکده‌های فهرست در خروجی می‌آیند.'}</small>
    <div className="buttons">{(['xlsx', 'pdf', 'png'] as const).map(format =>
      <button key={format} className={format === 'xlsx' ? 'primary' : undefined} disabled={!online || working}
        onClick={() => void get(format)}>دریافت {format.toUpperCase()}</button>)}</div>
    {working && <p role="status">در حال ساخت گزارش</p>}
    {error && <p className="feedback failure" role="alert">{error}</p>}
  </section>
}
