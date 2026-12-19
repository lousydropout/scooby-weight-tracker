import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
const library = [192, 512].map((n) =>
  resolve("public/icons/icon-" + n + "x" + n + ".png"),
);
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true });
const sheet = (page: Page) => page.getByRole("dialog");
const weight = (page: Page, name: string) =>
  page.getByLabel(name + "’s weight (lb)");
async function switchTo(page: Page, name: string) {
  await page
    .getByLabel("Choose profile")
    .selectOption({ label: name === "Vincent" ? "Vincent (me)" : name });
  await expect(heading(page, name)).toBeVisible();
}
async function login(page: Page, profile = "Vincent") {
  await page.goto("/");
  await page.getByLabel("Email address").fill("member@example.org");
  await button(page, "Email me a code").click();
  await page.getByLabel("Email code").fill("123456");
  await button(page, "Sign in").click();
  await expect(heading(page, "Scooby")).toBeVisible();
  if (profile !== "Scooby") await switchTo(page, profile);
}
async function addPet(page: Page, name: string) {
  await page.getByLabel("Choose profile").selectOption("add-pet");
  await page.getByLabel("Pet name").fill(name);
  await button(page, "Add pet").click();
  await expect(heading(page, name)).toBeVisible();
}
async function seed(page: Page, profile: string, amount: string, at: string) {
  const result = await page.request.post("/mock/" + profile, {
    headers: { Authorization: "Bearer test-access" },
    data: { action: "add", requestId: randomUUID(), weight: amount, at },
  });
  expect(result.ok()).toBeTruthy();
}
test.beforeEach(async ({ request, page }) => {
  const reset = await request.post("/__test/reset", {
    headers: { "X-Test-Reset": "1" },
  });
  expect(reset.status()).toBe(200);
  page.setDefaultTimeout(8000);
});

test("rejects a bad code, restores the session on reload, and signs out", async ({
  page,
  request,
}) => {
  expect((await request.get("/mock/me?format=history")).status()).toBe(401);
  await page.goto("/");
  await page.getByLabel("Email address").fill("member@example.org");
  await button(page, "Email me a code").click();
  await page.getByLabel("Email code").fill("000000");
  await button(page, "Sign in").click();
  await expect(page.getByRole("alert")).toContainText("Sign-in failed");
  await page.getByLabel("Email code").fill("123456");
  await button(page, "Sign in").click();
  await expect(heading(page, "Scooby")).toBeVisible();
  await page.reload();
  await expect(heading(page, "Scooby")).toBeVisible();
  await button(page, "Settings").click();
  await button(page, "Sign out").click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("direct and paired entries stay with their selected pet and person", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Mochi Moon");
  await button(page, "Log weight").click();
  await expect(button(page, "Pet only")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await weight(page, "Mochi Moon").fill("6.123");
  await page.getByLabel("Date and time").fill("2024-05-01T12:00");
  await button(page, "Save weight").click();
  await expect(button(page, /6.123 lb/)).toBeVisible();
  await button(page, "Log weight").click();
  await button(page, "Person + pet").click();
  await expect(page.getByLabel("Person", { exact: true })).toHaveValue(
    "vincent",
  );
  await page.getByLabel("Person", { exact: true }).selectOption("jackie");
  await page.getByLabel("Together (lb)").fill("123.4");
  await page.getByLabel("Jackie alone (lb)").fill("130");
  await expect(button(page, "Save both weights")).toBeDisabled();
  await page.getByLabel("Jackie alone (lb)").fill("116.55");
  await expect(sheet(page).getByRole("status")).toContainText("6.85 lb");
  await button(page, "Save both weights").click();
  await expect(button(page, /6.85 lb/)).toBeVisible();
  await switchTo(page, "Jackie");
  await expect(button(page, /116.55 lb/)).toBeVisible();
  await switchTo(page, "Vincent");
  await expect(heading(page, "No weigh-ins for Vincent yet")).toBeVisible();
  await switchTo(page, "Scooby");
  await expect(heading(page, "No weigh-ins for Scooby yet")).toBeVisible();
  await page.reload();
  await switchTo(page, "Mochi Moon");
  await expect(button(page, / lb/)).toHaveCount(2);
});

test("protects against duplicate pet names and preserves per-pet drafts", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Mochi");
  await button(page, "Settings").click();
  await button(page, "Add pet").click();
  await page.getByLabel("Pet name").fill("  mOCHi  ");
  await button(page, "Add pet").click();
  await expect(page.getByRole("alert")).toContainText("already in use");
  await page.getByLabel("Pet name").fill("Pancake");
  await button(page, "Add pet").click();
  await expect(heading(page, "Pancake")).toBeVisible();
  await button(page, "Log weight").click();
  await weight(page, "Pancake").fill("4.5");
  const pet = page.getByLabel("Pet", { exact: true });
  await pet.selectOption({ label: "Mochi" });
  await expect(weight(page, "Mochi")).toHaveValue("");
  await weight(page, "Mochi").fill("8");
  await pet.selectOption({ label: "Pancake" });
  await expect(weight(page, "Pancake")).toHaveValue("4.5");
  await button(page, "Save weight").click();
  await expect(button(page, /4.5 lb/)).toBeVisible();
  await switchTo(page, "Mochi");
  await expect(heading(page, "No weigh-ins for Mochi yet")).toBeVisible();
});

test("edits, deletes, undoes and restores a weight after reloading", async ({
  page,
}) => {
  await login(page);
  await button(page, "Log weight").click();
  await weight(page, "Vincent").fill("150");
  await button(page, "Save weight").click();
  await button(page, "Edit").click();
  await weight(page, "Vincent").fill("150.075");
  await page.getByLabel(/Note/).fill("Before dinner");
  await button(page, "Save changes").click();
  await expect(page.getByText("Before dinner")).toBeVisible();
  const remove = async () => {
    await button(page, "Delete").click();
    await sheet(page)
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect(heading(page, "No weigh-ins for Vincent yet")).toBeVisible();
  };
  await remove();
  await button(page, "Undo").click();
  await expect(button(page, /150.075 lb/)).toBeVisible();
  await remove();
  await page.reload();
  await switchTo(page, "Vincent");
  await button(page, "Settings").click();
  await button(page, /Deleted weigh-ins/).click();
  await button(page, /150.075 lb/).click();
  await button(page, "Restore").click();
  await expect(page.getByText("Before dinner")).toBeVisible();
});

test("shifts the graph window, inspects a reading and plays both orders", async ({
  page,
}) => {
  await login(page);
  for (const [d, w] of [
    ["2024-01-03", "21.2"],
    ["2024-07-02", "23.4"],
    ["2024-12-05", "25.6"],
  ]) {
    await seed(page, "scooby", w, d + "T12:00:00Z");
  }
  await switchTo(page, "Scooby");
  await page.getByLabel("Trend range").selectOption("0");
  await button(page, "Open full screen graph").click();
  await button(page, "Zoom in").click();
  await button(page, "Earlier dates").click();
  await button(page, "All").click();
  await page.getByLabel("Through").fill("2024-08-01");
  await expect(
    sheet(page).getByRole("button", { name: /23.4 lb/ }),
  ).toBeVisible();
  await sheet(page).getByRole("button", { name: "Present" }).click();
  const show = page.getByRole("dialog", { name: "Scooby presentation" });
  await button(page, "Presentation options").click();
  await button(page, /^Use chart dates/).click();
  await expect(show).toContainText("1 / 2");
  await expect(show).toContainText("Aug 1, 2024");
  await show.getByText("All time", { exact: true }).click();
  await expect(show).toContainText("1 / 3");
  await expect(show.getByLabel("Photo order")).toHaveValue("shuffle");
  await show.getByLabel("Photo order").selectOption("chronological");
  await show.getByLabel("Playback speed").selectOption("4");
  await show.getByRole("button", { name: "Play", exact: true }).click();
  await expect(show.getByRole("button", { name: "Replay" })).toBeVisible();
  await show.getByRole("button", { name: "Previous slide" }).click();
  await expect(show).toContainText("23.4 lb");
  await button(page, "Close presentation").click();
  await button(page, "Close full screen").click();
});

const tiles = (page: Page) => button(page, /^Open .* photo \d/);
async function uploadPair(page: Page) {
  await button(page, "Photos").click();
  await page.getByLabel("Choose photos").setInputFiles(library);
  await expect(button(page, "Choose next date · 2 left")).toBeEnabled();
  await button(page, /^Date for undated photos/).click();
  await page.getByLabel("Year", { exact: true }).selectOption("2024");
  await page
    .getByLabel("Month", { exact: true })
    .selectOption({ label: "May" });
  await button(page, /^May 5, 2024,/).click();
  await button(page, "Apply to 2 undated photos").click();
  const caption = page.getByLabel("Caption 1", { exact: true });
  await caption.pressSequentially("Morning");
  await expect(caption).toBeFocused();
  await expect(caption).toHaveValue("Morning");
  await page.getByLabel("Caption 2", { exact: true }).fill("Sunset");
  await button(page, "Upload 2 photos").click();
}

test("keeps a daily favorite first in both presentations even without weight data", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Mochi");
  await uploadPair(page);
  await expect(tiles(page)).toHaveCount(2);
  await expect(page.getByAltText("Sunset")).toBeVisible();
  await button(page, /^Open .*Sunset/).click();
  await button(page, "Edit").click();
  await button(page, "Favorite").click();
  await expect(tiles(page).first()).toHaveAccessibleName(
    /photo 1, favorite, Sunset/,
  );
  await page.reload();
  await switchTo(page, "Mochi");
  await expect(heading(page, "No weigh-ins for Mochi yet")).toBeVisible();
  await button(page, "Photos").click();
  await button(page, "Present").click();
  const show = page.getByRole("dialog", { name: "Mochi presentation" });
  await show.getByText("All time", { exact: true }).click();
  await expect(show.getByLabel("Photo order")).toHaveValue("shuffle");
  await expect(show.getByRole("figure")).toContainText("Sunset");
  await show.getByLabel("Photo order").selectOption("chronological");
  await expect(show.getByRole("figure")).toContainText("Sunset");
  await button(page, "Next slide").click();
  await expect(show.getByRole("figure")).toContainText("Morning");
  await button(page, "Close presentation").click();
  await switchTo(page, "Scooby");
  await button(page, "Photos").click();
  await expect(button(page, "Add photos")).toBeVisible();
  await expect(tiles(page)).toHaveCount(0);
});

