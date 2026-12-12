import { test, expect } from "@playwright/test";

const URL = "/s/fixture?fixture=1";

test("marks_each_highlight_on_timeline", async ({ page }) => {
  await page.goto(URL);
  const marks = page.getByTestId("summary-intensity").getByTestId("intensity-mark");
  await expect(marks).toHaveCount(4);
  for (let i = 0; i < 4; i++) await expect(marks.nth(i)).toBeVisible();
  await expect(marks.first()).toHaveAccessibleName(/Sprint/);
});

test("selecting_marker_seeks_reel", async ({ page }) => {
  await page.goto(URL);
  const reel = page.getByTestId("summary-reel");
  const marks = page.getByTestId("intensity-mark");
  // 2.ª jugada: 1.5 s de intro + 6.5 s del sprint anterior = 8 s dentro del reel
  await marks.nth(1).click();
  await expect(reel).toHaveAttribute("data-seek-t", "8");
  // con teclado
  await marks.nth(2).focus();
  await page.keyboard.press("Enter");
  await expect(reel).toHaveAttribute("data-seek-t", "12.2");
  await expect(page.locator("video")).toHaveCount(1);
});

test("marker_without_reel_shows_value", async ({ page }) => {
  await page.goto(URL);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByTestId("intensity-mark").nth(3).click(); // esfuerzo sin reel_path
  await expect(page.getByTestId("intensity-readout")).toContainText(/\d+\.\d km\/h/);
  await expect(page.getByTestId("summary-reel")).not.toHaveAttribute("data-seek-t", /.+/);
  expect(errors).toEqual([]);
});

test("intensity_marks_accessible_name_starts_with_visible_number", async ({ page }) => {
  // WCAG 2.5.3 (axe label-content-name-mismatch): el nombre accesible contiene el texto visible.
  await page.goto(URL);
  const marks = page.getByTestId("summary-intensity").getByTestId("intensity-mark");
  await expect(marks.first()).toBeVisible();
  const n = await marks.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const mark = marks.nth(i);
    const visible = (await mark.innerText()).trim();
    expect(visible).toBe(String(i + 1));
    expect(await mark.getAttribute("aria-label")).toMatch(new RegExp(`^${visible}\\b`));
  }
});
