"""Turn manifest/presets.json plus GitHub release metadata into a site manifest.

The browser page never receives a GitHub download URL. Those URLs do not
send Access-Control-Allow-Origin, and the release CDN they redirect to
does not either. jsDelivr only hosts files that live in the git tree,
and these images are release assets, so it 404s. The fetch script
downloads the assets and the page loads the copies from the same origin.
"""

import hashlib
import re

SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
REPO = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
OFFSET = re.compile(r"^0x[0-9a-fA-F]+$")
RELEASE_PAGE = re.compile(r"^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:/.*)?$")


class PresetError(Exception):
    pass


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def assert_sha256(actual, expected, label):
    if not expected:
        return actual
    if actual.lower() != expected.lower():
        raise PresetError(f"SHA256 mismatch for {label}: got {actual}, expected {expected}")
    return actual


def version_key(tag):
    body = tag[1:] if tag[:1] in ("v", "V") else tag
    parts = []
    for piece in body.split("."):
        digits = []
        for char in piece:
            if char.isdigit():
                digits.append(char)
            else:
                break
        parts.append(int("".join(digits)) if digits else 0)
    return tuple(parts)


def safe_filename(name):
    if not name or name in (".", "..") or "/" in name or "\\" in name or name.startswith("."):
        raise PresetError(f"Unsafe asset name: {name!r}")
    return name


def _require_offset(entry, preset_id):
    offset = entry.get("offset")
    if not isinstance(offset, str) or not OFFSET.match(offset):
        raise PresetError(f"{preset_id}: offset must look like 0x10000")
    return offset


def _file_stub(entry, preset_id):
    name = entry.get("name") or entry.get("asset")
    stub = {
        "offset": _require_offset(entry, preset_id),
        "name": safe_filename(name) if name else name,
    }
    if not stub["name"]:
        raise PresetError(f"{preset_id}: a file needs a name or an asset")
    if entry.get("detail"):
        stub["detail"] = entry["detail"]
    return stub


def _public_releases(releases):
    return [release for release in releases if not release.get("draft")]


def _asset_map(release):
    found = {}
    for asset in release.get("assets") or []:
        name = asset.get("name")
        url = asset.get("browser_download_url")
        if name and url:
            found[name] = url
    return found


def _pick_newest(candidates):
    best = None
    best_key = None
    for index, item in enumerate(candidates):
        key = (version_key(item[0]["tag_name"]), -index)
        if best_key is None or key > best_key:
            best_key = key
            best = item
    return best