test.describe("Interrupted uploads", () => {
  // Intercept the real POST after it is persisted. WebKit bypasses routing if a worker controls the page.
  test.use({ serviceWorkers: "block" });
  test("retries a lost upload response without duplicating either saved photo", async ({
    page,
  }) => {
    await login(page);
    await switchTo(page, "Scooby");
    const attempts: string[] = [];
    await page.route("**/mock/scooby", async (route) => {
      const req = route.request();
      if (req.method() !== "POST" || req.postDataJSON().action !== "addPhoto")
        return route.continue();
      attempts.push(req.postDataJSON().requestId);
      const response = await route.fetch();
      expect(response.ok()).toBeTruthy();
      if (attempts.length === 1)
        return route.fulfill({ status: 503, json: { message: "Test outage" } });
      await route.fulfill({ response });
    });
    await uploadPair(page);
    await button(page, "Retry 1 photo").click();
    await expect(sheet(page)).toHaveCount(0);
    expect(attempts).toHaveLength(3);
    expect(attempts[2]).toBe(attempts[0]);
    expect(attempts[1]).not.toBe(attempts[0]);
    await page.reload();
    await switchTo(page, "Scooby");
    await button(page, "Photos").click();
    await expect(tiles(page)).toHaveCount(2);
    await expect(button(page, /^Open .*Morning/)).toBeVisible();
    await expect(button(page, /^Open .*Sunset/)).toBeVisible();
  });
});
test("saves a weigh-in photo, moves and restores it independently of the reading", async ({
  page,
}) => {
  await login(page);
  await button(page, "Log weight").click();
  await weight(page, "Vincent").fill("151");
  await page.getByLabel("Date and time").fill("2024-05-05T14:00");
  await page.getByLabel("Choose a photo").setInputFiles(library[0]);
  await expect(page.getByAltText("Selected weigh-in")).toBeVisible();
  await button(page, "Save weight").click();
  await expect(button(page, /151\.0 lb/)).toBeVisible();
  await button(page, "Photos").click();
  await expect(page.getByText("1 weigh-in", { exact: true })).toBeVisible();
  await tiles(page).click();
  await button(page, "Edit").click();
  await button(page, /^Gallery date,/).click();
  await expect(button(page, "May 5, 2024, 1 weigh-in")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "May 7, 2024, No weigh-in").click();
  await page.getByLabel("Caption").fill("Park walk");
  await button(page, "Close").click();
  await button(page, "Keep editing").click();
  await expect(page.getByLabel("Caption")).toHaveValue("Park walk");
  await expect(button(page, /^Gallery date,/)).toContainText("May 7");
  await button(page, "Save changes").click();
  await expect(page.getByText("No weigh-in", { exact: true })).toBeVisible();
  await button(page, /^Open .*Park walk/).click();
  await button(page, "Edit").click();
  await button(page, "Delete photo").click();
  await expect(heading(page, "Delete photo?")).toBeVisible();
  await button(page, "Delete photo").click();
  await button(page, "Deleted photos (1)").click();
  await tiles(page).click();
  await button(page, "Restore photo").click();
  await expect(heading(page, "No deleted photos")).toBeVisible();
  await button(page, "Return to photos").click();
  await expect(button(page, /^Open .*Park walk/)).toBeVisible();
  await page.reload();
  await switchTo(page, "Vincent");
  await expect(button(page, /151\.0 lb/)).toBeVisible();
});

test("reloads just the app shell offline and recovers without caching history", async ({
  page,
  context,
}) => {
  await login(page);
  await seed(page, "vincent", "135.5", "2024-11-04T12:10:00Z");
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker?.controller))
    .toBe(true);
  await page.reload();
  await switchTo(page, "Vincent");
  await expect(button(page, /135.5 lb/)).toBeVisible();
  const paths = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const req of await cache.keys())
        paths.push(new URL(req.url).pathname);
    }
    return paths;
  });
  expect(paths).toContain("/");
  expect(paths.some((path) => path.startsWith("/mock"))).toBeFalsy();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/Can’t load your tracker/)).toBeVisible();
  await expect(button(page, /135.5 lb/)).toHaveCount(0);
  await context.setOffline(false);
  await button(page, "Try again").click();
  await switchTo(page, "Vincent");
  await expect(button(page, /135.5 lb/)).toBeVisible();
});

test("rejects a stale edit from another tab without overwriting the saved weight", async ({
  page,
  context,
}) => {
  await login(page);
  await seed(page, "vincent", "133.2", "2024-10-11T12:30:00Z");
  await page.reload();
  const other = await context.newPage();
  await other.goto("/");
  for (const tab of [page, other]) {
    await switchTo(tab, "Vincent");
    await expect(button(tab, /133\.2 lb/)).toBeVisible();
    await button(tab, "Edit").click();
  }
  await weight(page, "Vincent").fill("133.6");
  await button(page, "Save changes").click();
  await expect(button(page, /133\.6 lb/)).toBeVisible();
  await weight(other, "Vincent").fill("133.7");
  await button(other, "Save changes").click();
  await expect(sheet(other).getByRole("alert")).toContainText(
    "A reading changed",
  );
  await expect(weight(other, "Vincent")).toHaveValue("133.7");
  await other.reload();
  await switchTo(other, "Vincent");
  await expect(button(other, /133\.6 lb/)).toBeVisible();
  await expect(button(other, /133\.7 lb/)).toHaveCount(0);
});

test("appearance follows the system, persists overrides and updates browser colors", async ({
  page,
}) => {
  const html = page.locator("html");
  const scheme = async (value: "light" | "dark") => {
    await expect(html).toHaveCSS("color-scheme", value);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      value === "light" ? "#f4f8fb" : "#101a27",
    );
  };
  const option = (name: string) => page.getByRole("radio", { name });
  await page.emulateMedia({ colorScheme: "dark" });
  await login(page);
  await scheme("dark");
  await button(page, "Settings").click();
  await expect(option("System")).toBeChecked();
  await page.emulateMedia({ colorScheme: "light" });
  await scheme("light");
  await option("Dark").check();
  await scheme("dark");
  await expect(sheet(page)).toBeVisible();
  await page.reload();
  await scheme("dark");
  await button(page, "Settings").click();
  await expect(option("Dark")).toBeChecked();
  await option("Light").check();
  await page.emulateMedia({ colorScheme: "dark" });
  await scheme("light");
  await button(page, "Sign out").click();
  await page.getByLabel("Email address").waitFor();
  await page.reload();
  await scheme("light");
  await login(page);
  await button(page, "Settings").click();
  await option("System").check();
  await scheme("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await scheme("light");
});

// Build a tiny JPEG with an embedded EXIF DateTimeOriginal and OffsetTimeOriginal.
// The camera's March 1 is still February 29 in the browser's time zone.
async function datedPhoto(page: Page) {
  const pixels = await page.evaluate(
    () =>
      document.createElement("canvas").toDataURL("image/jpeg").split(",")[1],
  );
  const jpeg = Buffer.from(pixels, "base64");
  const exif = Buffer.concat([
    Buffer.from("Exif\0\0"),
    Buffer.from(
      "49492a0008000000" + // little-endian TIFF
        "010069870400010000001a00000000000000" + // ExifIFD at 26
        "0200039002001400000038000000" + // DateTimeOriginal at 56
        "11900200070000004c00000000000000",
      "hex",
    ), // OffsetTimeOriginal at 76
    Buffer.from("2024:03:01 00:15:00\0+09:00\0"),
  ]);
  const marker = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return {
    name: "camera.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.concat([
      jpeg.subarray(0, 2),
      marker,
      exif,
      jpeg.subarray(2),
    ]),
  };
}

test("matches a camera date with nearby weigh-ins and keeps its original timestamp after moving", async ({
  page,
}) => {
  await seed(page, "vincent", "140", "2024-02-29T22:30:00Z");
  await seed(page, "vincent", "141", "2024-03-01T01:30:00Z");
  await seed(page, "vincent", "142", "2024-03-03T18:00:00Z");
  await seed(page, "scooby", "22", "2024-03-01T19:00:00Z");
  await login(page);
  await button(page, "Photos").click();
  await page.getByLabel("Choose photos").setInputFiles(await datedPhoto(page));
  await expect(sheet(page)).toContainText("Taken Mar 1, 2024 · 00:15");
  await expect(button(page, /^Gallery date 1,/)).toContainText("No weigh-in");
  await expect(button(page, /Mar 3, 2024 2 days later/)).toBeVisible();
  await button(page, /Feb 29, 2024 1 day earlier/).click();
  await expect(button(page, /^Gallery date 1,/)).toContainText("2 weigh-ins");
  await button(page, "Upload 1 photo").click();
  await tiles(page).click();
  await button(page, "Edit").click();
  await expect(sheet(page)).toContainText("Taken Mar 1, 2024 · 00:15");
  await button(page, /^Gallery date,/).click();
  await expect(button(page, "Feb 29, 2024, 2 weigh-ins")).toHaveClass(
    /has-reading/,
  );
  await button(page, "Next month").click();
  await expect(button(page, "Mar 1, 2024, No weigh-in")).not.toHaveClass(
    /has-reading/,
  );
  await button(page, "Mar 3, 2024, 1 weigh-in").click();
  await button(page, "Save changes").click();
  await expect(heading(page, "Mar 3, 2024")).toBeVisible();
});

test("searches only chosen photos within two days and uploads only approved matches", async ({
  page,
}) => {
  await seed(page, "vincent", "141", "2024-03-03T18:00:00Z");
  await login(page);
  await button(page, "Photos").click();
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/mock/vincent"))
      writes.push(
        req.postDataJSON().action === "uploadOriginal"
          ? "original"
          : req.postDataJSON().day,
      );
  });
  await button(page, "Find matching photos").click();
  const camera = await datedPhoto(page);
  const older = {
    ...camera,
    name: "older.jpg",
    buffer: Buffer.from(camera.buffer),
  };
  older.buffer.write("2024:02:29", older.buffer.indexOf("2024:03:01"));
  await page.getByLabel("Photos to search", { exact: true }).setInputFiles([
    camera,
    older,
    { ...camera, name: "other.jpg" },
    {
      name: "undated.png",
      mimeType: "image/png",
      buffer: Buffer.from("bad"),
    },
  ]);
  await expect(sheet(page)).toContainText("2 matches for Vincent");
  await expect(sheet(page)).toContainText("1 outside the date range");
  await expect(sheet(page)).toContainText("1 without a readable date");
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(button(page, "Review 0 photos")).toBeDisabled();
  await page.getByRole("checkbox").first().check();
  await button(page, "Review 1 photo").click();
  await expect(button(page, /^Gallery date 1,/)).toContainText("Mar 3, 2024");
  await expect(sheet(page)).toContainText("Taken Mar 1, 2024");
  expect(writes).toEqual([]);
  await button(page, "Upload 1 photo").click();
  await expect(tiles(page)).toHaveCount(1);
  expect(writes).toEqual(["original", "2024-03-03"]);
});
test("shows dated photos on landscape history and full-screen graph, with manual rotation controls", async ({
  page,
}) => {
  await seed(page, "vincent", "141", "2024-05-05T18:00:00Z");
  await login(page);
  await uploadPair(page);
  await expect(tiles(page)).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, "History").click();
  const panel = page.getByRole("complementary", { name: "Weight photos" });
  await button(page, "Open full screen graph").waitFor();
  await expect(panel).toHaveCount(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(panel).toContainText("May 5, 2024");
  await button(page, "Pause photo rotation").click();
  const first = await panel.locator("img").getAttribute("alt");
  await button(page, "Next photo").click();
  await expect(panel.locator("img")).not.toHaveAttribute("alt", first!);
  await button(page, "Previous photo").click();
  await expect(panel.locator("img")).toHaveAttribute("alt", first!);
  await button(page, "Open full screen graph").click();
  await expect(
    sheet(page).getByRole("complementary").locator("img"),
  ).toBeVisible();
  await expect(sheet(page).getByRole("complementary")).toContainText(
    "May 5, 2024",
  );
  await expect(
    sheet(page).getByRole("slider", { name: "Inspect weigh-ins" }),
  ).toBeInViewport();
  await button(page, "Close full screen").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel).toHaveCount(0);
});

