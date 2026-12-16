"""Exercise platform fallbacks and screenshot rendering in an isolated release directory."""

from importlib.util import module_from_spec, spec_from_file_location
from io import BytesIO
import json
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch


spec = spec_from_file_location("studio_release", Path(__file__).with_name("studio-release.py"))
release = module_from_spec(spec)
spec.loader.exec_module(release)


class StageDiskSpaceTest(unittest.TestCase):
    def test_checks_each_member_against_remaining_disk_space(self):
        archive = BytesIO()
        version, commit, platform = "0.9.0", "a" * 40, "linux-x64"
        names = release.filenames(version, platform)
        with tarfile.open(fileobj=archive, mode="w") as tar:
            for name in names:
                data = b"\x7fELF" if name.endswith(".AppImage") else b"!<arch>\n"
                member = tarfile.TarInfo(name)
                member.size = 2048
                tar.addfile(member, BytesIO(data.ljust(member.size, b"\0")))

        for space_left in (2047, 2048):
            archive.seek(0)
            with self.subTest(space_left=space_left), TemporaryDirectory() as scratch:
                root = Path(scratch)
                (root / "incoming").mkdir()
                batch = root / "incoming" / f"v{version}-{commit}"
                available = [release.STAGING_RESERVE + size for size in (4096, space_left)]
                with patch.object(release.shutil, "disk_usage",
                                  side_effect=[SimpleNamespace(free=free) for free in available]):
                    if space_left < 2048:
                        with self.assertRaisesRegex(ValueError, "Insufficient release disk space"):
                            release.stage(root, version, commit, platform, archive)
                        self.assertEqual(list(batch.iterdir()), [])
                    else:
                        release.stage(root, version, commit, platform, archive)
                        self.assertEqual({file.name for file in (batch / platform).iterdir()}, set(names))


