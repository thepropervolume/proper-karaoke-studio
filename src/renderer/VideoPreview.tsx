import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toRenderTiming, type LyricLine, type StudioStem } from '../domain/project';
import type { StudioSinger } from '../domain/singers';
import { lyricFonts, type LyricStyle } from '../domain/lyric-style';
import { defaultVideoPresentation, titleCardLayout, videoCountdownBar, videoTimeline,
  type VideoAnimation, type VideoLogo, type VideoPresentation, type VideoTimeline } from '../domain/video-presentation';
import { videoLogoIntervals, videoScenes, videoScenesAt } from '../domain/video-scene-transitions';
import { KaraFunPlayer } from '../shared/from-booth/display/karafun-player';
import { paintKaraFunLyrics } from '../shared/from-booth/display/karafun-lyrics';
import { OpeningAudioPreview } from './OpeningAudioPreview';
import { BackdropPreview } from './BackdropPreview';
import { CdgPreview } from './CdgPreview';
import type { CdgPlayer } from '../domain/cdg';
import { paintStudioBars } from './lyric-bars';
import { appearanceSectionLabel, type AppearancePreviewMode } from './appearance-sections';
import { lyricAppearanceDemo } from './appearance-preview-demo';

export function PreviewLogo({ url, value }: { url?: string; value: VideoLogo }) {
  if (!url) return null;
  return <img className="presentation-logo" alt="Overlay logo" src={url} style={{
    width: value.width + '%', opacity: value.opacity,
    maxHeight: 100 - Math.max(0, value.marginY) + '%', objectPosition: value.corner.endsWith('left') ? 'left center' : 'right center',
    [value.corner.endsWith('left') ? 'left' : 'right']: value.marginX + '%',
    [value.corner.startsWith('top') ? 'top' : 'bottom']: value.marginY + '%',
  }} />;
}

