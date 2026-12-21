import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Radio, Signal } from 'lucide-react'
import { roomText, url, type PublicFaculty } from './api'
import { useLive } from './live'
import { NumberField, QueueCard } from './common'
import { numberStyle, type StateColors } from './palette'
import { PublicQR } from './publicqr'
import './tv.css'

interface BoardSize {
  width: number
  height: number
  gap: number
}

function fitGrid(count: number, { width, height, gap }: BoardSize) {
  let best = { columns: 1, width, height, score: -Infinity }
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns)
    // Reserve room for two neighboring cards to pulse at the same time.
    const cellWidth = Math.min((width - (columns - 1) * gap) / columns, width / (columns + (columns - 1) * 0.05))
    const cellHeight = Math.min((height - (rows - 1) * gap) / rows, height / (rows + Math.max(1, rows - 1) * 0.05))
    if (cellWidth <= 0 || cellHeight <= 0) continue

    // The width accommodates faculty names while the height accommodates the number
    // and name together. Both dimensions can limit readability.
    const emptyShare = (columns * rows - count) / (columns * rows)
    const score = Math.min(cellWidth / 1.65, cellHeight) * (1 - 0.1 * emptyShare)
    if (score > best.score) best = { columns, width: cellWidth, height: cellHeight, score }
  }

  // Cap elongated cards for sparse boards. Round down to CSS layout units so
  // a complete row can never wrap because of subpixel rounding.
  const tileWidth = Math.floor(Math.min(best.width, best.height * 2.4) * 64) / 64
  const tileHeight = Math.floor(Math.min(best.height, best.width * 0.92) * 64) / 64
  const columnGap = Math.max(gap, tileWidth * 0.05)
  const rowGap = Math.max(gap, tileHeight * 0.05)
  return {
    '--tv-column-gap': `${columnGap}px`,
    '--tv-row-gap': `${rowGap}px`,
    '--tv-tile-width': `${tileWidth}px`,
    '--tv-tile-height': `${tileHeight}px`,
    '--tv-grid-width': `${Math.ceil(tileWidth * best.columns + columnGap * (best.columns - 1))}px`,
  } as CSSProperties
}

function fitLabel(label: HTMLElement | null) {
  const slot = label?.parentElement
  if (!label || !slot) return
  label.style.removeProperty('font-size')
  const ceiling = slot.getBoundingClientRect().height
  const text = document.createRange()
  text.selectNodeContents(label)
  if (ceiling === 0 || text.getBoundingClientRect().height <= ceiling) return

  // Fit the measured line breaks using the actual local font and label width.
  let low = 1
  let high = Number.parseFloat(getComputedStyle(label).fontSize)
  for (let step = 0; step < 8; step++) {
    const probe = (low + high) / 2
    label.style.fontSize = `${probe}px`
    if (text.getBoundingClientRect().height <= ceiling) low = probe
    else high = probe
  }
  label.style.fontSize = `${Math.floor(low * 4) / 4}px`
}

function Ticket({ faculty, colors, heartbeat, size, count, fontsReady }: {
  faculty: PublicFaculty
  colors: StateColors
  heartbeat: boolean
  size: BoardSize | undefined
  count: number
  fontsReady: boolean
}) {
  const title = useRef<HTMLHeadingElement>(null)
  const room = useRef<HTMLParagraphElement>(null)
  const place = faculty.presentation_room && roomText(faculty.presentation_room)

  useLayoutEffect(() => {
    fitLabel(title.current)
    fitLabel(room.current)
  }, [faculty.name, place, size, count, fontsReady])

  return <li className={`ticket state-${faculty.status}`}>
    <QueueCard heartbeat={heartbeat}>
      <div className={`tv-info${place ? ' has-room' : ''}`}>
        <div className="tv-label"><h2 ref={title}><bdi>{faculty.name}</bdi></h2></div>
        {place && <div className="tv-label room-line"><p className="tv-room" ref={room}><bdi>{place}</bdi></p></div>}
      </div>
      <NumberField faculty={faculty} colors={colors} />
    </QueueCard>
  </li>
}

export function TV() {
  const { faculties, link, palette, received, qr } = useLive<PublicFaculty>()
  const board = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<BoardSize>()
  const [fontsReady, setFontsReady] = useState(false)
  const grid = size && faculties.length > 0 ? fitGrid(faculties.length, size) : undefined
  const message = link === 'live' ? 'ارتباط برقرار است' : link === 'offline' ? 'اتصال قطع شده' : 'در حال اتصال'

  useLayoutEffect(() => {
    const element = board.current
    if (!element) return
    function measure() {
      if (!element) return
      const { width, height } = element.getBoundingClientRect()
      const gap = Number.parseFloat(getComputedStyle(element).columnGap)
      setSize(old => old?.width === width && old.height === height && old.gap === gap ? old : { width, height, gap })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    void document.fonts.ready.then(() => setFontsReady(true))
  }, [])

  return <main className={`tv qr-${qr.position}`} style={{ '--public-qr-size': `clamp(92px, ${qr.size / 10.8}vmin, ${qr.size * 2}px)` } as CSSProperties}>
    <header className="tv-header">
      <img className="tv-event-mark" alt="نشان جشنواره ایده تا محصول" src={url('branding/i2p.webp')} />
      <h1>ایده تا محصول دانشگاه ارومیه</h1>
      <div className="tv-partner-marks">
        <img alt="نشان دانشگاه ارومیه" src={url('branding/university.webp')} />
        <img alt="نشان پردیس علم و فناوری" src={url('branding/campus.webp')} />
      </div>
    </header>
    <div className="tv-board" ref={board}>
      {faculties.length > 0
        ? <ul className="tv-grid" style={grid}>
          {faculties.map(faculty => <Ticket key={faculty.faculty_id} faculty={faculty} colors={palette}
            heartbeat={link === 'live' && faculty.awaiting_attendance === true} size={size} count={faculties.length} fontsReady={fontsReady} />)}
        </ul>
        : <p className="tv-empty">{received ? 'دانشکده فعالی برای نمایش وجود ندارد' : link === 'offline' ? 'وضعیت نوبت‌ها در دسترس نیست' : 'در حال دریافت وضعیت نوبت‌ها'}</p>}
    </div>
    <PublicQR />
    <div className="tv-legend" aria-label="راهنمای وضعیت نوبت">
      {(['called', 'presenting'] as const).map(state =>
        <span key={state} style={numberStyle(palette[state])} dir="rtl">
          {state === 'presenting' ? 'در حال ارائه' : 'فراخوان‌شده'}
        </span>)}
    </div>
    <div className={`tv-status ${link}`} role="status">
      {link === 'live' ? <Signal aria-hidden="true" /> : <Radio aria-hidden="true" />}
      <span className={link === 'offline' ? undefined : 'sr-only'}>{message}</span>
    </div>
  </main>
}