class PublishAvailableTest(unittest.TestCase):
    def test_signed_mac_release_labels_both_mac_requirements(self):
        manifest = {
            "version": "0.26.4", "sourceCommit": "a" * 40, "partial": True,
            "assets": [
                {"platform": "macos-arm64", "name": "arm64.dmg", "label": "Apple silicon", "bytes": 2048},
                {"platform": "macos-x64", "name": "x64.dmg", "label": "Intel", "bytes": 2048},
            ],
        }
        html = release.page(manifest)
        self.assertIn("signed with Developer ID and notarized by Apple", html)
        self.assertIn("macOS 13 Ventura or later", html)
        self.assertIn("macOS 12 Monterey or later", html)
        self.assertNotIn("These development builds are unsigned", html)

    def test_current_release_displays_features_on_both_download_pages(self):
        manifest = {
            "version": "0.27.2", "sourceCommit": "a" * 40, "partial": False,
            "assets": [
                {"platform": "macos-arm64", "name": "arm64.dmg", "label": "Apple silicon", "bytes": 2048},
                {"platform": "macos-x64", "name": "x64.dmg", "label": "Intel", "bytes": 2048},
            ],
        }
        for index in (False, True):
            with self.subTest(index=index):
                html = release.page(manifest, index=index)
                self.assertIn("KaraStudio features", html)
                self.assertIn("macOS 13 Ventura or later", html)
                self.assertIn("macOS 12 Monterey or later", html)
                self.assertIn("Assign cues to singers", html)
                self.assertIn("timed lyric files", html)
        previous = release.page({**manifest, "version": "0.27.1"})
        self.assertNotIn("KaraStudio features", previous)

    def add_packages(self, root, version, commit, platforms):
        magic = {".exe": b"MZ", ".zip": b"PK\x03\x04", ".AppImage": b"\x7fELF", ".deb": b"!<arch>\n"}
        for platform in platforms:
            directory = root / "incoming" / f"v{version}-{commit}" / platform
            directory.mkdir(parents=True)
            for name in release.filenames(version, platform):
                suffix = Path(name).suffix
                data = b"x" * 1024 + b"koly" + b"\0" * 508 if suffix == ".dmg" else magic[suffix] + b"x" * 1024
                (directory / name).write_bytes(data)

    def test_partial_manifest_keeps_latest_macos_downloads(self):
        old, current = "a" * 40, "b" * 40
        with TemporaryDirectory() as scratch:
            root = Path(scratch)
            public = root / "public"
            public.mkdir()
            self.add_packages(root, "0.8.0", old, release.PLATFORMS)
            release.publish(root, "0.8.0", old)
            self.add_packages(root, "0.9.0", current, ("windows-x64", "linux-x64"))
            with self.assertRaisesRegex(ValueError, "missing required platform"):
                release.publish(root, "0.9.0", current)
            release.publish(root, "0.9.0", current, allow_partial=True)
            manifest = json.loads((public / "v0.9.0/release-manifest.json").read_text(encoding="utf-8"))
            self.assertTrue(manifest["partial"])
            self.assertEqual(len(manifest["assets"]), 4)
            aliases = (public / ".latest.map").read_text(encoding="utf-8")
            self.assertIn("tpv-karaoke-studio-macos-arm64.dmg /v0.8.0/", aliases)
            self.assertIn("tpv-karaoke-studio-linux-x64.deb /v0.9.0/", aliases)
            self.assertIn("release-manifest.json /v0.9.0/release-manifest.json", aliases)
            page = (public / "index.html").read_text(encoding="utf-8")
            self.assertIn("Version 0.9.0 is available for Windows, Linux.", page)
            self.assertIn("Latest builds for other platforms", page)
            self.assertIn("v0.8.0/tpv-karaoke-studio-0.8.0-macos-x64.dmg", page)
            self.assertIn('<h2>Windows</h2><ul class="files">', page)
            self.assertIn('<h2>Linux</h2><ul class="files">', page)
            self.assertIn('href="v0.9.0/SHA256SUMS.txt"', page)
            self.assertIn('href="v0.8.0/">Version 0.8.0', page)
            self.assertEqual(release.index_page(public), page)
            self.assertEqual((public / ".latest.map").read_text(encoding="utf-8"), aliases)

            version_page = (public / "v0.9.0/index.html").read_text(encoding="utf-8")
            self.assertIn('href="/assets/releases.css"', version_page)
            self.assertIn('src="/assets/karaoke-studio.png"', version_page)
            self.assertIn('href="tpv-karaoke-studio-0.9.0-windows-x64-setup.exe"', version_page)
            self.assertIn('href="release-manifest.json"', version_page)
            self.assertIn(f'/tree/{current}"', version_page)
            self.assertIn('href="../">Latest KaraStudio release', version_page)
            for rendered_page in (page, version_page):
                self.assertIn('<h1>KaraStudio</h1>', rendered_page)
                self.assertIn('href="https://github.com/thepropervolume/proper-karaoke-studio">KaraStudio on GitHub', rendered_page)
                self.assertIn('aria-label="The Proper Volume social accounts"', rendered_page)
                self.assertIn('aria-label="YouTube"', rendered_page)
                self.assertIn('/assets/social-icons.svg#youtube', rendered_page)
                self.assertEqual(rendered_page.count('/assets/social-icons.svg#'), 8)
            with self.assertRaisesRegex(ValueError, "already exists"):
                release.publish(root, "0.9.0", "c" * 40, allow_partial=True)

    def test_links_only_the_verified_gallery_for_that_version(self):
        commit = "d" * 40
        with TemporaryDirectory() as scratch:
            root = Path(scratch)
            public = root / "public"
            directory = public / "screenshots" / "0.9.0"
            directory.mkdir(parents=True)
            image = "screenshot-studio-editor.png"
            (directory / image).touch()
            row = {"file": image, "alt": 'Editor & "cue" preview', "width": 1440, "platform": "windows-x64"}
            manifest = {
                "schemaVersion": 1, "product": "studio", "version": "0.9.0", "sourceCommit": commit,
                "screenshots": [row],
            }
            (directory / "screenshots.json").write_text(json.dumps(manifest), encoding="utf-8")
            self.add_packages(root, "0.9.0", commit, ("windows-x64",))
            release.publish(root, "0.9.0", commit, allow_partial=True)
            for rendered in (public / "index.html", public / "v0.9.0" / "index.html"):
                html = rendered.read_text(encoding="utf-8")
                self.assertIn(f'src="/studio/screenshots/0.9.0/{image}"', html)
                self.assertIn('alt="Editor &amp; &quot;cue&quot; preview"', html)
            self.assertNotIn(image, (public / "v0.9.0" / "release-manifest.json").read_text(encoding="utf-8"))
            self.assertNotIn(image, (public / "v0.9.0" / "SHA256SUMS.txt").read_text(encoding="utf-8"))

            # A corrupt or mismatched backfill should never produce broken or unsafe links.
            for invalid in (
                {**manifest, "sourceCommit": "e" * 40},
                {**manifest, "screenshots": [{**row, "file": "../" + image}]},
                {**manifest, "screenshots": [{**row, "file": "screenshot-studio-missing.png"}]},
            ):
                (directory / "screenshots.json").write_text(json.dumps(invalid), encoding="utf-8")
                self.assertNotIn("<h2>Screenshots</h2>", release.index_page(public))

            (directory / "screenshots.json").write_text(json.dumps(manifest), encoding="utf-8")
            self.add_packages(root, "0.10.0", "e" * 40, ("windows-x64",))
            release.publish(root, "0.10.0", "e" * 40, allow_partial=True)
            self.assertNotIn("<h2>Screenshots</h2>", release.index_page(public))

    def test_backfill_updates_html_and_labels_gallery_for_a_fallback_platform(self):
        first, latest = "f" * 40, "a" * 40
        with TemporaryDirectory() as scratch:
            root = Path(scratch)
            public = root / "public"
            public.mkdir()
            self.add_packages(root, "0.9.0", first, ("windows-x64",))
            release.publish(root, "0.9.0", first, allow_partial=True)
            self.add_packages(root, "0.10.0", latest, ("macos-arm64",))
            release.publish(root, "0.10.0", latest, allow_partial=True)
            protected_paths = [public / ".latest.map", public / "v0.9.0" / "release-manifest.json",
                               public / "v0.9.0" / "SHA256SUMS.txt", public / "v0.10.0" / "index.html"]
            original = [path.read_bytes() for path in protected_paths]
            directory = public / "screenshots" / "0.9.0"
            directory.mkdir(parents=True)
            image = "screenshot-studio-editor.png"
            (directory / image).touch()
            (directory / "screenshots.json").write_text(json.dumps({
                "schemaVersion": 1, "product": "studio", "version": "0.9.0", "sourceCommit": first,
                "screenshots": [{"file": image, "alt": "Windows editor", "width": 1440, "platform": "windows-x64"}],
            }), encoding="utf-8")

            with self.assertRaisesRegex(ValueError, "does not match"):
                release.refresh_screenshot_pages(root, "0.9.0", latest)
            release.refresh_screenshot_pages(root, "0.9.0", first)
            self.assertEqual([path.read_bytes() for path in protected_paths], original)
            self.assertIn("Screenshots · Version 0.9.0", (public / "index.html").read_text(encoding="utf-8"))
            self.assertIn("<h2>Screenshots</h2>", (public / "v0.9.0" / "index.html").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
