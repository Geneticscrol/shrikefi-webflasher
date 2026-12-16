import { ESPLoader, Transport } from "./vendor/esptool-js/bundle.js";
import {
  LOCAL_FLASH,
  badgeText,
  chipLabel,
  chipMatches,
  flashSettingsLabel,
  formatOffset,
  formatProgress,
  imageFits,
  isCancelError,
  lineEnding,
  parseOffset,
  presetKind,
} from "./lib/firmware.js";

const FLASH_BAUD = 115200;

const serialWarning = document.querySelector("#serial-warning");
const presetSelect = document.querySelector("#preset-select");
const presetBadge = document.querySelector("#preset-badge");
const presetSettings = document.querySelector("#preset-settings");
const presetDescription = document.querySelector("#preset-description");
const presetNote = document.querySelector("#preset-note");
const repoLink = document.querySelector("#repo-link");
const fileList = document.querySelector("#file-list");
const localFields = document.querySelector("#local-fields");
const binFile = document.querySelector("#bin-file");
const offsetInput = document.querySelector("#offset");
const eraseBefore = document.querySelector("#erase-before");
const flashButton = document.querySelector("#flash-button");
const eraseButton = document.querySelector("#erase-flash");
const confirmPanel = document.querySelector("#confirm-panel");
const confirmText = document.querySelector("#confirm-text");
const confirmYes = document.querySelector("#confirm-yes");
const confirmNo = document.querySelector("#confirm-no");
const flashProgress = document.querySelector("#flash-progress");
const progressLabel = document.querySelector("#progress-label");
const flashLog = document.querySelector("#flash-log");

const baudSelect = document.querySelector("#baud");
const consoleConnect = document.querySelector("#console-connect");
const consoleDisconnect = document.querySelector("#console-disconnect");
const consoleLog = document.querySelector("#console-log");
const consoleInput = document.querySelector("#console-input");
const lineEndingSelect = document.querySelector("#line-ending");
const consoleSend = document.querySelector("#console-send");
const consoleClear = document.querySelector("#console-clear");
const consoleDownload = document.querySelector("#console-download");

const encoder = new TextEncoder();

let manifestPresets = [];
let busy = false;
let confirmOpen = false;
let consolePort = null;
let consoleReader = null;
let consoleWriter = null;
let consoleText = "";
let consoleClosed = false;

function serialAvailable() {
  return typeof navigator !== "undefined" && "serial" in navigator && navigator.serial != null;
}

