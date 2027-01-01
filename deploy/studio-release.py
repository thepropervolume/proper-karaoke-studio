#!/usr/bin/env python3
"""Stage verified Studio builds and publish platform pairs under the release vhost."""

import argparse
import base64
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
from html import escape
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import tarfile
import tempfile
import time


PLATFORMS = {
    "windows-x64": ("windows-x64-setup.exe", "windows-x64.zip"),
    "linux-x64": ("linux-x64.AppImage", "linux-x64.deb"),
    "macos-arm64": ("macos-arm64.dmg", "macos-arm64.zip"),
    "macos-x64": ("macos-x64.dmg", "macos-x64.zip"),
}
LABELS = {
    "windows-x64-setup.exe": "Windows x64 installer",
    "windows-x64.zip": "Windows x64 portable ZIP",
    "linux-x64.AppImage": "Linux x64 AppImage",
    "linux-x64.deb": "Linux x64 Debian package",
    "macos-arm64.dmg": "macOS Apple silicon DMG",
    "macos-arm64.zip": "macOS Apple silicon ZIP",
    "macos-x64.dmg": "macOS Intel DMG",
    "macos-x64.zip": "macOS Intel ZIP",
}
PLATFORM_LABELS = {"windows-x64": "Windows", "linux-x64": "Linux", "macos-arm64": "Apple silicon Mac", "macos-x64": "Intel Mac"}
DOWNLOAD_GROUPS = (
    ("Windows", ("windows-x64",)),
    ("macOS", ("macos-arm64", "macos-x64")),
    ("Linux", ("linux-x64",)),
)
PREFIX = "tpv-karaoke-studio"
SOURCE_REPOSITORY = "https://github.com/thepropervolume/proper-karaoke-studio"
LIMIT = 450 * 1024 * 1024
RETAIN_RELEASES = 5
STAGING_RESERVE = 5 * 1024**3
ROOT = Path("/srv/tpv-studio-releases")
RETIREMENT_MARKER = "retired-downloads.json"
ORIGINAL_PAGE = "original-download-page.html.txt"


def version_key(version):
    return tuple(map(int, version.split(".")))


def filenames(version, platform):
    return {f"{PREFIX}-{version}-{suffix}": suffix for suffix in PLATFORMS[platform]}


def write_atomic(destination, value):
    data = value.encode("utf-8") if isinstance(value, str) else value
    with tempfile.NamedTemporaryFile(mode="wb", dir=destination.parent, delete=False) as handle:
        temporary = Path(handle.name)
        try:
            handle.write(data)
            handle.flush()
            os.fchmod(handle.fileno(), 0o644)
            os.fsync(handle.fileno())
            temporary.replace(destination)
        finally:
            temporary.unlink(missing_ok=True)


@contextmanager
def lock(root):
    with (root / "incoming" / ".publish.lock").open("a") as handle:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
        yield


def digest(file):
    with file.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def verify_format(file):
    with file.open("rb") as handle:
        magic = handle.read(8)
        if file.suffix == ".dmg":
            handle.seek(-512, os.SEEK_END)
            magic = handle.read(4)
    expected = {
        ".exe": b"MZ", ".zip": b"PK\x03\x04", ".AppImage": b"\x7fELF",
        ".dmg": b"koly", ".deb": b"!<arch>\n",
    }
    if not magic.startswith(expected[file.suffix]):
        raise ValueError(f"Invalid package signature for {file.name}.")


def prune_staging(root):
    incoming = root / "incoming"
    cutoff = time.time() - 7 * 24 * 3600
    for entry in incoming.iterdir():
        if entry.is_dir() and not entry.is_symlink() and entry.stat().st_mtime < cutoff:
            shutil.rmtree(entry)


