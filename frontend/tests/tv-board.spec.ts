import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { Action, Faculty, PublicFaculty } from '../src/api'

const names = [
  'دانشکده فنی و مهندسی',
  'دانشکده علوم پایه',
  'دانشکده کشاورزی',
  'دانشکده ادبیات و علوم انسانی',
  'دانشکده منابع طبیعی',
  'دانشکده اقتصاد و مدیریت',
  'دانشکده علوم ورزشی',
  'دانشکده دامپزشکی',
  'دانشکده معماری و شهرسازی',
  'دانشکده شیمی',
  'دانشکده فناوری‌های نوین و مهندسی سامانه‌های هوشمند، ارتباطات و فناوری اطلاعات',
  'دانشکده علوم و فناوری‌های زیستی',
  'دانشکده علوم تربیتی و روان‌شناسی',
  'دانشکده فناوری اطلاعات',
  'دانشکده هنرهای کاربردی',
  'دانشکده محیط زیست',
]
const rooms = [
  'اتاق 101', 'اتاق ١٠٢', 'سالن جلسات', 'اتاق 104',
  'اتاق 201', 'اتاق کنفرانس', 'اتاق 203', 'اتاق 204',
  'اتاق 301', 'اتاق 302', 'سالن ارائه', 'اتاق 004',
  'سالن شماره ۵', 'Lab A / 010', '', 'سالن همایش‌های میان‌رشته‌ای و ارائه پژوهش دانشگاه ارومیه، ساختمان شمالی',
]
const sizes = [{ width: 1920, height: 1080 }, { width: 3840, height: 2160 }]
const numbers = new Intl.NumberFormat('fa-IR', { useGrouping: false, numberingSystem: 'arabext' })

