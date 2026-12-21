import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

test('effective absences, archive controls and all report downloads', async ({ browser, baseURL }, testInfo) => {
  const origin = new URL(baseURL!).origin
  const headers = { Origin: origin }
  const options = { baseURL, viewport: { width: 1366, height: 768 }, ignoreHTTPSErrors: testInfo.project.use.ignoreHTTPSErrors }
  const manager = await browser.newContext(options)
  const staff = await browser.newContext(options)
  try {
    expect((await manager.request.post('api/auth/admin/login', { headers, data: {
      username: process.env.TEST_ADMIN_USERNAME ?? 'qa-admin',
      password: process.env.TEST_ADMIN_PASSWORD ?? 'synthetic-only-admin',
    } })).ok()).toBe(true)
    const created = await manager.request.post('api/admin/faculties', { headers, data: {
      name: 'دانشکدهٔ نمونهٔ گزارش', presentation_room: 'اتاق ۲۱۲', position: 99,
      password: '928347', expected_revision: 0, operation_id: crypto.randomUUID(),
    } })
    expect(created.ok()).toBe(true)
    const f = await created.json()
    expect((await staff.request.post('api/auth/staff/login', { headers, data: { password: '928347' } })).ok()).toBe(true)
    let revision: number = f.revision
    for (const action of ['next', 'absent', 'next', 'present']) {
      const result = await staff.request.post('api/staff/actions', { headers, data: {
        action, expected_revision: revision, confirm: true, operation_id: crypto.randomUUID(),
      } })
      expect(result.ok()).toBe(true)
      revision = (await result.json()).revision
    }
    const panel = await manager.newPage()
    await panel.goto('admin')
    const row = panel.locator('.faculty-row').filter({ hasText: f.name })
    await expect(row.locator('.absence-numbers li')).toHaveText('۱')
    const shots = process.env.TEST_RELEASE_SHOTS
    if (shots) {
      await mkdir(shots, { recursive: true })
      await panel.screenshot({ path: join(shots, 'absences.png'), fullPage: true })
    }
    await row.getByRole('button', { name: 'گزارش', exact: true }).click()
    await expect(panel.getByRole('heading', { name: 'گزارش‌ها و خروجی' })).toBeVisible()
    await expect(panel.getByRole('checkbox', { name: f.name })).toBeChecked()
    await panel.getByLabel('نوع گزارش').selectOption('absent')
    for (const [format, header] of [['XLSX', 'PK'], ['PDF', '%PDF'], ['PNG', '\x89PNG']]) {
      const pending = panel.waitForEvent('download')
      await panel.getByRole('button', { name: 'دریافت ' + format }).click()
      const file = await pending
      expect(file.suggestedFilename()).toBe('i2p-report.' + format.toLowerCase())
      const bytes = await readFile((await file.path())!)
      expect(bytes.subarray(0, header.length).toString('latin1')).toBe(header)
      await file.delete()
    }
    if (shots) await panel.screenshot({ path: join(shots, 'reports.png'), fullPage: true })
    await panel.setViewportSize({ width: 390, height: 844 })
    expect(await panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await panel.getByRole('button', { name: 'دانشکده‌ها', exact: true }).click()
    await row.getByRole('button', { name: 'حذف', exact: true }).click()
    await panel.getByRole('button', { name: 'بایگانی دانشکده' }).click()
    await expect(row).toHaveCount(0)
    expect((await staff.request.get('api/staff/state')).status()).toBe(401)
    await panel.getByRole('button', { name: 'بایگانی‌شده‌ها' }).click()
    await expect(row.locator('.absence-numbers li')).toHaveText('۱')
    await row.getByRole('button', { name: 'بازیابی', exact: true }).click()
    await panel.getByRole('button', { name: 'بازیابی دانشکده' }).click()
    await expect(row).toHaveCount(0)
  } finally {
    await Promise.all([manager.close(), staff.close()])
  }
})
