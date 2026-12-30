import { expect, test } from '@playwright/test';
import { appPath } from './helpers/appBase';
/**
 * GĐ8 (2026-10-13): 17 công tắc tự vẽ → `Switch` dùng chung. Hai cách gắn cần khoá hành vi:
 *  1. Công tắc NẰM TRONG <label>: bấm vào chữ hay bấm thẳng công tắc đều đổi ĐÚNG MỘT lần (Switch chặn nổi bọt nên label không bấm lặp).
 *  2. Công tắc CHỈ ĐỂ NHÌN trong hàng bấm được: bấm hàng → công tắc phản ánh trạng thái mới.
 * Trước 2026-12-30 đo ở 2 popover của màn Phân tích; màn đó đã xoá khỏi app (eb1fa51) → gắn component thật (helpers/congTacHarness.tsx).
 */
test.use({ viewport: { width: 1366, height: 900 } });
test('công tắc dùng chung: trong <label> và chỉ-để-nhìn trong hàng bấm được', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async (d) => (await import(/* @vite-ignore */ d)).mountCongTacHarness(), appPath('/tests/e2e/helpers/congTacHarness.tsx'));
  const soLan = page.getByTestId('so-lan');

  // 1) Trong <label>: bấm CHỮ rồi bấm thẳng công tắc — mỗi lượt đổi đúng một lần
  const nhan = page.getByTestId('nhan');
  const sw = nhan.getByRole('switch', { name: 'Thi đua' });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await nhan.locator('span').first().click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(soLan).toHaveText('1/0');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(soLan).toHaveText('2/0');

  // 2) Cả hàng là nút, công tắc chỉ để nhìn: bấm chữ và bấm đúng chỗ công tắc đều là bấm hàng, đổi một lần
  const hang = page.getByTestId('hang');
  const swCot = hang.locator('[role="switch"]');
  await expect(swCot).toHaveAttribute('aria-checked', 'true');
  await hang.locator('span').first().click();
  await expect(swCot).toHaveAttribute('aria-checked', 'false');
  await expect(soLan).toHaveText('2/1');
  const o = (await swCot.boundingBox())!;
  await page.mouse.click(o.x + o.width / 2, o.y + o.height / 2);
  await expect(swCot).toHaveAttribute('aria-checked', 'true');
  await expect(soLan).toHaveText('2/2');
  await page.screenshot({ path: test.info().outputPath('cong-tac-chung.png') });
});
