/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const path = require('node:path');
const { hexColorOpacity } = require('../domain/brand-palette.ts');
const { normalizeVideoPresentation, videoTimeline } = require('../domain/video-presentation.ts');
const { videoLogoIntervals, videoScenes } = require('../domain/video-scene-transitions.ts');

const decimal = value => Number(value.toFixed(6)).toString();
const colorValue = color => '0x' + color.slice(1, 7);
const frameFilters = ({ width, height }) => `fps=30:start_time=0,scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`;
const frameAt = seconds => Math.ceil(seconds * 30 - 1e-7);

async function readVideoPresentation(input, duration, openAsset, probe) {
  const presentation = normalizeVideoPresentation(input.videoPresentation);
  if (presentation.openingAudio.path) presentation.openingAudio.path = await openAsset('openingAudio', presentation.openingAudio.path);
  if (presentation.logo.path) presentation.logo.path = await openAsset('logo', presentation.logo.path);
  if (presentation.titleCard.enabled && presentation.titleCard.backgroundSource === 'custom' && presentation.titleCard.backgroundPath) {
    presentation.titleCard.backgroundPath = await openAsset('titleBackground', presentation.titleCard.backgroundPath);
  }
  for (const kind of ['openingAnimation', 'closingAnimation']) {
    const animation = presentation[kind];
    if (!animation.path) continue;
    animation.path = await openAsset(kind, animation.path);
    const result = await probe(animation.path);
    animation.duration = result.duration;
    animation.hasAudio = result.hasAudio;
  }
  const lines = Array.isArray(input.lyrics) ? input.lyrics : [];
  return { presentation, timeline: videoTimeline(lines, duration, presentation, input.lyricStyle, input.bpm) };
}

function motionX(transition) {
  const direction = transition?.kind === 'slide-left' ? -1 : transition?.kind === 'slide-right' ? 1 : 0;
  return direction ? `'W*${direction}*min(1,max(0,(${decimal(transition.end)}-t)/${decimal(transition.end - transition.start)}))'` : '0';
}

function atempo(speed) {
  return speed > 2 ? `atempo=2,atempo=${decimal(speed / 2)}`
    : speed < .5 ? `atempo=0.5,atempo=${decimal(speed * 2)}` : `atempo=${decimal(speed)}`;
}

/** Append an independent, silent copy of a backdrop input and normalize its clock. */
function backdropInput(args, frame, { source, loop, color, length, offset = 0, wait = 0 }) {
  const size = `${frame.width}x${frame.height}`;
  if (!source) {
    args.push('-f', 'lavfi', '-i', `color=c=${color}:s=${size}:r=30:d=${decimal(length)}`);
    return 'setsar=1';
  }
  const extension = path.extname(source).toLowerCase();
  const moving = ['.gif', '.mp4', '.webm'].includes(extension);
  if (!moving) args.push('-loop', '1', '-framerate', '30');
  else if (loop) args.push('-stream_loop', '-1');
  if (extension === '.gif') args.push('-ignore_loop', '1');
  args.push('-an', '-i', source);
  const normalize = frameFilters(frame);
  const tail = moving && !loop ? `,tpad=stop_mode=add:stop_duration=${decimal(offset + length)}:color=${color}` : '';
  const seek = offset ? `,trim=start=${decimal(offset)},setpts=PTS-STARTPTS` : '';
  const lead = wait ? `,tpad=start_mode=clone:start_duration=${decimal(wait)}` : '';
  return normalize + tail + seek + lead;
}

