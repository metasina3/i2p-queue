import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Clipboard, Download, KeyRound, QrCode } from 'lucide-react'
import QRCode from 'qrcode'
import { api, ApiError, download, errorMessage, fa, type AdminFaculty } from './api'
import { Dialog } from './common'

export const accessTime = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' })

function useAccess(expired: () => void) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState(false)
  const pending = useRef(false)

  function report(text: string, isFailure = false) {
    setNotice(text)
    setFailure(isFailure)
  }

  async function run(task: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    report('')
    try {
      await task()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) expired()
      else report(errorMessage(err), true)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { busy, report, run, feedback: notice && <p className={`feedback${failure ? ' failure' : ''}`} role="status">{notice}</p> }
}

async function copyText(value: string) {
  await navigator.clipboard.writeText(value)
}

export function PasswordReveal({ endpoint, disabled, expired, available }: {
  endpoint: string, disabled: boolean, expired: () => void, available?: boolean
}) {
  const [password, setPassword] = useState('')
  const access = useAccess(expired)
  useEffect(() => { if (disabled) setPassword('') }, [disabled])

  if (available === false) return <p>رمز قدیمی قابل بازیابی نیست. مدیر می‌تواند رمز جدیدی تعیین کند</p>
  return <div className="password-reveal">
    {password && !disabled ? <>
      <output aria-label="رمز دانشکده" className="secret-value" dir="auto">{password}</output>
      <div className="buttons">
        <button onClick={() => void access.run(async () => { await copyText(password); access.report('رمز کپی شد') })}><Clipboard aria-hidden="true" />کپی رمز</button>
        <button className="quiet" onClick={() => { setPassword(''); access.report('') }}>پنهان‌کردن رمز</button>
      </div>
    </> : <button disabled={disabled || access.busy} onClick={() => void access.run(async () => {
      const response = await api<{ password: string }>(endpoint, 'POST')
      setPassword(response.password)
    })}><KeyRound aria-hidden="true" />نمایش رمز دانشکده</button>}
    {access.feedback}
  </div>
}

interface Invite { link: string, expires_at: number }

function InviteCode({ invite, name }: { invite: Invite, name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const access = useAccess(() => {})
  useEffect(() => {
    const element = canvas.current
    let active = true
    if (element) {
      void QRCode.toCanvas(element, invite.link, { width: 320, margin: 4, errorCorrectionLevel: 'M' })
        .then(() => { if (active) setReady(true) }, () => { if (active) setFailed(true) })
    }
    return () => { active = false }
  }, [invite.link])

  return <>
    <div className="invite-print">
      <p className="print-only"><bdi>{name}</bdi></p>
      <canvas ref={canvas} aria-label="رمزینه ورود مستقیم منشی" role="img" hidden={!ready} width={320} height={320} />
      <small>اعتبار تا {accessTime.format(invite.expires_at * 1000)}</small>
    </div>
    {failed && <p role="alert">ساخت تصویر ممکن نشد. پیوند ورود قابل کپی است</p>}
    <div className="buttons">
      <button onClick={() => void access.run(async () => { await copyText(invite.link); access.report('پیوند ورود کپی شد') })}>
        <Clipboard aria-hidden="true" />کپی پیوند ورود</button>
      <button disabled={!ready} onClick={() => canvas.current?.toBlob(blob => { if (blob) downloadBlob(blob, 'faculty-qr.png') })}>
        <Download aria-hidden="true" />دریافت تصویر</button>
      <button disabled={!ready} className="quiet" onClick={() => window.print()}>چاپ</button>
    </div>
    {access.feedback}
  </>
}

export function downloadBlob(blob: Blob, filename: string) {
  const file = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = file
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(file), 1000)
}

