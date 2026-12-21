import { Building2, ClipboardList, Download, PanelsTopLeft, Palette, Plus, QrCode, RefreshCw } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { actionLabel, api, ApiError, asciiDigits, errorMessage, fa, numberText, roomText, statusLabel, url, type Action, type AdminFaculty, type Faculty, type QueueEvent } from './api'
import { ConfirmQueue, Connection, Counter, Dialog, Feedback, Header, QueueControls } from './common'
import { CredentialExport, FacultyAccess, FacultyQR } from './access'
import { QRSettings } from './publicqr'
import { DisplaySettings } from './display'
import { TVTextSettings } from './tv-text-settings'
import { Reports } from './reports'
import { QueueTimeline } from './timeline'
import { numberStyle, type StateColors } from './palette'
import { useCommand, useLive, type Commands } from './live'

type Section = 'faculties' | 'timeline' | 'events' | 'reports'
type Editor = { kind: 'create' } | { kind: 'edit' | 'password' | 'queue' | 'access' | 'qr' | 'archive' | 'restore', faculty: Faculty }
const eventTime = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' })

function randomPIN() {
  // Rejection sampling avoids modulo bias; all six-digit strings are valid.
  const value = new Uint32Array(1)
  do { crypto.getRandomValues(value) } while (value[0] >= 4294000000)
  return String(value[0] % 1000000).padStart(6, '0')
}

function asPosition(value: string) {
  const adjusted = value.trim().replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15))
  return /^\d{1,4}$/.test(adjusted) ? Number(adjusted) : 0
}

function Absences({ faculty, colors }: { faculty: AdminFaculty, colors: StateColors }) {
  const [expanded, setExpanded] = useState(false)
  const all = faculty.absences ?? []
  if (all.length === 0) return <p className="muted">بدون غایب</p>
  return <div className="absence-summary" aria-label="غایبین امروز">
    <small>{fa(all.length)} غایب</small>
    <ul className="absence-numbers">{(expanded ? all : all.slice(0, 8)).map(ticket =>
      <li key={ticket.id} style={numberStyle(colors.absent)}>{fa(ticket.number)}</li>)}</ul>
    {all.length > 8 && <button className="quiet" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      {expanded ? 'نمایش کمتر' : 'همهٔ شماره‌ها'}
    </button>}
  </div>
}