test("checks a chosen folder including subfolders without uploading", async ({
  page,
}, testInfo) => {
  await seed(page, "vincent", "141", "2024-03-01T18:00:00Z");
  await login(page);
  await button(page, "Photos").click();
  await button(page, "Find matching photos").click();
  const folder = page.getByLabel("Folder to search");
  test.skip((await folder.count()) === 0, "Browser has no directory picker");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const root = testInfo.outputPath("photos");
  await mkdir(resolve(root, "nested"), { recursive: true });
  await writeFile(
    resolve(root, "nested", "camera.jpg"),
    (await datedPhoto(page)).buffer,
  );
  await folder.setInputFiles(root);
  await expect(sheet(page)).toContainText("Same-day weigh-in");
  await button(page, "Close").click();
  await expect(tiles(page)).toHaveCount(0);
});

// Exercise real touch input in Chromium and pointer dragging in WebKit.
async function swipePhoto(panel: Locator, direction: "left" | "right") {
  const page = panel.page();
  const img = panel.locator("img");
  await expect(img).toBeVisible();
  await expect(img).toHaveJSProperty("draggable", false);
  const box = (await img.boundingBox())!;
  const y = box.y + box.height / 2;
  const dx = ((direction === "left" ? -1 : 1) * box.width) / 2;
  const x = box.x + box.width / 2 - dx / 2;
  if (page.context().browser()?.browserType().name() === "chromium") {
    const session = await page.context().newCDPSession(page);
    try {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + dx, y }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } finally {
      await session.detach();
    }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 5 });
    await page.mouse.up();
  }
}

test("photo swipes and arrows follow edited gallery dates on history and the full-screen graph", async ({
  page,
}) => {
  await seed(page, "vincent", "140", "2024-05-01T15:00:00Z");
  await seed(page, "vincent", "141", "2024-05-02T01:00:00Z");
  await seed(page, "vincent", "143", "2024-05-05T18:00:00Z");
  await login(page);
  await button(page, "Photos").click();
  await page
    .getByLabel("Choose photos")
    .setInputFiles([library[0], library[1], library[0]]);
  for (const [i, d] of [5, 7, 1].entries()) {
    await button(page, new RegExp("^Gallery date " + (i + 1) + ",")).click();
    await button(page, new RegExp("^May " + d + ", 2024,")).click();
  }
  await button(page, "Upload 3 photos").click();
  await expect(tiles(page)).toHaveCount(3);
  await button(page, /^Open May 7, 2024 photo/).click();
  await button(page, "Edit").click();
  await button(page, /^Gallery date,/).click();
  await button(page, /^May 2, 2024,/).click();
  await button(page, "Save changes").click();
  await expect(heading(page, "May 2, 2024")).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await button(page, "History").click();
  const summary = page.locator(".summary .current");
  const panel = page.getByRole("complementary", { name: "Weight photos" });
  await expect(panel).toContainText("May 5, 2024");
  await swipePhoto(panel, "right");
  await expect(button(page, "Start photo rotation")).toBeVisible();
  await expect(summary).toContainText("May 2, 2024");
  await button(page, "Previous photo").click();
  await expect(summary).toContainText("141.0 lb");
  await expect(summary).toContainText("May 1, 2024");
  await expect(page.locator(".readingLine[aria-expanded=true]")).toContainText(
    "141.0",
  );
  await expect(page.locator(".photo-point")).toBeVisible();
  await expect(button(page, "Previous photo")).toBeInViewport();
  await button(page, "Open full screen graph").click();
  const chart = sheet(page);
  await expect(chart.locator(".graph-reading")).toContainText("141.0 lb");
  await expect(chart.getByRole("complementary")).toContainText("May 1, 2024");
  await swipePhoto(chart.getByRole("complementary"), "left");
  await expect(chart.getByRole("complementary")).toContainText(
    "Photo · May 2, 2024",
  );
  await expect(chart.locator(".graph-reading")).toContainText("≈141.5 lb");
  await expect(chart.locator(".graph-reading")).toContainText("Estimated");
  await expect(chart.locator(".graph-reading")).toContainText("May 2, 2024");
  await expect(chart.locator(".graph-focus.estimated")).toBeVisible();
  await expect(chart.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await chart.getByRole("button", { name: "Add weigh-in" }).click();
  await expect(page.getByLabel("Date and time")).toHaveValue(/^2024-05-02T/);
  await expect(weight(page, "Vincent")).toHaveValue("");
  await button(page, "Close").click();
  await chart.getByRole("button", { name: "Next photo" }).click();
  await expect(chart.locator(".graph-reading")).toContainText("143.0 lb");
  await swipePhoto(chart.getByRole("complementary"), "right");
  await expect(chart.locator(".graph-reading")).toContainText("May 2, 2024");
  await expect(chart.locator(".graph-focus")).toBeVisible();
  await button(page, "Close full screen").click();
  await swipePhoto(panel, "left");
  await expect(summary).toContainText("Estimated");
  await expect(summary).toContainText("≈141.5 lb");
  await expect(summary).toContainText("May 2, 2024");
  await expect(panel).toContainText("Photo · May 2, 2024");
  await expect(page.locator(".photo-point")).toBeVisible();
  await button(page, "Previous photo").click();
  await expect(summary).toContainText("141.0 lb");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(summary).toContainText("143.0 lb");
  await button(page, "Present").click();
  const show = page.getByRole("dialog", { name: "Vincent presentation" });
  await show.getByRole("button", { name: "All time" }).click();
  await show.getByRole("button", { name: "Next slide" }).click();
  await show.getByRole("button", { name: "Next slide" }).click();
  await expect(show).toContainText("3 / 4");
  await show.getByRole("button", { name: "Add weigh-in" }).click();
  await weight(page, "Vincent").fill("142");
  await button(page, "Save weight").click();
  await expect(show).toContainText("Weight saved · 142.0 lb · May 2, 2024");
  await expect(show).toContainText("3 / 4");
  await expect(show.locator(".show-weight")).toHaveText("142.0 lb");
  await expect(show.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(
    show.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
});
test("protects a paired draft and saves the photo and note on the chosen profile only", async ({
  page,
}) => {
  await login(page);
  await page.setViewportSize({ width: 667, height: 375 });
  await button(page, "Log weight").click();
  await button(page, "Person + pet").click();
  await page.getByLabel("Together (lb)").fill("180");
  await page.getByLabel("Vincent alone (lb)").fill("143");
  await expect(page.locator(".compact-result")).toBeInViewport();
  await expect(button(page, "Save both weights")).toBeInViewport();
  await sheet(page)
    .getByRole("button", { name: "Scooby", exact: true })
    .click();
  await page.getByLabel(/Note for Scooby/).fill("After breakfast");
  await page.getByLabel("Choose a photo").setInputFiles(library[0]);
  await expect(page.getByAltText("Selected weigh-in")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "Keep editing")).toBeFocused();
  await button(page, "Keep editing").click();
  await expect(page.getByLabel(/Note for Scooby/)).toHaveValue(
    "After breakfast",
  );
  await button(page, "Save both weights").click();
  await expect(heading(page, "Scooby")).toBeVisible();
  await expect(page.locator(".toast")).toContainText(
    "Scooby 37.0 lb · Vincent 143.0 lb",
  );
  await expect(
    page.getByText("After breakfast", { exact: true }),
  ).toBeVisible();
  await button(page, "Photos").click();
  await expect(tiles(page)).toHaveCount(1);
  await button(page, "History").click();
  await switchTo(page, "Vincent");
  await expect(button(page, /143\.0 lb/)).toBeVisible();
  await expect(page.getByText("After breakfast", { exact: true })).toHaveCount(
    0,
  );
  await button(page, "Photos").click();
  await expect(tiles(page)).toHaveCount(0);
});
test("reviews an undated search result without reselecting the file", async ({
  page,
}) => {
  await seed(page, "vincent", "141", "2024-03-03T18:00:00Z");
  await login(page);
  await button(page, "Photos").click();
  await button(page, "Find matching photos").click();
  await page
    .getByLabel("Photos to search", { exact: true })
    .setInputFiles(library[0]);
  await button(page, "Choose dates for 1 photo").click();
  await button(page, "Choose missing date").click();
  await expect(heading(page, "Gallery date")).toBeVisible();
  await button(page, /^Mar 3, 2024,/).click();
  await button(page, "Upload 1 photo").click();
  await expect(tiles(page)).toHaveCount(1);
});
test("keeps zoom controls in place when the selected reading has no photos in range", async ({
  page,
}) => {
  await seed(page, "vincent", "130", "2024-01-01T12:00:00Z");
  await seed(page, "vincent", "133", "2024-05-05T12:00:00Z");
  await login(page);
  await uploadPair(page);
  await expect(tiles(page)).toHaveCount(2);
  await button(page, "History").click();
  for (const [width, height] of [
    [667, 375],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator(".carousel-frame")).toBeVisible();
    const open = button(page, "Open full screen graph");
    await open.focus();
    await open.press("Enter");
    const chart = sheet(page);
    const slider = chart.getByRole("slider", { name: "Inspect weigh-ins" });
    await slider.press("Home");
    await expect(chart).toContainText("No photo on Jan 1");
    const zoom = button(page, "Zoom in");
    const position = await zoom.boundingBox();
    await zoom.click();
    await expect(chart.getByRole("button", { name: "Next photo" })).toHaveCount(
      0,
    );
    await expect(
      chart.getByRole("button", { name: "Add photo" }),
    ).toBeVisible();
    expect(await zoom.boundingBox()).toEqual(position);
    await button(page, "Zoom out").click();
    expect(await zoom.boundingBox()).toEqual(position);
    await button(page, "Close full screen").click();
    await expect(open).toBeFocused();
  }
});
test("compares real and estimated weights, opens the selected range and follows milestones", async ({
  page,
}) => {
  for (const [d, value] of [
    ["01", "130"],
    ["11", "132"],
    ["14", "131"],
    ["21", "134"],
    ["31", "136"],
  ]) {
    await seed(page, "vincent", value, "2024-01-" + d + "T17:00:00Z");
  }
  await login(page);
  await button(page, "Insights").click();
  const insights = page.getByRole("region", { name: "Vincent’s insights" });
  await expect(insights).toContainText("+6.0 lb");
  await expect(insights).toContainText("+4.6%");
  await expect(insights.locator(".insight-legend")).toContainText("133.7 lb");
  await expect(insights.locator(".moving-average")).toBeVisible();
  await button(page, "3-reading average").click();
  await expect(insights.locator(".moving-average")).toHaveCount(0);
  await button(page, "3-reading average").click();
  await button(page, "7 days").click();
  await expect(insights).toContainText("Estimated");
  await expect(insights).toContainText("+1.4 lb");
  await expect(insights).toContainText("134.6 lb");
  await expect(insights).toContainText("Jan 24, 2024");
  await expect(insights.locator(".baseline-estimate")).toBeVisible();
  await button(page, "Open full screen graph").click();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue(
    "2024-01-24",
  );
  await expect(page.getByLabel("Through")).toHaveValue("2024-01-31");
  await button(page, "Close full screen").click();
  await button(page, "90 days").click();
  await expect(insights).toContainText("Less than 90 days logged");
  await button(page, "All time").click();
  await expect(insights).toContainText("5 weigh-ins");
  await button(page, "Compare with a target").click();
  await page.getByLabel(/Target or lower/).fill("132");
  await page.getByLabel(/Upper limit/).fill("137");
  await button(page, "Apply target").click();
  await expect(insights).toContainText("Within range");
  await expect(button(page, /Target ·/)).toBeInViewport();
  // The target editor is below the fold on phones. Check the header from the top.
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [844, 390],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(button(page, "Insights")).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(button(page, "Log weight")).toBeInViewport();
  }
  await button(page, /First weigh-in/).click();
  await expect(page.locator(".readingLine[aria-expanded=true]")).toContainText(
    "130.0 lb",
  );
  await expect(page.locator(".readingLine[aria-expanded=true]")).toBeFocused();
  await page.reload();
  await switchTo(page, "Vincent");
  await button(page, "Insights").click();
  await expect(button(page, "Compare with a target")).toBeVisible();
});

test("renames, archives and restores a pet with a private portrait and intact timeline", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Pippin");
  await button(page, "Edit pet profile").click();
  await page.getByLabel("Pet name").fill("Maple");
  await page.getByLabel(/Breed/).fill("Terrier mix");
  await page.getByLabel(/Birthday/).fill("2022-04-01");
  await page.getByLabel(/Adoption date/).fill("2022-01-01");
  await expect(button(page, "Save profile")).toBeDisabled();
  await page.getByLabel(/Adoption date/).fill("2022-06-01");
  await page.getByLabel("Pet picture").setInputFiles(library[0]);
  await expect(page.getByAltText("Pet portrait")).toBeVisible();
  await button(page, "Save profile").click();
  await expect(heading(page, "Maple")).toBeVisible();
  await expect(page.locator(".pet-portrait img")).toHaveAttribute(
    "src",
    /^data:image/,
  );
  await button(page, "Log weight").click();
  await weight(page, "Maple").fill("24.5");
  await page.getByLabel("Date and time").fill("2024-05-05T12:00");
  await page.getByLabel(/Note/).fill("Spring walk");
  await button(page, "Save weight").click();
  await expect(button(page, /24.5 lb/)).toContainText("2 yr 1 mo");
  await uploadPair(page);
  await expect(tiles(page)).toHaveCount(2);
  await button(page, "Edit pet profile").click();
  await button(page, "Archive pet").click();
  await button(page, "Archive pet").click();
  await expect(heading(page, "Vincent")).toBeVisible();
  await expect(page.getByLabel("Choose profile")).not.toContainText("Maple");
  await page.reload();
  await button(page, "Settings").click();
  await button(page, "Restore Maple").click();
  await expect(heading(page, "Maple")).toBeVisible();
  await expect(page.locator(".profile-select")).toContainText("Terrier mix");
  await expect(page.locator(".pet-portrait img")).toHaveAttribute(
    "src",
    /^data:image/,
  );
  await expect(button(page, /24.5 lb/)).toBeVisible();
  await button(page, "Photos").click();
  await expect(tiles(page)).toHaveCount(2);
  await tiles(page).first().click();
  await expect(sheet(page)).toContainText("Spring walk");
  await expect(sheet(page)).toContainText("Age · 2 yr 1 mo");
});