def resolve_preset(preset, releases):
    """Return (public_fields, downloads) for one preset.

    downloads is a list of {preset_id, name, url, sha256}. public_fields
    never includes a download URL.
    """
    preset_id = preset.get("id")
    if not isinstance(preset_id, str) or not SLUG.match(preset_id):
        raise PresetError(f"Bad preset id: {preset_id!r}")
    repo = preset.get("repo")
    if not isinstance(repo, str) or not REPO.match(repo):
        raise PresetError(f"{preset_id}: repo must look like owner/name")
    release_page = preset.get("releasePage")
    if release_page is not None and (not isinstance(release_page, str) or not RELEASE_PAGE.match(release_page)):
        raise PresetError(f"{preset_id}: releasePage must be a github.com URL")

    source = preset.get("source") or {}
    kind = source.get("type")
    published = _public_releases(releases)
    base_files = [_file_stub(entry, preset_id) for entry in preset.get("files") or []]

    if kind == "no-release":
        if published:
            tags = [release.get("tag_name") or "?" for release in published]
            return _fields(
                "unmapped",
                "GitHub has a release (" + ", ".join(tags) + ") but this preset does not name the asset files, so nothing is linked.",
                base_files,
            ), []
        return _fields("no-release", "No release has been published yet.", base_files), []

    if kind == "github-release":
        tag = source.get("tag")
        if not tag:
            raise PresetError(f"{preset_id}: github-release needs a tag")
        match = next((release for release in published if release.get("tag_name") == tag), None)
        if match is None:
            if source.get("required"):
                raise PresetError(f"{preset_id}: release {tag} was not found")
            return _fields("no-release", f"Release {tag} was not found.", base_files), []
        assets = _asset_map(match)
        files = []
        downloads = []
        for entry in preset.get("files") or []:
            asset = safe_filename(entry.get("asset"))
            url = assets.get(asset)
            if not url:
                message = f"{preset_id}: release {tag} has no asset {asset}"
                if source.get("required"):
                    raise PresetError(message)
                return _fields("no-release", message, base_files), []
            item = _file_stub(entry, preset_id)
            item["name"] = asset
            files.append(item)
            downloads.append({
                "preset_id": preset_id,
                "name": asset,
                "url": url,
                "sha256": entry.get("sha256"),
            })
        if not downloads:
            raise PresetError(f"{preset_id}: github-release needs at least one file")
        note = f"Bundled from pre-release {tag}." if match.get("prerelease") or source.get("prerelease") else f"Bundled from release {tag}."
        fields = _fields("ready", note, files, tag)
        return fields, downloads

    if kind == "github-release-tag":
        pattern_text = source.get("tagPattern")
        asset_name = source.get("asset")
        if not pattern_text or not asset_name:
            raise PresetError(f"{preset_id}: github-release-tag needs tagPattern and asset")
        asset_name = safe_filename(asset_name)
        pattern = re.compile(pattern_text)
        candidates = []
        for release in published:
            tag = release.get("tag_name") or ""
            if pattern.match(tag) is None:
                continue
            assets = _asset_map(release)
            if asset_name in assets:
                candidates.append((release, assets[asset_name]))
        if not candidates:
            if published:
                tags = [release.get("tag_name") or "?" for release in published]
                note = "Releases exist (" + ", ".join(tags) + ") but none include " + asset_name + "."
                return _fields("unmapped", note, base_files), []
            return _fields("no-release", "No release has been published yet.", base_files), []
        release, url = _pick_newest(candidates)
        tag = release["tag_name"]
        files = []
        sha = None
        for entry in preset.get("files") or []:
            item = _file_stub(entry, preset_id)
            if entry.get("asset") == asset_name or item["name"] == asset_name:
                item["name"] = asset_name
                sha = entry.get("sha256")
            files.append(item)
        note = f"Bundled from pre-release {tag}." if release.get("prerelease") else f"Bundled from release {tag}."
        return _fields("ready", note, files, tag), [{
            "preset_id": preset_id,
            "name": asset_name,
            "url": url,
            "sha256": sha,
        }]

    raise PresetError(f"{preset_id}: unknown source type {kind!r}")


def _fields(availability, note, files, tag=None):
    fields = {
        "availability": availability,
        "note": note,
        "files": files,
    }
    if tag:
        fields["resolvedTag"] = tag
    return fields


def public_preset(preset, fields, paths):
    """Build the object the browser is allowed to see."""
    files = []
    for item in fields["files"]:
        file_out = {"offset": item["offset"], "name": item["name"]}
        if item.get("detail"):
            file_out["detail"] = item["detail"]
        path = paths.get((preset["id"], item["name"]))
        if path:
            file_out["path"] = path
        files.append(file_out)
    if fields["availability"] == "ready":
        missing = [item["name"] for item in files if "path" not in item]
        if missing:
            raise PresetError(f"{preset['id']}: missing bundled file for {', '.join(missing)}")
    out = {
        "id": preset["id"],
        "name": preset["name"],
        "description": preset["description"],
        "repo": preset["repo"],
        "chip": preset["chip"],
        "flashMode": preset["flashMode"],
        "flashFreq": preset["flashFreq"],
        "flashSize": preset["flashSize"],
        "availability": fields["availability"],
        "note": fields["note"],
        "files": files,
    }
    if preset.get("releasePage"):
        out["releasePage"] = preset["releasePage"]
    if fields.get("resolvedTag"):
        out["resolvedTag"] = fields["resolvedTag"]
    return out


def dump_has_download_url(document):
    """True when a served manifest still points at a GitHub release binary."""
    text = document if isinstance(document, str) else ""
    return "browser_download_url" in text or "releases/download" in text
