"""Word timing for supplied lyrics using a singing-trained acoustic model."""

from functools import lru_cache
import hashlib
import json
import math
import os
from pathlib import Path
import stat
import sys
from tempfile import NamedTemporaryFile
import time
from typing import NamedTuple
import unicodedata
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

import numpy as np


SINGING_MAX_SECONDS = 600
SINGING_LANGUAGES = frozenset(("en",))
SINGING_RUNTIME_DIRECTORY = "alignment-singing-cpu-v1"
SAMPLE_RATE = 16000
SAMPLES_PER_TICK = 320
WINDOW_SECONDS = 30
HOP_SECONDS = 26
MAX_TRACE_CELLS = 120_000_000
MAX_LYRIC_WORDS = 10_000

MODEL_REVISION = "5a75dac46091289a9040ac88fca5cf288ea85699"
MODEL_BASE = f"https://huggingface.co/redbaty/ytm-lyrics-aligner/resolve/{MODEL_REVISION}/"
MODEL_FILE = "aligner-int8.onnx"
VOCABULARY_FILE = "vocab.json"
ARTIFACTS = {
    MODEL_FILE: (587_455_736, "5bb8ae0e6ce301e366514c2210912d5454fd4e8433c76084d3932a1f1e481c20"),
    VOCABULARY_FILE: (11_566, "d5cfe4824d661f406b027e7ffcaa0847de938a0590fb78f148862c1d53309b27"),
}
MODEL_HOSTS = frozenset(("huggingface.co", "cas-bridge.xethub.hf.co"))


def singing_model_cache():
    environment = Path(sys.prefix)
    if environment.name == "venv" and environment.parent.name == SINGING_RUNTIME_DIRECTORY:
        return environment.parent / "model-cache"
    home = Path.home()
    if sys.platform == "win32":
        data = Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local")
    elif sys.platform == "darwin":
        data = home / "Library" / "Application Support"
    else:
        data = Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share")
    return data / "tpv-karaoke-studio" / SINGING_RUNTIME_DIRECTORY / "model-cache"


class ModelRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        target = urlsplit(new_url)
        if (target.scheme != "https" or target.hostname not in MODEL_HOSTS
                or target.port not in (None, 443) or target.username is not None):
            raise URLError("Unexpected singing model download origin")
        return super().redirect_request(request, fp, code, message, headers, new_url)


def artifact_matches(path, expected_size, expected_sha):
    try:
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_size != expected_size:
            return False
        with path.open("rb") as source:
            return hashlib.file_digest(source, "sha256").hexdigest() == expected_sha
    except OSError:
        return False


def cached_artifact(cache, name, report):
    """Validate both downloaded and already-cached model files before loading."""
    expected_size, expected_sha = ARTIFACTS[name]
    cache = cache / MODEL_REVISION
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    destination = cache / name
    if artifact_matches(destination, expected_size, expected_sha):
        return destination

    downloading_model = name == MODEL_FILE
    if downloading_model:
        report("Downloading the singing alignment model (587 MB)…", 0)
    scratch = None
    try:
        with NamedTemporaryFile(dir=cache, prefix=name + ".", suffix=".part", delete=False) as target:
            scratch = Path(target.name)
            sha = hashlib.sha256()
            count = 0
            deadline = time.monotonic() + 1200
            next_progress = expected_size // 100
            opener = build_opener(ModelRedirects())
            with opener.open(MODEL_BASE + name + "?download=true", timeout=45) as response:
                while chunk := response.read(1 << 20):
                    count += len(chunk)
                    if count > expected_size:
                        raise RuntimeError("The singing model download is larger than expected.")
                    if time.monotonic() > deadline:
                        raise RuntimeError("The singing model download timed out. Check your connection and try again.")
                    sha.update(chunk)
                    target.write(chunk)
                    if downloading_model and count >= next_progress:
                        report("Downloading the singing alignment model (587 MB)…", count / expected_size)
                        next_progress = count + expected_size // 100
        if count != expected_size or sha.hexdigest() != expected_sha:
            raise RuntimeError("The singing model download did not match its published checksum. Try again.")
        try:
            scratch.replace(destination)
        except OSError:
            # Another Studio process can finish the same verified download.
            if not artifact_matches(destination, expected_size, expected_sha):
                raise
        if downloading_model:
            report("Downloaded and verified the singing alignment model.", 1)
        return destination
    except (URLError, TimeoutError):
        raise RuntimeError(
            "Could not download the singing model. Connect to the internet for the first use and try again."
        ) from None
    finally:
        if scratch is not None:
            scratch.unlink(missing_ok=True)


