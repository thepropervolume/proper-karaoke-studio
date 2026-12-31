import { audioSectionsFrom, applyAudioSections, presetVideoOptions, readAudioSections, videoSectionsFrom, type AudioSections } from '../domain/production-settings';
import { flushSync } from 'react-dom';
import { songMetadata as pickMetadata, type SongMetadata } from '../domain/song-metadata';
import { SongDetails } from './SongDetails';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from 'react';
import { KaraFunPlayer as KaraokePlayer, type KaraFunPlayerEvent as KaraokePlayerEvent, type KaraFunStemSource as KaraokeStemSource } from '../shared/from-booth/display/karafun-player';
import { paintKaraFunLyrics } from '../shared/from-booth/display/karafun-lyrics';
import { newLyricLines, toRenderTiming, type LyricLine, type StudioProject, type StudioRole, type StudioStem } from '../domain/project';
import type { ExportFormat, ExportProgress } from '../domain/export-formats';
import { ExportChoices, exportProgressLabel } from './ExportChoices';
import { completeTimingSession, completedDraftWords, normalizeWordTimingDrafts, recordTimingTap, splitLineWords, startTimingSession,
  stepTimingHistory, timingPosition, type CaptureMode, type TimingField, type TimingSession, type WordTimingDrafts } from '../domain/manual-timing';
import { canonicalTimingMarker, displayTimingMarker, editCueText, editLyricTimingText, lyricTimingInput, lyricTimingTokens } from '../domain/lyric-timing-text';
import { DEFAULT_SYLLABLE_MARKER } from '../domain/syllable-marker';
import { suggestLyricSyllables } from '../domain/lyric-syllables';
import { replaceLyrics, type LyricHit } from '../domain/lyric-search';
import { copyBlocks, pasteBlocks, removeBlocks, type BlockClipboard, type BlockRef } from '../domain/waveform-selection';
import { LyricSearch } from './LyricSearch';
import { shiftLyricTimings } from '../domain/shift-lyrics';
import { mapCueTime, type WaveformTimingEdit } from '../domain/waveform-timing';
import { separatedStemRole } from '../domain/separated-stem-role';
import { parseLyricsFile } from '../domain/lyrics-formats';
import { formatLyricText, readLyricVersions, type LyricFormatOptions, type LyricVersion } from '../domain/lyric-format';
import { alignmentLinesToReview, applyForcedAlignment } from '../domain/forced-alignment';
import { applyFlaggedAlignment } from '../domain/apply-flagged-alignment';
import { normalizeFlaggedCueIds, pruneAlignmentReview, reviewAuditionSpan, updateAlignmentReview, type AlignmentReview } from '../domain/alignment-review';
import { applyLyricLineSplit, planLyricLineSplit } from '../domain/split-lyric-line';
import { mergeAdjacentCues, removeLyricCue } from '../domain/cue-edits';
import { reorderLyricCue } from '../domain/reorder-lyric-cue';
import { insertLyricCue } from '../domain/insert-lyric-cue';
import { copyLyricWord, deleteLyricWord, editLyricWord, placeLyricWord, type LyricWordClipboard, type LyricWordRef } from '../domain/word-edits';
import { chooseAlignmentStem, isIsolatedAlignmentStem } from '../domain/alignment-source';
import { contiguousCueSelection, cueFromPlayhead, type LyricSyncSelection } from '../domain/lyric-sync-scope';
import { alignmentEngines } from '../domain/alignment-engines';
import { defaultLyricStyle, lyricFonts, normalizeLyricStyle, applyLyricAppearance, captureSingerAppearance, singerLyricColors, updateSingerAppearance, type LyricStyle } from '../domain/lyric-style';
import { defaultBrandPalette, hexColorOverBlack, type BrandPalette } from '../domain/brand-palette';
import type { AppearanceBundle } from '../domain/appearance-presets';
import { activeSingerCount, getLyricSinger, getStudioSinger, normalizeSingers, singerSlots, type LyricSinger, type StudioSinger } from '../domain/singers';
import { normalizeTitleCard, normalizeVideoPresentation, type VideoPresentation } from '../domain/video-presentation';
import { defaultVideoExportOptions, maxLyricOffsetMs, normalizeVideoExportOptions, offsetExportLyrics,
  videoQualities, videoResolutions, type VideoExportOptions } from '../domain/video-export-options';
import { DEFAULT_LYRIC_FORMAT_OPTIONS } from '../domain/lyric-format';
import { studioShortcutForEvent, studioShortcutHint, type StudioShortcutAction } from '../domain/studio-shortcuts';
import { CdgPlayer } from '../domain/cdg';
import { CdgPreview } from './CdgPreview';
import { WaveformTimeline } from './WaveformTimeline';
import { StudioIcon, type StudioIconName } from './StudioIcon';
import { WorkspaceSeparator, defaultInspectorWidth, inspectorMax, minInspectorWidth } from './WorkspaceSeparator';
import { VoiceRecorder } from './VoiceRecorder';
import { SongUrlImportDialog } from './SongUrlImportDialog';
import { ProcessingProgress, StemSeparationProgress } from './StemSeparationProgress';
import { StudioTooltip } from './StudioTooltip';
import { useProjectHistory } from './useProjectHistory';
import { appearancePreviewMode, appearanceSectionLabel, type AppearanceSectionId } from './appearance-sections';
import { PreferencesDialog, preferenceError, type StudioPreferenceSection } from './PreferencesDialog';
import { StudioUpdateNotice, useStudioUpdates } from './StudioUpdates';
import { useStudioShortcuts } from './useStudioShortcuts';
import { BrandPaletteSettings, LyricAppearanceFields } from './LyricAppearance';
import { BrandPaletteContext, ColorControl, ColorSwatch } from './AppearanceColorControl';
import { AppearanceDisclosure } from './AppearanceDisclosure';
import { VisualSettingsPanel } from './VisualSettingsPanel';
import { AppearancePresetControls, paletteMemoryKey } from './AppearancePresetControls';
import { CueSingerSelect, SingersControl } from './SingersControl';
import { SingerAssignmentDialog } from './SingerAssignmentDialog';
import { WordEditDialog } from './WordEditDialog';
import { useCueSheetReorder } from './useCueSheetReorder';
import { appearanceKey, readAppearance, type Appearance } from './studio-appearance';
import { paintStudioBars } from './lyric-bars';
import { BackdropPreview } from './BackdropPreview';
import { VideoPresentationFields, type PresentationAsset } from './VideoPresentationDialog';
import { PreviewLogo, VideoPreview } from './VideoPreview';
import { animationDuration, usePresentationUrl } from './video-media';
import { ProjectFilesDialog, useProjectPreviewFont, type ProjectFileIssue } from './project-media';
import { LyricFormatFields } from './LyricFormatFields';
import { LyricLookup } from './LyricLookup';
import { LyricSyncSection, type LyricSyncSectionValue } from './LyricSyncSection';
import { SyllableBoundaryEditor } from './SyllableBoundaryEditor';
import { version } from '../../package.json';
import markDark from '../../assets/branding/icon-dark.svg';
import markLight from '../../assets/branding/icon-light.svg';

const roles: StudioRole[] = ['instrumental', 'lead', 'backing', 'other'];
const allAudible = { instrumental: 1, lead: 1, backing: 1, other: 1 } as const;
const seconds = (value: number) => Math.floor(value / 60) + ':' + (value % 60).toFixed(1).padStart(4, '0');
const basename = (value: string) => value.split(/[\\/]/).at(-1);

const normalizedCueText = (value: string) => value.split(/\r\n|\r|\n/).map(line => line.trim()).filter(Boolean).join('\n');
const versionLabel = (version: LyricVersion, index: number) => [
  'Version ' + (index + 1), [version.artist, version.track].filter(Boolean).join(' – '), version.album,
  version.duration ? seconds(version.duration) : '',
].filter(Boolean).join(' · ');

const workspaces = [
  { id: 'audio', label: 'Audio Stems', icon: 'audio' },
  { id: 'lyrics', label: 'Lyrics', icon: 'lyrics' },
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'export', label: 'Export', icon: 'export' },
] as const;
type Workspace = typeof workspaces[number]['id'];
type SongBackdrop = { url: string; path: string; motion: boolean };
type VisualSettingsDraft = {
  video: VideoExportOptions; audio?: AudioSections;
  style: LyricStyle; presentation: VideoPresentation;
  backdrop: SongBackdrop | null; loop: boolean; palette?: BrandPalette; session: symbol;
};

function sameVisualSettings(left: Omit<VisualSettingsDraft, 'session'>, right: Omit<VisualSettingsDraft, 'session'>) {
  const values = (visuals: Omit<VisualSettingsDraft, 'session'>) =>
    [visuals.style, visuals.presentation, visuals.backdrop?.path ?? null, visuals.loop, visuals.palette, visuals.video, visuals.audio];
  return JSON.stringify(values(left)) === JSON.stringify(values(right));
}

async function previewSongBackdrop(path?: string | null): Promise<SongBackdrop | null> {
  if (!path) return null;
  // Keep the link available for Locate Files when a local preview cannot load.
  return window.studio.registerBackground(path)
    .then(media => ({ path, ...media }))
    .catch(() => ({ path, url: '', motion: false }));
}

const panelWidthKey = 'tpv-studio-inspector-width';

function readInspectorWidth() {
  try {
    const stored = Number(window.localStorage.getItem(panelWidthKey));
    if (Number.isFinite(stored) && stored >= minInspectorWidth) return stored;
  } catch { /* Preferences remain usable for this session. */ }
  return defaultInspectorWidth;
}

function IconButton({ icon, label, hint = label, onClick, disabled, disabledReason, marked, className = '' }: {
  icon: StudioIconName; label: string; hint?: string; onClick(): void; disabled?: boolean; disabledReason?: string;
  marked?: boolean; className?: string;
}) {
  const button = <button type="button" className={'icon-button ' + className} aria-label={label}
    data-tip={disabled ? undefined : hint} disabled={disabled} onClick={onClick}>
    <StudioIcon name={icon} />
    {marked && <span className="media-selected" aria-hidden="true"><StudioIcon name="check" /></span>}
  </button>;
  return disabled && disabledReason ? <span className="disabled-button-target" tabIndex={0}
    aria-description={disabledReason} data-tip={disabledReason}>{button}</span> : button;
}

function TrackName({ title, artist, disabled, titleInput, onTitle, onArtist, onEditing }: {
  title: string; artist: string; disabled: boolean; titleInput: RefObject<HTMLButtonElement | null>;
  onTitle(value: string): void; onArtist(value: string): void; onEditing(value: boolean): void;
}) {
  const [editing, setEditing] = useState<'title' | 'artist'>();
  useEffect(() => { onEditing(Boolean(editing)); }, [editing, onEditing]);
  const [value, setValue] = useState('');
  const artistButton = useRef<HTMLButtonElement>(null);
  const begin = (field: 'title' | 'artist') => { setValue(field === 'title' ? title : artist); setEditing(field); };
  const finish = (field: 'title' | 'artist') => {
    if (disabled) { setEditing(undefined); return; }
    if (field === 'title') onTitle(value.trim());
    else onArtist(value.trim());
    setEditing(undefined);
  };
  const editor = (field: 'title' | 'artist') => {
    const label = field === 'title' ? 'Song title' : 'Artist';
    return editing === field ? <input type="text" aria-label={label} autoFocus
      value={value} disabled={disabled}
      onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)}
      onBlur={() => finish(field)} onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        if (event.key === 'Enter') finish(field);
        else setEditing(undefined);
        requestAnimationFrame(() => (field === 'title' ? titleInput : artistButton).current?.focus());
      }} />
      : <button className={'track-name-button ' + field} type="button" disabled={disabled} ref={field === 'title' ? titleInput : artistButton}
        onClick={() => begin(field)} aria-label={'Edit ' + label.toLowerCase()}
        data-tip={(field === 'title' ? title : artist) || 'Edit ' + label.toLowerCase()}>
        {field === 'title' ? title || 'Untitled Project' : artist || 'Add artist'}
      </button>;
  };
  return <div className="track-name">{editor('title')}<span className="track-byline"><em>by</em>{editor('artist')}</span></div>;
}

const timingSpeeds = [1, 0.85, 0.75, 0.6, 0.5] as const;
type TimingSpeed = typeof timingSpeeds[number];

function TimingSpeedSelect({ value, disabled, onChange }: {
  value: TimingSpeed; disabled?: boolean; onChange(value: TimingSpeed): void;
}) {
  return <label className="timing-speed-control" data-tip="Slow down preview audio while capturing lyric timing. Cue timestamps follow the original song.">
    <span>Timing speed</span>
    <select aria-label="Timing speed" value={value} disabled={disabled}
      onChange={event => {
        const speed = timingSpeeds.find(option => option === Number(event.target.value));
        if (speed !== undefined) onChange(speed);
      }}>
      {timingSpeeds.map(speed => <option key={speed} value={speed}>{Math.round(speed * 100)}%</option>)}
    </select>
  </label>;
}

async function mediaDuration(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    const dispose = () => {
      audio.onloadedmetadata = null; audio.onerror = null;
      audio.removeAttribute('src'); audio.load();
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = audio.duration;
      dispose();
      if (Number.isFinite(duration) && duration > 0) resolve(duration);
      else reject(new Error('KaraStudio could not read the length of this audio file. Try exporting it as WAV or MP3.'));
    };
    audio.onerror = () => {
      dispose();
      reject(new Error('KaraStudio could not open this audio file for preview. Check whether the file is available locally.'));
    };
    audio.src = url;
  });
}