function logLine(target, message) {
  const text = String(message ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  target.textContent += text.endsWith("\n") ? text : `${text}\n`;
  target.scrollTop = target.scrollHeight;
}

function logRaw(target, message) {
  const text = String(message ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!text) {
    return;
  }
  target.textContent += text;
  target.scrollTop = target.scrollHeight;
}

function githubUrl(value) {
  if (typeof value !== "string") {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "github.com") {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function githubRepoUrl(repo) {
  if (typeof repo !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return null;
  }
  return `https://github.com/${repo}`;
}

function currentPreset() {
  return manifestPresets.find((preset) => preset.id === presetSelect.value) || null;
}

function canFlashSelection() {
  if (presetSelect.value === "local") {
    return Boolean(binFile.files && binFile.files[0]);
  }
  const preset = currentPreset();
  return Boolean(preset && presetKind(preset) === "ready");
}

function refreshButtons() {
  const noSerial = !serialAvailable();
  const consoleOn = consolePort != null;
  flashButton.disabled = noSerial || busy || consoleOn || !canFlashSelection();
  eraseButton.disabled = noSerial || busy || consoleOn;
  consoleConnect.disabled = noSerial || busy || consoleOn;
  consoleDisconnect.disabled = !consoleOn || busy;
  consoleSend.disabled = busy;
  baudSelect.disabled = consoleOn || busy;
  presetSelect.disabled = busy;
  binFile.disabled = busy;
  offsetInput.disabled = busy;
  eraseBefore.disabled = busy;
  lineEndingSelect.disabled = busy;
  consoleInput.disabled = busy;
  consoleClear.disabled = busy;
  consoleDownload.disabled = busy;
}

function badgeClass(kind) {
  switch (kind) {
    case "ready":
      return "badge ready";
    case "no-release":
    case "not-bundled":
    case "unmapped":
      return "badge wait";
    default: {
      const unexpected = kind;
      throw new Error(`Unknown preset state: ${String(unexpected)}`);
    }
  }
}

function renderFiles(files) {
  fileList.replaceChildren();
  for (const file of files) {
    const item = document.createElement("li");
    const offset = document.createElement("code");
    offset.textContent = file.offset || "";
    const name = document.createElement("span");
    name.textContent = ` ${file.name || "file"}`;
    item.append(offset, name);
    if (file.detail) {
      const detail = document.createElement("div");
      detail.className = "detail";
      detail.textContent = file.detail;
      item.append(detail);
    }
    fileList.append(item);
  }
}

function renderSelection() {
  if (presetSelect.value === "local") {
    localFields.hidden = false;
    presetBadge.className = "badge";
    presetBadge.textContent = "Local file";
    presetSettings.textContent = "4 MB flash size, mode and frequency kept from the file";
    presetDescription.textContent = "Write one .bin file at the offset below. Use 0x0 for a merged image.";
    presetNote.textContent = "";
    repoLink.hidden = true;
    renderFiles([]);
    refreshButtons();
    return;
  }

  localFields.hidden = true;
  const preset = currentPreset();
  if (!preset) {
    refreshButtons();
    return;
  }
  const kind = presetKind(preset);
  presetBadge.className = badgeClass(kind);
  presetBadge.textContent = badgeText(kind);
  presetSettings.textContent = `${chipLabel(preset.chip)}, ${flashSettingsLabel(preset)}`;
  presetDescription.textContent = preset.description || "";
  presetNote.textContent = preset.note || "";
  const releaseUrl = githubUrl(preset.releasePage);
  const repoUrl = githubRepoUrl(preset.repo);
  if (releaseUrl) {
    repoLink.hidden = false;
    repoLink.href = releaseUrl;
    repoLink.textContent = "Release page";
  } else if (repoUrl) {
    repoLink.hidden = false;
    repoLink.href = repoUrl;
    repoLink.textContent = preset.repo;
  } else {
    repoLink.hidden = true;
  }
  renderFiles(preset.files || []);
  refreshButtons();
}

function fillPresetSelect(presets) {
  presetSelect.replaceChildren();
  for (const preset of presets) {
    const option = document.createElement("option");
    option.value = preset.id;
    option.textContent = preset.name;
    presetSelect.append(option);
  }
  const local = document.createElement("option");
  local.value = "local";
  local.textContent = "Local .bin file";
  presetSelect.append(local);
}

async function loadManifest() {
  const resolved = await fetch("manifest/resolved.json", { cache: "no-cache" });
  if (resolved.ok) {
    return resolved.json();
  }
  const source = await fetch("manifest/presets.json", { cache: "no-cache" });
  if (!source.ok) {
    throw new Error(`Could not load presets (${source.status}).`);
  }
  return source.json();
}

function askConfirm(message, yesLabel) {
  if (confirmOpen) {
    return Promise.resolve(false);
  }
  confirmOpen = true;
  confirmText.textContent = message;
  confirmYes.textContent = yesLabel;
  confirmPanel.hidden = false;
  return new Promise((resolve) => {
    const finish = (answer) => {
      confirmPanel.hidden = true;
      confirmOpen = false;
      confirmYes.removeEventListener("click", onYes);
      confirmNo.removeEventListener("click", onNo);
      resolve(answer);
    };
    const onYes = () => finish(true);
    const onNo = () => finish(false);
    confirmYes.addEventListener("click", onYes);
    confirmNo.addEventListener("click", onNo);
  });
}

async function readLocalImages() {
  const file = binFile.files && binFile.files[0];
  if (!file) {
    throw new Error("Choose a .bin file first.");
  }
  const parsed = parseOffset(offsetInput.value);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const data = new Uint8Array(await file.arrayBuffer());
  if (!imageFits(parsed.value, data.byteLength)) {
    throw new Error("That file does not fit in the 4 MB flash at this offset.");
  }
  return [{ name: file.name, address: parsed.value, data }];
}

async function readPresetImages(preset) {
  const images = [];
  for (const file of preset.files || []) {
    const parsed = parseOffset(file.offset);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    if (!file.path) {
      throw new Error(`${file.name} is not included with this copy of the site.`);
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(file.path) || file.path.includes("..")) {
      throw new Error(`${file.name} has a path this page will not load.`);
    }
    const response = await fetch(file.path);
    if (!response.ok) {
      throw new Error(`Could not load ${file.name} (${response.status}).`);
    }
    const data = new Uint8Array(await response.arrayBuffer());
    if (!imageFits(parsed.value, data.byteLength)) {
      throw new Error(`${file.name} does not fit in the 4 MB flash at ${file.offset}.`);
    }
    images.push({ name: file.name, address: parsed.value, data });
  }
  if (images.length === 0) {
    throw new Error("This preset has no files to write.");
  }
  return images;
}

function loaderTerminal() {
  return {
    clean() {},
    writeLine(data) {
      logLine(flashLog, data);
    },
    write(data) {
      logRaw(flashLog, data);
    },
  };
}

async function withLoader(task) {
  let transport = null;
  let loader = null;
  let synced = false;
  try {
    const port = await navigator.serial.requestPort();
    transport = new Transport(port);
    loader = new ESPLoader({
      transport,
      baudrate: FLASH_BAUD,
      romBaudrate: FLASH_BAUD,
      debugLogging: false,
      terminal: loaderTerminal(),
    });
    const detected = await loader.main("default_reset");
    synced = true;
    logLine(flashLog, `Detected chip: ${detected}`);
    await task(loader, detected);
  } catch (error) {
    if (isCancelError(error && error.name)) {
      logLine(flashLog, "No serial port selected.");
    } else {
      logLine(flashLog, error && error.message ? error.message : String(error));
      if (!synced) {
        logLine(flashLog, "If the board did not enter download mode, hold BOOT, tap reset, release BOOT, and try again.");
      }
    }
    if (synced && loader) {
      try {
        await loader.after("hard_reset");
      } catch (resetError) {
        logLine(flashLog, `Reset after error failed: ${resetError.message}`);
      }
    }
  } finally {
    if (transport) {
      try {
        await transport.disconnect();
      } catch {
        // The port may already be closed after a reset.
      }
    }
  }
}

async function onFlash() {
  if (busy || confirmOpen) {
    return;
  }
  if (consolePort) {
    logLine(flashLog, "Disconnect the serial console before flashing.");
    return;
  }
  if (!serialAvailable()) {
    return;
  }

  let images;
  let flashOpts;
  let expectedChip = null;
  try {
    if (presetSelect.value === "local") {
      images = await readLocalImages();
      flashOpts = LOCAL_FLASH;
    } else {
      const preset = currentPreset();
      if (!preset || presetKind(preset) !== "ready") {
        logLine(flashLog, "This preset cannot be flashed until a firmware file is part of the site.");
        return;
      }
      images = await readPresetImages(preset);
      flashOpts = {
        flashMode: preset.flashMode,
        flashFreq: preset.flashFreq,
        flashSize: preset.flashSize,
      };
      expectedChip = preset.chip;
    }
  } catch (error) {
    logLine(flashLog, error.message || String(error));
    return;
  }

  if (eraseBefore.checked) {
    const accepted = await askConfirm(
      "This erases the whole flash, including any saved settings, and then writes the image. Continue?",
      "Erase and flash",
    );
    if (!accepted) {
      logLine(flashLog, "Erase cancelled.");
      return;
    }
  }

  busy = true;
  refreshButtons();
  flashProgress.value = 0;
  progressLabel.textContent = "Connecting";
  try {
    for (const image of images) {
      logLine(flashLog, `Will write ${image.name} at ${formatOffset(image.address)} (${image.data.byteLength} bytes).`);
    }
    logLine(flashLog, eraseBefore.checked ? "The whole flash will be erased first." : "Erase entire flash is off.");
    await withLoader(async (loader, detected) => {
      if (expectedChip && !chipMatches(expectedChip, detected)) {
        throw new Error(`This preset is for ${chipLabel(expectedChip)}, but the board reported "${detected}". Nothing was written.`);
      }
      await loader.writeFlash({
        fileArray: images.map((image) => ({ data: image.data, address: image.address })),
        flashMode: flashOpts.flashMode,
        flashFreq: flashOpts.flashFreq,
        flashSize: flashOpts.flashSize,
        eraseAll: eraseBefore.checked,
        compress: true,
        reportProgress(fileIndex, written, total) {
          const view = formatProgress(fileIndex, images.length, written, total);
          flashProgress.value = view.percent;
          progressLabel.textContent = view.label;
        },
      });
      await loader.after("hard_reset");
      flashProgress.value = 100;
      progressLabel.textContent = "Finished";
      logLine(flashLog, "Flash finished. The board was reset.");
    });
  } finally {
    busy = false;
    refreshButtons();
  }
}

async function onErase() {
  if (busy || confirmOpen) {
    return;
  }
  if (consolePort) {
    logLine(flashLog, "Disconnect the serial console before erasing.");
    return;
  }
  if (!serialAvailable()) {
    return;
  }
  const accepted = await askConfirm(
    "This erases the whole flash and does not write a new image. Saved settings on the board will be gone. Continue?",
    "Erase flash",
  );
  if (!accepted) {
    logLine(flashLog, "Erase cancelled.");
    return;
  }
  busy = true;
  refreshButtons();
  flashProgress.value = 0;
  progressLabel.textContent = "Erasing";
  try {
    logLine(flashLog, "Erasing the whole flash.");
    await withLoader(async (loader) => {
      await loader.eraseFlash();
      await loader.after("hard_reset");
      flashProgress.value = 100;
      progressLabel.textContent = "Flash erased";
      logLine(flashLog, "Erase finished. The board was reset.");
    });
  } finally {
    busy = false;
    refreshButtons();
  }
}

async function readConsoleLoop(decoder) {
  try {
    while (true) {
      const { value, done } = await consoleReader.read();
      if (done) {
        break;
      }
      if (value) {
        const text = decoder.decode(value, { stream: true });
        consoleText += text;
        consoleLog.textContent += text;
        consoleLog.scrollTop = consoleLog.scrollHeight;
      }
    }
    const rest = decoder.decode();
    if (rest) {
      consoleText += rest;
      consoleLog.textContent += rest;
    }
  } catch (error) {
    if (!consoleClosed) {
      logLine(consoleLog, error && error.message ? error.message : String(error));
      consoleText += `${error && error.message ? error.message : String(error)}\n`;
    }
  }
}

async function onConsoleConnect() {
  if (busy || consolePort || !serialAvailable()) {
    return;
  }
  const baud = Number(baudSelect.value);
  let port;
  try {
    port = await navigator.serial.requestPort();
    await port.open({ baudRate: baud });
  } catch (error) {
    if (isCancelError(error && error.name)) {
      logLine(consoleLog, "No serial port selected.");
    } else {
      logLine(consoleLog, error && error.message ? error.message : String(error));
    }
    return;
  }
  consolePort = port;
  consoleClosed = false;
  consoleReader = port.readable.getReader();
  consoleWriter = port.writable.getWriter();
  logLine(consoleLog, `Connected at ${baud} baud.`);
  consoleText += `Connected at ${baud} baud.\n`;
  refreshButtons();
  readConsoleLoop(new TextDecoder());
}

async function onConsoleDisconnect() {
  if (!consolePort) {
    return;
  }
  consoleClosed = true;
  const port = consolePort;
  consolePort = null;
  try {
    if (consoleReader) {
      await consoleReader.cancel();
    }
  } catch {
    // cancel wakes the read loop
  }
  try {
    if (consoleWriter) {
      consoleWriter.releaseLock();
    }
  } catch {
    // already released
  }
  consoleReader = null;
  consoleWriter = null;
  try {
    await port.close();
  } catch (error) {
    logLine(consoleLog, error && error.message ? error.message : String(error));
  }
  logLine(consoleLog, "Disconnected.");
  consoleText += "Disconnected.\n";
  refreshButtons();
}

async function onConsoleSend() {
  if (!consoleWriter) {
    logLine(consoleLog, "Connect the console first.");
    return;
  }
  let ending;
  try {
    ending = lineEnding(lineEndingSelect.value);
  } catch (error) {
    logLine(consoleLog, error.message);
    return;
  }
  const line = consoleInput.value;
  try {
    await consoleWriter.write(encoder.encode(`${line}${ending}`));
  } catch (error) {
    logLine(consoleLog, error && error.message ? error.message : String(error));
    return;
  }
  const shown = `> ${line}\n`;
  consoleText += shown;
  consoleLog.textContent += shown;
  consoleLog.scrollTop = consoleLog.scrollHeight;
  consoleInput.value = "";
}

function onConsoleClear() {
  consoleText = "";
  consoleLog.textContent = "";
}

function onConsoleDownload() {
  const blob = new Blob([consoleText], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  link.href = url;
  link.download = `shrikefi-console-${stamp}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

function onConsoleKey(event) {
  if (event.key === "Enter") {
    event.preventDefault();
    onConsoleSend();
  }
}

async function init() {
  serialWarning.hidden = serialAvailable();
  refreshButtons();
  try {
    const documentJson = await loadManifest();
    manifestPresets = Array.isArray(documentJson.presets) ? documentJson.presets : [];
    if (manifestPresets.length === 0) {
      throw new Error("The preset file has no presets.");
    }
    fillPresetSelect(manifestPresets);
    renderSelection();
    logLine(flashLog, "Presets loaded. Pick one, or choose a local .bin file.");
  } catch (error) {
    logLine(flashLog, error.message || String(error));
    refreshButtons();
  }
}

presetSelect.addEventListener("change", renderSelection);
binFile.addEventListener("change", refreshButtons);
flashButton.addEventListener("click", () => {
  onFlash();
});
eraseButton.addEventListener("click", () => {
  onErase();
});
consoleConnect.addEventListener("click", () => {
  onConsoleConnect();
});
consoleDisconnect.addEventListener("click", () => {
  onConsoleDisconnect();
});
consoleSend.addEventListener("click", () => {
  onConsoleSend();
});
consoleClear.addEventListener("click", onConsoleClear);
consoleDownload.addEventListener("click", onConsoleDownload);
consoleInput.addEventListener("keydown", onConsoleKey);

init();
