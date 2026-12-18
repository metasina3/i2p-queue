import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Radio, RadioTower } from 'lucide-react'
import { numberText, statusLabel, url, type PublicFaculty } from './api'
import { useLive } from './live'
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
    const cellWidth = (width - (columns - 1) * gap) / columns
    const cellHeight = (height - (rows - 1) * gap) / rows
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
  return {
    '--tv-tile-width': `${tileWidth}px`,
    '--tv-tile-height': `${tileHeight}px`,
    '--tv-grid-width': `${tileWidth * best.columns + gap * (best.columns - 1)}px`,
  } as CSSProperties
}

const marks = [
  { key: 'event', alt: 'نشان جشنواره ایده تا محصول' },
  { key: 'university', alt: 'نشان دانشگاه ارومیه' },
].filter(({ key }) => document.querySelector<HTMLMetaElement>(`meta[name="${key}-logo"]`)?.content === 'true')

function Ticket({ faculty, pulse, size, count, fontsReady }: {
  faculty: PublicFaculty
  pulse: number | undefined
  size: BoardSize | undefined
  count: number
  fontsReady: boolean
}) {
  const title = useRef<HTMLHeadingElement>(null)
  const value = numberText(faculty)

  useLayoutEffect(() => {
    const heading = title.current
    const slot = heading?.parentElement
    if (!heading || !slot) return
    heading.style.removeProperty('font-size')
    const ceiling = slot.clientHeight
    if (ceiling === 0 || heading.getBoundingClientRect().height <= ceiling) return

    // Fit real line breaks and glyphs after the local Persian font loads.
    let low = 1
    let high = Number.parseFloat(getComputedStyle(heading).fontSize)
    for (let step = 0; step < 7; step++) {
      const probe = (low + high) / 2
      heading.style.fontSize = `${probe}px`
      if (heading.getBoundingClientRect().height <= ceiling) low = probe
      else high = probe
    }
    heading.style.fontSize = `${Math.floor(low * 4) / 4}px`
  }, [faculty.name, size, count, fontsReady])

  return <li className={`ticket state-${faculty.status}`}>
    <div className="tv-name"><h2 ref={title}><bdi>{faculty.name}</bdi></h2></div>
    <div className="tv-number" style={{ '--tv-figures': value.length } as CSSProperties}>
      <strong key={pulse ?? 0}
        className={pulse === faculty.revision && faculty.status === 'called' ? 'new-call' : undefined}
        aria-label={statusLabel[faculty.status] + (faculty.number ? '، نوبت ' + value : '')}>{value}</strong>
    </div>
  </li>
}

export function TV() {
  const { faculties, link, pulse, received } = useLive<PublicFaculty>()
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

  return <main className="tv">
    <header className="tv-header">
      <div className="tv-title">
        <h1>نوبت ارائه</h1>
        <p>جشنواره ایده تا محصول <span aria-hidden="true">·</span> دانشگاه ارومیه</p>
      </div>
      {marks.length > 0 && <div className="tv-marks">
        {marks.map(({ key, alt }) => <img key={key} alt={alt} src={url(`branding/${key}.png`)} />)}
      </div>}
    </header>
    <div className="tv-board" ref={board}>
      {faculties.length > 0
        ? <ul className="tv-grid" style={grid}>
          {faculties.map(faculty => <Ticket key={faculty.faculty_id} faculty={faculty}
            pulse={link === 'live' ? pulse[faculty.faculty_id] : undefined} size={size} count={faculties.length} fontsReady={fontsReady} />)}
        </ul>
        : <p className="tv-empty">{received ? 'دانشکده فعالی برای نمایش وجود ندارد' : link === 'offline' ? 'وضعیت نوبت‌ها در دسترس نیست' : 'در حال دریافت وضعیت نوبت‌ها'}</p>}
    </div>
    <div className={`tv-status ${link}`} role="status">
      {link === 'live' ? <RadioTower aria-hidden="true" /> : <Radio aria-hidden="true" />}
      <span className={link === 'offline' ? undefined : 'sr-only'}>{message}</span>
    </div>
  </main>
}
