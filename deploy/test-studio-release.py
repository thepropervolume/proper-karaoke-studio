"""Exercise platform fallbacks, retention, and screenshot rendering in an isolated release directory."""

import base64
from contextlib import redirect_stderr
from importlib.util import module_from_spec, spec_from_file_location
from io import BytesIO, StringIO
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
        stable = release.page({**manifest, "version": "1.0.0", "partial": False})
        self.assertIn("Version 1.0.0 · Release", stable)
        self.assertIn("signed with Developer ID and notarized by Apple", stable)
        self.assertIn("macOS 12 Monterey or later", stable)
        timing = release.page({**manifest, "version": "1.2.0", "partial": False})
        self.assertIn("Auto timing fits titles", timing)
        self.assertIn("signed with Developer ID and notarized by Apple", timing)
        self.assertNotIn("Auto timing fits titles", stable)
        current = release.page({**manifest, "version": "1.3.0", "partial": False})
        self.assertIn("full-height Cue Sheet", current)
        self.assertIn("signed with Developer ID and notarized by Apple", current)
        self.assertNotIn("full-height Cue Sheet", timing)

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

    def publish_versions(self, root, versions, platforms=release.PLATFORMS):
        commit = "a" * 40
        for version in versions:
            self.add_packages(root, version, commit, platforms)
            release.publish(root, version, commit, allow_partial=set(platforms) != set(release.PLATFORMS))

    def add_gallery(self, public, version):
        directory = public / "screenshots" / version
        directory.mkdir(parents=True, exist_ok=True)
        image = "screenshot-studio-editor.png"
        (directory / image).write_bytes(b"test-gallery-image")
        manifest = {
            "schemaVersion": 1, "product": "studio", "version": version,
            "sourceCommit": "a" * 40,
            "screenshots": [{"file": image, "alt": "Studio workspace", "width": 1440, "platform": "windows-x64"}],
        }
        (directory / "screenshots.json").write_text(json.dumps(manifest), encoding="utf-8")
        return directory, image

    def package_paths(self, public, version):
        directory = public / f"v{version}"
        manifest = json.loads((directory / "release-manifest.json").read_text(encoding="utf-8"))
        return [directory / asset["name"] for asset in manifest["assets"]]

    def test_retention_keeps_five_newest_sets_and_preserves_historical_metadata(self):
        with TemporaryDirectory() as scratch:
            root = Path(scratch) / "publisher"
            public = root / "public"
            public.mkdir(parents=True)
            first = "0.9.9"
            newer = ("0.9.10", "0.9.11", "0.10.0", "0.10.1", "0.10.2", "0.10.3")
            gallery, image = self.add_gallery(public, first)
            self.publish_versions(root, (first,))
            oldest = public / f"v{first}"
            saved = {name: (oldest / name).read_bytes() for name in ("index.html", "release-manifest.json", "SHA256SUMS.txt")}
            packages = self.package_paths(public, first)
            (oldest / "documentation.zip").write_bytes(b"unrelated release attachment")
            future_batch = root / "incoming" / ("v0.99.0-" + "b" * 40)
            future_batch.mkdir()
            (future_batch / "fixture.txt").write_bytes(b"unrelated in-progress incoming batch")
            self.publish_versions(root, newer)

            for version in newer[-5:]:
                self.assertTrue(all(path.is_file() for path in self.package_paths(public, version)), version)
                self.assertFalse((public / f"v{version}" / "retired-downloads.json").exists(), version)
            for version in (first, newer[0]):
                with self.subTest(version=version):
                    self.assertFalse(any(path.exists() for path in self.package_paths(public, version)))
                    self.assertTrue((public / f"v{version}" / "retired-downloads.json").is_file())

            marker = json.loads((oldest / "retired-downloads.json").read_text(encoding="utf-8"))
            self.assertEqual(marker["version"], first)
            self.assertTrue(marker["originalManifestUnchanged"])
            self.assertEqual((oldest / "original-download-page.html.txt").read_bytes(), saved["index.html"])
            for name in ("release-manifest.json", "SHA256SUMS.txt"):
                self.assertEqual((oldest / name).read_bytes(), saved[name])
            self.assertEqual((oldest / "documentation.zip").read_bytes(), b"unrelated release attachment")
            self.assertEqual((future_batch / "fixture.txt").read_bytes(), b"unrelated in-progress incoming batch")
            self.assertEqual((gallery / image).read_bytes(), b"test-gallery-image")

            landing = (public / "index.html").read_text(encoding="utf-8")
            self.assertIn("Archived release information", landing)
            self.assertIn(f'href="v{first}/">{first} — archived information', landing)
            self.assertIn(f'href="v{newer[-2]}/">Version {newer[-2]}', landing)
            archived_page = (oldest / "index.html").read_text(encoding="utf-8")
            for package in packages:
                self.assertNotIn(f'href="{package.name}"', archived_page)
                self.assertNotIn(f'href="v{first}/{package.name}"', landing)
            self.assertIn('href="original-download-page.html.txt"', archived_page)
            self.assertIn('href="retired-downloads.json"', archived_page)
            self.assertIn('href="SHA256SUMS.txt"', archived_page)
            self.assertIn('href="release-manifest.json"', archived_page)
            self.assertIn('alt="Studio workspace"', archived_page)
            self.assertIn(f'release-manifest.json /v{newer[-1]}/release-manifest.json',
                          (public / ".latest.map").read_text(encoding="utf-8"))

            # Older versions remain metadata-only after a repeated publication
            # or a gallery backfill, even if the backfill occurs much later.
            marker_bytes = (oldest / "retired-downloads.json").read_bytes()
            release.publish(root, first, "a" * 40)
            release.refresh_screenshot_pages(root, first, "a" * 40)
            self.assertEqual((oldest / "retired-downloads.json").read_bytes(), marker_bytes)
            self.assertEqual((oldest / "original-download-page.html.txt").read_bytes(), saved["index.html"])
            self.assertFalse(any(path.exists() for path in packages))
            archived_page = (oldest / "index.html").read_text(encoding="utf-8")
            for package in packages:
                self.assertNotIn(f'href="{package.name}"', archived_page)
            self.assertIn('alt="Studio workspace"', archived_page)
            self.assertEqual(release.index_page(public), (public / "index.html").read_text(encoding="utf-8"))

    def set_mac_feed(self, root, version):
        directory = root.parent / "tpv-desktop-updates" / "studio"
        directory.mkdir(parents=True, exist_ok=True)
        release_manifest = json.loads((root / "public" / f"v{version}" / "release-manifest.json").read_text(encoding="utf-8"))
        payload = {
            "format": 1, "product": "studio", "version": version,
            "artifacts": [
                {"platform": "darwin", "arch": "arm64", "kind": Path(asset["name"]).suffix[1:],
                 "file": asset["name"], "bytes": asset["bytes"], "sha256": asset["sha256"]}
                for asset in release_manifest["assets"] if asset["platform"] == "macos-arm64"
            ],
        }
        # The separate signer owns these feed files. The release publisher
        # reads their payloads to conservatively preserve active downloads.
        encoded = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
        envelope = {"payload": encoded, "signature": base64.urlsafe_b64encode(bytes(64)).decode().rstrip("=")}
        (directory / "darwin-arm64.json").write_text(json.dumps(envelope), encoding="utf-8")

    def test_old_platform_fallback_and_signed_feed_survive_until_targets_move(self):
        for signed_feed in (True, False):
            with self.subTest(signed_feed=signed_feed), TemporaryDirectory() as scratch:
                root = Path(scratch) / "publisher"
                public = root / "public"
                public.mkdir(parents=True)
                first = "0.1.0"
                self.publish_versions(root, (first,))
                if signed_feed:
                    self.set_mac_feed(root, first)
                packages = self.package_paths(public, first)
                partial = tuple(f"0.{minor}.0" for minor in range(2, 8))
                self.publish_versions(root, partial, ("windows-x64",))
                self.assertTrue(all(path.is_file() for path in packages))
                aliases = (public / ".latest.map").read_text(encoding="utf-8")
                self.assertIn(f"tpv-karaoke-studio-macos-arm64.dmg /v{first}/", aliases)
                self.assertIn(f"tpv-karaoke-studio-linux-x64.deb /v{first}/", aliases)
                self.assertIn(f"tpv-karaoke-studio-windows-x64-setup.exe /v{partial[-1]}/", aliases)
                self.assertIn("Latest builds for other platforms", (public / "index.html").read_text(encoding="utf-8"))

                latest = "0.8.0"
                self.publish_versions(root, (latest,))
                # Even before the signer catches up, the outgoing aliases'
                # package targets survive the publication that replaces them.
                self.assertTrue(all(path.is_file() for path in packages))
                aliases = (public / ".latest.map").read_text(encoding="utf-8")
                self.assertNotIn(f"/v{first}/", aliases)
                release.publish(root, latest, "a" * 40)
                if signed_feed:
                    # The old aliases disappeared, but the existing signed
                    # feed still names a package from the oldest version.
                    self.assertTrue(all(path.is_file() for path in packages))
                    self.assertFalse((public / f"v{first}" / "retired-downloads.json").exists())
                    self.set_mac_feed(root, latest)
                    release.publish(root, latest, "a" * 40)

                self.assertFalse(any(path.exists() for path in packages))
                self.assertTrue((public / f"v{first}" / "retired-downloads.json").is_file())
                self.assertIn("Archived release information", (public / "index.html").read_text(encoding="utf-8"))
                self.assertTrue(all(path.is_file() for path in self.package_paths(public, latest)))

    def test_unreadable_signed_feed_defers_retention_until_valid(self):
        with TemporaryDirectory() as scratch:
            root = Path(scratch) / "publisher"
            public = root / "public"
            public.mkdir(parents=True)
            self.publish_versions(root, tuple(f"0.{minor}.0" for minor in range(1, 6)))
            packages = self.package_paths(public, "0.1.0")
            self.set_mac_feed(root, "0.5.0")
            feed = root.parent / "tpv-desktop-updates" / "studio" / "darwin-arm64.json"
            feed.write_text('{"payload": "invalid"}', encoding="utf-8")
            with redirect_stderr(StringIO()) as messages:
                self.publish_versions(root, ("0.6.0",))
            self.assertIn("Deferred Studio download retention", messages.getvalue())
            self.assertTrue(all(path.is_file() for path in packages))
            self.assertTrue(all(path.is_file() for path in self.package_paths(public, "0.6.0")))
            self.assertIn("release-manifest.json /v0.6.0/release-manifest.json",
                          (public / ".latest.map").read_text(encoding="utf-8"))

            self.set_mac_feed(root, "0.6.0")
            release.publish(root, "0.6.0", "a" * 40)
            self.assertFalse(any(path.exists() for path in packages))

    def test_unlistable_feed_directory_defers_retirement(self):
        with TemporaryDirectory() as scratch:
            root = Path(scratch) / "publisher"
            public = root / "public"
            public.mkdir(parents=True)
            self.publish_versions(root, tuple(f"0.{minor}.0" for minor in range(1, 6)))
            self.set_mac_feed(root, "0.1.0")
            packages = self.package_paths(public, "0.1.0")
            feed_directory = root.parent / "tpv-desktop-updates" / "studio"
            iterdir = Path.iterdir

            def unreadable(path):
                if path == feed_directory:
                    raise PermissionError("cannot list signed feed directory")
                return iterdir(path)

            with patch.object(Path, "iterdir", unreadable), redirect_stderr(StringIO()) as messages:
                self.publish_versions(root, ("0.6.0",))
            self.assertIn("Deferred Studio download retention", messages.getvalue())
            self.assertTrue(all(path.is_file() for path in packages))
            self.assertTrue(all(path.is_file() for path in self.package_paths(public, "0.6.0")))

    def test_invalid_historical_manifest_does_not_block_full_publication(self):
        with TemporaryDirectory() as scratch:
            root = Path(scratch) / "publisher"
            public = root / "public"
            public.mkdir(parents=True)
            self.publish_versions(root, ("0.1.0", "0.2.0"))
            packages = self.package_paths(public, "0.1.0")
            manifest = public / "v0.1.0" / "release-manifest.json"
            manifest.write_text("invalid JSON", encoding="utf-8")
            with redirect_stderr(StringIO()) as messages:
                self.publish_versions(root, tuple(f"0.{minor}.0" for minor in range(3, 8)))
            self.assertIn("Could not list Studio 0.1.0", messages.getvalue())
            self.assertIn("Deferred retirement of Studio 0.1.0", messages.getvalue())
            self.assertTrue(all(path.is_file() for path in packages))
            self.assertEqual(manifest.read_text(encoding="utf-8"), "invalid JSON")
            self.assertIn("/v0.7.0/", (public / ".latest.map").read_text(encoding="utf-8"))

    def test_retention_defers_symlinks_and_tampered_installers(self):
        with TemporaryDirectory() as scratch:
            root = Path(scratch) / "publisher"
            public = root / "public"
            public.mkdir(parents=True)
            oldest = "0.1.0"
            versions = tuple(f"0.{minor}.0" for minor in range(2, 7))
            self.publish_versions(root, (oldest, versions[0]))
            first_packages = self.package_paths(public, oldest)
            second_packages = self.package_paths(public, versions[0])
            external = root / "outside.bin"
            data = first_packages[0].read_bytes()
            external.write_bytes(data)
            first_packages[0].unlink()
            first_packages[0].symlink_to(external)
            safe_data = second_packages[0].read_bytes()
            second_packages[0].write_bytes(safe_data[:-1] + b"y")
            self.assertEqual(second_packages[0].stat().st_size, len(safe_data))
            messages = StringIO()
            with redirect_stderr(messages):
                self.publish_versions(root, versions[1:] + ("0.7.0",))
            self.assertIn(f"Deferred retirement of Studio {oldest}", messages.getvalue())
            self.assertIn(f"Deferred retirement of Studio {versions[0]}", messages.getvalue())
            self.assertTrue(first_packages[0].is_symlink())
            self.assertEqual(external.read_bytes(), data)
            self.assertTrue(all(path.exists() for path in first_packages + second_packages))
            self.assertFalse((public / f"v{oldest}" / "retired-downloads.json").exists())
            self.assertFalse((public / f"v{versions[0]}" / "retired-downloads.json").exists())
            # The new publication succeeds even if an older release fails its
            # retirement checks.
            self.assertTrue(all(path.is_file() for path in self.package_paths(public, "0.7.0")))

    def test_retention_resumes_after_interrupted_installer_removal(self):
        with TemporaryDirectory() as scratch:
            root = Path(scratch) / "publisher"
            public = root / "public"
            public.mkdir(parents=True)
            first = "0.1.0"
            self.publish_versions(root, tuple(f"0.{minor}.0" for minor in range(1, 6)))
            packages = self.package_paths(public, first)
            original_page = (public / f"v{first}" / "index.html").read_bytes()
            unlink = Path.unlink

            def interrupt_retirement(path, *args, **kwargs):
                if path == packages[1]:
                    raise OSError("simulated interrupted retirement")
                return unlink(path, *args, **kwargs)

            with patch.object(Path, "unlink", interrupt_retirement), redirect_stderr(StringIO()) as messages:
                self.publish_versions(root, ("0.6.0",))
            self.assertIn("simulated interrupted retirement", messages.getvalue())
            self.assertFalse(packages[0].exists())
            self.assertTrue(packages[1].is_file())
            directory = public / f"v{first}"
            marker = (directory / "retired-downloads.json").read_bytes()
            self.assertEqual((directory / "original-download-page.html.txt").read_bytes(), original_page)

            release.publish(root, "0.6.0", "a" * 40)
            self.assertFalse(any(path.exists() for path in packages))
            self.assertEqual((directory / "retired-downloads.json").read_bytes(), marker)
            self.assertEqual((directory / "original-download-page.html.txt").read_bytes(), original_page)


if __name__ == "__main__":
    unittest.main()
