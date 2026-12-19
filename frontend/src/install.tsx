import { useEffect, useState } from 'react'
import { Smartphone } from 'lucide-react'
import { url } from './api'
import { Dialog } from './common'

interface NativeInstall extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const standalone = matchMedia('(display-mode: standalone)')
const wasInstalled = () => standalone.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
const dismissKey = 'i2p-install-dismissed:' + url()
let nativeInstall: NativeInstall | undefined
let installed = wasInstalled()

function rememberDismissal() {
  try { localStorage.setItem(dismissKey, '1') } catch { /* Installation also works with storage disabled. */ }
}

export function prepareStaffInstall() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    nativeInstall = event as NativeInstall
    window.dispatchEvent(new Event('i2p-install-change'))
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    rememberDismissal()
    nativeInstall = undefined
    window.dispatchEvent(new Event('i2p-install-change'))
  })
  if (isSecureContext && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register(url('staff-worker.js'), { scope: url('staff'), updateViaCache: 'none' }).catch(() => undefined)
  }
}

function dismissed() {
  try { return localStorage.getItem(dismissKey) === '1' } catch { return false }
}

export function StaffInstall() {
  const [open, setOpen] = useState(false)
  const [suggest, setSuggest] = useState(!dismissed())
  const [isInstalled, setInstalled] = useState(installed)
  const [native, setNative] = useState(nativeInstall)
  const [feedback, setFeedback] = useState('')
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1
  const android = navigator.userAgent.includes('Android')
  const manual = ios ? 'در Safari دکمه اشتراک‌گذاری را بزنید و «افزودن به صفحه اصلی» را انتخاب کنید'
    : android ? 'در Chrome اندروید منوی مرورگر را باز کنید و «نصب برنامه» یا «افزودن به صفحه اصلی» را بزنید'
    : 'اگر مرورگر گزینه نصب برنامه دارد، آن را در نوار نشانی یا منوی مرورگر انتخاب کنید'

  useEffect(() => {
    function update() {
      setInstalled(installed || wasInstalled())
      setNative(nativeInstall)
    }
    update()
    standalone.addEventListener('change', update)
    window.addEventListener('i2p-install-change', update)
    return () => {
      standalone.removeEventListener('change', update)
      window.removeEventListener('i2p-install-change', update)
    }
  }, [])

  function dismiss() {
    rememberDismissal()
    setSuggest(false)
    setOpen(false)
  }

  async function prompt() {
    if (!native) return
    nativeInstall = undefined
    setNative(undefined)
    try {
      const choice = await native.prompt()
      if (choice.outcome === 'accepted') {
        rememberDismissal()
        setInstalled(true)
      }
    } catch { setFeedback('از منوی مرورگر برای نصب استفاده کنید') }
  }

  if (isInstalled) return null
  return <>
    <button className={suggest ? "" : "quiet"} onClick={() => setOpen(true)}><Smartphone aria-hidden="true" />{suggest ? 'افزودن به صفحه اصلی' : 'راهنمای نصب'}</button>
    {open && <Dialog title="افزودن به صفحه اصلی" close={dismiss}>
    <p>{native ? 'پنل منشی را مستقیم از صفحه اصلی باز کنید' : manual}</p>
    {feedback && <small role="status">{feedback}</small>}
    <div className="buttons">
      {native && <button className="primary" onClick={() => void prompt()}>نصب برنامه</button>}
      <button className="quiet" onClick={dismiss}>بستن راهنما</button>
    </div>
    </Dialog>}
  </>
}
