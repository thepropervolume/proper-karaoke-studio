/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { findLyrics } from '../domain/lyric-search';

// Keep slow or invalid user expressions away from the audio and editing thread.
self.onmessage = ({ data }) => {
  try { self.postMessage({ hits: findLyrics(data.lines, data.query) }); }
  catch (cause) { self.postMessage({ error: cause instanceof Error ? cause.message : 'Could not search lyrics.' }); }
};
