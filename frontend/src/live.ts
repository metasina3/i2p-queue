import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorMessage, type Faculty, type PublicFaculty, type Role } from './api'
import { todayKey } from './dates'
import { defaultQR, validQR, type QRLayout } from './publicqr'
import { defaultTextSizes, validTVText, type TVTextLayout } from './tv-text'
import { defaultColors, validPalette, type Palette } from './palette'

type Link = 'connecting' | 'live' | 'offline'

function forPublicDisplay<T extends PublicFaculty>(faculties: T[]): T[] {
  return faculties.map(faculty => faculty.status === 'absent' ? { ...faculty, status: 'called' } : faculty)
}

function readCache(key: string) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw || raw.length > 48_000) return
    const { saved, day, faculties, palette, qr, tvText } = JSON.parse(raw)
    if (Date.now() - saved < 24 * 60 * 60_000 && Array.isArray(faculties)) {
      // Older versions cached a cumulative queue without a reliable workday.
      if (typeof day !== 'string') return
      return {
        day, faculties: forPublicDisplay(faculties),
        palette: validPalette(palette) ? palette : undefined,
        qr: validQR(qr) ? qr : undefined,
        tvText: validTVText(tvText) ? tvText : undefined,
      }
    }
  } catch { /* The display works with storage disabled. */ }
}