function AnimationPreview({ url, settings, elapsed, playing, opacity, translateX, silent, report }: {
  url: string; settings: VideoAnimation; elapsed: number; playing: boolean; opacity: number; translateX: number;
  silent: boolean; report(error: string): void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const sync = () => {
    const element = video.current;
    if (!element || element.readyState < 1) return;
    const target = Math.min(element.duration, elapsed * settings.speed);
    element.playbackRate = settings.speed;
    if (Number.isFinite(target) && Math.abs(element.currentTime - target) > (playing ? .22 : .015)) element.currentTime = target;
    if (playing && element.paused) void element.play().catch(() => {
      if (!element.muted) report('The animation audio could not play. Press Play again or mute the animation.');
    });
    if (!playing) element.pause();
  };
  useEffect(sync, [elapsed, playing, settings.speed, url]);
  return <video className="presentation-clip" ref={video} src={url} muted={silent || settings.muted} playsInline preload="auto"
    aria-label="Animation preview" onLoadedMetadata={sync} onError={() => report('KaraStudio could not decode the animation preview.')}
    style={{ opacity, transform: `translateX(${translateX}%)` }} />;
}

type Props = {
  lines: readonly LyricLine[]; duration: number; stems: StudioStem[]; volume: number; title: string; artist: string; metadata?: import('../domain/song-metadata').SongMetadata;
  style: LyricStyle; font: string; footerCustomFamily: string; value: VideoPresentation; singers: StudioSinger[];
  assets: { logo?: string; openingAudio?: string; openingAnimation?: string; closingAnimation?: string; titleBackground?: { url: string; motion: boolean } };
  backdrop: { url: string; motion: boolean } | null; loop: boolean; cdg: CdgPlayer | null;
  mode?: AppearancePreviewMode;
};
type AnimationLoop = 'clip' | 'enter' | 'exit';
const labelTime = (time: number) => Math.floor(time / 60) + ':' + (time % 60).toFixed(1).padStart(4, '0');

function TimingSummary({ plan, mode }: { plan: VideoTimeline; mode: AppearancePreviewMode }) {
  const number = (value: number) => Number(value.toFixed(2));
  return <div className="timing-summary" role="status">
    {(['opening', 'closing'] as const).map(side => {
      const animation = `${side}Animation` as const;
      if (mode !== 'title' && mode !== 'full' && mode !== animation) return null;
      const title = plan[`${side}Title` as const];
      const clip = plan[animation];
      if (!title && !clip) return null;
      const extra = number(side === 'opening' ? plan.audioStart : plan.duration - plan.audioEnd);
      return <span key={side}>
        <strong>{side === 'opening' ? 'Opening' : 'Closing'}</strong>
        {title && `${number(title.end - title.start)} s title`}
        {title && clip && ' · '}
        {clip && `${number(plan.speeds[animation])}× video (${number(clip.end - clip.start)} s)`}
        {extra > 0 && <small> · {extra} s {side === 'opening' ? 'before music' : 'after music'}</small>}
      </span>;
    })}
  </div>;
}

/** The presentation clock leaves the editor playhead on the original audio timeline. */
export function VideoPreview({ lines, duration, stems, volume, title, artist, metadata, style, font, footerCustomFamily, value, singers,
  assets, backdrop, loop, cdg, mode = 'full' }: Props) {
  const demo = useMemo(() => lyricAppearanceDemo(mode, lines, style), [mode, lines, style]);
  const renderLines = demo?.lines ?? lines;
  const renderDuration = demo?.duration ?? duration;
  const presentation = useMemo(() => {
    if (demo) return { ...defaultVideoPresentation, logo: value.logo };
    if (mode === 'title' && !value.titleCard.enabled) return { ...value, titleCard: { ...value.titleCard, enabled: true } };
    return value;
  }, [demo, mode, value]);
  const plan = useMemo(() => videoTimeline(renderLines, renderDuration, presentation, style, metadata?.bpm),
    [renderLines, renderDuration, presentation, style, metadata?.bpm]);
  const lyrics = useMemo(() => toRenderTiming(renderLines, renderDuration, style, singers),
    [renderLines, renderDuration, style, singers]);
  const openingCountdown = useMemo(() => videoCountdownBar(plan, style), [plan, style]);
  const animation = mode === 'openingAnimation' || mode === 'closingAnimation' ? mode : null;
  const animationClip = animation ? presentation[animation] : null;
  const [animationLoop, setAnimationLoop] = useState<AnimationLoop>('clip');
  const previousClip = useRef(animationClip);
  const scenePlan = useMemo(() => animation ? videoScenes(plan, presentation) : [], [animation, plan, presentation]);
  const sceneIndex = scenePlan.findIndex(scene => scene.kind === animation);
  const focusedScene = scenePlan[sceneIndex];
  const followingScene = scenePlan[sceneIndex + 1];
  let animationStart = Math.max(0, (focusedScene?.visibleStart ?? 0) - .25);
  let animationEnd = Math.min(plan.duration, focusedScene ? focusedScene.visibleEnd + .35 : plan.duration);
  if (focusedScene && animationLoop === 'enter') {
    animationEnd = Math.min(animationEnd, (focusedScene.entrance?.end ?? focusedScene.start) + 1);
  } else if (focusedScene && animationLoop === 'exit') {
    // Include the scene being revealed. The export may apply the selected exit
    // before the boundary or the neighboring entrance after it.
    animationStart = Math.max(animationStart, Math.min(focusedScene.end - .45, (followingScene?.entrance?.start ?? focusedScene.end) - .45));
  }
  const missingAnimation = Boolean(animation && (!assets[animation] || !focusedScene));
  const sample = Boolean(demo || animation);
  const start = demo?.start ?? animationStart;
  const end = demo?.end ?? animationEnd;
  const rate = demo?.speed ?? 1;
  const [position, setPosition] = useState(start);
  const [playing, setPlaying] = useState(() =>
    sample && !missingAnimation && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [error, setError] = useState('');
  const [audioReady, setAudioReady] = useState(false);
  const clock = useRef(start), active = useRef(playing), pending = useRef(false);
  const audio = useRef<{ player: KaraFunPlayer; id: string } | null>(null);
  const mixVolume = useRef(volume);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hasAudio = mode === 'full' && duration > 0 && stems.some(stem => stem.url);
  const titleScene = plan.openingTitle ?? plan.closingTitle;
  const at = mode === 'title' && titleScene
    ? (titleScene.start + titleScene.end) / 2
    : Math.max(start, Math.min(position, sample ? Math.max(start, end - .0001) : plan.duration));
  // Scene ends are exclusive. At the transport endpoint display the last
  // 30 fps output frame while leaving the clock and scrubber at the end.
  const frameTime = at >= plan.duration ? Math.max(0, (Math.round(plan.duration * 30) - 1) / 30) : at;
  const scenes = missingAnimation ? [] : videoScenesAt(plan, presentation, frameTime);
  const showLogo = videoLogoIntervals(scenes, presentation.logo).some(({ start, end }) => frameTime >= start && frameTime < end);
  const song = scenes.find(scene => scene.kind === 'song');
  const showSong = Boolean(song);
  const songAt = song ? song.mediaStart + song.elapsed : at;
  const songPosition = Math.max(0, Math.min(renderDuration, songAt - plan.audioStart));

  useLayoutEffect(() => {
    const previous = previousClip.current;
    previousClip.current = animationClip;
    if (!animationClip || !previous) return;
    if (animationClip.path !== previous.path) setAnimationLoop('clip');
    else if (animationClip.enter !== previous.enter) setAnimationLoop('enter');
    else if (animationClip.exit !== previous.exit) setAnimationLoop('exit');
    else if (animationClip.transitionDuration !== previous.transitionDuration && animationLoop === 'clip') {
      setAnimationLoop(animationClip.enter === 'cut' ? 'exit' : 'enter');
    }
  }, [animationClip, animationLoop]);

  useLayoutEffect(() => {
    if (mode === 'full' || mode === 'title') return;
    // Start the edited transition again as soon as its speed or duration changes.
    clock.current = start;
    setPosition(start);
  }, [mode, start, end, animationClip?.enter, animationClip?.exit, animationClip?.transitionDuration, animationClip?.speed, animationClip?.path, plan.speeds.openingAnimation, plan.speeds.closingAnimation]);

  useEffect(() => {
    if (!sample || missingAnimation || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    active.current = true;
    setPlaying(true);
  }, [mode, sample, missingAnimation]);

  useLayoutEffect(() => {
    mixVolume.current = volume;
    const session = audio.current;
    if (session) session.player.setVolume(session.id, volume);
  }, [volume]);

  useEffect(() => {
    if (!hasAudio) return;
    setAudioReady(false);
    const id = crypto.randomUUID();
    const player = new KaraFunPlayer({ autoTick: false, onEvent(event) {
      if (event.type === 'error' || event.type === 'output-error') setError(event.message);
    } });
    const session = { id, player };
    audio.current = session;
    const available = stems.filter(stem => stem.url);
    void player.load({ generation: id, durationSeconds: duration, outputId: '', volume: mixVolume.current,
      mix: { instrumental: 1, lead: 1, backing: 1, other: 1 },
      stems: available.map((stem, index) => ({ id: index + 1, role: stem.role, src: stem.url, voice: stem.voice })),
      stemVolumes: Object.fromEntries(available.map((stem, index) => [index + 1, stem.volume])),
    }).then(() => { if (audio.current === session) setAudioReady(true); })
      .catch(cause => { if (audio.current === session) { setError(String(cause)); setAudioReady(true); } });
    return () => { audio.current = null; void player.dispose(); };
  }, [stems, duration, hasAudio]);

  function seek(next: number) {
    clock.current = Math.max(0, Math.min(next, plan.duration));
    setPosition(clock.current);
  }
  function pause() {
    active.current = false;
    setPlaying(false);
    if (audio.current) audio.current.player.pause(audio.current.id);
  }
  const toggle = () => {
    if (playing) { pause(); return; }
    if (clock.current >= end) seek(start);
    active.current = true;
    setPlaying(true);
    const session = audio.current;
    // Prime Web Audio from the button gesture even when the opening starts before the song.
    if (session) {
      void session.player.prime(session.id).catch(cause => setError(String(cause)));
    }
  };
  useEffect(() => {
    if (!playing || missingAnimation || end <= start) return;
    let frame = 0, previous = performance.now();
    const tick = (now: number) => {
      if (!active.current) return;
      const elapsed = clock.current + (now - previous) / 1000 * rate;
      const next = sample && elapsed >= end ? start + (elapsed - start) % (end - start) : Math.min(end, elapsed);
      previous = now;
      clock.current = next;
      setPosition(next);
      const session = audio.current;
      if (session) {
        const { player, id } = session;
        const snapshot = player.snapshot(), target = next - plan.audioStart;
        if (target < 0 || next >= plan.audioEnd) {
          if (snapshot?.status === 'playing') player.pause(id);
        }
        else if (snapshot?.ready && !pending.current && (snapshot.status !== 'playing' || Math.abs(snapshot.position - target) > .2)) {
          pending.current = true;
          void player.seek(id, target).then(() => {
            if (active.current && clock.current >= plan.audioStart && clock.current < plan.audioEnd) return player.play(id);
          }).catch(cause => setError(String(cause))).finally(() => { pending.current = false; });
        }
      }
      if (sample || next < end) frame = requestAnimationFrame(tick);
      else pause();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, plan, sample, missingAnimation, start, end, rate]);

  useEffect(() => {
    const layer = canvas.current;
    if (!showSong || !layer) return;
    const paint = () => {
      const hasSong = songAt >= plan.audioStart;
      paintKaraFunLyrics(layer, lyrics, Math.min(renderDuration, songAt - plan.audioStart), {
        fontFamily: `"${font}", sans-serif`, respectPageColors: true, outlineColor: style.outlineColor,
      });
      if (hasSong) paintStudioBars(layer, lyrics.bars.filter((bar, index) => bar.start !== 0 || index === 0 && style.progressBar.enabled), songPosition);
      if (openingCountdown) paintStudioBars(layer, [openingCountdown], songAt);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(layer);
    return () => observer.disconnect();
  }, [showSong, songPosition, songAt, renderDuration, lyrics, font, style, openingCountdown, plan.audioStart]);

  const card = presentation.titleCard;
  const titleLayout = titleCardLayout(card, title, artist, metadata);
  const titlePosition = {
    left: titleLayout.x / titleLayout.width * 100 + '%', width: '86%',
    transform: `translate(${card.align === 'left' ? 0 : card.align === 'right' ? -100 : -50}%, -50%)`,
  };
  const titleBackdrop = card.backgroundSource === 'song' ? backdrop : card.backgroundSource === 'custom' ? assets.titleBackground : null;
  const titleLoop = card.backgroundSource === 'song' ? loop : card.backgroundLoop;
  const titleFont = card.font === 'lyrics' ? font : lyricFonts[card.font].family;
  const footerFont = card.footerFont === 'lyrics' ? font : card.footerFont === 'custom'
    ? footerCustomFamily
    : lyricFonts[card.footerFont].family;
  const stageLabel = mode === 'full' ? 'Exported video preview'
    : appearanceSectionLabel(mode) + ' preview';
  return <div className="appearance-media-preview">
    <div className="appearance-media-frame">
      <div className="preview-stage presentation-preview" aria-label={stageLabel}>
        {mode === 'full' && <OpeningAudioPreview track={assets.openingAudio} clicks={plan.clicks} playing={playing}
          at={at} volume={volume} stopAt={presentation.openingAudio.overlapSong ? plan.duration : plan.audioStart} report={setError} />}
        {missingAnimation && <div className="preview-empty">
          <strong>{animationClip?.path ? 'Animation preview unavailable' : 'Choose an animation video'}</strong>
        </div>}
        {scenes.map(scene => {
          const { kind, opacity, translateX } = scene;
          const transform = `translateX(${translateX}%)`;
          const key = kind + scene.start;
          const moving = playing && at >= scene.mediaStart && at < scene.end;
          if (kind === 'black') return <div key={key} className="presentation-black" style={{ opacity, transform }} />;
          if (kind === 'song') return <div key={key} className="presentation-song" style={{ backgroundColor: style.backgroundColor, opacity, transform }}>
            {cdg && !demo ? <CdgPreview player={cdg} seconds={songPosition} playing={false} livePosition={() => songPosition} /> : <>
              {backdrop?.url && <BackdropPreview url={backdrop.url} motion={backdrop.motion} looping={loop} position={songPosition}
                playing={moving && at >= plan.audioStart} onError={setError} />}
              <canvas ref={canvas} />
            </>}
          </div>;
          if (kind === 'openingTitle' || kind === 'closingTitle') {
            const visualTime = scene.mediaStart + scene.elapsed;
            const titlePositionSeconds = card.backgroundSource === 'song' ? Math.max(0, visualTime - plan.audioStart) : scene.elapsed;
            const titlePlaying = moving && (card.backgroundSource !== 'song' || at >= plan.audioStart);
            return <div key={key} className="presentation-title" style={{ backgroundColor: card.backgroundSource === 'song' ? style.backgroundColor : '#000',
              textAlign: card.align, fontFamily: `"${titleFont}", sans-serif`, opacity, transform }}>
              {titleBackdrop && <BackdropPreview url={titleBackdrop.url} motion={titleBackdrop.motion} looping={titleLoop}
                position={titlePositionSeconds} playing={titlePlaying} onError={setError} />}
              <div className="presentation-title-tint" aria-hidden="true" style={{ backgroundColor: card.backgroundColor, opacity: card.backgroundOpacity }} />
              <strong style={{ ...titlePosition, color: card.textColor, top: titleLayout.titleY / 10.8 + '%',
                fontSize: card.titleSize / 19.2 + 'cqw' }}>{titleLayout.title}</strong>
              {titleLayout.subtitle && <span style={{ ...titlePosition, color: card.subtitleColor, top: titleLayout.subtitleY / 10.8 + '%',
                fontSize: card.subtitleSize / 19.2 + 'cqw' }}>{titleLayout.subtitle}</span>}
              {titleLayout.details && <span style={{ ...titlePosition, color: card.subtitleColor, top: titleLayout.detailsY / 10.8 + '%',
                fontSize: titleLayout.detailsSize / 19.2 + 'cqw' }}>{titleLayout.details}</span>}
              {titleLayout.footer && <span className="presentation-title-footer" style={{ color: card.footerColor,
                left: titleLayout.footerX / 19.2 + '%', top: titleLayout.footerY / 10.8 + '%', fontFamily: `"${footerFont}", sans-serif`,
                fontSize: card.footerSize / 19.2 + 'cqw' }}>{titleLayout.footer}</span>}
            </div>;
          }
          const url = assets[kind];
          return url && <AnimationPreview key={key + url} url={url} settings={{ ...presentation[kind], speed: plan.speeds[kind] }} {...scene} playing={moving}
            silent={mode !== 'full'} report={setError} />;
        })}
        {showLogo && <PreviewLogo url={assets.logo} value={presentation.logo} />}
      </div>
    </div>
    <div className="appearance-media-footer">
      {!demo && !missingAnimation && duration > 0 && plan.firstVocal !== null && (mode !== 'title' || value.titleCard.enabled) &&
        <TimingSummary plan={plan} mode={mode} />}
      {mode === 'full' && <div className="row presentation-transport" role="group" aria-label="Video preview playback">
        <button type="button" className="primary" aria-label={playing ? 'Pause video preview' : 'Play video preview'}
          disabled={!plan.duration || hasAudio && !audioReady} onClick={toggle}>{playing ? 'Pause Preview' : 'Play Preview'}</button>
        <span>{labelTime(at)}</span>
        <input className="grow" aria-label="Video preview position" type="range" min={0} max={plan.duration || 1} step={0.01} value={at}
          disabled={!plan.duration} onChange={event => seek(event.target.valueAsNumber)} />
        <span>{labelTime(plan.duration)}</span>
      </div>}
      {sample && !missingAnimation && <div className="row presentation-transport">
        <button type="button" onClick={toggle}>{playing ? 'Pause Preview' : 'Play Preview'}</button>
        {animation && <select aria-label="Animation preview range" value={animationLoop}
          onChange={event => setAnimationLoop(event.target.value as AnimationLoop)}>
          <option value="clip">Full Clip</option><option value="enter">Entrance</option><option value="exit">Exit</option>
        </select>}
        <p className="appearance-media-status">{animation ? 'Preview audio is muted'
          : mode === 'progress' && !style.progressBar.enabled ? 'Song progress bar is off'
          : mode === 'countdown' && !style.countdownBar.enabled ? 'Countdown bar is off'
          : 'Looping example'}</p>
      </div>}
      {mode === 'title' && !value.titleCard.enabled && <p className="appearance-media-status">Title screens are off in the export.</p>}
      {mode === 'full' && plan.audioStart > 0 && <p className="muted">Song audio starts at {labelTime(plan.audioStart)} to leave room for the opening and count-in.</p>}
      {mode === 'full' && assets.openingAudio && !presentation.openingAudio.overlapSong && !plan.audioStart &&
        <p className="muted">The song starts immediately. Allow overlap to hear your opening audio.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </div>;
}
