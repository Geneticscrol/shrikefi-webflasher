# shrikefi-webflasher

Static page for the Vicharak ShrikeFi board. It flashes firmware from Chrome with Web Serial, and it has a serial console on the same page. Saksham Sud, Vicharak fellowship.

The board's MCU is an ESP32-S3. Cloakshrike (ESP-IDF v5.5.1) and the BLE tag both target 4 MB of flash, DIO, 80 MHz. This page uses those settings. Flashing is done by [esptool-js](https://github.com/espressif/esptool-js) 0.7.1. The browser bundle is in `vendor/esptool-js/`.

## Browsers

The Flash, Erase, and Connect buttons turn on when the browser has Web Serial (`navigator.serial`).

- Chrome and Edge on desktop
- Chrome on Android in current versions (the public compatibility table lists it from Chrome for Android 159)
- Firefox on desktop from version 151

Safari does not have Web Serial. Firefox on Android does not either. On those browsers the page says: "Web Serial is not available in this browser. Use Chrome or Edge on desktop or Android." The three buttons stay off.

## Flash a preset

1. Open the site in Chrome or Edge.
2. Plug the board in with a data USB cable.
3. Pick a preset. Read the badge before you click Flash.
4. Click Flash and choose the serial port.
5. Leave the tab open until the log says the flash finished. A full 4 MB image is mostly empty space and compresses, but it still takes a while at 115200 baud.

Flashing stays at 115200. That is the ROM bootloader rate, and esptool-js then does not have to close and reopen the port to change speed. Reopening the port can reset a board that is on the native USB Serial/JTAG connector.

If the log says the board did not connect, hold BOOT, tap reset, release BOOT, and try again. The BLE tag notes and the Cloakshrike flashing doc both say that.

The Chrome port list can show two ports. The BLE tag serial log is on the CH9102 USB-UART port. Cloakshrike's console is the native USB Serial/JTAG port. Pick the one you mean to talk to.

Erase entire flash before writing asks you to confirm. Erase flash asks again, and it does not write an image. Both wipe saved settings.

### ShrikeFi BLE Tag

