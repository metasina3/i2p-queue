import { useState, type FormEvent } from 'react'
import { api, ApiError, errorMessage, fa, statusLabel } from './api'
import { defaultColors, displayStates, numberStyle, type Palette, type StateColors } from './palette'

const labels = { ...statusLabel, presenting: 'در حال ارائه' }

export function DisplaySettings({ palette: live, online, expired }: { palette: Palette, online: boolean, expired: () => void }) {
  const [draft, setDraft] = useState<{ colors: StateColors, base: number }>()
  const [confirmed, setConfirmed] = useState<Palette>()
  const palette = confirmed && confirmed.revision > live.revision ? confirmed : live
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ text: string, failure: boolean }>()
  const colors = draft?.colors ?? palette
  const editing = online && !saving
  const stale = draft !== undefined && draft.base !== palette.revision
  const dirty = displayStates.some(state => colors[state] !== palette[state])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing || !draft || stale || !dirty) return
    setSaving(true)
    setMessage(undefined)
    try {
      const saved = await api<Palette>('admin/display', 'PUT', {
        idle: colors.idle, called: colors.called, presenting: colors.presenting, absent: colors.absent,
        expected_revision: draft.base,
      })
      setConfirmed(saved)
      setDraft(undefined)
      setMessage({ text: 'رنگ‌های نمایش ذخیره شدند.', failure: false })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) expired()
      else setMessage({ text: errorMessage(err), failure: true })
    } finally {
      setSaving(false)
    }
  }

  return <form className="display-settings" onSubmit={save}>
    <p>با ذخیرهٔ تغییرات، رنگ نوبت‌ها در نمایشگر عمومی و پنل منشی به‌روز می‌شود.</p>
    <div className="palette-grid">
      {displayStates.map((state, index) => <div key={state} className="palette-card">
        <label htmlFor={`color-${state}`}>{labels[state]}</label>
        <div className="palette-sample number-field" style={numberStyle(colors[state])}>
          <strong aria-hidden="true">{state === 'idle' ? '—' : fa(index)}</strong>
        </div>
        <div className="palette-input">
          <input type="color" id={`color-${state}`} value={colors[state]} disabled={!editing}
            onInput={event => {
              setDraft({ colors: { ...colors, [state]: event.currentTarget.value }, base: draft?.base ?? palette.revision })
              setMessage(undefined)
            }} />
          <code dir="ltr">{colors[state]}</code>
        </div>
      </div>)}
    </div>
    {stale && <div className="feedback failure" role="status">
      <span>رنگ‌ها در دستگاه دیگری تغییر کردند.</span>
      <button type="button" disabled={!editing} onClick={() => { setDraft(undefined); setMessage(undefined) }}>بارگیری رنگ‌های فعلی</button>
    </div>}
    {message && <p className={`feedback${message.failure ? ' failure' : ''}`} role="status">{message.text}</p>}
    <div className="buttons">
      <button className="primary" disabled={!editing || stale || !dirty}>{saving ? 'در حال ذخیره' : 'ذخیرهٔ رنگ‌ها'}</button>
      <button type="button" disabled={!editing || stale} onClick={() => {
        setDraft({ colors: defaultColors, base: palette.revision })
        setMessage(undefined)
      }}>بازنشانی به رنگ‌های پیش‌فرض</button>
    </div>
  </form>
}
