import '@fontsource-variable/vazirmatn'
import './styles.css'
import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft } from 'lucide-react'
import { api, ApiError, errorMessage, normalizeStaffPassword, url, type Action, type Faculty, type Role } from './api'
import { ConfirmQueue, Connection, Counter, Dialog, Feedback, Header, QueueControls } from './common'
import { useCommand, useLive } from './live'
import { PasswordReveal } from './access'
import { Admin } from './admin'
import { prepareStaffInstall, StaffInstall } from './install'
import { TV } from './tv'

function Login({ role, signedIn, note }: { role: Role, signedIn: () => void, note: string }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(note)
  const [legacyPassword, setLegacyPassword] = useState(false)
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
        : { password: normalizeStaffPassword(String(values.get('password') ?? '')) })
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
        <label>{admin ? 'رمز عبور' : 'رمز دانشکده'}<input dir="ltr" name="password" type="password" required maxLength={128} inputMode={admin || legacyPassword ? 'text' : 'numeric'} autoComplete="current-password" /></label>
        {!admin && <button className="quiet legacy-password" type="button" onClick={() => setLegacyPassword(value => !value)}>{legacyPassword ? 'ورود با کد عددی' : 'رمز قدیمی دارم'}</button>}
        {message && <p className="feedback failure" role="status">{message}</p>}
        <button className="primary" disabled={busy}>{busy ? 'در حال ورود' : 'ورود'}<ArrowLeft aria-hidden="true" /></button>
      </form>
    </main>
  </>
}

function Staff({ expired, logout }: { expired: () => void, logout: () => void }) {
  const { faculties, link, palette } = useLive<Faculty>('staff', expired)
  const online = link === 'live'
  const command = useCommand('staff', online, expired)
  const [showAccess, setShowAccess] = useState(false)
  const [confirmation, setConfirmation] = useState<Faculty>()
  const f = faculties[0]
  const send = (faculty: Faculty, action: Action, confirm = false) => command.run({
    path: 'staff/actions', method: 'POST', data: { action, confirm, expected_revision: faculty.revision },
  })
  return <div className="staff-shell">
    <Header logout={logout} compact />
    <main className="staff">
      <header className="page-title">
        {f ? <p>پنل منشی</p> : <h1>نوبت ارائه</h1>}
        <Connection link={link} />
      </header>
      {f && <div className="staff-work">
        <Counter faculty={f} staff colors={palette} heartbeat={online && f.status === 'called'} />
        <section className="staff-actions" aria-label="کنترل نوبت">
          <QueueControls faculty={f} disabled={!online || command.busy || command.pending} role="staff"
            act={action => action === 'next' && f.status !== 'idle' ? setConfirmation(f) : send(f, action)} />
          <Feedback command={command} online={online} />
        </section>
      </div>}
      {f && <section className="staff-tools" aria-label="دسترسی دانشکده">
        <button className="quiet" onClick={() => setShowAccess(true)}>رمز و دسترسی</button>
        <StaffInstall />
      </section>}
      {showAccess && f && <Dialog title="رمز و دسترسی" close={() => setShowAccess(false)}>
        <PasswordReveal endpoint="staff/password/reveal" disabled={!online} expired={expired} />
        <button className="quiet" onClick={() => setShowAccess(false)}>بستن</button>
      </Dialog>}
      {confirmation && <ConfirmQueue faculty={confirmation} action="next" close={() => setConfirmation(undefined)} confirm={() => {
        send(confirmation, 'next', true)
        setConfirmation(undefined)
      }} />}
    </main>
  </div>
}

function Protected({ role, inviteLogin }: { role: Role, inviteLogin: Promise<unknown> | undefined }) {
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
  useEffect(() => {
    if (!inviteLogin) { void check(); return }
    void inviteLogin.then(() => setPhase('panel'), err => {
      setNote(err instanceof ApiError && err.status === 401 ? 'پیوند ورود معتبر نیست. با رمز دانشکده وارد شوید' : errorMessage(err))
      setPhase('login')
    })
  }, [inviteLogin])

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
const role = path === url('staff') ? 'staff' : [url('admin'), url('admin/display')].includes(path) ? 'admin' : null
function exchangeFragment() {
  if (role !== 'staff') return
  const fragment = new URLSearchParams(location.hash.slice(1))
  if (!fragment.has('invite')) return
  history.replaceState(null, '', path)
  const invite = fragment.get('invite')
  if (invite) return api('auth/staff/invite', 'POST', { invite })
}
const root = createRoot(document.getElementById('root')!)
let entry = 0
function render() {
  const inviteLogin = exchangeFragment()
  // The login effect presents any error, including a fast rejection before React mounts.
  void inviteLogin?.catch(() => undefined)
  root.render(role ? <Protected key={entry++} role={role} inviteLogin={inviteLogin} /> : <TV />)
}
if (role === 'staff') {
  prepareStaffInstall()
  window.addEventListener('hashchange', () => {
    if (new URLSearchParams(location.hash.slice(1)).has('invite')) render()
  })
}
render()