Release `v0.1.0` of [shrikefi-ble-tag](https://github.com/Geneticscrol/shrikefi-ble-tag) has one file, `shrikefi-ble-tag-v0.1.0-merged.bin`, written at `0x0`. It is a pre-release. The release notes say that build has not been tested on hardware yet. The serial log from that firmware is 115200 baud.

The Pages build downloads that exact asset and checks its SHA256 (`44a32592226e9b1df8be7fd63e3560aec37a98d171bdd9e124b5b7c15022d439`, the same digest GitHub published). When the file is part of the site, the badge says Ready to flash.

`/releases/latest` does not return this tag, because GitHub skips pre-releases there. The preset names `v0.1.0` on purpose.

### Cloakshrike

Release `v1.2.0` of [cloakshrike](https://github.com/Geneticscrol/cloakshrike) is one merged image, `cloakshrike.bin`, written at `0x0` for the ESP32-S3, 4 MB flash, DIO, 80 MHz. The image contains the bootloader at `0x0`, the partition table at `0x8000`, and the app at `0x10000`.

The Pages build downloads that file. When it is in the site, the badge says Ready to flash. A newer tag that starts with `v` and a digit, and still attaches `cloakshrike.bin`, replaces it the next time `python3 scripts/fetch_firmware.py` runs.

### ShrikeFi Deauth Watch

Release `v0.2.0` of [shrikefi-deauth-watch](https://github.com/Geneticscrol/shrikefi-deauth-watch) publishes one merged image, `shrikefi-deauth-watch.bin`, written at `0x0`. The image contains the bootloader, the partition table, and the app.

The Pages build downloads that file. When it is in the site, the badge says Ready to flash. The live alerts page is `dashboard.html`, and the Pages build copies that file and `dashboard.js` with the rest of the site. A newer tag that starts with `v` and a digit, and still attaches `shrikefi-deauth-watch.bin`, replaces it on the next fetch. A release that does not include that filename leaves the badge on No release yet, and nothing is downloaded for this preset.

## Local .bin file

Choose Local .bin file, pick a file, and set the offset. Use `0x0` for a merged image such as Cloakshrike. An ESP-IDF app by itself usually goes at `0x10000`. On this ESP32-S3 the bootloader is at `0x0` and the partition table is at `0x8000`.

The page keeps the flash mode and frequency already stored in the file header, and it sets the flash size to 4 MB. Offsets can be hex (`0x10000`) or decimal. The file has to fit in 4 MB from that offset.

## Serial console

Connect and Disconnect open and close the port. The baud menu starts at 115200 and also has 9600, 19200, 38400, 57600, 230400, 460800, and 921600. You can change baud only while disconnected.

Type a line, pick a line ending (LF is the default, or CR, CRLF, or none), and Send. Enter sends too. Clear wipes the screen and the text that Download log would save. Download log saves a `.txt` file. Lines you sent are stored with a `>` prefix.

Disconnect the console before you flash. One port cannot do both at once.

## Run it locally

GitHub's `releases/download` URLs do not send `Access-Control-Allow-Origin`. The asset host they redirect to does not either, so `fetch` in the page fails. jsDelivr only serves files that are in the git tree. The BLE tag `.bin` is a release asset, and jsDelivr returns 404 for it. The fetch script downloads the file on the machine that builds the site, and the page loads that copy from the same origin.

```sh
python3 scripts/fetch_firmware.py
python3 -m http.server 8080
```

Open http://localhost:8080 . Do not open `index.html` as a `file://` URL. The manifest is loaded with `fetch`, which browsers block from a file URL.

`firmware/` and `manifest/resolved.json` are generated. They are gitignored. Without the fetch script, the BLE tag preset says the firmware is not in this copy. Cloakshrike and the deauth watch say no release yet until this copy has their `.bin` files.

If you have the GitHub CLI logged in, the script uses that token for the API. Otherwise it uses `GITHUB_TOKEN` or `GH_TOKEN` when those are set.

## Add a preset

Edit `manifest/presets.json`. Give it an `id` (lowercase, dashes ok), a `name`, a `description`, `repo` as `owner/name`, and the chip and flash fields. For this board that is `esp32s3`, `dio`, `80m`, `4MB`.

A published release:

```json
{
  "id": "my-firmware",
  "name": "My firmware",
  "description": "What this image is and which port the log uses.",
  "repo": "Geneticscrol/my-firmware",
  "releasePage": "https://github.com/Geneticscrol/my-firmware/releases/tag/v1.0.0",
  "chip": "esp32s3",
  "flashMode": "dio",
  "flashFreq": "80m",
  "flashSize": "4MB",
  "source": { "type": "github-release", "tag": "v1.0.0", "required": true },
  "files": [{ "offset": "0x0", "asset": "my-firmware.bin", "sha256": "optional-hex-digest" }]
}
```

A tag pattern, when the asset name stays the same and the tag changes:

```json
"source": { "type": "github-release-tag", "tagPattern": "^v\\d", "asset": "my-firmware.bin" }
```

No release yet. List the files you expect, with offsets, and do not add an `asset`:

```json
"source": { "type": "no-release" },
"files": [{ "offset": "0x10000", "name": "app.bin", "detail": "Where this file goes, and why." }]
```

Run `python3 scripts/fetch_firmware.py` again. A `required` release that is missing fails the script, so the site is not published with a Flash button that points at nothing.

## GitHub Pages

`.github/workflows/pages.yml` runs on a push to `main`. It fetches the firmware, then uses `actions/configure-pages`, `actions/upload-pages-artifact`, and `actions/deploy-pages`.

The site address is https://geneticscrol.github.io/shrikefi-webflasher/

Pages is not turned on from this repo's files. In the repository settings, open Pages and set the source to GitHub Actions. Until that is set, the deploy workflow has nowhere to publish. After you merge to `main`, the workflow runs. `workflow_dispatch` is also on that workflow, so you can rerun it when a firmware repo publishes a new release without changing this one.

## Tests

```sh
node --check app.js
node --test
python3 -m unittest discover -s tests -v
```

The node tests cover offsets, the 4 MB fit check, ESP32-S3 chip matching, line endings, and the preset badges. The Python tests cover which release asset gets bundled, and that the manifest served to the browser does not contain a `releases/download` URL. Neither suite talks to a board.

`scripts/browser_check.mjs` loads the page in headless Chrome and Firefox (Playwright). It checks the three presets, a bad offset, the erase confirmation, the console controls, and the message shown when Web Serial is missing. Start the local server first and set `BASE_URL` if it is not on port 8080.