test("browses the compact gallery, compares two dates, moves and soft-deletes a selection", async ({
  page,
}) => {
  await seed(page, "vincent", "120", "2024-05-01T18:00:00Z");
  await seed(page, "vincent", "130", "2024-05-11T18:00:00Z");
  await login(page);
  await button(page, "Photos").click();
  await page
    .getByLabel("Choose photos")
    .setInputFiles([library[0], library[1], library[0]]);
  for (const [i, d] of [6, 11, 1].entries()) {
    await button(page, new RegExp("^Gallery date " + (i + 1) + ",")).click();
    await button(page, new RegExp("^May " + d + ", 2024,")).click();
    await page
      .getByLabel("Caption " + (i + 1), { exact: true })
      .fill("Memory " + d);
  }
  await button(page, "Upload 3 photos").click();
  await expect(tiles(page)).toHaveCount(3);
  await button(page, "Compact grid").click();
  await expect(page.locator(".all-grid .album-tile")).toHaveCount(3);
  await tiles(page).last().click();
  const viewer = page.getByRole("dialog", { name: "Photo viewer" });
  await expect(viewer).toContainText("120.0 lb");
  await swipePhoto(viewer, "left");
  await expect(viewer).toContainText("≈125.0 lb · Estimated");
  const frame = viewer.locator(".zoom-frame");
  await expect(frame.locator("img")).toBeVisible();
  // A preview can appear before the full photo accepts pinch gestures.
  await expect(button(page, "Zoom in")).toBeEnabled();
  if (page.context().browser()?.browserType().name() === "chromium") {
    const box = (await frame.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const session = await page.context().newCDPSession(page);
    try {
      const fingers = (d: number) => [
        { x: cx - d, y: cy, id: 1 },
        { x: cx + d, y: cy, id: 2 },
      ];
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: fingers(28),
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: fingers(56),
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await expect(button(page, "Reset zoom")).toHaveText(
        /^(19[89]|20[012])%$/,
      );
      await expect(viewer).toContainText("Memory 6");
      await button(page, "Reset zoom").click();
    } finally {
      await session.detach();
    }
  }
  await button(page, "Zoom in").click();
  await expect(button(page, "Reset zoom")).toHaveText("200%");
  await button(page, "Reset zoom").click();
  await page.keyboard.press("ArrowRight");
  await expect(viewer).toContainText("Memory 11");
  await button(page, "Close photo").click();
  await button(page, "Then & Now").click();
  await expect(sheet(page)).toContainText("10 days apart");
  await expect(sheet(page)).toContainText("+10.0 lb");
  await button(page, "Close comparison").click();
  await button(page, "Select").click();
  await button(page, /^Select May 6,/).click();
  await button(page, /^Select May 1,/).click();
  await button(page, "Then & Now").click();
  await expect(sheet(page)).toContainText("+5.0 lb (estimated)");
  await button(page, "Close comparison").click();
  await button(page, "Change date").click();
  await button(page, /^New gallery date,/).click();
  await button(page, /^May 3, 2024,/).click();
  await button(page, "Move 2 photos").click();
  await expect(button(page, /^Open May 3, 2024 photo/)).toHaveCount(2);
  await button(page, "Select").click();
  await button(page, /^Select .*Memory 6/).click();
  await button(page, /^Select .*Memory 1$/).click();
  await button(page, "Delete").click();
  await button(page, "Delete 2 photos").click();
  await expect(tiles(page)).toHaveCount(1);
  await button(page, "Deleted photos (2)").click();
  await expect(tiles(page)).toHaveCount(2);
  await tiles(page).first().click();
  await button(page, "Restore photo").click();
  await expect(tiles(page)).toHaveCount(1);
});

test("downloads a private weight CSV and dated JPEG archive for the current profile", async ({
  page,
}) => {
  await seed(page, "scooby", "30", "2024-05-05T18:00:00Z");
  await login(page);
  await button(page, "Log weight").click();
  await weight(page, "Vincent").fill("151.25");
  await page.getByLabel("Date and time").fill("2024-05-05T14:00");
  await page.getByLabel("Choose a photo").setInputFiles(library[0]);
  await expect(page.getByAltText("Selected weigh-in")).toBeVisible();
  await button(page, "Save weight").click();
  await expect(button(page, /151\.25 lb/)).toBeVisible();
  await button(page, "Settings").click();
  await button(page, "Export history").click();
  async function download(name: string, suffix: string) {
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe("Vincent-" + suffix);
    return readFileSync(await file.path());
  }
  const csv = (await download("Download CSV", "weights.csv")).toString();
  expect(csv).toContain('"151.25","lb"');
  expect(csv).not.toContain("Scooby");
  await button(page, "Prepare photo ZIP").click();
  const files = unzipSync(await download("Download ZIP", "photos-1.zip"));
  expect(Object.keys(files)).toHaveLength(2);
  expect(strFromU8(files["photos.csv"])).toContain("2024-05-05-001.jpg");
  expect([...files["2024-05-05-001.jpg"].slice(0, 3)]).toEqual([255, 216, 255]);
  await page.getByLabel("Photo files").selectOption("original");
  await button(page, "Prepare photo ZIP").click();
  const originals = unzipSync(
    await download("Download ZIP", "originals-1.zip"),
  );
  expect(
    Buffer.from(originals["2024-05-05-001-icon-192x192.png"]).equals(
      readFileSync(library[0]),
    ),
  ).toBe(true);
});

test.describe("Large gallery fixture", () => {
  test.use({ serviceWorkers: "block" });
  test("browses 1,080 photo dates without downloading the library and filters by year", async ({
    page,
  }) => {
    test.setTimeout(90000);
    const dates = Array.from({ length: 1080 }, (_, i) =>
      new Date(Date.UTC(2025, 11, 31 - i)).toISOString().slice(0, 10),
    );
    const images = dates.map((day, i) => ({
      id: "demo" + i,
      day,
      created: day + "T19:00:00Z",
      captured: "",
      caption: "Photo " + i,
      version: 1,
      favorite: i % 10 === 0,
      deleted: false,
    }));
    const bytes = readFileSync(library[0]).toString("base64");
    let thumbs = 0;
    let fullImages = 0;
    await page.route("**/mock/*?format=history*", async (route) => {
      const response = await route.fetch();
      if (response.ok())
        await route.fulfill({
          response,
          json: { ...(await response.json()), images },
        });
      else await route.fulfill({ response });
    });
    await page.route("**/mock/*?format=gallery-photo*", async (route) => {
      if (route.request().url().includes("small=1")) thumbs++;
      else fullImages++;
      await route.fulfill({ json: { photo: bytes } });
    });
    await login(page);
    await button(page, "Photos").click();
    await expect(page.getByText("1080 photos", { exact: true })).toBeVisible();
    await button(page, "Compact grid").click();
    const grid = page.locator(".all-grid .album-tile");
    await expect(grid).toHaveCount(36);
    await expect(grid.first().locator("img")).toBeVisible();
    const firstTile = await grid.first().elementHandle();
    const first = thumbs;
    expect(first).toBeLessThan(36);
    const start = Date.now();
    for (let n = 36; n < 1080; n += 36) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(grid.nth(n)).toBeAttached();
    }
    await grid.last().scrollIntoViewIfNeeded();
    await expect(grid.last().locator("img")).toBeVisible();
    expect(await grid.locator("img").count()).toBeLessThan(60);
    // Appending pages must preserve existing DOM nodes and defer offscreen work.
    const elapsed = Date.now() - start;
    expect(await firstTile?.evaluate((el) => el.isConnected)).toBe(true);
    expect(fullImages).toBe(0);
    expect(thumbs).toBeLessThan(1080);
    expect(elapsed).toBeLessThan(30000);
    console.log(
      "Gallery 1080: initial requests",
      first,
      "scroll ms",
      elapsed,
      "thumbnail requests",
      thumbs,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page
      .getByLabel("Filter photos by year or month")
      .selectOption("2025");
    await expect(page.getByText("365 photos", { exact: true })).toBeVisible();
    await button(page, "Favorites").click();
    await expect(page.getByText("37 photos", { exact: true })).toBeVisible();
    await button(page, "Without weigh-ins").click();
    await expect(grid.first()).toContainText("Dec 31, 25");
    await button(page, "Settings").click();
    await button(page, "Export history").click();
    await expect(page.getByLabel("ZIP part").locator("option")).toHaveCount(11);
  });
});

test("reviews favorite photos by year, creates a playable video and returns to the same slide", async ({
  page,
}) => {
  test.setTimeout(65000);
  await login(page);
  await addPet(page, "Biscuit");
  await uploadPair(page);
  await button(page, /^Open .*Sunset/).click();
  await button(page, "Edit").click();
  await button(page, "Favorite").click();
  await expect(tiles(page).first()).toHaveAccessibleName(/favorite, Sunset/);
  await button(page, "Present").click();
  await button(page, "Presentation options").click();
  await button(page, /^Start at first photo/).click();
  await expect(page.getByLabel("Start date")).toHaveValue("2024-05-05");
  await button(page, "Presentation options").click();
  await button(page, /^Show captions/).click();
  await button(page, "Done").click();
  await expect(page.getByRole("figure")).not.toContainText("Sunset");
  await button(page, "Next slide").click();
  await button(page, "Year in Review").click();
  const movie = page.getByRole("dialog", { name: "Year in Review" });
  await expect(movie.getByLabel("Review year")).toHaveValue("2024");
  const card = movie.locator("canvas[role=img]");
  await expect(card).toBeVisible();
  await button(page, "Next card").click();
  await expect(card).not.toHaveAccessibleName(/Sunset/);
  await button(page, "Captions").click();
  await button(page, "Next card").click();
  await expect(card).toHaveAccessibleName(/Sunset/);
  await page.getByLabel("Video speed").selectOption("4");
  await button(page, "Play preview").click();
  await expect(page.getByLabel("Video position")).toHaveValue("2");
  await button(page, /Create video/).click();
  const save = movie.getByRole("link", { name: /Save MP4|Save WebM/ });
  await expect(save).toBeVisible({ timeout: 25000 });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    save.click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^Biscuit-2024-Year-in-Review\.(mp4|webm)$/,
  );
  expect(readFileSync(await download.path()).length).toBeGreaterThan(10000);
  const video = movie.locator("video");
  await expect
    .poll(() => video.evaluate((v) => (v as HTMLVideoElement).readyState))
    .toBeGreaterThan(1);
  const duration = await video.evaluate(
    (v) => (v as HTMLVideoElement).duration,
  );
  expect(duration).toBeCloseTo(2.1, 1);
  await button(page, "Captions").click();
  await expect(save).toHaveCount(0);
  await button(page, "Back to presentation").click();
  await expect(page.getByLabel("Presentation position")).toHaveValue("1");
});