export function useLive<T extends PublicFaculty>(scope?: Role, onExpired?: () => void) {
  const cacheKey = 'i2p-state:' + new URL(document.baseURI).pathname
  const [cached] = useState(() => scope ? undefined : readCache(cacheKey))
  const [faculties, setFaculties] = useState<T[]>(cached?.faculties ?? [])
  const [palette, setPalette] = useState<Palette>(cached?.palette ?? { ...defaultColors, revision: 1 })
  const [qr, setQR] = useState<QRLayout>(cached?.qr ?? defaultQR)
  const [tvText, setTVText] = useState<TVTextLayout>(cached?.tvText ?? { ...defaultTextSizes, revision: 1 })
  const [localDay, setLocalDay] = useState(todayKey)
  const [snapshotDay, setSnapshotDay] = useState(cached?.day ?? localDay)
  const [link, setLink] = useState<Link>('connecting')
  const [received, setReceived] = useState(false)
  const expired = useRef(onExpired)
  expired.current = onExpired

  useEffect(() => {
    const refresh = () => setLocalDay(todayKey())
    const interval = window.setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  useEffect(() => {
    let disposed = false
    let hasSnapshot = false
    let tries = 0
    let socket: WebSocket | undefined
    let retry: ReturnType<typeof setTimeout>
    let watchdog: ReturnType<typeof setTimeout>

    function reconnect(delay: number) {
      clearTimeout(retry)
      retry = setTimeout(connect, delay)
    }

    function connect() {
      if (disposed || !navigator.onLine || socket) return
      const endpoint = new URL('ws', document.baseURI)
      endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
      if (scope) endpoint.searchParams.set('scope', scope)
      const active = new WebSocket(endpoint)
      socket = active
      watchdog = setTimeout(() => active.close(), 24_000)

      active.onmessage = event => {
        if (disposed || socket !== active) return
        const packet = JSON.parse(event.data) as { type: string, faculties: T[], day?: string, palette?: unknown, qr?: unknown, tv_text?: unknown }
        if (packet.type !== 'snapshot' || !Array.isArray(packet.faculties)) return
        const faculties = scope ? packet.faculties : forPublicDisplay(packet.faculties)
        clearTimeout(watchdog)
        watchdog = setTimeout(() => active.close(), 24_000)
        const day = packet.day ?? todayKey()
        setSnapshotDay(day)
        setLocalDay(todayKey())
        const updatedQR = validQR(packet.qr) ? packet.qr : undefined
        if (updatedQR) setQR(updatedQR)
        const updatedText = validTVText(packet.tv_text) ? packet.tv_text : undefined
        if (updatedText) setTVText(updatedText)
        const updatedPalette = validPalette(packet.palette) ? packet.palette : undefined
        if (updatedPalette) setPalette(updatedPalette)
        if (!scope) {
          try {
            const raw = JSON.stringify({ saved: Date.now(), day, faculties, palette: updatedPalette, qr: updatedQR, tvText: updatedText })
            if (raw.length <= 48_000) localStorage.setItem(cacheKey, raw)
            else localStorage.removeItem(cacheKey)
          } catch { /* A live snapshot is independent of the cache. */ }
        }
        hasSnapshot = true
        tries = 0
        setFaculties(faculties)
        setReceived(true)
        setLink('live')
      }
      active.onclose = event => {
        if (disposed || socket !== active) return
        socket = undefined
        clearTimeout(watchdog)
        setLink('offline')
        if (event.code === 4401 && scope) {
          expired.current?.()
          return
        }
        const delay = Math.min(12_000, 500 * 2 ** Math.min(tries++, 5))
        reconnect(delay * (0.75 + Math.random() * 0.5))
      }
    }

    function offline() {
      clearTimeout(retry)
      clearTimeout(watchdog)
      const previousSocket = socket
      socket = undefined
      previousSocket?.close()
      setLink('offline')
    }

    function online() {
      if (!socket) {
        setLink(hasSnapshot ? 'offline' : 'connecting')
        reconnect(0)
      }
    }

    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    if (!navigator.onLine) offline()
    else connect()
    return () => {
      disposed = true
      clearTimeout(retry)
      clearTimeout(watchdog)
      socket?.close()
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [scope, cacheKey])

  const previousDay = snapshotDay < localDay
  const visible = previousDay ? faculties.map(f => ({
    ...f, number: 0, status: 'idle' as const, awaiting_attendance: false, can_undo: false, absences: [],
  })) : faculties
  return { faculties: visible, link: previousDay && link === 'live' ? 'connecting' as const : link, palette, qr, tvText, received, day: previousDay ? localDay : snapshotDay }
}

interface Command {
  path: string
  method: 'POST' | 'PATCH'
  data: object
  onComplete?: () => void
}

export function useCommand(role: Role, online: boolean, onExpired: () => void) {
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<(Command & { id: string }) | null>(null)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState(false)
  const inFlight = useRef(false)
  const expiry = useRef(onExpired)
  expiry.current = onExpired

  useEffect(() => {
    if (!online || !pending) return
    let disposed = false
    api<Faculty>(role + '/operations/' + pending.id).then(() => {
      if (disposed) return
      setPending(null)
      setFailure(false)
      setNotice('تغییر ثبت شد')
      pending.onComplete?.()
    }).catch(err => {
      if (disposed) return
      if (err instanceof ApiError && err.status === 401) expiry.current()
    })
    return () => { disposed = true }
  }, [role, online, pending])

  async function send(command: Command & { id: string }) {
    if (!online || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setNotice('')
    try {
      await api<Faculty>(command.path, command.method, { ...command.data, operation_id: command.id }, true)
      setPending(null)
      setFailure(false)
      setNotice('تغییر ثبت شد')
      command.onComplete?.()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        expiry.current()
      } else if (err instanceof ApiError && err.status < 500) {
        setFailure(true)
        setPending(null)
        setNotice(errorMessage(err))
      } else {
        setFailure(true)
        setPending(command)
        setNotice('نتیجه هنوز مشخص نیست. در صورت نیاز همین درخواست را دوباره بررسی کنید')
      }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return {
    busy,
    pending: Boolean(pending),
    notice,
    failure,
    run: (command: Command) => {
      if (!pending) void send({ ...command, id: crypto.randomUUID() })
    },
    retry: () => { if (pending) void send(pending) },
  }
}

export type Live<T extends PublicFaculty> = ReturnType<typeof useLive<T>>
export type Commands = ReturnType<typeof useCommand>
