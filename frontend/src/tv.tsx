import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Radio, Signal } from 'lucide-react'
import { url, type PublicFaculty } from './api'
import { useLive } from './live'
import { numberStyle } from './palette'
import { PublicQR } from './publicqr'
import { TVCard } from './tv-card'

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

export function TV() {
  const { faculties, link, palette, received, qr, tvText } = useLive<PublicFaculty>()
  const board = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<BoardSize>()
  const count = faculties.length
  const grid = useMemo(() => size && count > 0 ? fitGrid(count, size) : undefined, [count, size])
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
          {faculties.map(faculty => <TVCard key={faculty.faculty_id} faculty={faculty} colors={palette} sizes={tvText} grid={grid}
            heartbeat={link === 'live' && faculty.awaiting_attendance === true} />)}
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
