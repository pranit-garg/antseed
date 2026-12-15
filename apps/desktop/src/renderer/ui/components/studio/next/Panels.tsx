import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActionMenu, Button, Switch } from '@antseed/ui';
import { HugeiconsIcon } from '@hugeicons/react';
import { Add01Icon, AiMagicIcon, Cancel01Icon, MoreHorizontalIcon, MusicNote01Icon, PauseIcon, PlayIcon, Upload01Icon, VoiceIcon, VolumeHighIcon } from '@hugeicons/core-free-icons';
import {
  anchorName,
  castHandle,
  defaultStudioSound,
  STUDIO_CAST_KINDS,
  voiceCaptionLines,
  type CastKind,
  type StudioLibraryItem,
  type StudioTrack,
  type TextStyle,
  type TrackAnchor,
  type TrackCastMember,
  type TrackEdit,
  type TrackText,
} from '../../../../../shared/studio-track.js';
import { CLIP_MODELS, VOICES } from './catalog';
import { voicePriceLabel } from './studioPrices';
import type { StudioSend } from './useStudioSend';
import { studioNext } from './flags';
import { formatClock, formatUsd } from './format';
import { groupLibrary, LIBRARY_FILTERS, libraryMade, musicNames, speechSeconds, voicePriceWords, type LibraryFilter, type LibraryGroup, type LibraryTile } from './library';
import { captionLayer, drawLayers, paintPreview, titleLayer, type PreviewPaint } from './textPictures';
import styles from './next.module.scss';
import panel from './panels.module.scss';

type Edit = (edit: TrackEdit) => void;

/** The one header every Studio panel and the export dialog share (design): title, one short line, controls, close. */
export function PanelHeader({ title, sub = null, controls = null, onClose }: { title: string; sub?: React.ReactNode; controls?: React.ReactNode; onClose: () => void }) {
  return (
    <header className={panel.head}>
      <h3 className={panel.headTitle}>{title}</h3>
      <p className={panel.headSub}>{sub}</p>
      {controls ? <div className={panel.headControls}>{controls}</div> : null}
      <button type="button" className={panel.iconBtn} aria-label="Close" title="Close" onClick={onClose}>
        <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.5} />
      </button>
    </header>
  );
}

/** A canvas over a frame, painted by the export's own text renderer and repainted when its box changes size. */
export function TextCanvas({ className, zoom = 1, paint, watch, label }: { className: string | undefined; zoom?: number; paint: PreviewPaint; watch: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const painter = useRef(paint);
  painter.current = paint;
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const draw = () => paintPreview(element, zoom, painter.current);
    draw();
    void document.fonts.ready.then(draw);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => observer.disconnect();
  }, [watch, zoom]);
  return <canvas ref={ref} className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

function Chevron() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 9s-4.4 6-6 6-6-6-6-6" />
    </svg>
  );
}

/** One panel under the timeline: a title, a short line on what it is for, and a close button. */
function PanelShell({ title, sub, onClose, children }: { title: string; sub: string; onClose: () => void; children: React.ReactNode }) {
  if (studioNext('design')) {
    return (
      <section className={panel.panel} aria-label={title} onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) onClose(); }}>
        <PanelHeader title={title} sub={sub} onClose={onClose} />
        {children}
      </section>
    );
  }
  return (
    <section className={styles.inspector} aria-label={title}>
      <div className={styles.inspectorHead}>
        <h3 className={styles.inspectorTitle}>{title}</h3>
        <span className={styles.inspectorSub}>{sub}</span>
        <button type="button" className={styles.iconButton} aria-label={`Close ${title}`} title="Close" onClick={onClose}>
          <HugeiconsIcon icon={Cancel01Icon} size={15} strokeWidth={1.8} />
        </button>
      </div>
      {children}
    </section>
  );
}

