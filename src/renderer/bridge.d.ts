import type { LyricLine, StudioProject, StudioRole } from '../domain/project';
import type { VideoPresentation } from '../domain/video-presentation';
import type { VideoExportOptions } from '../domain/video-export-options';
import type { CustomLyricFont, LyricStyle } from '../domain/lyric-style';
import type { AppearanceImportReview, AppearanceKind, AppearanceLibrary, AppearancePreset, AppearanceStyles, AppearanceTransferSelection } from '../domain/appearance-presets';
import type { LyricFormatOptions } from '../domain/lyric-format';
import type { StudioModelLibrary } from '../domain/model-library';
import type { StudioShortcuts } from '../domain/studio-shortcuts';
import type { StudioUpdateMode } from '../domain/desktop-update-preference';
import type { AlignmentEngine, LocalAlignmentEngine } from '../domain/alignment-engines';
import type { LyricSyncRepair } from '../domain/lyric-sync-scope';
import type { StudioSinger } from '../domain/singers';
declare global {
  type SeparatorAdapter = 'audio-separator' | 'demucs' | 'dango' | 'mvsep' | 'gaudio';
  type PreferenceScope = 'session' | 'default';
  type StudioSettings = {
    ffmpegPath: string; separatorAdapter: SeparatorAdapter; separatorExecutable: string; separatorModel: string;
    lyricAlignerExecutable: string; alignmentEngine: AlignmentEngine; alignmentLanguage: string; lyricFormat: LyricFormatOptions; syllableMarker: string;
    uvrModelsPath: string; ensembleModels: string[]; backingModel: string; updateMode: StudioUpdateMode;
  };
  type SeparatorModel = { id: string; label: string; group: string };
  type SeparatorCatalog = { models: SeparatorModel[]; source: 'installed' | 'fallback' | 'provider' };
  type AlignmentStatus = { state: 'ready' | 'missing' | 'installing' | 'unsupported'; message: string; pythonVersion?: string };
  type AlignmentProgress = { phase: 'downloading-tool' | 'installing-python' | 'installing-packages' | 'checking' | 'aligning'; message: string; progress?: number };
  type StudioAlignmentResult = { duration: number; words: { word: string; start: number; end: number; confidence?: number }[];
    reviewLineIndexes?: number[]; repairedLineCount?: number; usedDiscoveredLead?: boolean };
  type StudioAlignmentSpan = { startIndex: number; endIndex: number };
  type StudioLyricLookupCandidate = { text: string; formatted: boolean; source: string; artist: string; track: string; album: string; duration?: number };
  type StudioLyricLookup = { candidates: StudioLyricLookupCandidate[]; editionCount: number };
  type StudioIntegrationKind = 'dango' | 'mvsep' | 'gaudio' | 'vultr' | 'audioshake' | 'custom';
  type StudioCredentialSource = 'desktop' | 'profile' | 'environment';
  type StudioIntegration = { id: string; name: string; website: string | null; kind: StudioIntegrationKind; configured: boolean;
    storageAvailable: boolean; credentialSource: StudioCredentialSource | null; connected: boolean;
    credentialFile: { path: string; format: string } | null; credentialVariables: string[] };
  type ExportStem = { path: string; name: string; role: string; voice: string; volume: number };
  type ExportSong = { title: string; artist: string };
  type OpenedStudioProject = { file: string; project: StudioProject; revision: string };
  type StudioSongImport = { file: string; suggestedDetails: boolean };
  type StudioProjectOrigin = { file: string; revision: string };
  type StudioRecoveryDraft = { project: StudioProject; origin: StudioProjectOrigin | null; lyricsDraft: string | null };
  type StudioRecoveryEntry = { id: string; savedAt: number; title: string; artist: string; sourceFile: string | null };
  type StudioMenuAction = 'open' | 'open-recent' | 'open-external' | 'save' | 'save-as' | 'import-url' | 'preferences' | 'keybindings' | 'check-for-updates' | 'appearance' | 'lyrics-style'
    | 'undo-project' | 'redo-project'
    | 'theme-day' | 'theme-night' | 'accent-blue' | 'accent-pink' | 'accent-purple'
    | 'export-mp4' | 'export-kit' | 'export-cdg' | 'export-cdg-original' | 'export-lrc' | 'export-srt' | 'export-json';
  type StudioMenuState = {
    editing: boolean; help: boolean; projectSwitch: boolean; stems: boolean; lyrics: boolean; cdg: boolean;
    save: boolean; undo: boolean; redo: boolean;
    theme: 'day' | 'night'; accent: 'blue' | 'pink' | 'purple';
  };
  type StudioUpdateStatus = {
    status: 'idle' | 'unavailable' | 'disabled' | 'current' | 'available' | 'downloaded' | 'checking' | 'downloading' | 'error';
    mode: StudioUpdateMode; installOnQuit: boolean; scheduled: boolean; version?: string; message?: string;
  };
  type StudioBridge = {
    getSettings(): Promise<StudioSettings>;
    getUpdateStatus(): Promise<StudioUpdateStatus>;
    setUpdateMode(value: StudioUpdateMode): Promise<StudioUpdateStatus>;
    checkForUpdate(): Promise<StudioUpdateStatus>;
    downloadUpdate(): Promise<StudioUpdateStatus>;
    scheduleUpdate(): Promise<StudioUpdateStatus>;
    revealUpdate(): Promise<StudioUpdateStatus>;
    onUpdateStatus(listener: (value: StudioUpdateStatus) => void): () => void;
    getStudioShortcuts(): Promise<StudioShortcutState>;
    saveStudioShortcuts(value: StudioShortcuts): Promise<StudioShortcutState>;
    reloadStudioShortcuts(): Promise<StudioShortcutState>;
    onStudioShortcutsChanged(listener: (state: StudioShortcutState) => void): () => void;
    setStudioShortcutRecording(recording: boolean): Promise<void>;
    getConfigurationFiles(): Promise<Record<StudioConfigurationFile, string>>;
    revealConfigurationFile(file: StudioConfigurationFile): Promise<void>;
    openStudioShortcutsFile(): Promise<void>;
    toggleFullScreen(): Promise<void>;
    getPreferenceDefaults(): Promise<{ saved: StudioSettings; factory: StudioSettings }>;
    saveSettings(settings: StudioSettings, scope: PreferenceScope): Promise<StudioSettings>;
    getModelLibrary(folder: string): Promise<StudioModelLibrary>;
    downloadSeparationModel(id: string): Promise<void>;
    chooseUvrModelsFolder(current?: string): Promise<string | null>;
    openModelsFolder(folder: string): Promise<void>;
    onMenuAction(listener: (action: StudioMenuAction, file?: string) => void): () => void;
    updateMenu(state: StudioMenuState): Promise<void>;
    getSeparatorModels(input: { adapter: SeparatorAdapter; executable: string; refresh?: boolean }): Promise<SeparatorCatalog>;
    getAlignmentStatus(engine: LocalAlignmentEngine): Promise<AlignmentStatus>;
    installAlignment(engine: LocalAlignmentEngine): Promise<AlignmentStatus>;
    onAlignmentProgress(listener: (progress: AlignmentProgress) => void): () => void;
    listIntegrations(): Promise<StudioIntegration[]>;
    addIntegration(input: { name: string; website: string }): Promise<StudioIntegration[]>;
    removeIntegration(id: string): Promise<StudioIntegration[]>;
    saveIntegrationKey(input: { id: string; key: string; appKey?: string }): Promise<StudioIntegration[]>;
    removeIntegrationKey(id: string): Promise<StudioIntegration[]>;
    verifyDango(): Promise<{ connected: true }>;
    verifyIntegration(provider: Exclude<StudioIntegrationKind, 'custom'>): Promise<{ connected: true; message?: string }>;
    openIntegrationWebsite(id: string): Promise<void>;
    openIntegrationCredentialFile(id: string): Promise<void>;
    startRecovery(): Promise<StudioRecoveryEntry[]>;
    updateRecovery(draft: StudioRecoveryDraft | null): Promise<void>;
    listRecovery(): Promise<StudioRecoveryEntry[]>;
    loadRecovery(id: string): Promise<StudioRecoveryDraft | null>;
    discardRecovery(id: string): Promise<void>;
    initialProject(): Promise<OpenedStudioProject | null>;
    openExternalProject(file: string, approved: boolean): Promise<OpenedStudioProject | null>;
    openProject(file?: string): Promise<OpenedStudioProject | null>;
    saveProject(project: StudioProject, opened?: { file: string; revision: string }): Promise<OpenedStudioProject | null>;
    getPathForFile(file: File): string; registerMedia(filePath: string): Promise<string>;
    registerBackground(filePath: string): Promise<{ url: string; motion: boolean }>;
    registerPresentationMedia(file: string, kind: 'logo' | 'animation'): Promise<string>;
    registerTitleBackdrop(file: string): Promise<{ url: string; motion: boolean }>;
    choosePresentationMedia(kind: 'logo' | 'animation' | 'titleBackground'): Promise<string | null>;
    listLyricFonts(): Promise<CustomLyricFont[]>;
    listAppearancePresets<K extends AppearanceKind>(kind: K): Promise<AppearanceLibrary<K>>;
    saveAppearanceDefault<K extends AppearanceKind>(input: { kind: K; style: AppearanceStyles[K] }): Promise<AppearanceLibrary<K>>;
    saveAppearancePreset<K extends AppearanceKind>(input: { kind: K; id?: string; name: string; style: AppearanceStyles[K] }): Promise<{
      library: AppearanceLibrary<K>; preset: AppearancePreset<K>;
    }>;
    importAppearancePreset<K extends AppearanceKind>(kind: K): Promise<{
      library: AppearanceLibrary<K>; preset: AppearancePreset<K>; fontMissing: boolean;
    } | null>;
    inspectAppearancePresetImport(): Promise<AppearanceImportReview | null>;
    finishAppearancePresetImport(input: AppearanceTransferSelection & { revision: string }): Promise<{
      library: AppearanceLibrary<'appearance'>; preset: AppearancePreset<'appearance'>; fontMissing: boolean;
    }>;
    cancelAppearancePresetImport(): Promise<void>;
    exportAppearancePreset(input: ({ kind: 'appearance'; id: string; includeMedia?: boolean } & AppearanceTransferSelection)
      | { kind: Exclude<AppearanceKind, 'appearance'>; id: string; includeFont: boolean }): Promise<string | null>;
    addLyricFont(): Promise<CustomLyricFont | null>;
    registerLyricFont(filePath: string): Promise<CustomLyricFont & { url: string }>;
    readCdg(filePath: string): Promise<Uint8Array>;
    exportCdg(input: ExportSong & ({ cdgPath: string } | { lyrics: readonly LyricLine[]; duration: number; ffmpegPath: string; lyricStyle?: LyricStyle; singers?: StudioSinger[]; customFontPath?: string })): Promise<string | null>;
    chooseAudioFiles(): Promise<string[]>; chooseImageFile(): Promise<string | null>;
    chooseSongImportFolder(): Promise<string | null>;
    importSongFromUrl(input: { job: string; url: string; parentDirectory: string; artist?: string; title?: string }): Promise<StudioSongImport | null>;
    openImportedSong(file: string): Promise<OpenedStudioProject>;
    cancelSongImport(job: string): Promise<void>;
    onSongImportProgress(listener: (value: { job: string; message: string }) => void): () => void;
    chooseLyricFile(mode?: 'cdg'): Promise<StudioSelectedLyricFile | null>;
    lookupLyrics(input: { job: string; artist: string; title: string; format: LyricFormatOptions }): Promise<StudioLyricLookup | null>;
    cancelLyricLookup(job: string): Promise<void>;
    onLyricLookupProgress(listener: (value: { job: string; phase: 'finding' | 'formatting' }) => void): () => void;
    armVoiceRecording(): Promise<void>;
    disarmVoiceRecording(): Promise<void>;
    saveVoiceRecording(input: { name: string; wav: Uint8Array }): Promise<string | null>;
    saveText(input: ExportSong & { extension: string; content: string }): Promise<string | null>;
    timingContextMenu(context: { kind: 'word' }): Promise<'edit-word' | 'delete-word' | null>;
    timingContextMenu(context: 'field' | 'field-with-split' | { kind: 'cue-line'; split: boolean; splitLine?: boolean;
      flag?: 'mark' | 'clear'; sync: boolean; selection: boolean; textEditing: boolean; mergePrevious: boolean; mergeNext: boolean }):
      Promise<'playhead' | 'split-words' | 'split-line' | 'toggle-flag' | 'sync-cue' | 'sync-selection' | 'sync-to-end' |
        'insert-before' | 'insert-after' | 'merge-previous' | 'merge-next' | 'delete-cue' | null>;
    exportKit(input: ExportSong & { manifest: string; lyrics: Record<string, string>; stems: ExportStem[]; cdgPath?: string | null; backgroundPath?: string | null; customFontPath?: string; videoPresentation?: VideoPresentation }): Promise<string | null>;
    exportVideo(input: ExportSong & VideoExportOptions & { duration: number; ffmpegPath: string; backgroundPath?: string | null; backgroundLoop?: boolean; backgroundColor?: string; stems: ExportStem[]; cdgPath?: string | null; customFontPath?: string; videoPresentation?: VideoPresentation; lyrics?: LyricLine[]; lyricStyle?: LyricStyle; singers?: StudioSinger[] }): Promise<string | null>;
    separate(input: { job: string; sourcePath: string; project: StudioProjectOrigin }): Promise<{ files: string[]; outputDirectory: string; roles?: Record<string, StudioRole> }>;
    onSeparationProgress(listener: (value: StudioSeparationProgress) => void): () => void;
    alignLyrics(input: { audioPath: string; language: string; lyrics: string[]; range?: { startSeconds: number; endSeconds: number }; repair?: LyricSyncRepair }):
      Promise<StudioAlignmentResult | null>;
    alignFlaggedLyrics(input: { audioPath: string; language: string; cues: LyricLine[]; ids: string[];
      isolatedVocal: boolean; discoverLeadForProject?: string }): Promise<{
        sections: (StudioAlignmentSpan & StudioAlignmentResult)[]; issues: (StudioAlignmentSpan & { message: string })[];
        usedDiscoveredLead?: boolean;
      } | null>;
  };
  type StudioSeparationProgress = { job: string; message: string; progress?: number; remainingSeconds?: number };
  type StudioSelectedLyricFile = { kind: 'cdg'; file: string; name: string; bytes: Uint8Array } | { kind: 'text'; name: string; text: string };
  type StudioShortcutState = { value: StudioShortcuts; warning: string };
  type StudioConfigurationFile = 'settings' | 'shortcuts';
  interface Window { studio: StudioBridge; }
}
