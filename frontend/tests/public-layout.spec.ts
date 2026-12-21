import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import jsQR from 'jsqr'

test('public QR has the canonical destination and follows live placement and size', async ({ browser, baseURL }) => {
  const origin = new URL(baseURL!).origin
  const headers = { Origin: origin }
  const viewer = await browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 } })
  const manager = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 } })
  try {
    const tv = await viewer.newPage()
    await tv.goto('./')
    const image = tv.getByRole('img', { name: 'رمزینهٔ صفحهٔ عمومی نوبت‌ها' })
    await expect.poll(async () => {
      const url = await image.evaluate((element: HTMLCanvasElement) => element.toDataURL())
      const png = PNG.sync.read(Buffer.from(url.split(',')[1], 'base64'))
      return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data
    }).toBe(baseURL)
    await expect(image).toHaveCSS('width', '168px')
    const response = await manager.request.post('api/auth/admin/login', { headers, data: {
      username: process.env.TEST_ADMIN_USERNAME ?? 'qa-admin',
      password: process.env.TEST_ADMIN_PASSWORD ?? 'synthetic-only-admin',
    } })
    expect(response.ok()).toBe(true)
    const panel = await manager.newPage()
    await panel.goto('admin/display')
    await expect(panel.getByText('ارتباط برقرار است')).toBeVisible()
    await panel.getByLabel('جایگاه روی تلویزیون').selectOption('center')
    await expect(tv.locator('.tv')).toHaveClass(/qr-center/)
    await panel.locator('.qr-settings input[type="range"]').fill('188')
    await expect(image).toHaveCSS('width', '188px')
    const qr = await image.boundingBox()
    expect(qr && qr.x + qr.width / 2).toBeCloseTo(960)
    await panel.reload()
    await expect(panel.getByLabel('جایگاه روی تلویزیون')).toHaveValue('center')
    await expect(panel.locator('.qr-settings input[type="range"]')).toHaveValue('188')
    const shots = process.env.TEST_RELEASE_SHOTS
    if (shots) {
      await mkdir(shots, { recursive: true })
      await panel.screenshot({ path: join(shots, 'qr-settings.png'), fullPage: true })
    }
    await tv.setViewportSize({ width: 390, height: 844 })
    await expect(image).toBeHidden()
    expect(await tv.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  } finally {
    await Promise.all([viewer.close(), manager.close()])
  }
})

test('old cached numbers disappear at Tehran midnight without a connection', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    const before = new Date('2026-01-03T20:29:57Z')
    await page.clock.install({ time: before })
    await page.addInitScript(saved => {
      localStorage.setItem('i2p-state:' + new URL(document.baseURI).pathname, JSON.stringify({
        saved, day: '2026-01-03', faculties: [
          { faculty_id: 1, name: 'دانشکده نمونه', number: 8, revision: 3, position: 1, status: 'called', awaiting_attendance: true },
        ],
      }))
    }, before.getTime())
    await page.routeWebSocket('**/ws', () => {})
    await page.goto('./')
    await expect(page.locator('.ticket strong')).toHaveText('۸')
    await context.setOffline(true)
    await page.clock.fastForward(5_000)
    await expect(page.locator('.ticket strong')).toHaveText('—')
    await expect(page.locator('.ticket')).toHaveClass(/state-idle/)
    await expect(page.locator('.queue-heartbeat')).toHaveCount(0)
  } finally {
    await context.close()
  }
})
