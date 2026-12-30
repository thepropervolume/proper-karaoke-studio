/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useRef, useState } from 'react';
import { clickTrack, type CountIn } from '../domain/opening-audio';

type Clock = {
  at: number;
  playing: boolean;
  volume: number;
  report(message: string): void;
};

function PreviewSound({ url, at, volume, playing, report }: Clock & { url: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const sync = () => {
    const media = ref.current;
    if (!media || media.readyState < 1) return;
    media.volume = volume;
    if (!playing || at < 0 || at >= media.duration) {
      if (!media.paused) media.pause();
      return;
    }
    // The first frame after a cue can be later than the click itself.
    // Start at the transient if playback crosses the boundary between frames.
    const target = media.paused && at < .05 ? 0 : at;
    if (Math.abs(media.currentTime - target) > (media.paused ? .001 : .12)) media.currentTime = target;
    if (media.paused) void media.play().catch(error => {
      if (error.name !== 'AbortError') report('The opening audio could not play. Press Play again or choose another file.');
    });
  };
  useEffect(() => {
    const media = ref.current;
    return () => media?.pause();
  }, []);
  useEffect(sync, [url, at, volume, playing]);
  return <audio ref={ref} src={url} preload="auto" onLoadedMetadata={sync}
    onError={() => report('KaraStudio could not decode the opening audio.')} />;
}

export function OpeningAudioPreview({ track, clicks, at, playing, stopAt, ...props }: Clock & {
  track?: string; clicks: CountIn | null; stopAt: number;
}) {
  const [pulse, setPulse] = useState<string>();
  const beat = clicks?.beat;
  useEffect(() => {
    if (!beat) { setPulse(undefined); return; }
    const url = URL.createObjectURL(new Blob([clickTrack(beat)], { type: 'audio/wav' }));
    setPulse(url);
    return () => URL.revokeObjectURL(url);
  }, [beat]);
  return <>
    {track && <PreviewSound {...props} url={track} at={at} playing={playing && at < stopAt} />}
    {pulse && clicks && <PreviewSound {...props} url={pulse} at={at - clicks.start} playing={playing} />}
  </>;
}
