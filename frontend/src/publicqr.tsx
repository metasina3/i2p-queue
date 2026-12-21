import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { api, errorMessage, fa } from './api'

export const qrPositions = { left: 'چپ', center: 'وسط', right: 'راست' } as const
export type QRLayout = { position: keyof typeof qrPositions, size: number, revision: number }
export const defaultQR: QRLayout = { position: 'left', size: 168, revision: 1 }

export function validQR(value: unknown): value is QRLayout {
  if (typeof value !== 'object' || value === null) return false
  const qr = value as QRLayout
  return Object.hasOwn(qrPositions, qr.position) && Number.isInteger(qr.size) && qr.size >= 120 && qr.size <= 240 &&
    Number.isSafeInteger(qr.revision) && qr.revision > 0
}

export function PublicQR({ preview = false }: { preview?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const target = document.querySelector<HTMLMetaElement>('meta[name="queue-public-url"]')?.content
  useEffect(() => {
    const element = canvas.current
    if (!target || !element) return
    void QRCode.toCanvas(element, target, { width: 720, margin: 4, errorCorrectionLevel: 'M' }).then(() => {
      element.style.removeProperty('width')
      element.style.removeProperty('height')
    }).catch(() => undefined)
  }, [target])
  if (!target) return null
  return <figure className="public-qr">
    <canvas ref={canvas} aria-label={preview ? undefined : 'رمزینهٔ صفحهٔ عمومی نوبت‌ها'}
      aria-hidden={preview || undefined} role={preview ? undefined : 'img'} width="720" height="720" />
    <figcaption>مشاهده نوبت‌ها در گوشی</figcaption>
  </figure>
}

export function QRSettings({ layout, online }: { layout: QRLayout, online: boolean }) {
  const [draft, setDraft] = useState<Omit<QRLayout, 'revision'>>()
  const [confirmed, setConfirmed] = useState<QRLayout>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const latest = confirmed && confirmed.revision > layout.revision ? confirmed : layout
  const displayed = draft ?? latest
  const pending = draft && (draft.size !== latest.size || draft.position !== latest.position)
  const request = useRef(false)
  useEffect(() => {
    if (!online || saving || !pending || !draft) return
    const timer = setTimeout(async () => {
      if (request.current) return
      request.current = true
      setSaving(true)
      try {
        const saved = await api<QRLayout>('admin/display/qr', 'PUT', { ...draft, expected_revision: latest.revision })
        setConfirmed(saved)
        setDraft(current => current === draft ? undefined : current)
        setError('')
      } catch (err) {
        setDraft(current => current === draft ? undefined : current)
        setError(errorMessage(err))
      } finally {
        request.current = false
        setSaving(false)
      }
    }, 140)
    return () => clearTimeout(timer)
  }, [online, saving, pending, draft, latest.revision])

  return <section className="qr-settings" aria-labelledby="qr-title">
    <h2 id="qr-title">رمزینهٔ نمایشگر عمومی</h2>
    <div className="qr-controls">
      <label>جایگاه روی تلویزیون<select value={displayed.position} disabled={!online}
        onChange={event => setDraft({ size: displayed.size, position: event.target.value as QRLayout['position'] })}>
        {Object.entries(qrPositions).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <label>اندازه در Full HD <output>{fa(displayed.size)} پیکسل</output>
        <input type="range" min="120" max="240" step="4" value={displayed.size} disabled={!online}
          onChange={event => setDraft({ position: displayed.position, size: Number(event.target.value) })} />
      </label>
    </div>
    <div className={`qr-preview qr-${displayed.position}`} style={{ '--preview-qr': displayed.size / 3 + 'px' } as React.CSSProperties}>
      <PublicQR preview />
    </div>
    <small role="status">{error || (pending || saving ? 'در حال اعمال روی تلویزیون' : 'تغییرات زنده روی تلویزیون اعمال می‌شوند')}</small>
  </section>
}
