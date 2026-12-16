import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  WATCH_SCHEMA,
  WATCH_UUID,
  alertLine,
  decodeBleText,
  parseAlert,
  parseHistory,
  parseStatus,
  pushFeed,
} from "../lib/watch.js";

const alert = {
  schema: 2,
  type: "deauth_flood",
  channel: 6,
  bssid: "aa:bb:cc:dd:ee:ff",
  ssid: "Lab",
  count: 10,
  rssi: -55,
  uptime: 3,
};

test("alert schema 2 keeps the fields the board sends", () => {
  const parsed = parseAlert(JSON.stringify(alert));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.alert, alert);
  assert.equal(alertLine(parsed.alert), "deauth_flood ch 6 aa:bb:cc:dd:ee:ff Lab count 10 rssi -55");
});

test("beacon flood and probe spoof are ordinary alert types", () => {
  for (const type of ["beacon_flood", "probe_spoof", "disassoc_flood", "evil_twin", "rogue_bssid"]) {
    const parsed = parseAlert(JSON.stringify({ ...alert, type }));
    assert.equal(parsed.ok, true);
    assert.equal(parsed.alert.type, type);
  }
});

test("a schema other than 2 is rejected", () => {
  assert.equal(parseAlert(JSON.stringify({ ...alert, schema: 1 })).ok, false);
  assert.equal(parseAlert("{").ok, false);
  assert.equal(parseAlert("[]").ok, false);
});

test("status carries per-channel counters and rssi", () => {
  const text = JSON.stringify({
    schema: 2,
    mode: "monitor",
    channel: 6,
    deauth: 3,
    disassoc: 1,
    beacons: 80,
    probes: 2,
    alerts: 4,
    dropped: 0,
    uptime: 42,
    version: "0.2.0",
    led: "idle",
    channels: [{ ch: 6, deauth: 3, disassoc: 1, beacons: 80, probes: 2, rssi: -62 }],
  });
  const parsed = parseStatus(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.status.schema, WATCH_SCHEMA);
  assert.equal(parsed.status.version, "0.2.0");
  assert.equal(parsed.status.channels.length, 1);
  assert.equal(parsed.status.channels[0].rssi, -62);
  assert.equal(parsed.status.channels[0].beacons, 80);
});

test("status with no traffic has an empty channel list", () => {
  const parsed = parseStatus(
    JSON.stringify({
      schema: 2,
      mode: "monitor",
      channel: 1,
      deauth: 0,
      disassoc: 0,
      beacons: 0,
      probes: 0,
      alerts: 0,
      dropped: 0,
      uptime: 1,
      version: "0.2.0",
      led: "idle",
      channels: [],
    }),
  );
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.status.channels, []);
});

test("a bad channel row rejects the status", () => {
  const parsed = parseStatus(
    JSON.stringify({
      schema: 2,
      mode: "monitor",
      channel: 1,
      deauth: 0,
      disassoc: 0,
      beacons: 0,
      probes: 0,
      alerts: 0,
      dropped: 0,
      uptime: 1,
      version: "0.2.0",
      led: "idle",
      channels: [{ ch: 1 }],
    }),
  );
  assert.equal(parsed.ok, false);
});

test("history is newest first and can say it was truncated", () => {
  const older = { ...alert, count: 4, type: "disassoc_flood" };
  const newer = { ...alert, count: 9, type: "probe_spoof" };
  const parsed = parseHistory(JSON.stringify({ schema: 2, alerts: [newer, older], truncated: 1 }));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.history.truncated, true);
  assert.equal(parsed.history.alerts[0].type, "probe_spoof");
  assert.equal(parsed.history.alerts[1].count, 4);
  const feed = [];
  let rows = feed;
  for (let i = parsed.history.alerts.length - 1; i >= 0; i -= 1) {
    rows = pushFeed(rows, parsed.history.alerts[i], 32);
  }
  assert.equal(rows[0].type, "probe_spoof");
  assert.equal(rows.length, 2);
});

test("the feed keeps the newest alert at the top and drops the oldest", () => {
  let rows = [];
  rows = pushFeed(rows, { ...alert, count: 1 }, 2);
  rows = pushFeed(rows, { ...alert, count: 2 }, 2);
  rows = pushFeed(rows, { ...alert, count: 3 }, 2);
  assert.deepEqual(
    rows.map((row) => row.count),
    [3, 2],
  );
});

test("a DataView decodes as the JSON text", () => {
  const bytes = new TextEncoder().encode(JSON.stringify(alert));
  const view = new DataView(bytes.buffer);
  assert.equal(parseAlert(decodeBleText(view)).ok, true);
});

test("the dashboard page uses the same service UUID and stays plain", () => {
  const html = fs.readFileSync(new URL("../dashboard.html", import.meta.url), "utf8");
  const page = fs.readFileSync(new URL("../dashboard.js", import.meta.url), "utf8");
  const lib = fs.readFileSync(new URL("../lib/watch.js", import.meta.url), "utf8");
  assert.match(lib, new RegExp(WATCH_UUID.service));
  assert.match(lib, new RegExp(WATCH_UUID.history));
  assert.match(page, /WATCH_UUID/);
  assert.match(html, /Read history/);
  assert.match(html, /Channels/);
  assert.doesNotMatch(html, /HUD|THREAT|TACTICAL/);
  assert.equal(html.includes("\u2014"), false);
});
