import hashlib
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.error import URLError
from urllib.request import Request

try:
    import numpy as np
except ImportError:
    np = None

if np is not None:
    from scripts import align_singing as singing


@unittest.skipIf(np is None, "Singing engine tests need NumPy")
class SingingAlignmentTests(unittest.TestCase):
    def test_checks_cached_files_and_never_installs_bad_download(self):
        artifact = b"verified test bytes"
        digest = hashlib.sha256(artifact).hexdigest()
        report = Mock()
        with TemporaryDirectory() as directory, patch.dict(singing.ARTIFACTS, {"fixture": (len(artifact), digest)}):
            cache = Path(directory)
            revision_cache = cache / singing.MODEL_REVISION
            revision_cache.mkdir()
            destination = revision_cache / "fixture"
            destination.write_bytes(b"!" * len(artifact))
            opener = Mock()
            opener.open.side_effect = [io.BytesIO(b"?" * len(artifact)), io.BytesIO(artifact)]
            with patch.object(singing, "build_opener", return_value=opener):
                with self.assertRaisesRegex(RuntimeError, "published checksum"):
                    singing.cached_artifact(cache, "fixture", report)
                self.assertEqual(list(revision_cache.iterdir()), [destination])
                self.assertNotEqual(destination.read_bytes(), artifact)
                self.assertEqual(singing.cached_artifact(cache, "fixture", report), destination)
                self.assertEqual(singing.cached_artifact(cache, "fixture", report), destination)
            self.assertEqual(destination.read_bytes(), artifact)
            self.assertEqual(opener.open.call_count, 2)
            self.assertIn(singing.MODEL_REVISION, opener.open.call_args.args[0])

    def test_rejects_model_download_redirects_to_unrelated_origins(self):
        redirects = singing.ModelRedirects()
        source = Request("https://huggingface.co/model")
        for target in ("http://huggingface.co/model", "https://example.org/model", "https://huggingface.co:444/model"):
            with self.subTest(target=target), self.assertRaisesRegex(URLError, "Unexpected"):
                redirects.redirect_request(source, None, 302, "Found", {}, target)

    def test_numpy_frontend_matches_the_reference_and_masks_partial_feature_pairs(self):
        time = np.arange(6401) / 16000
        audio = (.41 * np.sin(2 * np.pi * 440 * time)
                 + .17 * np.cos(2 * np.pi * (175 * time + 800 * time ** 2))
                 + .002 * np.sin(2 * np.pi * 1573 * time)).astype(np.float32)
        features, mask = singing.singing_features(audio)
        self.assertEqual(features.shape, (1, 19, 160))
        np.testing.assert_array_equal(mask, np.ones((1, 19), dtype=np.int64))
        # Sampled from SeamlessM4TFeatureExtractor (Transformers 5.20.2).
        actual = features[0, [0, 0, 8, 12, 10, 10, 18, 18], [11, 159, 33, 18, 70, 80, 69, 88]]
        expected = [-0.514652, -0.198830, -1.778596, 1.833084, 1.316776, 0.329014, -1.667177, -0.601867]
        np.testing.assert_allclose(actual, expected, atol=.0005)
        partial, partial_mask = singing.singing_features(audio[:-161])
        self.assertEqual(partial_mask[0, -1], 0)
        np.testing.assert_array_equal(partial[0, -1, 80:], np.ones(80, dtype=np.float32))

    def test_ctc_path_distinguishes_repeated_letters_and_uses_highest_acoustic_support(self):
        sequence = [0, 1, 0, 1, 0, 0, 2, 0]
        scores = np.full((len(sequence), 4), -8, dtype=np.float32)
        scores[np.arange(len(sequence)), sequence] = -0.1
        starts, ends, peaks = singing.ctc_word_path(scores, [1, 1, 2])
        self.assertEqual(starts.tolist(), [1, 3, 6])
        self.assertEqual(ends.tolist(), [2, 4, 7])
        np.testing.assert_allclose(peaks, np.exp(-0.1), atol=1e-6)
        with self.assertRaisesRegex(ValueError, "did not fit"):
            singing.ctc_word_path(scores[:2], [1, 1])

    def test_window_clock_merges_overlap_without_counting_frames_twice(self):
        full = 65 * singing.SAMPLE_RATE
        audio = np.arange(full, dtype=np.float32)
        report = Mock()
        options = SimpleNamespace()

        def features(clip):
            indexes = (np.arange(len(clip) // singing.SAMPLES_PER_TICK)
                       + clip[0] / singing.SAMPLES_PER_TICK)
            return indexes, np.ones((1, len(indexes)), dtype=np.int64)

        def predict(outputs, inputs):
            self.assertEqual(outputs, ["log_probs"])
            coordinates = inputs["features"]
            result = np.zeros((1, len(coordinates), 921), dtype=np.float32)
            result[0, :, 2] = coordinates
            return [result]

        session = SimpleNamespace(run=Mock(side_effect=predict))
        onnxruntime = SimpleNamespace(SessionOptions=Mock(return_value=options),
                                      InferenceSession=Mock(return_value=session))
        with patch.dict(sys.modules, {"onnxruntime": onnxruntime}), patch.object(singing, "singing_features", features):
            result = singing.singing_emissions(audio, Path("model.onnx"), [0, 1, 2], report)
        self.assertEqual(session.run.call_count, 3)
        self.assertEqual(onnxruntime.InferenceSession.call_args.kwargs["providers"], ["CPUExecutionProvider"])
        self.assertEqual([call.args[1] for call in report.call_args_list], [1 / 3, 2 / 3, 1])
        np.testing.assert_array_equal(result[:, 2], np.arange(3250))

    def test_preserves_user_text_and_flags_weak_or_unmatchable_words(self):
        vocabulary = {"<blank>": 0, "|": 1, "'": 2, "d": 3, "o": 4, "n": 5, "t": 6, "g": 7}
        words = singing.lyric_words(["… Don’t", "42 go", "on."], vocabulary)
        tokens, indexes = singing.reference_tokens(words, vocabulary)
        starts = np.arange(len(tokens))
        ends = starts + 1
        peaks = np.full(len(tokens), 0.9, dtype=np.float32)
        first, next_token = indexes[4]
        peaks[first:next_token] = 0.04

        result = singing.timed_words(words, indexes, starts, ends, peaks, duration=1.0)
        self.assertEqual([word["word"] for word in result["words"]], ["…", "Don’t", "42", "go", "on."])
        self.assertEqual(result["reviewLineIndexes"], [1, 2])
        for index, word in enumerate(result["words"]):
            self.assertLess(word["start"], word["end"])
            self.assertLessEqual(word["end"], 1.0)
            if index:
                self.assertGreaterEqual(word["start"], result["words"][index - 1]["end"])

        with self.assertRaisesRegex(ValueError, "could not reliably place"):
            singing.timed_words(words, indexes, starts, ends, peaks * 0.01, duration=1.0)

    def test_attaches_unmatchable_words_at_exact_bounds_without_overlap(self):
        reference = [singing.LyricWord(text, 0, "", False) for text in ["(", "a", "-", "b", ")"]]
        result = [None, {"word": "a", "start": 0.0, "end": 0.5}, None,
                  {"word": "b", "start": 0.5, "end": 1.0}, None]
        singing.attach_unmatched(reference, result, 1.0)
        self.assertEqual([item["word"] for item in result], ["(", "a", "-", "b", ")"])
        last_end = 0.0
        for item in result:
            self.assertLessEqual(last_end, item["start"])
            self.assertLess(item["start"], item["end"])
            self.assertLessEqual(item["end"], 1.0)
            last_end = item["end"]

    def test_refuses_unsupported_language_and_silence_before_accessing_weights(self):
        with patch.object(singing, "cached_artifact") as cache:
            with self.assertRaisesRegex(ValueError, "supports English"):
                singing.align_singing(np.ones(16000), ["Hola"], "es", 1.0)
            with self.assertRaisesRegex(ValueError, "silent"):
                singing.align_singing(np.zeros(16000), ["Hey"], "en", 1.0)
            with self.assertRaisesRegex(ValueError, "10 minutes"):
                singing.align_singing(np.ones(16000), ["Hey"], "en", 601.0)
        cache.assert_not_called()

    def test_scoped_sync_returns_relative_times_and_preserves_exact_lyric_order(self):
        vocabulary = {"<blank>": 0, "|": 1, "a": 2, "b": 3}
        report = Mock()
        with TemporaryDirectory() as directory:
            cache = Path(directory)
            vocab_file = cache / "vocab.json"
            vocab_file.write_text(json.dumps(vocabulary), encoding="utf-8")
            scores = np.full((10, 4), -8, dtype=np.float32)
            scores[np.arange(10), [0, 1, 2, 1, 0, 0, 3, 1, 0, 0]] = -0.1
            with (patch.object(singing, "cached_artifact", side_effect=[vocab_file, cache / "model.onnx"]) as fetch,
                  patch.object(singing, "singing_emissions", return_value=scores)):
                output = singing.align_singing(np.ones(3200), ["A!", "b."], "en-US", 0.2,
                                               model_cache=cache, report=report)
        self.assertEqual(fetch.call_count, 2)
        self.assertEqual(output["reviewLineIndexes"], [])
        self.assertEqual([word["word"] for word in output["words"]], ["A!", "b."])
        self.assertAlmostEqual(output["words"][0]["start"], 0.05)
        self.assertAlmostEqual(output["words"][1]["end"], 0.15)

    def test_rejects_unmatchable_lyrics_and_bounded_trace_before_loading_large_model(self):
        with TemporaryDirectory() as directory:
            cache = Path(directory)
            vocab_file = cache / "vocab.json"
            vocab_file.write_text('{"<blank>": 0, "|": 1, "a": 2}', encoding="utf-8")
            with (patch.object(singing, "cached_artifact", return_value=vocab_file) as fetch,
                  patch.object(singing, "MAX_TRACE_CELLS", 500),
                  patch.object(singing, "MAX_LYRIC_WORDS", 4)):
                with self.assertRaisesRegex(ValueError, "could not be matched as English"):
                    singing.align_singing(np.ones(16000), ["99 ’誰’"], "en", 1.0, model_cache=cache)
                with self.assertRaisesRegex(ValueError, "10,000 lyric words"):
                    singing.align_singing(np.ones(16000), ["a a a a a"], "en", 1.0, model_cache=cache)
                with self.assertRaisesRegex(ValueError, "too large"):
                    singing.align_singing(np.ones(16000), ["a a a"], "en", 1.0, model_cache=cache)
        self.assertEqual([call.args[1] for call in fetch.call_args_list], ["vocab.json"] * 3)
