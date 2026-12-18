import '@fontsource-variable/vazirmatn'
import './styles.css'
import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft } from 'lucide-react'
import { api, ApiError, errorMessage, numberText, statusLabel, url, type Action, type Faculty, type PublicFaculty, type Role } from './api'
import { Brand, ConfirmQueue, Connection, Counter, Feedback, Header, QueueControls } from './common'
import { useCommand, useLive } from './live'
import { Admin } from './admin'

function TV() {
  const { faculties, link, pulse, received } = useLive<PublicFaculty>()
  const size = faculties.length <= 2 ? 'few' : faculties.length <= 6 ? 'medium' : 'many'
  return <main className="tv">
    <header className="tv-header">
      <Brand />
      <h1>نوبت ارائه</h1>
    </header>
    {faculties.length > 0
      ? <ul className={`tv-grid ${size}`}>
        {faculties.map(f => <li key={f.faculty_id} className={`ticket state-${f.status}`}>
          <h2><bdi>{f.name}</bdi></h2>
          <strong key={pulse[f.faculty_id] ?? 0}
            className={[f.status === 'called' && pulse[f.faculty_id] === f.revision && 'new-call', f.number >= 1_000_000 ? 'digits-long' : f.number >= 1_000 ? 'digits-medium' : ''].filter(Boolean).join(' ')}
            aria-label={statusLabel[f.status] + (f.number ? '، نوبت ' + numberText(f) : '')}>{numberText(f)}</strong>
        </li>)}
      </ul>
      : <div className="tv-empty">{received ? 'دانشکده فعالی برای نمایش وجود ندارد' : link === 'offline' ? 'وضعیت نوبت‌ها در دسترس نیست' : 'در حال دریافت وضعیت نوبت‌ها'}</div>}
    <Connection link={link} tv />
  </main>
}

function Login({ role, signedIn, note }: { role: Role, signedIn: () => void, note: string }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(note)
  const admin = role === 'admin'
  const title = admin ? 'ورود مدیر' : 'ورود منشی'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await api('auth/' + role + '/login', 'POST', admin
        ? { username: values.get('username'), password: values.get('password') }
        : { password: values.get('password') })
      form.reset()
      signedIn()
    } catch (err) {
      setMessage(err instanceof ApiError && err.status === 401
        ? admin ? 'نام کاربری یا رمز عبور درست نیست' : 'رمز دانشکده درست نیست'
        : errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Header />
    <main className="login">
      <div className="login-title"><h1>{title}</h1>
        <p>{admin ? 'مدیریت دانشکده‌ها و نوبت‌های ارائه' : 'فراخوان نوبت‌های ارائه دانشکده'}</p></div>
      <form className="login-form" onSubmit={submit}>
        {admin && <label>نام کاربری<input dir="ltr" name="username" required maxLength={48} autoComplete="username" autoCapitalize="none" spellCheck={false} /></label>}
        <label>{admin ? 'رمز عبور' : 'رمز دانشکده'}<input dir="ltr" name="password" type="password" required maxLength={128} autoComplete="current-password" /></label>
        {message && <p className="feedback failure" role="status">{message}</p>}
        <button className="primary" disabled={busy}>{busy ? 'در حال ورود' : 'ورود'}<ArrowLeft aria-hidden="true" /></button>
      </form>
    </main>
  </>
}

function Staff({ expired, logout }: { expired: () => void, logout: () => void }) {
  const { faculties, link } = useLive<Faculty>('staff', expired)
  const online = link === 'live'
  const command = useCommand('staff', online, expired)
  const [confirmation, setConfirmation] = useState<Faculty>()
  const f = faculties[0]
  const send = (faculty: Faculty, action: Action, confirm = false) => command.run({
    path: 'staff/actions', method: 'POST', data: { action, confirm, expected_revision: faculty.revision },
  })
  return <>
    <Header logout={logout} />
    <main className="staff">
      <header className="page-title"><div><p>پنل منشی</p><h1>{f ? <bdi>{f.name}</bdi> : 'نوبت ارائه'}</h1></div><Connection link={link} /></header>
      {f && <div className="staff-work">
        <Counter faculty={f} />
        <section className="staff-actions" aria-label="کنترل نوبت">
          <h2>کنترل نوبت</h2>
          <QueueControls faculty={f} disabled={!online || command.busy || command.pending} role="staff"
            act={action => action === 'next' && f.status !== 'idle' ? setConfirmation(f) : send(f, action)} />
          <Feedback command={command} online={online} />
        </section>
      </div>}
      {confirmation && <ConfirmQueue faculty={confirmation} action="next" close={() => setConfirmation(undefined)} confirm={() => {
        send(confirmation, 'next', true)
        setConfirmation(undefined)
      }} />}
    </main>
  </>
}

function Protected({ role }: { role: Role }) {
  const [phase, setPhase] = useState<'loading' | 'failure' | 'login' | 'panel'>('loading')
  const [note, setNote] = useState('')
  const [logoutError, setLogoutError] = useState('')

  async function check() {
    setPhase('loading')
    try {
      const me = await api<{ role: Role }>('auth/me')
      setPhase(me.role === role ? 'panel' : 'login')
    } catch (err) {
      setPhase(err instanceof ApiError && err.status === 401 ? 'login' : 'failure')
    }
  }
  useEffect(() => { void check() }, [])

  function expired() {
    setNote('نشست پایان یافته است. دوباره وارد شوید')
    setLogoutError('')
    setPhase('login')
  }
  async function logout() {
    try {
      await api('auth/logout', 'POST')
      setNote('')
      setPhase('login')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) expired()
      else setLogoutError(errorMessage(err))
    }
  }

  if (phase === 'loading' || phase === 'failure') return <>
    <Header /><main className="auth-wait"><h1>{role === 'admin' ? 'پنل مدیر' : 'پنل منشی'}</h1>
      {phase === 'failure' ? <><p role="status">بررسی نشست ممکن نشد</p><button onClick={check}>تلاش دوباره</button></>
        : <p role="status">در حال بررسی نشست</p>}</main>
  </>
  if (phase === 'login') return <Login role={role} note={note} signedIn={() => { setLogoutError(''); setPhase('panel') }} />
  return <>
    {logoutError && <p className="logout-error feedback failure" role="alert">{logoutError}</p>}
    {role === 'staff' ? <Staff expired={expired} logout={logout} /> : <Admin expired={expired} logout={logout} />}
  </>
}

const path = window.location.pathname
const role = path === url('staff') ? 'staff' : path === url('admin') ? 'admin' : null
createRoot(document.getElementById('root')!).render(role ? <Protected role={role} /> : <TV />)