async function readBoard(page: Page) {
  return page.evaluate(() => {
    const rect = (element: Element) => {
      const { x, y, width, height, right, bottom } = element.getBoundingClientRect()
      return { x, y, width, height, right, bottom }
    }
    const text = (element: Element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const { x, y, right, bottom } = range.getBoundingClientRect()
      return { x, y, right, bottom, fontSize: Number.parseFloat(getComputedStyle(element).fontSize) }
    }
    function digits(element: Element) {
      const bounds = text(element)
      const css = getComputedStyle(element)
      const canvas = document.createElement('canvas').getContext('2d')!
      canvas.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
      const metrics = canvas.measureText(element.textContent ?? '')
      // Range includes the font's unused ascent and descent. Test the actual ink.
      const baseline = bounds.y + metrics.fontBoundingBoxAscent
      return { ...bounds, y: baseline - metrics.actualBoundingBoxAscent, bottom: baseline + metrics.actualBoundingBoxDescent }
    }
    return {
      board: rect(document.querySelector('.tv-board')!),
      viewport: { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
      status: rect(document.querySelector('.tv-status')!),
      cards: Array.from(document.querySelectorAll('.ticket'), card => {
        const room = card.querySelector('.tv-room')
        return {
          ...rect(card),
          name: text(card.querySelector('h2')!),
          room: room ? text(room) : null,
          field: rect(card.querySelector('.number-field')!),
          number: digits(card.querySelector('strong')!),
        }
      }),
    }
  })
}

async function assertBoard(page: Page, count: number, fieldShare = { min: .53, max: .57 }) {
  await expect(page.locator('.ticket')).toHaveCount(count)
  // Await the ResizeObserver pass before verifying geometry after a viewport change.
  await expect.poll(async () => {
    const { board, cards, status, viewport } = await readBoard(page)
    return viewport.scrollWidth <= viewport.width && viewport.scrollHeight <= viewport.height &&
      cards.every(card => card.x >= board.x - 1 && card.right <= board.right + 1 &&
        card.y >= board.y - 1 && card.bottom <= board.bottom + 1 && card.bottom <= status.y + 1)
  }).toBe(true)
  const { board, cards, status, viewport } = await readBoard(page)
  expect(viewport.width - status.right).toBeLessThan(viewport.width * 0.06)
  expect(viewport.height - status.bottom).toBeLessThan(viewport.height * 0.04)
  const rows = new Map<number, typeof cards>()
  for (const [index, card] of cards.entries()) {
    expect(Math.abs(card.height - cards[0].height)).toBeLessThan(1)
    expect(Math.abs(card.width - cards[0].width)).toBeLessThan(1)
    for (const label of [card.name, ...(card.room ? [card.room] : []), card.number]) {
      const context = `faculty ${index + 1} of ${count} at ${viewport.width}×${viewport.height}`
      expect(label.x, context).toBeGreaterThanOrEqual(card.x - 1)
      expect(label.right, context).toBeLessThanOrEqual(card.right + 1)
      expect(label.y, context).toBeGreaterThanOrEqual(card.y - 1)
      expect(label.bottom, context).toBeLessThanOrEqual(card.bottom + 1)
    }
    expect(card.field.height / card.height).toBeGreaterThan(fieldShare.min)
    expect(card.field.height / card.height).toBeLessThan(fieldShare.max)
    expect(card.name.bottom).toBeLessThanOrEqual(card.field.y + 1)
    expect(card.number.y).toBeGreaterThanOrEqual(card.field.y - 1)
    if (card.room) {
      expect(card.name.bottom).toBeLessThanOrEqual(card.room.y + 1)
      expect(card.room.bottom).toBeLessThanOrEqual(card.field.y + 1)
      expect(card.room.fontSize).toBeGreaterThanOrEqual(viewport.width >= 1920 ? 11 : 9)
    }
    expect(card.name.fontSize).toBeGreaterThanOrEqual(viewport.width >= 1920 ? 12 : 9)
    for (const other of cards.slice(0, index)) {
      const horizontalOverlap = Math.min(card.right, other.right) - Math.max(card.x, other.x)
      const verticalOverlap = Math.min(card.bottom, other.bottom) - Math.max(card.y, other.y)
      expect(horizontalOverlap > 1 && verticalOverlap > 1).toBe(false)
    }
    const row = Math.round(card.y)
    rows.set(row, [...(rows.get(row) ?? []), card])
  }
  for (const row of rows.values()) {
    const left = Math.min(...row.map(card => card.x))
    const right = Math.max(...row.map(card => card.right))
    expect(Math.abs((left + right) / 2 - (board.x + board.right) / 2)).toBeLessThan(1)
  }
  return [...rows.values()].map(row => row.length)
}

async function capture(page: Page, name: string) {
  const path = process.env.TEST_TV_SHOTS
  if (!path) return
  await mkdir(path, { recursive: true })
  await page.screenshot({ path: join(path, `${name}.png`), animations: 'disabled' })
}

test('live TV fits every roster from 1 to 16 at Full HD and 4K', async ({ playwright, browser, baseURL }, testInfo) => {
  test.setTimeout(150_000)
  const origin = new URL(baseURL!).origin
  const fixtures = new Map<number, Faculty>()
  const issues: string[] = []
  const foreignRequests: string[] = []
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: testInfo.project.use.ignoreHTTPSErrors })
  const manager = await playwright.request.newContext({
    baseURL, ignoreHTTPSErrors: testInfo.project.use.ignoreHTTPSErrors, extraHTTPHeaders: { Origin: origin },
  })
  context.on('request', request => {
    if (new URL(request.url()).origin !== origin) foreignRequests.push(request.url())
  })
  context.on('page', page => {
    page.on('pageerror', err => issues.push(err.message))
    page.on('console', message => {
      if (message.type() === 'error' && /Content Security Policy|Mixed Content/.test(message.text())) issues.push(message.text())
    })
  })

  async function mutation(path: string, method: 'POST' | 'PATCH', data: object): Promise<Faculty> {
    const response = await manager.fetch(path, { method, data: { ...data, operation_id: crypto.randomUUID() } })
    expect(response.ok(), await response.text()).toBe(true)
    return response.json()
  }

  async function setEnabled(faculty: Faculty, active: boolean) {
    const next = await mutation(`api/admin/faculties/${faculty.faculty_id}`, 'PATCH', {
      expected_revision: faculty.revision, name: faculty.name, position: faculty.position, active, confirm: !active,
    })
    fixtures.set(next.position, next)
    return next
  }

  async function create(index: number, active: boolean) {
    const faculty = await mutation('api/admin/faculties', 'POST', {
      name: names[index], presentation_room: rooms[index], active, position: index + 1, expected_revision: 0,
      password: String(341000 + index),
    })
    fixtures.set(faculty.position, faculty)
    return faculty
  }

  async function setRoom(faculty: Faculty, room: string) {
    const next = await mutation(`api/admin/faculties/${faculty.faculty_id}`, 'PATCH', {
      expected_revision: faculty.revision, name: faculty.name, position: faculty.position, presentation_room: room,
    })
    expect([next.number, next.status, next.can_undo]).toEqual([faculty.number, faculty.status, faculty.can_undo])
    fixtures.set(next.position, next)
    return next
  }

  async function act(faculty: Faculty, action: Action) {
    const updated = await mutation(`api/admin/faculties/${faculty.faculty_id}/actions`, 'POST', {
      action, expected_revision: faculty.revision, confirm: true,
    })
    fixtures.set(faculty.position, updated)
    return updated
  }

  try {
    expect((await manager.post('api/auth/admin/login', { data: {
      username: process.env.TEST_ADMIN_USERNAME ?? 'qa-admin',
      password: process.env.TEST_ADMIN_PASSWORD ?? 'synthetic-only-admin',
    } })).ok()).toBe(true)
    const roster = await manager.get('api/admin/faculties')
    expect(roster.ok()).toBe(true)
    for (const faculty of await roster.json() as Faculty[]) {
      if (faculty.active) await setEnabled(faculty, false)
    }

    await Promise.all(names.slice(0, 15).map((_, index) => create(index, index === 0)))
    const seeds = [[1, 24, false], [2, 12, true], [3, 5, false], [5, 17, true], [6, 8, false], [7, 3, true], [9, 2, false], [11, 36, true], [12, 4, false]] as const
    await Promise.all(seeds.map(async ([position, target, presenting]) => {
      let faculty = fixtures.get(position)!
      for (let number = 0; number < target; number++) {
        if (faculty.status === 'called') faculty = await act(faculty, 'present')
        faculty = await act(faculty, 'next')
      }
      if (presenting) await act(faculty, 'present')
      else if (position === 3 || position === 9) await act(faculty, 'absent')
    }))

    const displays = await Promise.all(sizes.map(async viewport => {
      const page = await context.newPage()
      await page.setViewportSize(viewport)
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
      await page.goto('./')
      await page.evaluate(() => document.fonts.ready)
      await expect(page.getByRole('status')).toHaveClass('tv-status live')
      expect(await page.evaluate(() => document.fonts.check('16px "Vazirmatn Variable"', 'دانشکده'))).toBe(true)
      await expect(page.getByRole('heading', { name: 'ایده تا محصول دانشگاه ارومیه', exact: true })).toBeVisible()
      const logos = page.locator('.tv-header img')
      await expect(logos).toHaveCount(3)
      await expect.poll(() => logos.evaluateAll(images => images.map(img => (img as HTMLImageElement).naturalWidth))).toEqual([1088, 232, 350])
      expect(await logos.evaluateAll(images => images.map(img => new URL((img as HTMLImageElement).src).pathname))).toEqual(
        ['branding/i2p.webp', 'branding/university.webp', 'branding/campus.webp'].map(file => new URL(file, baseURL!).pathname),
      )
      expect(await page.locator('.tv-header').evaluate(header => {
        const title = header.querySelector('h1')!.getBoundingClientRect()
        const partners = header.querySelector('.tv-partner-marks')!.getBoundingClientRect()
        const event = header.querySelector('.tv-event-mark')!.getBoundingClientRect()
        return partners.right < title.left && event.left > title.right &&
          Math.abs((title.left + title.right) / 2 - innerWidth / 2) < 1 &&
          getComputedStyle(document.documentElement).colorScheme === 'light'
      })).toBe(true)
      return page
    }))
    const [fullHD, ultraHD] = displays

    for (let count = 1; count <= 16; count++) {
      if (count === 16) await create(15, true)
      else if (count > 1) await setEnabled(fixtures.get(count)!, true)
      const rows = await Promise.all(displays.map(page => assertBoard(page, count)))
      expect(rows[1]).toEqual(rows[0])
      if (count === 11) {
        expect(rows[0]).toEqual([4, 4, 3])
        await expect(fullHD.locator('.ticket').nth(10).getByRole('heading')).toHaveText(names[10])
        await expect(fullHD.locator('.ticket').first().locator('strong')).toHaveText('۲۴')
        await expect(fullHD.locator('.tv-room').nth(0)).toHaveText('اتاق ۱۰۱')
        await expect(fullHD.locator('.tv-room').nth(1)).toHaveText('اتاق ۱۰۲')
        expect((await readBoard(fullHD)).cards[0].room!.fontSize).toBeGreaterThanOrEqual(26)
        for (const page of displays) {
          const border = await page.locator('.ticket .queue-card').first().evaluate(element => {
            const css = getComputedStyle(element)
            return { width: Number.parseFloat(css.borderTopWidth), color: css.borderTopColor, surface: css.backgroundColor }
          })
          expect(border.width).toBeGreaterThanOrEqual(1)
          expect(border.width).toBeLessThanOrEqual(2)
          expect(border.color).toBe('rgb(221, 118, 47)')
          expect(border.surface).toBe('rgb(255, 255, 255)')
          await expect(page.locator('.ticket.state-absent')).toHaveCount(0)
          await expect(page.getByText('غایب', { exact: true })).toHaveCount(0)
          await expect(page.locator('.ticket').filter({ has: page.getByRole('heading', { name: names[2], exact: true }) }))
            .toHaveClass(/state-called/)
          for (const [status, color] of [['called', 'rgb(185, 91, 17)'], ['presenting', 'rgb(45, 103, 156)'], ['idle', 'rgb(227, 232, 229)']]) {
            const section = page.locator(`.ticket.state-${status} .number-field`).first()
            await expect(section).toHaveCSS('background-color', color)
            if (status !== 'idle') await expect(section.locator('strong')).toHaveCSS('color', 'rgb(255, 255, 255)')
          }
        }

        await expect(fullHD.locator('.tv-status')).toHaveText('ارتباط برقرار است')
        expect((await readBoard(fullHD)).status.width).toBeLessThan(80)
        await capture(fullHD, 'tv-board-11-1080')
        await capture(ultraHD, 'tv-board-11-4k')
        const mobile = await context.newPage()
        await mobile.setViewportSize({ width: 390, height: 844 })
        await mobile.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
        await mobile.goto('./')
        await expect(mobile.locator('.ticket')).toHaveCount(11)
        await mobile.evaluate(() => document.fonts.ready)
        expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
        const mobileBoard = await readBoard(mobile)
        const lastCard = mobileBoard.cards[10]
        expect(Math.abs((lastCard.x + lastCard.right) / 2 - 195)).toBeLessThan(1)
        expect(lastCard.room!.bottom).toBeLessThanOrEqual(lastCard.field.y + 1)
        await capture(mobile, 'tv-board-11-mobile')
        for (const viewport of [{ width: 1366, height: 768 }, { width: 768, height: 1024 }, { width: 320, height: 568 }]) {
          await mobile.setViewportSize(viewport)
          await expect.poll(() => mobile.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
          if (viewport.width === 1366) {
            await assertBoard(mobile, 11)
            const qr = await mobile.locator('.public-qr').boundingBox()
            const board = (await readBoard(mobile)).board
            expect(qr?.y).toBeGreaterThanOrEqual(board.bottom)
          } else {
            await expect(mobile.getByRole('img', { name: 'رمزینهٔ صفحهٔ عمومی نوبت‌ها' })).toBeHidden()
          }
          await capture(mobile, `tv-11-${viewport.width}x${viewport.height}`)
        }
        await mobile.close()

        await fullHD.setViewportSize({ width: 900, height: 1380 })
        expect(await assertBoard(fullHD, 11)).not.toEqual([4, 4, 3])
        await fullHD.setViewportSize(sizes[0])
        expect(await assertBoard(fullHD, 11)).toEqual([4, 4, 3])
      }
      if ([1, 4, 6, 8, 10, 12, 15, 16].includes(count)) await capture(fullHD, `tv-board-${count}-1080`)
      if (count === 16) await capture(ultraHD, 'tv-board-16-4k')
    }

    for (const position of [16, 15, 14, 13, 12]) await setEnabled(fixtures.get(position)!, false)
    expect(await assertBoard(fullHD, 11)).toEqual([4, 4, 3])
    expect(await assertBoard(ultraHD, 11)).toEqual([4, 4, 3])

    await fullHD.emulateMedia({ reducedMotion: 'no-preference' })
    await ultraHD.emulateMedia({ reducedMotion: 'no-preference' })
    const resolved = await act(fixtures.get(1)!, 'absent')
    const [changed] = await Promise.all([act(resolved, 'next'), act(fixtures.get(2)!, 'next')])
    const animated = fullHD.locator('.ticket').first().locator('.queue-heartbeat')
    const reduced = ultraHD.locator('.ticket').first().locator('.queue-heartbeat')
    await expect(animated).toHaveCSS('animation-duration', '3.6s')
    await expect(animated).toHaveCSS('animation-iteration-count', 'infinite')
    for (const page of displays) {
      await expect(page.locator('.ticket').nth(0).locator('.queue-heartbeat')).toHaveCount(1)
      await expect(page.locator('.ticket').nth(1).locator('.queue-heartbeat')).toHaveCount(1)
      const peak = await page.evaluate(() => {
        const cards = [...document.querySelectorAll<HTMLElement>('.ticket:nth-child(-n+2) .queue-heartbeat')]
        const [right, left] = cards.map(card => {
          const motion = card.getAnimations()[0]
          motion.pause()
          motion.currentTime = 324
          return card.getBoundingClientRect()
        })
        const field = cards[0].querySelector('.number-field')!
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.fillStyle = getComputedStyle(field).backgroundColor
        ctx.fillRect(0, 0, 1, 1)
        const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
        return {
          scale: right.width / cards[0].parentElement!.getBoundingClientRect().width,
          gap: right.left - left.right, rgb,
          viewportFits: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight,
        }
      })
      expect(peak.scale).toBeCloseTo(1.05, 2)
      expect(peak.gap).toBeGreaterThanOrEqual(-0.2)
      expect(peak.viewportFits).toBe(true)
      expect(peak.rgb).toEqual([184, 57, 49])
    }
    await ultraHD.emulateMedia({ reducedMotion: 'reduce' })
    await expect(reduced).toHaveCSS('animation-name', 'none')
    await expect(reduced.locator('.number-field')).toHaveCSS('background-color', 'rgb(185, 91, 17)')
    const pulseNode = await animated.elementHandle()
    const digits = fullHD.locator('.ticket').first().locator('strong')
    await expect(digits).toHaveText(numbers.format(changed.number))
    const roomOnly = await setRoom(changed, 'اتاق 007')
    await expect(fullHD.locator('.tv-room').first()).toHaveText('اتاق ۰۰۷')
    expect(await pulseNode?.evaluate(el => el.isConnected)).toBe(true)
    await expect(digits).toHaveText(numbers.format(changed.number))

    await context.setOffline(true)
    await expect(fullHD.getByRole('status')).toHaveText('اتصال قطع شده')
    await expect(ultraHD.getByRole('status')).toHaveText('اتصال قطع شده')
    expect(await assertBoard(fullHD, 11)).toEqual([4, 4, 3])
    await expect(animated).toHaveCount(0)
    const disconnectedWidth = (await readBoard(fullHD)).status.width
    expect(disconnectedWidth).toBeGreaterThan(100)
    expect(disconnectedWidth).toBeLessThan(320)
    await capture(fullHD, 'tv-board-offline-11-1080')
    await capture(ultraHD, 'tv-board-offline-11-4k')

    await setEnabled(fixtures.get(11)!, false)
    const editedOffline = await setRoom(roomOnly, 'سالن جلسات 008')
    await expect(fullHD.locator('.tv-room').first()).toHaveText('اتاق ۰۰۷')
    const latest = await act(await act(editedOffline, 'present'), 'next')
    await fullHD.emulateMedia({ reducedMotion: 'reduce' })
    await context.setOffline(false)
    for (const page of displays) {
      await expect(page.getByRole('status')).toHaveClass('tv-status live')
      await assertBoard(page, 10)
      await expect(page.locator('.ticket').first().locator('strong')).toHaveText(numbers.format(latest.number))
      await expect(page.locator('.tv-room').first()).toHaveText('سالن جلسات ۰۰۸')
      await expect(page.locator('.ticket').first().locator('.queue-heartbeat')).toHaveCount(1)
    }
    await capture(fullHD, 'tv-board-reconnected-10-1080')
    expect(issues).toEqual([])
    expect(foreignRequests).toEqual([])
  } finally {
    await Promise.all([context.close(), manager.dispose()])
  }
})

