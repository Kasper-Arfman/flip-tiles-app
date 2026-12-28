import { expect, type Page } from "@playwright/test";

// A real tap in the middle of an element. (Not click(): that waits until the element stands still,
// and the button to tap pulses forever. Something over it gets the tap instead, as on a phone.)
export async function tap(page: Page, selector: string) {
  const element = page.locator(selector);
  await expect(element, selector).toBeVisible();
  await page.waitForTimeout(250); // (a person's speed: the screen may be drawn again after the last tap)
  const box = (await element.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}
