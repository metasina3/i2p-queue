import { expect, test, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const facultyName = 'دانشکده مهندسی و فناوری'
const room = 'اتاق ارائه ۲۰۴'
const stagingColor = '#f9d74d'
const liveColor = '#ffd756'

async function capture(page: Page, name: string) {
  const directory = process.env.TEST_DISPLAY_SHOTS
  if (!directory) return
  await mkdir(directory, { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(directory, name + '.png'), fullPage: true, animations: 'disabled' })
}

test('live display palette and attendance propagate with continuous pending-attendance heartbeat', async ({ browser, baseURL }, testInfo) => {
  const origin = new URL(baseURL!).origin
  const headers = { Origin: origin }
  const options = { baseURL, viewport: { width: 1440, height: 900 } }
  const admin = await browser.newContext(options)
  const staff = await browser.newContext(options)
  const second = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  const viewer = await browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 } })
  const videoOutput = process.env.TEST_PULSE_VIDEO
  const recording = videoOutput ? await browser.newContext({
    baseURL, viewport: { width: 1280, height: 720 },
    recordVideo: { dir: testInfo.outputPath('video'), size: { width: 1280, height: 720 } },
  }) : undefined
  try {
    expect((await admin.request.post('api/auth/admin/login', { headers, data: {
      username: process.env.TEST_ADMIN_USERNAME ?? 'qa-admin',
      password: process.env.TEST_ADMIN_PASSWORD ?? 'synthetic-only-admin',
    } })).ok()).toBe(true)
    const password = '342001'
    const created = await admin.request.post('api/admin/faculties', { headers, data: {
      name: facultyName, presentation_room: 'اتاق ارائه 204', position: 99,
      password, expected_revision: 0, operation_id: crypto.randomUUID(),
    } })
    expect(created.ok()).toBe(true)
    const faculty = await created.json()
    for (const context of [staff, second]) {
      expect((await context.request.post('api/auth/staff/login', { headers, data: { password } })).ok()).toBe(true)
    }

    const setup = await admin.newPage()
    await setup.goto('admin')
    await setup.getByRole('link', { name: 'تنظیمات نمایش' }).click()
    await expect(setup).toHaveURL(/\/admin\/display$/)
    await expect(setup.getByRole('heading', { name: 'تنظیمات نمایش' })).toBeVisible()
    const colorPicker = setup.getByLabel('فراخوانده‌شده', { exact: true })
    await expect(colorPicker).toHaveValue('#b95b11')
    await expect(setup.getByText('ارتباط برقرار است')).toBeVisible()
    await colorPicker.fill(stagingColor)
    await expect(setup.locator('.palette-sample').nth(1)).toHaveCSS('background-color', 'rgb(249, 215, 77)')
    await expect(setup.locator('.palette-sample').nth(1).locator('strong')).toHaveCSS('color', 'rgb(0, 0, 0)')
    await setup.getByRole('button', { name: 'بازنشانی به رنگ‌های پیش‌فرض' }).click()
    await expect(colorPicker).toHaveValue('#b95b11')
    await capture(setup, 'admin-display-defaults')

    const operator = await staff.newPage()
    const remote = await second.newPage()
    const tv = await viewer.newPage()
    await Promise.all([operator.goto('staff'), remote.goto('staff'), tv.goto('./')])
    const card = tv.locator('.ticket').filter({ has: tv.getByRole('heading', { name: facultyName }) })
    await expect(card).toHaveClass(/state-idle/)
    const field = card.locator('.number-field')
    const roomLine = card.locator('.room-line')
    await expect(roomLine).toHaveText(room)
    await expect(roomLine).toHaveCSS('background-color', 'rgb(241, 243, 244)')
    await expect(operator.locator('.room-line')).toHaveCSS('background-color', 'rgb(241, 243, 244)')
    const next = operator.getByRole('button', { name: 'نوبت بعدی' })
    await next.click()
    await expect(card).toHaveClass(/state-called/)
    const pulse = card.locator('.queue-heartbeat')
    await expect(pulse).toHaveCount(1)
    await expect(operator.locator('.queue-heartbeat')).toHaveCount(1)
    const pulseNode = await pulse.elementHandle()
    const animation = await pulse.evaluate(el => {
      const current = el.getAnimations()[0].effect as KeyframeEffect
      const { duration, iterations } = current.getTiming()
      return { duration, iterations, scales: current.getKeyframes()
        .filter(frame => frame.transform !== 'scale(1)').map(frame => frame.transform) }
    })
    expect(animation).toEqual({ duration: 3600, iterations: Infinity, scales: ['scale(1.05)', 'scale(1.03)', 'scale(1.05)', 'scale(1.03)'] })
    const cell = await card.boundingBox()
    await pulse.evaluate(el => {
      const motion = el.getAnimations()[0]
      motion.pause()
      motion.currentTime = 3924
    })
    expect(await pulse.evaluate(el => getComputedStyle(el).transform)).not.toBe('matrix(1, 0, 0, 1, 0, 0)')
    const reopened = await viewer.newPage()
    await reopened.goto('./')
    await expect(reopened.locator('.ticket').filter({ hasText: facultyName }).locator('.queue-heartbeat')).toHaveCount(1)
    await reopened.close()

    await colorPicker.fill(liveColor)
    await setup.getByRole('button', { name: 'ذخیرهٔ رنگ‌ها' }).click()
    await expect(setup.getByText('رنگ‌های نمایش ذخیره شدند.')).toBeVisible()
    await expect.poll(() => field.evaluate(el => getComputedStyle(el).getPropertyValue('--number-field').trim())).toBe(liveColor)
    await expect(field.locator('strong')).toHaveText('۱')
    expect(await pulseNode?.evaluate(el => el.isConnected)).toBe(true)
    expect(await card.boundingBox()).toEqual(cell)
    await capture(setup, 'admin-display-custom')
    await next.click()
    await expect(operator.getByText('ابتدا وضعیت حضور تیم فعلی را مشخص کنید.')).toBeVisible()
    await capture(operator, 'staff-awaiting-attendance')

    await expect(remote.locator('.counter')).toHaveClass(/state-called/)
    const revision = faculty.revision + 1
    const action = (context: typeof staff, operation: string, expected_revision: number) => context.request.post('api/staff/actions', {
      headers, data: { action: operation, confirm: true, expected_revision, operation_id: crypto.randomUUID() },
    })
    const [noShow, staleNext] = await Promise.all([action(staff, 'absent', revision), action(second, 'next', revision)])
    expect(noShow.status()).toBe(200)
    expect(staleNext.status()).toBe(409)
    expect(['stale_revision', 'attendance_required']).toContain((await staleNext.json()).code)
    await expect(remote.getByRole('button', { name: 'حضور نیافت' })).toHaveAttribute('aria-pressed', 'true')
    await expect(remote.locator('.counter')).toHaveClass(/state-absent/)
    await expect(card).toHaveClass(/state-called/)
    await expect(tv.getByText('غایب', { exact: true })).toHaveCount(0)
    await expect(field.locator('strong')).toHaveText('۱')
    await expect(pulse).toHaveCount(0)
    await expect(operator.locator('.queue-heartbeat')).toHaveCount(0)
    await expect(field).toHaveCSS('background-color', 'rgb(255, 215, 86)')
    await expect(field.locator('strong')).toHaveCSS('color', 'rgb(0, 0, 0)')
    await capture(remote, 'staff-absent-mobile')

    await viewer.setOffline(true)
    await staff.setOffline(true)
    await expect(tv.getByText('اتصال قطع شده')).toBeVisible()
    await expect(operator.getByText('اتصال قطع شده')).toBeVisible()
    await setup.reload()
    await expect(colorPicker).toHaveValue(liveColor)
    await expect(setup.getByText('ارتباط برقرار است')).toBeVisible()
    await setup.getByRole('button', { name: 'بازنشانی به رنگ‌های پیش‌فرض' }).click()
    await expect(colorPicker).toHaveValue('#b95b11')
    await expect(field).toHaveCSS('background-color', 'rgb(255, 215, 86)')
    await setup.getByRole('button', { name: 'ذخیرهٔ رنگ‌ها' }).click()
    await expect(setup.getByText('رنگ‌های نمایش ذخیره شدند.')).toBeVisible()
    await expect(remote.locator('.number-field')).toHaveCSS('background-color', 'rgb(116, 59, 82)')
    await viewer.setOffline(false)
    await staff.setOffline(false)
    await expect(field).toHaveCSS('background-color', 'rgb(185, 91, 17)')
    await expect(operator.locator('.number-field')).toHaveCSS('background-color', 'rgb(116, 59, 82)')
    await expect(pulse).toHaveCount(0)
    await expect(operator.locator('.queue-heartbeat')).toHaveCount(0)
    await expect(field.locator('strong')).toHaveText('۱')
    await operator.getByRole('button', { name: 'بازگشت به عقب' }).click()
    await expect(remote.getByRole('button', { name: 'وارد شد' })).toBeEnabled()
    await expect(card).toHaveClass(/state-called/)
    await expect(pulse).toHaveCount(1)
    await remote.getByRole('button', { name: 'وارد شد' }).click()
    await expect(card).toHaveClass(/state-presenting/)
    await expect(operator.getByRole('button', { name: 'وارد شد' })).toHaveAttribute('aria-pressed', 'true')
    await expect(field.locator('strong')).toHaveText('۱')
    await capture(operator, 'staff-presenting')
    if (recording && videoOutput) {
      const video = await recording.newPage()
      await video.goto('./')
      const target = video.locator('.ticket').filter({ has: video.getByRole('heading', { name: facultyName }) })
      await expect(target).toHaveClass(/state-presenting/)
      await video.evaluate(() => document.fonts.ready)
      await video.waitForTimeout(500)
      await next.click()
      await operator.getByRole('dialog').getByRole('button', { name: 'نوبت بعدی' }).click()
      await expect(target.locator('strong')).toHaveText('۲')
      const overlay = target.locator('.queue-heartbeat')
      await expect(overlay).toHaveCount(1)
      await video.waitForTimeout(4000)
      await expect(overlay).toHaveCount(1)
      await operator.getByRole('button', { name: 'وارد شد' }).click()
      await expect(overlay).toHaveCount(0)
      await video.waitForTimeout(500)
      const clip = video.video()!
      await recording.close()
      await clip.saveAs(videoOutput)
    }
  } finally {
    await Promise.all([admin.close(), staff.close(), second.close(), viewer.close(), recording?.close()])
  }
})