export function Admin({ expired, logout }: { expired: () => void, logout: () => void }) {
  const live = useLive<AdminFaculty>('admin', expired)
  const online = live.link === 'live'
  const command = useCommand('admin', online, expired)
  const display = window.location.pathname === url('admin/display')
  const [section, setSection] = useState<Section>(window.location.hash === '#events' ? 'events' : window.location.hash === '#timeline' ? 'timeline' : window.location.hash === '#reports' ? 'reports' : 'faculties')
  const [archived, setArchived] = useState(false)
  const [focusedFaculty, setFocusedFaculty] = useState<number>()
  const roster = live.faculties.filter(f => Boolean(f.archived_at) === archived)
  const [exportOpen, setExportOpen] = useState(false)
  const [editor, setEditor] = useState<Editor>()
  const [events, setEvents] = useState<QueueEvent[]>([])
  const [eventError, setEventError] = useState('')
  const [eventLoading, setEventLoading] = useState(false)
  const [confirmation, setConfirmation] = useState<{ faculty: Faculty, action: 'next' | 'reset' }>()
  const historyVersion = live.faculties.map(f => f.faculty_id + ':' + f.revision).join(',')
  const blocked = !online || command.busy || command.pending

  useEffect(() => {
    if (display || section !== 'events' || !online) return
    let disposed = false
    setEventLoading(true)
    setEventError('')
    api<QueueEvent[]>('admin/events').then(data => {
      if (!disposed) setEvents(data)
    }).catch(err => {
      if (disposed) return
      if (err instanceof ApiError && err.status === 401) expired()
      else setEventError(errorMessage(err))
    }).finally(() => { if (!disposed) setEventLoading(false) })
    return () => { disposed = true }
  }, [display, section, online, historyVersion, expired])

  const selected = editor && editor.kind !== 'create' && live.faculties.find(f => f.faculty_id === editor.faculty.faculty_id)
  const suggestedPosition = Math.min(9999, Math.max(0, ...live.faculties.map(f => f.position)) + 1)

  function action(faculty: Faculty, operation: Action, confirm = false) {
    command.run({
      method: 'POST', path: `admin/faculties/${faculty.faculty_id}/actions`,
      data: { action: operation, confirm, expected_revision: faculty.revision },
    })
  }
  function facultyActions(f: AdminFaculty) {
    return <div className="row-actions">
      <button disabled={blocked || !!f.archived_at} onClick={() => setEditor({ kind: 'queue', faculty: f })}>نوبت</button>
      <button disabled={blocked} onClick={() => setEditor({ kind: 'edit', faculty: f })}>ویرایش</button>
      <button disabled={blocked} onClick={() => setEditor({ kind: 'access', faculty: f })}>دسترسی</button>
      <button className="qr-shortcut" title="نمایش QR Code" aria-label="نمایش QR Code" disabled={blocked || !f.active}
        onClick={() => setEditor({ kind: 'qr', faculty: f })}><QrCode aria-hidden="true" /></button>
      <button onClick={() => { setFocusedFaculty(f.faculty_id); setSection('timeline') }}>تاریخچه</button>
      <button onClick={() => { setFocusedFaculty(f.faculty_id); setSection('reports') }}>گزارش</button>
      <button className={f.archived_at ? undefined : 'danger'} disabled={blocked}
        onClick={() => setEditor({ kind: f.archived_at ? 'restore' : 'archive', faculty: f })}>
        {f.archived_at ? 'بازیابی' : 'حذف'}
      </button>
    </div>
  }
  return <>
    <Header logout={logout} />
    <div className="admin">
      <aside className="admin-side">
        <span>پنل مدیر</span>
        <nav aria-label="بخش‌های مدیریت">
          {display ? <>
            <a href={url('admin')}><Building2 aria-hidden="true" />دانشکده‌ها</a>
            <a href={url('admin') + '#timeline'}><PanelsTopLeft aria-hidden="true" />نمای زنده نوبت‌ها</a>
            <a href={url('admin') + '#reports'}><Download aria-hidden="true" />گزارش‌ها و خروجی</a>
            <a href={url('admin') + '#events'}><ClipboardList aria-hidden="true" />تاریخچه نوبت‌ها</a>
          </> : <>
            <button className={section === 'faculties' ? 'current' : 'quiet'} aria-current={section === 'faculties' ? 'page' : undefined}
              onClick={() => setSection('faculties')}><Building2 aria-hidden="true" />دانشکده‌ها</button>
            <button className={section === 'timeline' ? 'current' : 'quiet'} aria-current={section === 'timeline' ? 'page' : undefined}
              onClick={() => { setFocusedFaculty(undefined); setSection('timeline') }}><PanelsTopLeft aria-hidden="true" />نمای زنده نوبت‌ها</button>
            <button className={section === 'reports' ? 'current' : 'quiet'} aria-current={section === 'reports' ? 'page' : undefined}
              onClick={() => { setFocusedFaculty(undefined); setSection('reports') }}><Download aria-hidden="true" />گزارش‌ها و خروجی</button>
            <button className={section === 'events' ? 'current' : 'quiet'} aria-current={section === 'events' ? 'page' : undefined}
              onClick={() => setSection('events')}><ClipboardList aria-hidden="true" />تاریخچه نوبت‌ها</button>
          </>}
          <a href={url('admin/display')} className={display ? 'current' : undefined} aria-current={display ? 'page' : undefined}>
            <Palette aria-hidden="true" />تنظیمات نمایش
          </a>
        </nav>
      </aside>
      <main className="admin-main">
        <header className="page-title">
          <h1>{display ? 'تنظیمات نمایش' : section === 'faculties' ? 'دانشکده‌ها' : section === 'timeline' ? 'نمای زنده نوبت‌ها' : section === 'reports' ? 'گزارش‌ها و خروجی' : 'تاریخچه نوبت‌ها'}</h1><Connection link={live.link} />
        </header>
        {display ? <><DisplaySettings palette={live.palette} online={online} expired={expired} />
          <TVTextSettings layout={live.tvText} colors={live.palette} online={online} expired={expired} />
          <QRSettings layout={live.qr} online={online} /></> : section === 'timeline' ? <QueueTimeline key={focusedFaculty} facultyActions={facultyActions} faculties={live.faculties} colors={live.palette} online={online} received={live.received}
          revision={historyVersion} today={live.day} initialFaculty={focusedFaculty} expired={expired} /> : section === 'reports'
          ? <Reports faculties={live.faculties} today={live.day} initialFaculty={focusedFaculty} online={online} /> : section === 'faculties' ? <>
          <div className="list-toolbar">
            <p>{live.received ? `${fa(live.faculties.filter(f => f.active).length)} از ${fa(live.faculties.length)} دانشکده فعال` : 'در انتظار وضعیت دانشکده‌ها'}</p>
            <div className="buttons">
              <button aria-pressed={archived} onClick={() => setArchived(value => !value)}>{archived ? 'فهرست دانشکده‌ها' : 'بایگانی‌شده‌ها'}</button>
              <button className="primary" disabled={blocked} onClick={() => setEditor({ kind: 'create' })}>
                <Plus aria-hidden="true" />افزودن دانشکده</button>
              <button disabled={blocked || live.faculties.length === 0} onClick={() => setExportOpen(true)}>
                <Download aria-hidden="true" />خروجی رمزها</button>
            </div>
          </div>
          {roster.length > 0 && <div className="faculty-table">
            <div className="faculty-table-head" aria-hidden="true"><span>دانشکده</span><span>غایبین امروز</span><span>مدیریت</span></div>
            <ul aria-label="فهرست دانشکده‌ها">
              {roster.map(f => <li className="faculty-row" key={f.faculty_id} data-faculty={f.faculty_id}>
                <div className="faculty-name">
                  <div><strong><bdi>{f.name}</bdi></strong>
                    {f.presentation_room && <small className="faculty-room"><bdi>{roomText(f.presentation_room)}</bdi></small>}
                  </div><small>{f.archived_at ? 'بایگانی‌شده' : f.active ? 'فعال' : 'غیرفعال'} · {fa(f.sessions.length)} نشست · ترتیب {fa(f.position)}</small>
                </div>
                <Absences faculty={f} colors={live.palette} />
                {facultyActions(f)}
              </li>)}
            </ul>
          </div>}
          {live.received && roster.length === 0 && <p className="empty-panel">{archived ? 'دانشکده‌ای در بایگانی نیست' : 'دانشکده‌ای در فهرست نیست'}</p>}
          {!editor && !confirmation && <Feedback command={command} online={online} />}
        </> : <>
          {eventError && <p className="feedback failure" role="alert">{eventError}</p>}
          {eventLoading && events.length === 0 && <p role="status">در حال دریافت تاریخچه</p>}
          {!eventError && !eventLoading && !online && events.length === 0 && <p role="status">دریافت تاریخچه به اتصال نیاز دارد</p>}
          {online && !eventLoading && !eventError && events.length === 0 && <p className="empty-panel">هنوز تغییری ثبت نشده است</p>}
          {events.length > 0 && <ul className="events" aria-label="تاریخچه نوبت‌ها">{events.map(event => <li key={event.id}>
            <strong><bdi>{event.name}</bdi></strong><span>{actionLabel[event.action]}</span>
            <span>{event.number ? fa(event.number) : '—'} · {statusLabel[event.status]}</span>
            <time dateTime={new Date(event.created_at * 1000).toISOString()}>{eventTime.format(event.created_at * 1000)}</time>
          </li>)}</ul>}
        </>}
      </main>
    </div>
    {exportOpen && <CredentialExport online={online} expired={expired} close={() => setExportOpen(false)} />}
    {editor && (editor.kind === 'create' || editor.kind === 'edit' || editor.kind === 'password') && <FacultyForm editor={editor} initialPosition={suggestedPosition}
      command={command} online={online} close={() => setEditor(undefined)} />}
    {(editor?.kind === 'archive' || editor?.kind === 'restore') && selected &&
      <Dialog title={editor.kind === 'archive' ? 'دانشکده بایگانی شود؟' : 'دانشکده بازیابی شود؟'} close={() => setEditor(undefined)}>
        <p><bdi>{selected.name}</bdi>{editor.kind === 'archive'
          ? ' از نمایشگر حذف می‌شود، نشست‌ها و رمزینهٔ ورود باطل می‌شوند و تاریخچه باقی می‌ماند.'
          : ' دوباره در فهرست فعال‌ها و نمایشگر قرار می‌گیرد.'}</p>
        <div className="buttons"><button className={editor.kind === 'archive' ? 'danger solid' : 'primary'} disabled={blocked} onClick={() => {
          command.run({ method: 'POST', path: `admin/faculties/${selected.faculty_id}/${editor.kind}`,
            data: { expected_revision: selected.revision, confirm: true }, onComplete: () => setEditor(undefined) })
        }}>{editor.kind === 'archive' ? 'بایگانی دانشکده' : 'بازیابی دانشکده'}</button>
          <button onClick={() => setEditor(undefined)}>انصراف</button></div>
        <Feedback command={command} online={online} />
      </Dialog>}
    {editor?.kind === 'access' && selected && <FacultyAccess faculty={selected} online={online} expired={expired}
      close={() => setEditor(undefined)} rotate={() => setEditor({ kind: 'password', faculty: selected })} />}
    {editor?.kind === 'qr' && selected && <FacultyQR key={selected.faculty_id} faculty={selected} online={online} expired={expired} close={() => setEditor(undefined)} />}
    {editor?.kind === 'queue' && selected && !confirmation && <Dialog title="کنترل نوبت دانشکده" close={() => setEditor(undefined)}>
      <p><bdi>{selected.name}</bdi></p>
      <Counter faculty={selected} colors={live.palette} />
      <QueueControls faculty={selected} role="admin" disabled={blocked}
        act={op => op === 'reset' || (op === 'next' && selected.status !== 'idle') ? setConfirmation({ faculty: selected, action: op }) : action(selected, op)} />
      <Feedback command={command} online={online} />
      <button className="quiet" onClick={() => setEditor(undefined)}>بستن</button>
    </Dialog>}
    {confirmation && <ConfirmQueue faculty={confirmation.faculty} action={confirmation.action}
      close={() => setConfirmation(undefined)} confirm={() => {
        action(confirmation.faculty, confirmation.action, true)
        setConfirmation(undefined)
      }} />}
  </>
}