test("keeps human weights private by default and supports recorded-only reviews", async ({
  page,
}) => {
  await seed(page, "vincent", "123", "2023-12-16T18:00:00Z");
  await seed(page, "vincent", "124", "2024-01-12T18:00:00Z");
  await seed(page, "vincent", "127", "2024-07-01T18:00:00Z");
  await login(page);
  await button(page, "Present").click();
  await button(page, "Year in Review").click();
  await expect(button(page, "Weights")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.getByText(/Turn on Weights/)).toBeVisible();
  await button(page, "Weights").click();
  const card = page.locator("canvas[role=img]");
  await expect(card).toHaveAccessibleName(/2 weigh-ins/);
  await page.getByLabel("Video position").fill("3");
  await expect(card).toHaveAccessibleName(/\+3.0 lb/);
  await page.getByLabel("Review year").selectOption("2023");
  await expect(card).toHaveAccessibleName(/1 weigh-in/);
  await button(page, "Back to presentation").click();
  await button(page, "All time").click();
  await button(page, "Export video").click();
  await button(page, "Weights").click();
  await expect(card).toHaveAccessibleName(/3 weigh-ins/);
});

test("saves a milestone alone, opts into review, links photos by day and restores the event", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Poppy");
  await button(page, "Memories").click();
  await button(page, "Add milestone").click();
  await page.getByLabel("Milestone title").fill("First haircut");
  await page.getByLabel("Event date").fill("2024-05-05");
  await page.getByLabel("Category").selectOption("grooming");
  await page.getByLabel("Note").fill("Private note");
  await button(page, "Save milestone").click();
  await expect(heading(page, "First haircut")).toBeVisible();
  await button(page, "Year in Review").click();
  await expect(button(page, "Milestones")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await button(page, "Milestones").click();
  await button(page, "Next card").click();
  await expect(page.locator("canvas[role=img]")).toHaveAccessibleName(
    /First haircut/,
  );
  await expect(page.locator("canvas[role=img]")).not.toHaveAccessibleName(
    /Private note/,
  );
  await button(page, "Back to memories").click();
  await button(page, "Add photos").click();
  await expect(heading(page, "No photos for May 5, 2024")).toBeVisible();
  const picking = page.waitForEvent("filechooser");
  await button(page, "Add photos").click();
  await (await picking).setFiles(library);
  await button(page, "Upload 2 photos").click();
  await expect(tiles(page)).toHaveCount(2);
  await switchTo(page, "Vincent");
  await button(page, "Memories").click();
  await expect(heading(page, "First haircut")).toHaveCount(0);
  await switchTo(page, "Poppy");
  await button(page, "Memories").click();
  await expect(button(page, "2 photos")).toBeVisible();
  await button(page, "Edit First haircut").click();
  await page.getByLabel("Milestone title").fill("Puppy cut");
  await button(page, "Save milestone").click();
  await button(page, "Edit Puppy cut").click();
  await button(page, "Delete milestone").click();
  await button(page, "Delete").click();
  await page.getByText("Deleted milestones (1)").click();
  await button(page, /^Restore Puppy cut/).click();
  await button(page, "Restore").click();
  await expect(heading(page, "Puppy cut")).toBeVisible();
  await expect(button(page, "2 photos")).toBeVisible();
  await button(page, "Open photo for Puppy cut").click();
  await button(page, "Edit").click();
  await expect(heading(page, "Photo details")).toBeVisible();
});

test("marks an event between readings without creating a weight", async ({
  page,
}) => {
  await seed(page, "vincent", "130", "2024-01-01T17:00:00Z");
  await seed(page, "vincent", "140", "2024-01-11T17:00:00Z");
  await login(page);
  await button(page, "Memories").click();
  await button(page, "Add milestone").click();
  await page.getByLabel("Milestone title").fill("First 5K");
  await page.getByLabel("Event date").fill("2024-01-06");
  await button(page, "Save milestone").click();
  await expect(heading(page, "First 5K")).toBeVisible();
  await button(page, "History").click();
  await page.getByLabel("Trend range").selectOption("0");
  await expect(page.locator(".event-line line")).toHaveAttribute(
    "stroke-dasharray",
    "4 3",
  );
  await button(page, "Open full screen graph").click();
  await expect(page.locator(".event-pin")).toHaveCount(1);
  await button(page, "Chart milestones").click();
  await expect(page.locator(".chart-event")).toContainText("First 5K");
  await button(page, "Close").click();
  await expect(
    page.getByRole("slider", { name: "Inspect weigh-ins" }),
  ).toHaveAttribute("aria-valuemax", "2");
});

test("records a simulated walk on just the selected pet and releases location on stop", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const geo = {
      watchPosition(fn: PositionCallback) {
        const send = (latitude: number) =>
          fn({
            timestamp: Date.now(),
            coords: { accuracy: 3, latitude, longitude: -122.1 },
          } as GeolocationPosition);
        send(47);
        const timer = setTimeout(() => send(47.0001), 1300);
        return timer;
      },
      clearWatch(id: number) {
        clearTimeout(id);
        document.body.dataset.stopped = "yes";
      },
    };
    Object.defineProperty(navigator, "geolocation", { value: geo });
  });
  await login(page);
  await expect(button(page, "Exercise")).toHaveCount(0);
  await addPet(page, "Mango");
  await button(page, "Exercise").click();
  await button(page, "Start exercise").click();
  await expect(page.getByText("0.01 mi", { exact: true })).toBeVisible();
  await button(page, "Stop exercise").click();
  await expect(sheet(page).getByLabel("Distance (mi)")).not.toBeFocused();
  await expect(button(page, "Save exercise")).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator("body")).toHaveAttribute("data-stopped", "yes");
  const saved = page.waitForRequest(
    (r) => r.method() === "POST" && r.postDataJSON()?.action === "addCare",
  );
  await button(page, "Save exercise").click();
  const body = (await saved).postDataJSON();
  expect(body.meters).toBe(11);
  expect(body.startTime).toMatch(/^\d{2}:\d{2}$/);
  expect(body.withPerson).toBe("vincent");
  expect(body.seconds).toBeGreaterThan(0);
  expect(JSON.stringify(body)).not.toMatch(
    /latitude|longitude|coords|47\.0001|-122\.1/,
  );
  await expect(page.getByText(/0.01 mi · GPS estimate/)).toBeVisible();
  await switchTo(page, "Scooby");
  await button(page, "Health").click();
  await expect(page.getByText(/No entries for Scooby/)).toBeVisible();
  await switchTo(page, "Mango");
  await button(page, "Health").click();
  await button(page, "Edit Walk").click();
  await sheet(page).getByLabel("Distance (mi)").fill("1.25");
  await button(page, "Save exercise").click();
  await expect(page.getByText(/1.25 mi · Manual/)).toBeVisible();
  await button(page, "Edit Walk").click();
  await button(page, "Delete entry").click();
  await button(page, "Delete").click();
  await page.getByText("Deleted entries (1)").click();
  await button(page, /Restore Walk/).click();
  await button(page, "Restore").click();
  await expect(page.getByText(/1.25 mi · Manual/)).toBeVisible();
});
test("includes current medication in a private report, completes a reminder and keeps care out of memories", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Peach");
  await button(page, "Health").click();
  await button(page, "Add entry").click();
  await sheet(page).getByLabel("Type").selectOption("medication");
  await sheet(page).getByLabel("Title").fill("Example treatment");
  await sheet(page).getByLabel("Dosage and schedule").fill("Sample schedule");
  await sheet(page).getByLabel(/Note/).fill("Sensitive note");
  await sheet(page)
    .getByLabel(/Reminder date/)
    .fill("2024-01-01");
  await button(page, "Save entry").click();
  await expect(page.getByText(/Overdue ·/)).toBeVisible();
  await button(page, "Mark Example treatment done").click();
  await button(page, "Complete").click();
  await expect(page.getByText(/Overdue ·/)).toHaveCount(0);
  await button(page, "Vet report").click();
  await expect(button(page, /Include notes/)).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await button(page, "Prepare PDF").click();
  const file = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  const bytes = readFileSync(await (await file).path());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  await button(page, "Close").click();
  await button(page, "Memories").click();
  await expect(heading(page, "Milestones")).toBeVisible();
  await expect(page.getByText("Example treatment")).toHaveCount(0);
});