test('larger TV font preferences allocate more room to each part of the card', async ({ page }) => {
  const faculty: PublicFaculty = {
    faculty_id: 1, position: 1, name: 'علوم', presentation_room: 'اتاق ۲',
    status: 'called', number: 24, revision: 1,
  }
  const faculties = Array.from({ length: 11 }, (_, i) => ({ ...faculty, faculty_id: i + 1, position: i + 1 }))
  const selectors = { faculty: 'h2', room: '.tv-room', number: '.number-field strong' }
  type Field = keyof typeof selectors
  let send: (field: Field, scale: number) => void = () => {}
  await page.routeWebSocket('**/ws', socket => {
    send = (field, scale) => socket.send(JSON.stringify({
      type: 'snapshot', faculties,
      tv_text: { faculty: 100, room: 100, number: 100, [field]: scale, revision: 1 },
    }))
    send('faculty', 100)
  })
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('./')
  await page.evaluate(() => document.fonts.ready)
  const card = page.locator('.tv-ticket').first()
  for (const field of Object.keys(selectors) as Field[]) {
    const read = () => card.locator(selectors[field]).evaluate(el => ({
      font: Number.parseFloat(getComputedStyle(el).fontSize),
      slot: el.parentElement!.getBoundingClientRect().height,
    }))
    let previous: Awaited<ReturnType<typeof read>> | undefined
    for (const scale of [100, 120, 140]) {
      send(field, scale)
      for (const other of Object.keys(selectors) as Field[]) {
        await expect(card).toHaveCSS(`--tv-${other}-scale`, String(other === field ? scale / 100 : 1))
      }
      const measured = await read()
      if (previous) {
        expect(measured.font).toBeGreaterThan(previous.font)
        expect(measured.slot).toBeGreaterThan(previous.slot)
      }
      previous = measured
      await assertBoard(page, 11, { min: .28, max: .73 })
    }
  }
})