@lru_cache(maxsize=1)
def frontend_filters():
    """Kaldi-scale log-mel filters used by the SeamlessM4T frontend."""
    def mel(hz):
        return 1127.0 * np.log(1.0 + hz / 700.0)

    centers = np.linspace(mel(20.0), mel(8000.0), 82)
    bins = mel(np.arange(257) * 31.25)[:, None]
    rising = (bins - centers[:-2]) / np.diff(centers)[:-1]
    falling = (centers[2:] - bins) / np.diff(centers)[1:]
    return np.clip(np.minimum(rising, falling), 0, None), np.hanning(400) ** 0.85


def singing_features(pcm):
    """Extract the pinned model's 80-bin, two-frame stacked input at 50 Hz."""
    filters, window = frontend_filters()
    # Uncentered 25 ms frames follow Kaldi's signed 16-bit input convention.
    frames = np.lib.stride_tricks.sliding_window_view(pcm, 400)[::160].astype(np.float64)
    frames *= 32768.0
    frames -= frames.mean(axis=1, keepdims=True)
    frames[:, 1:] -= 0.97 * frames[:, :-1]
    frames[:, 0] *= 1 - 0.97
    fft = np.fft.rfft(frames * window, n=512).astype(np.complex64)
    power = np.abs(fft, dtype=np.float64) ** 2
    log_mel = np.log(np.maximum(filters.T @ power.T, np.finfo(np.float32).eps)).astype(np.float32).T
    # Utterance-level normalization uses sample variance for each mel band.
    mean = log_mel.mean(axis=0)
    scale = np.sqrt(log_mel.var(axis=0, ddof=1) + 1e-7)
    log_mel = (log_mel - mean) / scale
    odd = len(log_mel) % 2
    if odd:
        log_mel = np.pad(log_mel, ((0, 1), (0, 0)), constant_values=1)
    mask = np.ones((1, len(log_mel) // 2), dtype=np.int64)
    if odd:
        mask[0, -1] = 0
    return log_mel.reshape(1, -1, 160), mask


class LyricWord(NamedTuple):
    text: str
    line: int
    letters: str
    unsupported: bool


def lyric_words(lyrics, vocabulary):
    words = []
    for line_index, line in enumerate(lyrics):
        for text in line.split():
            normalized = unicodedata.normalize("NFKC", text).lower().replace("’", "'")
            letters = "".join(char for char in normalized if char.isalnum() or char == "'").strip("'")
            unsupported = any(
                char not in vocabulary or (char != "'" and "LATIN" not in unicodedata.name(char, ""))
                for char in letters
            )
            words.append(LyricWord(text, line_index, "" if unsupported else letters, unsupported))
    return words


def reference_tokens(words, vocabulary):
    delimiter = vocabulary["|"]
    tokens = [delimiter]
    indexes = {}
    for index, word in enumerate(words):
        if word.letters:
            first = len(tokens)
            tokens.extend(vocabulary[letter] for letter in word.letters)
            indexes[index] = (first, len(tokens))
            tokens.append(delimiter)
    return tokens, indexes


def singing_emissions(audio, model_path, labels, report):
    try:
        import onnxruntime
    except ImportError:
        raise RuntimeError("Singing alignment could not load. Use KaraStudio’s lyric sync setup.") from None

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = min(4, max(1, (os.cpu_count() or 1) // 2))
    options.inter_op_num_threads = 1
    session = onnxruntime.InferenceSession(str(model_path), sess_options=options, providers=["CPUExecutionProvider"])
    window = WINDOW_SECONDS * SAMPLE_RATE
    hop = HOP_SECONDS * SAMPLE_RATE
    margin = (window - hop) // (2 * SAMPLES_PER_TICK)
    window_count = 1 + math.ceil(max(0, len(audio) - window) / hop)
    pieces = []
    expected_tick = 0
    for index in range(window_count):
        start = index * hop
        end = min(start + window, len(audio))
        features, mask = singing_features(audio[start:end])
        output = session.run(["log_probs"], {"features": features, "attention_mask": mask})[0][0]
        if output.shape != (mask.size, 921) or not np.all(np.isfinite(output)):
            raise RuntimeError("The singing model returned invalid acoustic timings. Try another alignment engine.")
        left = margin if index else 0
        right = hop // SAMPLES_PER_TICK + margin if end < len(audio) else len(output)
        if start // SAMPLES_PER_TICK + left != expected_tick or not left < right <= len(output):
            raise RuntimeError("The singing model could not match the recording’s sample clock.")
        # The CTC path only uses transcript characters, the filler, and blank.
        # Drop unused vocabulary columns before retaining each window.
        pieces.append(output[left:right, labels])
        expected_tick += right - left
        report(f"Analyzing singing in audio window {index + 1} of {window_count}…", (index + 1) / window_count)
    return np.concatenate(pieces)


def ctc_word_path(log_probs, target):
    """Find a single ordered CTC path across the recording, including repeated letters."""
    states = np.zeros(2 * len(target) + 1, dtype=np.int32)
    states[1::2] = target
    advances_two = np.flatnonzero((states[2:] != 0) & (states[2:] != states[:-2])) + 2
    trace = np.zeros((len(log_probs), len(states)), dtype=np.uint8)
    previous = np.full(len(states), -np.inf, dtype=np.float32)
    previous[:2] = log_probs[0, states[:2]]
    for frame in range(1, len(log_probs)):
        best = previous.copy()
        advance = np.flatnonzero(previous[:-1] > best[1:]) + 1
        best[advance] = previous[advance - 1]
        trace[frame, advance] = 1
        skip = advances_two[previous[advances_two - 2] > best[advances_two]]
        best[skip] = previous[skip - 2]
        trace[frame, skip] = 2
        previous = best + log_probs[frame, states]

    state = len(states) - 2 + int(previous[-1] > previous[-2])
    if not np.isfinite(previous[state]):
        raise ValueError("The supplied lyrics did not fit this audio. Check the lyrics or select a longer section.")
    starts = np.full(len(target), -1, dtype=np.int32)
    ends = np.full(len(target), -1, dtype=np.int32)
    peaks = np.full(len(target), -np.inf, dtype=np.float32)
    for frame in range(len(log_probs) - 1, -1, -1):
        if state % 2 != 0:
            token = state // 2
            starts[token] = frame
            if ends[token] < 0:
                ends[token] = frame + 1
            peaks[token] = max(peaks[token], log_probs[frame, states[state]])
        state -= int(trace[frame, state])
    return starts, ends, np.exp(peaks)


def attach_unmatched(reference, result, duration):
    """Keep punctuation and unmatchable words without moving sung anchors."""
    index = 0
    while index < len(result):
        if result[index] is not None:
            index += 1
            continue
        start = index
        while index < len(result) and result[index] is None:
            index += 1
        before = result[start - 1] if start else None
        after = result[index] if index < len(result) else None
        lower = before["end"] if before else 0.0
        upper = after["start"] if after else duration
        target_width = min((index - start) * 0.001, 0.05)
        if upper - lower < 1e-9:
            # Consecutive acoustic spans can share an exact frame boundary.
            # Reserve a sliver of the adjacent word for these untimed tokens.
            if before:
                lower -= min(target_width, (before["end"] - before["start"]) / 2)
                before["end"] = lower
            else:
                upper += min(target_width, (after["end"] - after["start"]) / 2)
                after["start"] = upper
        width = min(target_width, upper - lower)
        anchor = lower if before else upper - width
        for relative in range(index - start):
            position = start + relative
            result[position] = {
                "word": reference[position].text,
                "start": anchor + width * relative / (index - start),
                "end": min(upper, anchor + width * (relative + 1) / (index - start)),
            }


def timed_words(reference, indexes, starts, ends, peaks, duration):
    result = [None] * len(reference)
    lines = {word.line for word in reference}
    supported_lines = {reference[index].line for index in indexes}
    review = (lines - supported_lines) | {word.line for word in reference if word.unsupported}
    weak = 0
    last_by_line = {}
    tick = SAMPLES_PER_TICK / SAMPLE_RATE
    for index, (first, next_token) in indexes.items():
        word = reference[index]
        start = max(0.0, (int(starts[first]) + 0.5) * tick)
        end = min(duration, (int(ends[next_token - 1]) + 0.5) * tick)
        if not start < end:
            raise ValueError("The singing model returned invalid word timing. Existing timings were kept.")
        result[index] = {"word": word.text, "start": start, "end": end}
        evidence = peaks[first:next_token]
        # A forced path always places every character. A weak posterior
        # suggests that its placement reflects the constraint, not the audio.
        if float(np.median(evidence)) < 0.08 or np.count_nonzero(evidence < 0.02) > len(evidence) / 2:
            weak += 1
            review.add(word.line)
        previous_end = last_by_line.get(word.line)
        if end - start > 3 or previous_end is not None and start - previous_end > 1.5:
            review.add(word.line)
        last_by_line[word.line] = end
    if weak >= max(1, math.ceil(len(indexes) * 0.45)):
        raise ValueError("The singing model could not reliably place enough lyric words. Try a clearer lead vocal or check that the lyrics match this recording.")
    attach_unmatched(reference, result, duration)
    if any(not 0 <= item["start"] < item["end"] <= duration for item in result):
        raise ValueError("The singing model returned invalid word timing. Existing timings were kept.")
    return {"words": result, "reviewLineIndexes": sorted(review)}


def align_singing(audio, lyrics, language, duration, *, model_cache=None, report=None):
    """Force-align the supplied lyric lines to a 16 kHz mono recording or clip."""
    report = report or (lambda *_: None)
    if language.lower().split("-", 1)[0] not in SINGING_LANGUAGES:
        raise ValueError("Singing alignment currently supports English lyrics. Choose English or another alignment engine.")
    if not math.isfinite(duration) or duration < 0.1:
        raise ValueError("Choose at least 0.1 seconds of audio for singing alignment.")
    if duration > SINGING_MAX_SECONDS:
        raise ValueError("Singing alignment supports up to 10 minutes of audio. Choose a shorter lyric section.")
    if audio.ndim != 1 or abs(duration - len(audio) / SAMPLE_RATE) > 1 / SAMPLE_RATE or not np.all(np.isfinite(audio)):
        raise ValueError("Singing alignment needs a readable mono audio track.")
    if np.max(np.abs(audio)) < 0.00001:
        raise ValueError("The selected audio is silent. Choose the recording or a lead vocal stem.")

    cache = Path(model_cache) if model_cache is not None else singing_model_cache()
    vocabulary = json.loads(cached_artifact(cache, VOCABULARY_FILE, report).read_text(encoding="utf-8"))
    reference = lyric_words(lyrics, vocabulary)
    if len(reference) > MAX_LYRIC_WORDS:
        raise ValueError("Singing alignment supports up to 10,000 lyric words. Choose a shorter lyric section.")
    tokens, indexes = reference_tokens(reference, vocabulary)
    if not indexes or len(indexes) < sum(bool(word.letters) or word.unsupported for word in reference) / 2:
        raise ValueError("Too many lyric words could not be matched as English. Check the selected language and lyric spelling.")
    frames = math.ceil(len(audio) / SAMPLES_PER_TICK)
    minimum_frames = len(tokens) + sum(left == right for left, right in zip(tokens, tokens[1:]))
    if frames < minimum_frames:
        raise ValueError("The supplied lyrics cannot fit this audio. Check the lyrics or select a longer section.")
    if frames * (2 * len(tokens) + 1) > MAX_TRACE_CELLS:
        raise ValueError("This recording and lyric sheet are too large to align together. Run singing alignment on a shorter section.")

    path = cached_artifact(cache, MODEL_FILE, report)
    labels = sorted({vocabulary["<blank>"], *tokens})
    columns = {token: column for column, token in enumerate(labels)}
    report("Preparing the local singing alignment model…", None)
    log_probs = singing_emissions(audio, path, labels, report)
    report("Matching the supplied lyrics to the recording…", None)
    starts, ends, peaks = ctc_word_path(log_probs, [columns[token] for token in tokens])
    return timed_words(reference, indexes, starts, ends, peaks, duration)