export function FacultyQR({ faculty, online, expired, close }: {
  faculty: AdminFaculty, online: boolean, expired: () => void, close: () => void
}) {
  const base = `admin/faculties/${faculty.faculty_id}/invite`
  const [invite, setInvite] = useState<Invite>()
  const access = useAccess(expired)
  const [replace, setReplace] = useState(false)
  const lastExpiry = useRef(faculty.invite_expires_at)
  const issued = faculty.invite_expires_at > Date.now() / 1000

  useEffect(() => {
    if (!online || !faculty.active) { setInvite(undefined); return }
    void access.run(async () => setInvite(await api<Invite>(base + '/show', 'POST')))
  }, [base, online, faculty.active])

  // Never keep a code visibly valid after the server revokes it or rotates it.
  useEffect(() => {
    if (lastExpiry.current !== faculty.invite_expires_at) {
      lastExpiry.current = faculty.invite_expires_at
      if (invite && faculty.invite_expires_at !== invite.expires_at) setInvite(undefined)
    }
  }, [faculty.invite_expires_at, invite])

  return <Dialog title="رمزینه ورود منشی" close={close} className="access-dialog quick-qr-dialog">
    <p className="access-faculty"><bdi>{faculty.name}</bdi></p>
    {invite && online && faculty.active ? <InviteCode key={invite.link} invite={invite} name={faculty.name} /> : <>
      {!online && <p>برای نمایش رمزینه، اتصال لازم است</p>}
      {access.busy && <p role="status">در حال دریافت رمزینه</p>}
      {!access.busy && online && faculty.active && <div className="buttons">
        <button onClick={() => void access.run(async () => setInvite(await api<Invite>(base + '/show', 'POST')))}>نمایش رمزینه</button>
        {issued && <button onClick={() => setReplace(true)}>ساخت رمزینه تازه</button>}
      </div>}
      {replace && <div className="access-confirm" role="group" aria-label="تأیید ساخت رمزینه تازه">
        <p>پیوند قبلی باطل می‌شود. نشست‌های برقرار ادامه دارند.</p>
        <div className="buttons">
          <button disabled={!online || access.busy} className="danger" onClick={() => void access.run(async () => {
            setInvite(await api<Invite>(base, 'POST')); setReplace(false)
          })}>تأیید</button>
          <button onClick={() => setReplace(false)}>انصراف</button>
        </div>
      </div>}
    </>}
    {access.feedback}
    <button className="quiet" onClick={close}>بستن</button>
  </Dialog>
}