def stage(root, version, commit, platform, stream):
    names = filenames(version, platform)
    batch_root = root / "incoming" / f"v{version}-{commit}"
    batch_root.mkdir(mode=0o700, exist_ok=True)
    os.utime(batch_root, None)
    with tempfile.TemporaryDirectory(dir=batch_root, prefix=".upload-") as scratch:
        pending = Path(scratch)
        seen = set()
        with tarfile.open(fileobj=stream, mode="r|") as archive:
            for member in archive:
                if (not member.isfile() or member.name not in names or member.name in seen
                        or not 1024 <= member.size <= LIMIT):
                    raise ValueError("Invalid or unexpected Studio release archive entry.")
                # The publish lock serializes batches. Recheck free space
                # before each write, including space used by prior members.
                if shutil.disk_usage(pending).free < STAGING_RESERVE + member.size:
                    raise ValueError("Insufficient release disk space.")
                source = archive.extractfile(member)
                with source, (pending / member.name).open("wb") as destination:
                    shutil.copyfileobj(source, destination, length=1024 * 1024)
                verify_format(pending / member.name)
                seen.add(member.name)
        if seen != set(names):
            raise ValueError("The Studio release archive is missing a package.")
        finished = batch_root / platform
        if finished.is_dir():
            if all(digest(finished / name) == digest(pending / name) for name in names):
                return
            # A rebuilt platform can differ before publication. Swap its complete pair.
            retired = batch_root / f".previous-{platform}"
            if retired.exists():
                shutil.rmtree(retired)
            finished.rename(retired)
            try:
                pending.rename(finished)
            except OSError:
                retired.rename(finished)
                raise
            shutil.rmtree(retired)
        else:
            pending.rename(finished)


def download_item(asset, directory="", *, release_version=None):
    href = escape(f'{directory}{asset["name"]}', quote=True)
    label = escape(asset["label"])
    metadata = (f"Version {escape(release_version)}" if release_version is not None
                else f'{asset["bytes"] / 1024**2:.1f} MiB')
    return f'<li><a href="{href}" download><strong>{label}</strong><small class="metadata">{metadata}</small></a></li>'


