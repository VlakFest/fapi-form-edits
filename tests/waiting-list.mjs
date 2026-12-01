import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

export const notice = "ℹ️ Na místa uvolněná v rámci waiting listu se nevztahuje případná studentská sleva.";
export const cases = [
  ["Výprava - lehátko v kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní - lehátko v kupé pro 6", true],
  ["Jiná výprava - lůžko v kupé pro 3 (se studentskou slevou)", "Čekám, jestli se uvolní - lůžko v kupé pro 3", true],
  ["Výprava - lehátko v plackartu (se studentskou slevou)", "Čekám, jestli se uvolní - lehátko v plackartu", true],
  ["Výprava – sedadlo ve voze (se studentskou slevou)", "Čekám, jestli se uvolní – sedadlo ve voze", true],
  ["Výprava - celé lehátkové kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní - celé lehátkové kupé pro 6", true],
  ["Výprava - sedadlo - tiché kupé (se studentskou slevou)", "Čekám, jestli se uvolní - sedadlo - tiché kupé", true],
  ["VÝPRAVA — LEHÁTKO V KUPÉ PRO 6 (SE STUDENTSKOU SLEVOU)", "Čekám, jestli se uvolní - lehátko v kupé pro 6", true],
  ["Lehátko v kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní: lehátko v kupé pro 6", true],
  ["Výprava - lehátko v kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní - lůžko v kupé pro 3", false],
  ["Výprava - lehátko v kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní - lehátko v kupé pro 4", false],
  ["Výprava - lehátko v kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní - celé lehátkové kupé pro 6", false],
  ["Výprava - celé lehátkové kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní - lehátko v kupé pro 6", false],
  ["Výprava - lehátko v kupé pro 6", "Čekám, jestli se uvolní - lehátko v kupé pro 6", false],
  ["Výprava - lehátko v kupé pro 6 (se studentskou slevou)", "Běžná výprava - lehátko v kupé pro 6", false],
  ["Výprava - lehátko v kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní", false],
  ["Výprava - lehátko v kupé pro 6 (se studentskou slevou)", "Čekám, jestli se uvolní - lehátko", false],
];

export function fixture(student, waiting, separate = false) {
  const row = (id, name) => `<div class="fapi-form-item product-row" id="${id}"><div><div><input id="${id}-choice" type="checkbox"><label for="${id}-choice">${name}</label></div></div><div><input type="number" value="0"></div><div class="f-w-full f-text-sm" id="${id}-description"><em>Původní popis</em></div></div>`;
  return `<!doctype html><div id="fapi-form-wrapper"><form><div class="fapi-form-items">${row("student", student)}${separate ? '</div></form><form><div class="fapi-form-items">' : ''}${row("waiting", waiting)}</div></form></div>`;
}

// Shared assertions also support a DOM-only diagnostic when Chromium is unavailable.
export async function verify(page, source) {
  for (const [student, waiting, expected] of cases) {
    await page.setContent(fixture(student, waiting));
    await page.addScriptTag({ content: source });
    const result = await page.evaluate(() => ({
      notes: document.querySelectorAll(".vf-waiting-list-student-note").length,
      text: document.querySelector("#waiting .vf-waiting-list-student-note")?.textContent,
      italicText: document.querySelector("#waiting .vf-waiting-list-student-note em")?.textContent,
      nativeDescription: document.querySelector("#waiting-description").textContent,
      classes: document.querySelector("#waiting .vf-waiting-list-student-note")?.className,
      studentNote: Boolean(document.querySelector("#student .vf-waiting-list-student-note")),
    }));
    assert.equal(result.notes, expected ? 1 : 0, `${student} / ${waiting}`);
    assert.equal(result.nativeDescription, "Původní popis");
    assert.equal(result.studentNote, false);
    if (expected) {
      assert.equal(result.text, notice);
      assert.equal(result.italicText, notice.replace("ℹ️ ", ""));
      assert.match(result.classes, /f-w-full f-text-sm/);
    }
  }
  await page.setContent(fixture(cases[0][0], cases[0][1], true));
  await page.addScriptTag({ content: source });
  assert.equal(await page.evaluate(() => document.querySelectorAll(".vf-waiting-list-student-note").length), 0);

  await page.setContent(fixture(cases[0][0], cases[0][1]));
  await page.addScriptTag({ content: source });
  // Preserve the actual control nodes and their keyboard focus during updates.
  await page.evaluate(() => {
    window.originalChoice = document.getElementById("waiting-choice");
    window.originalChoice.focus();
    document.querySelector("#student label").textContent = "Jiná položka";
  });
  await page.waitForFunction(() => !document.querySelector(".vf-waiting-list-student-note"));
  await page.evaluate((name) => { document.querySelector("#student label").textContent = name; }, cases[0][0]);
  await page.waitForFunction(() => document.querySelector(".vf-waiting-list-student-note"));
  assert.equal(await page.evaluate(() => document.activeElement === window.originalChoice && document.getElementById("waiting-choice") === window.originalChoice), true);
  await page.evaluate(() => {
    document.querySelector("#waiting input[type=number]").dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("#waiting label").append(document.createTextNode(" "));
  });
  await page.waitForFunction(() => document.querySelectorAll(".vf-waiting-list-student-note").length === 1);
  await page.evaluate(() => document.querySelector("#student").remove());
  await page.waitForFunction(() => !document.querySelector(".vf-waiting-list-student-note"));
  await page.evaluate(() => document.querySelector(".fapi-form-items").insertAdjacentHTML("beforeend", '<div class="fapi-form-item"><label>Nová výprava - lehátko v kupé pro 6 (se studentskou slevou)</label></div>'));
  await page.waitForFunction(() => document.querySelector(".vf-waiting-list-student-note"));

  // Sold-out student products still qualify; FAPI wraps their names in a span.
  await page.setContent(fixture(cases[0][0], cases[0][1]));
  await page.evaluate(() => {
    const label = document.querySelector("#student label");
    const name = document.createElement("span");
    name.className = "f-inline f-line-through";
    name.textContent = label.textContent;
    label.replaceChildren(name);
    document.getElementById("student-choice").disabled = true;
    document.querySelector("#student input[type=number]").disabled = true;
  });
  await page.addScriptTag({ content: source });
  assert.equal(await page.evaluate(() => document.querySelector("#waiting .vf-waiting-list-student-note")?.textContent), notice);
  return cases.length;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await chromium.launch();
  try {
    const source = await readFile("fapi-custom.js", "utf8");
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await verify(page, source);
      await page.close();
    }
    console.log(`Waiting-list notice: ${cases.length} matching cases and dynamic updates passed at 390px and 1280px.`);
  } finally {
    await browser.close();
  }
}