test("keeps activity and daily goals with the pet across profiles, edits and clears", async ({
  page,
}) => {
  await login(page);
  await expect(button(page, "Set goals")).toHaveCount(0);
  await addPet(page, "Clover");
  await button(page, "Health").click();
  await button(page, "Add entry").click();
  await sheet(page).getByLabel("Type").selectOption("exercise");
  await sheet(page).getByLabel("Activity").fill("Trail walk");
  await sheet(page).getByLabel("Minutes").fill("15");
  await sheet(page).getByLabel("Distance (mi)").fill("1.25");
  await button(page, "Save exercise").click();
  await expect(button(page, "Edit Trail walk")).toBeVisible();
  await button(page, "History").click();
  await button(page, "Set goals").click();
  await sheet(page).getByLabel("Time (minutes)").fill("30");
  await sheet(page).getByLabel("Distance (miles)").fill("1.25");
  await button(page, "Save goals").click();
  await expect(page.getByLabel("miles goal 100%")).toBeVisible();
  await switchTo(page, "Scooby");
  await expect(button(page, "Set goals")).toBeVisible();
  await switchTo(page, "Clover");
  await expect(page.getByLabel("min goal 50%")).toBeVisible();
  await button(page, "View exercise analytics").click();
  await expect(page.getByText("1 session · 1 active day")).toBeVisible();
  await button(page, "Month").click();
  await button(page, /Distance.*1.25 mi/).click();
  await button(page, /1 session · 1.25 mi/).click();
  await expect(button(page, "Day")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Trail walk")).toBeVisible();
  await button(page, "Edit goals").click();
  await button(page, "Clear both fields").click();
  await button(page, "Save goals").click();
  await expect(button(page, "Set goals")).toBeVisible();
  await switchTo(page, "Scooby");
  await switchTo(page, "Clover");
  await expect(button(page, "Set goals")).toBeVisible();
});

test("two Walk sessions on one day survive reload and can be edited and deleted independently", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Pebble");
  await button(page, "Health").click();
  for (const minutes of ["10", "20"]) {
    await button(page, "Add entry").click();
    await sheet(page).getByLabel("Type").selectOption("exercise");
    await sheet(page).getByLabel("Activity").fill("Walk");
    await sheet(page).getByLabel("Minutes").fill(minutes);
    await sheet(page).getByLabel("Distance (mi)").fill("0.25");
    await button(page, "Save exercise").click();
    await expect(sheet(page)).toHaveCount(0);
  }
  await page.reload();
  await switchTo(page, "Pebble");
  await button(page, "Set goals").click();
  await sheet(page).getByLabel("Time (minutes)").fill("30");
  await sheet(page).getByLabel("Distance (miles)").fill("0.5");
  await button(page, "Save goals").click();
  await expect(page.getByLabel("miles goal 100%")).toBeVisible();
  await expect(page.getByLabel("min goal 100%")).toBeVisible();
  await button(page, "View exercise analytics").click();
  await button(page, "Day").click();
  await expect(page.getByText("2 sessions · 1 active day")).toBeVisible();
  await expect(button(page, /Duration.*00:30:00/)).toBeVisible();
  await button(page, "Open journal").click();
  const first = page.getByRole("article").filter({ hasText: "00:10:00" });
  await first.getByRole("button", { name: "Edit Walk" }).click();
  await sheet(page).getByLabel("Minutes").fill("12");
  await button(page, "Save exercise").click();
  await page
    .getByRole("article")
    .filter({ hasText: "00:12:00" })
    .getByRole("button", { name: "Edit Walk" })
    .click();
  await button(page, "Delete entry").click();
  await button(page, "Delete").click();
  await expect(button(page, "Edit Walk")).toHaveCount(1);
  await expect(page.getByText(/00:20:00 · 0.25 mi/)).toBeVisible();
  await button(page, "History").click();
  await expect(page.getByLabel("miles goal 50%")).toBeVisible();
  await button(page, "View exercise analytics").click();
  await expect(page.getByText("1 session · 1 active day")).toBeVisible();
});

test("family timeline keeps walks in time order with separate participant and recorder", async ({
  page,
}) => {
  await login(page);
  await expect(button(page, "Family timeline")).toHaveCount(0);
  await addPet(page, "Willow");
  await button(page, "Health").click();
  for (const [time, person] of [
    ["09:10", "jackie"],
    ["07:00", "vincent"],
  ]) {
    await button(page, "Add entry").click();
    await sheet(page).getByLabel("Type").selectOption("exercise");
    await sheet(page).getByLabel("Activity").fill("Walk");
    await sheet(page).getByLabel("Date", { exact: true }).fill("2025-03-01");
    await sheet(page).getByLabel("Start time").fill(time);
    await expect(sheet(page).getByLabel("Exercised with")).toHaveValue(
      "vincent",
    );
    await sheet(page).getByLabel("Exercised with").selectOption(person);
    await sheet(page).getByLabel("Minutes").fill("18");
    await sheet(page).getByLabel("Distance (mi)").fill("0.75");
    await button(page, "Save exercise").click();
    await expect(sheet(page)).toHaveCount(0);
  }
  await page.reload();
  await switchTo(page, "Willow");
  await expect(button(page, "Family timeline")).toHaveAccessibleDescription(
    /With Jackie/,
  );
  await expect(button(page, "Family timeline")).toContainText(
    "9:10 AM · With Jackie",
  );
  await button(page, "Family timeline").click();
  const feed = page.getByRole("region", { name: "Family timeline" });
  const entries = feed.getByRole("article");
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText("Walk with Jackie");
  await expect(entries.first()).toContainText("00:18:00 · 0.75 mi");
  await expect(entries.first()).toContainText("Logged by Vincent");
  await expect(entries.last()).toContainText("7:00 AM");
  await feed.getByLabel("Filter timeline").selectOption("Photo");
  await expect(entries).toHaveCount(0);
  await feed.getByLabel("Filter timeline").selectOption("Exercise");
  await button(page, "Refresh timeline").click();
  await expect(entries).toHaveCount(2);
  await button(page, "Back to dashboard").click();
  await switchTo(page, "Scooby");
  await button(page, "Family timeline").click();
  await expect(feed.getByText("Walk with Jackie")).toHaveCount(0);
});

test("opens Scooby first and keeps a personal history shortcut above the landscape footer", async ({
  page,
}) => {
  await login(page, "Scooby");
  await seed(page, "scooby", "36.7", "2026-01-12T07:00:00Z");
  await page.reload();
  await expect(heading(page, "Scooby")).toBeVisible();
  await expect(page.locator(".now")).toContainText("36.7");
  await button(page, "Log weight").click();
  await button(page, "Person + pet").click();
  await expect(page.getByLabel("Person", { exact: true })).toHaveValue(
    "vincent",
  );
  await button(page, "Close").click();
  for (const [width, height] of [
    [667, 375],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await switchTo(page, "Vincent");
    await expect(heading(page, "No weigh-ins for Vincent yet")).toBeVisible();
    const link = button(page, "View Scooby’s history");
    await expect(link).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY)).toBe(0);
    const footer = await page.locator("footer").boundingBox();
    const box = await link.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(footer!.y);
    await link.click();
    await expect(heading(page, "Scooby")).toBeVisible();
    await expect(page.locator(".now")).toContainText("36.7");
    const tabs = page
      .getByRole("group", { name: "Profile views" })
      .getByRole("button");
    await expect(tabs).toHaveCount(5);
    expect(
      await tabs.evaluateAll((els) =>
        els.every((e) => e.scrollWidth <= e.clientWidth + 1),
      ),
    ).toBe(true);
  }
});

test("reviews a missing original before restoring and downloading the exact file", async ({
  page,
}) => {
  await page.goto("/");
  const file = await datedPhoto(page);
  const jpeg = file.buffer.toString("base64");
  const headers = { Authorization: "Bearer test-access" };
  const id = randomUUID();
  const add = await page.request.post("/mock/scooby", {
    headers,
    data: {
      action: "addPhoto",
      requestId: id,
      day: "2024-05-01",
      caption: "Spring",
      captured: "2024-03-01T00:15:00+09:00",
      jpeg,
      thumb: jpeg,
    },
  });
  expect(add.ok()).toBe(true);
  await page.request.post("/mock/scooby", {
    headers,
    data: {
      action: "favoritePhoto",
      id,
      version: 1,
      requestId: randomUUID(),
      favorite: true,
    },
  });
  await login(page, "Scooby");
  await button(page, "Photos").click();
  await button(page, "Restore originals").click();
  const uploads: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT") uploads.push(r.url());
  });
  await page
    .locator('input[aria-label="Choose originals"]')
    .setInputFiles([file, { ...file, name: "duplicate.jpg" }]);
  await expect(button(page, "Confirm match")).toHaveCount(2);
  expect(uploads).toHaveLength(0);
  await button(page, "Confirm match").first().click();
  await button(page, "Confirm match").click();
  await expect(button(page, "Restore 2 originals")).toBeDisabled();
  await button(page, "Skip").last().click();
  await button(page, "Restore 1 original").click();
  await expect(sheet(page)).toContainText("1 original restored");
  await button(page, "Done").click();
  await expect(button(page, "Restore originals")).toHaveCount(0);
  expect(uploads).toHaveLength(1);
  await page.reload();
  await button(page, "Photos").click();
  await button(page, /^Open .*favorite, Spring/).click();
  await expect(sheet(page)).toContainText("May 1, 2024");
  await expect(sheet(page)).toContainText("Original saved");
  const download = page.waitForEvent("download");
  await button(page, "Download original").click();
  const result = await download;
  expect(result.suggestedFilename()).toBe("camera.jpg");
  expect(readFileSync(await result.path()).equals(file.buffer)).toBe(true);
});
test("stores clock-aligned five-minute splits on one time-only walk", async ({
  page,
}) => {
  await login(page, "Scooby");
  await page.clock.install({ time: new Date("2026-01-01T17:03:16Z") });
  await page.clock.pauseAt(new Date("2026-01-01T17:03:27Z"));
  await button(page, "Exercise").click();
  await button(page, /GPS distance/).click();
  await button(page, "Start exercise").click();
  await page.clock.fastForward(840000);
  await button(page, "Stop exercise").click();
  await sheet(page).getByText("5-minute splits · 4").click();
  await expect(sheet(page)).toContainText("09:03:27–09:05:00");
  await expect(sheet(page)).toContainText("09:15:00–09:17:27");
  await page.clock.resume();
  await button(page, "Save exercise").click();
  await expect(page.getByText("5-minute splits · 4")).toHaveCount(1);
  await page.reload();
  await button(page, "Health").click();
  await page.getByText("5-minute splits · 4").click();
  await expect(page.getByText("09:05:00–09:10:00")).toBeVisible();
});

test("recent photos show the newest four with the latest on the right", async ({
  page,
}) => {
  await page.goto("/");
  const jpeg = (await datedPhoto(page)).buffer.toString("base64");
  for (const [day, hour, caption] of [
    ["18", "12", "Latest"],
    ["03", "17", "Evening"],
    ["01", "10", "Earlier"],
    ["17", "08", "Yesterday"],
    ["03", "09", "Morning"],
  ]) {
    const response = await page.request.post("/mock/scooby", {
      headers: { Authorization: "Bearer test-access" },
      data: {
        action: "addPhoto",
        requestId: randomUUID(),
        day: "2026-12-" + day,
        caption,
        captured: "2026-12-" + day + "T" + hour + ":00:00Z",
        jpeg,
        thumb: jpeg,
      },
    });
    expect(response.ok()).toBe(true);
  }
  await login(page, "Scooby");
  const recent = button(page, /^View photo ·/);
  await expect(recent).toHaveText(["Dec 3", "Dec 3", "Dec 17", "Dec 18"]);
  await expect(recent.first()).toHaveAccessibleName(/Morning/);
  await expect(recent.nth(1)).toHaveAccessibleName(/Evening/);
  const xs = await recent.evaluateAll((items) =>
    items.map((i) => i.getBoundingClientRect().left),
  );
  expect(xs.every((x, i) => !i || x > xs[i - 1])).toBe(true);
  await recent.last().click();
  await expect(sheet(page)).toContainText("Latest");
});

