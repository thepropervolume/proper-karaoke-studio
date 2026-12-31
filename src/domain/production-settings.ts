import { alignmentLanguageFor, isAlignmentEngine, type AlignmentEngine } from './alignment-engines';
import { validateLyricFormatOptions, type LyricFormatOptions } from './lyric-format';
import { validateSyllableMarker } from './syllable-marker';
import { normalizeVideoExportOptions, type VideoExportOptions } from './video-export-options';
import { separatorModels } from './studio-options.json';

export const audioSections = ['stemSeparation', 'lyricSynchronization', 'lyricFormatting'] as const;
export const productionSections = ['videoResolution', 'videoQuality', 'lyricOffset', ...audioSections] as const;
type StemSettings = {
  separatorAdapter: keyof typeof separatorModels; separatorModel: string; ensembleModels: string[]; backingModel: string;
};
type SyncSettings = { alignmentEngine: AlignmentEngine; alignmentLanguage: string };
type FormattingSettings = { lyricFormat: LyricFormatOptions; syllableMarker: string };
export type AudioPreferences = StemSettings & SyncSettings & FormattingSettings;
export type AudioSections = { stemSeparation?: StemSettings; lyricSynchronization?: SyncSettings; lyricFormatting?: FormattingSettings };
export type ProductionSettings = AudioSections & {
  videoResolution?: Pick<VideoExportOptions, 'resolution'>;
  videoQuality?: Pick<VideoExportOptions, 'quality'>;
  lyricOffset?: Pick<VideoExportOptions, 'lyricOffsetMs'>;
};

// Explicit field lists keep machine paths, executable overrides and credentials local.
export function audioSectionsFrom(settings: AudioPreferences): Required<AudioSections> {
  const { separatorAdapter, separatorModel, ensembleModels, backingModel, alignmentEngine, alignmentLanguage, lyricFormat, syllableMarker } = settings;
  return { stemSeparation: { separatorAdapter, separatorModel, ensembleModels, backingModel },
    lyricSynchronization: { alignmentEngine, alignmentLanguage }, lyricFormatting: { lyricFormat, syllableMarker } };
}

export function videoSectionsFrom({ resolution, quality, lyricOffsetMs }: VideoExportOptions) {
  return { videoResolution: { resolution }, videoQuality: { quality }, lyricOffset: { lyricOffsetMs } };
}

export function presetVideoOptions(bundle: ProductionSettings, base?: VideoExportOptions) {
  return normalizeVideoExportOptions({ ...base, ...bundle.videoResolution, ...bundle.videoQuality, ...bundle.lyricOffset });
}

const model = (id: unknown): id is string => typeof id === 'string' && /^(?!\.{1,2}$)[\w.-]{1,160}$/.test(id);
export function readAudioSections(source: AudioSections = {}): AudioSections {
  const result: AudioSections = {};
  if (source.stemSeparation !== undefined) {
    const { separatorAdapter, separatorModel, ensembleModels, backingModel } = source.stemSeparation;
    if (typeof separatorAdapter !== 'string' || !Object.hasOwn(separatorModels, separatorAdapter)
      || !model(separatorModel) || !Array.isArray(ensembleModels) || ensembleModels.length > 3 || !ensembleModels.every(model)
      || (backingModel !== '' && !model(backingModel))
      || (separatorAdapter !== 'audio-separator' && separatorAdapter !== 'demucs'
        && !separatorModels[separatorAdapter].some(item => item.id === separatorModel))) throw new Error('Invalid stem separation settings.');
    result.stemSeparation = { separatorAdapter, separatorModel, ensembleModels: [...new Set(ensembleModels)], backingModel };
  }
  if (source.lyricSynchronization !== undefined) {
    const { alignmentEngine, alignmentLanguage } = source.lyricSynchronization;
    if (!isAlignmentEngine(alignmentEngine) || !alignmentLanguageFor(alignmentEngine, alignmentLanguage)) throw new Error('Invalid lyric synchronization settings.');
    result.lyricSynchronization = { alignmentEngine, alignmentLanguage: alignmentLanguageFor(alignmentEngine, alignmentLanguage) };
  }
  if (source.lyricFormatting !== undefined) {
    const { lyricFormat, syllableMarker } = source.lyricFormatting;
    result.lyricFormatting = { lyricFormat: validateLyricFormatOptions(lyricFormat), syllableMarker: validateSyllableMarker(syllableMarker) };
  }
  return result;
}

export function applyAudioSections<T extends AudioPreferences & { separatorExecutable: string }>(settings: T, bundle: AudioSections): T {
  const { stemSeparation, lyricSynchronization, lyricFormatting } = readAudioSections(bundle);
  const adapter = stemSeparation?.separatorAdapter;
  const separatorExecutable = !adapter || adapter === settings.separatorAdapter ? settings.separatorExecutable
    : adapter === 'demucs' || adapter === 'audio-separator' ? adapter : '';
  return { ...settings, ...stemSeparation, ...lyricSynchronization, ...lyricFormatting, separatorExecutable };
}

export function readProductionSection(key: typeof productionSections[number], value: object) {
  const part = { [key]: value };
  if (key === 'videoResolution' || key === 'videoQuality' || key === 'lyricOffset') {
    const field = key === 'videoResolution' ? 'resolution' : key === 'videoQuality' ? 'quality' : 'lyricOffsetMs';
    if (!Object.hasOwn(value, field)) throw new Error('Missing ' + field + ' in the preset.');
    return videoSectionsFrom(presetVideoOptions(part))[key];
  }
  return readAudioSections(part)[key];
}
