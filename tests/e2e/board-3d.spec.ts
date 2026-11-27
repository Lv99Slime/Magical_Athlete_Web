import { expect, test, type Page } from "@playwright/test";

async function startRace(page: Page) {
  await page.addInitScript(() => localStorage.setItem("magical-locale", "en"));
  await page.goto("/");
  await page.getByLabel("Deal random teams instead of drafting").check();
  await page
    .getByRole("button", { name: "Start local game", exact: true })
    .click();
  for (let player = 0; player < 3; player++) {
    await page.getByRole("button", { name: /— reveal/ }).click();
    await page.locator("button.racer-card:not([disabled])").first().click();
    await page.getByRole("button", { name: "Lock in 1 / 1" }).click();
  }
  const curtain = page.getByRole("button", { name: /— reveal/ });
  if (await curtain.count()) await curtain.click();
  await expect(page.getByRole("region", { name: /race board/ })).toBeVisible();
}

/**
 * Turns the 3D board on. Returns false where the browser has no usable WebGL:
 * the switch is disabled, or the board reports that it fell back to 2D.
 */
async function show3dBoard(page: Page): Promise<boolean> {
  const toggle = page.getByRole("checkbox", { name: "3D board" });
  if (await toggle.isDisabled()) return false;
  // Fast mode draws frames on demand; software WebGL cannot keep up otherwise.
  await page.getByLabel("Fast animations").check();
  await toggle.check();
  const started = page.locator('[data-board="3d"] canvas');
  const fellBack = page.locator("[data-board-fallback]");
  await expect(started.or(fellBack).first()).toBeVisible({ timeout: 30000 });
  return (await fellBack.count()) === 0;
}

test("the board starts in 2D and the 3D choice is remembered", async ({
  page,
}) => {
  await startRace(page);
  const toggle = page.getByRole("checkbox", { name: "3D board" });
  await expect(toggle).not.toBeChecked();
  await expect(page.locator(".u-track")).toBeVisible();
  // Software WebGL in CI is slow; give the canvas time to start.
  test.setTimeout(120000);
  test.skip(!(await show3dBoard(page)), "WebGL is unavailable in this browser");

  const board3d = page.locator('[data-board="3d"]');
  await expect(board3d).toBeVisible();
  await expect(board3d.locator("canvas")).toBeVisible();
  await expect(page.locator(".u-track")).toHaveCount(0);
  await expect(page.getByRole("region", { name: /race board/ })).toBeVisible();
  // The rules-facing controls and the written roster stay as HTML.
  await expect(page.locator(".turn-console")).toBeVisible();
  await expect(page.locator(".race-roster > div")).toHaveCount(3);
  // On touch screens one finger must stay free to scroll the page.
  const touchScreen = await page.evaluate(
    () => window.matchMedia("(pointer: coarse)").matches,
  );
  await expect(board3d.locator('[style*="touch-action: pan-y"]')).toHaveCount(
    touchScreen ? 1 : 0,
  );

  await page.reload();
  await page.getByRole("button", { name: /Resume saved game/ }).click();
  // Fast mode is not remembered; turn it on before the board is shown again.
  await page.getByLabel("Fast animations").check();
  const curtain = page.getByRole("button", { name: /— reveal/ });
  if (await curtain.count()) await curtain.click();
  await expect(page.getByRole("checkbox", { name: "3D board" })).toBeChecked();
  await expect(page.locator('[data-board="3d"] canvas')).toBeVisible();

  await page.getByRole("checkbox", { name: "3D board" }).uncheck();
  await expect(page.locator(".u-track")).toBeVisible();
  await expect(page.locator('[data-board="3d"]')).toHaveCount(0);
});

test("a turn can be played with the 3D board showing", async ({ page }) => {
  await startRace(page);
  test.setTimeout(120000);
  test.skip(!(await show3dBoard(page)), "WebGL is unavailable in this browser");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  // Tag the live WebGL canvas so we prove rolling and changing turns never
  // unmount or recreate the Three.js context.
  await page.evaluate(() => {
    const canvas = document.querySelector('[data-board="3d"] canvas');
    if (canvas) (canvas as HTMLCanvasElement & { __same?: boolean }).__same = true;
  });
  const rolled = page.locator('.dice-reveal[data-phase="result"]');
  for (let step = 0; step < 12 && !(await rolled.count()); step++) {
    const reveal = page.getByRole("button", { name: /— reveal/ });
    if (await reveal.count()) {
      await reveal.click();
      continue;
    }
    const decision = page.locator(".decision button");
    if (await decision.count()) {
      await decision.first().click();
      continue;
    }
    const roll = page.getByRole("button", { name: "Roll die", exact: true });
    if (await roll.count()) await roll.click();
  }
  await expect(page.locator(".dice-reveal")).toHaveAttribute(
    "data-phase",
    "result",
  );
  // A power may hand the next choice to another player, which covers the board.
  const handOff = page.getByRole("button", { name: /— reveal/ });
  if (await handOff.count()) await handOff.click();
  await expect(page.locator('[data-board="3d"] canvas')).toBeVisible({
    timeout: 30000,
  });
  const keptSameCanvas = await page.evaluate(() => {
    const canvas = document.querySelector('[data-board="3d"] canvas') as
      | (HTMLCanvasElement & { __same?: boolean })
      | null;
    return Boolean(canvas?.__same);
  });
  expect(keptSameCanvas).toBe(true);
  expect(errors).toEqual([]);
});

