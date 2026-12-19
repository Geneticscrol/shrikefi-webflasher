#!/usr/bin/env python3
"""Download release firmware and write manifest/resolved.json.

GitHub release downloads do not send CORS headers, so a page cannot
fetch them with the browser. jsDelivr cannot see release assets that
are not files in the git tree (the BLE tag image 404s there). This
script runs in GitHub Actions, and locally, and saves the binaries
next to the site. The page then loads them from the same origin.

Usage:
  python3 scripts/fetch_firmware.py
  python3 scripts/fetch_firmware.py --site-dir _site
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from resolve_presets import (  # noqa: E402
    PresetError,
    assert_sha256,
    public_preset,
    resolve_preset,
    sha256_bytes,
)

ROOT_FILES = ("index.html", "styles.css", "app.js", "dashboard.html", "dashboard.js")
COPY_DIRS = ("lib", "vendor")

_HTML_REF = re.compile(r"""(?:src|href)\s*=\s*["']([^"']+)["']""", re.IGNORECASE)
_JS_IMPORT = re.compile(
    r"""(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)"""
)


def github_token():
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if token:
        return token
    try:
        completed = subprocess.run(
            ["gh", "auth", "token"],
            check=False,
            capture_output=True,
            text=True,
        )
    except OSError:
        return None
    if completed.returncode != 0:
        return None
    text = completed.stdout.strip()
    return text or None


def fetch_json(url, token):
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "shrikefi-webflasher",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        detail = error.read(400).decode("utf-8", "replace")
        raise PresetError(f"GitHub API {error.code} for {url}: {detail}") from error


def releases_for(preset, token):
    repo = preset["repo"]
    source = preset.get("source") or {}
    if source.get("type") == "github-release":
        tag = source["tag"]
        url = f"https://api.github.com/repos/{repo}/releases/tags/{urllib.request.quote(tag)}"
        try:
            return [fetch_json(url, token)]
        except PresetError as error:
            if "GitHub API 404" in str(error):
                return []
            raise
    url = f"https://api.github.com/repos/{repo}/releases?per_page=100"
    try:
        payload = fetch_json(url, token)
    except PresetError as error:
        if "GitHub API 404" in str(error):
            return []
        raise
    if not isinstance(payload, list):
        raise PresetError(f"Unexpected releases payload for {repo}")
    return payload


def download_file(url, dest, expected_sha, label):
    dest.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={"User-Agent": "shrikefi-webflasher"})
    temporary = dest.with_suffix(dest.suffix + ".part")
    try:
        with urllib.request.urlopen(request, timeout=180) as response, temporary.open("wb") as handle:
            while True:
                chunk = response.read(256 * 1024)
                if not chunk:
                    break
                handle.write(chunk)
    except urllib.error.HTTPError as error:
        temporary.unlink(missing_ok=True)
        raise PresetError(f"Download failed for {label}: HTTP {error.code}") from error
    data = temporary.read_bytes()
    digest = sha256_bytes(data)
    try:
        assert_sha256(digest, expected_sha, label)
    except PresetError:
        temporary.unlink(missing_ok=True)
        raise
    temporary.replace(dest)
    return digest, len(data)


def _local_ref(ref):
    text = ref.strip()
    if not text or text.startswith(("#", "mailto:", "data:", "javascript:", "http://", "https://", "//")):
        return None
    text = text.split("#", 1)[0].split("?", 1)[0]
    if text.startswith("/"):
        text = text[1:]
    if text.startswith("./"):
        text = text[2:]
    if not text or ".." in Path(text).parts:
        return None
    return text


def page_dependencies(root):
    """Files a root HTML page loads, including scripts those pages import."""
    pending = [path.name for path in sorted(root.glob("*.html"))]
    seen = set()
    while pending:
        relative = pending.pop()
        if relative in seen:
            continue
        seen.add(relative)
        path = root / relative
        if not path.is_file() or relative.startswith("vendor/"):
            continue
        text = path.read_text(encoding="utf-8")
        refs = []
        if path.suffix == ".html":
            refs.extend(_HTML_REF.findall(text))
        for match in _JS_IMPORT.finditer(text):
            refs.append(next(group for group in match.groups() if group))
        parent = Path(relative).parent
        for ref in refs:
            local = _local_ref(ref)
            if local is None:
                continue
            resolved = (parent / local).as_posix()
            if resolved not in seen:
                pending.append(resolved)
    return seen


def require_staged(root, site):
    missing = [relative for relative in sorted(page_dependencies(root)) if not (site / relative).is_file()]
    if missing:
        raise PresetError("Staged site is missing " + ", ".join(missing))


def stage_site(root, site_dir):
    site = Path(site_dir)
    if site.exists():
        shutil.rmtree(site)
    site.mkdir(parents=True)
    for name in ROOT_FILES:
        shutil.copy2(root / name, site / name)
    for name in COPY_DIRS:
        shutil.copytree(root / name, site / name)
    manifest_dir = site / "manifest"
    manifest_dir.mkdir()
    shutil.copy2(root / "manifest" / "presets.json", manifest_dir / "presets.json")
    shutil.copy2(root / "manifest" / "resolved.json", manifest_dir / "resolved.json")
    firmware = root / "firmware"
    if firmware.exists():
        shutil.copytree(firmware, site / "firmware")
    require_staged(root, site)


def build(root, token):
    source_path = root / "manifest" / "presets.json"
    document = json.loads(source_path.read_text(encoding="utf-8"))
    presets = document.get("presets")
    if not isinstance(presets, list) or not presets:
        raise PresetError("manifest/presets.json has no presets")

    public_presets = []
    for preset in presets:
        releases = releases_for(preset, token)
        fields, downloads = resolve_preset(preset, releases)
        # github-release-tag stays no-release until a matching asset exists.
        # Do not download in that case, or a missing Cloakshrike tag would
        # fail the Pages build.
        if fields.get("availability") != "ready":
            downloads = []
        paths = {}
        for item in downloads:
            relative = f"firmware/{item['preset_id']}/{item['name']}"
            dest = root / relative
            digest, size = download_file(item["url"], dest, item.get("sha256"), item["name"])
            paths[(item["preset_id"], item["name"])] = relative
            print(f"saved {relative} ({size} bytes, sha256 {digest})")
        public = public_preset(preset, fields, paths)
        print(f"{preset['id']}: {public['availability']}")
        public_presets.append(public)

    resolved = {"board": document.get("board"), "presets": public_presets}
    text = json.dumps(resolved, indent=2) + "\n"
    if "browser_download_url" in text or "releases/download" in text:
        raise PresetError("resolved manifest still contains a GitHub download URL")
    out = root / "manifest" / "resolved.json"
    temporary = out.with_suffix(".json.part")
    temporary.write_text(text, encoding="utf-8")
    temporary.replace(out)
    print(f"wrote {out}")
    return resolved


def main(argv):
    parser = argparse.ArgumentParser(description="Download preset firmware into firmware/ and write manifest/resolved.json")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--site-dir", type=Path, default=None, help="Also copy the static site into this folder")
    args = parser.parse_args(argv)
    root = args.root.resolve()
    token = github_token()
    if token:
        print("Using a GitHub token for API requests.")
    else:
        print("No GitHub token found. Public API rate limits apply.")
    try:
        build(root, token)
        if args.site_dir:
            stage_site(root, args.site_dir)
            print(f"staged {args.site_dir}")
    except PresetError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