test("upgrades an installed React shell to Solid without losing the session or caching family data", async ({
  page,
  context,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.addCookies([
    { name: "scooby-test-react", value: "1", url: baseURL! },
  ]);
  await seed(page, "scooby", "34.5", "2025-04-01T19:30:00Z");
  await login(page, "Scooby");
  await button(page, "Settings").click();
  await page.locator(".mode-switch label").filter({ hasText: "Dark" }).click();
  await button(page, "Close").click();
  await expect(page.locator(".readingLine")).toContainText("34.5 lb");
  const script = () =>
    page.locator('script[type="module"][src]').getAttribute("src");
  const oldScript = await script();
  const shellCaches = () =>
    page.evaluate(async () =>
      (await caches.keys()).filter((k) => k.startsWith("scooby-shell-")),
    );
  await expect.poll(shellCaches).toEqual(["scooby-shell-v8"]);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.clearCookies({ name: "scooby-test-react" });
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const activated = new Promise<void>((resolve) =>
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        () => resolve(),
        { once: true },
      ),
    );
    await registration.update();
    await activated;
  });
  await expect.poll(shellCaches).toEqual(["scooby-shell-v14"]);
  await page.reload();
  await expect(page.locator(".readingLine")).toContainText("34.5 lb");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const newScript = await script();
  expect(newScript).toBeTruthy();
  expect(newScript).not.toEqual(oldScript);
  const paths = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const key of await caches.keys())
      for (const request of await (await caches.open(key)).keys())
        paths.push(new URL(request.url).pathname);
    return paths;
  });
  expect(paths).toContain(newScript);
  expect(paths).not.toContain(oldScript);
  expect(paths.some((path) => path.startsWith("/mock"))).toBe(false);
  expect(errors).toEqual([]);
});

test.describe("iPhone dashboard screenshots", () => {
  test.skip(
    ({ browserName }) => browserName !== "webkit",
    "WebKit iPhone 13 baselines",
  );
  test.use({ reducedMotion: "reduce" });
  for (const colorScheme of ["light", "dark"] as const) {
    test(colorScheme, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.clock.setFixedTime(new Date("2025-06-06T20:00:00Z"));
      await page.addInitScript(() =>
        localStorage.setItem("scooby.iosInstallDismissed", "1"),
      );
      for (const [day, weight] of [
        ["01", "32.2"],
        ["02", "33.8"],
        ["04", "33.1"],
        ["05", "34.4"],
      ]) {
        await seed(page, "scooby", weight, "2025-06-" + day + "T18:30:00Z");
      }
      await page.goto("/");
      const jpeg = await page.evaluate(async () => {
        const icon = new Image();
        icon.src = "/icons/icon-192x192.png";
        await icon.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 192;
        canvas.getContext("2d")!.drawImage(icon, 0, 0);
        return canvas.toDataURL("image/jpeg", 0.72).split(",")[1];
      });
      const response = await page.request.post("/mock/scooby", {
        headers: { Authorization: "Bearer test-access" },
        data: {
          action: "addPhoto",
          requestId: randomUUID(),
          day: "2025-06-04",
          caption: "Trail",
          captured: "2025-06-04T18:30:00Z",
          jpeg,
          thumb: jpeg,
        },
      });
      expect(response.ok(), await response.text()).toBe(true);
      await login(page, "Scooby");
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        colorScheme,
      );
      await expect(page.locator(".readingLine")).toHaveCount(4);
      await expect(page.locator(".plot polyline")).toBeAttached();
      await page.evaluate(() => document.fonts.ready);
      for (const [orientation, width, height] of [
        ["portrait", 390, 844],
        ["landscape", 844, 390],
      ] as const) {
        await page.setViewportSize({ width, height });
        if (orientation === "landscape")
          await expect(page.locator(".carousel-frame img")).toBeVisible();
        await expect(page).toHaveScreenshot(
          colorScheme + "-" + orientation + ".png",
          { scale: "css", animations: "disabled", maxDiffPixelRatio: 0.012 },
        );
      }
    });
  }
});

test("shows clock-aligned duration and distance bars for separate sessions on one day", async ({
  page,
}) => {
  const day = "2026-01-01";
  for (const [startTime, seconds, meters, second] of [
    ["09:03", 840, [100, 400, null, 200], 27],
    ["18:00", 3600, Array(12).fill(200) as number[], 0],
  ] as const) {
    const res = await page.request.post("/mock/scooby", {
      headers: { Authorization: "Bearer test-access" },
      data: {
        action: "addCare",
        requestId: randomUUID(),
        kind: "exercise",
        day,
        startTime,
        seconds,
        title: "Walk",
        meters: meters.reduce<number>((sum, m) => sum + (m ?? 0), 0),
        distanceSource: second ? "partial" : "gps",
        splits: { second, meters },
      },
    });
    expect(res.ok()).toBeTruthy();
  }
  await login(page, "Scooby");
  await button(page, "View exercise analytics").click();
  await button(page, "Day").click();
  await page.getByLabel("Exercise date").fill(day);
  await expect(button(page, "Timeline")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Totals").click();
  await expect(page.locator(".clock-scale")).toHaveCount(0);
  await button(page, "Timeline").click();
  await expect(page.locator(".clock-scale")).toContainText("09:0019:00");
  const firstWalk = page.locator(".session").first();
  await firstWalk.getByRole("button", { name: "Pace", exact: true }).click();
  await expect(firstWalk.getByRole("img").first()).toHaveAccessibleName(
    "09:03:27–09:05:00 · 24:57 min/mi",
  );
  await firstWalk.getByRole("button", { name: "Speed", exact: true }).click();
  await expect(firstWalk.getByRole("img").first()).toHaveAccessibleName(
    "09:03:27–09:05:00 · 2.4 mph",
  );
  await firstWalk.getByRole("button", { name: "Time", exact: true }).click();
  const plots = page.locator(".split-plot");
  await expect(plots).toHaveCount(2);
  await expect(plots.first().getByRole("img")).toHaveCount(4);
  await expect(plots.first()).toContainText("01:33");
  await expect(plots.last().getByRole("img")).toHaveCount(12);
  await button(page, /^Distance/).click();
  await expect(plots.first().getByRole("img").first()).toHaveAccessibleName(
    "09:03:27–09:05:00 · 0.06 mi",
  );
  await expect(plots.first().locator(".split-gap")).toHaveCount(1);
  await expect(plots.last().locator("i").first()).toHaveCSS("height", "42px");
  for (const [width, height] of [
    [375, 812],
    [812, 375],
  ]) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await button(page, /^Walk · 09:03/).click();
  await expect(plots.first()).toBeInViewport({ ratio: 0.95 });
  await page.getByText("Exact times and distances").first().click();
  await expect(
    page.getByRole("cell", { name: "09:15:00–09:17:27" }),
  ).toBeVisible();
  await button(page, "Week").click();
  await expect(page.getByLabel("Weekly comparison")).toContainText("01:14:00");
  await button(page, "30 days").click();
  await expect(page.getByLabel("Daily averages")).toContainText("1/30");
  await button(page, /Fastest 5-minute split/).click();
  await expect(button(page, "Day")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Health").click();
  await page.getByText("5-minute splits · 4").click();
  await button(page, "Distance (mi)").click();
  await expect(plots.first()).toContainText("0.25");
});

async function enableOffline(page: Page) {
  await login(page, "Scooby");
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller);
  await button(page, "Settings").click();
  await button(page, "Offline recording").click();
  await button(page, "Enable offline recording").click();
  await expect(sheet(page)).toContainText("Set up for Vincent");
  await button(page, "Close").click();
}
test("offline recording survives a cold start and syncs weights, a walk and original photos", async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  await enableOffline(page);
  await context.setOffline(true);
  await page.reload();
  await button(page, "Offline recording").click();
  await button(page, "Log weight").click();
  await weight(page, "Scooby").fill("36.1");
  await button(page, "Save weight offline").click();
  await expect(
    page.getByRole("dialog", { name: "Offline recording" }),
  ).toContainText("1 pending");
  await button(page, "Record exercise").click();
  await button(page, /GPS distance/).click();
  await button(page, "Start exercise").click();
  await expect(button(page, "Stop exercise")).toBeVisible();
  await button(page, "Stop exercise").click();
  await page.getByLabel("Minutes", { exact: true }).fill("7");
  await button(page, "Save exercise offline").click();
  await expect(
    page.getByRole("dialog", { name: "Offline recording" }),
  ).toContainText("2 pending");
  await page.getByLabel("Choose photos").setInputFiles(library[0]);
  await button(page, /^Gallery date 1,/).click();
  await button(page, "Today").click();
  await button(page, "Queue 1 photo").click();
  await expect(
    page.getByRole("dialog", { name: "Offline recording" }),
  ).toContainText("3 pending");
  await page.getByText("Storage and sync", { exact: true }).click();
  await expect(page.locator(".sync-details")).toContainText(
    /Pending data · [1-9]/,
  );
  await expect(page.locator(".sync-details")).toContainText("Oldest pending");
  await expect(page.locator(".sync-details")).toContainText("Site storage");
  await page.reload();
  await button(page, "Offline recording").click();
  await expect(
    page.getByRole("dialog", { name: "Offline recording" }),
  ).toContainText("3 pending");
  await context.setOffline(false);
  await button(page, "Reconnect to sync").click();
  await expect(button(page, /36.1 lb/)).toBeVisible();
  await expect(button(page, /pending/)).toHaveCount(0);
  await page.reload();
  await button(page, "Health").click();
  await expect(page.getByText("Walk", { exact: true }).first()).toBeVisible();
  await button(page, "Photos").click();
  await expect(tiles(page)).toHaveCount(1);
});
test("offline recording from the tracker can be discarded and disabled", async ({
  page,
  context,
}) => {
  await enableOffline(page);
  await context.setOffline(true);
  await button(page, "Log weight").click();
  await weight(page, "Scooby").fill("32.1");
  await button(page, "Save weight offline").click();
  await button(page, /1 pending/).click();
  await button(page, "Discard").click();
  await button(page, "Keep").click();
  await button(page, "Discard").click();
  await button(page, "Discard local copy").click();
  await expect(
    page.getByRole("dialog", { name: "Offline recording" }),
  ).toContainText("0 pending");
  await button(page, "Turn off offline recording").click();
  await expect(button(page, "Enable offline recording")).toBeDisabled();
  await page.reload();
  await expect(page.getByText(/Can’t load your tracker/)).toBeVisible();
  await expect(button(page, "Offline recording")).toHaveCount(0);
});

