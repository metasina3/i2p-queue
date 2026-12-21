import { useState, type FormEvent } from 'react'
import { parsePersianDay, showDay } from './dates'

export function PersianDates({ range, from, to, apply }: {
  range?: boolean, from: string, to?: string, apply: (from: string, to?: string) => void
}) {
  const [first, setFirst] = useState(showDay(from))
  const [last, setLast] = useState(showDay(to ?? from))
  const [error, setError] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    const begin = parsePersianDay(first)
    const end = range ? parsePersianDay(last) : undefined
    if (!begin || (range && (!end || end < begin))) {
      setError('تاریخ شمسی یا ترتیب بازه معتبر نیست.')
      return
    }
    setError('')
    apply(begin, end)
  }
  return <form className="history-dates" onSubmit={submit}>
    <label>{range ? 'از تاریخ شمسی' : 'تاریخ شمسی'}<input dir="ltr" inputMode="text" placeholder="۱۴۰۵/۰۹/۲۸"
      value={first} onChange={event => setFirst(event.target.value)} required /></label>
    {range && <label>تا تاریخ شمسی<input dir="ltr" inputMode="text" placeholder="۱۴۰۵/۰۹/۲۸"
      value={last} onChange={event => setLast(event.target.value)} required /></label>}
    <button type="submit">اعمال تاریخ</button>
    {error && <span role="alert">{error}</span>}
  </form>
}