function FacultyForm({ editor, initialPosition, command, online, close }: {
  editor: Editor, initialPosition: number, command: Commands, online: boolean, close: () => void
}) {
  const faculty = editor.kind === 'create' ? undefined : editor.faculty
  const editingPassword = editor.kind === 'password'
  const [active, setActive] = useState(faculty?.active ?? true)
  const [confirmDisable, setConfirmDisable] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [pin, setPIN] = useState('')
  const needsPassword = editingPassword || editor.kind === 'create'
  const title = editingPassword ? 'تغییر رمز دانشکده' : faculty ? 'ویرایش دانشکده' : 'افزودن دانشکده'

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    const position = asPosition(String(values.get('position') ?? ''))
    const password = asciiDigits(String(values.get('password') ?? ''))
    const room = String(values.get('presentation_room') ?? '')
    if (!editingPassword && position < 1) {
      setFeedback('ترتیب نمایش باید عددی بین ۱ و ۹۹۹۹ باشد')
      return
    }
    if (!editingPassword && [...room.trim()].length > 80) {
      setFeedback('محل ارائه حداکثر ۸۰ نویسه باشد')
      return
    }
    if (needsPassword && !/^[0-9]{6}$/.test(password)) {
      setFeedback('رمز دانشکده باید دقیقاً ۶ رقم باشد')
      return
    }
    if (faculty?.active && !active && !editingPassword && !confirmDisable) {
      setFeedback('غیرفعال‌کردن دانشکده را تأیید کنید')
      return
    }
    setFeedback('')
    const path = faculty ? `admin/faculties/${faculty.faculty_id}` : 'admin/faculties'
    const revision = faculty?.revision ?? 0
    command.run({
      path: editingPassword ? path + '/password' : path,
      method: editor.kind === 'edit' ? 'PATCH' : 'POST',
      data: editingPassword ? { password, expected_revision: revision } : {
        name: values.get('name'), presentation_room: room, position, active, confirm: confirmDisable, expected_revision: revision, ...(needsPassword ? { password } : {}),
      },
      onComplete: close,
    })
  }

  return <Dialog title={title} close={close}>
    {faculty && editingPassword && <p><bdi>{faculty.name}</bdi> · نشست‌های منشی پایان می‌یابند و پیوند ورود باطل می‌شود</p>}
    <form className="editor-form" onSubmit={submit}>
      {!editingPassword && <>
        <label>نام دانشکده<input name="name" required maxLength={80} defaultValue={faculty?.name} /></label>
        <label>محل ارائه / اتاق
          <input name="presentation_room" dir="auto" defaultValue={editor.kind === 'create' ? 'اتاق ' : faculty?.presentation_room ?? ''}
            aria-describedby="room-hint" />
        </label>
        <small id="room-hint" className="room-hint">اختیاری، مانند «اتاق ۱۰۱» یا «سالن جلسات»</small>
        <label>ترتیب نمایش<input name="position" inputMode="numeric" required maxLength={4} defaultValue={fa(faculty?.position ?? initialPosition)} /></label>
      </>}
      {needsPassword && <div>
        <label>{editingPassword ? 'رمز جدید' : 'رمز دانشکده'}
          <input dir="ltr" name="password" type="text" inputMode="numeric" autoComplete="off" spellCheck={false} required minLength={6} maxLength={6}
            pattern="[0-9]{6}" value={pin} onChange={event => setPIN(asciiDigits(event.target.value).slice(0, 6))} aria-describedby="credential-hint" />
        </label>
        <small id="credential-hint">۶ رقم، یکتا برای هر دانشکده</small>
        <div className="pin-generator"><button type="button" disabled={!online || command.busy || command.pending} onClick={() => setPIN(randomPIN())}>
          <RefreshCw aria-hidden="true" />تولید رمز تصادفی</button></div>
      </div>}
      {!editingPassword && <>
        <label className="checkbox"><input type="checkbox" disabled={!!faculty?.archived_at} checked={active} onChange={event => {
          setActive(event.target.checked)
          setConfirmDisable(false)
        }} />نمایش دانشکده و دسترسی منشی فعال باشد</label>
        {faculty?.active && !active && <label className="checkbox warning"><input type="checkbox" checked={confirmDisable}
          onChange={e => setConfirmDisable(e.target.checked)} />حذف از نمایشگر و پایان نشست‌های منشی را تأیید می‌کنم</label>}
      </>}
      {feedback && <p className="feedback failure" role="alert">{feedback}</p>}
      <Feedback command={command} online={online} />
      <div className="buttons"><button className="primary" disabled={!online || command.busy || command.pending}>
        {editor.kind === 'create' ? 'افزودن' : 'ذخیره'}</button>
        <button type="button" onClick={close}>انصراف</button></div>
    </form>
  </Dialog>
}