/** A 0 to 100 level that saves when the user lets go, so one drag is one Undo step. */
function Level({ value, label, disabled = false, onCommit }: { value: number; label: string; disabled?: boolean; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(Math.round(value * 100));
  useEffect(() => { setDraft(Math.round(value * 100)); }, [value]);
  const commit = () => { if (draft !== Math.round(value * 100)) onCommit(draft / 100); };
  return (
    <span className={styles.level} data-off={disabled || undefined}>
      <input type="range" min={0} max={100} value={draft} disabled={disabled} aria-label={label} onChange={(event) => setDraft(Number(event.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      <span aria-hidden="true">{draft}%</span>
    </span>
  );
}

/** One round play button for a sound file, in place of the browser's audio bar. */
function PlayButton({ src, label, className = styles.roundPlay, size = 12, stroke = 2 }: { src: string; label: string; className?: string | undefined; size?: number; stroke?: number }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  return (
    <>
      <audio ref={audio} src={src} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <button
        type="button"
        className={className}
        aria-label={playing ? `Pause ${label}` : `Play ${label}`}
        title={playing ? 'Pause' : 'Play'}
        onClick={() => { const element = audio.current; if (!element) return; if (element.paused) void element.play().catch(() => setPlaying(false)); else element.pause(); }}
      >
        <HugeiconsIcon icon={playing ? PauseIcon : PlayIcon} size={size} strokeWidth={stroke} />
      </button>
    </>
  );
}

function fileName(track: StudioTrack, file: string): string {
  return track.labels[file] ?? file.split('/').pop() ?? file;
}

/** Clips whose take came from a model that makes sound. */
function clipsWithSound(track: StudioTrack): string[] {
  const models = new Map<string, string>();
  for (const entry of track.delivered) {
    const delivery = entry.delivery as { file?: string; model?: string };
    if (delivery.file && delivery.model) models.set(delivery.file, delivery.model);
  }
  return track.anchors.flatMap((anchor, index) => {
    const use = anchor.clip?.use;
    if (!use) return [];
    const model = models.get(use);
    // A clip from the library may have sound too; only a model known to be silent rules it out.
    const known = model ? CLIP_MODELS.find((entry) => entry.id === model || model.endsWith(entry.id) || entry.name === model) : null;
    return known && !known.sound ? [] : [`Clip ${String(index + 1)}→${String(index + 2)}`];
  });
}

function joinNames(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}`;
}

/** Sound for the whole film, as a mixer: one row per sound (the same order as the timeline lanes), its level on the right. */
type SoundProps = { track: StudioTrack; url: (file: string) => string; busy: boolean; onEdit: Edit; onMusic: () => void; send: StudioSend; onClose: () => void };

export function SoundPanel(props: SoundProps) {
  return studioNext('design') ? <SoundPanelDesign {...props} /> : <SoundPanelClassic {...props} />;
}

/** One sound row of the design: the type icon mutes, then name, play, level, value and menu on one grid. */
function MixRow({ icon, name, muted = false, disabled = false, onMute, title, sub, line = false, children }: {
  icon: typeof PlayIcon;
  name: string;
  muted?: boolean;
  disabled?: boolean;
  onMute?: () => void;
  title: string;
  sub: React.ReactNode;
  line?: boolean;
  children?: React.ReactNode;
}) {
  const glyph = <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} />;
  return (
    <div className={line ? `${panel.row} ${panel.rowLine}` : panel.row} data-muted={muted || undefined}>
      {onMute ? (
        <button type="button" className={panel.type} aria-pressed={muted} aria-label={`Mute ${name}`} title={muted ? 'Unmute' : 'Mute'} disabled={disabled} onClick={onMute}>{glyph}</button>
      ) : <span className={panel.type} aria-hidden="true">{glyph}</span>}
      <div className={panel.text}>
        <div className={panel.title} title={title}>{title}</div>
        <div className={panel.sub}>{sub}</div>
      </div>
      {children}
    </div>
  );
}

/** A 0 to 100 level on the row's grid. One drag is one Undo step; shift-arrow moves 10, double-click resets. */
function LevelSlider({ value, reset, label, disabled = false, onCommit }: { value: number; reset: number; label: string; disabled?: boolean; onCommit: (value: number) => void }) {
  const now = Math.round(value * 100);
  const [draft, setDraft] = useState(now);
  useEffect(() => { setDraft(now); }, [now]);
  const commit = () => { if (draft !== now) onCommit(draft / 100); };
  return (
    <>
      <input
        type="range"
        className={panel.slider}
        min={0}
        max={100}
        step={1}
        value={draft}
        disabled={disabled}
        aria-label={label}
        title="Double-click to reset"
        style={{ ['--fill' as string]: `${String(draft)}%` }}
        onChange={(event) => setDraft(Number(event.target.value))}
        onKeyDown={(event) => {
          if (!event.shiftKey) return;
          const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 10 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -10 : 0;
          if (!step) return;
          event.preventDefault();
          setDraft(Math.max(0, Math.min(100, draft + step)));
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        onDoubleClick={() => onCommit(reset)}
      />
      <span className={panel.value} aria-hidden="true">{draft}%</span>
    </>
  );
}

/** Sound (design, card v09): three rows on one grid, the voiceover's words inside the Voiceover row. */
function SoundPanelDesign({ track, url, busy, onEdit, onMusic, send, onClose }: SoundProps) {
  const sound = track.sound;
  const voiceNow = sound.voice;
  const base = defaultStudioSound();
  const [script, setScript] = useState(voiceNow?.script ?? '');
  useEffect(() => { if (voiceNow?.script) setScript(voiceNow.script); }, [voiceNow?.script]);
  const [voiceId, setVoiceId] = useState(VOICES.find((entry) => voiceNow?.model && entry.id === voiceNow.model)?.id ?? VOICES[0]?.id ?? '');
  const [firstVoice] = useState(voiceId);
  const [writing, setWriting] = useState(false);
  const before = useRef({ music: base.musicVolume, voice: base.voiceVolume });
  const box = useRef<HTMLTextAreaElement>(null);
  const editing = voiceNow !== null || writing || script !== '';
  // The words box grows with its lines, up to the height the stylesheet allows.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${String(element.scrollHeight + 2)}px`;
  }, [script, editing]);
  const voice = VOICES.find((entry) => entry.id === voiceId) ?? VOICES[0] ?? null;
  const words = script.trim();
  const unchanged = voiceNow !== null && voiceNow.script.trim() === words;
  const price = voice && words ? voicePriceWords(words.length, voice.per1k) : null;
  const canMake = voice !== null && words !== '' && !busy && send.blocked === null && (voiceNow === null || !unchanged || voiceId !== firstVoice);
  const total = track.anchors.filter((anchor, index) => anchor.clip !== null && index < track.anchors.length - 1).length;
  const withSound = clipsWithSound(track).length;
  const lines = voiceCaptionLines(track).length;
  const music = sound.music ? musicNames(fileName(track, sound.music)) : null;
  const musicMuted = sound.musicVolume === 0;
  const voiceMuted = sound.voiceVolume === 0;
  const muteMusic = () => {
    if (!musicMuted) before.current.music = sound.musicVolume;
    onEdit({ type: 'sound', musicVolume: musicMuted ? before.current.music : 0 });
  };
  const muteVoice = () => {
    if (!voiceMuted) before.current.voice = sound.voiceVolume;
    onEdit({ type: 'sound', voiceVolume: voiceMuted ? before.current.voice : 0 });
  };
  const muteClips = () => onEdit({ type: 'sound', clipSound: !sound.clipSound });
  const more = <HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={1.5} />;
  const musicSub = [music?.by ? `By ${music.by}` : null, 'under the whole film', sound.musicFade ? 'fades out' : null].filter((part): part is string => part !== null).join(', ');

  return (
    <PanelShell title="Sound" sub="Heard in the preview and the export" onClose={onClose}>
      <MixRow
        icon={VolumeHighIcon}
        name="clip sound"
        muted={!sound.clipSound}
        disabled={busy}
        onMute={muteClips}
        title="Clip sound"
        sub={!sound.clipSound ? 'Muted, clips play silent' : withSound > 0 ? <><span className={panel.num}>{withSound}</span> of <span className={panel.num}>{total}</span> {total === 1 ? 'clip' : 'clips'} {withSound === 1 ? 'has' : 'have'} sound</> : 'No clip has sound yet'}
      >
        <LevelSlider value={sound.clipVolume} reset={base.clipVolume} label="Clip sound volume" disabled={!sound.clipSound || busy} onCommit={(value) => onEdit({ type: 'sound', clipVolume: value })} />
        <span className={panel.more}>
          <ActionMenu
            label="Clip sound options"
            className={styles.menuGhost}
            trigger={more}
            items={[
              { label: sound.clipSound ? 'Mute' : 'Unmute', disabled: busy, onSelect: muteClips },
              { label: 'Reset volume', disabled: busy, onSelect: () => onEdit({ type: 'sound', clipVolume: base.clipVolume }) },
            ]}
          />
        </span>
      </MixRow>

      {sound.music && music ? (
        <MixRow icon={MusicNote01Icon} name="music" muted={musicMuted} disabled={busy} onMute={muteMusic} title={music.title} sub={musicSub.replace(/^./, (first) => first.toUpperCase())} line>
          <PlayButton src={url(sound.music)} label="the music" className={panel.play} size={14} stroke={1.5} />
          <LevelSlider value={sound.musicVolume} reset={base.musicVolume} label="Music volume" disabled={busy} onCommit={(value) => onEdit({ type: 'sound', musicVolume: value })} />
          <span className={panel.more}>
            <ActionMenu
              label="Music options"
              className={styles.menuGhost}
              trigger={more}
              items={[
                { label: musicMuted ? 'Unmute' : 'Mute', disabled: busy, onSelect: muteMusic },
                { label: 'Reset volume', disabled: busy, onSelect: () => onEdit({ type: 'sound', musicVolume: base.musicVolume }) },
                { label: 'Fade out at the end', checked: sound.musicFade, disabled: busy, onSelect: () => onEdit({ type: 'sound', musicFade: !sound.musicFade }) },
                { label: 'Replace', disabled: busy, onSelect: onMusic },
                { label: 'Remove', tone: 'danger', disabled: busy, onSelect: () => onEdit({ type: 'sound', music: null }) },
              ]}
            />
          </span>
        </MixRow>
      ) : (
        <MixRow icon={MusicNote01Icon} name="music" title="Music" sub="None yet" line>
          <button type="button" className={`${panel.ghost} ${panel.rowAction}`} disabled={busy} onClick={onMusic}>Add music</button>
        </MixRow>
      )}

      {voiceNow ? (
        <MixRow
          icon={VoiceIcon}
          name="voiceover"
          muted={voiceMuted}
          disabled={busy}
          onMute={muteVoice}
          title="Voiceover"
          sub={<>{voiceNow.seconds ? <><span className={panel.num}>{voiceNow.seconds.toFixed(1)}</span> s, starts</> : 'Starts'} at <span className={panel.num}>{voiceNow.start.toFixed(1)}</span> s, {lines} caption {lines === 1 ? 'line' : 'lines'}</>}
          line
        >
          <PlayButton src={url(voiceNow.file)} label="the voiceover" className={panel.play} size={14} stroke={1.5} />
          <LevelSlider value={sound.voiceVolume} reset={base.voiceVolume} label="Voiceover volume" disabled={busy} onCommit={(value) => onEdit({ type: 'sound', voiceVolume: value })} />
          <span className={panel.more}>
            <ActionMenu
              label="Voiceover options"
              className={styles.menuGhost}
              trigger={more}
              items={[
                { label: voiceMuted ? 'Unmute' : 'Mute', disabled: busy, onSelect: muteVoice },
                { label: 'Reset volume', disabled: busy, onSelect: () => onEdit({ type: 'sound', voiceVolume: base.voiceVolume }) },
                { label: 'Remove', tone: 'danger', disabled: busy, onSelect: () => onEdit({ type: 'sound', removeVoice: true }) },
              ]}
            />
          </span>
        </MixRow>
      ) : (
        <MixRow icon={VoiceIcon} name="voiceover" title="Voiceover" sub="None yet" line>
          {editing ? null : <button type="button" className={`${panel.ghost} ${panel.rowAction}`} onClick={() => setWriting(true)}>Write a voiceover</button>}
        </MixRow>
      )}

      {editing ? (
        <div className={panel.editor}>
          <textarea ref={box} className={panel.field} rows={2} value={script} placeholder="What the voice says" aria-label="What the voice says" autoFocus={writing} onChange={(event) => setScript(event.target.value)} />
          <p className={panel.meta}>{words.length} characters, about {speechSeconds(words.length, unchanged ? voiceNow.seconds : null)} s</p>
          <div className={panel.controls}>
            {voice ? (
              <ActionMenu
                label="Voice"
                align="start"
                width={280}
                triggerStyle="plain"
                className={panel.chip}
                trigger={<span className={panel.chipInner}>{voice.voice ? `${voice.name}, ${voice.voice}` : voice.name}<Chevron /></span>}
                items={VOICES.map((entry) => ({ label: entry.voice ? `${entry.name}, ${entry.voice}` : entry.name, checked: entry.id === voice.id, onSelect: () => setVoiceId(entry.id) }))}
              />
            ) : <span />}
            <span className={panel.controlsEnd}>
              {send.reason ? <span className={panel.note} role="status">{send.reason}</span> : null}
              <button
                type="button"
                className={panel.ink}
                disabled={!canMake}
                title="The agent quotes it in the chat first"
                onClick={() => {
                  if (!voice) return;
                  send.send([
                    `Please make a voiceover for the film with ${voice.name} (${voice.id})${voice.voice ? `, voice ${voice.voice}` : ''}.`,
                    `- Words: "${words.replace(/"/g, '”')}"`,
                    `- Start it at ${String(voiceNow?.start ?? 0.5)} s into the film.`,
                    'Quote the price first. Then deliver it as a voice edit, as the antseed-studio skill says.',
                  ].join('\n'));
                }}
              >
                {voiceNow ? 'Remake voiceover' : 'Make voiceover'}
                {price ? <span className={panel.inkPrice}>{price}</span> : null}
              </button>
            </span>
          </div>
        </div>
      ) : null}
    </PanelShell>
  );
}

/** The Library (design, card v09): one header with the filter, versions grouped under their shot, plain tiles. */
export function LibraryPanel({ items, track, busy, url, dragType, insertLabel, onAdd, onUse, onInsert, onClose }: {
  items: StudioLibraryItem[];
  track: StudioTrack;
  busy: boolean;
  url: (file: string) => string;
  /** The drag data type the storyboard takes a library file under. */
  dragType: string;
  /** What adding a loose picture to the film is called now ("Insert after Shot 2", "Add at the end"). */
  insertLabel: string;
  onAdd: () => void;
  onUse: (target: { anchor: string; clip: boolean }, file: string) => void;
  onInsert: (file: string) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [picked, pick] = useState<string | null>(null);
  const [dragged, setDragged] = useState(false);
  const groups = groupLibrary(items, track, filter);
  let chosen: { group: LibraryGroup; tile: LibraryTile } | null = null;
  for (const group of groups) for (const tile of group.tiles) if (`${group.key}:${tile.file}` === picked) chosen = { group, tile };
  const made = chosen ? libraryMade(track, chosen.tile.file) : null;
  return (
    <section className={panel.panel} aria-label="Library" onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) onClose(); }}>
      <PanelHeader
        title="Library"
        onClose={onClose}
        controls={
          <>
            <div className={panel.seg} role="radiogroup" aria-label="Show">
              {LIBRARY_FILTERS.map((entry) => (
                <button key={entry.value} type="button" role="radio" aria-checked={filter === entry.value} onClick={() => { setFilter(entry.value); pick(null); }}>{entry.label}</button>
              ))}
            </div>
            <button type="button" className={panel.ghost} disabled={busy} onClick={onAdd}>Add files</button>
          </>
        }
      />
      <div className={panel.libBody}>
        {groups.length === 0 ? (
          <div className={panel.empty}>
            <p>Nothing here yet. Pictures and clips appear as the agent makes them.</p>
            <button type="button" className={panel.ghost} disabled={busy} onClick={onAdd}>Add files</button>
          </div>
        ) : groups.map((group) => (
          <div key={group.key} className={panel.group}>
            <div className={panel.groupHead}>
              <span className={panel.groupName}>{group.name}</span>
              <span className={panel.groupCount}>{group.count}</span>
            </div>
            <ul className={panel.grid}>
              {group.tiles.map((tile) => {
                const key = `${group.key}:${tile.file}`;
                return (
                  <li key={tile.file}>
                    <button
                      type="button"
                      className={panel.tile}
                      aria-pressed={picked === key}
                      aria-label={`${group.name}, ${tile.caption.toLowerCase()}${tile.inUse ? ', in use' : ''}`}
                      title={tile.name}
                      draggable
                      onDragStart={(event) => { event.dataTransfer.setData(dragType, tile.file); event.dataTransfer.effectAllowed = 'copy'; setDragged(true); }}
                      onClick={() => pick(picked === key ? null : key)}
                    >
                      <span className={panel.thumb}>
                        {tile.kind === 'image'
                          ? <img src={url(tile.file)} alt="" draggable={false} loading="lazy" />
                          : <video src={url(tile.file)} muted playsInline preload="metadata" tabIndex={-1} onMouseEnter={(event) => { void event.currentTarget.play().catch(() => undefined); }} onMouseLeave={(event) => { event.currentTarget.pause(); }} />}
                        {tile.inUse ? <span className={`${panel.badge} ${panel.badgeUse}`}>In use</span> : null}
                        {tile.seconds !== null ? <span className={`${panel.badge} ${panel.badgeLen}`}>{formatClock(tile.seconds)}</span> : null}
                      </span>
                      <span className={panel.caption}>{tile.caption}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {groups.length > 0 && filter !== 'exports' && !dragged ? <p className={panel.hintLine}>Drag a picture onto a shot, or a clip onto a clip.</p> : null}
      </div>
      {chosen ? (
        <div className={panel.bar} role="status">
          <span className={panel.barText}>
            {chosen.group.name}, {chosen.tile.caption.toLowerCase()}{made?.at ? `, made ${new Date(made.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}
          </span>
          {made && made.usd !== null ? <span className={panel.num}>{formatUsd(made.usd)}</span> : null}
          {chosen.group.target && !chosen.tile.inUse ? (
            <button type="button" className={panel.ghost} disabled={busy} onClick={() => { if (chosen?.group.target) onUse(chosen.group.target, chosen.tile.file); }}>{chosen.group.target.clip ? 'Use this take' : 'Use this version'}</button>
          ) : null}
          {chosen.group.key === 'others' && chosen.tile.kind === 'image' ? (
            <button type="button" className={panel.ghost} disabled={busy} onClick={() => { if (chosen) onInsert(chosen.tile.file); }}>{insertLabel}</button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function SoundPanelClassic({ track, url, busy, onEdit, onMusic, send, onClose }: SoundProps) {
  const sound = track.sound;
  const voiceNow = sound.voice;
  const [script, setScript] = useState(voiceNow?.script ?? '');
  useEffect(() => { if (voiceNow?.script) setScript(voiceNow.script); }, [voiceNow?.script]);
  const [voiceId, setVoiceId] = useState(VOICES.find((entry) => voiceNow?.model && entry.id === voiceNow.model)?.id ?? VOICES[0]!.id);
  const voice = VOICES.find((entry) => entry.id === voiceId) ?? VOICES[0]!;
  // Voices have no live price in the model list: only a short voiceover gets words, never a guessed figure.
  const priceLabel = script.trim() ? voicePriceLabel(script.trim().length, voice.per1k) : '';
  const withSound = clipsWithSound(track);
  const changed = voiceNow !== null && voiceNow.script.trim() !== script.trim();
  const lines = voiceCaptionLines(track).length;

  return (
    <PanelShell title="Sound" sub="In the preview and the export" onClose={onClose}>
      <div className={styles.mixRow}>
        <span className={styles.mixIcon} aria-hidden="true"><HugeiconsIcon icon={VolumeHighIcon} size={18} strokeWidth={1.6} /></span>
        <span className={styles.mixName}>
          <span>Clip sound</span>
          <span>{!sound.clipSound ? 'Off: clips play silent' : withSound.length > 0 ? `${joinNames(withSound)} ${withSound.length === 1 ? 'has' : 'have'} sound` : 'Kling, Seedance and Veo clips bring sound'}</span>
        </span>
        <span className={styles.mixControls}>
          <span aria-hidden="true" />
          <Level value={sound.clipVolume} label="Clip sound level" disabled={!sound.clipSound || busy} onCommit={(value) => onEdit({ type: 'sound', clipVolume: value })} />
          <Switch checked={sound.clipSound} disabled={busy} onChange={(on) => onEdit({ type: 'sound', clipSound: on })} label="" ariaLabel="Keep each clip's own sound" className={styles.bareSwitch} />
        </span>
      </div>

      <div className={styles.mixRow}>
        <span className={styles.mixIcon} aria-hidden="true"><HugeiconsIcon icon={MusicNote01Icon} size={18} strokeWidth={1.6} /></span>
        {sound.music ? (
          <>
            <span className={styles.mixName}>
              <span title={fileName(track, sound.music)}>{fileName(track, sound.music)}</span>
              <span>{sound.musicFade ? 'Under the whole film, fades out' : 'Under the whole film'}</span>
            </span>
            <span className={styles.mixControls}>
              <PlayButton src={url(sound.music)} label="the music" />
              <Level value={sound.musicVolume} label="Music level" disabled={busy} onCommit={(value) => onEdit({ type: 'sound', musicVolume: value })} />
              <ActionMenu
                label="Music options"
                className={styles.menuGhost}
                trigger={<HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={1.8} />}
                items={[
                  { label: 'Replace track…', disabled: busy, onSelect: onMusic },
                  { label: sound.musicFade ? 'Stop the fade-out' : 'Fade out at the end', disabled: busy, onSelect: () => onEdit({ type: 'sound', musicFade: !sound.musicFade }) },
                  { label: 'Remove music', tone: 'danger', disabled: busy, onSelect: () => onEdit({ type: 'sound', music: null }) },
                ]}
              />
            </span>
          </>
        ) : (
          <>
            <span className={styles.mixName}>
              <span>Music</span>
              <span>A track you have the rights to</span>
            </span>
            <span className={`${styles.mixControls} ${styles.mixControlsOne}`}>
              <Button size="sm" variant="outline" disabled={busy} onClick={onMusic} leadingIcon={<HugeiconsIcon icon={Upload01Icon} size={14} strokeWidth={1.8} />}>Upload</Button>
            </span>
          </>
        )}
      </div>

      <div className={styles.mixRow}>
        <span className={styles.mixIcon} aria-hidden="true"><HugeiconsIcon icon={VoiceIcon} size={18} strokeWidth={1.6} /></span>
        <span className={styles.mixName}>
          <span>Voiceover</span>
          <span>{voiceNow ? `${voiceNow.seconds ? `${voiceNow.seconds.toFixed(1)} s, ` : ''}starts at ${voiceNow.start.toFixed(1)} s, ${String(lines)} caption ${lines === 1 ? 'line' : 'lines'}` : 'Captions follow the words'}</span>
        </span>
        {voiceNow ? (
          <span className={styles.mixControls}>
            <PlayButton src={url(voiceNow.file)} label="the voiceover" />
            <Level value={sound.voiceVolume} label="Voice level" disabled={busy} onCommit={(value) => onEdit({ type: 'sound', voiceVolume: value })} />
            <ActionMenu label="Voiceover options" className={styles.menuGhost} trigger={<HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={1.8} />} items={[{ label: 'Remove voiceover', tone: 'danger', disabled: busy, onSelect: () => onEdit({ type: 'sound', removeVoice: true }) }]} />
          </span>
        ) : <span />}
        <div className={styles.voiceEditor}>
          <label className={styles.voiceLabel} htmlFor="studio-voice-words">What the voice says</label>
          <textarea id="studio-voice-words" className={styles.voiceWords} rows={2} value={script} placeholder="Type the words" onChange={(event) => setScript(event.target.value)} />
          <div className={styles.voiceBar}>
            <select className={styles.select} value={voice.id} onChange={(event) => setVoiceId(event.target.value)} aria-label="Voice">
              {VOICES.map((entry) => <option key={entry.id} value={entry.id} title={entry.sample}>{entry.name}</option>)}
            </select>
            <span className={`${styles.price} ${styles.priceWords}`} title="The agent quotes it in the chat and makes it after your yes">{priceLabel}</span>
            {send.reason ? <span className={styles.fine}>{send.reason}</span> : null}
            <Button
              size="sm"
              variant="primary"
              disabled={!script.trim() || busy || send.blocked !== null}
              onClick={() => send.send([
                `Please make a voiceover for the film with ${voice.name} (${voice.id})${voice.voice ? `, voice ${voice.voice}` : ''}.`,
                `- Words: "${script.trim().replace(/"/g, '”')}"`,
                `- Start it at ${String(voiceNow?.start ?? 0.5)} s into the film.`,
                'Quote the price first. Then deliver it as a voice edit, as the antseed-studio skill says.',
              ].join('\n'))}
            >
              {voiceNow ? (changed ? 'Use new words' : 'Remake') : 'Make voiceover'}
            </Button>
          </div>
        </div>
      </div>
    </PanelShell>
  );
}

const TEXT_STYLES: Array<{ id: TextStyle; name: string }> = [
  { id: 'clean', name: 'Clean' },
  { id: 'bold', name: 'Bold' },
  { id: 'storybook', name: 'Storybook' },
];

/** A title over the opening and captions under the voiceover, as a short form: one label, one control per row. */
export function TextPanel({ track, url, busy, onEdit, onClose }: { track: StudioTrack; url: (file: string) => string; busy: boolean; onEdit: Edit; onClose: () => void }) {
  const text = track.text;
  const design = studioNext('design');
  const [title, setTitle] = useState(text.title);
  const [subtitle, setSubtitle] = useState(text.subtitle);
  useEffect(() => { setTitle(text.title); }, [text.title]);
  useEffect(() => { setSubtitle(text.subtitle); }, [text.subtitle]);
  const lines = voiceCaptionLines(track);
  const save = (field: 'title' | 'subtitle', value: string) => { if (value.trim() !== text[field]) onEdit({ type: 'text', [field]: value.trim() }); };
  const still = track.anchors.find((anchor) => anchor.image)?.image ?? null;
  const sample = (title.trim() || 'Your title').split(/\s+/).slice(0, 3).join(' ');
  return (
    <PanelShell title="Titles and captions" sub={design ? 'Drawn into the picture' : 'Burned into the export'} onClose={onClose}>
      <div className={styles.formGrid}>
        <label className={`${styles.formLabel} ${styles.formLabelTop}`} htmlFor="studio-title">Opening title</label>
        <div className={styles.fieldStack}>
          <input id="studio-title" className={styles.input} value={title} maxLength={80} placeholder="Film title" onChange={(event) => setTitle(event.target.value)} onBlur={() => save('title', title)} onKeyDown={(event) => { if (event.key === 'Enter') save('title', title); }} />
          <input className={`${styles.input} ${styles.inputSmall}`} value={subtitle} maxLength={80} placeholder="Second line (optional)" onChange={(event) => setSubtitle(event.target.value)} onBlur={() => save('subtitle', subtitle)} onKeyDown={(event) => { if (event.key === 'Enter') save('subtitle', subtitle); }} aria-label="Line under the title" />
        </div>

        <span className={styles.formLabel} id="studio-title-length">Shows for</span>
        <div className={styles.segment} role="radiogroup" aria-labelledby="studio-title-length">
          {[2, 3, 4, 5, 6].map((value) => (
            <button key={value} type="button" role="radio" aria-checked={text.titleSeconds === value} disabled={busy} onClick={() => onEdit({ type: 'text', titleSeconds: value })}>{value} s</button>
          ))}
        </div>

        <span className={styles.formLabel}>Captions</span>
        <span className={styles.formInline}>
          <Switch checked={text.captions} disabled={busy} onChange={(on) => onEdit({ type: 'text', captions: on })} label="From the voiceover" className={styles.bareSwitch} />
          <span className={styles.muted}>{track.sound.voice ? `${String(lines.length)} ${lines.length === 1 ? 'line' : 'lines'}` : 'Add a voiceover in Sound'}</span>
        </span>

        <span className={`${styles.formLabel} ${styles.formLabelTop}`} id="studio-text-style">Style</span>
        <div className={styles.styleGrid} role="radiogroup" aria-labelledby="studio-text-style">
          {TEXT_STYLES.map((entry) => (
            <button key={entry.id} type="button" role="radio" aria-checked={text.style === entry.id} disabled={busy} className={styles.styleCard} onClick={() => onEdit({ type: 'text', style: entry.id })}>
              <span className={styles.styleFrame}>
                {still ? <img src={url(still)} alt="" /> : null}
                {design ? (
                  <TextCanvas
                    className={panel.styleCanvas}
                    zoom={2.6}
                    watch={`${entry.id}:${sample}`}
                    paint={(context, frame) => drawLayers(context, [titleLayer({ ...text, title: sample, subtitle: '', style: entry.id }, frame.width, frame.height, frame.measure, frame.sans)], frame.width)}
                  />
                ) : <span style={OVERLAY_FONTS[entry.id]}>{sample}</span>}
              </span>
              {entry.name}
            </button>
          ))}
        </div>
      </div>
    </PanelShell>
  );
}

const OVERLAY_FONTS: Record<TextStyle, React.CSSProperties> = {
  clean: { fontWeight: 700 },
  bold: { fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.01em' },
  storybook: { fontFamily: 'Georgia, serif', fontStyle: 'italic', fontWeight: 600 },
};

/** The opening title and a caption, drawn over the preview frame as the export burns them in. */
type OverlayProps = { text: TrackText; title?: boolean; caption?: string | null };

export function TextOverlay(props: OverlayProps) {
  return studioNext('design') ? <TextOverlayCanvas {...props} /> : <TextOverlayClassic {...props} />;
}

/** The same title and caption the export draws, from the same layout, scaled to the preview frame. */
function TextOverlayCanvas({ text, title = true, caption = null }: OverlayProps) {
  const showTitle = title && text.title !== '';
  if (!showTitle && !caption) return null;
  return (
    <TextCanvas
      className={panel.overlayCanvas}
      watch={JSON.stringify([text, showTitle, caption])}
      label={[showTitle ? text.title : '', caption ?? ''].filter(Boolean).join('. ')}
      paint={(context, frame) => drawLayers(context, [
        showTitle ? titleLayer(text, frame.width, frame.height, frame.measure, frame.sans) : null,
        caption ? captionLayer(text.style, caption, frame.width, frame.height, frame.measure, frame.sans) : null,
      ], frame.width)}
    />
  );
}

function TextOverlayClassic({ text, title = true, caption = null }: OverlayProps) {
  return (
    <>
      {title && text.title ? (
        <div className={styles.titleOverlay}>
          <p className={styles.titleBig} style={OVERLAY_FONTS[text.style]}>{text.title}</p>
          {text.subtitle ? <p className={styles.titleSmall} style={text.style === 'storybook' ? OVERLAY_FONTS.storybook : undefined}>{text.subtitle}</p> : null}
        </div>
      ) : null}
      {caption ? <div className={styles.captionOverlay}><span style={text.style === 'storybook' ? OVERLAY_FONTS.storybook : undefined}>{caption}</span></div> : null}
    </>
  );
}

const KIND_NAMES: Record<CastKind, string> = { character: 'Character', place: 'Place', prop: 'Prop' };

function shotsNaming(track: StudioTrack, member: TrackCastMember): number {
  return track.anchors.filter((anchor) => `${anchor.prompt} ${anchor.clip?.prompt ?? ''}`.toLowerCase().includes(member.handle)).length;
}

/** Characters and places the agent keeps the same in every shot, by sending their pictures with each request. */
export function CastPanel({ track, url, busy, selected, onEdit, onImport, send, onClose }: {
  track: StudioTrack;
  url: (file: string) => string;
  busy: boolean;
  /** The shot selected now, if it has a picture: its picture can start a new cast member. */
  selected: TrackAnchor | null;
  onEdit: Edit;
  /** Opens the file picker and adds the pictures to the project; resolves with their paths. */
  onImport: () => Promise<string[]>;
  /** Sends one message to the project chat, and says why it cannot right now. */
  send: StudioSend;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<{ refs: string[]; name: string; handle: string; kind: CastKind } | null>(null);
  const startFrom = (refs: string[]) => setDraft({ refs, name: '', handle: '', kind: 'character' });
  const handle = draft ? castHandle(draft.handle || draft.name.replace(/^the\s+/i, '').replace(/\s+/g, '-')) : null;
  const taken = handle !== null && track.cast.some((member) => member.handle === handle);
  const shot = selected?.image ? anchorName(track, selected.id) : null;
  return (
    <PanelShell title="Cast" sub="Looks the same in every shot" onClose={onClose}>
      <div className={styles.castGrid}>
        {track.cast.map((member) => {
          const count = shotsNaming(track, member);
          return (
            <div key={member.handle} className={styles.castCard}>
              <span className={styles.castPic}>
                {member.refs[0] ? <img src={url(member.refs[0])} alt={`${member.name}, cast picture`} /> : null}
                <span className={styles.castCount}>{member.refs.length} {member.refs.length === 1 ? 'picture' : 'pictures'}</span>
                <button type="button" className={styles.castRemove} aria-label={`Remove ${member.name} from the cast`} title="Remove from the cast" disabled={busy} onClick={() => onEdit({ type: 'cast-remove', handle: member.handle })}>
                  <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2} />
                </button>
              </span>
              <span className={styles.mixName}>
                <span title={member.name}>{member.name}</span>
                <span><span className={styles.handle}>{member.handle}</span>, {count > 0 ? `in ${String(count)} ${count === 1 ? 'shot' : 'shots'}` : KIND_NAMES[member.kind].toLowerCase()}</span>
              </span>
            </div>
          );
        })}
        {draft ? (
          <div className={`${styles.castCard} ${styles.castDraft}`}>
            <span className={styles.castPic}>
              {draft.refs[0] ? <img src={url(draft.refs[0])} alt="" /> : null}
              <span className={styles.castCount}>{draft.refs.length} {draft.refs.length === 1 ? 'picture' : 'pictures'}</span>
            </span>
            <div className={styles.fieldStack}>
              <input className={`${styles.input} ${styles.inputSmall}`} value={draft.name} placeholder="Name, like The ant" autoFocus onChange={(event) => setDraft({ ...draft, name: event.target.value })} aria-label="Cast name" />
              <span className={styles.formInline}>
                <input className={`${styles.input} ${styles.inputSmall} ${styles.handle}`} value={draft.handle} placeholder={handle ?? '@name'} onChange={(event) => setDraft({ ...draft, handle: event.target.value })} aria-label="Name in prompts" />
                <select className={styles.chipSelect} value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as CastKind })} aria-label="Kind">
                  {STUDIO_CAST_KINDS.map((kind) => <option key={kind} value={kind}>{KIND_NAMES[kind]}</option>)}
                </select>
              </span>
              <span className={styles.formInline}>
                <Button size="sm" variant="primary" disabled={!handle || taken || busy} onClick={() => { onEdit({ type: 'cast', member: { handle: handle!, name: draft.name.trim() || handle!.slice(1), kind: draft.kind, refs: draft.refs, note: '' } }); setDraft(null); }}>{taken ? `${handle ?? ''} is taken` : 'Save'}</Button>
                <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
              </span>
            </div>
          </div>
        ) : (
          <button type="button" className={styles.castAdd} disabled={busy} onClick={() => { void onImport().then((files) => { if (files.length > 0) startFrom(files); }); }}>
            <span className={styles.castAddIcon}><HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={1.8} /></span>
            <strong>Add to cast</strong>
            <span>Pick pictures</span>
          </button>
        )}
      </div>
      {shot && !draft ? (
        <div className={styles.hint}>
          <span>From {shot}:</span>
          <button type="button" className={styles.linkish} disabled={busy} onClick={() => startFrom([selected!.image!])}>use its picture</button>
          {studioNext('design') ? <span>or</span> : <span aria-hidden="true">·</span>}
          <button type="button" className={styles.linkish} disabled={busy || send.blocked !== null} onClick={() => send.send(`Please cut a clean reference picture of the main character from ${shot} and save it to the cast. It is free: crop it from the picture with ffmpeg, no new image.`)}>ask the agent to cut one out</button>
          {send.reason ? <span className={styles.fine}>{send.reason}</span> : null}
        </div>
      ) : null}
      <div className={styles.hint}>
        <HugeiconsIcon icon={AiMagicIcon} size={14} strokeWidth={1.8} />
        <span>Type <span className={styles.handle}>{track.cast[0]?.handle ?? '@ant'}</span> in any prompt to bring it in.</span>
      </div>
    </PanelShell>
  );
}
