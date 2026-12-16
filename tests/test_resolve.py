import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from resolve_presets import (  # noqa: E402
    PresetError,
    assert_sha256,
    public_preset,
    resolve_preset,
    sha256_bytes,
    version_key,
)

ROOT = Path(__file__).resolve().parents[1]
BLE_SHA = "44a32592226e9b1df8be7fd63e3560aec37a98d171bdd9e124b5b7c15022d439"


def load_presets():
    document = json.loads((ROOT / "manifest" / "presets.json").read_text(encoding="utf-8"))
    return {preset["id"]: preset for preset in document["presets"]}


def release(tag, assets, prerelease=False, draft=False):
    return {
        "tag_name": tag,
        "draft": draft,
        "prerelease": prerelease,
        "assets": [
            {
                "name": name,
                "browser_download_url": f"https://github.com/Geneticscrol/example/releases/download/{tag}/{name}",
            }
            for name in assets
        ],
    }


class ResolvePresetTest(unittest.TestCase):
    def setUp(self):
        self.presets = load_presets()

    def test_ble_tag_pins_v010_and_strips_the_download_url(self):
        preset = self.presets["shrikefi-ble-tag"]
        fields, downloads = resolve_preset(
            preset,
            [release("v0.1.0", ["shrikefi-ble-tag-v0.1.0-merged.bin", "SHA256SUMS.txt"], prerelease=True)],
        )
        self.assertEqual(fields["availability"], "ready")
        self.assertEqual(fields["resolvedTag"], "v0.1.0")
        self.assertIn("pre-release", fields["note"])
        self.assertEqual(downloads[0]["sha256"], BLE_SHA)
        self.assertNotIn("browser_download_url", json.dumps(fields))
        public = public_preset(
            preset,
            fields,
            {("shrikefi-ble-tag", "shrikefi-ble-tag-v0.1.0-merged.bin"): "firmware/shrikefi-ble-tag/shrikefi-ble-tag-v0.1.0-merged.bin"},
        )
        text = json.dumps(public)
        self.assertNotIn("releases/download", text)
        self.assertEqual(public["files"][0]["offset"], "0x0")
        self.assertTrue(public["files"][0]["path"].startswith("firmware/"))

    def test_missing_required_release_fails(self):
        with self.assertRaises(PresetError):
            resolve_preset(self.presets["shrikefi-ble-tag"], [])

    def test_cloakshrike_without_a_matching_release_stays_no_release(self):
        preset = self.presets["cloakshrike"]
        self.assertEqual(preset["source"]["type"], "github-release-tag")
        self.assertEqual(preset["source"]["tagPattern"], r"^v\d")
        self.assertEqual(preset["source"]["asset"], "cloakshrike.bin")
        self.assertEqual(preset["files"], [{"offset": "0x0", "asset": "cloakshrike.bin"}])
        fields, downloads = resolve_preset(preset, [])
        self.assertEqual(fields["availability"], "no-release")
        self.assertEqual(fields["note"], "No release has been published yet.")
        self.assertEqual(downloads, [])
        self.assertEqual(fields["files"], [{"offset": "0x0", "name": "cloakshrike.bin"}])
        public = public_preset(preset, fields, {})
        self.assertNotIn("path", public["files"][0])
        self.assertNotIn("releases/download", json.dumps(public))

    def test_cloakshrike_ignores_releases_that_do_not_match(self):
        fields, downloads = resolve_preset(
            self.presets["cloakshrike"],
            [
                release("nightly", ["cloakshrike.bin"]),
                release("v1.0.0", ["something-else.bin"]),
                release("v1.2.0", ["cloakshrike.bin"], draft=True),
            ],
        )
        self.assertEqual(fields["availability"], "no-release")
        self.assertEqual(fields["note"], "No release has been published yet.")
        self.assertEqual(downloads, [])

    def test_cloakshrike_fetches_v120_merged_image_at_zero(self):
        preset = self.presets["cloakshrike"]
        fields, downloads = resolve_preset(
            preset,
            [
                release("v1.1.0", ["cloakshrike.bin"]),
                release("v1.2.0", ["cloakshrike.bin"]),
                release("v9", ["notes.txt"]),
            ],
        )
        self.assertEqual(fields["availability"], "ready")
        self.assertEqual(fields["resolvedTag"], "v1.2.0")
        self.assertEqual(fields["note"], "Bundled from release v1.2.0.")
        self.assertEqual(fields["files"][0]["offset"], "0x0")
        self.assertEqual(fields["files"][0]["name"], "cloakshrike.bin")
        self.assertEqual(downloads[0]["name"], "cloakshrike.bin")
        self.assertIn("/v1.2.0/cloakshrike.bin", downloads[0]["url"])
        public = public_preset(
            preset,
            fields,
            {("cloakshrike", "cloakshrike.bin"): "firmware/cloakshrike/cloakshrike.bin"},
        )
        self.assertEqual(public["chip"], "esp32s3")
        self.assertEqual(public["flashMode"], "dio")
        self.assertEqual(public["flashFreq"], "80m")
        self.assertEqual(public["flashSize"], "4MB")
        self.assertEqual(public["files"][0]["path"], "firmware/cloakshrike/cloakshrike.bin")
        self.assertNotIn("releases/download", json.dumps(public))

    def test_deauth_watch_without_a_release(self):
        fields, downloads = resolve_preset(self.presets["shrikefi-deauth-watch"], [])
        self.assertEqual(fields["availability"], "no-release")
        self.assertEqual(downloads, [])
        self.assertEqual(fields["files"][0]["name"], "shrikefi-deauth-watch.bin")
        self.assertEqual(fields["files"][0]["offset"], "0x0")

    def test_deauth_watch_picks_the_newest_v_tag_with_the_merged_image(self):
        releases = [
            release("v0.3.0", ["notes.txt"]),
            release("v0.2.0", ["shrikefi-deauth-watch.bin"]),
            release("v0.10.0", ["shrikefi-deauth-watch.bin"], prerelease=True),
            release("v0.9.0", ["shrikefi-deauth-watch.bin"], draft=True),
            release("nightly", ["shrikefi-deauth-watch.bin"]),
        ]
        fields, downloads = resolve_preset(self.presets["shrikefi-deauth-watch"], releases)
        self.assertEqual(fields["resolvedTag"], "v0.10.0")
        self.assertEqual(downloads[0]["name"], "shrikefi-deauth-watch.bin")
        self.assertIn("v0.10.0", downloads[0]["url"])

    def test_version_order(self):
        self.assertLess(version_key("v0.1.0"), version_key("v0.2.0"))
        self.assertLess(version_key("v0.2.0"), version_key("v0.10.0"))
        self.assertLess(version_key("v1.9.0"), version_key("v2"))

    def test_sha256_check(self):
        digest = sha256_bytes(b"abc")
        self.assertEqual(assert_sha256(digest, digest, "abc"), digest)
        with self.assertRaises(PresetError):
            assert_sha256(digest, "0" * 64, "abc")

    def test_source_manifest_has_no_direct_download(self):
        text = (ROOT / "manifest" / "presets.json").read_text(encoding="utf-8")
        self.assertNotIn("releases/download", text)
        self.assertNotIn("browser_download_url", text)

    def test_preset_descriptions_name_the_published_releases(self):
        cloak = self.presets["cloakshrike"]["description"]
        deauth = self.presets["shrikefi-deauth-watch"]["description"]
        self.assertIn("v1.2.0", cloak)
        self.assertIn("cloakshrike.bin", cloak)
        self.assertNotIn("planned", cloak)
        self.assertNotIn("no file to download", cloak)
        self.assertIn("v0.2.0", deauth)
        self.assertIn("shrikefi-deauth-watch.bin", deauth)
        self.assertNotIn("No release has been published", deauth)


if __name__ == "__main__":
    unittest.main()