export function FacultyAccess({ faculty, online, expired, close, rotate }: {
  faculty: AdminFaculty, online: boolean, expired: () => void, close: () => void, rotate: () => void
}) {
  const base = `admin/faculties/${faculty.faculty_id}`
  const [invite, setInvite] = useState<Invite>()
  const [confirm, setConfirm] = useState<'all' | 'invite' | string>()
  const access = useAccess(expired)
  const disabled = !online || access.busy
  const issued = faculty.invite_expires_at > Date.now() / 1000
  const onlineCount = faculty.sessions.filter(s => s.online).length
  useEffect(() => { if (!online || !faculty.active) setInvite(undefined) }, [online, faculty.active])

  async function revoke(target: string) {
    if (target === 'invite') {
      await api(`${base}/invite`, 'DELETE')
      setInvite(undefined)
      access.report('پیوند ورود باطل شد')
    } else {
      await api(`${base}/sessions${target === 'all' ? '' : '/' + target}`, 'DELETE')
      access.report(target === 'all' ? 'همه نشست‌های دانشکده پایان یافت' : 'نشست پایان یافت')
    }
    setConfirm(undefined)
  }

  return <Dialog title="دسترسی منشیان" close={close} className="access-dialog">
    <p className="access-faculty"><bdi>{faculty.name}</bdi></p>
    <div className="access-grid">
      <section className="access-section" aria-label="نشست‌های منشی">
        <h3>نشست‌های منشی</h3>
        <p aria-live="polite">{fa(faculty.sessions.length)} نشست فعال <span aria-hidden="true">·</span> {online ? `${fa(onlineCount)} متصل` : 'وضعیت اتصال در دسترس نیست'}</p>
        {faculty.sessions.length > 0 && <ul className="session-list">
          {faculty.sessions.map((session, index) => <li key={session.id}>
            <div>
              <strong>نشست {fa(index + 1)} <bdi dir="ltr" className="session-id">{session.id.slice(0, 8)}</bdi></strong>
              <span className={`session-connection${online && session.online ? ' connected' : ''}`}>
                {online ? session.online ? 'متصل' : 'بدون اتصال' : 'نامشخص'}
              </span>
              <small><bdi>{session.client || 'مرورگر نامشخص'}</bdi></small>
              <small>شروع {session.created_at ? accessTime.format(session.created_at * 1000) : 'نامشخص'} · آخرین فعالیت {session.last_seen ? accessTime.format(session.last_seen * 1000) : 'نامشخص'}</small>
            </div>
            <button disabled={disabled} className="danger" onClick={() => setConfirm(session.id)}>خروج نشست</button>
          </li>)}
        </ul>}
        {faculty.sessions.length > 0 && <button className="danger" disabled={disabled} onClick={() => setConfirm('all')}>خروج همه نشست‌ها</button>}
      </section>
      <div>
        <section className="access-section" aria-label="ورود با رمزینه">
          <h3>ورود با رمزینه</h3>
          <p>{issued ? `پیوند فعلی تا ${accessTime.format(faculty.invite_expires_at * 1000)} معتبر است` : 'ساخت پیوند، دسترسی ۲۴ ساعته به این دانشکده می‌دهد'}</p>
          <div className="buttons">
            <button disabled={disabled || !faculty.active} onClick={() => void access.run(async () => {
              setInvite(await api<Invite>(`${base}/invite`, 'POST'))
            })}><QrCode aria-hidden="true" />{issued ? 'ساخت رمزینه تازه' : 'ساخت رمزینه ورود'}</button>
            {issued && !invite && <button disabled={disabled || !faculty.active} onClick={() => void access.run(async () => {
              setInvite(await api<Invite>(`${base}/invite/show`, 'POST'))
            })}>نمایش رمزینه فعلی</button>}
            {issued && <button disabled={disabled} className="danger" onClick={() => setConfirm('invite')}>ابطال پیوند</button>}
          </div>
          {invite && online && faculty.active && <InviteCode key={invite.link} invite={invite} name={faculty.name} />}
        </section>
        <section className="access-section" aria-label="رمز مشترک دانشکده">
          <h3>رمز مشترک دانشکده</h3>
          <PasswordReveal key={faculty.revision} endpoint={`${base}/password/reveal`} disabled={!online} expired={expired} available={faculty.password_available} />
          <button className="quiet" disabled={disabled} onClick={rotate}>تغییر رمز دانشکده</button>
        </section>
      </div>
    </div>
    {confirm && <div className="access-confirm" role="group" aria-label="تأیید ابطال">
      <p>{confirm === 'invite' ? 'پیوند فعلی باطل می‌شود. نشست‌های برقرار ادامه دارند' : confirm === 'all' ? 'همه منشی‌های این دانشکده از سامانه خارج می‌شوند' : 'این نشست از سامانه خارج می‌شود'}</p>
      <div className="buttons">
        <button className="danger solid" disabled={disabled} onClick={() => void access.run(() => revoke(confirm))}>تأیید</button>
        <button onClick={() => setConfirm(undefined)}>انصراف</button>
      </div>
    </div>}
    {access.feedback}
    <button className="quiet" onClick={close}>بستن</button>
  </Dialog>
}

export function CredentialExport({ online, expired, close }: { online: boolean, expired: () => void, close: () => void }) {
  const access = useAccess(expired)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form, (event.nativeEvent as SubmitEvent).submitter)
    const format = values.get('format') === 'xlsx' ? 'xlsx' : 'pdf'
    const password = values.get('password')
    form.reset()
    void access.run(async () => {
      downloadBlob(await download(`admin/credentials/${format}`, { password }), `faculty-credentials.${format}`)
      access.report('دریافت فایل آغاز شد')
    })
  }

  return <Dialog title="خروجی رمزهای دانشکده" close={close}>
    <p>این فایل رمزهای مشترک منشیان را دارد. آن را فقط در اختیار افراد مجاز بگذارید و پس از استفاده حذف کنید.</p>
    <form className="editor-form" onSubmit={submit}>
      <label>رمز فعلی مدیر<input type="password" name="password" dir="ltr" autoComplete="current-password" required maxLength={128} /></label>
      {access.feedback}
      <div className="buttons">
        <button className="primary" disabled={!online || access.busy} name="format" value="pdf"><Download aria-hidden="true" />دریافت <bdi dir="ltr">PDF</bdi></button>
        <button disabled={!online || access.busy} name="format" value="xlsx"><Download aria-hidden="true" />دریافت <bdi dir="ltr">XLSX</bdi></button>
        <button type="button" className="quiet" onClick={close}>بستن</button>
      </div>
    </form>
  </Dialog>
}
