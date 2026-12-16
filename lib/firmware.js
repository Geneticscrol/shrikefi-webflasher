export const FLASH_BYTES = 4 * 1024 * 1024;

export const LOCAL_FLASH = {
  flashMode: "keep",
  flashFreq: "keep",
  flashSize: "4MB",
};

const CHIP_LABELS = {
  esp32s3: "ESP32-S3",
};

/**
 * @param {string} chip
 * @returns {string}
 */
export function chipLabel(chip) {
  return CHIP_LABELS[chip] || String(chip);
}

/**
 * @param {string} text
 * @returns {{ ok: true, value: number } | { ok: false, error: string }}
 */
export function parseOffset(text) {
  const raw = String(text ?? "").trim();
  if (!raw) {
    return { ok: false, error: "Offset is empty." };
  }
  if (!/^(?:0x[0-9a-f]+|\d+)$/i.test(raw)) {
    return { ok: false, error: "Offset must be a number, like 0x10000." };
  }
  const value = raw.toLowerCase().startsWith("0x") ? Number.parseInt(raw, 16) : Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < 0) {
    return { ok: false, error: "Offset must be zero or greater." };
  }
  if (value >= FLASH_BYTES) {
    return { ok: false, error: "Offset is past the end of the 4 MB flash." };
  }
  return { ok: true, value };
}

/**
 * @param {number} value
 * @returns {string}
 */
export function formatOffset(value) {
  return `0x${value.toString(16)}`;
}

/**
 * @param {number} offset
 * @param {number} size
 * @returns {boolean}
 */
export function imageFits(offset, size) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset < 0 || size < 0) {
    return false;
  }
  return offset + size <= FLASH_BYTES;
}

/**
 * @param {string} name
 * @returns {string}
 */
export function normalizeChip(name) {
  return String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * @param {string} expected
 * @param {string} detected
 * @returns {boolean}
 */
export function chipMatches(expected, detected) {
  const wanted = normalizeChip(expected);
  const found = normalizeChip(detected);
  if (!wanted || !found) {
    return false;
  }
  return found.includes(wanted);
}

/**
 * @param {string} choice
 * @returns {string}
 */
export function lineEnding(choice) {
  switch (choice) {
    case "none":
      return "";
    case "lf":
      return "\n";
    case "cr":
      return "\r";
    case "crlf":
      return "\r\n";
    default: {
      const unexpected = choice;
      throw new Error(`Unknown line ending: ${String(unexpected)}`);
    }
  }
}

/**
 * @param {number} fileIndex
 * @param {number} fileCount
 * @param {number} written
 * @param {number} total
 * @returns {{ percent: number, label: string }}
 */
export function formatProgress(fileIndex, fileCount, written, total) {
  const safeTotal = total > 0 ? total : 1;
  const fraction = Math.min(Math.max(written / safeTotal, 0), 1);
  const overall = fileCount > 0 ? (fileIndex + fraction) / fileCount : 0;
  const percent = Math.min(Math.max(overall * 100, 0), 100);
  return {
    percent,
    label: `File ${fileIndex + 1} of ${fileCount}: ${written} / ${total} bytes`,
  };
}

/**
 * @param {{ flashSize?: string, flashMode?: string, flashFreq?: string }} preset
 * @returns {string}
 */
export function flashSettingsLabel(preset) {
  const size = String(preset.flashSize ?? "").replace("MB", " MB").replace("KB", " KB");
  const freq = String(preset.flashFreq ?? "").replace(/m$/, " MHz");
  const mode = String(preset.flashMode ?? "").toUpperCase();
  return `${size}, ${mode}, ${freq}`;
}

/**
 * @param {object} preset
 * @returns {"ready" | "no-release" | "not-bundled" | "unmapped"}
 */
export function presetKind(preset) {
  if (!preset || typeof preset !== "object") {
    return "no-release";
  }
  if (preset.availability === "ready") {
    const files = Array.isArray(preset.files) ? preset.files : [];
    const ready = files.length > 0 && files.every((file) => file && file.path && file.offset && file.name);
    return ready ? "ready" : "not-bundled";
  }
  if (preset.availability === "no-release") {
    return "no-release";
  }
  if (preset.availability === "unmapped") {
    return "unmapped";
  }
  const sourceType = preset.source && preset.source.type;
  if (sourceType === "github-release") {
    return "not-bundled";
  }
  if (sourceType === "github-release-tag" || sourceType === "no-release") {
    return "no-release";
  }
  return "no-release";
}

/**
 * @param {"ready" | "no-release" | "not-bundled" | "unmapped"} kind
 * @returns {string}
 */
export function badgeText(kind) {
  switch (kind) {
    case "ready":
      return "Ready to flash";
    case "no-release":
      return "No release yet";
    case "not-bundled":
      return "Firmware not in this copy";
    case "unmapped":
      return "Release found, no file list";
    default: {
      const unexpected = kind;
      throw new Error(`Unknown preset state: ${String(unexpected)}`);
    }
  }
}

/**
 * @param {string} name
 * @returns {boolean}
 */
export function isCancelError(name) {
  return name === "NotFoundError" || name === "AbortError";
}