export function App() {
  const player = useRef<KaraokePlayer | null>(null), generation = useRef('');
  const timingSessionRef = useRef<TimingSession | null>(null);
  const captureBar = useRef<HTMLDivElement>(null);
  const [timingSpeed, setTimingSpeed] = useState<TimingSpeed>(1);
  const linesRef = useRef<LyricLine[]>([]);
  const canvas = useRef<HTMLCanvasElement | null>(null), stemRef = useRef<StudioStem[]>([]);
  const stemVolumeBeforeMute = useRef(new Map<string, number>());
  // Dropped files remain playable if their removal is undone during this project.
  const projectBlobUrls = useRef(new Set<string>());
  const resetProjectHistory = useRef(() => {});
  const [stems, setStems] = useState<StudioStem[]>([]);
  const separationJob = useRef('');
  const [separationProgress, setSeparationProgress] = useState<(StudioSeparationProgress & { started: number }) | null>(null);
  const [syncProgress, setSyncProgress] = useState<{ message: string; progress?: number; flagged?: boolean } | null>(null);
  const [separationResult, setSeparationResult] = useState<{ files: string[]; roles?: Record<string, StudioRole>; outputDirectory: string; adapter: SeparatorAdapter } | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>('audio');
  const [appearance, setAppearance] = useState(readAppearance);
  const [hideNavigation, setHideNavigation] = useState(false);
  const [hideInspector, setHideInspector] = useState(false);
  const [storedInspectorWidth, setInspectorWidth] = useState(readInspectorWidth);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [visualDraft, setVisualDraft] = useState<VisualSettingsDraft | null>(null);
  const visualSettingsOpen = workspace === 'appearance' && visualDraft !== null;
  const [activeAppearanceSection, setAppearanceSection] = useState<AppearanceSectionId | null>('lyricStyle');
  const appearanceContent = useRef<HTMLDivElement>(null);
  const [projectLyricStyle, setLyricStyle] = useState(defaultLyricStyle);
  const lyricStyle = visualSettingsOpen ? visualDraft.style : projectLyricStyle;
  const [freshAppearance, setFreshAppearance] = useState<AppearanceBundle>({});
  const [draftOpen, setDraftOpen] = useState(true);
  const inspectorMaximum = inspectorMax(viewportWidth);
  const inspectorWidth = Math.min(inspectorMaximum, storedInspectorWidth);
  const [alignmentStemOverride, setAlignmentStemOverride] = useState('');
  const alignmentSources = useMemo(() => stems.filter(stem => stem.path && stem.url), [stems]);
  const alignmentSource = chooseAlignmentStem(alignmentSources, alignmentStemOverride);
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [singers, setSingers] = useState<StudioSinger[]>([]);
  const [singersOpen, setSingersOpen] = useState(false);
  const [singerAssignmentOpen, setSingerAssignmentOpen] = useState(false);
  const singerAssignmentTrigger = useRef<HTMLButtonElement>(null);
  const singerCount = activeSingerCount(lines, singers);
  const editableSingers = singerCount > 1
    ? singerSlots.slice(0, singerCount).map(slot => getStudioSinger(slot, singers, lyricStyle.highlightColor, lyricStyle.singerColors))
    : singers;
  const [alignmentReview, setAlignmentReview] = useState<AlignmentReview>(() => new Map());
  const [flaggedCueIds, setFlaggedCueIds] = useState<ReadonlySet<string>>(() => new Set());
  const reviewAudition = useRef<{ line: LyricLine; generation: string; timer?: number } | null>(null);
  const [auditionedCueId, setAuditionedCueId] = useState<string>();
  const [songMetadata, setSongMetadata] = useState<SongMetadata>({});
  const [title, setTitle] = useState(''), [artist, setArtist] = useState('');
  const [position, setPosition] = useState(0), [duration, setDuration] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(0);
  const [waveform, setWaveform] = useState<{ peaks: Float32Array; duration: number; source: string } | null>(null);
  const [playing, setPlaying] = useState(false), [volume, setVolume] = useState(0.8);
  const [countIn, setCountIn] = useState<{ position: number; running: boolean } | null>(null);
  const countInFrame = useRef<number | null>(null);
  const [editingTrack, setEditingTrack] = useState(false);
  const [lyricsDraft, setLyricsDraft] = useState('');
  const [timingSession, setTimingSession] = useState<TimingSession | null>(null);
  const timing = timingSession !== null;
  const timingTarget = timingSession?.targets[timingSession.cursor];
  const [wordTimingDrafts, setWordTimingDrafts] = useState<WordTimingDrafts>({});
  const [selectedCueId, setSelectedCueId] = useState<string>();
  const [selectedWord, setSelectedWord] = useState<LyricWordRef>();
  const [wordEditor, setWordEditor] = useState<{ target: LyricWordRef; line: LyricLine; text: string; syllable: boolean; returnFocus?: HTMLElement }>();
  const wordClipboard = useRef<LyricWordClipboard | BlockClipboard | null>(null);
  const [searchRequest, setSearchRequest] = useState(0);
  const [searchPosition, setSearchPosition] = useState<{ at: number }>();
  const searchButton = useRef<HTMLButtonElement>(null);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [syncSectionOpen, setSyncSectionOpen] = useState(false);
  const [shiftAmount, setShiftAmount] = useState(250);
  const [shiftScope, setShiftScope] = useState<'all' | 'line' | 'selection'>('all');
  const [cueSelection, setCueSelection] = useState(new Set<string>());
  const cueSelectionAnchor = useRef<string | undefined>(undefined);
  const [expandedWordCues, setExpandedWordCues] = useState<Set<string>>(() => new Set());
  const [compactCueSheet, setCompactCueSheet] = useState(false);
  const [timelineCue, setTimelineCue] = useState<{ id: string; focusInput?: boolean; focusCue?: boolean; focusReorder?: boolean; edge?: TimingField; wordIndex?: number }>();
  const cueScrollRef = useRef<HTMLDivElement>(null);
  const timelineCueRef = useRef<HTMLElement>(null);
  const [draftPending, setDraftPending] = useState(false);
  const [lyricFormatOverride, setLyricFormatOverride] = useState<LyricFormatOptions | null>(null);
  const [lyricVersions, setLyricVersions] = useState<{ name: string; items: LyricVersion[] } | null>(null);
  const [lyricLookupProject, setLyricLookupProject] = useState(0);
  const [status, setStatus] = useState('Create a project by importing audio stems.');
  const [error, setError] = useState('');
  const [audioSettings, setAudioSettings] = useState<AudioSections>();
  const [profile, setSettings] = useState<StudioSettings>({
    ...defaultVideoExportOptions,
    ffmpegPath: 'ffmpeg', separatorAdapter: 'audio-separator', separatorExecutable: 'audio-separator', separatorModel: 'UVR-MDX-NET-Inst_HQ_3.onnx',
    lyricAlignerExecutable: '', alignmentEngine: 'whisperx', alignmentLanguage: 'en', lyricFormat: DEFAULT_LYRIC_FORMAT_OPTIONS,
    uvrModelsPath: '', ensembleModels: [], backingModel: '', notifications: 'all', updateMode: 'notify', syllableMarker: DEFAULT_SYLLABLE_MARKER,
  });
  const settings = useMemo(() => applyAudioSections(profile, audioSettings ?? {}), [profile, audioSettings]);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const aligner = alignmentEngines[settings.alignmentEngine];
  const [settingsOpen, setSettingsOpen] = useState(false), [busy, setBusy] = useState(false);
  const [settingsSection, setSettingsSection] = useState<StudioPreferenceSection>('tools');
  const updates = useStudioUpdates();
  const [shortcuts, saveShortcuts] = useStudioShortcuts();
  const [voiceRecorderOpen, setVoiceRecorderOpen] = useState(false);
  const [songImportOpen, setSongImportOpen] = useState(false);
  const songImportReturnFocus = useRef<HTMLElement | null>(null);
  const songTitleInput = useRef<HTMLButtonElement>(null);
  const [cdgPath, setCdgPath] = useState<string | null>(null);
  const [decodedCdg, setDecodedCdg] = useState<CdgPlayer | null>(null);
  const [projectBackdrop, setBackground] = useState<SongBackdrop | null>(null);
  const [projectBackdropLoop, setBackgroundLoop] = useState(true);
  const background = visualSettingsOpen ? visualDraft.backdrop : projectBackdrop;
  const backgroundLoop = visualSettingsOpen ? visualDraft.loop : projectBackdropLoop;
  const [projectPalette, setProjectPalette] = useState<BrandPalette>();
  const [fallbackPalette, setFallbackPalette] = useState(defaultBrandPalette);
  const [projectPresentation, setVideoPresentation] = useState(() => normalizeVideoPresentation());
  const videoPresentation = visualSettingsOpen ? visualDraft.presentation : projectPresentation;
  const previewMode = visualSettingsOpen ? appearancePreviewMode(activeAppearanceSection) : undefined;
  const videoPreviewOwnsPlayback = previewMode === 'full';
  const [videoExportOptions, setVideoExportOptions] = useState(defaultVideoExportOptions);
  const lyricOffset = videoExportOptions.lyricOffsetMs;
  const [offsetDraft, setOffsetDraft] = useState<string>();
  const projectVisuals = useMemo(() => ({
    style: projectLyricStyle, presentation: projectPresentation, backdrop: projectBackdrop,
    loop: projectBackdropLoop, palette: projectPalette, video: videoExportOptions, audio: audioSettings,
  }), [projectLyricStyle, projectPresentation, projectBackdrop, projectBackdropLoop, projectPalette, videoExportOptions, audioSettings]);
  const visualChangesPending = visualSettingsOpen && !sameVisualSettings(visualDraft, projectVisuals);
  const [exportFormats, setExportFormats] = useState<ExportFormat[]>();
  const [exportProgress, setExportProgress] = useState<ExportProgress>();
  const [exportResults, setExportResults] = useState<Partial<Record<ExportFormat, ExportProgress['state']>>>({});
  const exporting = useRef(false);
  const [assetRevision, setAssetRevision] = useState(0);
  const [projectFilesOpen, setProjectFilesOpen] = useState(false);
  const [projectFilesError, setProjectFilesError] = useState('');
  const presentationLogo = usePresentationUrl(videoPresentation.logo.path, 'logo', assetRevision);
  const openingTrack = usePresentationUrl(videoPresentation.openingAudio.path, 'openingAudio', assetRevision);
  const openingAnimation = usePresentationUrl(videoPresentation.openingAnimation.path, 'animation', assetRevision);
  const closingAnimation = usePresentationUrl(videoPresentation.closingAnimation.path, 'animation', assetRevision);
  const titleBackgroundPath = videoPresentation.titleCard.backgroundSource === 'custom' ? videoPresentation.titleCard.backgroundPath : null;
  const titleBackground = usePresentationUrl(titleBackgroundPath, 'titleBackground', assetRevision);
  const [openedProject, setOpenedProject] = useState<(StudioProjectOrigin & { snapshot: string | null }) | null>(null);
  const [projectTransition, setProjectTransition] = useState(true);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryEntries, setRecoveryEntries] = useState<StudioRecoveryEntry[]>([]);
  const [recoveryError, setRecoveryError] = useState('');
  const initialProjectChecked = useRef(false);
  const [externalProject, setExternalProject] = useState<string | null>(null);

  useEffect(() => {
    try { window.localStorage.setItem(appearanceKey, JSON.stringify(appearance)); } catch { /* Session-only appearance. */ }
  }, [appearance]);
  useEffect(() => {
    const resize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const resizeInspector = (value: number) => {
    const next = Math.min(inspectorMaximum, Math.max(minInspectorWidth, Math.round(value)));
    setInspectorWidth(next);
    try { window.localStorage.setItem(panelWidthKey, String(next)); } catch { /* Session-only size. */ }
  };

  const cancelCountIn = useCallback(() => {
    if (countInFrame.current !== null) cancelAnimationFrame(countInFrame.current);
    countInFrame.current = null;
    setCountIn(null);
  }, []);
  const groupedHistoryInput = useRef<Element | null>(null);
  const cancelReviewAudition = useCallback(() => {
    const audition = reviewAudition.current;
    if (!audition) return false;
    reviewAudition.current = null;
    window.clearTimeout(audition.timer);
    player.current?.pause(audition.generation);
    setAuditionedCueId(undefined);
    return true;
  }, []);
  useLayoutEffect(() => {
    if (!videoPreviewOwnsPlayback) return;
    cancelReviewAudition();
    cancelCountIn();
    if (generation.current) player.current?.pause(generation.current);
    setPlaying(false);
  }, [videoPreviewOwnsPlayback, cancelCountIn, cancelReviewAudition]);
  useEffect(() => {
    player.current = new KaraokePlayer({ onEvent(event: KaraokePlayerEvent) {
      if (event.generation !== generation.current) return;
      if (event.type === 'timeline') {
        setPosition(event.position);
        setPlaybackDuration(event.duration);
        setPlaying(player.current?.snapshot()?.status === 'playing');
      }
      if (event.type === 'ended') setPlaying(false);
      if (event.type === 'error') { setError(event.message); setPlaying(false); }
      if (event.type === 'output-error') {
        setError('Audio output is unavailable. Check your system audio output, then press Play to retry.');
        setPlaying(false);
      }
    } });
    const timer = window.setInterval(() => {
      const snapshot = player.current?.snapshot();
      if (generation.current && snapshot?.generation === generation.current && snapshot.ready) { setPosition(snapshot.position); setPlaybackDuration(snapshot.duration); setPlaying(snapshot.status === 'playing'); }
    }, 150);
    return () => {
      if (countInFrame.current !== null) cancelAnimationFrame(countInFrame.current);
      window.clearTimeout(reviewAudition.current?.timer);
      reviewAudition.current = null;
      window.clearInterval(timer);
      void player.current?.dispose();
      for (const url of projectBlobUrls.current) URL.revokeObjectURL(url);
      if (background?.url.startsWith('blob:')) URL.revokeObjectURL(background.url);
    };
  }, []);

  useEffect(() => window.studio.onSeparationProgress(progress => {
    if (separationJob.current !== progress.job) return;
    setSeparationProgress(current => current ? { ...progress, started: current.started } : current);
  }), []);
  useEffect(() => { linesRef.current = lines; }, [lines]);
  useEffect(() => {
    // Manual timing remains reversible until Finish. A canceled session restores the original cue objects.
    if (!timing) setAlignmentReview(current => pruneAlignmentReview(lines, current));
    setFlaggedCueIds(current => {
      if (!current.size) return current;
      const remaining = lines.filter(line => current.has(line.id));
      return remaining.length === current.size ? current : new Set(remaining.map(line => line.id));
    });
    if (reviewAudition.current && !lines.includes(reviewAudition.current.line)) cancelReviewAudition();
  }, [lines, timing, cancelReviewAudition]);
  useLayoutEffect(() => {
    const inspector = cueScrollRef.current;
    const row = timelineCueRef.current;
    if (!inspector || !row) return;
    if (timelineCue?.focusReorder) {
      row.scrollIntoView({ block: 'nearest' });
      row.querySelector<HTMLButtonElement>('.cue-reorder-handle')?.focus({ preventScroll: true });
      return;
    }
    // Wait until the workspace and its expanded timing fields have been rendered.
    inspector.scrollTop += row.getBoundingClientRect().top - inspector.getBoundingClientRect().top - 8;
    if (timelineCue?.focusInput) {
      const selector = timelineCue.edge
        ? `[data-timing-edge="${timelineCue.edge}"][data-word-index="${timelineCue.wordIndex ?? ''}"]` : '.cue-text';
      row.querySelector<HTMLInputElement>(selector)?.focus({ preventScroll: timelineCue.edge === undefined });
    } else if (timelineCue?.focusCue) row.focus({ preventScroll: true });
  }, [timelineCue]);
  useLayoutEffect(() => {
    if (timing) captureBar.current?.focus({ preventScroll: true });
  }, [timing]);
  const renderTiming = useMemo(() => toRenderTiming(lines, duration, lyricStyle, singers), [lines, duration, lyricStyle, singers]);
  const previewOffset = visualSettingsOpen ? visualDraft.video.lyricOffsetMs : lyricOffset;
  const videoPreviewLines = useMemo(() => {
    const offset = previewOffset;
    return Number.isInteger(offset) && Math.abs(offset) <= maxLyricOffsetMs ? offsetExportLyrics(lines, offset) : lines;
  }, [lines, previewOffset]);
  const cdgPlayer = lines.length ? null : decodedCdg;
  const previewDuration = Math.max(duration, playbackDuration) || cdgPlayer?.durationSeconds || 0;
  const livePosition = useCallback(() => {
    const snapshot = player.current?.snapshot();
    return generation.current && snapshot?.generation === generation.current && snapshot.ready ? snapshot.position : undefined;
  }, []);
  const customFontPath = lyricStyle.font === 'custom' ? lyricStyle.customFont?.path : undefined;
  const lyricPreviewFont = useProjectPreviewFont(customFontPath, 'Studio Project Font',
    lyricFonts[lyricStyle.font === 'custom' ? 'sans' : lyricStyle.font].family, assetRevision);
  const previewFont = lyricPreviewFont.family;
  const footerFontPath = videoPresentation.titleCard.footerFont === 'custom' ? videoPresentation.titleCard.footerCustomFont?.path : undefined;
  const footerPreviewFont = useProjectPreviewFont(footerFontPath, 'KaraStudio Footer Font', lyricFonts.serif.family, assetRevision);
  const projectFileIssues = useMemo(() => {
    const result: ProjectFileIssue[] = stems.filter(stem => stem.path && !stem.url).map(stem => ({
      id: 'audio-' + stem.id, kind: 'audio', stemId: stem.id, label: 'Audio stem · ' + stem.name, path: stem.path,
    }));
    const add = (kind: Exclude<ProjectFileIssue['kind'], 'audio'>, label: string, path?: string | null, fallback?: string) => {
      if (path) result.push({ id: kind, kind, path, label, fallback });
    };
    if (!decodedCdg) add('cdg', 'CD+G graphics', cdgPath);
    if (background && !background.url) add('songBackdrop', 'Song backdrop', background.path);
    if (lyricPreviewFont.missing) add('lyricFont', 'Lyric font', customFontPath, 'Singer preview uses Liberation Sans.');
    if (footerPreviewFont.missing) add('footerFont', 'Title footer font', footerFontPath, 'Video preview uses Liberation Serif for the footer.');
    if (presentationLogo?.missing) add('logo', 'Overlay logo', videoPresentation.logo.path);
    if (openingTrack?.missing) add('openingAudio', 'Opening audio', videoPresentation.openingAudio.path);
    if (openingAnimation?.missing) add('openingAnimation', 'Opening animation', videoPresentation.openingAnimation.path);
    if (closingAnimation?.missing) add('closingAnimation', 'Closing animation', videoPresentation.closingAnimation.path);
    if (titleBackground?.missing) add('titleBackground', 'Title screen backdrop', titleBackgroundPath);
    return result;
  }, [stems, decodedCdg, cdgPath, background, lyricPreviewFont.missing, customFontPath, footerPreviewFont.missing, footerFontPath,
    presentationLogo?.missing, openingTrack?.missing, videoPresentation.openingAudio.path, openingAnimation?.missing, closingAnimation?.missing, titleBackground?.missing, titleBackgroundPath,
    videoPresentation.logo.path, videoPresentation.openingAnimation.path, videoPresentation.closingAnimation.path]);
  useEffect(() => {
    const paint = () => {
      const layer = canvas.current;
      if (!layer) return;
      paintKaraFunLyrics(layer, renderTiming, countIn?.position ?? position, {
        fontFamily: '"' + previewFont + '", sans-serif',
        respectPageColors: true, outlineColor: lyricStyle.outlineColor,
      });
      paintStudioBars(layer, renderTiming.bars, position);
    };
    paint();
    const observer = new ResizeObserver(paint);
    if (canvas.current) observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [renderTiming, position, countIn, previewFont, lyricStyle, lyricPreviewFont.status, previewMode, cdgPlayer]);

  const loadStems = useCallback(async (next: StudioStem[], projectDuration?: number, preservePosition = false) => {
    const previousPosition = preservePosition ? player.current?.snapshot()?.position ?? 0 : 0;
    cancelReviewAudition();
    cancelCountIn();
    player.current?.stop();
    setWaveform(null);
    setPlaying(false); setError('');
    stemRef.current = next;
    setStems(next);
    const songDuration = projectDuration ?? Math.max(0, ...next.map(item => item.durationSeconds));
    setPlaybackDuration(0);
    setDuration(songDuration); setPosition(Math.min(songDuration, previousPosition));
    const inputs: KaraokeStemSource[] = next.flatMap((stem, index) =>
      stem.url ? [{ id: index + 1, role: stem.role, voice: stem.voice || stem.name, src: stem.url }] : []);
    setAlignmentStemOverride(current => next.some(stem => stem.id === current && stem.path && stem.url) ? current : '');
    if (!inputs.length) {
      generation.current = '';
      setStatus(next.length ? 'No audio stems are available for preview.' : 'Import audio stems to begin.');
      return;
    }
    const id = crypto.randomUUID();
    generation.current = id;
    setStatus('Preparing stems for preview…');
    try {
      await player.current!.load({
        generation: id, stems: inputs, durationSeconds: songDuration, volume, outputId: '',
        mix: allAudible, stemVolumes: Object.fromEntries(inputs.map(input => [input.id, next[input.id - 1].volume])),
      });
      if (generation.current !== id) return;
      if (previousPosition > 0) await player.current?.seek(id, Math.min(songDuration, previousPosition));
      if (generation.current !== id) return;
      const reference = inputs.find(input => input.role === 'lead') ?? inputs[0];
      const peaks = player.current?.waveform(id, reference.id);
      setWaveform(peaks ? { ...peaks, source: next[reference.id - 1].name } : null);
      setStatus(inputs.length + ' stem' + (inputs.length === 1 ? '' : 's') + ' ready · ' + seconds(songDuration));
    } catch (cause) {
      if (generation.current !== id) return;
      setError(cause instanceof Error ? cause.message : String(cause)); setStatus('Could not prepare the audio.');
    }
  }, [cancelCountIn, cancelReviewAudition, volume]);

  const applyProject = useCallback(async ({ project, origin, lyricsDraft: draft }: StudioRecoveryDraft, restored = false) => {
    // Missing sources retain their project references and only the available stems enter playback.
    const media = await Promise.all(project.stems.map(async stem => ({
      ...stem, url: await window.studio.registerMedia(stem.path).catch(() => ''),
    })));
    const image = await previewSongBackdrop(project.backgroundPath);
    const source = project.importedCdg ?? null;
    const graphics = source ? await window.studio.readCdg(source).then(bytes => new CdgPlayer(bytes)).catch(() => null) : null;
    for (const url of projectBlobUrls.current) URL.revokeObjectURL(url);
    projectBlobUrls.current.clear();
    stemVolumeBeforeMute.current.clear();
    resetProjectHistory.current();
    setVisualDraft(null);
    setTitle(project.title);
    setArtist(project.artist);
    setSongMetadata(pickMetadata(project));
    setSearchRequest(0);
    setSearchPosition(undefined);
    setOffsetDraft(undefined);
    setVideoExportOptions(normalizeVideoExportOptions(project.videoExportOptions));
    setAudioSettings(project.audioSettings);
    setLines(project.lyrics);
    setSingers(project.singers ?? []);
    setSingersOpen(false);
    setSingerAssignmentOpen(false);
    setAlignmentReview(new Map());
    setFlaggedCueIds(new Set(project.flaggedCueIds));
    setWordTimingDrafts(project.wordTimingDrafts ?? {});
    setSelectedCueId(undefined);
    setSelectedWord(undefined);
    setWordEditor(undefined);
    setSyncSectionOpen(false);
    setCueSelection(new Set());
    cueSelectionAnchor.current = undefined;
    setAlignmentStemOverride('');
    setExpandedWordCues(new Set());
    setTimelineCue(undefined);
    setLyricFormatOverride(null);
    setLyricVersions(null);
    setLyricLookupProject(current => current + 1);
    setLyricStyle(normalizeLyricStyle(project.lyricStyle));
    draft ??= project.lyricsDraft ?? null;
    setLyricsDraft(draft ?? project.lyrics.map(lyricTimingInput).join('\n'));
    setDraftPending(draft !== null);
    setHideInspector(false);
    setWorkspace(project.lyrics.length || project.importedCdg || draft ? 'lyrics' : 'audio');
    setDraftOpen(!project.lyrics.length || draft !== null);
    timingSessionRef.current = null;
    setTimingSession(null);
    setCdgPath(source);
    setDecodedCdg(graphics);
    setBackground(image);
    setBackgroundLoop(project.backgroundLoop !== false);
    setProjectPalette(project.brandPalette);
    setVideoPresentation(normalizeVideoPresentation(project.videoPresentation));
    setProjectFilesOpen(false);
    setProjectFilesError('');
    setAssetRevision(current => current + 1);
    await loadStems(media, project.durationSeconds);
    setExportFormats(undefined);
    setExportResults({});
    setOpenedProject(origin ? { ...origin, snapshot: restored ? null : JSON.stringify(project) } : null);
    setStatus(restored ? 'Recovered unsaved changes.' : 'Opened ' + basename(origin?.file ?? 'Project') + '.');
  }, [loadStems]);

  const applyOpenedProject = useCallback(({ file, project, revision }: OpenedStudioProject) =>
    applyProject({ project, origin: { file, revision }, lyricsDraft: null }), [applyProject]);

  const refreshRecovery = useCallback(async () => {
    const entries = await window.studio.listRecovery();
    setRecoveryEntries(entries);
    return entries;
  }, []);

  useEffect(() => {
    if (initialProjectChecked.current) return;
    initialProjectChecked.current = true;
    setBusy(true);
    void (async () => {
      let initial: OpenedStudioProject | null = null;
      let defaults: VideoExportOptions = defaultVideoExportOptions;
      try {
        const loaded = await window.studio.getSettings();
        defaults = normalizeVideoExportOptions(loaded);
        setSettings(loaded);
      } catch (cause) { setError(preferenceError(cause)); }
      finally { setSettingsLoaded(true); }
      try {
        initial = await window.studio.initialProject();
        if (initial) await applyOpenedProject(initial);
      } catch (cause) {
        initial = null;
        setError(cause instanceof Error ? cause.message : String(cause));
      }
      try {
        const { defaultStyle } = await window.studio.listAppearancePresets('appearance');
        setFreshAppearance(defaultStyle);
        if (!initial) {
          const { lyrics, title: titleCard, logo, openingAnimation, closingAnimation, openingAudio, backdrop, palette } = defaultStyle;
          const image = await previewSongBackdrop(backdrop?.backgroundPath);
          setLyricStyle(normalizeLyricStyle(lyrics));
          setVideoPresentation(normalizeVideoPresentation({ titleCard, logo, openingAnimation, closingAnimation, openingAudio }));
          setBackground(image);
          setBackgroundLoop(backdrop?.backgroundLoop !== false);
          setProjectPalette(palette);
          setVideoExportOptions(presetVideoOptions(defaultStyle, defaults));
          const audio = readAudioSections(defaultStyle);
          setAudioSettings(Object.keys(audio).length ? audio : undefined);
        }
      } catch (cause) { setError(preferenceError(cause)); }
      try {
        const palettes = await window.studio.listAppearancePresets('palette');
        const remembered = palettes.presets.find(item => item.id === localStorage.getItem(paletteMemoryKey));
        setFallbackPalette(remembered?.style ?? palettes.defaultStyle);
      } catch { /* The bundled colors remain available. */ }
      try {
        const entries = await window.studio.startRecovery();
        setRecoveryEntries(entries);
        if (entries.length && !initial) setRecoveryOpen(true);
      } catch (cause) { setRecoveryError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setBusy(false); setProjectTransition(false); }
    })();
  }, [applyOpenedProject]);

  const addLocalPaths = useCallback(async (paths: string[], roles?: Record<string, StudioRole>, preservePosition = false) => {
    const additions: StudioStem[] = [];
    for (const path of paths) {
      try {
        const url = await window.studio.registerMedia(path), durationSeconds = await mediaDuration(url);
        additions.push({ id: crypto.randomUUID(), name: basename(path) || 'Audio stem', role: roles?.[path] ?? 'other', voice: '', path, url, durationSeconds, volume: 1 });
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    }
    if (additions.length) await loadStems([...stemRef.current, ...additions], undefined, preservePosition);
    return additions.length;
  }, [loadStems]);

  async function addVoiceRecording(path: string, role: StudioRole, voice: string) {
    try {
      const url = await window.studio.registerMedia(path);
      const durationSeconds = await mediaDuration(url);
      const stem = { id: crypto.randomUUID(), name: basename(path) || 'Voice take', role, voice, path, url, durationSeconds, volume: 1 };
      await loadStems([...stemRef.current, stem], Math.max(duration, durationSeconds));
    } catch (cause) {
      setError('The take was saved to ' + path + '. Import it as an audio stem to retry. ' + (cause instanceof Error ? cause.message : String(cause)));
    }
  }

  const onAudioFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const additions: StudioStem[] = [];
    for (const file of Array.from(files)) {
      const url = URL.createObjectURL(file);
      try {
        const durationSeconds = await mediaDuration(url);
        projectBlobUrls.current.add(url);
        additions.push({
          id: crypto.randomUUID(), name: file.name, role: 'other', voice: '',
          path: window.studio.getPathForFile(file), url, file, durationSeconds, volume: 1,
        });
      } catch (cause) {
        URL.revokeObjectURL(url);
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    }
    if (additions.length) await loadStems([...stemRef.current, ...additions]);
  };
  const updateStem = (id: string, patch: Partial<StudioStem>) => void loadStems(stemRef.current.map(stem => stem.id === id ? { ...stem, ...patch } : stem));
  const applyStemGains = (next: StudioStem[]) => {
    stemRef.current = next;
    setStems(next);
    if (generation.current) player.current?.setStemVolumes(generation.current, Object.fromEntries(next.map((stem, index) => [index + 1, stem.volume])));
  };
  const updateStemVolume = (id: string, value: number) => {
    if (!stemRef.current.some(stem => stem.id === id && stem.volume !== value)) return;
    applyStemGains(stemRef.current.map(stem => stem.id === id ? { ...stem, volume: value } : stem));
  };
  const toggleStemMute = (id: string) => {
    const stem = stemRef.current.find(item => item.id === id);
    if (!stem) return;
    endInputHistory();
    if (stem.volume > 0) {
      stemVolumeBeforeMute.current.set(id, stem.volume);
      updateStemVolume(id, 0);
    } else updateStemVolume(id, stemVolumeBeforeMute.current.get(id) ?? 1);
  };
  const removeStem = (id: string) => {
    void loadStems(stemRef.current.filter(stem => stem.id !== id));
  };
  const togglePlay = async () => {
    if (videoPreviewOwnsPlayback) return;
    if (cancelReviewAudition()) return;
    if (countInFrame.current !== null) {
      cancelAnimationFrame(countInFrame.current);
      countInFrame.current = null;
      setCountIn(current => current && { ...current, running: false });
      return;
    }
    const preview = player.current;
    const snapshot = preview?.snapshot();
    if (!preview || !snapshot || snapshot.generation !== generation.current) {
      setError(current => current || 'Import a playable audio stem first.');
      return;
    }
    if (!snapshot.ready) {
      if (snapshot.status === 'loading') setStatus('Preparing stems for preview…');
      else setError(current => current || 'KaraStudio could not prepare this audio for preview.');
      return;
    }
    const id = snapshot.generation;
    try {
      if (snapshot.status === 'playing') { preview.pause(id); return; }
      if (snapshot.outputBlocked && !await preview.recoverOutput(id, snapshot.outputRevision, '')) {
        if (id === generation.current) setError('Audio output is unavailable. Check your system audio output, then press Play to retry.');
        return;
      }
      if (id !== generation.current) return;
      setError('');
      if (snapshot.status === 'ended') await preview.seek(id, 0);
      if (id !== generation.current) return;
      const leadIn = renderTiming.pages[0]?.lines[0]?.leadInCue;
      if (!timingSessionRef.current && leadIn && leadIn.startSeconds < 0 && (preview.snapshot()?.position ?? 1) === 0) {
        // Animate only the singer view before 0:00 so the editor and timing taps stay on the source clock.
        const start = countIn?.position ?? leadIn.startSeconds;
        const began = performance.now();
        const tick = (now: number) => {
          if (id !== generation.current) { cancelCountIn(); return; }
          const next = start + (now - began) / 1000;
          if (next < 0) {
            setCountIn({ position: next, running: true });
            countInFrame.current = requestAnimationFrame(tick);
            return;
          }
          cancelCountIn();
          void preview.play(id).catch(cause => setError(preferenceError(cause)));
        };
        setCountIn({ position: start, running: true });
        countInFrame.current = requestAnimationFrame(tick);
        await preview.prime(id);
        return;
      }
      preview.setRate(id, timingSessionRef.current ? timingSpeed : 1);
      await preview.play(id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const seek = (next: number) => {
    if (!Number.isFinite(next) || videoPreviewOwnsPlayback) return;
    cancelReviewAudition();
    cancelCountIn();
    const time = Math.min(Math.max(0, next), previewDuration);
    if (generation.current) void player.current?.seek(generation.current, time);
    setPosition(time);
  };
  const skip = (delta: number) => seek((livePosition() ?? position) + delta);
  function shiftCues(ids: ReadonlySet<string>, delta: number, limit?: number) {
    const result = shiftLyricTimings(lines, wordTimingDrafts, ids, delta, limit);
    if (!result.delta) { setStatus('The selected cues are already at the timing limit.'); return; }
    endInputHistory();
    setLines(result.lines);
    setWordTimingDrafts(result.drafts);
    setStatus(`Shifted ${ids.size === 1 ? 'one cue' : ids.size + ' cues'} ${Math.round(Math.abs(result.delta) * 1000) / 1000} s ${result.delta < 0 ? 'earlier' : 'later'}.`);
  }
  const moveCue = (id: string, start: number) => {
    const cue = lines.find(line => line.id === id);
    if (cue) shiftCues(new Set([id]), start - cue.startSeconds, duration || undefined);
  };
  const setMasterVolume = (value: number) => { setVolume(value); if (generation.current) player.current?.setVolume(generation.current, value); };

  const splitMarker = settings.syllableMarker || DEFAULT_SYLLABLE_MARKER;
  const splitMarkerTip = 'Use ' + splitMarker + ' to split syllables. Type \\' + splitMarker + ' for a literal ' + splitMarker + '.';
  const lyricInputs = useMemo(() => lines.map(lyricTimingInput), [lines]);
  const visibleLyricInputs = useMemo(() => lyricInputs.map(input => displayTimingMarker(input, splitMarker)), [lyricInputs, splitMarker]);
  const cueText = normalizedCueText(lyricInputs.join('\n'));
  const formatterOptions = lyricFormatOverride ?? settings.lyricFormat;
  const setLyricText = (text: string) => {
    setLyricsDraft(text);
    const normalized = normalizedCueText(text);
    setDraftPending(Boolean(normalized) && normalized !== cueText);
  };
  const formatLyrics = () => {
    setError('');
    setDraftOpen(true);
    try {
      const input = draftPending || !lines.length || normalizedCueText(lyricsDraft) === cueText ? lyricsDraft : cueText;
      const formatted = formatLyricText(input, formatterOptions);
      setLyricText(formatted);
      setStatus('Formatted ' + normalizedCueText(formatted).split('\n').length + ' lyric lines. Review the draft before building cues.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const makeLines = () => {
    if (lyricsDraft.trim() === '') return;
    if (normalizedCueText(lyricsDraft) === cueText) {
      setDraftPending(false);
      setDraftOpen(false);
      setStatus('The draft already matches the cue sheet.');
      return;
    }
    if (lines.length && !window.confirm('Replace the cue sheet with this draft? Existing timings will need to be synced again.')) return;
    setLines(newLyricLines(lyricsDraft, duration || 240));
    setWordTimingDrafts({});
    setSelectedCueId(undefined);
    setDraftPending(false);
    setDraftOpen(false);
    setStatus('Lyrics added. Start playback and tap each line as it is sung.');
  };
  const currentPlayhead = () => timingPosition(livePosition() ?? position);
  const toggleCueFlag = (id: string) => {
    if (busy || timingSessionRef.current) return;
    if (!flaggedCueIds.has(id) && !lines.find(line => line.id === id)?.text.trim()) return;
    setFlaggedCueIds(current => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  const dismissTimingReview = (id?: string) => {
    if (busy || timingSessionRef.current) return;
    endInputHistory();
    if (!id || reviewAudition.current?.line.id === id) cancelReviewAudition();
    setFlaggedCueIds(current => id ? new Set([...current].filter(value => value !== id)) : new Set());
    setAlignmentReview(current => id ? new Map([...current].filter(([value]) => value !== id)) : new Map());
    setStatus(id ? 'Dismissed cue from timing review.' : 'Dismissed all timing review cues.');
  };
  const showTimingSession = (session: TimingSession | null) => {
    timingSessionRef.current = session;
    setTimingSession(session);
    if (session) setLines(session.frames[session.cursor].lines);
  };
  const changeTimingSpeed = (speed: TimingSpeed) => {
    setTimingSpeed(speed);
    if (timingSessionRef.current && generation.current) player.current?.setRate(generation.current, speed);
  };
  const beginTiming = async (mode: CaptureMode) => {
    cancelReviewAudition();
    const preview = player.current;
    const snapshot = preview?.snapshot();
    if (timingSessionRef.current || busy || !preview || !snapshot?.ready || snapshot.generation !== generation.current || !lines.length) return;
    const session = startTimingSession(mode, lines, currentPlayhead());
    if (!session) {
      setError('Move the playhead to a lyric cue before starting timing.');
      return;
    }
    setError('');
    cancelCountIn();
    setCompactCueSheet(false);
    showTimingSession(session);
    try {
      preview.setRate(snapshot.generation, timingSpeed);
      if (await preview.play(snapshot.generation)) return;
      if (timingSessionRef.current !== session) return;
      showTimingSession(null);
      preview.setRate(snapshot.generation, 1);
      setError('Timing requires playable audio. Check the selected audio and try again.');
    } catch (cause) {
      if (timingSessionRef.current === session) {
        showTimingSession(null);
        preview.setRate(snapshot.generation, 1);
      }
      setError(preferenceError(cause));
    }
  };
  const alignLyrics = async (scope?: LyricSyncSelection | LyricSyncSectionValue) => {
    if (busy || timingSessionRef.current) return;
    const source = alignmentSource;
    if (!source?.path) { setError('Choose an audio file with a local path for lyric synchronization.'); return; }
    if (!lines.length) { setError('Add or import the lyrics before synchronizing.'); return; }
    const manual = scope && 'first' in scope ? scope : undefined;
    const repair = scope && 'startIndex' in scope ? scope : undefined;
    const first = manual ? manual.first - 1 : repair?.startIndex ?? 0;
    const last = manual?.last ?? (repair ? repair.endIndex + 1 : lines.length);
    const selected = lines.slice(first, last);
    const emptyIndex = selected.findIndex(line => !line.text.trim());
    if (emptyIndex !== -1) {
      setError(`Enter lyrics for line ${first + emptyIndex + 1} or delete it before syncing this section.`);
      return;
    }
    const isolatedVocal = isIsolatedAlignmentStem(source);
    const discoverLeadForProject = !alignmentStemOverride && !isolatedVocal ? openedProject?.file : undefined;
    const lyricsAtStart = JSON.stringify(lines);
    cancelReviewAudition();
    const message = 'Preparing ' + aligner.label + '…';
    history.endGroup();
    setBusy(true); setError(''); setStatus(message); setSyncProgress({ message });
    const stopProgress = window.studio.onAlignmentProgress(progress => { setStatus(progress.message); setSyncProgress(progress); });
    try {
      const result = await window.studio.alignLyrics({
        audioSettings,
        audioPath: source.path,
        language: settings.alignmentLanguage, lyrics: selected.map(line => line.text),
        ...(manual ? { range: { startSeconds: manual.startSeconds, endSeconds: manual.endSeconds } } : {
          repair: {
            ...repair, isolatedVocal, discoverLeadForProject,
            cues: lines.map(({ text, startSeconds, endSeconds, words }) => ({ text, startSeconds, endSeconds, words })),
          },
        }),
      });
      if (!result) { setStatus('Lyric synchronization canceled.'); return; }
      if (JSON.stringify(linesRef.current) !== lyricsAtStart) throw new Error('The lyric cues changed while synchronization was running. The new timings were discarded; run synchronization again.');
      const alignedLines = applyForcedAlignment(selected, result.words, Math.max(duration, result.duration));
      setLines(scope ? [...lines.slice(0, first), ...alignedLines, ...lines.slice(last)] : alignedLines);
      const syncedIds = new Set(selected.map(line => line.id));
      setWordTimingDrafts(current => Object.fromEntries(Object.entries(current).filter(([id]) => !syncedIds.has(id))));
      if (!scope) setDuration(Math.max(duration, result.duration));
      const review = new Set(alignmentLinesToReview(alignedLines, result.reviewLineIndexes));
      if (scope && lines[first - 1]?.startSeconds > alignedLines[0].startSeconds) review.add(0);
      if (scope && lines[last]?.words.length > 0 && lines[last].startSeconds < alignedLines.at(-1)!.startSeconds) review.add(alignedLines.length - 1);
      setAlignmentReview(current => updateAlignmentReview(current, alignedLines, [...review]));
      clearResolvedFlags(alignedLines.filter((_line, index) => !review.has(index)).map(line => line.id));
      const synchronized = scope
        ? (last === first + 1 ? `Synchronized cue ${first + 1}.` : `Synchronized cues ${first + 1}–${last}.`)
        : `Synchronized ${result.words.length} supplied lyric words.`;
      const summary = synchronized
        + (result.usedDiscoveredLead ? ' Used the project’s separated lead vocal.' : '')
        + (result.repairedLineCount ? ` Refined ${result.repairedLineCount} suspect ${result.repairedLineCount === 1 ? 'cue' : 'cues'}.` : '');
      setStatus(summary + (review.size ? ` ${review.size === 1 ? 'One cue needs' : review.size + ' cues need'} timing review.` : ''));
    } catch (cause) {
      setError(preferenceError(cause));
      setStatus('Lyric synchronization did not finish. Existing lyric text and timing were kept.');
    } finally { stopProgress(); setSyncProgress(null); setBusy(false); }
  };
  const clearResolvedFlags = (ids: readonly string[]) => {
    if (!ids.some(id => flaggedCueIds.has(id))) return;
    setFlaggedCueIds(current => {
      const next = new Set(current);
      ids.forEach(id => next.delete(id));
      return next;
    });
  };
  const syncFlaggedCues = async () => {
    if (busy || timingSessionRef.current || !alignmentSource?.path) return;
    const ids = normalizeFlaggedCueIds([...flaggedCueIds], lines);
    if (!ids.length) return;
    const isolatedVocal = isIsolatedAlignmentStem(alignmentSource);
    const lyricsAtStart = JSON.stringify(lines);
    cancelReviewAudition();
    const message = 'Finding the audio for flagged cues…';
    history.endGroup();
    setBusy(true); setError(''); setStatus(message); setSyncProgress({ message, flagged: true });
    const stopProgress = window.studio.onAlignmentProgress(progress => {
      setStatus(progress.message);
      setSyncProgress({ ...progress, flagged: true });
    });
    try {
      const result = await window.studio.alignFlaggedLyrics({
        audioSettings,
        audioPath: alignmentSource.path, language: settings.alignmentLanguage, cues: lines, ids, isolatedVocal,
        discoverLeadForProject: !alignmentStemOverride && !isolatedVocal ? openedProject?.file : undefined,
      });
      if (!result) { setStatus('Flagged cue synchronization canceled.'); return; }
      if (JSON.stringify(linesRef.current) !== lyricsAtStart) throw new Error('The cues changed during synchronization. Run AI Sync Flagged Cues again.');
      const { lyrics: next, changed, resolved, updates, issues } = applyFlaggedAlignment(lines, result.sections, result.issues);
      if (changed.size) {
        setLines(next);
        setWordTimingDrafts(current => Object.fromEntries(Object.entries(current).filter(([id]) => !changed.has(id))));
        setAlignmentReview(current => updates.reduce((review, update) => updateAlignmentReview(review, update.aligned, update.review), current));
        clearResolvedFlags(resolved);
      }
      const remaining = ids.length - resolved.length;
      const summary = changed.size === 1 ? 'Re-synchronized one flagged cue.'
        : changed.size ? `Re-synchronized ${changed.size} flagged cues.` : 'No flagged cue timings changed.';
      setStatus(summary + (remaining ? ` ${remaining} ${remaining === 1 ? 'cue remains' : 'cues remain'} flagged.` : '')
        + (result.usedDiscoveredLead ? ' Used the project’s separated lead vocal.' : ''));
      const issue = issues[0];
      if (issue) {
        const label = issue.startIndex === issue.endIndex ? `Cue ${issue.startIndex + 1}` : `Cues ${issue.startIndex + 1}–${issue.endIndex + 1}`;
        setError(`${label} · ${issue.message}` + (issues.length > 1 ? ` ${issues.length - 1} other ${issues.length === 2 ? 'section needs' : 'sections need'} review.` : ''));
      }
    } catch (cause) {
      setError(preferenceError(cause));
      setStatus('Flagged cue synchronization stopped. Existing timings were kept.');
    } finally { stopProgress(); setSyncProgress(null); setBusy(false); }
  };
  const tapTiming = () => {
    const session = timingSessionRef.current;
    if (!session || !session.targets[session.cursor]) return;
    const next = recordTimingTap(session, currentPlayhead());
    if (next === session) {
      setStatus('Move the playhead past the last tap, or undo it to try again.');
      return;
    }
    showTimingSession(next);
    setStatus(next.cursor === next.targets.length ? 'All remaining cues captured. Finish timing when ready.' : 'Timing capture in progress.');
  };
  const changeTimingHistory = (delta: -1 | 1) => {
    const session = timingSessionRef.current;
    if (!session) return;
    const next = stepTimingHistory(session, delta);
    if (next !== session) {
      showTimingSession(next);
      setStatus(delta < 0 ? 'Last timing tap undone.' : 'Timing tap restored.');
    }
  };
  const undoTiming = () => changeTimingHistory(-1);
  const redoTiming = () => changeTimingHistory(1);
  const endTiming = (keepChanges: boolean) => {
    const session = timingSessionRef.current;
    if (!session) return;
    const next = keepChanges ? completeTimingSession(session, currentPlayhead()) : session.frames[0].lines;
    setLines(next);
    if (keepChanges) setWordTimingDrafts(current => normalizeWordTimingDrafts(current, next));
    if (generation.current) {
      player.current?.pause(generation.current);
      player.current?.setRate(generation.current, 1);
    }
    setPlaying(false);
    showTimingSession(null);
    setStatus(keepChanges ? 'Lyric timing saved.' : 'Timing canceled. Previous cues restored.');
  };
  const finishTiming = () => endTiming(true);
  const cancelTiming = () => endTiming(false);
  const setWordsOpen = (lineId: string, open: boolean) => {
    setExpandedWordCues(current => {
      if (current.has(lineId) === open) return current;
      const next = new Set(current);
      if (open) next.add(lineId);
      else next.delete(lineId);
      return next;
    });
  };
  const revealTimelineCue = (lineId: string | undefined) => {
    setSelectedCueId(lineId);
    setSelectedWord(current => current?.lineId === lineId ? current : undefined);
    if (!lineId) return;
    setWorkspace('lyrics');
    setWordsOpen(lineId, true);
    setTimelineCue({ id: lineId });
  };
  const jumpToReviewCue = (line: LyricLine) => {
    if (busy || timingSessionRef.current) return;
    const stoppedAudition = cancelReviewAudition();
    if (!stoppedAudition && generation.current) player.current?.pause(generation.current);
    revealTimelineCue(line.id);
    seek(line.startSeconds);
  };
  const listenToReviewCue = async (line: LyricLine) => {
    if (busy || timingSessionRef.current) return;
    if (reviewAudition.current?.line === line) { cancelReviewAudition(); return; }
    const preview = player.current;
    const snapshot = preview?.snapshot();
    if (!preview || !snapshot?.ready || snapshot.generation !== generation.current) return;
    const { start, end } = reviewAuditionSpan(line, snapshot.duration);
    if (end <= start) return;
    cancelReviewAudition();
    cancelCountIn();
    preview.pause(snapshot.generation);
    const audition: NonNullable<typeof reviewAudition.current> = { line, generation: snapshot.generation };
    reviewAudition.current = audition;
    setAuditionedCueId(line.id);
    revealTimelineCue(line.id);
    setError('');
    try {
      if (snapshot.outputBlocked && !await preview.recoverOutput(audition.generation, snapshot.outputRevision, '')) {
        throw new Error('Audio output is unavailable. Check your system audio output and try Listen again.');
      }
      if (reviewAudition.current !== audition) return;
      if (!(await preview.seek(audition.generation, start))) throw new Error('The audio around this cue could not be opened.');
      if (reviewAudition.current !== audition) return;
      if (!(await preview.play(audition.generation))) throw new Error('The audio preview could not start.');
      if (reviewAudition.current !== audition) return;
      const watch = () => {
        if (reviewAudition.current !== audition) return;
        const current = preview.snapshot();
        if (current?.generation !== audition.generation || current.status !== 'playing' || current.position >= end) {
          cancelReviewAudition();
          return;
        }
        audition.timer = window.setTimeout(watch, 50);
      };
      watch();
    } catch (cause) {
      if (reviewAudition.current === audition) {
        cancelReviewAudition();
        setError(preferenceError(cause));
      }
    }
  };
  const splitCue = (lineId: string) => {
    if (timingSessionRef.current || busy || Object.hasOwn(wordTimingDrafts, lineId)) return;
    const index = lines.findIndex(line => line.id === lineId);
    if (index < 0 || lines[index].words.length || !lines[index].text.trim()) return;
    const { words, draft } = splitLineWords(lines, index);
    if (draft.length) setWordTimingDrafts(current => ({ ...current, [lineId]: draft }));
    else {
      setLines(current => current.map(line => line.id === lineId
        ? { ...line, words, startSeconds: words[0].startSeconds, endSeconds: words.at(-1)!.endSeconds } : line));
    }
    setSelectedCueId(lineId); setWordsOpen(lineId, true);
    setStatus(draft.length ? 'Word timings are blank. Enter a start and end for each word.' : 'Created evenly spaced word timings.');
  };
  const splitCueAtPlayhead = (line: LyricLine, position = currentPlayhead()) => {
    if (busy || timingSessionRef.current || !linesRef.current.includes(line)) return;
    const plan = planLyricLineSplit(line, position, wordTimingDrafts[line.id]);
    if (!plan) {
      setStatus('Move the playhead inside a cue with at least two words and finished timing fields.');
      return;
    }
    endInputHistory();
    const [left, right] = applyLyricLineSplit(plan, crypto.randomUUID());
    setLines(current => current.flatMap(cue => cue === line ? [left, right] : [cue]));
    setFlaggedCueIds(current => current.has(line.id) ? new Set([...current, right.id]) : current);
    setCueSelection(current => current.has(line.id) ? new Set([...current, right.id]) : current);
    setSelectedCueId(right.id);
    setTimelineCue({ id: right.id, focusCue: true });
    setStatus('Split lyric cue at ' + seconds(plan.position) + '.');
  };
  const mergeCue = (target: LyricLine, direction: -1 | 1) => {
    const current = linesRef.current;
    const index = current.indexOf(target);
    if (busy || timingSessionRef.current || index < 0) return;
    const firstIndex = direction < 0 ? index - 1 : index;
    const result = mergeAdjacentCues(current, wordTimingDrafts, firstIndex);
    if (!result) { setStatus('These cues could not be merged with their current word timings.'); return; }
    endInputHistory();
    const first = current[firstIndex], { line, removed } = result;
    setLines(result.lines);
    setWordTimingDrafts(result.wordTimingDrafts);
    setFlaggedCueIds(flags => flags.has(removed.id) ? new Set([...flags].filter(id => id !== removed.id).concat(line.id)) : flags);
    setAlignmentReview(review => {
      if (!review.has(first.id) && !review.has(removed.id)) return review;
      const next = new Map(review);
      next.delete(removed.id);
      next.set(line.id, line);
      return next;
    });
    setCueSelection(selection => selection.has(removed.id) ? new Set([...selection].filter(id => id !== removed.id).concat(line.id)) : selection);
    if (cueSelectionAnchor.current === removed.id) cueSelectionAnchor.current = line.id;
    setWordsOpen(removed.id, false);
    if (line.words.length || result.wordTimingDrafts[line.id]) setWordsOpen(line.id, true);
    setSelectedCueId(line.id);
    setTimelineCue({ id: line.id, focusCue: true });
    setStatus(getLyricSinger(first) === getLyricSinger(removed) ? 'Merged adjacent lyric cues.' : 'Merged cues using the earlier cue’s singer.');
  };
  const deleteCue = (id: string) => {
    if (busy || timingSessionRef.current) return;
    const result = removeLyricCue(linesRef.current, wordTimingDrafts, id);
    if (!result) return;
    endInputHistory();
    setLines(result.lines);
    setWordTimingDrafts(result.wordTimingDrafts);
    setFlaggedCueIds(flags => flags.has(id) ? new Set([...flags].filter(value => value !== id)) : flags);
    setAlignmentReview(review => review.has(id) ? new Map([...review].filter(([value]) => value !== id)) : review);
    setCueSelection(selection => selection.has(id) ? new Set([...selection].filter(value => value !== id)) : selection);
    if (cueSelectionAnchor.current === id) cueSelectionAnchor.current = undefined;
    setWordsOpen(id, false);
    setSelectedCueId(result.selectedId);
    setTimelineCue(result.selectedId ? { id: result.selectedId, focusCue: true } : undefined);
    setStatus('Deleted lyric cue.');
  };
  const updateLine = (id: string, patch: Partial<LyricLine>) => {
    if (patch.text !== undefined && Object.hasOwn(wordTimingDrafts, id)) {
      setWordTimingDrafts(current => Object.fromEntries(Object.entries(current).filter(([lineId]) => lineId !== id)));
    }
    setLines(current => current.map(line => {
      if (line.id !== id) return line;
      const startSeconds = Number.isFinite(patch.startSeconds) ? Math.max(0, patch.startSeconds!) : line.startSeconds;
      const endSeconds = Math.max(startSeconds, Number.isFinite(patch.endSeconds) ? patch.endSeconds! : line.endSeconds);
      return { ...line, ...patch, startSeconds, endSeconds };
    }));
  };
  const changeCueSingers = (getSlot: (line: LyricLine) => LyricSinger) => {
    const next = lines.map(line => {
      const slot = getSlot(line);
      if (getLyricSinger(line) === slot) return line;
      const { singer: _singer, ...cue } = line;
      return slot === 1 ? cue : { ...cue, singer: slot };
    });
    if (next.every((line, index) => line === lines[index])) return;
    endInputHistory();
    setLines(next);
    // Singer assignment does not invalidate a timing review.
    setAlignmentReview(current => current.size
      ? new Map(lines.flatMap((line, index) => current.get(line.id) === line ? [[line.id, next[index]]] : []))
      : current);
  };
  const changeSingerCount = (count: LyricSinger) => {
    if (count < singerCount) {
      const reassigned = lines.filter(line => getLyricSinger(line) > count).length;
      if (reassigned && !window.confirm('Assign the removed singers’ cues to Singer 1?')) return;
      if (reassigned) changeCueSingers(line => getLyricSinger(line) > count ? 1 : getLyricSinger(line));
    }
    if (count === 1 && editableSingers[0]) {
      setLyricStyle(current => current.singerColors ? current : { ...current, highlightColor: editableSingers[0].color });
    }
    setSingers(count === 1 ? [] : singerSlots.slice(0, count).map(slot => getStudioSinger(slot, singers, lyricStyle.highlightColor)));
  };
  const assignSinger = (slot: LyricSinger, ids: ReadonlySet<string>) => {
    changeCueSingers(line => ids.has(line.id) ? slot : getLyricSinger(line));
  };
  const cueEdit = useRef<{ source: LyricLine; last: LyricLine; flagged: boolean; draft?: WordTimingDrafts[string] } | null>(null);
  const updateCueText = (line: LyricLine, input: string) => {
    const edit = cueEdit.current?.last === line ? cueEdit.current
      : { source: line, last: line, draft: wordTimingDrafts[line.id], flagged: flaggedCueIds.has(line.id) || alignmentReview.get(line.id) === line };
    const canonical = canonicalTimingMarker(input, splitMarker);
    const { line: updated, changedCount } = editCueText(edit.source, canonical);
    let next = updated;
    if (!edit.source.words.length && next.text === edit.source.text && !Object.hasOwn(wordTimingDrafts, line.id)
      && lyricTimingTokens(next).length > lyricTimingTokens(edit.source).length) {
      const approximate = splitLineWords(lines, lines.indexOf(line)).words;
      if (approximate.length) next = editLyricTimingText({ ...edit.source, words: approximate }, canonical, 'even');
    }
    cueEdit.current = { ...edit, last: next };
    setSelectedWord(current => current?.lineId === line.id ? undefined : current);
    if (next.words.length > line.words.length) setWordsOpen(line.id, true);
    setFlaggedCueIds(current => {
      const flag = edit.flagged || (changedCount && !!next.text.trim());
      if (current.has(line.id) === flag) return current;
      const flags = new Set(current);
      if (flag) flags.add(line.id); else flags.delete(line.id);
      return flags;
    });
    const originalDraft = edit.draft;
    if (originalDraft) {
      const count = lyricTimingTokens(next).length;
      setWordTimingDrafts(current => {
        const drafts = { ...current };
        if (!count) delete drafts[line.id];
        else drafts[line.id] = Array.from({ length: count }, (_, i) => {
          const slot = Math.round(i * (originalDraft.length - 1) / Math.max(1, count - 1));
          return count > originalDraft.length && i > 0 && i < count - 1 ? {} : originalDraft[slot];
        });
        return drafts;
      });
    }
    setLines(current => current.map(item => item.id === line.id ? next : item));
  };
  const addSyllableSuggestions = (lineId?: string) => {
    if (timingSessionRef.current || busy) return;
    const language = settings.alignmentLanguage === 'auto' ? 'en' : settings.alignmentLanguage;
    if (!/^en(?:-|$)/i.test(language)) {
      setStatus('Automatic syllable suggestions are available for English. You can split other lyrics with ' + splitMarker + '.');
      return;
    }
    let wordsAdded = 0, changedCues = 0, skippedDrafts = 0;
    const next = lines.map((line, index) => {
      if (lineId && line.id !== lineId) return line;
      if (Object.hasOwn(wordTimingDrafts, line.id)) { skippedDrafts++; return line; }
      const base = line.words.length ? line : { ...line, words: splitLineWords(lines, index).words };
      const { line: suggested, splitWords } = suggestLyricSyllables(base, language);
      if (!splitWords) return line;
      wordsAdded += splitWords;
      changedCues++;
      return suggested;
    });
    if (!wordsAdded) {
      setStatus(skippedDrafts ? 'Complete the draft timings before adding syllable suggestions.' : 'No additional syllable splits were suggested.');
      return;
    }
    setLines(next);
    if (!draftPending) setLyricsDraft(next.map(lyricTimingInput).join('\n'));
    if (lineId) setWordsOpen(lineId, true);
    setStatus(`Added syllable splits to ${wordsAdded} ${wordsAdded === 1 ? 'word' : 'words'} in ${changedCues} ${changedCues === 1 ? 'cue' : 'cues'}.`
      + (skippedDrafts ? ' Cues with unfinished timing drafts were skipped.' : ''));
  };
  const updateWord = (lineId: string, wordIndex: number, field: 'startSeconds' | 'endSeconds', value: number) => {
    if (!Number.isFinite(value)) return;
    setLines(current => current.map(line => {
      if (line.id !== lineId || !line.words[wordIndex]) return line;
      const words = line.words.slice(), word = words[wordIndex];
      words[wordIndex] = field === 'startSeconds'
        ? { ...word, startSeconds: Math.max(0, value), endSeconds: Math.max(value + 0.01, word.endSeconds) }
        : { ...word, endSeconds: Math.max(word.startSeconds + 0.01, value) };
      return { ...line, words, startSeconds: Math.min(...words.map(item => item.startSeconds)), endSeconds: Math.max(...words.map(item => item.endSeconds)) };
    }));
  };
  const updateDraftWord = (line: LyricLine, wordIndex: number, field: TimingField, value: number | undefined) => {
    const current = wordTimingDrafts[line.id];
    if (!current?.[wordIndex]) return;
    const draft = current.map((word, index) => index === wordIndex ? { ...word, [field]: value } : word);
    const completed = completedDraftWords(line, draft);
    if (completed) {
      updateLine(line.id, { words: completed, startSeconds: Math.min(...completed.map(word => word.startSeconds)),
        endSeconds: Math.max(...completed.map(word => word.endSeconds)) });
      setWordTimingDrafts(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== line.id)));
    } else setWordTimingDrafts(current => ({ ...current, [line.id]: draft }));
  };
  const timingFieldMenu = async (event: MouseEvent<HTMLInputElement>, update: (position: number) => void, split?: () => void) => {
    event.preventDefault(); event.stopPropagation();
    if (timingSessionRef.current || busy) return;
    event.currentTarget.focus({ preventScroll: true });
    try {
      const action = await window.studio.timingContextMenu(split ? 'field-with-split' : 'field');
      if (action === 'playhead') update(currentPlayhead());
      else if (action === 'split-words') split?.();
    } catch (cause) { setError(preferenceError(cause)); }
  };
  const useLyricVersion = (version: LyricVersion, name: string) => {
    setLyricVersions(null);
    setLyricText(version.text.replaceAll('/', '\\/'));
    setDraftOpen(true);
    if (version.track) setTitle(current => current || version.track || '');
    if (version.artist) setArtist(current => current || version.artist || '');
    setStatus('Loaded a lyric draft from ' + name + '.');
  };
  const importLyrics = (file: StudioSelectedLyricFile) => {
    const extension = file.name.toLowerCase().split('.').at(-1);
    setLyricVersions(null);
    setError('');
    if (file.kind === 'cdg') {
      try {
        const decoded = new CdgPlayer(file.bytes);
        setDecodedCdg(decoded);
        setCdgPath(file.file);
        setStatus(lines.length ? 'CD+G graphics attached. Editable cues are used for preview.' : 'CD+G graphics ready. Import the matching audio to play them together.');
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      return;
    }
    try {
      const contents = file.text;
      if (extension === 'json') {
        const versions = readLyricVersions(contents);
        if (versions) {
          if (versions.length === 1) useLyricVersion(versions[0], file.name);
          else {
            setLyricVersions({ name: file.name, items: versions });
            setDraftOpen(true);
            setStatus('Choose a lyric version from ' + file.name + '.');
          }
          return;
        }
      }
      if (extension === 'txt') {
        const cues = newLyricLines(contents, duration || 240);
        if (!cues.length) throw new Error('The text file contains no lyrics.');
        setLines(cues);
        setWordTimingDrafts({});
        setSelectedCueId(undefined);
        setLyricsDraft(contents.replace(/\r\n?/g, '\n'));
        setDraftPending(false);
        setDraftOpen(true);
        setStatus('Imported ' + cues.length + ' lines from ' + file.name + '.');
        return;
      }
      const imported = parseLyricsFile(file.name, contents);
      setLines(imported.lines);
      if (imported.singers) setSingers(imported.singers);
      setWordTimingDrafts({});
      setSelectedCueId(undefined);
      if (imported.title) setTitle(imported.title);
      if (imported.artist) setArtist(imported.artist);
      setSongMetadata(current => ({ ...current, ...pickMetadata(imported) }));
      setLyricsDraft(imported.lines.map(lyricTimingInput).join('\n'));
      setDraftPending(false);
      setDraftOpen(false);
      setStatus('Imported ' + imported.lines.length + ' lyric cues from ' + file.name + '.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const separate = async () => {
    if (separationJob.current || busy || timing) return;
    const source = stems.find(stem => stem.path)?.path;
    if (!source) { setError('Import a local audio file before running stem separation.'); return; }
    const job = crypto.randomUUID();
    separationJob.current = job;
    setError('');
    let ready = false;
    try {
      let project: StudioProjectOrigin | undefined = openedProject ?? undefined;
      if (!project || projectChanged) {
        if (!window.confirm('Save the project before separating stems? KaraStudio will keep the results beside the project.')) return;
        project = await saveProject();
        if (!project) return;
      }
      setSeparationProgress({ job, message: 'Preparing stem separation…', started: Date.now() });
      const result = await window.studio.separate({ audioSettings, job, sourcePath: source, project: { file: project.file, revision: project.revision } });
      if (!result.files.length) { setStatus('Stem separation canceled.'); return; }
      ready = true;
      setSeparationResult({ ...result, adapter: settings.separatorAdapter });
      setSeparationProgress(current => current && { ...current, message: 'Stems ready. Waiting for playback or timing to finish…', progress: 1, remainingSeconds: undefined });
    } catch (cause) { setError(preferenceError(cause)); setStatus('Stem separation did not finish.'); }
    finally {
      if (!ready) {
        separationJob.current = '';
        setSeparationProgress(null);
      }
    }
  };
  useEffect(() => {
    if (!separationResult || busy || timing || playing || voiceRecorderOpen) return;
    const result = separationResult;
    setSeparationResult(null);
    setSeparationProgress(current => current && { ...current, message: 'Adding the saved stems to this project…', progress: undefined, remainingSeconds: undefined });
    const roles = Object.fromEntries(result.files.map(file => [file, result.roles?.[file] ?? separatedStemRole(file, result.adapter)]));
    void addLocalPaths(result.files, roles, true).then(imported => {
      setStatus('Separated audio saved to ' + result.outputDirectory + '.');
      if (imported !== result.files.length) setError('Some stems could not be added to the project. Import the saved audio from the output folder.');
    })
      .catch(cause => setError(preferenceError(cause))).finally(() => {
        separationJob.current = '';
        setSeparationProgress(null);
      });
  }, [separationResult, busy, timing, playing, voiceRecorderOpen, addLocalPaths]);
  const pickSongBackdrop = async (forDraft = false) => {
    const path = await window.studio.chooseImageFile();
    if (!path) return false;
    const media = await window.studio.registerBackground(path);
    const backdrop = { ...media, path };
    if (forDraft) setVisualDraft(current => current && { ...current, backdrop });
    else setBackground(backdrop);
    return true;
  };
  const chooseBackground = async (forDraft = false) => {
    setBusy(true); setError('');
    try { await pickSongBackdrop(forDraft); }
    catch (cause) { setError(preferenceError(cause)); }
    finally { setBusy(false); }
  };
  const choosePresentationAsset = async (asset: PresentationAsset, forDraft = false) => {
    const kind = asset === 'titleBackground' || asset === 'logo' || asset === 'openingAudio' ? asset : 'animation';
    const apply = (update: (current: VideoPresentation) => VideoPresentation) => {
      if (forDraft) setVisualDraft(current => current && { ...current, presentation: update(current.presentation) });
      else setVideoPresentation(update);
    };
    try {
      const path = await window.studio.choosePresentationMedia(kind);
      if (!path) return;
      if (asset === 'openingAudio') {
        await mediaDuration(await window.studio.registerMedia(path));
        apply(current => ({ ...current, openingAudio: { ...current.openingAudio, path } }));
        setAssetRevision(current => current + 1);
        return;
      }
      if (asset === 'titleBackground') {
        await window.studio.registerTitleBackdrop(path);
        apply(current => ({ ...current, titleCard: { ...current.titleCard, backgroundSource: 'custom', backgroundPath: path } }));
        setAssetRevision(current => current + 1);
        return;
      }
      const url = await window.studio.registerPresentationMedia(path, asset === 'logo' ? 'logo' : 'animation');
      const length = asset === 'logo' ? 0 : await animationDuration(url);
      apply(current => normalizeVideoPresentation({
        ...current, [asset]: { ...current[asset], path, ...(asset === 'logo' ? {} : { duration: length }) },
      }));
      setAssetRevision(current => current + 1);
    } catch (cause) { throw new Error(preferenceError(cause)); }
  };
  const locateProjectFile = async (issue: ProjectFileIssue) => {
    if (busy || timing || separationJob.current) return;
    setProjectFilesError('');
    setBusy(true);
    try {
      if (issue.kind === 'cdg') {
        const file = await window.studio.chooseLyricFile('cdg');
        if (!file || file.kind !== 'cdg') return;
        setCdgPath(file.file);
        setDecodedCdg(new CdgPlayer(file.bytes));
        setStatus('Located ' + file.name + '. Save the project to keep this file linked.');
      } else if (issue.kind === 'audio') {
        const paths = await window.studio.chooseAudioFiles();
        if (!paths.length) return;
        if (paths.length !== 1) throw new Error('Choose one replacement for this audio stem.');
        const path = paths[0], url = await window.studio.registerMedia(path);
        const durationSeconds = await mediaDuration(url);
        const next = stemRef.current.map(stem => stem.id === issue.stemId ? { ...stem, path, url, durationSeconds } : stem);
        await loadStems(next, Math.max(duration, durationSeconds), true);
      } else if (issue.kind === 'songBackdrop') {
        if (!await pickSongBackdrop()) return;
      } else if (issue.kind === 'lyricFont' || issue.kind === 'footerFont') {
        const font = await window.studio.addLyricFont();
        if (!font) return;
        if (issue.kind === 'lyricFont') setLyricStyle(current => ({ ...current, font: 'custom', customFont: font }));
        else setVideoPresentation(current => ({
          ...current, titleCard: { ...current.titleCard, footerFont: 'custom', footerCustomFont: font },
        }));
        setAssetRevision(current => current + 1);
      } else {
        await choosePresentationAsset(issue.kind);
      }
    } catch (cause) { setProjectFilesError(preferenceError(cause)); }
    finally { setBusy(false); }
  };
  const changeAppearanceSection = (section: AppearanceSectionId | null, scrollToStart = false) => {
    setAppearanceSection(section);
    if (scrollToStart) requestAnimationFrame(() => { if (appearanceContent.current) appearanceContent.current.scrollTop = 0; });
  };
  const openVisualDraft = (section?: AppearanceSectionId) => {
    if (busy || timing) return;
    cancelCountIn();
    if (generation.current) player.current?.pause(generation.current);
    setPlaying(false);
    if (!visualSettingsOpen) visualHistory.reset();
    setVisualDraft(current => current ?? { ...projectVisuals, session: Symbol() });
    if (section) changeAppearanceSection(section, section === 'brandPalette');
    setHideInspector(false);
    setWorkspace('appearance');
  };
  const selectWorkspace = (next: Workspace) => {
    setHideInspector(false);
    if (next === workspace) return;
    if (next === 'appearance') {
      openVisualDraft();
      return;
    }
    if (visualChangesPending && !window.confirm('Leave Appearance and discard its unsaved changes?')) return;
    setVisualDraft(null);
    setWorkspace(next);
  };
  // Applying a preset is one appearance edit across all of its saved sections.
  const applyAppearancePreset = async (style: AppearanceBundle, presetName?: string) => {
    const session = visualDraft?.session;
    if (!session) return;
    const backdrop = style.backdrop;
    const preview = backdrop?.backgroundPath === visualDraft.backdrop?.path
      ? visualDraft.backdrop : backdrop ? await previewSongBackdrop(backdrop.backgroundPath) : undefined;
    setVisualDraft(current => {
      if (current?.session !== session) return current;
      const { title, subtitle } = current.presentation.titleCard;
      return {
        ...current,
        style: { ...applyLyricAppearance(current.style, style.lyrics ?? current.style), presetName },
        presentation: normalizeVideoPresentation({
          titleCard: style.title ? normalizeTitleCard({ ...style.title, title, subtitle }) : current.presentation.titleCard,
          logo: style.logo ?? current.presentation.logo,
          openingAudio: style.openingAudio ?? current.presentation.openingAudio,
          openingAnimation: style.openingAnimation ?? current.presentation.openingAnimation,
          closingAnimation: style.closingAnimation ?? current.presentation.closingAnimation,
        }),
        ...(backdrop ? { backdrop: preview ?? null, loop: backdrop.backgroundLoop } : {}),
        palette: style.palette ?? current.palette,
        video: presetVideoOptions(style, current.video),
        audio: style.stemSeparation || style.lyricSynchronization || style.lyricFormatting
          ? readAudioSections({ ...current.audio, ...style }) : current.audio,
      };
    });
  };
  const saveVisualDraft = () => {
    if (!visualDraft) return;
    endInputHistory();
    visualHistory.reset();
    setOffsetDraft(undefined);
    setVideoExportOptions(visualDraft.video);
    if (visualDraft.audio?.lyricFormatting !== audioSettings?.lyricFormatting) setLyricFormatOverride(null);
    setAudioSettings(visualDraft.audio);
    setLyricStyle(visualDraft.style);
    setVideoPresentation(visualDraft.presentation);
    setBackground(visualDraft.backdrop);
    setBackgroundLoop(visualDraft.loop);
    setProjectPalette(visualDraft.palette);
  };
  const cancelVisualDraft = () => {
    endInputHistory();
    visualHistory.reset();
    setVisualDraft(current => current && { ...projectVisuals, session: Symbol() });
  };

  const visualHistory = useProjectHistory(visualDraft, setVisualDraft, {
    track: visualSettingsOpen && !projectTransition,
    equals: (left, right) => left === right || Boolean(left && right && left.session === right.session && sameVisualSettings(left, right)),
  });

  // Timing captures stay reversible until Finish Timing. Recovery keeps the original cues until then.
  const projectLines = timingSession?.frames[0].lines ?? lines;
  const currentProject = useMemo<StudioProject>(() => {
    const drafts = normalizeWordTimingDrafts(wordTimingDrafts, projectLines);
    const roster = normalizeSingers(singers, projectLyricStyle.highlightColor);
    const flags = normalizeFlaggedCueIds([...flaggedCueIds], projectLines);
    return {
      schema: 'com.thepropervolume.karaoke-studio', version: 1, title, artist, ...songMetadata, durationSeconds: duration,
      stems: stems.map(({ file: _file, url: _url, ...stem }) => stem),
      lyrics: projectLines.map(({ id, text, startSeconds, endSeconds, timingText, singer, words }) => (
        { id, text, startSeconds, endSeconds, timingText, singer, words }
      )),
      importedCdg: cdgPath, backgroundPath: projectBackdrop?.path ?? null, backgroundLoop: projectBackdropLoop,
      lyricStyle: projectLyricStyle, videoPresentation: projectPresentation, videoExportOptions,
      ...(audioSettings ? { audioSettings } : {}),
      ...(projectPalette ? { brandPalette: projectPalette } : {}),
      ...(roster.length ? { singers: roster } : {}), ...(Object.keys(drafts).length ? { wordTimingDrafts: drafts } : {}),
      ...(flags.length ? { flaggedCueIds: flags } : {}),
      ...(draftPending ? { lyricsDraft } : {}),
    };
  }, [videoExportOptions, audioSettings, title, artist, songMetadata, duration, stems, projectLines, cdgPath, projectBackdrop?.path, projectBackdropLoop, projectLyricStyle, projectPresentation, projectPalette, wordTimingDrafts, singers, flaggedCueIds, draftPending, lyricsDraft]);
  useEffect(() => {
    setExportResults(current => Object.keys(current).length ? {} : current);
  }, [currentProject, videoExportOptions, lyricOffset]);
  const projectChanged = useMemo(() => openedProject ? openedProject.snapshot !== JSON.stringify(currentProject)
    : Boolean(JSON.stringify(videoExportOptions) !== JSON.stringify(presetVideoOptions(freshAppearance, profile))
      || JSON.stringify(audioSettings ?? {}) !== JSON.stringify(readAudioSections(freshAppearance))
      || draftPending || stems.length || lines.length || singers.length || cdgPath || title || artist || Object.values(songMetadata).some(Boolean)
      || JSON.stringify(projectLyricStyle) !== JSON.stringify(normalizeLyricStyle(freshAppearance.lyrics))
      || JSON.stringify(projectPresentation) !== JSON.stringify(normalizeVideoPresentation({
        ...freshAppearance, titleCard: freshAppearance.title,
      }))
      || (projectBackdrop?.path ?? null) !== (freshAppearance.backdrop?.backgroundPath ?? null)
      || projectBackdropLoop !== (freshAppearance.backdrop?.backgroundLoop !== false)
      || JSON.stringify(projectPalette ?? fallbackPalette) !== JSON.stringify(freshAppearance.palette ?? fallbackPalette)),
  [profile, audioSettings, videoExportOptions, openedProject, currentProject, stems.length, lines.length, singers.length, cdgPath, title, artist,
    projectBackdrop?.path, projectBackdropLoop, projectLyricStyle, projectPresentation, projectPalette, freshAppearance, fallbackPalette]);
  const pendingLyrics = draftPending ? lyricsDraft : null;
  const historyFlags = useMemo(() => normalizeFlaggedCueIds([...flaggedCueIds], projectLines), [flaggedCueIds, projectLines]);
  const historyReview = useMemo(() => pruneAlignmentReview(projectLines, alignmentReview), [projectLines, alignmentReview]);
  const editSnapshot = useMemo(() => ({
    title, artist, songMetadata, stems, duration, lines: projectLines, singers, wordTimingDrafts, lyricsDraft, draftPending,
    cdgPath, decodedCdg, backdrop: projectBackdrop, loop: projectBackdropLoop, style: projectLyricStyle,
    presentation: projectPresentation, palette: projectPalette, video: videoExportOptions, audio: audioSettings, flags: historyFlags, review: historyReview,
  }), [title, artist, songMetadata, stems, duration, projectLines, singers, wordTimingDrafts, lyricsDraft, draftPending,
    cdgPath, decodedCdg, projectBackdrop, projectBackdropLoop, projectLyricStyle, projectPresentation, projectPalette, videoExportOptions, audioSettings, historyFlags, historyReview]);
  const history = useProjectHistory(editSnapshot, snapshot => {
    setTitle(snapshot.title);
    setArtist(snapshot.artist);
    setSongMetadata(snapshot.songMetadata);
    setLines(snapshot.lines);
    setSelectedWord(undefined);
    setSingers(snapshot.singers);
    setWordTimingDrafts(snapshot.wordTimingDrafts);
    setLyricsDraft(snapshot.lyricsDraft);
    setDraftPending(snapshot.draftPending);
    setCdgPath(snapshot.cdgPath);
    setDecodedCdg(snapshot.decodedCdg);
    setBackground(snapshot.backdrop);
    setBackgroundLoop(snapshot.loop);
    setLyricStyle(snapshot.style);
    setVideoPresentation(snapshot.presentation);
    setProjectPalette(snapshot.palette);
    cueEdit.current = null;
    setOffsetDraft(undefined);
    setVideoExportOptions(snapshot.video);
    setAudioSettings(snapshot.audio);
    setFlaggedCueIds(new Set(snapshot.flags));
    setAlignmentReview(snapshot.review);
    if (visualSettingsOpen) {
      visualHistory.reset();
      setVisualDraft(current => current && {
        style: snapshot.style, presentation: snapshot.presentation, backdrop: snapshot.backdrop, loop: snapshot.loop, palette: snapshot.palette, video: snapshot.video, audio: snapshot.audio,
        session: Symbol(),
      });
    }
    if (stemRef.current === snapshot.stems) setDuration(snapshot.duration);
    else {
      const playingSource = player.current?.snapshot();
      const sameSources = duration === snapshot.duration && playingSource?.ready && playingSource.generation === generation.current
        && stemRef.current.length === snapshot.stems.length && snapshot.stems.every((stem, index) => {
          const current = stemRef.current[index];
          return stem.id === current.id && stem.url === current.url && stem.role === current.role && stem.voice === current.voice
            && stem.name === current.name && stem.path === current.path && stem.file === current.file && stem.durationSeconds === current.durationSeconds;
        });
      // Undoing a gain adjustment should keep the decoded tracks and current playback running.
      if (sameSources) applyStemGains(snapshot.stems);
      else void loadStems(snapshot.stems, snapshot.duration, true);
    }
  }, {
    track: !projectTransition && !timing,
    equals: (a, b) => a === b || (
      a.title === b.title && a.artist === b.artist && a.songMetadata === b.songMetadata && a.stems === b.stems && a.duration === b.duration &&
      a.lines === b.lines && a.singers === b.singers && a.wordTimingDrafts === b.wordTimingDrafts &&
      a.lyricsDraft === b.lyricsDraft && a.draftPending === b.draftPending && a.cdgPath === b.cdgPath &&
      a.decodedCdg === b.decodedCdg && a.backdrop === b.backdrop && a.loop === b.loop && a.style === b.style &&
      a.video === b.video && a.audio === b.audio && a.presentation === b.presentation && a.palette === b.palette && a.flags.length === b.flags.length && a.flags.every((id, i) => id === b.flags[i]) &&
      a.review.size === b.review.size && [...a.review].every(([id, line]) => b.review.get(id) === line)
    ),
  });
  resetProjectHistory.current = history.reset;
  const editHistory = visualSettingsOpen ? visualHistory : history;
  const endInputHistory = () => {
    groupedHistoryInput.current = null;
    history.endGroup();
    visualHistory.endGroup();
  };

  useEffect(() => {
    if (projectTransition) return;
    let current = true;
    const draft = projectChanged ? {
      project: currentProject,
      origin: openedProject ? { file: openedProject.file, revision: openedProject.revision } : null,
      lyricsDraft: pendingLyrics,
    } : null;
    void window.studio.updateRecovery(draft).then(
      () => { if (current) setRecoveryError(''); },
      cause => { if (current) setRecoveryError(cause instanceof Error ? cause.message : String(cause)); },
    );
    return () => { current = false; };
  }, [currentProject, openedProject, pendingLyrics, projectChanged, projectTransition]);

  const showRecovery = async () => {
    if (separationJob.current) return;
    setRecoveryOpen(true);
    try { await refreshRecovery(); }
    catch (cause) { setRecoveryError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const restoreRecovery = async (entry: StudioRecoveryEntry) => {
    if (separationJob.current) return;
    if (projectChanged && !window.confirm('Replace the current unsaved changes with this recovery draft?')) return;
    setBusy(true); setProjectTransition(true); setError('');
    try {
      const draft = await window.studio.loadRecovery(entry.id);
      if (!draft) throw new Error('This recovery draft is no longer available.');
      await applyProject(draft, true);
      // Keep the original draft until its replacement has reached disk.
      await window.studio.updateRecovery(draft);
      await window.studio.discardRecovery(entry.id);
      await refreshRecovery();
      setRecoveryOpen(false);
    } catch (cause) { setRecoveryError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); setProjectTransition(false); }
  };
  const discardRecovery = async (entry: StudioRecoveryEntry) => {
    if (!window.confirm('Permanently discard this recovery draft?')) return;
    setBusy(true);
    try {
      await window.studio.discardRecovery(entry.id);
      const remaining = await refreshRecovery();
      if (!remaining.length) setRecoveryOpen(false);
    } catch (cause) { setRecoveryError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  const openProject = async (recentFile?: string) => {
    if (separationJob.current) return;
    if (projectChanged && !window.confirm('Open another project and discard unsaved changes?')) return;
    setBusy(true); setProjectTransition(true); setError('');
    try {
      const opened = await window.studio.openProject(recentFile);
      if (opened) await applyOpenedProject(opened);
    } catch (cause) { setError(preferenceError(cause)); }
    finally { setBusy(false); setProjectTransition(false); }
  };
  const openImportedSong = async ({ file, suggestedDetails }: StudioSongImport) => {
    const keepDraft = projectChanged;
    setProjectTransition(true);
    try {
      const opened = await window.studio.openImportedSong(file);
      if (keepDraft) {
        // Rotate the recovery session only after the original project's latest edits are on disk.
        await window.studio.updateRecovery({ project: currentProject, origin: openedProject, lyricsDraft: pendingLyrics });
        setRecoveryEntries(await window.studio.startRecovery());
      }
      setError('');
      await applyOpenedProject(opened);
      setStatus(['Imported ' + basename(file) + '.',
        suggestedDetails ? 'Check the song title and artist.' : '',
        keepDraft ? 'Previous edits are in Project Recovery.' : ''].filter(Boolean).join(' '));
    } catch (cause) {
      throw new Error('The imported project was saved, but it could not be opened. ' + preferenceError(cause), { cause });
    } finally { setProjectTransition(false); }
  };
  const saveProject = async (saveAs = false): Promise<StudioProjectOrigin | undefined> => {
    if (busy || projectTransition || (saveAs && separationJob.current) || (!saveAs && !projectChanged && !visualChangesPending && !timing)) return;
    // Build the exact snapshot now. Applying React state before the write would save
    // the previous render and lose the user's draft on dialog cancellation.
    const snapshot = { ...currentProject };
    if (visualChangesPending) {
      snapshot.lyricStyle = lyricStyle;
      snapshot.videoPresentation = videoPresentation;
      snapshot.backgroundPath = background?.path ?? null;
      snapshot.backgroundLoop = backgroundLoop;
      snapshot.brandPalette = visualDraft.palette;
      snapshot.videoExportOptions = visualDraft.video;
      snapshot.audioSettings = visualDraft.audio;
      snapshot.singers = normalizeSingers(singers, lyricStyle.highlightColor);
    }
    if (timingSession) snapshot.lyrics = completeTimingSession(timingSession, currentPlayhead());
    setBusy(true); setError('');
    try {
      const saved = await window.studio.saveProject(snapshot, saveAs ? undefined : openedProject ?? undefined);
      if (!saved) return;
      if (visualChangesPending) saveVisualDraft();
      else if (timingSession) {
        endTiming(true);
        setLines(saved.project.lyrics);
        setWordTimingDrafts(saved.project.wordTimingDrafts ?? {});
      } else history.withoutRecording();
      const style = normalizeLyricStyle(saved.project.lyricStyle);
      const presentation = normalizeVideoPresentation(saved.project.videoPresentation);
      setSongMetadata(pickMetadata(saved.project));
      setLyricStyle(style);
      setVideoPresentation(presentation);
      setProjectPalette(saved.project.brandPalette);
      setVisualDraft(current => current && { ...current, style, presentation, palette: saved.project.brandPalette });
      setSingers(saved.project.singers ?? []);
      setOpenedProject({ file: saved.file, revision: saved.revision, snapshot: JSON.stringify(saved.project) });
      setStatus('Saved ' + basename(saved.file) + '.');
      return { file: saved.file, revision: saved.revision };
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  const exportFiles = async (formats: ExportFormat[]) => {
    if (busy || exporting.current || !formats.length || timing) return;
    const useCdg = !lines.length && Boolean(cdgPath);
    const card = videoPresentation.titleCard;
    const needs = (issue: ProjectFileIssue) => formats.some(format => {
      if (format === 'tpvkit') return true;
      if (format === 'original-cdg') return issue.kind === 'cdg';
      if (format === 'mp3g' || format === 'cdg') {
        return (issue.kind === 'audio' && format === 'mp3g') || issue.kind === (useCdg ? 'cdg' : 'lyricFont');
      }
      if (format !== 'mp4') return false;
      switch (issue.kind) {
        case 'cdg': return useCdg;
        case 'songBackdrop': return !useCdg || card.enabled && card.backgroundSource === 'song';
        case 'lyricFont': return !useCdg || card.enabled;
        case 'titleBackground': return card.enabled;
        case 'footerFont': return card.enabled && Boolean(card.footer.trim());
        default: return true;
      }
    });
    if (projectFileIssues.some(needs)) {
      setProjectFilesError('Locate the files needed for this export, then try exporting again.');
      setProjectFilesOpen(true);
      return;
    }
    exporting.current = true;
    setBusy(true); setError(''); setExportResults({});
    setStatus(formats.length > 1 ? 'Choose an export folder…' : 'Choose an output file…');
    const stopProgress = window.studio.onExportProgress(step => {
      setExportProgress(step);
      setStatus(exportProgressLabel(step));
      setExportResults(current => current[step.format] === step.state ? current : { ...current, [step.format]: step.state });
    });
    try {
      const shifted = lines.length && formats.some(format => format !== 'tpvkit' && format !== 'original-cdg');
      const videoOptions = normalizeVideoExportOptions({ ...videoExportOptions, lyricOffsetMs: shifted ? Number(lyricOffset) : 0 });
      const saved = await window.studio.exportFiles({ formats, project: currentProject, projectFile: openedProject?.file, videoOptions });
      if (!saved) setStatus('Export canceled.');
      else setStatus(formats.length > 1 ? 'Exported ' + formats.length + ' files.' : 'Saved ' + basename(saved[formats[0]]!) + '.');
    } catch (cause) {
      setError(preferenceError(cause)); setStatus('Export did not finish successfully.');
    } finally {
      stopProgress(); setExportProgress(undefined); exporting.current = false; setBusy(false);
    }
  };

  const editorInert = projectTransition || recoveryOpen || voiceRecorderOpen || songImportOpen || settingsOpen || appearanceOpen
    || projectFilesOpen || singerAssignmentOpen || Boolean(wordEditor);
  const historyEnabled = !editorInert && !busy && !timing;
  const menuEnabled = historyEnabled && !visualChangesPending;
  const canUndo = visualHistory.canUndo && visualSettingsOpen || (!visualChangesPending && history.canUndo);
  const canRedo = visualHistory.canRedo && visualSettingsOpen || (!visualChangesPending && history.canRedo);
  const helpEnabled = settingsLoaded && !projectTransition && !recoveryOpen && !voiceRecorderOpen && !songImportOpen
    && !appearanceOpen && !visualChangesPending && !projectFilesOpen && !wordEditor;
  const hasStems = stems.length > 0, hasLyrics = lines.length > 0, hasCdg = Boolean(cdgPath), canStyle = !cdgPlayer;
  const openPreferences = (section: StudioPreferenceSection = 'tools') => { setSettingsSection(section); setSettingsOpen(true); };
  const pickAudio = () => { void window.studio.chooseAudioFiles().then(addLocalPaths).catch(cause => setError(preferenceError(cause))); };
  const showSongUrlImport = () => {
    if (!menuEnabled || separationJob.current) return;
    const focused = document.activeElement;
    songImportReturnFocus.current = focused instanceof HTMLElement && focused !== document.body ? focused : null;
    cancelCountIn();
    if (generation.current) player.current?.pause(generation.current);
    setPlaying(false);
    setSongImportOpen(true);
  };
  const closeSongUrlImport = () => {
    const previous = songImportReturnFocus.current;
    songImportReturnFocus.current = null;
    setSongImportOpen(false);
    requestAnimationFrame(() => {
      const target = previous?.isConnected ? previous : songTitleInput.current;
      if (target && !target.closest('[inert]')) target.focus();
    });
  };
  const pickLyrics = () => {
    setVisualDraft(null);
    setHideInspector(false);
    setWorkspace('lyrics');
    setBusy(true);
    void window.studio.chooseLyricFile().then(file => { if (file) importLyrics(file); })
      .catch(cause => setError(preferenceError(cause))).finally(() => setBusy(false));
  };
  const shortcutHint = (label: string, action: StudioShortcutAction) => {
    const hint = studioShortcutHint(shortcuts, action);
    return hint ? `${label} (${hint})` : label;
  };
  const menuAction = useRef<(action: StudioMenuAction, file?: string) => void>(() => {});
  menuAction.current = (action, file) => {
    if (action === 'open-external' && file) { setExternalProject(file); return; }
    if (action === 'keybindings' || action === 'check-for-updates') {
      if (!helpEnabled) return;
      openPreferences(action === 'keybindings' ? 'shortcuts' : 'updates');
      if (action === 'check-for-updates') {
        void window.studio.checkForUpdate().catch(cause => setError(preferenceError(cause)));
      }
      return;
    }
    if (action === 'undo-project' || action === 'redo-project') {
      if (!historyEnabled || document.querySelector('dialog:modal')) return;
      const undo = action === 'undo-project';
      const inAppearance = visualSettingsOpen && (visualChangesPending || (undo ? visualHistory.canUndo : visualHistory.canRedo));
      const target = inAppearance ? visualHistory : history;
      endInputHistory();
      if ((undo ? target.undo : target.redo)()) {
        setStatus(undo ? 'Undid the last edit.' : 'Redid the last undone edit.');
      }
      return;
    }
    if (action === 'save') { void saveProject(); return; }
    if (!menuEnabled) return;
    switch (action) {
      case 'open': void openProject(); break;
      case 'open-recent': if (file) void openProject(file); break;
      case 'save-as': void saveProject(true); break;
      case 'import-url': showSongUrlImport(); break;
      case 'find-lyrics': selectWorkspace('lyrics'); setSearchRequest(current => current + 1); break;
      case 'preferences': openPreferences(); break;
      case 'appearance': setAppearanceOpen(true); break;
      case 'lyrics-style': openVisualDraft('lyricStyle'); break;
      case 'theme-day': setAppearance(current => ({ ...current, theme: 'day' })); break;
      case 'theme-night': setAppearance(current => ({ ...current, theme: 'night' })); break;
      case 'accent-blue': setAppearance(current => ({ ...current, accent: 'blue' })); break;
      case 'accent-pink': setAppearance(current => ({ ...current, accent: 'pink' })); break;
      case 'accent-purple': setAppearance(current => ({ ...current, accent: 'purple' })); break;
      case 'export-mp4': if (hasStems) void exportFiles(['mp4']); break;
      case 'export-kit': if (hasStems) void exportFiles(['tpvkit']); break;
      case 'export-cdg': if (hasLyrics) void exportFiles(['cdg']); break;
      case 'export-cdg-original': if (hasCdg) void exportFiles(['original-cdg']); break;
      case 'export-lrc': if (hasLyrics) void exportFiles(['lrc']); break;
      case 'export-srt': if (hasLyrics) void exportFiles(['srt']); break;
      case 'export-json': if (hasLyrics) void exportFiles(['json']); break;
    }
  };
  useEffect(() => window.studio.onMenuAction((action, file) => menuAction.current(action, file)), []);
  useEffect(() => {
    if (!externalProject || !menuEnabled || separationProgress) return;
    const approved = !projectChanged || window.confirm('Open another project and discard unsaved changes?');
    setExternalProject(null);
    if (approved) { setBusy(true); setProjectTransition(true); setError(''); }
    void window.studio.openExternalProject(externalProject, approved)
      .then(opened => opened ? applyOpenedProject(opened) : undefined)
      .catch(cause => setError(preferenceError(cause)))
      .finally(() => { if (approved) { setBusy(false); setProjectTransition(false); } });
  }, [externalProject, menuEnabled, separationProgress, projectChanged, draftPending, applyOpenedProject]);
  useEffect(() => {
    void window.studio.updateMenu({ editing: menuEnabled, help: helpEnabled, stems: hasStems, lyrics: hasLyrics, cdg: hasCdg,
      canQuit: menuEnabled && !editingTrack && !separationProgress && !projectChanged && !visualChangesPending,
      save: !busy && !projectTransition && (projectChanged || visualChangesPending || timing), undo: historyEnabled && canUndo, redo: historyEnabled && canRedo,
      projectSwitch: !separationProgress, theme: appearance.theme, accent: appearance.accent }).catch(() => { /* Toolbar actions remain available. */ });
  }, [menuEnabled, editingTrack, helpEnabled, hasStems, hasLyrics, hasCdg, projectChanged, visualChangesPending, timing, busy, projectTransition,
    canUndo, canRedo, historyEnabled, separationProgress, appearance.theme, appearance.accent]);
  const handleShortcut = useRef<(event: KeyboardEvent) => void>(() => {});
  handleShortcut.current = event => {
    if (event.defaultPrevented || busy || projectTransition) return;
    if (studioShortcutForEvent(shortcuts, event, false) === 'save') {
      event.preventDefault();
      // Inline editors such as the title commit on blur.
      if (document.activeElement instanceof HTMLInputElement && document.activeElement.closest('.track-name')) {
        const input = document.activeElement;
        flushSync(() => input.blur());
      }
      menuAction.current('save');
      return;
    }
    if (editorInert) return;
    const action = studioShortcutForEvent(shortcuts, event, timing);
    if (!action) return;
    if (action === 'find-lyrics') {
      event.preventDefault();
      if (visualChangesPending) { setStatus('Save or cancel the Appearance changes before searching the Cue Sheet.'); return; }
      menuAction.current('find-lyrics');
      return;
    }
    const playbackShortcut = ['play-pause', 'restart', 'skip-backward', 'skip-forward'].includes(action);
    const historyShortcut = action === 'undo-project' || action === 'redo-project';
    if ((visualChangesPending && !playbackShortcut && !historyShortcut) || (videoPreviewOwnsPlayback && playbackShortcut)) return;
    if (action === 'split-line' && (workspace !== 'lyrics' || !selectedCue)) return;
    event.preventDefault();
    switch (action) {
      case 'open': case 'save': case 'save-as': case 'undo-project': case 'redo-project': case 'preferences': case 'keybindings':
      case 'appearance': case 'lyrics-style': case 'export-mp4': case 'export-kit': case 'export-cdg': case 'export-lrc':
        menuAction.current(action); break;
      case 'play-pause': if (stems.some(stem => stem.url)) void togglePlay(); break;
      case 'restart': if (previewDuration) seek(0); break;
      case 'skip-backward': if (previewDuration) skip(-5); break;
      case 'skip-forward': if (previewDuration) skip(10); break;
      case 'import-audio': pickAudio(); break;
      case 'import-url': showSongUrlImport(); break;
      case 'import-lyrics': pickLyrics(); break;
      case 'choose-background': if (canStyle) void chooseBackground(); break;
      case 'format-lyrics': if ((lyricsDraft.trim() || cueText) && !lyricVersions) formatLyrics(); break;
      case 'build-cues': if (lyricsDraft.trim() && !lyricVersions) makeLines(); break;
      case 'align-lyrics': if (hasLyrics && alignmentSource && settingsLoaded) void alignLyrics(); break;
      case 'time-lines': if (canStartTiming) void beginTiming('line'); break;
      case 'time-words': if (canStartTiming) void beginTiming('word'); break;
      case 'split-words': splitSelectedCue(); break;
      case 'split-line': if (selectedCue) splitCueAtPlayhead(selectedCue); break;
      case 'tap-timing': tapTiming(); break;
      case 'undo-timing': undoTiming(); break;
      case 'redo-timing': redoTiming(); break;
      case 'finish-timing': finishTiming(); break;
      case 'cancel-timing': cancelTiming(); break;
      case 'toggle-fullscreen': void window.studio.toggleFullScreen().catch(cause => setError(preferenceError(cause))); break;
    }
  };
  useEffect(() => {
    const handle = (event: KeyboardEvent) => handleShortcut.current(event);
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);

  const canStartTiming = Boolean(lines.length && player.current?.snapshot()?.ready && !busy && !timing);
  const activeCue = lines.findIndex(line => position >= line.startSeconds && position < line.endSeconds);
  const selectedCue = lines.find(line => line.id === selectedCueId) ?? lines[activeCue];
  const canSyncLyrics = Boolean(lines.length && alignmentSource && settingsLoaded && !busy && !timing);
  const currentCueIndex = selectedCue ? lines.indexOf(selectedCue) : -1;
  const timingReviewCues = useMemo(() => lines.flatMap((line, index) =>
    flaggedCueIds.has(line.id) || alignmentReview.get(line.id) === line ? [{ line, index }] : []), [lines, flaggedCueIds, alignmentReview]);
  const activeReviewId = selectedCue && timingReviewCues.some(({ line }) => line === selectedCue) ? selectedCue.id : '';
  const previousReview = timingReviewCues.filter(({ index }) => index < currentCueIndex).at(-1);
  const nextReview = timingReviewCues.find(({ index }) => index > currentCueIndex);
  const canListenToReview = Boolean(player.current?.snapshot()?.ready && !busy && !timing);
  const selectedSyncScope = contiguousCueSelection(lines, cueSelection, currentCueIndex);
  const playheadCueIndex = cueFromPlayhead(lines, position);
  const syncCueToEnd = (index: number) => void alignLyrics({ startIndex: index, endIndex: lines.length - 1 });
  const syncPlayheadToEnd = () => {
    const playheadSeconds = currentPlayhead();
    const startIndex = cueFromPlayhead(lines, playheadSeconds);
    if (startIndex >= 0) void alignLyrics({ startIndex, endIndex: lines.length - 1, playheadSeconds });
  };
  const shiftIds = new Set(lines.filter(line => shiftScope === 'all' || (shiftScope === 'line'
    ? line.id === selectedCue?.id : cueSelection.has(line.id))).map(line => line.id));
  function selectCueRange(id: string, extend: boolean) {
    const anchor = lines.findIndex(line => line.id === cueSelectionAnchor.current);
    const clicked = lines.findIndex(line => line.id === id);
    setCueSelection(current => {
      const next = new Set(current);
      if (extend && anchor >= 0) {
        for (const line of lines.slice(Math.min(anchor, clicked), Math.max(anchor, clicked) + 1)) next.add(line.id);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (!extend || anchor < 0) cueSelectionAnchor.current = id;
  }
  const splitSelectedCue = () => { if (selectedCue) splitCue(selectedCue.id); };
  const multipleSingers = singerCount > 1;
  const showCueSelection = syncSectionOpen || shiftOpen && shiftScope === 'selection';
  const projectTitle = title.trim() || 'Untitled Project';
  const fileName = openedProject ? basename(openedProject.file) : undefined;
  const projectBlocked = visualChangesPending ? 'Save or cancel the Appearance changes first.'
    : timing ? 'Finish or cancel the timing session first.' : busy ? 'Wait for the current operation to finish.' : undefined;
  const projectSwitchReason = projectBlocked ?? (separationProgress ? 'Wait for stem separation to finish.' : undefined);
  const saveDisabledReason = busy ? 'Wait for the current operation to finish.'
    : projectChanged || visualChangesPending || timing ? undefined : 'There are no changes to save.';
  const projectSwitchDisabled = Boolean(projectSwitchReason);
  const playbackDisabledReason = videoPreviewOwnsPlayback ? 'Use the video preview controls above.' : undefined;
  const waveformRelevant = workspace === 'audio' || workspace === 'lyrics';
  const backdropName = background?.path ? basename(background.path) : '';
  const previewHeading = visualSettingsOpen ? 'Appearance' : 'Singer Preview';
  const { title: _presetTitle, subtitle: _presetSubtitle, ...titleStyle } = videoPresentation.titleCard;
  const { logo, openingAnimation: opening, closingAnimation: closing } = videoPresentation;
  const palette = (visualSettingsOpen ? visualDraft.palette : projectPalette) ?? fallbackPalette;
  const presetControls = <AppearancePresetControls kind="appearance" value={{
    ...videoSectionsFrom(visualDraft?.video ?? videoExportOptions),
    ...audioSectionsFrom(applyAudioSections(profile, visualDraft?.audio ?? audioSettings ?? {})),
    lyrics: captureSingerAppearance(lyricStyle, singers), title: titleStyle, logo, openingAudio: videoPresentation.openingAudio, openingAnimation: opening, closingAnimation: closing, palette,
    backdrop: { backgroundPath: background?.path ?? null, backgroundLoop },
  }} onChange={applyAppearancePreset} onDefaultSaved={setFreshAppearance} />;
  const appearanceSections = { section: activeAppearanceSection, changeSection: changeAppearanceSection };
  const updateVisualLyrics = (style: LyricStyle) => setVisualDraft(current => current && { ...current, style });
  const soloSingerOverride = singerCount === 1 ? lyricStyle.singerColors?.[0] : undefined;
  const singerColors = singerCount > 1 || soloSingerOverride ? <div className="singer-appearance stack">
    {singerSlots.slice(0, singerCount).map(slot => {
      const singer = getStudioSinger(slot, singers, lyricStyle.highlightColor, lyricStyle.singerColors);
      const label = singer.name || 'Singer ' + slot;
      const { activeColor, inactiveColor } = singerLyricColors(lyricStyle, slot, singers, singerCount > 1);
      return <section key={slot}>
        <h4><ColorSwatch color={activeColor} />{label}</h4>
        <div className="preferences-fields">
          <ColorControl label={label + ' Upcoming Fill'} hint="Color of this singer’s lyrics before they are sung."
            value={inactiveColor} change={upcomingColor => updateVisualLyrics(updateSingerAppearance(lyricStyle, singers, slot, { upcomingColor }))}
            reset={() => updateVisualLyrics(updateSingerAppearance(lyricStyle, singers, slot, { upcomingColor: undefined }))} />
          <ColorControl label={label + ' Sung Fill'} hint="Color of this singer’s lyrics as they are sung."
            value={activeColor} change={color => updateVisualLyrics(updateSingerAppearance(lyricStyle, singers, slot, { color }))}
            reset={() => updateVisualLyrics(updateSingerAppearance(lyricStyle, singers, slot, { color: undefined }))} />
        </div>
      </section>;
    })}
  </div> : undefined;
  const brandSwatches = <div className="appearance-brand-swatches">
    <button type="button" onClick={() => changeAppearanceSection('brandPalette', true)}
      aria-label="Edit Brand Color Palette" data-tip="Edit brand colors."><StudioIcon name="palette" /></button>
    <div className="color-swatch-strip" aria-label="Brand colors">
      {palette.colors.map((color, index) => <span key={index} data-tip={color}><ColorSwatch color={color} /></span>)}
    </div>
  </div>;

  const insertLine = (anchorId: string, side: 'before' | 'after') => {
    if (busy || timingSessionRef.current || editorInert) return;
    const result = insertLyricCue(linesRef.current, anchorId, side, crypto.randomUUID(), previewDuration);
    if (!result) return;
    endInputHistory();
    setLines(result.lines);
    setCompactCueSheet(false);
    setSelectedWord(undefined);
    setSelectedCueId(result.line.id);
    setTimelineCue({ id: result.line.id, focusInput: true });
    setStatus('Inserted a lyric line.');
  };
  const showCueMenu = (line: LyricLine, textEditing = false) => {
    if (busy || timing) return;
    const index = lines.indexOf(line);
    if (index === -1) return;
    const playhead = currentPlayhead();
    const draft = wordTimingDrafts[line.id];
    const canSplit = !draft && !line.words.length && Boolean(line.text.trim());
    const splitLine = Boolean(planLyricLineSplit(line, playhead, draft));
    const flag = flaggedCueIds.has(line.id) ? 'clear' : line.text.trim() ? 'mark' : undefined;
    const selection = Boolean(cueSelection.size > 1 && selectedSyncScope && cueSelection.has(line.id));
    setSelectedCueId(line.id);
    setSelectedWord(undefined);
    void window.studio.timingContextMenu({ kind: 'cue-line', split: canSplit, splitLine, flag, sync: canSyncLyrics, selection, textEditing,
      mergePrevious: index > 0, mergeNext: index < lines.length - 1 })
      .then(action => {
        if (action === 'insert-before') insertLine(line.id, 'before');
        if (action === 'insert-after') insertLine(line.id, 'after');
        if (action === 'split-words') splitCue(line.id);
        if (action === 'split-line') splitCueAtPlayhead(line, playhead);
        if (action === 'toggle-flag') toggleCueFlag(line.id);
        if (action === 'sync-cue') void alignLyrics({ startIndex: index, endIndex: index });
        if (action === 'sync-selection' && selectedSyncScope) void alignLyrics(selectedSyncScope);
        if (action === 'sync-to-end') syncCueToEnd(index);
        if (action === 'merge-previous') mergeCue(line, -1);
        if (action === 'merge-next') mergeCue(line, 1);
        if (action === 'delete-cue') deleteCue(line.id);
      }).catch(cause => setError(preferenceError(cause)));
  };
  const reorderCue = (source: string, target: string) => {
    if (busy || timingSessionRef.current || editorInert) return;
    const result = reorderLyricCue(linesRef.current, wordTimingDrafts, source, target);
    if (!result) return;
    endInputHistory();
    setLines(result.lines);
    setWordTimingDrafts(result.wordTimingDrafts);
    if (!draftPending) setLyricsDraft(result.lines.map(lyricTimingInput).join('\n'));
    setSelectedCueId(source);
    setSelectedWord(current => current?.lineId === source ? current : undefined);
    setTimelineCue({ id: source, focusReorder: true });
    setStatus(`Moved line to position ${result.lines.findIndex(line => line.id === source) + 1}.`);
  };
  const canReorderCues = workspace === 'lyrics' && !busy && !timing && !editorInert && lines.length > 1;
  const cueReorder = useCueSheetReorder(cueScrollRef, canReorderCues, reorderCue);
  const reorderSourceIndex = cueReorder.preview ? lines.findIndex(line => line.id === cueReorder.preview?.source) : -1;
  const selectWord = (target: LyricWordRef | undefined) => {
    if (target && target.lineId !== selectedCueId) revealTimelineCue(target.lineId);
    setSelectedWord(target);
  };
  const commitWordEdit = (result: ReturnType<typeof editLyricWord>, message: string) => {
    if (!result) return false;
    endInputHistory();
    setLines(result.lines);
    setWordTimingDrafts(result.wordTimingDrafts);
    if (!draftPending) setLyricsDraft(result.lines.map(lyricTimingInput).join('\n'));
    const surviving = new Set(result.lines.map(cue => cue.id));
    const retain = (ids: ReadonlySet<string>) => new Set([...ids].filter(id => surviving.has(id)));
    setFlaggedCueIds(retain);
    setAlignmentReview(current => pruneAlignmentReview(result.lines, current));
    setCueSelection(retain);
    if (cueSelectionAnchor.current && !surviving.has(cueSelectionAnchor.current)) cueSelectionAnchor.current = undefined;
    setExpandedWordCues(current => {
      const expanded = retain(current);
      if (result.selectedId) expanded.add(result.selectedId);
      return expanded;
    });
    setSelectedCueId(result.selectedId);
    setSelectedWord(result.selectedId && result.selectedWordIndex !== undefined
      ? { lineId: result.selectedId, wordIndex: result.selectedWordIndex } : undefined);
    setTimelineCue(result.selectedId ? { id: result.selectedId } : undefined);
    setStatus(message);
    return true;
  };
  const deleteWord = (lineId: string, wordIndex: number) => {
    if (busy || timingSessionRef.current) return false;
    return commitWordEdit(deleteLyricWord(linesRef.current, wordTimingDrafts, { lineId, wordIndex }), 'Deleted lyric word.');
  };
  const showWordEditor = (lineId: string, wordIndex: number) => {
    if (busy || timingSessionRef.current) return;
    const line = linesRef.current.find(cue => cue.id === lineId);
    if (!line) return;
    const units = line.words.length ? line.words.map(word => word.text)
      : wordTimingDrafts[lineId] ? lyricTimingTokens(line) : [];
    const text = units[wordIndex];
    if (!text?.trim()) return;
    const joins = (a?: string, b?: string) => Boolean(a && b && !/\s$/.test(a) && !/^\s/.test(b));
    const target = { lineId, wordIndex };
    selectWord(target);
    setWordEditor({
      target, line, text: text.trim(),
      syllable: joins(units[wordIndex - 1], text) || joins(text, units[wordIndex + 1]),
      returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : undefined,
    });
  };
  const showWordMenu = (lineId: string, wordIndex: number) => {
    if (busy || timingSessionRef.current) return;
    const line = linesRef.current.find(cue => cue.id === lineId);
    if (!line) return;
    selectWord({ lineId, wordIndex });
    void window.studio.timingContextMenu({ kind: 'word' }).then(action => {
      if (!linesRef.current.includes(line)) return;
      if (action === 'edit-word') showWordEditor(lineId, wordIndex);
      if (action === 'delete-word') deleteWord(lineId, wordIndex);
    }).catch(cause => setError(preferenceError(cause)));
  };
  const moveWord = (lineId: string, wordIndex: number, at: number, targetLineId?: string) => {
    if (busy || timingSessionRef.current) return;
    commitWordEdit(placeLyricWord(linesRef.current, wordTimingDrafts, { lineId, wordIndex }, {
      at, targetLineId, duration: previewDuration, newLineId: crypto.randomUUID(),
    }), 'Moved lyric word.');
  };
  const jumpToLyric = (hit: LyricHit) => {
    if (busy || timingSessionRef.current || editorInert) return;
    if (generation.current) player.current?.pause(generation.current);
    revealTimelineCue(hit.lineId);
    setSelectedWord(hit.wordIndex === undefined ? undefined : { lineId: hit.lineId, wordIndex: hit.wordIndex });
    setSearchPosition({ at: hit.startSeconds });
    seek(hit.startSeconds);
  };
  const replaceMatches = (hits: LyricHit[], replacement: string) => {
    if (busy || timingSessionRef.current || editorInert) return;
    try {
      const changed = replaceLyrics(linesRef.current, wordTimingDrafts, hits, replacement);
      if (changed.affectedIds.length) {
        commitWordEdit(changed, 'Replaced ' + hits.length + (hits.length === 1 ? ' match.' : ' matches.'));
      } else setStatus('No lyrics changed.');
    } catch (cause) { setError(preferenceError(cause)); }
  };
  const useWordClipboard = (action: 'copy' | 'cut' | 'paste', target?: LyricWordRef, blocks?: BlockRef[]) => {
    if (workspace !== 'lyrics' || busy || timingSessionRef.current || editorInert) return false;
    const current = linesRef.current;
    if (action === 'paste') {
      const word = wordClipboard.current;
      if (!word) return false;
      const at = livePosition() ?? position;
      if ('lines' in word) {
        const result = pasteBlocks(current, wordTimingDrafts, word, at, previewDuration);
        if (!commitWordEdit(result, 'Pasted the selection at the playhead.')) {
          setStatus('The selection does not fit at the playhead. Choose an earlier point.');
        }
        return true;
      }
      const active = current.find(cue => cue.id === selectedCueId && at >= cue.startSeconds && at < cue.endSeconds);
      const result = placeLyricWord(current, wordTimingDrafts, word, {
        at, duration: previewDuration, newLineId: crypto.randomUUID(), targetLineId: active?.id,
      });
      if (!commitWordEdit(result, 'Pasted lyric word at the playhead.')) {
        setStatus('Move the playhead to a position where the word can be pasted.');
      }
      return true;
    }
    if (blocks?.length) {
      const clip = copyBlocks(current, wordTimingDrafts, blocks);
      if (!clip) { setStatus('Check the selected lyric timings before copying.'); return true; }
      if (action === 'cut' && !commitWordEdit(removeBlocks(current, wordTimingDrafts, blocks), 'Cut the selected lyric blocks.')) return false;
      wordClipboard.current = clip;
      if (action === 'copy') setStatus('Copied ' + blocks.length + (blocks.length === 1 ? ' lyric block.' : ' lyric blocks.'));
      return true;
    }
    if (!target) return false;
    const word = copyLyricWord(current, wordTimingDrafts, target);
    if (!word) return false;
    if (action === 'cut' && !commitWordEdit(deleteLyricWord(current, wordTimingDrafts, target), 'Cut lyric word.')) return false;
    wordClipboard.current = word;
    if (action === 'copy') setStatus('Copied lyric word.');
    return true;
  };
  const commitWaveformTiming = (before: LyricLine, after: LyricLine, edit: WaveformTimingEdit) => {
    if (busy || timing || !linesRef.current.includes(before)) return;
    history.endGroup();
    setLines(current => current.map(line => line === before ? after : line));
    if (edit.wordIndex === undefined && wordTimingDrafts[before.id]) {
      setWordTimingDrafts(current => ({
        ...current,
        [before.id]: current[before.id].map(word => ({
          startSeconds: word.startSeconds === undefined ? undefined : mapCueTime(before, after, word.startSeconds),
          endSeconds: word.endSeconds === undefined ? undefined : mapCueTime(before, after, word.endSeconds),
        })),
      }));
    }
  };

  return <BrandPaletteContext.Provider value={palette}><div className="app-shell" data-theme={appearance.theme} data-accent={appearance.accent}
    style={{ '--inspector-width': inspectorWidth + 'px' } as CSSProperties}
    onInputCapture={event => {
      const input = event.target;
      if (input instanceof Element && input.matches('[data-history-edit]') && input !== groupedHistoryInput.current) {
        groupedHistoryInput.current = input;
        editHistory.beginGroup();
      }
    }}
    onBlurCapture={event => { if (event.target === groupedHistoryInput.current) endInputHistory(); }}
    onPointerDownCapture={event => {
      if ((event.target as HTMLElement).closest('[data-history-drag], .syllable-divider')) editHistory.beginGroup();
    }}
    onPointerUp={event => {
      if ((event.target as HTMLElement).closest('[data-history-drag], .syllable-divider')) requestAnimationFrame(editHistory.endGroup);
    }}
    onPointerCancel={event => {
      if ((event.target as HTMLElement).closest('[data-history-drag], .syllable-divider')) requestAnimationFrame(editHistory.endGroup);
    }}>
    <header className="topbar" inert={editorInert}>
      <div className="studio-brand" role="img" aria-label="KaraStudio">
        <img src={appearance.theme === 'day' ? markLight : markDark} alt="" />
        <strong aria-hidden="true">KaraStudio</strong>
      </div>
      <div className="topbar-identity">
        <TrackName onEditing={setEditingTrack} title={title} artist={artist} disabled={Boolean(projectBlocked)} titleInput={songTitleInput}
          onTitle={setTitle} onArtist={setArtist} />
        <span className="version-pill" aria-label="Application version">v{version}</span>
        {(updates?.status === 'available' || updates?.status === 'downloaded') && <button type="button" className="update-badge"
          aria-label={`KaraStudio ${updates.version} ${updates.status === 'downloaded' ? 'ready' : 'available'}`} onClick={() => openPreferences('updates')}>
          {updates.status === 'downloaded' ? 'Update Ready' : 'Update Available'}</button>}
      </div>
      <div className="panel-switches" role="group" aria-label="Workspace layout">
        <button type="button" aria-controls="workspace-nav" aria-expanded={!hideNavigation}
          aria-label={hideNavigation ? 'Show navigation' : 'Hide navigation'} data-tip={hideNavigation ? 'Show navigation' : 'Hide navigation'}
          onClick={() => setHideNavigation(hidden => !hidden)}><StudioIcon name="panelLeft" /></button>
        <button type="button" aria-controls="editor-panel" aria-expanded={!hideInspector}
          aria-label={hideInspector ? 'Show editor panel' : 'Hide editor panel'} data-tip={hideInspector ? 'Show editor panel' : 'Hide editor panel'}
          onClick={() => setHideInspector(hidden => !hidden)}><StudioIcon name="panelRight" /></button>
      </div>
      <div className="history-actions" aria-label="Project history">
        <IconButton icon="undo" label="Undo" hint={shortcutHint('Undo project edit', 'undo-project')}
          disabled={!historyEnabled || !canUndo} disabledReason="Nothing to undo right now."
          onClick={() => menuAction.current('undo-project')} />
        <IconButton icon="redo" label="Redo" hint={shortcutHint('Redo project edit', 'redo-project')}
          disabled={!historyEnabled || !canRedo} disabledReason="Nothing to redo right now."
          onClick={() => menuAction.current('redo-project')} />
      </div>
      <div className="topbar-status" role="status">
        <span className={'status-dot' + (playing ? ' live' : '')} aria-hidden="true" />
        <span>{playing ? 'Playing' : busy ? 'Working…' : projectChanged || visualChangesPending ? 'Unsaved changes' : fileName ? 'Saved' : 'Ready'}</span>
      </div>
      <div className="topbar-actions">
        <IconButton icon="folder" label="Open Project" hint={shortcutHint('Open Project', 'open')} disabled={projectSwitchDisabled} disabledReason={projectSwitchReason} onClick={() => void openProject()} />
        <IconButton icon="save" label="Save Project" hint={shortcutHint('Save Project', 'save')} disabled={Boolean(saveDisabledReason)}
          disabledReason={saveDisabledReason} onClick={() => void saveProject()} />
        {openedProject && <IconButton icon="copy" label="Save As" hint={shortcutHint('Save As', 'save-as')}
          disabled={projectSwitchDisabled} disabledReason={projectSwitchReason}
          onClick={() => void saveProject(true)} />}
        <span className="toolbar-divider" aria-hidden="true" />
        <IconButton icon="palette" label="App Theme" className="accent-button" onClick={() => setAppearanceOpen(true)} />
        <IconButton icon="settings" label="Preferences" hint={shortcutHint('Preferences', 'preferences')} onClick={() => openPreferences()} />
      </div>
    </header>

    <div className="studio-notices">
      <StudioUpdateNotice status={updates} hidden={editorInert} review={() => openPreferences('updates')} />
      {projectFileIssues.length > 0 && <aside className="project-files-notice" aria-label="Unavailable project files" inert={editorInert || visualSettingsOpen}>
        <span>{projectFileIssues.length === 1 ? 'One project file needs attention.' : `${projectFileIssues.length} project files need attention.`}</span>
        <button type="button" disabled={projectSwitchDisabled} onClick={() => { setProjectFilesError(''); setProjectFilesOpen(true); }}>Review Files</button>
      </aside>}
    </div>
    <main className="studio-workspace" data-workspace={workspace} data-hide-navigation={hideNavigation || undefined} data-hide-inspector={hideInspector || undefined} inert={editorInert}>
      <nav id="workspace-nav" className="sidebar" aria-label="Workspace">
        <div className="eyebrow">Workspace</div>
        {workspaces.map(item => {
          const progress = item.id === 'audio' ? separationProgress?.message : item.id === 'lyrics' ? syncProgress?.message
            : item.id === 'export' && exportProgress ? exportProgressLabel(exportProgress) : undefined;
          const fraction = item.id === 'audio' ? separationProgress?.progress : item.id === 'lyrics' ? syncProgress?.progress
            : item.id === 'export' ? exportProgress?.fraction : undefined;
          return <button type="button" key={item.id} className={'nav-item' + (workspace === item.id ? ' active' : '')}
            data-processing={Boolean(progress) || undefined}
            data-tip={progress ? fraction === undefined ? progress : progress + ' · ' + Math.round(fraction * 100) + '% for the current step.' : undefined}
            aria-current={workspace === item.id ? 'page' : undefined} aria-controls="editor-panel" onClick={() => selectWorkspace(item.id)}>
            <StudioIcon name={item.icon} /><span>{item.label}</span>
            {progress && <><span className="workspace-spinner" aria-hidden="true" /><ProcessingProgress label={progress} value={fraction} compact /></>}
          </button>;
        })}
        <div className="sidebar-project">
          <div className="eyebrow">Project</div>
          <button type="button" className="nav-item" disabled={projectSwitchDisabled} onClick={() => void showRecovery()}>
            <StudioIcon name="history" /><span>Recovery</span>
            {recoveryEntries.length > 0 && <span className="nav-count">{recoveryEntries.length}</span>}
          </button>
        </div>
      </nav>

      <section className="panel preview-panel" aria-labelledby="preview-title">
        <div className="page-heading">
          <div>
            <div className="eyebrow">{visualSettingsOpen ? previewHeading : 'Project'}</div>
            <h1 id="preview-title">{visualSettingsOpen ? appearanceSectionLabel(activeAppearanceSection) || 'Singer Preview' : previewHeading}</h1>
          </div>
          {!visualSettingsOpen && <div className="toolbar">
            <IconButton icon="palette" label="Appearance" disabled={busy || timing} onClick={() => openVisualDraft()} />
            {background?.motion && <label className="row backdrop-loop" data-tip="Repeat the muted backdrop for the length of the song.">
              <input type="checkbox" checked={backgroundLoop} onChange={event => setBackgroundLoop(event.target.checked)} /> Loop
            </label>}
            {background && <button type="button" className="quiet" disabled={busy} onClick={() => { setBackground(null); setBackgroundLoop(true); }}
              data-tip={'Remove ' + (backdropName || 'the current backdrop') + ' and use the project’s background color.'}>Remove Background</button>}
            <IconButton icon="image" label={background ? 'Change Background' : 'Choose Background'} marked={Boolean(backdropName)}
              hint={backdropName ? 'Current backdrop · ' + backdropName : 'Choose a video or a static image to show behind the lyrics.'}
              disabled={!canStyle || busy} onClick={() => void chooseBackground()} />
          </div>}
        </div>
        <div className="preview-well">
          {previewMode ? <VideoPreview key={previewMode} mode={previewMode} value={videoPresentation} lines={videoPreviewLines} duration={previewDuration}
            stems={stems} volume={volume} title={title} artist={artist} metadata={songMetadata} singers={singers} style={lyricStyle} font={previewFont}
            footerCustomFamily={footerPreviewFont.family} backdrop={background?.url ? background : null} loop={backgroundLoop} cdg={cdgPlayer}
            assets={{ logo: presentationLogo?.url, openingAudio: openingTrack?.url, openingAnimation: openingAnimation?.url, closingAnimation: closingAnimation?.url,
              titleBackground: titleBackground?.url ? { url: titleBackground.url, motion: titleBackground.motion === true } : undefined }} />
          : <div className="preview-stage" style={{ backgroundColor: hexColorOverBlack(lyricStyle.backgroundColor) }} aria-label="Karaoke lyrics preview">
            {cdgPlayer ? <CdgPreview player={cdgPlayer} seconds={position} playing={playing} livePosition={livePosition} /> : <>
              {background?.url && <BackdropPreview key={background.url} url={background.url} motion={background.motion}
                looping={backgroundLoop} position={position} playing={playing} rate={timing ? timingSpeed : 1} onError={setError} />}
              <canvas ref={canvas} />
              {!lines.length && !background?.url && <div className="preview-empty">
                <StudioIcon name="display" />
                <strong>Preview is ready</strong>
                <span>Import lyrics to see them here.</span>
                <button type="button" disabled={visualSettingsOpen} onClick={() => { setHideInspector(false); setWorkspace('lyrics'); setDraftOpen(true); }}>Add Lyrics</button>
              </div>}
            </>}
            <PreviewLogo url={presentationLogo?.url} value={videoPresentation.logo} />
          </div>}
        </div>
      </section>

      <WorkspaceSeparator width={inspectorWidth} maximum={inspectorMaximum} resize={resizeInspector} />

      <aside className={'panel inspector' + (visualSettingsOpen ? ' visual-inspector' : workspace === 'lyrics' ? ' cue-inspector' : '')} id="editor-panel"
        aria-label={visualSettingsOpen ? previewHeading : workspaces.find(item => item.id === workspace)?.label}>
        {visualSettingsOpen && visualDraft ? <VisualSettingsPanel title="Appearance" busy={busy} dirty={visualChangesPending}
          navigation={brandSwatches} contentRef={appearanceContent} onCancel={cancelVisualDraft} onSave={saveVisualDraft}>
          <div className="appearance-accordion">
            <AppearanceDisclosure {...appearanceSections} value="brandPalette">
              <BrandPaletteSettings palette={palette} change={palette => setVisualDraft(current => current && { ...current, palette })} />
            </AppearanceDisclosure>
          </div>
          {presetControls}
          <div className="appearance-accordion">
            <LyricAppearanceFields value={visualDraft.style} {...appearanceSections} change={updateVisualLyrics}
              showHighlight={singerCount === 1 && !soloSingerOverride?.color} singerColors={singerColors} backdrop={visualDraft.backdrop ?? undefined}
              busy={busy} loop={visualDraft.loop} chooseBackdrop={() => void chooseBackground(true)}
              changeLoop={loop => setVisualDraft(current => current && { ...current, loop })}
              clearBackdrop={() => setVisualDraft(current => current && { ...current, backdrop: null, loop: true })} />
            <VideoPresentationFields value={visualDraft.presentation} {...appearanceSections}
              change={presentation => setVisualDraft(current => current && { ...current, presentation })}
              pick={asset => choosePresentationAsset(asset, true)} songTitle={title} artist={artist}
              missing={projectFileIssues.some(issue => ['logo', 'openingAudio', 'openingAnimation', 'closingAnimation', 'titleBackground', 'footerFont'].includes(issue.kind))} />
          </div>
        </VisualSettingsPanel>
        : <>
        {workspace === 'audio' && <>
          <div className="page-heading">
            <div><div className="eyebrow">Project Audio</div><h2>Audio Stems</h2></div>
            {stems.length > 0 && <span className="summary-pill">{stems.length} {stems.length === 1 ? 'stem' : 'stems'}</span>}
          </div>
          <SongDetails value={songMetadata} onChange={setSongMetadata} disabled={busy || timing} />
          <div className="toolbar inspector-actions">
            <button type="button" className="primary" disabled={busy} data-tip={shortcutHint('Import Audio', 'import-audio')} onClick={pickAudio}>
              <StudioIcon name="file" /> Import Audio
            </button>
            <button type="button" disabled={projectSwitchDisabled} data-tip={shortcutHint('Import a song from a recording URL', 'import-url')} onClick={showSongUrlImport}>
              <StudioIcon name="link" /> Import from URL…
            </button>
            <button type="button" disabled={busy || timing || stems.length >= 12} onClick={() => {
              cancelCountIn();
              if (generation.current) player.current?.pause(generation.current);
              setPlaying(false);
              setVoiceRecorderOpen(true);
            }}><StudioIcon name="microphone" /> Record Stem</button>
          </div>
          <div className={'dropzone' + (stems.length ? ' compact' : '')} onDragOver={event => event.preventDefault()} onDrop={event => {
            event.preventDefault();
            if (!busy) void onAudioFiles(event.dataTransfer.files);
          }}>
            {!stems.length && <StudioIcon name="audio" />}
            <strong>Drop audio files here</strong>
            {!stems.length && <span className="muted">Import a song or its separate audio tracks.</span>}
          </div>
          <div className="stack">
            {stems.map(stem => <article className="stem-card" key={stem.id}>
              <div className="row spaced stem-title">
                <StudioIcon name="audio" />
                <span className="filename grow" title={stem.name}>{stem.name}</span>
                {stem.path && !stem.url && <span className="summary-pill">File unavailable</span>}
                <IconButton icon="close" label={'Remove ' + stem.name} hint="Remove stem" className="small-button" onClick={() => removeStem(stem.id)} />
              </div>
              <div className="stem-fields">
                <select aria-label={stem.name + ' role'} value={stem.role} onChange={event => updateStem(stem.id, { role: event.target.value as StudioRole })}>
                  {roles.map(role => <option key={role} value={role}>{role[0].toUpperCase() + role.slice(1)}</option>)}
                </select>
                <input aria-label={stem.name + ' voice label'} placeholder="Voice or part" data-history-edit value={stem.voice} onChange={event => updateStem(stem.id, { voice: event.target.value })} />
              </div>
              <label className="row stem-volume muted"><span>Volume</span>
                <input aria-label={stem.name + ' volume'} data-history-drag className="grow" type="range" min="0" max="1" step="0.01" value={stem.volume} onChange={event => updateStemVolume(stem.id, Number(event.target.value))} />
                <output>{Math.round(stem.volume * 100)}%</output>
              </label>
            </article>)}
          </div>
          <div className="inspector-section">
            <span className="processing-anchor" data-tip="Save separated audio beside this project using the model selected in Preferences.">
              <button type="button" disabled={!stems.some(stem => stem.path) || busy || timing || !!separationProgress} onClick={() => void separate()}>Separate a Source Track…</button>
            </span>
            {separationProgress && <StemSeparationProgress job={separationProgress} />}
          </div>
        </>}

        {workspace === 'lyrics' && <>
          <div className="page-heading cue-sheet-heading">
            <div><div className="eyebrow">Lyric Editor</div><h2>Cue Sheet</h2></div>
            <div className="cue-sheet-view-actions">
              <button type="button" ref={searchButton} className="icon-button small-button" aria-label="Find and replace lyrics" aria-pressed={Boolean(searchRequest)}
                disabled={busy || timing} data-tip={shortcutHint('Find and replace lyrics', 'find-lyrics')}
                onClick={() => setSearchRequest(request => request ? 0 : 1)}><StudioIcon name="search" /></button>
              <span className="summary-pill">{lines.length} {lines.length === 1 ? 'cue' : 'cues'}</span>
              <button type="button" aria-pressed={compactCueSheet} disabled={timing}
                data-tip="Click a lyric to seek and edit it. Drag its handle to reorder lines."
                onClick={() => {
                  setCompactCueSheet(compact => !compact);
                  if (selectedCueId) setTimelineCue({ id: selectedCueId });
                  else if (cueScrollRef.current) cueScrollRef.current.scrollTop = 0;
                }}>Compact View</button>
            </div>
          </div>
          {searchRequest > 0 && <LyricSearch lines={lines} disabled={busy || timing || editorInert}
            focusRequest={searchRequest} jump={jumpToLyric} replace={replaceMatches}
            close={() => { setSearchRequest(0); searchButton.current?.focus(); }} />}
          <div className="cue-inspector-scroll" ref={cueScrollRef}>
          <div className="cue-sheet-tools" hidden={compactCueSheet}>
          <SingersControl singers={editableSingers} open={singersOpen} setOpen={setSingersOpen} disabled={busy || timing}
            setCount={changeSingerCount} canAssign={lines.length > 0} openAssignment={button => {
              singerAssignmentTrigger.current = button; setSingerAssignmentOpen(true);
            }}
            openColors={() => openVisualDraft('singerColors')}
            update={(slot, patch) => setSingers(singerSlots.slice(0, singerCount).map((current, index) => {
              const singer = getStudioSinger(current, singers, projectLyricStyle.highlightColor);
              return index + 1 === slot ? { ...singer, ...patch } : singer;
            }))} />
          <div className="toolbar inspector-actions">
            <button type="button" disabled={busy || timing} onClick={pickLyrics} data-tip={shortcutHint('Import a lyrics file', 'import-lyrics')}>
              <StudioIcon name="file" /> Import Lyrics
            </button>
            <button type="button" data-tip={shortcutHint('Reflow the lyric draft and keep existing cue timing.', 'format-lyrics')}
              disabled={(!lyricsDraft.trim() && !cueText) || busy || timing || !!lyricVersions}
              onClick={formatLyrics}>Format Lyrics</button>
            <button type="button" disabled={!lines.length || busy || timing} onClick={() => addSyllableSuggestions()}
              data-tip="Suggest English syllable splits across the song. Existing splits are kept.">Suggest Syllables</button>
            {cdgPath && <button type="button" disabled={busy} onClick={() => { setCdgPath(null); setDecodedCdg(null); setStatus('CD+G graphics removed.'); }}>Remove CD+G</button>}
          </div>
          <LyricLookup key={lyricLookupProject} artist={artist} title={title} format={formatterOptions} disabled={busy || timing}
            hasDraft={draftPending} hasCues={Boolean(lines.length)} changeArtist={setArtist} changeTitle={setTitle} apply={candidate => {
              setLyricVersions(null);
              setLyricText(candidate.text.replaceAll('/', '\\/'));
              setDraftOpen(true);
              setStatus(candidate.formatted ? 'Formatted lyrics added to the draft.' : 'Unformatted lyrics added to the draft.');
            }} />
          <details className="workspace-details" open={draftOpen} onToggle={event => setDraftOpen(event.currentTarget.open)}>
            <summary>Lyrics Text {draftPending && <span className="summary-pill">Draft</span>}</summary>
            <div className="stack detail-content">
              {lyricVersions && <div className="row">
                <label className="field-label grow">Lyric Version
                  <select title="Choose the recording that matches your audio." value="" onChange={event => {
                    useLyricVersion(lyricVersions.items[Number(event.target.value)], lyricVersions.name);
                  }}>
                    <option value="" disabled>Choose a recording</option>
                    {lyricVersions.items.map((version, index) => <option key={index} value={index}>{versionLabel(version, index)}</option>)}
                  </select>
                </label>
                <button type="button" onClick={() => setLyricVersions(null)}>Cancel</button>
              </div>}
              <textarea rows={5} className="small-input" aria-label="Lyrics text" data-history-edit placeholder="Paste lyrics or import a text file" value={displayTimingMarker(lyricsDraft, splitMarker)}
                data-tip={splitMarkerTip}
                onChange={event => setLyricText(canonicalTimingMarker(event.target.value, splitMarker))} />
              <LyricFormatFields value={formatterOptions} onChange={setLyricFormatOverride} disabled={busy || timing} />
              <div className="toolbar">
                <button type="button" title="Build new cues from the draft. This replaces any existing cues."
                  disabled={!lyricsDraft.trim() || timing || busy || !!lyricVersions} data-tip="Turn the current lyric draft into editable timing cues." onClick={makeLines}>Build Cues</button>
                {lyricFormatOverride && <button type="button" title="Restore the current session’s formatting preferences."
                  disabled={busy || timing} onClick={() => setLyricFormatOverride(null)}>Use Preferences</button>}
              </div>
            </div>
          </details>
          <div className="timing-tools">
            <label className="field-label">Audio for Sync
              <select value={alignmentStemOverride} onChange={event => setAlignmentStemOverride(event.target.value)}
                disabled={!alignmentSources.length || busy || timing} data-tip="Automatic uses isolated lead vocals when available.">
                <option value="">{alignmentSources.length ? 'Automatic' : 'Import audio first'}</option>
                {alignmentSources.map(stem => <option key={stem.id} value={stem.id}>{stem.name}{stem.role === 'lead' && !/\blead vocal\b/i.test(stem.name) ? ' · lead' : ''}</option>)}
              </select>
            </label>
            <div className="toolbar">
              <button type="button" className="primary" aria-label="Sync lyrics with AI"
                disabled={!canSyncLyrics}
                data-tip={aligner.cloud ? 'Upload the selected audio and lyrics after approval.' : 'Align the supplied lyrics to the selected audio on this computer.'}
                onClick={() => void alignLyrics()}>AI Sync</button>
              <button type="button" aria-expanded={syncSectionOpen} aria-controls="lyric-sync-section"
                disabled={!canSyncLyrics}
                data-tip="Sync a cue, a selection, or the rest of the song."
                onClick={() => setSyncSectionOpen(open => !open)}>Sync Section…</button>
              <button type="button" data-tip={shortcutHint('Play from the current position and tap each line as it begins.', 'time-lines')} disabled={!canStartTiming} onClick={() => void beginTiming('line')}>Time Lines</button>
              <button type="button" data-tip={shortcutHint('Play from the current position and tap each word as it begins.', 'time-words')} disabled={!canStartTiming} onClick={() => void beginTiming('word')}>Time Words</button>
              <button type="button" aria-expanded={shiftOpen} aria-controls="shift-timings" disabled={!lines.length || busy || timing} onClick={() => setShiftOpen(value => !value)}>Shift Timings…</button>
            </div>
            {syncProgress && !syncProgress.flagged && <div className="sync-progress-row">
              <ProcessingProgress label="AI Sync" value={syncProgress.progress} /><span>{syncProgress.message}</span>
            </div>}
            {!timing && <TimingSpeedSelect value={timingSpeed} disabled={busy} onChange={changeTimingSpeed} />}
            {syncSectionOpen && lines.length > 0 && <div className="stack sync-scopes" id="lyric-sync-section">
              <div className="toolbar">
                <button type="button" disabled={!canSyncLyrics || !selectedSyncScope}
                  data-tip="Sync the checked cue range or the current cue."
                  onClick={() => { if (selectedSyncScope) void alignLyrics(selectedSyncScope); }}>Sync Selected</button>
                <button type="button" disabled={!canSyncLyrics || currentCueIndex < 0} data-tip="Start at the current cue and sync through the end."
                  onClick={() => syncCueToEnd(currentCueIndex)}>Cue to End</button>
                <button type="button" disabled={!canSyncLyrics || playheadCueIndex < 0} data-tip="Sync from the cue at or after the playhead through the end."
                  onClick={syncPlayheadToEnd}>Playhead to End</button>
              </div>
              <small className="muted">{cueSelection.size > 1 && !selectedSyncScope
                ? 'Choose a continuous range of cues to sync.' : 'Check cues below. Shift-click to select a range.'}</small>
              {duration > 0 && <LyricSyncSection lines={lines} selectedCueId={selectedCue?.id}
                duration={alignmentSource?.durationSeconds || duration}
                playhead={currentPlayhead} disabled={!canSyncLyrics} onSync={section => void alignLyrics(section)} />}
            </div>}
            {shiftOpen && <div className="stack shift-timings" id="shift-timings">
              <div className="row">
                <label className="field-label grow">Cues
                  <select value={shiftScope} onChange={event => setShiftScope(event.target.value as typeof shiftScope)}>
                    <option value="line">Current line</option><option value="selection">Selected cues</option><option value="all">Entire song</option>
                  </select>
                </label>
                <label className="field-label">Offset (ms)
                  <input type="number" min="-3600000" max="3600000" step="1" value={Number.isFinite(shiftAmount) ? shiftAmount : ''}
                    onChange={event => setShiftAmount(event.target.valueAsNumber)} />
                </label>
              </div>
              {shiftScope === 'selection' && <small className="muted">Select cue checkboxes. Shift-click to select a range.</small>}
              <div className="toolbar">
                <button type="button" disabled={busy || timing || !shiftIds.size || !shiftAmount || !Number.isInteger(shiftAmount) || Math.abs(shiftAmount) > 3600000}
                  onClick={() => shiftCues(shiftIds, shiftAmount / 1000, previewDuration || undefined)}>Apply Shift</button>
                <small className="muted">Negative moves earlier. Positive moves later.</small>
              </div>
            </div>}
            <small className="muted">AI Sync engine · {aligner.label}</small>
          </div>
          </div>
          {lines.length > 0 ? <div className="cue-sheet" data-compact={compactCueSheet || undefined} data-singers={multipleSingers || undefined}
            data-reordering={Boolean(cueReorder.preview) || undefined}
            onPointerMove={cueReorder.update} onPointerUp={event => cueReorder.finish(event, true)}
            onPointerCancel={event => cueReorder.finish(event, false)} onLostPointerCapture={event => cueReorder.finish(event, false)}>
            {!compactCueSheet && <div className="cue-columns muted" aria-hidden="true"><span>Cue</span><span>Lyrics</span><span>Start / End</span>{multipleSingers && <span>Singer</span>}</div>}
            {lines.map((line, index) => {
              const flagged = flaggedCueIds.has(line.id);
              const needsReview = flagged || alignmentReview.get(line.id) === line;
              const draft = Object.hasOwn(wordTimingDrafts, line.id) ? wordTimingDrafts[line.id] : undefined;
              const timingWords = timingTarget?.line === index && timingTarget.word !== undefined;
              const words = line.words.length ? line.words : timingWords ? timingSession?.prepared[index].words ?? []
                : draft ? lyricTimingTokens(line).map((text, index) => ({ text, ...draft[index] })) : [];
              const canSplit = !timing && !busy && !words.length && Boolean(line.text.trim());
              const dropTarget = cueReorder.preview?.target === line.id && index !== reorderSourceIndex;
              const seekCue = () => {
                if (busy || timing) return;
                seek(line.startSeconds);
                setSearchPosition({ at: line.startSeconds });
              };
              const selectCue = () => {
                setSelectedCueId(line.id);
                setSelectedWord(current => current?.lineId === line.id ? current : undefined);
              };
              const insertControl = (side: 'before' | 'after') => <button type="button" className="cue-insert" data-side={side}
                aria-label={`Insert Line ${side === 'before' ? 'Before' : 'After'} Line ${index + 1}`}
                onClick={event => { event.stopPropagation(); insertLine(line.id, side); }}>
                <span><StudioIcon name="plus" /></span>
              </button>;
              return <article className={'cue-block' + ((timing ? index === timingTarget?.line : index === activeCue) ? ' active' : '')}
                ref={timelineCue?.id === line.id ? timelineCueRef : undefined} tabIndex={-1}
                aria-label={flagged ? `Cue ${index + 1} marked for AI Sync` : needsReview ? `Cue ${index + 1} needs timing review` : undefined}
                data-reorder-cue={line.id} data-reorder-source={cueReorder.preview?.source === line.id || undefined}
                data-reorder-target={dropTarget ? (index < reorderSourceIndex ? 'before' : 'after') : undefined}
                data-review={needsReview || undefined} data-selected={selectedCue?.id === line.id}
                key={line.id} onFocusCapture={event => {
                  if (!(event.target instanceof Element && event.target.closest('.cue-insert'))) selectCue();
                }} onClick={event => {
                  selectCue();
                  if (event.target === event.currentTarget) seekCue();
                }}
                onMouseDown={event => {
                  // Right-button focus can move the cue controls before Chromium
                  // dispatches contextmenu at the original screen coordinates.
                  if (event.button === 2) event.preventDefault();
                }}
                onContextMenu={event => {
                  if (event.target instanceof Element && event.target.closest('select')) return;
                  const input = event.target instanceof HTMLInputElement ? event.target : null;
                  const textEditing = input?.classList.contains('cue-text') === true;
                  if (busy || timing || input && !textEditing) return;
                  event.preventDefault();
                  input?.focus({ preventScroll: true });
                  showCueMenu(line, textEditing);
                }}>
                {!busy && !timing && insertControl('before')}
                {!busy && !timing && index === lines.length - 1 && insertControl('after')}
                <div className="cue-row-index">
                  <button type="button" className="cue-reorder-handle" aria-label={'Move line ' + (index + 1)}
                    disabled={!canReorderCues}
                    data-tip="Drag to move the line and its word timings. You can also use the Up and Down arrow keys."
                    onPointerDown={event => cueReorder.start(event, line.id)}
                    onKeyDown={event => {
                      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                      event.preventDefault();
                      if (event.repeat) return;
                      const target = lines[index + (event.key === 'ArrowUp' ? -1 : 1)];
                      if (target) reorderCue(line.id, target.id);
                    }}><StudioIcon name="grip" /></button>
                  {showCueSelection && !compactCueSheet
                    ? <label className="cue-selection">
                      <input type="checkbox" aria-label={'Select cue ' + (index + 1)} checked={cueSelection.has(line.id)}
                        disabled={busy || timing} onChange={() => {}} onClick={event => selectCueRange(line.id, event.shiftKey)} />
                      <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                    </label>
                    : <button type="button" className="cue-number" disabled={busy || timing} onClick={seekCue} aria-label={'Seek to cue ' + (index + 1)}>
                      {String(index + 1).padStart(2, '0')}
                    </button>}
                </div>
                <input className={compactCueSheet ? 'cue-text cue-compact-text' : 'cue-text'} aria-label={'Lyric line ' + (index + 1)} value={visibleLyricInputs[index]} disabled={busy || timing}
                  data-tip={compactCueSheet ? undefined : splitMarkerTip} aria-description={splitMarkerTip} data-history-edit
                  onClick={seekCue} onBlur={() => { cueEdit.current = null; }}
                  onChange={event => updateCueText(line, event.target.value)} />
                {!compactCueSheet && <>
                <div className="cue-times">
                  {(['startSeconds', 'endSeconds'] as const).map(field => <input key={field}
                    aria-label={'Line ' + (index + 1) + ' ' + (field === 'startSeconds' ? 'start' : 'end')} type="number" min="0" step="0.001"
                    data-timing-edge={field} data-word-index="" data-history-edit
                    value={timingPosition(line[field])} disabled={busy || timing}
                    onChange={event => updateLine(line.id, { [field]: event.target.valueAsNumber })}
                    onContextMenu={event => void timingFieldMenu(event, time => updateLine(line.id, { [field]: time }), canSplit ? () => splitCue(line.id) : undefined)} />)}
                </div>
                {multipleSingers && <CueSingerSelect singers={editableSingers} value={getLyricSinger(line)} compact
                  label={'Singer for cue ' + (index + 1)} disabled={busy || timing} change={slot => assignSinger(slot, new Set([line.id]))} />}
                {needsReview && <div className="cue-review-actions toolbar">
                  <span className="cue-review-badge">{flagged ? 'Marked for AI Sync' : 'Check timing'}</span>
                  <button type="button" aria-label={auditionedCueId === line.id ? `Stop listening to cue ${index + 1}` : `Listen to cue ${index + 1}`}
                    disabled={!canListenToReview} data-tip="Hear this cue with the audio immediately around it."
                    onClick={() => void listenToReviewCue(line)}>{auditionedCueId === line.id ? 'Stop Listening' : 'Listen'}</button>
                  <button type="button" aria-label={`Re-sync cue ${index + 1}`} disabled={!canSyncLyrics}
                    onClick={() => void alignLyrics({ startIndex: index, endIndex: index })}>Re-sync Cue</button>
                  <button type="button" aria-label={`Dismiss timing review for cue ${index + 1}`} disabled={busy || timing}
                    onClick={() => dismissTimingReview(line.id)}>Dismiss</button>
                </div>}
                {selectedCue?.id === line.id && !busy && !timing && Boolean(line.text.trim()) && <div className="cue-word-actions toolbar">
                  {canSplit && <button type="button" className="small-button"
                    data-tip="Create word and syllable timings. If the line has no known duration, the timing fields start blank."
                    onClick={splitSelectedCue}>Split Line into Word Timings</button>}
                  <button type="button" className="small-button" disabled={Boolean(draft)} aria-label={'Suggest syllables for cue ' + (index + 1)}
                    onClick={() => addSyllableSuggestions(line.id)} data-tip="Suggest English syllables for this line.">Suggest Syllables</button>
                  <button type="button" className="small-button" onClick={() => toggleCueFlag(line.id)}
                    data-tip={flagged ? 'Remove this cue from the next flagged sync.' : 'Flag this cue to re-sync later.'}>
                    {flagged ? 'Clear Flag' : 'Mark for AI Sync'}</button>
                </div>}
                {words.length > 0 && <details className="word-cues" open={timingWords || expandedWordCues.has(line.id)}>
                  <summary onClick={event => {
                    event.preventDefault();
                    if (!timingWords) setWordsOpen(line.id, !expandedWordCues.has(line.id));
                  }}>Word timings · {words.length}</summary>
                  {expandedWordCues.has(line.id) && <SyllableBoundaryEditor line={line} disabled={busy || timing}
                    onChange={updated => updateLine(line.id, { words: updated })} />}
                  {words.map((word, wordIndex) => <div className={'word-cue' + (timingWords && timingTarget.word === wordIndex ? ' active' : '')} key={wordIndex}
                    data-word-selected={selectedWord?.lineId === line.id && selectedWord.wordIndex === wordIndex || undefined}
                    onDoubleClick={event => {
                      if (busy || timing || event.target instanceof Element && event.target.closest('input, .word-delete')) return;
                      event.currentTarget.querySelector<HTMLButtonElement>('.word-label')?.focus({ preventScroll: true });
                      showWordEditor(line.id, wordIndex);
                    }}
                    onContextMenu={event => {
                      if (busy || timing || event.target instanceof HTMLInputElement) return;
                      event.preventDefault(); event.stopPropagation();
                      event.currentTarget.querySelector('button')?.focus({ preventScroll: true });
                      showWordMenu(line.id, wordIndex);
                    }}>
                    <div className="word-row-actions">
                      <button type="button" className="word-label" title={word.text} disabled={busy || timing || !word.text.trim()}
                        aria-label={'Edit lyric: ' + word.text.trim()} onClick={event => {
                          selectWord({ lineId: line.id, wordIndex });
                          if (event.detail === 0) showWordEditor(line.id, wordIndex);
                        }}>{word.text.trim() || ' '}</button>
                      <button type="button" className="word-delete" aria-label={'Delete lyric: ' + word.text.trim()} data-tip="Delete this word or syllable"
                        disabled={busy || timing} onClick={event => {
                          event.stopPropagation();
                          if (event.detail <= 1) deleteWord(line.id, wordIndex);
                        }}><StudioIcon name="close" /></button>
                    </div>
                    {(['startSeconds', 'endSeconds'] as const).map(field => {
                      const update = (value: number | undefined) => {
                        if (draft) updateDraftWord(line, wordIndex, field, value);
                        else if (value !== undefined) updateWord(line.id, wordIndex, field, value);
                      };
                      return <input key={field} aria-label={'Line ' + (index + 1) + ' word ' + (wordIndex + 1) + ' ' + (field === 'startSeconds' ? 'start' : 'end')}
                        type="number" min="0" step="0.001" value={word[field] === undefined ? '' : timingPosition(word[field])} disabled={busy || timing}
                        data-timing-edge={field} data-word-index={wordIndex} data-history-edit
                        onChange={event => {
                          const time = event.target.valueAsNumber;
                          update(Number.isFinite(time) ? Math.max(0, time) : undefined);
                        }} onContextMenu={event => void timingFieldMenu(event, update)} />;
                    })}
                  </div>)}
                </details>}
                </>}
              </article>;
            })}
          </div> : <p className="empty-row">Import lyrics or build cues from text.</p>}
          </div>
          {searchRequest > 0 && !compactCueSheet && timingReviewCues.length > 0 && <button type="button" className="resume-timing-review"
            onClick={() => setSearchRequest(0)}>Return to Timing Review · {timingReviewCues.length} flagged</button>}
          {!compactCueSheet && (timingReviewCues.length > 0 || syncProgress?.flagged) && <section className="sync-review" aria-label="AI Sync timing review">
            <div className="row spaced">
              <strong>Timing Review</strong>
              <span className="summary-pill">{timingReviewCues.length} {timingReviewCues.length === 1 ? 'flagged cue' : 'flagged cues'}</span>
            </div>
            <div className="row sync-review-controls">
              <select className="grow" aria-label="Flagged cue" value={activeReviewId} disabled={busy || timing}
                onChange={event => {
                  const cue = timingReviewCues.find(({ line }) => line.id === event.target.value);
                  if (cue) jumpToReviewCue(cue.line);
                }}>
                <option value="">Choose a flagged cue</option>
                {timingReviewCues.map(({ line, index }) => <option key={line.id} value={line.id}>{index + 1}. {line.text}</option>)}
              </select>
              <button type="button" aria-label="Previous flagged cue" disabled={busy || timing || !previousReview}
                onClick={() => { if (previousReview) jumpToReviewCue(previousReview.line); }}>Previous</button>
              <button type="button" aria-label="Next flagged cue" disabled={busy || timing || !nextReview}
                onClick={() => { if (nextReview) jumpToReviewCue(nextReview.line); }}>Next</button>
            </div>
            <div className="row sync-review-controls">
              {flaggedCueIds.size > 0 && <button type="button" className="primary" disabled={!canSyncLyrics}
                data-tip="Re-sync only the sections you marked for AI Sync."
                onClick={() => void syncFlaggedCues()}>AI Sync Flagged Cues</button>}
              <button type="button" aria-label="Dismiss Selected" disabled={busy || timing || !activeReviewId}
                onClick={() => dismissTimingReview(activeReviewId)}>Dismiss Cue</button>
              <button type="button" disabled={busy || timing || !timingReviewCues.length} onClick={() => dismissTimingReview()}>Dismiss All</button>
            </div>
            {syncProgress?.flagged && <div className="sync-progress-row">
              <ProcessingProgress label="AI Sync Flagged Cues" value={syncProgress.progress} /><span>{syncProgress.message}</span>
            </div>}
          </section>}
        </>}

        {workspace === 'export' && <>
          <div className="page-heading"><div><div className="eyebrow">Project Output</div><h2>Export</h2></div></div>
          <SongDetails value={songMetadata} onChange={setSongMetadata} disabled={busy || timing} />
          <div className="export-settings">
            <label className="field-label" data-tip="Choose 4K UHD to retain the detail of a 4K backdrop.">Video Resolution<select value={videoExportOptions.resolution} disabled={busy}
              onChange={event => setVideoExportOptions(current => ({ ...current, resolution: event.target.value as VideoExportOptions['resolution'] }))}>
              {Object.entries(videoResolutions).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}
            </select></label>
            <label className="field-label" data-tip="Higher quality uses less compression and creates a larger MP4.">Video Quality<select value={videoExportOptions.quality} disabled={busy}
              onChange={event => setVideoExportOptions(current => ({ ...current, quality: event.target.value as VideoExportOptions['quality'] }))}>
              {Object.entries(videoQualities).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}
            </select></label>
            <label className="field-label" data-tip="Positive delays editable lyrics. Negative brings them forward in exported video and lyric files.">Lyric Offset (ms)
              <input type="number" min={-maxLyricOffsetMs} max={maxLyricOffsetMs} step="1" value={offsetDraft ?? lyricOffset} onBlur={() => setOffsetDraft(undefined)}
                disabled={busy} data-history-edit onChange={event => {
                  setOffsetDraft(event.target.value);
                  const value = Number(event.target.value);
                  if (Number.isInteger(value) && Math.abs(value) <= maxLyricOffsetMs)
                    setVideoExportOptions(current => ({ ...current, lyricOffsetMs: value }));
                }} />
            </label>
          </div>
          <ExportChoices audio={hasStems} lyrics={hasLyrics} original={hasCdg} disabled={busy || timing}
            selected={exportFormats} select={formats => { setExportFormats(formats); setExportResults({}); }}
            run={exportFiles} progress={exportProgress} results={exportResults} />
        </>}
        </>}
      </aside>

      <section className="transport" aria-label="Playback and timeline">
        {waveform && <div className="waveform-region" hidden={!waveformRelevant}>
          <WaveformTimeline overview={waveform} duration={previewDuration} position={position} lines={lines} singers={editableSingers} highlightColor={lyricStyle.highlightColor}
            stems={stems} changeStemVolume={updateStemVolume} toggleStemMute={toggleStemMute}
            showCueTrack={workspace === 'lyrics'} selectedCueId={selectedCue?.id} selectedWord={selectedWord}
            disabled={busy || timing || editorInert || !waveformRelevant} seek={seek} moveCue={moveCue} onCueSelection={revealTimelineCue}
            onWordSelection={selectWord} onWordEdit={showWordEditor} onWordContextMenu={showWordMenu}
            wordTimingDrafts={wordTimingDrafts} searchPosition={searchPosition}
            onGroupMove={result => commitWordEdit(result, 'Moved lyric blocks by ' + Math.round(result.delta * 1000) + ' ms.')}
            onGroupDelete={blocks => commitWordEdit(removeBlocks(linesRef.current, wordTimingDrafts, blocks), 'Deleted the selected lyric blocks.')}
            onWordMove={moveWord} onWordClipboard={useWordClipboard} onWordDelete={deleteWord}
            onCueTimingChange={commitWaveformTiming} onCueTimingFocus={(id, edge, wordIndex) => {
              setCompactCueSheet(false);
              revealTimelineCue(id); setTimelineCue({ id, edge, wordIndex, focusInput: true });
            }} onCueContextMenu={id => {
              const line = lines.find(cue => cue.id === id);
              if (line) { revealTimelineCue(id); showCueMenu(line); }
            }} onCueDelete={deleteCue} appearance={appearance.theme + ':' + appearance.accent} />
        </div>}
        {timingSession && <div ref={captureBar} className="capture-bar row" role="group" aria-label="Manual lyric timing" tabIndex={-1}>
          <span className="status-dot live" aria-hidden="true" />
          <span className="grow">Capturing {timingSession.mode} timing</span>
          <TimingSpeedSelect value={timingSpeed} onChange={changeTimingSpeed} />
          <button type="button" className="primary" onClick={tapTiming} disabled={!timingTarget} data-tip={shortcutHint('Mark the next cue at the playhead', 'tap-timing')}>
            {'Tap ' + (timingSession.mode === 'word' ? 'Word' : 'Line') + ' · ' + Math.min(timingSession.cursor + 1, timingSession.targets.length) + '/' + timingSession.targets.length}
            {studioShortcutHint(shortcuts, 'tap-timing') && <kbd>{studioShortcutHint(shortcuts, 'tap-timing')}</kbd>}
          </button>
          <button type="button" disabled={timingSession.cursor === 0} data-tip={shortcutHint('Restore the cues from before the last tap.', 'undo-timing')} onClick={undoTiming}>Undo</button>
          <button type="button" disabled={timingSession.cursor + 1 >= timingSession.frames.length} data-tip={shortcutHint('Restore the timing from the next undone tap.', 'redo-timing')} onClick={redoTiming}>Redo</button>
          <button type="button" data-tip={shortcutHint('Discard this timing session and restore previous cue times.', 'cancel-timing')} onClick={cancelTiming}>Cancel Timing</button>
          <button type="button" data-tip={shortcutHint('Keep the recorded timing changes.', 'finish-timing')} onClick={finishTiming}>Finish Timing</button>
        </div>}
        <div className="transport-strip">
          <div className="transport-track">
            <div className="eyebrow">Playback</div>
            <strong title={projectTitle}>{projectTitle}</strong>
            <span className="muted">{playbackDisabledReason ?? (artist || (stems.length ? stems.length + ' audio ' + (stems.length === 1 ? 'stem' : 'stems') : 'No audio loaded'))}</span>
          </div>
          <div className="scrub row" data-tip={playbackDisabledReason}>
            <span>{seconds(position)}</span>
            <input aria-label="Playback position" className="grow" type="range" min={0} max={previewDuration || 1} step="0.001" value={Math.min(position, previewDuration || 1)}
              disabled={!previewDuration || videoPreviewOwnsPlayback} onChange={event => {
                const at = event.target.valueAsNumber;
                seek(at);
                setSearchPosition({ at });
              }} />
            <span>{seconds(previewDuration)}</span>
          </div>
          <div className="transport-actions">
            <IconButton icon="backFive" label="Skip Back 5 Seconds" hint={shortcutHint('Skip Back 5 Seconds', 'skip-backward')}
              disabled={!previewDuration || videoPreviewOwnsPlayback} disabledReason={playbackDisabledReason} onClick={() => skip(-5)} />
            <IconButton icon="previous" label="Jump to Start" hint={shortcutHint('Jump to Start', 'restart')}
              disabled={!previewDuration || videoPreviewOwnsPlayback} disabledReason={playbackDisabledReason} onClick={() => seek(0)} />
            <IconButton icon={playing || countIn?.running ? 'pause' : 'play'} label={playing || countIn?.running ? 'Pause' : 'Play'}
              hint={shortcutHint(playing || countIn?.running ? 'Pause' : 'Play', 'play-pause')}
              className="primary play-button" disabled={!stems.some(stem => stem.url) || videoPreviewOwnsPlayback}
              disabledReason={playbackDisabledReason} onClick={() => void togglePlay()} />
            <IconButton icon="forwardTen" label="Skip Forward 10 Seconds" hint={shortcutHint('Skip Forward 10 Seconds', 'skip-forward')}
              disabled={!previewDuration || videoPreviewOwnsPlayback} disabledReason={playbackDisabledReason} onClick={() => skip(10)} />
            <label className="transport-volume"><StudioIcon name="volume" />
              <input aria-label="Mix volume" type="range" min="0" max="1" step="0.01" value={volume} onChange={event => setMasterVolume(Number(event.target.value))} />
            </label>
          </div>
        </div>
        <div className="transport-status">
          {exportProgress && workspace !== 'export' && <ProcessingProgress label={exportProgressLabel(exportProgress)} value={exportProgress.fraction} />}
          <span className="status" role="status">{busy ? status || 'Working…' : status}</span>
          {error && <p className="error" role="alert">{error}</p>}
          {recoveryError && !recoveryOpen && <span className="error" role="alert">Recovery unavailable: {recoveryError}</span>}
        </div>
      </section>
    </main>

    {wordEditor && <WordEditDialog text={wordEditor.text} syllable={wordEditor.syllable} returnFocus={wordEditor.returnFocus}
      onCancel={() => setWordEditor(undefined)} onSave={text => {
        if (linesRef.current.includes(wordEditor.line)) {
          commitWordEdit(editLyricWord(linesRef.current, wordTimingDrafts, wordEditor.target, text),
            wordEditor.syllable ? 'Updated lyric syllable.' : 'Updated lyric word.');
        }
        setWordEditor(undefined);
      }} />}

    {singerAssignmentOpen && <SingerAssignmentDialog lines={lines} singers={editableSingers}
      returnFocus={singerAssignmentTrigger.current} onAssign={assignSinger} close={() => setSingerAssignmentOpen(false)} />}

    {appearanceOpen && <div className="settings" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setAppearanceOpen(false); }}>
      <section className="settings-card appearance-card" role="dialog" aria-modal="true" aria-labelledby="appearance-title" onKeyDown={event => {
        if (event.key === 'Escape') setAppearanceOpen(false);
      }}>
        <div className="row spaced"><h2 id="appearance-title">Appearance</h2><button autoFocus type="button" onClick={() => setAppearanceOpen(false)}>Close</button></div>
        <div className="appearance-fields">
          <label className="field-label">Theme<select value={appearance.theme} onChange={event => setAppearance({ ...appearance, theme: event.target.value as Appearance['theme'] })}>
            <option value="night">Night</option><option value="day">Day</option>
          </select></label>
          <label className="field-label">Accent Color<select value={appearance.accent} onChange={event => setAppearance({ ...appearance, accent: event.target.value as Appearance['accent'] })}>
            <option value="blue">Blue</option><option value="pink">Pink</option><option value="purple">Purple</option>
          </select></label>
        </div>
      </section>
    </div>}
    {projectFilesOpen && <ProjectFilesDialog issues={projectFileIssues} busy={projectSwitchDisabled} error={projectFilesError}
      close={() => setProjectFilesOpen(false)} locate={issue => void locateProjectFile(issue)} />}
    {voiceRecorderOpen && <VoiceRecorder title={title} roles={roles} onSaved={addVoiceRecording} onClose={() => setVoiceRecorderOpen(false)} />}
    {songImportOpen && <SongUrlImportDialog preserveDraft={projectChanged} openImported={openImportedSong} close={closeSongUrlImport} />}
    {recoveryOpen && <div className="settings" role="presentation">
      <section className="settings-card" role="dialog" aria-modal="true" aria-labelledby="recovery-title" onKeyDown={event => {
        if (event.key === 'Escape' && !busy) setRecoveryOpen(false);
      }}>
        <div className="row spaced">
          <h2 id="recovery-title">Project Recovery</h2>
          <button autoFocus disabled={busy} onClick={() => setRecoveryOpen(false)}>Close</button>
        </div>
        {recoveryEntries.length ? <div className="stack">
          {recoveryEntries.map(entry => <div className="row spaced" key={entry.id}>
            <div>
              <strong>{entry.title || 'Untitled project'}</strong>{entry.artist && ' · ' + entry.artist}
              <div className="muted">{entry.sourceFile ? basename(entry.sourceFile) : 'New project'} · {new Date(entry.savedAt).toLocaleString()}</div>
            </div>
            <div className="row">
              <button className="primary" disabled={busy} onClick={() => void restoreRecovery(entry)}>Restore</button>
              <button disabled={busy} onClick={() => void discardRecovery(entry)}>Discard</button>
            </div>
          </div>)}
        </div> : <p>No recovery drafts found.</p>}
        {recoveryError && <p className="error" role="alert">{recoveryError}</p>}
      </section>
    </div>}
    {/* The dialog takes a draft snapshot when it opens, so wait for saved settings on startup. */}
    {settingsOpen && settingsLoaded && <PreferencesDialog settings={settings} section={settingsSection} setSection={setSettingsSection} updates={updates}
      shortcuts={shortcuts} onSaveShortcuts={saveShortcuts} close={() => setSettingsOpen(false)} onSave={(value, scope) => {
      setSettings(value);
      if (audioSettings) {
        const updated = audioSectionsFrom(value);
        const next = Object.fromEntries(Object.keys(audioSettings).map(key => [key, updated[key as keyof AudioSections]]));
        if (JSON.stringify(next) !== JSON.stringify(audioSettings)) {
          setAudioSettings(next);
          setVisualDraft(current => current && { ...current, audio: next });
        }
      }
      setSettingsOpen(false); setStatus(scope === 'session' ? 'Preferences saved.' : 'Preferences and reset defaults saved.');
    }} />}
    <StudioTooltip />
  </div></BrandPaletteContext.Provider>;
}