/** Layer adjacent output-clock scenes over black, with the logo composited last. */
function appendVideoPresentation({ args, filters, presentation, timeline, titleFonts, footerFonts, backdrop, frame, firstInput }) {
  const audio = [];
  let video = 'songVideo', nextInput = firstInput;
  const scenes = videoScenes(timeline, presentation);
  const size = `${frame.width}x${frame.height}`;
  if (scenes.length !== 1 || scenes[0].kind !== 'song') {
    video = 'canvas';
    if (!scenes.some(scene => scene.kind === 'song')) filters.push('[songVideo]nullsink');
    filters.push(`color=c=black:s=${size}:r=30:d=${decimal(timeline.duration)}[${video}]`);
    for (const scene of scenes) {
      const { kind, start, end, visibleStart, visibleEnd, mediaStart, entrance } = scene;
      const length = end - mediaStart, span = visibleEnd - visibleStart;
      if (span <= 0) continue;
      const animation = kind === 'openingAnimation' || kind === 'closingAnimation' ? presentation[kind] : null;
      const title = kind === 'openingTitle' || kind === 'closingTitle' ? presentation.titleCard : null;
      let visual;
      if (animation) {
        const index = nextInput++;
        const speed = timeline.speeds[kind];
        args.push('-i', animation.path);
        visual = `[${index}:v:0]setpts=(PTS-STARTPTS)/${decimal(speed)},${frameFilters(frame)},tpad=stop_mode=clone:stop_duration=1`;
        if (!animation.muted && animation.hasAudio) {
          const label = kind + 'Audio';
          filters.push(`[${index}:a:0]asetpts=PTS-STARTPTS,${atempo(speed)},atrim=duration=${decimal(length)},adelay=${Math.round(mediaStart * 1000)}:all=1[${label}]`);
          audio.push(label);
        }
      } else if (title) {
        const inherited = title.backgroundSource === 'song';
        const source = inherited ? backdrop.source : title.backgroundSource === 'custom' ? title.backgroundPath : null;
        const songTime = inherited ? mediaStart - timeline.audioStart : 0;
        const media = backdropInput(args, frame, { source, loop: inherited ? backdrop.loop : title.backgroundLoop,
          color: inherited ? backdrop.color : 'black', length, offset: Math.max(0, songTime), wait: Math.max(0, -songTime) });
        // Blend each chroma sample once. In 4:2:0 drawbox blends the shared
        // chroma of neighboring pixels repeatedly and exaggerates the tint.
        const tintOpacity = title.backgroundOpacity * hexColorOpacity(title.backgroundColor);
        const tint = tintOpacity > 0
          ? `,format=yuv444p,drawbox=x=0:y=0:w=iw:h=ih:t=fill:color=${colorValue(title.backgroundColor)}@${decimal(tintOpacity)}` : '';
        const footer = footerFonts ? `,subtitles=filename=footer.ass:fontsdir=${footerFonts}` : '';
        visual = `[${nextInput++}:v:0]${media}${tint},subtitles=filename=title.ass:fontsdir=${titleFonts}${footer}`;
      } else if (kind === 'song') {
        visual = `[songVideo]trim=start_frame=${frameAt(mediaStart)},setpts=PTS-STARTPTS`;
      } else {
        visual = `color=c=black:s=${size}:r=30:d=${decimal(span)}`;
      }
      // The sole incoming layer fades/slides in over the preceding scene. Hold an
      // edge frame during a non-dissolve overlap, rather than revealing the song.
      if (kind !== 'black') {
        const before = decimal(mediaStart - visibleStart);
        // The overlay's half-open interval determines its final frame. Extend
        // the input by a guard frame for boundaries between two output ticks.
        const after = decimal(Math.max(0, span - length - Number(before)) + 1 / 30);
        // Keep subtitles on their absolute output frames through fractional song transitions.
        const lead = kind === 'song' ? `start=${frameAt(mediaStart) - frameAt(visibleStart)}` : `start_duration=${before}`;
        visual += `,trim=duration=${decimal(length)},tpad=start_mode=clone:${lead}:stop_mode=clone:stop_duration=${after}`;
      }
      const duration = entrance && (entrance.kind === 'fade' || entrance.kind === 'cross-dissolve') ? entrance.end - entrance.start : 0;
      const fade = duration ? `,fade=t=in:st=0:d=${decimal(duration)}:alpha=1` : '';
      // Start on the first frame allowed by the overlay gate, including at
      // fractional cuts. Truncation here can exhaust the source a frame early.
      const startPts = `round(${frameAt(visibleStart)}/(30*TB))`;
      filters.push(`${visual},format=yuva420p${fade},setpts=PTS-STARTPTS+${startPts}[${kind}Layer]`);
      const active = `enable='gte(t,${decimal(visibleStart)})*lt(t,${decimal(visibleEnd)})'`;
      const next = kind + 'Mix';
      filters.push(`[${video}][${kind}Layer]overlay=x=${motionX(entrance)}:y=0:eof_action=pass:repeatlast=0:${active}[${next}]`);
      video = next;
    }
  }
  const track = presentation.openingAudio;
  const audioLimit = track.overlapSong ? timeline.duration : timeline.audioStart;
  if (track.path && audioLimit > 0) {
    args.push('-vn', '-i', track.path);
    filters.push('[' + nextInput++ + ':a:0]asetpts=PTS-STARTPTS,atrim=duration=' + decimal(audioLimit) + '[openingTrack]');
    audio.push('openingTrack');
  }
  if (timeline.clicks) {
    args.push('-i', 'count-in.wav');
    filters.push('[' + nextInput++ + ':a:0]adelay=' + Math.round(timeline.clicks.start * 1000) + ':all=1[countIn]');
    audio.push('countIn');
  }
  const logo = presentation.logo;
  const logoIntervals = videoLogoIntervals(scenes, logo);
  if (logo.path && logo.opacity > 0 && logoIntervals.length) {
    args.push('-i', logo.path);
    const width = Math.round(frame.width * logo.width / 100);
    const height = Math.round(frame.height * (100 - Math.max(0, logo.marginY)) / 100);
    const marginX = Math.round(frame.width * logo.marginX / 100), marginY = Math.round(frame.height * logo.marginY / 100);
    const x = logo.corner.endsWith('right') ? `W-w-(${marginX})` : String(marginX);
    const y = logo.corner.startsWith('bottom') ? `H-h-(${marginY})` : String(marginY);
    const active = logoIntervals.map(({ start, end }) => `gte(t,${decimal(start)})*lt(t,${decimal(end)})`).join('+');
    filters.push(`[${nextInput}:v:0]scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1,format=rgba,colorchannelmixer=aa=${decimal(logo.opacity)}[logo]`);
    filters.push(`[${video}][logo]overlay=x=${x}:y=${y}:enable='${active}'[withLogo]`);
    video = 'withLogo';
  }
  return { video, audio };
}

module.exports = { appendVideoPresentation, backdropInput, readVideoPresentation, decimal };
