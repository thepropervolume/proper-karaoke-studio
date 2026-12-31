/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { VideoClip, VideoLogo, VideoPresentation, VideoTimeline, VideoTransition } from './video-presentation';

export type VideoSceneKind = 'openingAnimation' | 'openingTitle' | 'song' | 'closingTitle' | 'closingAnimation' | 'black';
export type VideoScene = VideoClip & {
  kind: VideoSceneKind;
  visibleStart: number;
  visibleEnd: number;
  mediaStart: number;
  entrance: (VideoClip & { kind: VideoTransition }) | null;
};

// Use the scene boundaries for the logo so it does not appear on a hold frame
// from an animation during a fade into the main karaoke video.
export function videoLogoIntervals(scenes: readonly VideoScene[], logo: VideoLogo): VideoClip[] {
  const intervals: VideoClip[] = [];
  for (const { kind, start, end } of scenes) {
    if (kind === 'black' || (!logo.showOnAnimations && (kind === 'openingAnimation' || kind === 'closingAnimation'))) continue;
    const previous = intervals.at(-1);
    if (previous?.end === start) previous.end = end;
    else intervals.push({ start, end });
  }
  return intervals;
}

/** The compositing order is also the playback order. A transition can reveal only its immediate neighbor. */
export function videoScenes(timeline: VideoTimeline, presentation: VideoPresentation): VideoScene[] {
  const introductionEnd = timeline.openingTitle?.end ?? timeline.openingAnimation?.end ?? 0;
  const closingStart = timeline.closingTitle?.start ?? timeline.closingAnimation?.start;
  const closingEnd = timeline.closingAnimation?.end ?? timeline.closingTitle?.end;
  const scenes: VideoScene[] = [];
  const add = (kind: VideoSceneKind, clip: VideoClip | null) => {
    if (clip && (clip.end > clip.start || kind === 'black')) {
      scenes.push({ kind, ...clip, visibleStart: clip.start, visibleEnd: clip.end, mediaStart: clip.start, entrance: null });
    }
  };
  add('openingAnimation', timeline.openingAnimation);
  add('openingTitle', timeline.openingTitle);
  add('song', { start: introductionEnd, end: closingStart ?? timeline.duration });
  add('closingTitle', timeline.closingTitle);
  add('closingAnimation', timeline.closingAnimation);
  if (closingEnd !== undefined) add('black', { start: closingEnd, end: timeline.duration });

  const settings = (scene?: VideoScene) => {
    if (!scene || scene.kind === 'song' || scene.kind === 'black') return undefined;
    if (scene.kind === 'openingTitle' || scene.kind === 'closingTitle') return presentation.titleCard;
    return presentation[scene.kind];
  };
  for (const [index, scene] of scenes.entries()) {
    const previous = scenes[index - 1];
    const from = settings(previous), to = settings(scene);
    const cross = from?.exit === 'cross-dissolve' || to?.enter === 'cross-dissolve';
    // Dissolve into closing media on its own clock. Starting it early would
    // cover the last lyric and leave a frozen frame at the end of the music.
    const closer = scene.kind === 'closingTitle' || scene.kind === 'closingAnimation';
    const outgoing = Boolean(previous && (cross ? !closer : (!to || to.enter === 'cut') && from?.exit !== 'cut'));
    const duration = cross
      ? Math.max(from?.exit === 'cross-dissolve' ? from.transitionDuration : 0, to?.enter === 'cross-dissolve' ? to.transitionDuration : 0)
      : outgoing ? from?.transitionDuration ?? 0 : to?.transitionDuration ?? 0;
    let kind = cross ? 'cross-dissolve' : outgoing ? from?.exit : to?.enter;
    if (!kind || kind === 'cut' || !duration) continue;
    if (outgoing && kind === 'slide-left') kind = 'slide-right';
    else if (outgoing && kind === 'slide-right') kind = 'slide-left';
    const length = Math.min(duration, previous ? (previous.end - previous.start) / 2 : Infinity,
      scene.kind === 'black' ? Infinity : (scene.end - scene.start) / 2);
    if (!length) continue;
    const start = outgoing ? scene.start - length : scene.start;
    const end = outgoing ? scene.start : scene.start + length;
    scene.entrance = { kind, start, end };
    scene.visibleStart = start;
    if (kind === 'cross-dissolve') scene.mediaStart = start;
    if (previous) previous.visibleEnd = Math.max(previous.visibleEnd, end);
  }
  return scenes;
}

export function videoScenesAt(timeline: VideoTimeline, presentation: VideoPresentation, at: number) {
  return videoScenes(timeline, presentation).filter(scene => at >= scene.visibleStart && at < scene.visibleEnd).map(scene => {
    const transition = scene.entrance;
    const progress = transition ? Math.min(1, Math.max(0, (at - transition.start) / (transition.end - transition.start))) : 1;
    const opacity = transition?.kind === 'fade' || transition?.kind === 'cross-dissolve' ? progress : 1;
    const direction = transition?.kind === 'slide-left' ? -1 : transition?.kind === 'slide-right' ? 1 : 0;
    const elapsed = Math.min(scene.end - scene.mediaStart, Math.max(0, at - scene.mediaStart));
    return { ...scene, elapsed, opacity, translateX: direction * (1 - progress) * 100 };
  });
}
