import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  badgeText,
  chipMatches,
  flashSettingsLabel,
  formatOffset,
  formatProgress,
  imageFits,
  lineEnding,
  parseOffset,
  presetKind,
} from "../lib/firmware.js";

test("parseOffset accepts hex and decimal and rejects junk", () => {
  assert.deepEqual(parseOffset("0x0"), { ok: true, value: 0 });
  assert.deepEqual(parseOffset("0x10000"), { ok: true, value: 0x10000 });
  assert.deepEqual(parseOffset(" 0X8000 "), { ok: true, value: 0x8000 });
  assert.deepEqual(parseOffset("4096"), { ok: true, value: 4096 });
  assert.equal(parseOffset("").ok, false);
  assert.equal(parseOffset("0xZZ").ok, false);
  assert.equal(parseOffset("-1").ok, false);
  assert.equal(parseOffset("0x400000").ok, false);
});

test("a 4 MB image fits at 0x0 and one extra byte does not", () => {
  assert.equal(imageFits(0, 4 * 1024 * 1024), true);
  assert.equal(imageFits(0, 4 * 1024 * 1024 + 1), false);
  assert.equal(imageFits(0x10000, 0x300000), true);
  assert.equal(formatOffset(0x8000), "0x8000");
});

test("chip match accepts ESP32-S3 descriptions and rejects ESP32", () => {
  assert.equal(chipMatches("esp32s3", "ESP32-S3 (QFN56) (revision v0.2)"), true);
  assert.equal(chipMatches("esp32s3", "ESP32-S3-PICO-1 (LGA56) (revision v0.2)"), true);
  assert.equal(chipMatches("esp32s3", "unknown ESP32-S3 (revision v0.0)"), true);
  assert.equal(chipMatches("esp32s3", "ESP32"), false);
  assert.equal(chipMatches("esp32s3", "ESP32-S2"), false);
});

test("line endings", () => {
  assert.equal(lineEnding("none"), "");
  assert.equal(lineEnding("lf"), "\n");
  assert.equal(lineEnding("cr"), "\r");
  assert.equal(lineEnding("crlf"), "\r\n");
  assert.throws(() => lineEnding("nel"), /Unknown line ending/);
});

test("progress is across the whole file list", () => {
  const halfway = formatProgress(0, 2, 50, 100);
  assert.equal(halfway.percent, 25);
  assert.match(halfway.label, /File 1 of 2/);
  assert.equal(formatProgress(0, 1, 10, 10).percent, 100);
  assert.equal(formatProgress(0, 1, 0, 0).percent, 0);
});

test("preset kinds", () => {
  assert.equal(presetKind({ availability: "no-release" }), "no-release");
  assert.equal(presetKind({ availability: "unmapped" }), "unmapped");
  assert.equal(presetKind({ source: { type: "github-release" } }), "not-bundled");
  assert.equal(presetKind({ source: { type: "github-release-tag" } }), "no-release");
  assert.equal(presetKind({ source: { type: "no-release" } }), "no-release");
  assert.equal(
    presetKind({
      availability: "ready",
      files: [{ path: "firmware/a.bin", offset: "0x0", name: "a.bin" }],
    }),
    "ready",
  );
  assert.equal(
    presetKind({
      availability: "ready",
      files: [{ offset: "0x0", name: "a.bin" }],
    }),
    "not-bundled",
  );
  assert.equal(badgeText("no-release"), "No release yet");
  assert.equal(badgeText("ready"), "Ready to flash");
  assert.throws(() => badgeText("nope"), /Unknown preset state/);
});

test("flash settings label", () => {
  assert.equal(flashSettingsLabel({ flashSize: "4MB", flashMode: "dio", flashFreq: "80m" }), "4 MB, DIO, 80 MHz");
});

test("the page names the three presets and the browser warning", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const presets = JSON.parse(fs.readFileSync(new URL("../manifest/presets.json", import.meta.url), "utf8"));
  const ids = presets.presets.map((preset) => preset.id);
  assert.deepEqual(ids, ["shrikefi-ble-tag", "cloakshrike", "shrikefi-deauth-watch"]);
  assert.match(html, /Web Serial is not available in this browser\. Use Chrome or Edge on desktop or Android\./);
  assert.match(html, /id="baud"/);
  assert.match(html, /value="115200" selected/);
  assert.match(html, /id="line-ending"/);
  assert.match(html, /id="flash-log"/);
  assert.match(html, /id="console-log"/);
  assert.match(html, /id="erase-flash"/);
  assert.match(html, /id="confirm-panel"/);
  assert.match(html, /id="offset"/);
  assert.match(html, /id="bin-file"/);
  assert.match(html, /id="flash-progress"/);
  for (const id of ["preset-select", "flash-button", "console-connect", "console-disconnect", "console-send", "console-clear", "console-download"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
});