test('TV fits nine Persian digits and 80-character faculty and room labels', async ({ page }) => {
  const stressName = 'گ'.repeat(80)
  const stressRoom = 'W'.repeat(80)
  const faculties: PublicFaculty[] = names.map((name, index) => ({
    faculty_id: index + 1, position: index + 1, name: index === 10 ? stressName : name,
    presentation_room: index === 10 ? stressRoom : rooms[index],
    status: 'called', number: 987_654_321, revision: 1,
  }))
  let scale = 100
  await page.routeWebSocket('**/ws', socket => {
    socket.send(JSON.stringify({
      type: 'snapshot', faculties, tv_text: { faculty: scale, room: scale, number: scale, revision: 1 },
    }))
  })
  for (const preference of [100, 140]) {
    scale = preference
    for (const viewport of sizes) {
      await page.setViewportSize(viewport)
      await page.goto('./')
      await page.evaluate(() => document.fonts.ready)
      await expect(page.locator('.ticket').first()).toHaveCSS('--tv-number-scale', String(scale / 100))
      await assertBoard(page, 16)
      await expect(page.locator('.ticket strong').first()).toHaveText('۹۸۷۶۵۴۳۲۱')
      await expect(page.locator('.ticket').nth(10).getByRole('heading')).toHaveText(stressName)
      await expect(page.locator('.ticket').nth(10).locator('.tv-room')).toHaveText(stressRoom)
      await expect(page.locator('.queue-heartbeat')).toHaveCount(0)
    }
  }
})
