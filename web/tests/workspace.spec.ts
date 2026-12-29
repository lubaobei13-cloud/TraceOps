import { expect, test } from '@playwright/test'
test('incident → saved review → exported report → resolved ticket', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByText('支付接口超时', { exact: true })).toBeVisible()
  if (process.env.TAKE_SHOTS)
    await page.screenshot({ path: '../docs/workspace.png', fullPage: true })
  await page.getByRole('button', { name: '开始排查' }).click()
  await expect(page.getByText('确认建单')).toBeVisible()
  await expect(page.getByText(/连接池占用 98/)).toBeVisible()
  if (process.env.TAKE_SHOTS)
    await page.screenshot({ path: '../docs/report.png', fullPage: true })
  await page.reload()
  await page.getByRole('button', { name: '历史记录' }).click()
  await page.locator('.listRow').first().click()
  await page.getByText('确认建单').click()
  await expect(page.locator('.resultState')).toContainText('INC-')
  const download = page.waitForEvent('download')
  await page.getByText('导出 Markdown').click()
  expect((await download).suggestedFilename()).toContain('TraceOps-')
  await page.getByRole('button', { name: /工单中心/ }).click()
  await page.getByRole('button', { name: '解决', exact: true }).first().click()
  await expect(page.getByText('已解决').first()).toBeVisible()
})

test('upload, search, ask about the file, follow up and remove', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: '知识库', exact: true }).click()
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'smoke.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(
        '# 演练签到\n蓝鲸演练签到点位于云杉楼三层，编号 FALCON_CHECK。',
      ),
    })
  await expect(page.getByText('smoke.md')).toBeVisible()
  await page.locator('.search input').fill('FALCON_CHECK')
  await page.getByRole('button', { name: '检索', exact: true }).click()
  await expect(page.locator('.block').first()).toContainText('演练签到')
  await page
    .locator('.listRow')
    .filter({ hasText: 'smoke.md' })
    .getByText('提问')
    .click()
  await page.getByLabel('问题', { exact: true }).fill('蓝鲸演练签到点在哪里？')
  await page.getByText('发送问题').click()
  await expect(page.locator('.answer')).toContainText('云杉楼')
  await page.locator('.follow input').fill('签到编号是什么？')
  await page.getByRole('button', { name: '发送追问' }).click()
  await expect(page.getByText(/追问自/)).toBeVisible()
  await page.getByRole('button', { name: '知识库', exact: true }).click()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: '删除 smoke.md' }).click()
  await expect(page.getByText('smoke.md')).toHaveCount(0)
})

test('mobile custom logs and cancellation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByText('自定义日志').click()
  await page.locator('.custom textarea').fill('ERROR CONSUMER_LAG')
  await page
    .getByLabel('问题', { exact: true })
    .fill('Kafka 消息积压怎么处理？')
  await page.getByText('开始排查').click()
  await page.getByText('取消建单').click()
  await expect(page.locator('.resultState')).toContainText('已取消')
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: '菜单' }).click()
  await page.getByRole('button', { name: '知识问答' }).click()
  await expect(page.getByText('向知识库提问')).toBeVisible()
})
