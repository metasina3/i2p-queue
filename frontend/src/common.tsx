import { ArrowLeft, ArrowUpRight, Check, LogOut, Radio, RadioTower, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { actionLabel, attendanceRequired, numberText, roomText, statusLabel, url, type Action, type Faculty, type PublicFaculty, type Role } from './api'
import type { Commands, Live } from './live'
import { numberStyle, type StateColors } from './palette'

export function Brand() {
  return <div className="brand">
    <img className="brand-mark" alt="نشان جشنواره ایده تا محصول" src={url('branding/i2p.webp')} />
    <div><strong>ایده تا محصول</strong><small>دانشگاه ارومیه</small></div>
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

export function Connection({ link }: { link: Live<Faculty>['link'] }) {
  const text = link === 'live' ? 'ارتباط برقرار است' : link === 'connecting' ? 'در حال اتصال' : 'اتصال قطع شده'
  return <span className={`connection ${link}`} role="status">
    {link === 'live' ? <RadioTower aria-hidden="true" /> : <Radio aria-hidden="true" />}{text}
  </span>
}

export function NumberField({ faculty, colors }: { faculty: PublicFaculty, colors: StateColors }) {
  const value = numberText(faculty)
  return <div className="number-field" style={{ ...numberStyle(colors[faculty.status]), '--number-figures': value.length } as CSSProperties}>
    <strong aria-label={statusLabel[faculty.status] + (faculty.number ? '، نوبت ' + value : '')}>{value}</strong>
  </div>
}

export function QueueCard({ pulse, children }: { pulse?: number, children: ReactNode }) {
  const [finished, setFinished] = useState(false)
  const animate = pulse !== undefined && !finished
  return <div className={animate ? 'queue-card queue-heartbeat' : 'queue-card'} onAnimationEnd={event => {
    if (event.target === event.currentTarget && event.animationName === 'queue-heartbeat') setFinished(true)
  }}>{children}</div>
}

export function Counter({ faculty, colors, pulse, staff = false }: {
  faculty: PublicFaculty, colors: StateColors, pulse?: number, staff?: boolean
}) {
  return <div className={`counter state-${faculty.status}`}>
    <QueueCard key={pulse} pulse={pulse}>
      <div className="counter-heading">
        {staff && <h1><bdi>{faculty.name}</bdi></h1>}
        {staff && faculty.presentation_room && <p className="staff-room room-line"><bdi>{roomText(faculty.presentation_room)}</bdi></p>}
        <span className="counter-label">نوبت فعلی</span>
      </div>
      <NumberField faculty={faculty} colors={colors} />
      <span className="state-label"><i aria-hidden="true" />{statusLabel[faculty.status]}</span>
    </QueueCard>
  </div>
}

export function Dialog({ title, children, close, className }: { title: string, children: ReactNode, close: () => void, className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} className={className} aria-labelledby="modal-heading" onCancel={e => { e.preventDefault(); close() }}>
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
  const [blockedAt, setBlockedAt] = useState<number>()
  const awaiting = faculty.status === 'called'
  return <div className="queue-controls">
    <fieldset className="attendance">
      <legend>وضعیت حضور</legend>
      <div className="attendance-options">
        <button type="button" className="attendance-option arrived" aria-pressed={faculty.status === 'presenting'}
          disabled={disabled || !awaiting} onClick={() => act('present')}>
          <span className="attendance-icon"><Check aria-hidden="true" /></span>{actionLabel.present}
        </button>
        <button type="button" className="attendance-option missed" aria-pressed={faculty.status === 'absent'}
          disabled={disabled || !awaiting} onClick={() => act('absent')}>
          <span className="attendance-icon"><X aria-hidden="true" /></span>{actionLabel.absent}
        </button>
      </div>
    </fieldset>
    <button className="primary" disabled={disabled || faculty.number === 999999999} onClick={() => {
      if (awaiting) setBlockedAt(faculty.revision)
      else act('next')
    }}>
      {actionLabel.next} <ArrowLeft aria-hidden="true" />
    </button>
    {awaiting && blockedAt === faculty.revision && <p className="feedback failure" role="status">{attendanceRequired}</p>}
    <button className="quiet" disabled={disabled || !faculty.can_undo} onClick={() => act('undo')}>{actionLabel.undo}</button>
    {role === 'admin' && <button className="danger" disabled={disabled || faculty.status === 'idle'} onClick={() => act('reset')}>{actionLabel.reset}</button>}
  </div>
}

export function ConfirmQueue({ faculty, action, confirm, close }: {
  faculty: Faculty, action: 'next' | 'reset', confirm: () => void, close: () => void
}) {
  return <Dialog title={action === 'reset' ? 'شمارنده بازنشانی شود؟' : 'نوبت فعلی جایگزین شود؟'} close={close}>
    <p>{action === 'reset'
      ? <>نوبت فعلی <bdi>{faculty.name}</bdi> پاک می‌شود و فراخوان بعدی از ۱ آغاز خواهد شد.</>
      : <>نوبت {numberText(faculty)} با نوبت جدید جایگزین می‌شود.</>}</p>
    <div className="buttons"><button className={action === 'reset' ? 'danger solid' : 'primary'} onClick={confirm}>{actionLabel[action]}</button>
      <button onClick={close} autoFocus>انصراف</button></div>
  </Dialog>
}
