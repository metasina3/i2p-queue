import { ArrowLeft, ArrowUpRight, LogOut, Radio, RadioTower } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { actionLabel, numberText, statusLabel, url, type Action, type Faculty, type PublicFaculty, type Role } from './api'
import type { Commands, Live } from './live'

export function Brand() {
  const eventLogo = document.querySelector<HTMLMetaElement>('meta[name="event-logo"]')?.content === 'true'
  const universityLogo = document.querySelector<HTMLMetaElement>('meta[name="university-logo"]')?.content === 'true'
  return <div className="brand">
    {eventLogo ? <img className="brand-mark" alt="جشنواره ایده تا محصول" src={url('branding/event.png')} /> : <bdi className="brand-mark" dir="ltr">I2P</bdi>}
    <div><strong>ایده تا محصول</strong><small>دانشگاه ارومیه</small></div>
    {universityLogo && <img className="brand-mark" alt="نشان دانشگاه ارومیه" src={url('branding/university.png')} />}
  </div>
}

export function Header({ logout }: { logout?: () => void }) {
  return <header className="shell-header"><Brand />
    <nav aria-label="پیوندهای سامانه">
      <a href={url()}>نمایشگر عمومی <ArrowUpRight aria-hidden="true" /></a>
      {logout && <button className="quiet" onClick={logout}>خروج <LogOut aria-hidden="true" /></button>}
    </nav>
  </header>
}

export function Connection({ link, tv = false }: { link: Live<Faculty>['link'], tv?: boolean }) {
  const text = link === 'live' ? 'ارتباط برقرار است' : link === 'connecting' ? 'در حال اتصال' : 'اتصال قطع شده'
  return <span className={`connection ${link} ${tv ? 'tv-connection' : ''}`} role="status">
    {link === 'live' ? <RadioTower aria-hidden="true" /> : <Radio aria-hidden="true" />}{text}
  </span>
}

export function Counter({ faculty }: { faculty: PublicFaculty }) {
  return <div className={`counter state-${faculty.status}`}>
    <span>شماره جاری</span>
    <strong>{numberText(faculty)}</strong>
    <span className="state-label"><i aria-hidden="true" />{statusLabel[faculty.status]}</span>
  </div>
}

export function Dialog({ title, children, close }: { title: string, children: ReactNode, close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="modal-heading" onCancel={e => { e.preventDefault(); close() }}>
    <h2 id="modal-heading">{title}</h2>
    {children}
  </dialog>
}

export function Feedback({ command, online }: { command: Commands, online: boolean }) {
  if (!command.notice) return null
  return <div className={`feedback ${command.failure ? 'failure' : ''}`} role="status">
    <span>{command.notice}</span>
    {command.pending && <button type="button" className="quiet" disabled={!online || command.busy} onClick={command.retry}>بررسی دوباره درخواست</button>}
  </div>
}

export function QueueControls({ faculty, disabled, role, act }: {
  faculty: Faculty, disabled: boolean, role: Role, act: (action: Action) => void
}) {
  return <div className="queue-controls">
    <button className="primary" disabled={disabled || faculty.number === 999999999} onClick={() => act('next')}>
      {actionLabel.next} <ArrowLeft aria-hidden="true" />
    </button>
    <button disabled={disabled || faculty.status !== 'called'} onClick={() => act('present')}>{actionLabel.present}</button>
    <button className="quiet" disabled={disabled || !faculty.can_undo} onClick={() => act('undo')}>{actionLabel.undo}</button>
    {role === 'admin' && <button className="danger" disabled={disabled || faculty.status === 'idle'} onClick={() => act('reset')}>{actionLabel.reset}</button>}
  </div>
}

export function ConfirmQueue({ faculty, action, confirm, close }: {
  faculty: Faculty, action: 'next' | 'reset', confirm: () => void, close: () => void
}) {
  return <Dialog title={action === 'reset' ? 'شمارنده بازنشانی شود؟' : 'نوبت فعلی جایگزین شود؟'} close={close}>
    <p>{action === 'reset'
      ? <>شماره جاری <bdi>{faculty.name}</bdi> پاک می‌شود و فراخوان بعدی از ۱ آغاز خواهد شد.</>
      : <>نوبت {numberText(faculty)} با نوبت جدید جایگزین می‌شود.</>}</p>
    <div className="buttons"><button className={action === 'reset' ? 'danger solid' : 'primary'} onClick={confirm}>{actionLabel[action]}</button>
      <button onClick={close} autoFocus>انصراف</button></div>
  </Dialog>
}