test("offline recording retries a committed pair and original just once after a lost reply", async ({
  page,
  context,
}) => {
  await enableOffline(page);
  const attempts: string[] = [];
  page.on("request", (req) => {
    if (
      req.method() === "POST" &&
      req.url().endsWith("/mock/scooby") &&
      req.postDataJSON().action === "add"
    )
      attempts.push(req.postDataJSON().requestId);
  });
  expect(
    (
      await page.request.post("/__test/lose-weight", {
        headers: { "X-Test-Reset": "1" },
      })
    ).ok(),
  ).toBeTruthy();
  await context.setOffline(true);
  await button(page, "Log weight").click();
  await button(page, "Person + pet").click();
  await page.getByLabel("Together (lb)").fill("160.5");
  await page.getByLabel("Vincent alone (lb)").fill("126");
  await page.getByLabel("Choose a photo").setInputFiles(library[0]);
  await expect(page.getByAltText("Selected weigh-in")).toBeVisible();
  await button(page, "Save both weights offline").click();
  await expect(button(page, /1 pending/)).toBeVisible();
  await context.setOffline(false);
  await expect.poll(() => attempts.length, { timeout: 10000 }).toBe(2);
  await expect(button(page, /pending/)).toHaveCount(0);
  expect(attempts[0]).toBeTruthy();
  expect(attempts[0]).toEqual(attempts[1]);
  await expect(button(page, /34\.5 lb/)).toHaveCount(1);
  await expect(page.getByLabel("Choose profile")).toHaveValue("scooby");
  await button(page, "Photos").click();
  await expect(tiles(page)).toHaveCount(1);
  await tiles(page).click();
  const download = page.waitForEvent("download");
  await button(page, "Download original").click();
  expect(readFileSync(await (await download).path())).toEqual(
    readFileSync(library[0]),
  );
  await button(page, "Close photo").click();
  await button(page, "History").click();
  await switchTo(page, "Vincent");
  await expect(button(page, /126\.0 lb/)).toHaveCount(1);
});
test("offline recording locks after sign-out and opens only after signing in again", async ({
  page,
  context,
}) => {
  await enableOffline(page);
  await button(page, "Settings").click();
  await button(page, "Sign out").click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/Can’t load your tracker/)).toBeVisible();
  await expect(button(page, "Offline recording")).toHaveCount(0);
  await context.setOffline(false);
  await login(page, "Scooby");
  await button(page, "Settings").click();
  await button(page, "Offline recording").click();
  await expect(sheet(page)).toContainText("Set up for Vincent");
});

test("offline recording recovers an interrupted walk and only syncs after review", async ({
  page,
  context,
}) => {
  await enableOffline(page);
  await page.clock.install({ time: new Date("2026-01-01T17:03:16Z") });
  await page.clock.pauseAt(new Date("2026-01-01T17:03:27Z"));
  await button(page, "Exercise").click();
  await button(page, /GPS distance/).click();
  await button(page, "Start exercise").click();
  await page.clock.fastForward(360000);
  await expect(page.getByRole("timer")).toHaveText("00:06:00");
  await page.clock.resume();
  await context.setOffline(true);
  await page.reload();
  await button(page, "Offline recording").click();
  await expect(page.locator(".unfinished")).toContainText("00:06:");
  await button(page, "Resume exercise").click();
  await expect(page.getByRole("timer")).toContainText("00:06:");
  await button(page, "Stop exercise").click();
  await expect(button(page, "Save exercise offline")).toBeVisible();
  await expect(page.locator(".unfinished")).not.toContainText(
    "Resume exercise",
  );
  await page.reload();
  await button(page, "Offline recording").click();
  await expect(button(page, "Resume exercise")).toHaveCount(0);
  await button(page, "Review saved progress").click();
  await button(page, "Save exercise offline").click();
  await expect(page.locator(".unfinished")).toHaveCount(0);
  await expect(page.getByText(/1 pending ·/)).toBeVisible();
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/mock/scooby"))
      writes.push(r.postDataJSON().requestId);
  });
  await context.setOffline(false);
  await button(page, "Reconnect to sync").click();
  await expect(heading(page, "Scooby")).toBeVisible();
  await expect(button(page, /pending/)).toHaveCount(0);
  await button(page, "Health").click();
  await expect(page.getByText("5-minute splits · 2")).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("offline recording isolates a timestamp conflict and syncs the next entry", async ({
  page,
  context,
}) => {
  await enableOffline(page);
  await seed(page, "scooby", "30.1", "2025-01-01T18:00:00.000Z");
  await context.setOffline(true);
  for (const [value, at] of [
    ["30.6", "2025-01-01T10:00"],
    ["31.2", "2025-01-01T10:15"],
  ]) {
    await button(page, "Log weight").click();
    await weight(page, "Scooby").fill(value);
    await page.getByLabel("Date and time").fill(at);
    await button(page, "Save weight offline").click();
    await expect(sheet(page)).toHaveCount(0);
  }
  await expect(button(page, /2 pending/)).toBeVisible();
  await context.setOffline(false);
  await expect(
    button(page, /Review offline recordings · 1 pending/),
  ).toBeVisible();
  await expect(button(page, /31.2 lb/)).toBeVisible();
  await page.reload();
  await button(page, /Review offline recordings/).click();
  await expect(sheet(page)).toContainText("30.6 lb");
  await expect(sheet(page)).toContainText("conflict");
  await button(page, "Discard").click();
  await button(page, "Discard local copy").click();
  await button(page, "Close").click();
  await expect(button(page, /30.1 lb/)).toBeVisible();
});

test("offers a new build in Settings and reloads only when requested", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill("member@example.org");
  await page.evaluate(() => {
    document.querySelector<HTMLMetaElement>(
      'meta[name="scooby-version"]',
    )!.content = "0000000000";
  });
  await button(page, "Email me a code").click();
  await page.getByLabel("Email code").fill("123456");
  await button(page, "Sign in").click();
  await button(page, "Settings").click();
  await expect(sheet(page)).toContainText("Build 0000000000");
  await button(page, "Check for updates").click();
  await expect(button(page, "Reload to update")).toBeVisible();
  await button(page, "Close").click();
  await expect(page.locator(".update-dot")).toHaveCount(1);
  await button(page, "Settings").click();
  await button(page, "Later").click();
  await button(page, "Check for updates").click();
  await Promise.all([
    page.waitForEvent("load"),
    button(page, "Reload to update").click(),
  ]);
  await button(page, "Settings").click();
  await expect(sheet(page)).not.toContainText("Build 0000000000");
  await button(page, "Check for updates").click();
  await expect(sheet(page)).toContainText("You’re up to date");
});

test("family walk goal, live status, paused timer and opt-in private route survive a round trip", async ({
  page,
  context,
}) => {
  test.setTimeout(55000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", {
      value: {
        watchPosition(fn: PositionCallback) {
          fn({
            timestamp: Date.now(),
            coords: { latitude: 47, longitude: -122, accuracy: 3 },
          } as GeolocationPosition);
          return window.setTimeout(
            () =>
              fn({
                timestamp: Date.now(),
                coords: { latitude: 47.0001, longitude: -122, accuracy: 3 },
              } as GeolocationPosition),
            1400,
          );
        },
        clearWatch(id: number) {
          clearTimeout(id);
        },
      },
    });
  });
  await login(page, "Scooby");
  await button(page, "Set goals").click();
  await page.getByLabel("Walks per day").fill("3");
  await button(page, "Save goals").click();
  await expect(page.getByLabel("Daily walks")).toHaveAttribute("max", "3");
  await button(page, "Exercise").click();
  await expect(button(page, /Save GPS route/)).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await button(page, /Save GPS route/).click();
  await button(page, "Start exercise").click();
  await expect(page.getByText("Walk status shared with family")).toBeVisible();
  await expect(page.getByLabel(/GPS route, north up/)).toBeVisible();
  const observer = await context.newPage();
  await observer.goto("/");
  await expect(observer.getByText(/Vincent · Walking now/)).toBeVisible();
  const pause = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      r.request().postDataJSON()?.phase === "paused",
  );
  await button(page, "Pause exercise").click();
  await pause;
  const frozen = await page.getByRole("timer").innerText();
  await observer.reload();
  await expect(observer.getByText(/Vincent · Walk paused/)).toBeVisible();
  await expect.poll(() => page.getByRole("timer").innerText()).toBe(frozen);
  await observer.close();
  await button(page, "Resume exercise").click();
  await button(page, "Stop exercise").click();
  await expect(sheet(page).getByText(/Keep family route/)).toBeVisible();
  await button(page, "Save exercise").click();
  await page.getByRole("button", { name: "View route" }).waitFor();
  await page.reload();
  await expect(page.getByLabel("Daily walks")).toHaveAttribute("value", "1");
  await expect(page.locator(".family-row")).toContainText("Vincent · Walk");
  await button(page, "Health").click();
  await button(page, "View route").click();
  await expect(page.getByLabel(/GPS route, north up/)).toBeVisible();
  await button(page, "Edit Walk").click();
  await button(page, /Keep family route/).click();
  await button(page, "Save exercise").click();
  await expect(button(page, "View route")).toHaveCount(0);
});

test("measures through the browser location API and saves distance without a route", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"], {
    origin: "http://127.0.0.1:4281",
  });
  await context.setGeolocation({ latitude: 47, longitude: -122, accuracy: 5 });
  await login(page, "Scooby");
  await button(page, "Exercise").click();
  await expect(button(page, /GPS distance/)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, /Save GPS route/)).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await button(page, "Start exercise").click();
  await expect(page.getByRole("timer")).toBeVisible();
  await context.setGeolocation({ latitude: 47, longitude: -122, accuracy: 5 });
  await expect(page.getByText("GPS · ±5 m")).toBeVisible();
  // Real browser callbacks, including transient provider errors and WebKit timestamps.
  await expect(page.getByRole("timer")).not.toHaveText("00:00:00");
  await page.waitForTimeout(1000);
  await context.setGeolocation({
    latitude: 47.0001,
    longitude: -122,
    accuracy: 5,
  });
  await expect(page.getByText("0.01 mi", { exact: true })).toBeVisible();
  await button(page, "Stop exercise").click();
  await expect(sheet(page).getByLabel("Distance (mi)")).toHaveValue("0.01");
  const save = page.waitForRequest(
    (r) => r.method() === "POST" && r.postDataJSON()?.action === "addCare",
  );
  await button(page, "Save exercise").click();
  const body = (await save).postDataJSON();
  expect(body.meters).toBe(11);
  expect(body).not.toHaveProperty("route");
  expect(body).not.toHaveProperty("gpsReport");
  await expect(page.getByText(/0.01 mi · GPS estimate/)).toBeVisible();
});
test("explains missing GPS in review and allows a manual correction", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "geolocation", {
      value: {
        watchPosition(_ok: PositionCallback, error: PositionErrorCallback) {
          error({ code: 1 } as GeolocationPositionError);
          return 0;
        },
        clearWatch() {},
      },
    }),
  );
  await login(page, "Scooby");
  await button(page, "Exercise").click();
  await button(page, "Start exercise").click();
  await expect(button(page, "Retry GPS")).toBeVisible();
  await button(page, "Stop exercise").click();
  await expect(sheet(page).getByText(/No GPS distance recorded/)).toBeVisible();
  await sheet(page)
    .getByText(/GPS details/)
    .click();
  await expect(
    sheet(page).getByText(/Location permission denied/),
  ).toBeVisible();
  await sheet(page).getByLabel("Distance (mi)").fill("0.75");
  await expect(sheet(page).getByText(/No GPS distance recorded/)).toHaveCount(
    0,
  );
  await button(page, "Save exercise").click();
  await expect(page.getByText(/0.75 mi · Manual/)).toBeVisible();
});
