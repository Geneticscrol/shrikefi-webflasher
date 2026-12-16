# Demo checklist

Shots for the Vicharak fellowship submission. Tick a box only after you have the file. Hardware shots need the ShrikeFi board, a data USB cable, and Chrome.

## Photos

- [ ] Laptop browser, full page, ShrikeFi BLE Tag selected. The badge says Ready to flash, and the file list shows `shrikefi-ble-tag-v0.1.0-merged.bin` at `0x0`.
- [ ] Same page with Cloakshrike selected. Before a `v*` release, the badge says No release yet, Flash is disabled, and the only file named is `cloakshrike.bin` at `0x0`. After `v1.2.0` (or a later `v*` tag) publishes that file, the badge says Ready to flash.
- [ ] Same page with ShrikeFi Deauth Watch selected. The badge says No release yet, and the only file named is `shrikefi-deauth-watch.bin` at `0x0`.
- [ ] Local .bin file selected, a file chosen, offset set (use `0x0` if the file is a merged image).
- [ ] Erase confirmation open, with the Cancel button visible. Do not confirm unless you mean to wipe the chip.
- [ ] Chrome serial port picker, with the board plugged in. The port is either the CH9102 USB-UART (`USB Single Serial`) or the native USB port (`USB JTAG/serial debug unit`).
- [ ] Flash log after a successful write. It should include the detected chip line (`ESP32-S3`) and `Flash finished. The board was reset.`
- [ ] Progress bar while a flash is still running, not only after it ends.
- [ ] Serial console connected at 115200, with boot text from the board in the output pane.
- [ ] The downloaded `.txt` log open in an editor, next to the console it came from.
- [ ] A browser without Web Serial showing the message: Web Serial is not available in this browser. Use Chrome or Edge on desktop or Android. Safari, or Firefox on Android, is the right shot. Desktop Firefox from version 151 has Web Serial, so it will not show that message.
- [ ] Address bar of the live site once Pages is on: `https://geneticscrol.github.io/shrikefi-webflasher/`. If Pages is not enabled yet, photograph localhost and write that in the caption.

## Video

Keep it one clip if you can, a few minutes, screen and a bit of the board in frame.

- [ ] Start on the flasher with the BLE tag preset visible.
- [ ] Plug in the board, or show that it is already plugged in.
- [ ] Click Flash, choose the serial port, and leave the picker in frame for a moment.
- [ ] Progress bar moving and the log scrolling. Do not cut this out. It is the part that shows the write actually ran.
- [ ] Log line that the flash finished and the board was reset.
- [ ] Connect the serial console at 115200 and show boot text arriving.
- [ ] Type a line, send it with LF, and show it in the output with the `>` prefix.
- [ ] Clear the console, then download the log and show the `.txt` file.
- [ ] Switch to Cloakshrike and Deauth Watch so the No release yet badges are on camera. Say that those repos have not published binaries, so the buttons stay off on purpose.
- [ ] If connect fails, show the hold-BOOT, tap-reset, release-BOOT retry once. Skip this shot when the first connect works.

## What not to fake

- Do not screenshot a preset as Ready to flash unless that copy of the site really has the `.bin`.
- Do not point the flasher at a GitHub release URL in the address bar. The file has to come from this site.
- Cloakshrike and the deauth watch stay on No release yet until those repos actually publish the assets named in `manifest/presets.json`.
