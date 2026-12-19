import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { expect, test, type Page } from '@playwright/test'

const adminPassword = process.env.TEST_ADMIN_PASSWORD ?? 'synthetic-only-admin'
const facultyName = 'دانشکده علوم و فناوری‌های زیستی'

async function screenshot(page: Page, name: string, mask: boolean = false) {
  const dir = process.env.TEST_ACCESS_SHOTS
  if (!dir) return
  await mkdir(dir, { recursive: true })
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: !name.startsWith('admin-'), animations: 'disabled',
    mask: mask ? [page.locator('.invite-print canvas')] : [], maskColor: '#f1eee9' })
}

test('faculty access, session revocation, downloads and staff installation', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(110_000)
  const origin = new URL(baseURL!).origin
  const options = { baseURL, colorScheme: 'dark' as const, ignoreHTTPSErrors: testInfo.project.use.ignoreHTTPSErrors }
  const manager = await browser.newContext({ ...options, viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const desktop = await browser.newContext(options)
  const mobile = await browser.newContext({ ...options, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' })
  const admin = await manager.newPage()
  const phone = await mobile.newPage()
  const staff = await desktop.newPage()
  const password = '073951'
  const frames: string[] = []
  for (const page of [admin, phone, staff]) {
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string') frames.push(payload)
    }))
  }
  const request = async (path: string, method: 'POST' | 'DELETE', data?: object) => manager.request.fetch(path, { method, data, headers: { Origin: origin } })
  try {
    await admin.goto('admin')
    await admin.getByLabel('نام کاربری').fill(process.env.TEST_ADMIN_USERNAME ?? 'qa-admin')
    await admin.getByLabel('رمز عبور', { exact: true }).fill(adminPassword)
    await admin.getByRole('button', { name: 'ورود', exact: true }).click()
    await expect(admin.getByText('ارتباط برقرار است')).toBeVisible()
    const created = await request('api/admin/faculties', 'POST', {
      name: facultyName, password, position: 99, expected_revision: 0, operation_id: crypto.randomUUID(),
    })
    expect(created.ok()).toBe(true)
    const { faculty_id: id } = await created.json()
    const row = admin.locator('.faculty-row').filter({ hasText: facultyName }).last()
    await row.getByRole('button', { name: 'دسترسی', exact: true }).click()
    const dialog = admin.getByRole('dialog')
    await dialog.getByRole('button', { name: 'نمایش رمز دانشکده' }).click()
    await expect(dialog.getByRole('status', { name: 'رمز دانشکده' })).toHaveText(password)
    await dialog.getByRole('button', { name: 'پنهان‌کردن رمز' }).click()
    const generated = admin.waitForResponse(r => r.url().endsWith(`/api/admin/faculties/${id}/invite`) && r.request().method() === 'POST')
    await dialog.getByRole('button', { name: 'ساخت رمزینه ورود' }).click()
    const invitation = await generated
    expect(invitation.headers()['cache-control']).toBe('no-store')
    const { link } = await invitation.json()
    const expectedPath = new URL('staff', baseURL!).pathname
    expect(new URL(link).pathname).toBe(expectedPath)
    expect(new URL(link).search).toBe('')
    expect(new URL(link).hash.startsWith('#invite=')).toBe(true)
    await expect(dialog.getByRole('img', { name: 'رمزینه ورود مستقیم منشی' })).toBeVisible()
    await dialog.getByRole('button', { name: 'کپی پیوند ورود' }).click()
    await expect(dialog.getByText('پیوند ورود کپی شد')).toBeVisible()
    expect(await admin.evaluate(() => navigator.clipboard.readText()) === link).toBe(true)
    const qrDownload = admin.waitForEvent('download')
    await dialog.getByRole('button', { name: 'دریافت تصویر' }).click()
    const downloadedQR = await qrDownload
    expect(downloadedQR.suggestedFilename()).toBe('faculty-qr.png')
    const qr = PNG.sync.read(await readFile((await downloadedQR.path())!))
    const decoded = jsQR(new Uint8ClampedArray(qr.data), qr.width, qr.height)
    expect(decoded?.data === link).toBe(true)
    await downloadedQR.delete()
    await admin.emulateMedia({ media: 'print' })
    await expect(admin.locator('.invite-print canvas')).toBeVisible()
    await expect(admin.getByText('کپی پیوند ورود', { exact: true })).toBeHidden()
    const print = await admin.pdf()
    expect(print.subarray(0, 4).toString()).toBe('%PDF')
    expect(print.length).toBeGreaterThan(4500)
    expect([...print.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)]).toHaveLength(1)
    if (process.env.TEST_PRIVATE_PRINT_FILE) {
      const { writeFile } = await import('node:fs/promises')
      await writeFile(process.env.TEST_PRIVATE_PRINT_FILE, print, { mode: 0o600 })
    }
    await admin.emulateMedia({ media: 'screen' })


    const connections: string[] = []
    const sockets: string[] = []
    phone.on('websocket', socket => sockets.push(socket.url()))
    phone.on('request', req => connections.push(req.url()))
    await phone.goto(decoded!.data)
    await expect(phone.getByRole('heading', { name: facultyName })).toBeVisible()
    expect(new URL(phone.url()).hash).toBe('')
    expect(connections.every(url => !url.includes('#') && !url.includes(password))).toBe(true)
    expect(connections.some(url => url.endsWith('/api/auth/staff/invite'))).toBe(true)
    const secure = new URL(baseURL!).protocol === 'https:'
    const cookie = (await mobile.cookies()).find(value => value.name === 'i2p_queue_session')
    expect(cookie).toMatchObject({ secure, httpOnly: true, sameSite: 'Strict' })
    expect(sockets.some(value => value.startsWith(secure ? 'wss:' : 'ws:'))).toBe(true)
    await phone.getByRole('button', { name: 'افزودن به صفحه اصلی' }).click()
    await expect(phone.getByRole('heading', { name: 'افزودن به صفحه اصلی' })).toBeVisible()
    await expect(phone.getByText(/در Safari/)).toBeVisible()
    await expect.poll(() => phone.evaluate(async () => (await navigator.serviceWorker.getRegistration(location.href))?.scope)).toBe(origin + expectedPath)
    expect(await phone.evaluate(() => caches.keys())).toEqual([])
    const manifest = await mobile.request.get('staff.webmanifest')
    expect(await manifest.json()).toMatchObject({ start_url: expectedPath, scope: expectedPath, display: 'standalone' })
    await screenshot(phone, 'staff-install-mobile')
    await phone.getByRole('button', { name: 'بستن راهنما' }).click()
    await phone.reload()
    await expect(phone.getByRole('button', { name: 'راهنمای نصب' })).toBeVisible()
    await phone.getByRole('button', { name: 'راهنمای نصب' }).click()
    await expect(phone.getByRole('heading', { name: 'افزودن به صفحه اصلی' })).toBeVisible()
    await phone.getByRole('button', { name: 'بستن راهنما' }).click()
    await screenshot(phone, 'staff-panel-mobile')
    await phone.getByRole('button', { name: 'رمز و دسترسی' }).click()
    await phone.getByRole('button', { name: 'نمایش رمز دانشکده' }).click()
    await expect(phone.getByRole('status', { name: 'رمز دانشکده' })).toHaveText(password)
    await phone.getByRole('button', { name: 'پنهان‌کردن رمز' }).click()
    await phone.getByRole('dialog').getByRole('button', { name: 'بستن', exact: true }).click()
    expect(await phone.evaluate(() => Object.values(localStorage).some(value => value.length > 10))).toBe(false)

    await staff.goto(link)
    await expect(staff.getByRole('heading', { name: facultyName })).toBeVisible()
    await staff.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
    await expect(staff.getByRole('heading', { name: 'افزودن به صفحه اصلی' })).toBeHidden()
    await staff.reload()
    await expect(staff.getByRole('button', { name: 'راهنمای نصب' })).toBeVisible()
    await expect(dialog.getByText('۲ نشست فعال · ۲ متصل')).toBeVisible()
    const advance = (page: Page) => page.evaluate(async () => {
      const response = await fetch(new URL('api/staff/actions', document.baseURI), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'next', expected_revision: 1, operation_id: crypto.randomUUID() }),
      })
      return response.status
    })
    const outcomes = await Promise.all([advance(staff), advance(phone)])
    expect(outcomes.sort()).toEqual([200, 409])
    await expect(phone.locator('.counter strong')).toHaveText('۱')
    await expect(staff.locator('.counter strong')).toHaveText('۱')
    await screenshot(admin, 'admin-sessions-qr', true)
    const mobileSession = dialog.locator('.session-list li').filter({ hasText: 'Safari / iOS' })
    await mobileSession.getByRole('button', { name: 'خروج نشست' }).click()
    await dialog.getByRole('button', { name: 'تأیید', exact: true }).click()
    await expect(phone.getByRole('heading', { name: 'ورود منشی' })).toBeVisible()
    await expect(staff.locator('.counter strong')).toHaveText('۱')
    await expect(dialog.getByText('۱ نشست فعال · ۱ متصل')).toBeVisible()
    await desktop.setOffline(true)
    await expect(staff.getByText('اتصال قطع شده')).toBeVisible()
    await expect(dialog.getByText('۱ نشست فعال · ۰ متصل')).toBeVisible()
    await dialog.getByRole('button', { name: 'خروج همه نشست‌ها' }).click()
    await dialog.getByRole('button', { name: 'تأیید', exact: true }).click()
    await expect(dialog.getByText('۰ نشست فعال · ۰ متصل')).toBeVisible()
    await desktop.setOffline(false)
    await expect(staff.getByRole('heading', { name: 'ورود منشی' })).toBeVisible()
    await staff.goto(link)
    await expect(staff.getByRole('heading', { name: facultyName })).toBeVisible()
    await staff.getByRole('button', { name: 'خروج', exact: true }).click()
    await expect(dialog.getByText('۰ نشست فعال · ۰ متصل')).toBeVisible()
    await dialog.getByRole('button', { name: 'ابطال پیوند' }).click()
    await dialog.getByRole('button', { name: 'تأیید', exact: true }).click()
    await expect(dialog.getByText('پیوند ورود باطل شد')).toBeVisible()
    await phone.goto(link)
    await expect(phone.getByText('پیوند ورود معتبر نیست. با رمز دانشکده وارد شوید')).toBeVisible()
    await dialog.getByRole('button', { name: 'بستن', exact: true }).click()

    // The row shortcut creates a code if none exists and reopens it without rotating.
    const show = admin.waitForResponse(r => r.url().endsWith(`/api/admin/faculties/${id}/invite/show`) && r.request().method() === 'POST')
    await row.getByRole('button', { name: 'نمایش QR Code' }).click()
    const firstQuick = (await (await show).json()).link
    await expect(dialog.getByRole('img', { name: 'رمزینه ورود مستقیم منشی' })).toBeVisible()
    await screenshot(admin, 'admin-quick-qr', true)
    await dialog.getByRole('button', { name: 'بستن', exact: true }).click()
    const reopen = admin.waitForResponse(r => r.url().endsWith(`/api/admin/faculties/${id}/invite/show`) && r.request().method() === 'POST')
    await row.getByRole('button', { name: 'نمایش QR Code' }).click()
    expect((await (await reopen).json()).link).toBe(firstQuick)
    await expect(dialog.getByRole('img', { name: 'رمزینه ورود مستقیم منشی' })).toBeVisible()
    await dialog.getByRole('button', { name: 'بستن', exact: true }).click()

    await admin.getByRole('button', { name: 'خروجی رمزها' }).click()
    await screenshot(admin, 'admin-credential-export')
    await dialog.getByLabel('رمز فعلی مدیر').fill('synthetic-wrong-password')
    await dialog.getByRole('button', { name: 'دریافت PDF' }).click()
    await expect(dialog.getByText('رمز مدیر درست نیست')).toBeVisible()
    for (const [format, signature] of [['PDF', '%PDF'], ['XLSX', 'PK']]) {
      await dialog.getByLabel('رمز فعلی مدیر').fill(adminPassword)
      const downloaded = admin.waitForEvent('download')
      await dialog.getByRole('button', { name: `دریافت ${format}` }).click()
      const file = await downloaded
      expect(file.suggestedFilename()).toBe(`faculty-credentials.${format.toLowerCase()}`)
      const contents = await readFile((await file.path())!)
      expect(contents.subarray(0, signature.length).toString()).toBe(signature)
      if (process.env.TEST_EXPORT_FILES) {
        await mkdir(process.env.TEST_EXPORT_FILES, { recursive: true })
        await file.saveAs(join(process.env.TEST_EXPORT_FILES, file.suggestedFilename()))
      }
      await file.delete()
    }
    await dialog.getByRole('button', { name: 'بستن', exact: true }).click()
    await screenshot(admin, 'admin-faculties-light')
    expect(await admin.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light')
    expect(await phone.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light')
    const bearer = new URLSearchParams(new URL(link).hash.slice(1)).get('invite')!
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.every(frame => !frame.includes(password) && !frame.includes(bearer))).toBe(true)
  } finally {
    await Promise.all([manager.close(), desktop.close(), mobile.close()])
  }
})
