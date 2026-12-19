import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const administrator = process.env.TEST_ADMIN_USERNAME ?? 'qa-admin'
const adminPassword = process.env.TEST_ADMIN_PASSWORD ?? 'synthetic-only-admin'
const staffPassword = '340271'
const staffRotation = '340272'
const initialRoom = 'اتاق ۰۰۷'
const editedRoom = 'اتاق کنفرانس ۰۲'
const reconnectedRoom = 'سالن جلسات ۰۳'
const labels = ['دانشکده فنی و مهندسی', 'دانشکده علوم پایه', 'دانشکده کشاورزی', 'دانشکده ادبیات', 'دانشکده اقتصاد', 'دانشکده منابع طبیعی']
const shotDir = process.env.TEST_SCREENSHOTS

test.describe.configure({ mode: 'serial' })

async function snapshot(page: Page, name: string, maskPIN = false) {
  if (!shotDir) return
  await page.evaluate(() => document.fonts.ready)
  await mkdir(shotDir, { recursive: true })
  await page.screenshot({ path: join(shotDir, name + '.png'), fullPage: true, animations: 'disabled', mask: maskPIN ? [page.locator('input[name=password]')] : [] })
}

async function assertLayout(page: Page) {
  const size = await page.evaluate(() => ({
    width: innerWidth, actual: document.documentElement.scrollWidth,
    rtl: document.documentElement.dir, lang: document.documentElement.lang,
    loadedFont: document.fonts.check('16px "Vazirmatn Variable"', 'دانشکده'),
  }))
  expect(size).toMatchObject({ rtl: 'rtl', lang: 'fa', loadedFont: true })
  expect(size.actual).toBeLessThanOrEqual(size.width)
}