test("animated 3D dice rolls keep the same WebGL canvas and board position across turns", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("magical-locale", "en");
    Object.defineProperty(crypto, "getRandomValues", {
      value: (array: Uint32Array) => {
        array.fill(0x80000000);
        return array;
      },
    });
  });
  await page.goto("/");
  // Seed a clean 3-player race with passive racers so Turn 1 rolls, moves and
  // hands the turn to Player 2 without opening a decision card.
  await page.evaluate(async (modulePath) => {
    const { createGame, applyCommand, seededRandom } = await import(modulePath);
    const rng = seededRandom(71);
    let state = createGame(
      { names: ["Alice", "Bob", "Carol"], randomTeams: true },
      rng,
    );
    const ids = ["coach", "gunk", "centaur"];
    for (let i = 0; i < 3; i++) state.players[i].team = [ids[i]];
    for (let i = 0; i < 3; i++)
      state = applyCommand(
        state,
        {
          actorId: state.players[i].id,
          action: { type: "select", racerIds: [ids[i]] },
        },
        rng,
      );
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("magical-athlete", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("games");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("games", "readwrite");
        tx.objectStore("games").put(state, "local");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
      };
    });
  }, `/@fs/${process.cwd().replaceAll("\\", "/")}/packages/engine/src/index.ts`);

  await page.clock.install();
  await page.reload();
  await page.getByRole("button", { name: /Resume saved game/ }).click();
  test.setTimeout(120000);
  const toggle = page.getByRole("checkbox", { name: "3D board" });
  test.skip(await toggle.isDisabled(), "WebGL is unavailable in this browser");
  await page.clock.pauseAt(Date.now() + 1000);
  await toggle.check();
  const canvas = page.locator('[data-board="3d"] canvas');
  const fellBack = page.locator("[data-board-fallback]");
  await expect(async () => {
    await page.clock.fastForward(200);
    await expect(canvas.or(fellBack).first()).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 30000, intervals: [50] });
  test.skip((await fellBack.count()) > 0, "WebGL fell back in this browser");

  // Wait for R3F's initial ResizeObserver measurement to size the backbuffer.
  await expect(async () => {
    await page.clock.fastForward(100);
    const sized = await page.evaluate(() => {
      const el = document.querySelector(
        '[data-board="3d"] canvas',
      ) as HTMLCanvasElement | null;
      return Boolean(el && (el.width !== 300 || el.height !== 150));
    });
    expect(sized).toBe(true);
  }).toPass({ timeout: 10000, intervals: [50] });

  const baseline = await page.evaluate(() => {
    const el = document.querySelector(
      '[data-board="3d"] canvas',
    ) as HTMLCanvasElement & { __tag?: string };
    el.__tag = "persistent-3d-canvas";
    const box = document
      .querySelector(".board-canvas")!
      .getBoundingClientRect();
    return { width: el.width, height: el.height, top: Math.round(box.top) };
  });

  // Roll the die with full animations enabled and step through rolling, reveal,
  // power spotlight, movement and hand-off to Player 2's turn.
  await page.getByRole("button", { name: "Roll die", exact: true }).click();
  await expect(page.locator(".dice-reveal")).toHaveAttribute(
    "data-phase",
    "rolling",
  );
  const duringRollTop = await page.evaluate(() =>
    Math.round(
      document.querySelector(".board-canvas")!.getBoundingClientRect().top,
    ),
  );
  expect(duringRollTop).toBe(baseline.top);

  await page.clock.runFor(650);
  await page.clock.runFor(550);
  await expect(page.locator(".power-spotlight")).toBeVisible();
  const duringPowerTop = await page.evaluate(() =>
    Math.round(
      document.querySelector(".board-canvas")!.getBoundingClientRect().top,
    ),
  );
  expect(duringPowerTop).toBe(baseline.top);

  await page.clock.runFor(2500);
  await expect(page.locator(".playback-feedback")).toHaveCount(0);

  const afterTurn = await page.evaluate(() => {
    const el = document.querySelector(
      '[data-board="3d"] canvas',
    ) as (HTMLCanvasElement & { __tag?: string }) | null;
    const box = document
      .querySelector(".board-canvas")!
      .getBoundingClientRect();
    return {
      tag: el?.__tag,
      width: el?.width,
      height: el?.height,
      top: Math.round(box.top),
    };
  });
  expect(afterTurn).toEqual({
    tag: "persistent-3d-canvas",
    width: baseline.width,
    height: baseline.height,
    top: baseline.top,
  });
});
