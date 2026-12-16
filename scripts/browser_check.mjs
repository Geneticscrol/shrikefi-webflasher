import { chromium, firefox } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.BASE_URL || "http://127.0.0.1:8080/";
const shotDir = process.env.SHOT_DIR || "/tmp/shrikefi-webflasher-shots";

function fail(message) {
  console.error(message);
  process.exitCode = 1;
  throw new Error(message);
}

async function assertText(locator, expected) {
  const text = (await locator.innerText()).trim();
  if (text !== expected) {
    fail(`Expected "${expected}" but got "${text}"`);
  }
}

async function featurePass(page, label) {
  await page.goto(base);
  await page.locator("#preset-badge", { hasText: "Ready to flash" }).waitFor();
  if (await page.locator("#serial-warning").isVisible()) {
    fail(`${label} showed the unsupported-browser warning`);
  }
  await assertText(page.locator("#preset-badge"), "Ready to flash");
  const list = await page.locator("#file-list").innerText();
  if (!list.includes("0x0") || !list.includes("shrikefi-ble-tag-v0.1.0-merged.bin")) {
    fail(`BLE tag file list was: ${list}`);
  }
  if (await page.locator("#flash-button").isDisabled()) {
    fail("Flash should be enabled for the bundled BLE tag image");
  }
  const downloadLinks = await page.locator('a[href*="releases/download"]').count();
  if (downloadLinks !== 0) {
    fail("Page linked a GitHub release download");
  }

  await page.screenshot({ path: `${shotDir}/${label}-ble-tag-ready.png`, fullPage: true });

  await page.selectOption("#preset-select", "cloakshrike");
  await assertText(page.locator("#preset-badge"), "No release yet");
  if (!(await page.locator("#flash-button").isDisabled())) {
    fail("Cloakshrike flash button should be disabled");
  }
  const cloak = await page.locator("#file-list").innerText();
  if (!cloak.includes("cloakshrike.bin") || !cloak.includes("0x0")) {
    fail(`Cloakshrike list was: ${cloak}`);
  }
  if (cloak.includes("0x8000") || cloak.includes("bootloader.bin")) {
    fail(`Cloakshrike list still shows the old split files: ${cloak}`);
  }
  await page.screenshot({ path: `${shotDir}/${label}-cloakshrike-no-release.png`, fullPage: true });

  await page.selectOption("#preset-select", "shrikefi-deauth-watch");
  await assertText(page.locator("#preset-badge"), "No release yet");
  if (!(await page.locator("#flash-button").isDisabled())) {
    fail("Deauth watch flash button should be disabled");
  }
  const deauth = await page.locator("#file-list").innerText();
  if (!deauth.includes("shrikefi-deauth-watch.bin") || !deauth.includes("0x0")) {
    fail(`Deauth list was: ${deauth}`);
  }
  await page.screenshot({ path: `${shotDir}/${label}-deauth-no-release.png`, fullPage: true });

  await page.selectOption("#preset-select", "local");
  await page.locator("#bin-file").setInputFiles({
    name: "tiny.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([0, 1, 2, 3]),
  });
  await page.fill("#offset", "nope");
  await page.click("#flash-button");
  await page.locator("#flash-log").getByText("Offset must be a number").waitFor();

  await page.fill("#offset", "0x0");
  await page.evaluate(() => {
    navigator.serial.requestPort = async () => {
      const error = new DOMException("No port selected by the test.", "NotFoundError");
      throw error;
    };
  });
  await page.click("#flash-button");
  await page.locator("#flash-log").getByText("No serial port selected.").waitFor();

  await page.click("#erase-flash");
  await page.locator("#confirm-panel").waitFor();
  await page.screenshot({ path: `${shotDir}/${label}-erase-confirm.png`, fullPage: true });
  await page.click("#confirm-no");
  if (await page.locator("#confirm-panel").isVisible()) {
    fail("Cancel left the erase confirmation open");
  }
  await page.locator("#flash-log").getByText("Erase cancelled.").waitFor();

  await page.click("#erase-flash");
  await page.click("#confirm-yes");
  const log = await page.locator("#flash-log").innerText();
  if (!log.includes("Erasing the whole flash.") || !log.includes("No serial port selected.")) {
    fail(`Erase confirm path log was:\n${log}`);
  }

  const baud = await page.locator("#baud").inputValue();
  if (baud !== "115200") {
    fail(`Default baud was ${baud}`);
  }
  const ending = await page.locator("#line-ending").inputValue();
  if (ending !== "lf") {
    fail(`Default line ending was ${ending}`);
  }
  await page.click("#console-send");
  await page.locator("#console-log").getByText("Connect the console first.").waitFor();
  await page.click("#console-clear");
  const cleared = await page.locator("#console-log").innerText();
  if (cleared.trim() !== "") {
    fail("Clear did not empty the console");
  }
  const downloadPromise = page.waitForEvent("download");
  await page.click("#console-download");
  const download = await downloadPromise;
  if (!download.suggestedFilename().endsWith(".txt")) {
    fail(`Log download name was ${download.suggestedFilename()}`);
  }
  await page.screenshot({ path: `${shotDir}/${label}-console.png`, fullPage: true });
}

async function unsupportedPass(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "serial", {
      configurable: true,
      get() {
        return undefined;
      },
    });
  });
  await page.goto(base);
  await page.locator("#serial-warning").waitFor();
  if (!(await page.locator("#serial-warning").isVisible())) {
    fail("Missing Web Serial should show the warning");
  }
  const warning = (await page.locator("#serial-warning").innerText()).replace(/\s+/g, " ").trim();
  if (!warning.includes("Use Chrome or Edge on desktop or Android.")) {
    fail(`Warning text was: ${warning}`);
  }
  if (!(await page.locator("#flash-button").isDisabled())) {
    fail("Flash should be disabled without Web Serial");
  }
  if (!(await page.locator("#erase-flash").isDisabled())) {
    fail("Erase should be disabled without Web Serial");
  }
  if (!(await page.locator("#console-connect").isDisabled())) {
    fail("Console connect should be disabled without Web Serial");
  }
  await page.screenshot({ path: `${shotDir}/no-web-serial.png`, fullPage: true });
}

mkdirSync(shotDir, { recursive: true });

const launchArgs = process.env.PW_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-dev-shm-usage"] : [];
const chromeLaunch = { args: launchArgs };
if (process.env.PW_CHROME_CHANNEL) {
  chromeLaunch.channel = process.env.PW_CHROME_CHANNEL;
}

const chrome = await chromium.launch(chromeLaunch);
try {
  const page = await chrome.newPage({ viewport: { width: 1280, height: 900 } });
  await featurePass(page, "chrome");
  const blocked = await chrome.newPage({ viewport: { width: 1280, height: 900 } });
  await unsupportedPass(blocked);
} finally {
  await chrome.close();
}

const fox = await firefox.launch({ args: launchArgs });
try {
  const page = await fox.newPage({ viewport: { width: 1280, height: 900 } });
  await featurePass(page, "firefox");
} finally {
  await fox.close();
}

writeFileSync(`${shotDir}/ok.txt`, "browser checks passed\n");
console.log("browser checks passed");