test('Persian queue lifecycle, real-time recovery and all three interfaces', async ({ browser, baseURL }) => {
  const origin = new URL(baseURL!).origin
  const desktop = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: process.env.TEST_ALLOW_SELF_SIGNED === 'true' })
  const staffContext = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: process.env.TEST_ALLOW_SELF_SIGNED === 'true' })
  const tvContext = await browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 }, ignoreHTTPSErrors: process.env.TEST_ALLOW_SELF_SIGNED === 'true' })
  const mobile = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, reducedMotion: 'reduce', ignoreHTTPSErrors: process.env.TEST_ALLOW_SELF_SIGNED === 'true' })
  const errors: string[] = []
  for (const context of [desktop, staffContext, tvContext, mobile]) {
    context.on('page', page => {
      page.on('pageerror', err => {
        errors.push(err.message)
        console.error('Browser error:', err.message)
      })
      // Report failing fixture requests without query strings or credentials.
      page.on('requestfailed', request => {
        const path = new URL(request.url()).pathname
        console.warn('Browser request failed:', path, request.failure()?.errorText)
      })
      page.on('response', response => {
        if (response.status() >= 500) console.warn('Browser HTTP error:', response.status(), new URL(response.url()).pathname)
      })
      page.on('websocket', socket => {
        socket.on('socketerror', error => console.warn('Browser WebSocket error:', error))
      })
      page.on('console', message => {
        if (message.type() === 'error' && /Content Security Policy|Mixed Content/.test(message.text())) errors.push(message.text())
      })
    })
  }
  try {
    const admin = await desktop.newPage()
    // A transient connection reset while checking the session must recover automatically.
    await admin.route('**/api/auth/me', route => route.abort(), { times: 1 })
    await admin.goto('admin')
    await expect(admin.getByRole('heading', { name: 'ورود مدیر' })).toBeVisible()
    await snapshot(admin, 'admin-login')
    await admin.getByLabel('نام کاربری').fill(administrator)
    await admin.getByLabel('رمز عبور').fill(adminPassword)
    await admin.getByRole('button', { name: 'ورود', exact: true }).click()
    await expect(admin.getByText('ارتباط برقرار است')).toBeVisible()
    const headers = { Origin: origin }
    const adminSession = (await desktop.cookies()).find(c => c.name === 'i2p_queue_session')!
    expect(adminSession).toMatchObject({ httpOnly: true, sameSite: 'Strict', secure: origin.startsWith('https:'), path: new URL(baseURL!).pathname.replace(/\/$/, '') || '/' })
    const unauth = await tvContext.request.get('api/admin/faculties')
    expect(unauth.status()).toBe(401)
    const rejected = await desktop.request.post('api/admin/faculties', { data: {}, headers: { Origin: 'https://other.example.test' } })
    expect(rejected.status()).toBe(403)

    await admin.getByRole('button', { name: 'افزودن دانشکده' }).click()
    const roomInput = admin.getByLabel('محل ارائه / اتاق')
    await expect(roomInput).toHaveValue('اتاق ')
    await admin.getByLabel('نام دانشکده').fill(labels[0])
    await roomInput.fill('اتاق 007')
    await admin.getByRole('button', { name: 'تولید رمز تصادفی' }).click()
    await expect(admin.getByLabel('رمز دانشکده', { exact: true })).toHaveValue(/^[0-9]{6}$/)
    await snapshot(admin, 'admin-faculty-create', true)
    await admin.getByLabel('رمز دانشکده', { exact: true }).fill('۳۴۰۲۷۱')
    // Drop the first submission before the server sees it. The identical
    // operation ID must be retried, creating precisely one faculty.
    await admin.route('**/api/admin/faculties', route => route.abort(), { times: 1 })
    await admin.getByRole('button', { name: 'افزودن', exact: true }).click()
    await expect(admin.getByText(labels[0], { exact: true })).toBeVisible()
    const staffRow = admin.locator('.faculty-row').filter({ hasText: labels[0] })
    await expect(staffRow.locator('.faculty-room')).toHaveText(initialRoom)

    for (const [index, name] of labels.entries()) {
      if (index === 0) continue
      const response = await desktop.request.post('api/admin/faculties', { headers, data: {
        name, position: index + 1, ...(index === 1 ? { presentation_room: 'سالن علوم ٠٠٢' } : {}), password: String(340300 + index), expected_revision: 0, operation_id: crypto.randomUUID(),
      } })
      expect(response.status()).toBe(200)
    }
    await expect(admin.locator('.faculty-row')).toHaveCount(6)
    await assertLayout(admin)
    await snapshot(admin, 'admin-dashboard')
    const timeline = await desktop.newPage()
    await timeline.goto('admin#timeline')
    await expect(timeline.getByRole('heading', { name: 'نمای زنده نوبت‌ها' })).toBeVisible()
    await expect(timeline.locator('.timeline-table tbody tr')).toHaveCount(6)
    await expect(timeline.getByText('نوبتی در این روز ثبت نشده').first()).toBeVisible()
    const timelineRow = timeline.locator('.timeline-table tbody tr').filter({ hasText: labels[0] })
    const unauthTimeline = await tvContext.request.get('api/admin/timeline?day=2026-12-19')
    expect(unauthTimeline.status()).toBe(401)

    const tv = await tvContext.newPage()
    await tv.goto(baseURL!)
    await expect(tv.getByText('ارتباط برقرار است')).toBeVisible()
    await expect(tv.locator('.ticket')).toHaveCount(6)
    await expect(tv.locator('.ticket strong').first()).toHaveText('—')
    await expect(tv.locator('.ticket').nth(1).locator('.tv-room')).toHaveText('سالن علوم ۰۰۲')
    await expect(tv.locator('.ticket').nth(2).locator('.tv-room')).toHaveCount(0)
    await assertLayout(tv)
    expect(await tv.locator('.ticket').last().evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(1010)
    await snapshot(tv, 'tv-idle-1080')
    const wide = await tvContext.newPage()
    await wide.setViewportSize({ width: 3840, height: 2160 })
    await wide.goto(baseURL!)

    const staff = await staffContext.newPage()
    await staff.goto('staff')
    await expect(staff.getByRole('heading', { name: 'ورود منشی' })).toBeVisible()
    await snapshot(staff, 'staff-login')
    await staff.getByLabel('رمز دانشکده', { exact: true }).fill(staffPassword)
    await staff.getByRole('button', { name: 'ورود', exact: true }).click()
    await expect(staff.getByRole('heading', { name: labels[0] })).toBeVisible()
    await expect(staff.getByRole('button', { name: 'وارد شد' })).toBeDisabled()
    await expect(staff.locator('.staff-room')).toHaveText(initialRoom)
    await expect(staff.getByLabel('محل ارائه / اتاق')).toHaveCount(0)
    expect((await staffContext.request.get('api/admin/faculties')).status()).toBe(403)

    const engineering = tv.locator('.ticket').filter({ hasText: labels[0] })
    await expect(engineering.locator('.tv-room')).toHaveText(initialRoom)
    const started = Date.now()
    await staff.getByRole('button', { name: 'نوبت بعدی' }).click()
    await expect(engineering).toHaveClass(/state-called/)
    const latency = Date.now() - started
    console.log(`Observed first call (click to TV assertion): ${latency}ms`)
    await expect(engineering.locator('strong')).toHaveText('۱')
    await expect(engineering.locator('.queue-heartbeat')).toHaveCount(1)
    await expect(staffRow.locator('.current-ticket')).toHaveText('۱در انتظار')
    await expect(timelineRow.locator('.timeline-current .timeline-state')).toHaveText('در انتظار')
    await expect(timelineRow.locator('time')).toHaveText(/^[۰-۹]{2}:[۰-۹]{2}$/)
    expect((await staffContext.request.get('api/admin/timeline?day=2026-12-19')).status()).toBe(403)
    await staff.getByRole('button', { name: 'نوبت بعدی' }).click()
    await expect(staff.getByText('ابتدا وضعیت حضور تیم فعلی را مشخص کنید.')).toBeVisible()
    await expect(staff.getByRole('dialog')).toHaveCount(0)
    await expect(engineering.locator('strong')).toHaveText('۱')
    await staff.getByRole('button', { name: 'وارد شد' }).click()
    await expect(staff.getByRole('button', { name: 'وارد شد' })).toHaveAttribute('aria-pressed', 'true')
    await expect(engineering).toHaveClass(/state-presenting/)
    await expect(engineering.locator('strong')).toHaveText('۱')
    await expect(staffRow.locator('.current-ticket')).toHaveText('۱در جلسه')
    await expect(timelineRow.locator('.timeline-current .timeline-state')).toHaveText('حاضر')
    await expect(timelineRow.locator('time')).toHaveCount(2)

    await staffRow.getByRole('button', { name: 'ویرایش' }).click()
    await expect(roomInput).toHaveValue('اتاق 007')
    await roomInput.fill('اتاق کنفرانس ٠٢')
    await snapshot(admin, 'admin-faculty-edit')
    await admin.getByRole('button', { name: 'ذخیره' }).click()
    await expect(staffRow.locator('.faculty-room')).toHaveText(editedRoom)
    await expect(staff.locator('.staff-room')).toHaveText(editedRoom)
    await expect(engineering.locator('.tv-room')).toHaveText(editedRoom)
    await expect(engineering).toHaveClass(/state-presenting/)
    await expect(engineering.locator('strong')).toHaveText('۱')
    await expect(engineering.locator('.queue-heartbeat')).toHaveCount(0)

    const science = (await (await desktop.request.get('api/admin/faculties')).json())[1]
    expect((await desktop.request.post(`api/admin/faculties/${science.faculty_id}/actions`, { headers, data: {
      action: 'next', expected_revision: science.revision, operation_id: crypto.randomUUID(),
    } })).status()).toBe(200)
    await expect(tv.locator('.ticket.state-called')).toHaveCount(1)
    await expect(wide.locator('.ticket.state-presenting')).toHaveCount(1)
    await assertLayout(wide)
    expect(await wide.locator('.ticket').last().evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(2040)
    await snapshot(tv, 'tv-mixed-1080')
    await snapshot(wide, 'tv-mixed-4k')
    await assertLayout(staff)
    await snapshot(staff, 'staff-panel')

    const mobileStaff = await mobile.newPage()
    await mobileStaff.goto('staff')
    await expect(mobileStaff.getByRole('heading', { name: 'ورود منشی' })).toBeVisible()
    await assertLayout(mobileStaff)
    await snapshot(mobileStaff, 'mobile-staff-login')
    await mobileStaff.getByLabel('رمز دانشکده', { exact: true }).fill(staffPassword)
    await mobileStaff.getByRole('button', { name: 'ورود', exact: true }).click()
    await expect(mobileStaff.getByRole('heading', { name: labels[0] })).toBeVisible()
    await expect(mobileStaff.locator('.staff-room')).toHaveText(editedRoom)
    await assertLayout(mobileStaff)
    await snapshot(mobileStaff, 'mobile-staff-panel')
    for (const viewport of [{ width: 390, height: 650 }, { width: 320, height: 568 }]) {
      await mobileStaff.setViewportSize(viewport)
      await expect.poll(() => mobileStaff.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height)
      for (const name of ['وارد شد', 'حضور نیافت', 'نوبت بعدی', 'بازگشت به عقب']) {
        await expect(mobileStaff.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
      }
    }
    await mobileStaff.setViewportSize({ width: 390, height: 844 })
    const mobileTv = await mobile.newPage()
    await mobileTv.goto(baseURL!)
    await expect(mobileTv.locator('.ticket')).toHaveCount(6)
    await assertLayout(mobileTv)
    await snapshot(mobileTv, 'mobile-tv')

    await tvContext.setOffline(true)
    await staffContext.setOffline(true)
    await expect(tv.getByText('اتصال قطع شده')).toBeVisible()
    await expect(staff.getByText('اتصال قطع شده')).toBeVisible()
    await expect(staff.getByRole('button', { name: 'نوبت بعدی' })).toBeDisabled()
    await expect(engineering.locator('strong')).toHaveText('۱')
    await snapshot(tv, 'tv-disconnected')
    await snapshot(staff, 'staff-disconnected')
    await staffRow.getByRole('button', { name: 'ویرایش' }).click()
    await roomInput.fill('سالن جلسات 03')
    await admin.getByRole('button', { name: 'ذخیره' }).click()
    await expect(mobileStaff.locator('.staff-room')).toHaveText(reconnectedRoom)
    await expect(mobileStaff.locator('.counter strong')).toHaveText('۱')
    await expect(engineering.locator('.tv-room')).toHaveText(editedRoom)
    await expect(staff.locator('.staff-room')).toHaveText(editedRoom)
    await expect(engineering.locator('strong')).toHaveText('۱')
    await mobileStaff.getByRole('button', { name: 'نوبت بعدی' }).click()
    await expect(mobileStaff.getByRole('dialog')).toBeVisible()
    await mobileStaff.getByRole('dialog').getByRole('button', { name: 'نوبت بعدی' }).click()
    await expect(mobileStaff.locator('.counter strong')).toHaveText('۲')
    await tvContext.setOffline(false)
    await staffContext.setOffline(false)
    await expect(tv.getByText('ارتباط برقرار است')).toBeVisible()
    await expect(engineering.locator('strong')).toHaveText('۲')
    await expect(engineering.locator('.queue-heartbeat')).toHaveCount(1)
    await expect(staffRow.locator('.recent-ticket')).toHaveCount(2)
    await expect(staffRow.locator('.past-ticket')).toHaveText('۱حاضر')
    await expect(staff.locator('.counter strong')).toHaveText('۲')
    await expect(engineering.locator('.tv-room')).toHaveText(reconnectedRoom)
    await expect(staff.locator('.staff-room')).toHaveText(reconnectedRoom)
    await snapshot(tv, 'tv-reconnected')

    await mobileStaff.getByRole('button', { name: 'حضور نیافت' }).click()
    await expect(staff.getByRole('button', { name: 'حضور نیافت' })).toHaveAttribute('aria-pressed', 'true')
    await expect(engineering).toHaveClass(/state-called/)
    await expect(engineering.locator('.queue-heartbeat')).toHaveCount(0)
    await expect(tv.getByText('غایب', { exact: true })).toHaveCount(0)
    await expect(engineering.locator('strong')).toHaveText('۲')
    await expect(staffRow.locator('.current-ticket')).toHaveText('۲غایب')
    await expect(timelineRow.locator('.timeline-current .timeline-state')).toHaveText('غایب')
    await expect(timelineRow.locator('.timeline-ticket')).toHaveCount(2)
    await snapshot(staff, 'staff-absent')

    // Let the real server commit, then drop the response before the browser sees it.
    await staff.route('**/api/staff/actions', async route => {
      const upstream = await route.fetch()
      expect(upstream.ok()).toBeTruthy()
      await route.abort()
    }, { times: 1 })
    await staff.getByRole('button', { name: 'نوبت بعدی' }).click()
    await staff.getByRole('dialog').getByRole('button', { name: 'نوبت بعدی' }).click()
    await expect(engineering.locator('strong')).toHaveText('۳')
    await expect(staff.getByText('تغییر ثبت شد')).toBeVisible()
    await expect(mobileStaff.locator('.counter strong')).toHaveText('۳')
    await expect(staffRow.locator('.past-ticket')).toHaveText(['۲غایب', '۱حاضر'])
    await expect(timelineRow.locator('.timeline-ticket')).toHaveCount(3)
    await staff.getByRole('button', { name: 'بازگشت به عقب' }).click()
    await expect(engineering.locator('strong')).toHaveText('۲')
    await expect(staffRow.locator('.current-ticket')).toHaveText('۲غایب')
    await expect(staffRow.locator('.past-ticket')).toHaveText('۱حاضر')

    await staffRow.getByRole('button', { name: 'ویرایش' }).click()
    await admin.getByLabel('ترتیب نمایش').fill('۱۲')
    await admin.getByRole('button', { name: 'ذخیره' }).click()
    await expect(admin.locator('.faculty-row').last()).toContainText(labels[0])
    await staffRow.getByRole('button', { name: 'دسترسی', exact: true }).click()
    await admin.getByRole('dialog').getByRole('button', { name: 'تغییر رمز دانشکده' }).click()
    await admin.getByLabel('رمز جدید').fill(staffRotation)
    await admin.getByRole('button', { name: 'ذخیره' }).click()
    await expect(staff.getByRole('heading', { name: 'ورود منشی' })).toBeVisible()
    await expect(mobileStaff.getByRole('heading', { name: 'ورود منشی' })).toBeVisible()
    await staff.getByLabel('رمز دانشکده', { exact: true }).fill(staffPassword)
    await staff.getByRole('button', { name: 'ورود', exact: true }).click()
    await expect(staff.getByText('رمز دانشکده درست نیست')).toBeVisible()
    await staff.getByLabel('رمز دانشکده', { exact: true }).fill(staffRotation)
    await staff.getByRole('button', { name: 'ورود', exact: true }).click()
    await expect(staff.locator('.counter strong')).toHaveText('۲')

    await staffRow.getByRole('button', { name: 'نوبت', exact: true }).click()
    await admin.getByRole('button', { name: 'بازنشانی شمارنده', exact: true }).click()
    await admin.getByRole('dialog').getByRole('button', { name: 'بازنشانی شمارنده' }).click()
    await expect(engineering.locator('strong')).toHaveText('—')
    await expect(staffRow.locator('.past-ticket')).toHaveCount(0)
    await expect(timelineRow.locator('.timeline-ticket')).toHaveCount(2)
    await expect(timelineRow.locator('.timeline-current')).toHaveCount(0)
    await expect(timelineRow.locator('.timeline-state')).toHaveText(['غایب', 'حاضر'])
    await timeline.getByRole('button', { name: 'روز قبل', exact: true }).click()
    await expect(timeline.getByText('نوبتی در این روز ثبت نشده').first()).toBeVisible()
    await expect(timeline.locator('.timeline-ticket')).toHaveCount(0)
    await timeline.getByRole('button', { name: 'امروز', exact: true }).click()
    await expect(timelineRow.locator('.timeline-ticket')).toHaveCount(2)
    await snapshot(timeline, 'admin-timeline')
    await admin.getByRole('button', { name: 'بستن', exact: true }).click()
    await staffRow.getByRole('button', { name: 'ویرایش' }).click()
    await admin.getByRole('checkbox', { name: 'نمایش دانشکده و دسترسی منشی فعال باشد' }).uncheck()
    await admin.getByRole('checkbox', { name: 'حذف از نمایشگر و پایان نشست‌های منشی را تأیید می‌کنم' }).check()
    await admin.getByRole('button', { name: 'ذخیره' }).click()
    await expect(engineering).toHaveCount(0)
    await expect(staff.getByRole('heading', { name: 'ورود منشی' })).toBeVisible()

    await admin.getByRole('button', { name: 'تاریخچه نوبت‌ها' }).click()
    await expect(admin.locator('.events li').first()).toContainText('بازنشانی شمارنده')
    await snapshot(admin, 'admin-history')
    const mobileAdmin = await mobile.newPage()
    await mobileAdmin.goto('admin')
    await expect(mobileAdmin.getByRole('heading', { name: 'ورود مدیر' })).toBeVisible()
    await assertLayout(mobileAdmin)
    await snapshot(mobileAdmin, 'mobile-admin-login')
    await mobileAdmin.getByLabel('نام کاربری').fill(administrator)
    await mobileAdmin.getByLabel('رمز عبور').fill(adminPassword)
    await mobileAdmin.getByRole('button', { name: 'ورود', exact: true }).click()
    await expect(mobileAdmin.locator('.faculty-row')).toHaveCount(6)
    await assertLayout(mobileAdmin)
    await snapshot(mobileAdmin, 'mobile-admin-dashboard')
    await mobileAdmin.getByRole('button', { name: 'نمای زنده نوبت‌ها', exact: true }).click()
    await expect(mobileAdmin.locator('.timeline-table tbody tr')).toHaveCount(6)
    const pinned = mobileAdmin.locator('.timeline-table tbody tr').filter({ hasText: labels[0] }).locator('.timeline-faculty')
    await expect(pinned).toBeVisible()
    await mobileAdmin.setViewportSize({ width: 320, height: 650 })
    await assertLayout(mobileAdmin)
    const scroller = mobileAdmin.locator('.timeline-viewport')
    await expect.poll(() => scroller.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0)
    const before = await pinned.evaluate(el => el.getBoundingClientRect().right)
    await mobileAdmin.getByRole('button', { name: 'قدیمی‌تر', exact: true }).click()
    await expect.poll(() => scroller.evaluate(el => Math.abs(el.scrollLeft))).toBeGreaterThan(0)
    const after = await pinned.evaluate(el => el.getBoundingClientRect().right)
    expect(Math.abs(after - before)).toBeLessThan(2)
    await snapshot(mobileAdmin, 'mobile-admin-timeline')
    await mobileAdmin.getByRole('button', { name: 'دانشکده‌ها', exact: true }).click()
    await mobileAdmin.setViewportSize({ width: 390, height: 844 })
    await mobileAdmin.reload()
    await expect(mobileAdmin.locator('.faculty-row')).toHaveCount(6)

    const publicResponse = await tvContext.request.get('api/public/state')
    const publicRows = await publicResponse.json()
    expect(publicRows).toHaveLength(5)
    expect(Object.keys(publicRows[0]).sort()).toEqual(['awaiting_attendance', 'call_revision', 'faculty_id', 'name', 'number', 'position', 'presentation_room', 'revision', 'status'])
    expect(errors).toEqual([])
  } finally {
    await Promise.all([desktop.close(), staffContext.close(), tvContext.close(), mobile.close()])
  }
})

test('open public screen recovers after the container restarts', async ({ page }) => {
  const project = process.env.TEST_COMPOSE_PROJECT
  const envFile = process.env.TEST_COMPOSE_ENV
  test.skip(!project || !envFile, 'Requires the isolated Compose QA instance')
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const run = promisify(execFile)
  const compose = (...args: string[]) => run('docker', [
    'compose', '-p', project!, '--env-file', envFile!, '-f', '../compose.yaml', ...args,
  ])
  await page.goto('./')
  await expect(page.getByText('ارتباط برقرار است')).toBeVisible()
  const current = page.locator('.ticket.state-called strong')
  await expect(current).toHaveText('۱')
  await compose('stop', 'queue')
  try {
    await expect(page.getByText('اتصال قطع شده')).toBeVisible()
    await expect(current).toHaveText('۱')
  } finally {
    await compose('up', '--wait', '--wait-timeout', '60', '--pull', 'never')
  }
  await expect(page.getByText('ارتباط برقرار است')).toBeVisible({ timeout: 20_000 })
  await expect(current).toHaveText('۱')
})
