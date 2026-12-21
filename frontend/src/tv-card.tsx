import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { roomText, type PublicFaculty } from './api'
import { NumberField, QueueCard } from './common'
import type { StateColors } from './palette'
import type { TVTextSizes } from './tv-text'
import './tv.css'

function fitText(label: HTMLElement | null, singleLine = false) {
  const slot = label?.parentElement
  if (!label || !slot) return
  label.style.removeProperty('font-size')
  const bounds = slot.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  const text = document.createRange()
  text.selectNodeContents(label)
  const fits = () => {
    const ink = text.getBoundingClientRect()
    // Persian font metrics include space above and below digits which their
    // CSS line box already reserves. Measure the numeral's line box for height.
    const height = singleLine ? label.getBoundingClientRect().height : ink.height
    return height <= bounds.height && ink.width <= bounds.width
  }
  if (fits()) return

  let low = 1
  let high = Number.parseFloat(getComputedStyle(label).fontSize)
  for (let step = 0; step < 9; step++) {
    const probe = (low + high) / 2
    label.style.fontSize = `${probe}px`
    if (fits()) low = probe
    else high = probe
  }
  label.style.fontSize = `${Math.floor(low * 4) / 4}px`
}

export function TVCard({ faculty, colors, heartbeat, sizes, grid }: {
  faculty: PublicFaculty
  colors: StateColors
  heartbeat?: boolean
  sizes: TVTextSizes
  grid?: CSSProperties
}) {
  const ticket = useRef<HTMLLIElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const room = useRef<HTMLParagraphElement>(null)
  const place = faculty.presentation_room && roomText(faculty.presentation_room)

  const { faculty: facultySize, room: roomSize, number: numberSize } = sizes
  const facultyWeight = (facultySize / 100) ** 2
  const roomWeight = (roomSize / 100) ** 2
  const numberWeight = (numberSize / 100) ** 2
  const infoWeight = place ? (facultyWeight + 1.12 * roomWeight) / 2.12 : facultyWeight
  // Keep the remaining labels usable when one preference is at its maximum.
  const infoShare = Math.max(28, Math.min(70, 4500 * infoWeight / (45 * infoWeight + 55 * numberWeight)))
  useLayoutEffect(() => {
    const element = ticket.current
    if (!element) return
    const fit = () => {
      fitText(title.current)
      fitText(room.current)
      fitText(element.querySelector('.number-field strong'), true)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [faculty.name, faculty.number, faculty.status, place, facultySize, roomSize, numberSize, grid])

  return <li ref={ticket} className={`ticket tv-ticket state-${faculty.status}`} style={{
    '--tv-faculty-scale': facultySize / 100,
    '--tv-room-scale': roomSize / 100,
    '--tv-number-scale': numberSize / 100,
    '--tv-info-share': `${infoShare}%`,
    '--tv-faculty-row': `${facultyWeight}fr`,
    '--tv-room-row': `${1.12 * roomWeight}fr`,
  } as CSSProperties}>
    <QueueCard heartbeat={heartbeat}>
      <div className={`tv-info${place ? ' has-room' : ''}`}>
        <div className="tv-label"><h2 ref={title}><bdi>{faculty.name}</bdi></h2></div>
        {place && <div className="tv-label room-line"><p className="tv-room" ref={room}><bdi>{place}</bdi></p></div>}
      </div>
      <NumberField faculty={faculty} colors={colors} />
    </QueueCard>
  </li>
}
