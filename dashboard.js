import {
  WATCH_NAME_PREFIX,
  WATCH_UUID,
  alertLine,
  decodeBleText,
  parseAlert,
  parseHistory,
  parseStatus,
  pushFeed,
} from "./lib/watch.js";

const statusText = document.querySelector("#link-state");
const statusBody = document.querySelector("#status-body");
const channelBody = document.querySelector("#channel-body");
const feed = document.querySelector("#alert-feed");
const historyNote = document.querySelector("#history-note");
const connectButton = document.querySelector("#connect");
const disconnectButton = document.querySelector("#disconnect");
const refreshButton = document.querySelector("#refresh");
const historyButton = document.querySelector("#history");
const warning = document.querySelector("#bt-warning");

let device = null;
let server = null;
let service = null;
let alertChar = null;
let timer = null;
let rows = [];

function setState(text) {
  statusText.textContent = text;
}

function showStatus(status) {
  statusBody.textContent = [
    "schema " + status.schema,
    "version " + status.version,
    "mode " + status.mode,
    "channel " + status.channel,
    "led " + status.led,
    "deauth " + status.deauth,
    "disassoc " + status.disassoc,
    "beacons " + status.beacons,
    "probes " + status.probes,
    "alerts " + status.alerts,
    "dropped " + status.dropped,
    "uptime " + status.uptime + " s",
  ].join("\n");

  channelBody.replaceChildren();
  if (status.channels.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = "No channel traffic yet";
    tr.append(td);
    channelBody.append(tr);
    return;
  }
  for (const row of status.channels) {
    const tr = document.createElement("tr");
    for (const value of [row.ch, row.deauth, row.disassoc, row.beacons, row.probes, row.rssi]) {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.append(td);
    }
    channelBody.append(tr);
  }
}

function showFeed() {
  feed.replaceChildren();
  if (rows.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No alerts yet";
    feed.append(li);
    return;
  }
  for (const alert of rows) {
    const li = document.createElement("li");
    li.textContent = alertLine(alert);
    feed.append(li);
  }
}

function note(text) {
  historyNote.textContent = text;
}

async function readStatus() {
  const characteristic = await service.getCharacteristic(WATCH_UUID.status);
  const value = await characteristic.readValue();
  const parsed = parseStatus(decodeBleText(value));
  if (!parsed.ok) {
    note("Status was not schema 2: " + parsed.error);
    return;
  }
  showStatus(parsed.status);
}

function onAlert(event) {
  const parsed = parseAlert(decodeBleText(event.target.value));
  if (!parsed.ok) {
    note("Alert was not schema 2: " + parsed.error);
    return;
  }
  rows = pushFeed(rows, parsed.alert);
  showFeed();
}

async function connect() {
  if (!navigator.bluetooth) {
    warning.hidden = false;
    return;
  }
  note("");
  device = await navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: WATCH_NAME_PREFIX }],
    optionalServices: [WATCH_UUID.service],
  });
  device.addEventListener("gattserverdisconnected", () => {
    stopTimer();
    setState("Disconnected");
    connectButton.disabled = false;
    disconnectButton.disabled = true;
    refreshButton.disabled = true;
    historyButton.disabled = true;
  });
  server = await device.gatt.connect();
  service = await server.getPrimaryService(WATCH_UUID.service);
  alertChar = await service.getCharacteristic(WATCH_UUID.alert);
  alertChar.addEventListener("characteristicvaluechanged", onAlert);
  await alertChar.startNotifications();
  await readStatus();
  setState("Connected to " + (device.name || WATCH_NAME_PREFIX));
  connectButton.disabled = true;
  disconnectButton.disabled = false;
  refreshButton.disabled = false;
  historyButton.disabled = false;
  stopTimer();
  timer = setInterval(() => {
    readStatus().catch((err) => note(String(err && err.message ? err.message : err)));
  }, 3000);
}

function stopTimer() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

async function disconnect() {
  stopTimer();
  if (alertChar) {
    try {
      await alertChar.stopNotifications();
    } catch {
      /* the link may already be gone */
    }
  }
  if (server && server.connected) {
    server.disconnect();
  }
  setState("Disconnected");
  connectButton.disabled = false;
  disconnectButton.disabled = true;
  refreshButton.disabled = true;
  historyButton.disabled = true;
}

async function readHistory() {
  const characteristic = await service.getCharacteristic(WATCH_UUID.history);
  const value = await characteristic.readValue();
  const parsed = parseHistory(decodeBleText(value));
  if (!parsed.ok) {
    note("History was not schema 2: " + parsed.error);
    return;
  }
  rows = [];
  for (let i = parsed.history.alerts.length - 1; i >= 0; i -= 1) {
    rows = pushFeed(rows, parsed.history.alerts[i]);
  }
  showFeed();
  note(
    parsed.history.truncated
      ? "History read was truncated. The board kept the newest alerts that fit."
      : "History read, " + parsed.history.alerts.length + " alerts.",
  );
}

if (!navigator.bluetooth) {
  warning.hidden = false;
}

showFeed();
setState("Not connected");

connectButton.addEventListener("click", () => {
  connect().catch((err) => {
    setState("Not connected");
    note(String(err && err.message ? err.message : err));
    connectButton.disabled = false;
  });
});
disconnectButton.addEventListener("click", () => {
  disconnect().catch((err) => note(String(err && err.message ? err.message : err)));
});
refreshButton.addEventListener("click", () => {
  readStatus().catch((err) => note(String(err && err.message ? err.message : err)));
});
historyButton.addEventListener("click", () => {
  readHistory().catch((err) => note(String(err && err.message ? err.message : err)));
});
