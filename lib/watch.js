export const WATCH_NAME_PREFIX = "ShrikeFi";

export const WATCH_UUID = {
  service: "8a1c0001-4e57-4b21-9c30-5f1a2b3c4d5e",
  alert: "8a1c0002-4e57-4b21-9c30-5f1a2b3c4d5e",
  status: "8a1c0003-4e57-4b21-9c30-5f1a2b3c4d5e",
  config: "8a1c0004-4e57-4b21-9c30-5f1a2b3c4d5e",
  history: "8a1c0005-4e57-4b21-9c30-5f1a2b3c4d5e",
};

export const WATCH_SCHEMA = 2;

const ALERT_FIELDS = ["type", "channel", "bssid", "ssid", "count", "rssi", "uptime"];

export function decodeBleText(value) {
  if (typeof value === "string") {
    return value;
  }
  if (value instanceof DataView) {
    return new TextDecoder().decode(value);
  }
  if (value instanceof ArrayBuffer) {
    return new TextDecoder().decode(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new TextDecoder().decode(value);
  }
  return "";
}

function asObject(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "not json" };
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "not an object" };
  }
  if (value.schema !== WATCH_SCHEMA) {
    return { ok: false, error: "schema is not 2" };
  }
  return { ok: true, value };
}

function numberField(obj, key) {
  return typeof obj[key] === "number" && Number.isFinite(obj[key]);
}

export function parseAlert(text) {
  const parsed = asObject(text);
  if (!parsed.ok) {
    return parsed;
  }
  const value = parsed.value;
  if (typeof value.type !== "string" || value.type.length === 0) {
    return { ok: false, error: "missing type" };
  }
  if (typeof value.bssid !== "string" || typeof value.ssid !== "string") {
    return { ok: false, error: "missing name" };
  }
  for (const key of ["channel", "count", "rssi", "uptime"]) {
    if (!numberField(value, key)) {
      return { ok: false, error: "missing " + key };
    }
  }
  const alert = { schema: WATCH_SCHEMA };
  for (const key of ALERT_FIELDS) {
    alert[key] = value[key];
  }
  return { ok: true, alert };
}

function parseChannel(row) {
  if (row === null || typeof row !== "object") {
    return null;
  }
  for (const key of ["ch", "deauth", "disassoc", "beacons", "probes", "rssi"]) {
    if (!numberField(row, key)) {
      return null;
    }
  }
  return {
    ch: row.ch,
    deauth: row.deauth,
    disassoc: row.disassoc,
    beacons: row.beacons,
    probes: row.probes,
    rssi: row.rssi,
  };
}

export function parseStatus(text) {
  const parsed = asObject(text);
  if (!parsed.ok) {
    return parsed;
  }
  const value = parsed.value;
  if (value.mode !== "monitor") {
    return { ok: false, error: "mode is not monitor" };
  }
  if (typeof value.version !== "string" || typeof value.led !== "string") {
    return { ok: false, error: "missing version" };
  }
  for (const key of ["channel", "deauth", "disassoc", "beacons", "probes", "alerts", "dropped", "uptime"]) {
    if (!numberField(value, key)) {
      return { ok: false, error: "missing " + key };
    }
  }
  if (!Array.isArray(value.channels)) {
    return { ok: false, error: "missing channels" };
  }
  const channels = [];
  for (const row of value.channels) {
    const channel = parseChannel(row);
    if (channel === null) {
      return { ok: false, error: "bad channel" };
    }
    channels.push(channel);
  }
  return {
    ok: true,
    status: {
      schema: WATCH_SCHEMA,
      mode: "monitor",
      channel: value.channel,
      deauth: value.deauth,
      disassoc: value.disassoc,
      beacons: value.beacons,
      probes: value.probes,
      alerts: value.alerts,
      dropped: value.dropped,
      uptime: value.uptime,
      version: value.version,
      led: value.led,
      channels,
    },
  };
}

export function parseHistory(text) {
  const parsed = asObject(text);
  if (!parsed.ok) {
    return parsed;
  }
  const value = parsed.value;
  if (!Array.isArray(value.alerts)) {
    return { ok: false, error: "missing alerts" };
  }
  const alerts = [];
  for (const item of value.alerts) {
    const one = parseAlert(JSON.stringify(item));
    if (!one.ok) {
      return { ok: false, error: one.error };
    }
    alerts.push(one.alert);
  }
  return {
    ok: true,
    history: {
      schema: WATCH_SCHEMA,
      alerts,
      truncated: value.truncated === 1,
    },
  };
}

export function pushFeed(feed, alert, limit = 50) {
  const next = [alert, ...(Array.isArray(feed) ? feed : [])];
  if (next.length > limit) {
    return next.slice(0, limit);
  }
  return next;
}

export function alertLine(alert) {
  if (!alert) {
    return "";
  }
  const ssid = alert.ssid ? alert.ssid : "(no ssid)";
  return (
    alert.type +
    " ch " +
    alert.channel +
    " " +
    alert.bssid +
    " " +
    ssid +
    " count " +
    alert.count +
    " rssi " +
    alert.rssi
  );
}