def release_screenshots(public, manifest):
    """Use the gallery for this release only. Installers and update feeds use their own manifest."""
    version = manifest["version"]
    directory = public / "screenshots" / version
    try:
        gallery = json.loads((directory / "screenshots.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ()
    if (not isinstance(gallery, dict) or gallery.get("schemaVersion") != 1
            or gallery.get("product") != "studio" or gallery.get("version") != version
            or gallery.get("sourceCommit") != manifest["sourceCommit"]):
        return ()
    rows = gallery.get("screenshots")
    if not isinstance(rows, list) or not 1 <= len(rows) <= 24:
        return ()
    files = set()
    for row in rows:
        if not isinstance(row, dict):
            return ()
        file = row.get("file")
        alt = row.get("alt")
        caption = row.get("caption")
        platform = row.get("platform")
        width = row.get("width")
        if (not isinstance(file, str) or len(file) > 100
                or not re.fullmatch(r"screenshot-studio-[a-z0-9]+(?:-[a-z0-9]+)*\.(?:png|jpg)", file)
                or not isinstance(alt, str) or not alt or alt.strip() != alt or len(alt) > 240
                or ("caption" in row and (not isinstance(caption, str) or not caption
                                         or caption.strip() != caption or len(caption) > 120))
                or not isinstance(platform, str) or not re.fullmatch(r"[a-z][a-z0-9-]{0,39}", platform)
                or type(width) is not int or not 320 <= width <= 4096
                or file in files or not (directory / file).is_file()):
            return ()
        files.add(file)
    return rows


def screenshot_section(version, screenshots, *, version_label=False):
    if not screenshots:
        return ""
    base = f"/studio/screenshots/{version}/"
    cards = []
    for row in screenshots:
        href = escape(base + row["file"], quote=True)
        alt = escape(row["alt"], quote=True)
        caption = escape(row.get("caption", row["alt"]))
        hidden = ' aria-hidden="true"' if caption == alt else ""
        cards.append(
            f'<div class="card"><a href="{href}"><img src="{href}" alt="{alt}" '
            f'width="{row["width"]}" loading="lazy" decoding="async"></a>'
            f'<p{hidden}>{caption}</p></div>'
        )
    title = f"Screenshots · Version {version}" if version_label else "Screenshots"
    return f'<section class="documents"><h2>{title}</h2><div class="grid documents">' + "".join(cards) + "</div></section>"


def studio_features(version):
    if version_key(version) < (0, 27, 2):
        return ""
    timing = (" Auto timing fits titles and animations to the music before and after the lyrics."
              if version_key(version) >= (1, 2, 0) else "")
    editing = (" Edit in the full-height Cue Sheet and click a line to seek the waveform and preview together."
               if version_key(version) >= (1, 3, 0) else "")
    return f"""<section class="documents" aria-labelledby="studio-features">
      <h2 id="studio-features">KaraStudio features</h2>
      <div class="grid documents">
        <div class="card"><h3>Time your lyrics</h3>
          <p>Sync supplied lyrics to a recording, review flagged cues, and edit word and syllable timings on the waveform.{editing}</p></div>
        <div class="card"><h3>Style each performance</h3>
          <p>Assign cues to singers, give each singer a color, and save the fonts, brand palette, backdrop, titles, and animations as a reusable preset.{timing}</p></div>
        <div class="card"><h3>Mix and export</h3>
          <p>Adjust stems beside the waveform. Export MP4, CD+G, timed lyric files, and reusable TPV kits from the editor or CLI.</p></div>
      </div>
    </section>"""


def page(manifest, *, index=False, versions=(), archived_versions=(), older_assets=(), screenshots=(),
         older_screenshots=(), archived=False):
    version = escape(manifest["version"])
    release_label = "Release" if version_key(manifest["version"]) >= (1, 0, 0) else "Development preview"
    if archived:
        release_label = "Archived release"
    relative = f"v{version}/" if index else ""
    source = escape(manifest["sourceCommit"], quote=True)
    assets = () if archived else manifest["assets"]
    cards = []
    for heading, platforms in DOWNLOAD_GROUPS:
        files = "".join(download_item(asset, relative) for asset in assets if asset["platform"] in platforms)
        if files:
            cards.append(f'<section class="card"><h2>{heading}</h2><ul class="files">{files}</ul></section>')
    current_downloads = "\n    ".join(cards)
    history = "".join(f'<li><a href="v{escape(entry)}/">Version {escape(entry)}</a></li>'
                      for entry in versions if entry != manifest["version"])
    archive_history = "".join(f'<li><a href="v{escape(entry)}/">{escape(entry)} — archived information</a></li>'
                              for entry in archived_versions)
    available = {asset["platform"] for asset in assets}
    platform_names = ", ".join(name for platform, name in PLATFORM_LABELS.items() if platform in available)
    partial = f" Version {version} is available for {platform_names}." if manifest["partial"] else ""
    mac_notes = ""
    if manifest["version"] in {"0.26.4", "0.27.2", "1.0.0", "1.1.0", "1.2.0", "1.3.0"} and {"macos-arm64", "macos-x64"} & available:
        requirements = []
        if "macos-arm64" in available:
            requirements.append("Apple silicon requires macOS 13 Ventura or later.")
        if "macos-x64" in available:
            intel = "The Intel compatibility build supports macOS 12 Monterey or later."
            if manifest["version"] in {"0.26.4", "1.0.0", "1.1.0", "1.2.0", "1.3.0"}:
                intel += (' Its <a href="https://releases.electronjs.org/schedule">Electron 43 support</a> '
                          "is scheduled to end January 5, 2027.")
            requirements.append(intel)
        mac_notes = "The macOS builds are signed with Developer ID and notarized by Apple. " + " ".join(requirements)
    elif version_key(manifest["version"]) <= (0, 26, 3):
        mac_notes = "These development builds are unsigned."
    notice = f'<p class="notice">{mac_notes}{partial}</p>' if mac_notes or partial else ""
    archive_links = ""
    if archived:
        notice = '<p class="notice">This archived release retains historical metadata and source links. Its installer downloads have been retired. <a href="../">Get the current KaraStudio downloads.</a></p>'
        archive_links = (
            f'<li><a href="{ORIGINAL_PAGE}"><strong>Original download page (text)</strong></a></li>'
            f'<li><a href="{RETIREMENT_MARKER}"><strong>Download retirement record</strong></a></li>'
        )
    older = "".join(
        download_item(asset, f"v{release}/", release_version=release)
        for release, asset in older_assets
    )
    galleries = screenshot_section(version, screenshots, version_label=bool(older_screenshots))
    galleries += "".join(screenshot_section(escape(earlier), images, version_label=True)
                         for earlier, images in older_screenshots)
    footer = ('<a href="/booth/">Karaoke Booth downloads</a>' if index else '<a href="../">Latest KaraStudio release</a>')
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>KaraStudio {version} {"Release History" if archived else "Downloads"} · The Proper Volume</title>
  <meta name="description" content="{"Archived KaraStudio release information, including source code and historical checksums." if archived else "Download KaraStudio for Windows, macOS, and Linux. Create karaoke videos with timed lyrics, customizable singer colors, and reusable appearance presets."}">
  <link rel="icon" type="image/png" href="/assets/karaoke-studio.png">
  <link rel="stylesheet" href="/assets/releases.css">
</head>
<body>
  <a class="skip-link" href="#main">Skip to downloads</a>
  <header class="site-header">
    <div class="shell topbar">
      <a class="brand" href="https://thepropervolume.com/">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="/assets/tpv-wordmark-night.svg">
          <img src="/assets/tpv-wordmark-day.svg" alt="The Proper Volume" width="144" height="48">
        </picture>
      </a>
      <a href="/">All downloads</a>
    </div>
  </header>
  <main id="main" class="shell">
    <section class="hero release-hero">
      <div class="hero-copy">
        <p class="eyebrow">Version {version} · {release_label}</p>
        <h1>KaraStudio</h1>
        <p class="lede">Turn audio and timed lyrics into karaoke videos, lyric files, and reusable TPV kits.</p>
      </div>
      <img class="product-icon" src="/assets/karaoke-studio.png" alt="" width="96" height="96">
    </section>
    {notice}
    {f'<div class="grid">{current_downloads}</div>' if current_downloads else ''}
    {studio_features(manifest["version"]) if not archived else ''}
    {galleries if not archived else ''}
    <section class="card verification">
      <h2>{"Release information" if archived else "Verify this release"}</h2>
      <ul class="files">
        <li><a href="{relative}SHA256SUMS.txt" download><strong>{"Original SHA-256 checksums" if archived else "SHA-256 checksums"}</strong></a></li>
        <li><a href="{relative}release-manifest.json"><strong>Release manifest</strong></a></li>
        <li><a href="{SOURCE_REPOSITORY}/tree/{source}"><strong>Corresponding source code</strong></a></li>
        {archive_links}
      </ul>
    </section>
    {galleries if archived else ''}
    {f'<section class="card platform-fallback"><h2>Latest builds for other platforms</h2><ul class="files">{older}</ul></section>' if older else ''}
    {f'<section class="card history"><h2>Earlier releases</h2><ul>{history}</ul></section>' if history else ''}
    {f'<section class="card history"><h2>Archived release information</h2><ul>{archive_history}</ul></section>' if archive_history else ''}
    <nav class="release-footer" aria-label="KaraStudio download links">
      {footer}
      <a href="{SOURCE_REPOSITORY}">KaraStudio on GitHub</a>
    </nav>
  </main>
  <footer class="shell site-footer">
    <nav class="social-nav" aria-label="The Proper Volume social accounts">
      <a href="https://instagram.com/thepropervolume" target="_blank" rel="noopener noreferrer" aria-label="Instagram"><svg aria-hidden="true"><use href="/assets/social-icons.svg#instagram"></use></svg></a>
      <a href="https://www.linkedin.com/company/thepropervolume/" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn"><svg aria-hidden="true"><use href="/assets/social-icons.svg#linkedin"></use></svg></a>
      <a href="https://karaokenerds.com/Brand/TheProperVolume/Date" target="_blank" rel="noopener noreferrer" aria-label="Karaoke Nerds"><svg aria-hidden="true"><use href="/assets/social-icons.svg#karaokenerds"></use></svg></a>
      <a href="https://twitch.tv/thepropervolume" target="_blank" rel="noopener noreferrer" aria-label="Twitch"><svg aria-hidden="true"><use href="/assets/social-icons.svg#twitch"></use></svg></a>
      <a href="https://youtube.com/@thepropervolume" target="_blank" rel="noopener noreferrer" aria-label="YouTube"><svg aria-hidden="true"><use href="/assets/social-icons.svg#youtube"></use></svg></a>
      <a href="https://open.spotify.com/artist/5QMHcgrYZEPcbHx75cF2my" target="_blank" rel="noopener noreferrer" aria-label="Spotify"><svg aria-hidden="true"><use href="/assets/social-icons.svg#spotify"></use></svg></a>
      <a href="https://www.facebook.com/thepropervolume" target="_blank" rel="noopener noreferrer" aria-label="Facebook"><svg aria-hidden="true"><use href="/assets/social-icons.svg#facebook"></use></svg></a>
      <a href="https://github.com/thepropervolume" target="_blank" rel="noopener noreferrer" aria-label="GitHub"><svg aria-hidden="true"><use href="/assets/social-icons.svg#github"></use></svg></a>
    </nav>
  </footer>
</body>
</html>
"""


def release_versions(public):
    return sorted(
        (entry.name[1:] for entry in public.glob("v*") if re.fullmatch(r"v\d+\.\d+\.\d+", entry.name)
         and not entry.is_symlink() and (entry / "release-manifest.json").is_file()),
        key=version_key, reverse=True,
    )


def read_manifest(public, version):
    file = public / f"v{version}" / "release-manifest.json"
    if file.is_symlink() or not file.is_file():
        raise ValueError("Expected a regular Studio release manifest.")
    manifest = json.loads(file.read_text(encoding="utf-8"))
    if (manifest["version"] != version or not re.fullmatch(r"[a-f0-9]{40}", manifest["sourceCommit"])
            or not isinstance(manifest["assets"], list)):
        raise ValueError("Studio release manifest identity is invalid.")
    return manifest


def is_retired(public, version):
    return (public / f"v{version}" / RETIREMENT_MARKER).exists()


def package_present(path, asset):
    try:
        info = path.lstat()
        return stat.S_ISREG(info.st_mode) and info.st_size == asset["bytes"]
    except FileNotFoundError:
        return False


def available_manifest(public, version):
    if is_retired(public, version):
        return None
    manifest = read_manifest(public, version)
    directory = public / f"v{version}"
    manifest["assets"] = [asset for asset in manifest["assets"] if
                          asset["platform"] in PLATFORMS and
                          asset["name"] in filenames(version, asset["platform"]) and
                          package_present(directory / asset["name"], asset)]
    if not manifest["assets"]:
        return None
    manifest["partial"] = len(manifest["assets"]) < sum(map(len, PLATFORMS.values()))
    return manifest


def release_overview(public):
    active = {}
    for version in release_versions(public):
        try:
            manifest = available_manifest(public, version)
            if manifest is not None:
                active[version] = manifest
        except (OSError, ValueError, KeyError, TypeError) as error:
            print(f"Could not list Studio {version}: {error}", file=sys.stderr)
    versions = list(active)
    if not versions:
        raise ValueError("No downloadable Studio releases are available.")
    latest = versions[0]
    manifest = active[latest]
    available = {asset["alias"] for asset in manifest["assets"]}
    older_assets = []
    # Each missing platform can use its most recent release. Keep the latest
    # manifest and checksum file tied to just the latest version.
    if manifest["partial"]:
        for earlier in versions[1:]:
            history = active[earlier]
            for asset in history["assets"]:
                if asset["alias"] not in available:
                    available.add(asset["alias"])
                    older_assets.append((earlier, asset))
    return manifest, versions, older_assets


def index_page(public):
    """Render the Studio landing page without updating packages or aliases."""
    manifest, versions, older_assets = release_overview(public)
    return render_index(public, manifest, versions, older_assets)


def render_index(public, manifest, versions, older_assets):
    older_screenshots = []
    for version in dict.fromkeys(earlier for earlier, _ in older_assets):
        path = public / f"v{version}" / "release-manifest.json"
        earlier = json.loads(path.read_text(encoding="utf-8"))
        platforms = {asset["platform"] for release, asset in older_assets if release == version}
        images = [row for row in release_screenshots(public, earlier) if row["platform"] in platforms]
        if images:
            older_screenshots.append((version, images))
    archived_versions = [version for version in release_versions(public) if is_retired(public, version)]
    return page(manifest, index=True, versions=versions, archived_versions=archived_versions, older_assets=older_assets,
                screenshots=release_screenshots(public, manifest), older_screenshots=older_screenshots)


def alias_versions(public):
    mapping = public / ".latest.map"
    if not mapping.exists():
        return set()
    versions = set()
    for line in mapping.read_text(encoding="utf-8").splitlines():
        match = re.fullmatch(r"\S+ /v(\d+\.\d+\.\d+)/[^/\s]+", line)
        if not match:
            raise ValueError("The existing latest-download map is invalid.")
        versions.add(match[1])
    return versions


def feed_versions(root):
    # The signed feeds are written by a separate, privileged publisher. Retain
    # their versions even when new aliases switch to a different release.
    directory = root.parent / "tpv-desktop-updates" / "studio"
    if not directory.is_dir():
        if root == ROOT:
            raise ValueError("The signed update feed directory is unavailable.")
        return set()
    versions = set()
    for file in directory.iterdir():
        if file.suffix != ".json":
            continue
        envelope = json.loads(file.read_text(encoding="utf-8"))
        encoded = envelope["payload"]
        payload = json.loads(base64.b64decode(encoded + "=" * (-len(encoded) % 4), altchars=b"-_", validate=True))
        version = payload["version"]
        if payload["product"] != "studio" or not re.fullmatch(r"\d+\.\d+\.\d+", version):
            raise ValueError("Invalid Studio signed update feed.")
        names = {name for platform in PLATFORMS for name in filenames(version, platform)}
        if not payload["artifacts"] or any(item["file"] not in names for item in payload["artifacts"]):
            raise ValueError("Invalid artifact in Studio signed update feed.")
        versions.add(version)
    return versions


def retirement_files(directory, version, manifest):
    # Only regular installer leaves declared for this exact version can be
    # removed. Preserve all other files, including manifests and galleries.
    if directory.is_symlink() or manifest["version"] != version:
        raise ValueError("Invalid retirement directory or manifest.")
    seen = set()
    packages = []
    for asset in manifest["assets"]:
        name, platform = asset["name"], asset["platform"]
        if (platform not in PLATFORMS or name not in filenames(version, platform) or name in seen):
            raise ValueError("Unexpected Studio package in retirement manifest.")
        seen.add(name)
        file = directory / name
        try:
            info = file.lstat()
        except FileNotFoundError:
            continue
        if (not stat.S_ISREG(info.st_mode) or info.st_size != asset["bytes"]
                or digest(file) != asset["sha256"]):
            raise ValueError("An unexpected file occupies a Studio package path.")
        packages.append(file)
    expected = {name for asset in manifest["assets"] for name in filenames(version, asset["platform"])}
    if not expected or seen != expected:
        raise ValueError("The retirement manifest does not contain complete platform pairs.")
    return packages


def retire_version(public, version, retained):
    directory = public / f"v{version}"
    manifest = read_manifest(public, version)
    marker, original = directory / RETIREMENT_MARKER, directory / ORIGINAL_PAGE
    packages = retirement_files(directory, version, manifest)
    if marker.is_file() and not packages:
        return
    index = directory / "index.html"
    if (any(file.is_symlink() or (file.exists() and not file.is_file())
            for file in (marker, original, index))):
        raise ValueError("Unexpected link in the Studio retirement record.")
    if not original.exists():
        if marker.exists():
            raise ValueError("The original Studio download page is missing.")
        write_atomic(original, index.read_bytes())
    if marker.exists():
        if json.loads(marker.read_text(encoding="utf-8"))["version"] != version:
            raise ValueError("The Studio retirement record names a different version.")
    else:
        write_atomic(marker, json.dumps({
            "version": version,
            "retiredAt": datetime.now(timezone.utc).isoformat(),
            "retainedDownloadVersions": sorted(retained, key=version_key, reverse=True),
            "originalManifestUnchanged": True,
        }, indent=2) + "\n")
    write_atomic(index, page(manifest, archived=True, screenshots=release_screenshots(public, manifest)))
    for package in packages:
        package.unlink()


def prune_releases(root, versions, protected, older_assets):
    public = root / "public"
    retained = set(versions[:RETAIN_RELEASES]) | protected | {version for version, _ in older_assets}
    for version in release_versions(public):
        if version not in retained:
            try:
                retire_version(public, version, retained)
            except (OSError, ValueError, KeyError, TypeError) as error:
                # A failed retirement must not prevent the new release from
                # being available. Retry on the next publication.
                print(f"Deferred retirement of Studio {version}: {error}", file=sys.stderr)


def refresh_screenshot_pages(root, version, commit):
    """Update only the version's HTML and the download landing page."""
    public = root / "public"
    directory = public / f"v{version}"
    manifest = json.loads((directory / "release-manifest.json").read_text(encoding="utf-8"))
    if manifest["version"] != version or manifest["sourceCommit"] != commit:
        raise ValueError("Screenshot gallery does not match the published Studio release.")
    version_html = page(available_manifest(public, version) or manifest, archived=is_retired(public, version),
                        screenshots=release_screenshots(public, manifest))
    index_html = index_page(public)
    write_atomic(directory / "index.html", version_html)
    write_atomic(public / "index.html", index_html)


def publish(root, version, commit, allow_partial=False):
    public = root / "public"
    destination = public / f"v{version}"
    if destination.exists():
        existing = json.loads((destination / "release-manifest.json").read_text(encoding="utf-8"))
        if (existing["sourceCommit"] != commit or (existing["partial"] and not allow_partial)):
            raise ValueError("That version already exists. Increment the version before publishing different packages.")
    else:
        batch_root = root / "incoming" / f"v{version}-{commit}"
        complete = [platform for platform in PLATFORMS if (batch_root / platform).is_dir()]
        if complete != list(PLATFORMS) and not (allow_partial and complete):
            raise ValueError("The Studio release is missing required platform batches.")
        with tempfile.TemporaryDirectory(dir=root / "incoming", prefix=".publication-") as scratch:
            pending = Path(scratch)
            pending.chmod(0o755)
            assets = []
            for platform in complete:
                for name, suffix in filenames(version, platform).items():
                    source = batch_root / platform / name
                    verify_format(source)
                    output = pending / name
                    os.link(source, output)
                    output.chmod(0o644)
                    assets.append({
                        "name": name, "platform": platform, "label": LABELS[suffix],
                        "bytes": output.stat().st_size, "sha256": digest(output),
                        "alias": f"{PREFIX}-{suffix}",
                    })
            manifest = {
                "version": version, "sourceCommit": commit, "partial": len(complete) != len(PLATFORMS),
                "publishedAt": datetime.now(timezone.utc).isoformat(), "assets": assets,
            }
            write_atomic(pending / "release-manifest.json", json.dumps(manifest, indent=2) + "\n")
            write_atomic(pending / "SHA256SUMS.txt", "".join(f'{asset["sha256"]}  {asset["name"]}\n' for asset in assets))
            write_atomic(pending / "index.html", page(manifest, screenshots=release_screenshots(public, manifest)))
            pending.rename(destination)
    manifest, versions, older_assets = release_overview(public)
    latest = manifest["version"]
    try:
        protected = alias_versions(public) | feed_versions(root)
    except (OSError, ValueError, KeyError, TypeError) as error:
        protected = None
        print(f"Deferred Studio download retention: {error}", file=sys.stderr)
    aliases = {asset["alias"]: f'/v{latest}/{asset["name"]}' for asset in manifest["assets"]}
    aliases.update({asset["alias"]: f'/v{earlier}/{asset["name"]}' for earlier, asset in older_assets})
    aliases.update({name: f"/v{latest}/{name}" for name in ("SHA256SUMS.txt", "release-manifest.json")})
    write_atomic(public / ".latest.map", "".join(f"{name} {file}\n" for name, file in aliases.items()))
    if protected is not None:
        try:
            protected.update(feed_versions(root))
        except (OSError, ValueError, KeyError, TypeError) as error:
            protected = None
            print(f"Deferred Studio download retention: {error}", file=sys.stderr)
    if protected is not None:
        prune_releases(root, versions, protected, older_assets)
    write_atomic(public / "index.html", index_page(public))
    shutil.rmtree(root / "incoming" / f"v{version}-{commit}", ignore_errors=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--allow-partial", action="store_true")
    parser.add_argument("command", nargs="*")
    args = parser.parse_args()
    requested = os.environ.get("SSH_ORIGINAL_COMMAND")
    if requested is not None:
        if args.command or args.allow_partial or args.root != ROOT:
            raise ValueError("Unexpected arguments on restricted publisher.")
        command = requested.split()
    else:
        command = args.command
    if len(command) not in (3, 4, 5):
        raise ValueError("Use stage VERSION COMMIT PLATFORM, publish VERSION COMMIT, publish-available VERSION COMMIT, "
                         "or gallery-upload/gallery-publish VERSION COMMIT RUN_ID ATTEMPT.")
    action, version, commit = command[:3]
    if not re.fullmatch(r"(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}", version) or not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Invalid Studio version or source commit.")
    if action in ("gallery-upload", "gallery-publish"):
        if (len(command) != 5 or not re.fullmatch(r"[1-9][0-9]{0,19}", command[3])
                or not re.fullmatch(r"[1-9][0-9]{0,5}", command[4])):
            raise ValueError("Expected a numeric gallery run ID and attempt.")
        # Package publication keeps working even when the optional gallery tools are absent.
        from gallery import promote_gallery, stage_gallery

        session = f"{command[3]}.{command[4]}.v{version}.{commit}"
        with lock(args.root):
            if action == "gallery-upload":
                receipt = stage_gallery(args.root, "studio", version, commit, session, sys.stdin.buffer)
            else:
                receipt = promote_gallery(args.root, "studio", version, commit, session)
                refresh_screenshot_pages(args.root, version, commit)
        print(json.dumps(receipt, default=str))
        return

    with lock(args.root):
        prune_staging(args.root)
        if action == "stage" and len(command) == 4 and command[3] in PLATFORMS:
            stage(args.root, version, commit, command[3], sys.stdin.buffer)
        elif action in ("publish", "publish-available") and len(command) == 3:
            publish(args.root, version, commit, args.allow_partial or action == "publish-available")
        else:
            raise ValueError("Unsupported Studio release command.")
    print(f"{action} accepted for Studio {version}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, tarfile.TarError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
