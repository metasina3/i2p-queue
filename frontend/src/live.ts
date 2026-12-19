import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorMessage, type Faculty, type PublicFaculty, type Role } from './api'
import { defaultColors, validPalette, type Palette } from './palette'

type Link = 'connecting' | 'live' | 'offline'
type Pulse = Record<number, number>

function forPublicDisplay<T extends PublicFaculty>(faculties: T[]): T[] {
  return faculties.map(faculty => faculty.status === 'absent' ? { ...faculty, status: 'called' } : faculty)
}

function readCache(key: string) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw || raw.length > 48_000) return
    const { saved, faculties, palette } = JSON.parse(raw)
    if (Date.now() - saved < 24 * 60 * 60_000 && Array.isArray(faculties)) {
      return { faculties: forPublicDisplay(faculties), palette: validPalette(palette) ? palette : undefined }
    }
  } catch { /* The display works with storage disabled. */ }
}

export function useLive<T extends PublicFaculty>(scope?: Role, onExpired?: () => void) {
  const cacheKey = 'i2p-state:' + new URL(document.baseURI).pathname
  const [cached] = useState(() => scope ? undefined : readCache(cacheKey))
  const [faculties, setFaculties] = useState<T[]>(cached?.faculties ?? [])
  const [palette, setPalette] = useState<Palette>(cached?.palette ?? { ...defaultColors, revision: 1 })
  const [link, setLink] = useState<Link>('connecting')
  const [pulse, setPulse] = useState<Pulse>({})
  const [received, setReceived] = useState(false)
  const expired = useRef(onExpired)
  expired.current = onExpired

  useEffect(() => {
    let disposed = false
    let hasSnapshot = false
    let previous: T[] | undefined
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
      previous = undefined
      setPulse({})
      watchdog = setTimeout(() => active.close(), 24_000)

      active.onmessage = event => {
        if (disposed || socket !== active) return
        const packet = JSON.parse(event.data) as { type: string, faculties: T[], palette?: unknown }
        if (packet.type !== 'snapshot' || !Array.isArray(packet.faculties)) return
        const faculties = scope ? packet.faculties : forPublicDisplay(packet.faculties)
        clearTimeout(watchdog)
        watchdog = setTimeout(() => active.close(), 24_000)
        if (scope !== 'admin' && previous) {
          const past = new Map(previous.map(f => [f.faculty_id, f]))
          setPulse(value => {
            const next: Pulse = {}
            for (const f of faculties) {
              if (f.status !== 'called' || !f.call_revision) continue
              const old = past.get(f.faculty_id)
              if ((old && f.call_revision > (old.call_revision ?? 0)) || value[f.faculty_id] === f.call_revision) {
                next[f.faculty_id] = f.call_revision
              }
            }
            return next
          })
        }
        const updatedPalette = validPalette(packet.palette) ? packet.palette : undefined
        if (updatedPalette) setPalette(updatedPalette)
        if (!scope) {
          try {
            const raw = JSON.stringify({ saved: Date.now(), faculties, palette: updatedPalette })
            if (raw.length <= 48_000) localStorage.setItem(cacheKey, raw)
            else localStorage.removeItem(cacheKey)
          } catch { /* A live snapshot is independent of the cache. */ }
        }
        previous = faculties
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

  return { faculties, link, palette, pulse, received }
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
      await api<Faculty>(command.path, command.method, { ...command.data, operation_id: command.id })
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
