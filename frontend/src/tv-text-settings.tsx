import { useState, type FormEvent } from 'react'
import { api, ApiError, errorMessage, fa, type PublicFaculty } from './api'
import type { StateColors } from './palette'
import { TVCard } from './tv-card'
import { defaultTextSizes, textSizeLimits, type TVTextLayout, type TVTextSizes } from './tv-text'

const fields = [
  { key: 'faculty', label: 'نام دانشکده' },
  { key: 'room', label: 'محل ارائه' },
  { key: 'number', label: 'شمارهٔ نوبت' },
] as const

const sample: PublicFaculty = {
  faculty_id: 0, name: 'دانشکدهٔ مهندسی', presentation_room: 'اتاق ۲۰۴',
  status: 'called', number: 12, position: 0, revision: 1,
}

export function TVTextSettings({ layout, colors, online, expired }: {
  layout: TVTextLayout, colors: StateColors, online: boolean, expired: () => void
}) {
  const [draft, setDraft] = useState<{ sizes: TVTextSizes, revision: number }>()
  const [confirmed, setConfirmed] = useState<TVTextLayout>()
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ text: string, failure: boolean }>()
  const latest = confirmed && confirmed.revision > layout.revision ? confirmed : layout
  const sizes = draft?.sizes ?? latest
  const dirty = fields.some(({ key }) => sizes[key] !== latest[key])
  const stale = draft !== undefined && draft.revision !== latest.revision
  const editing = online && !saving && !stale

  function edit(next: TVTextSizes) {
    setDraft({ sizes: next, revision: latest.revision })
    setMessage(undefined)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing || !draft || !dirty) return
    setSaving(true)
    setMessage(undefined)
    try {
      const { faculty, room, number } = draft.sizes
      const saved = await api<TVTextLayout>('admin/display/text', 'PUT', {
        faculty, room, number, expected_revision: draft.revision,
      })
      setConfirmed(saved)
      setDraft(undefined)
      setMessage({ text: 'اندازه‌ها روی تلویزیون اعمال شدند', failure: false })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) expired()
      else setMessage({ text: errorMessage(err), failure: true })
    } finally {
      setSaving(false)
    }
  }

  return <form className="tv-text-settings" aria-labelledby="tv-text-title" onSubmit={save}>
    <h2 id="tv-text-title">اندازهٔ متن کارت‌های تلویزیون</h2>
    <div className="tv-text-editor">
      <div className="tv-text-controls">
        {fields.map(({ key, label }) => <div key={key} className="tv-text-control">
          <label htmlFor={`tv-text-${key}`}>{label}</label>
          <output htmlFor={`tv-text-${key}`}>{fa(sizes[key])}٪</output>
          <input type="range" id={`tv-text-${key}`} {...textSizeLimits} value={sizes[key]} disabled={!editing}
            aria-valuetext={fa(sizes[key]) + ' درصد'}
            onChange={event => edit({ ...sizes, [key]: Number(event.target.value) })} />
        </div>)}
      </div>
      <figure className="tv-text-preview">
        <figcaption>پیش‌نمایش کارت</figcaption>
        <ul><TVCard faculty={sample} colors={colors} sizes={sizes} /></ul>
      </figure>
    </div>
    <p className="tv-text-note">اندازه‌ها برای همهٔ دانشکده‌ها اعمال می‌شوند. فضای هر بخش کارت با اندازهٔ انتخابی تنظیم می‌شود.</p>
    {stale && <div className="feedback failure" role="status">
      <span>اندازه‌ها در دستگاه دیگری تغییر کردند</span>
      <button type="button" disabled={!online || saving} onClick={() => { setDraft(undefined); setMessage(undefined) }}>بارگیری اندازه‌های فعلی</button>
    </div>}
    {message && <p className={`feedback${message.failure ? ' failure' : ''}`} role="status">{message.text}</p>}
    <div className="buttons">
      <button className="primary" disabled={!editing || !dirty}>{saving ? 'در حال ذخیره' : 'ذخیرهٔ اندازه‌ها'}</button>
      <button type="button" disabled={!editing || fields.every(({ key }) => sizes[key] === defaultTextSizes[key])}
        onClick={() => edit(defaultTextSizes)}>بازنشانی اندازه‌ها</button>
    </div>
  </form>
}
