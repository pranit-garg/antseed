import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Add01Icon, MusicNote01Icon, SubtitleIcon, TextFontIcon, Video01Icon, VoiceIcon, VolumeHighIcon } from '@hugeicons/core-free-icons';
import { clipName, clipPlaySeconds, clipState, shotTitle, voiceCaptionLines, type ClipEnd, type StudioTrack, type TrackAnchor, type TrackClip } from '../../../../../shared/studio-track.js';
import { pendingPriceForClip, usePendingQuote } from './pendingQuote';
import { clipMenuItems, rulerTicks, snapTrim, tagState, tagTitle, type StudioMenuItem } from './storyboard';
import type { TrackSelection } from '../../../../modules/studio/track-view';
import { CLIP_MODELS } from './catalog';
import { DEMO_CLIP_SOUND, DEMO_MUSIC, DEMO_TEXT, DEMO_VOICE, type LaneItem } from './demo';
import { studioDemo, studioNext } from './flags';
import { formatClock, formatSeconds, formatUsd } from './format';
import { rulerSeconds, stepSeek, useSharedPlayback } from './usePlayback';
import playerStyles from './player.module.scss';
import styles from './next.module.scss';

type Props = {
  track: StudioTrack;
  selection: TrackSelection | null;
  url: (file: string) => string;
  /** Where the playhead is, in seconds of the film. */
  at: number | null;
  onSelect: (selection: TrackSelection) => void;
  making?: Set<string>;
  /** Opens the panel where an empty lane gets its first item. */
  onOpen?: (panel: 'sound' | 'text') => void;
  /** Design: an edit is being saved. */
  busy?: boolean;
  /** Design: why a clip cannot be ended early here, or null. */
  trimBlocker?: string | null;
  /** Design: the selected clip's right edge was dragged to this end, in seconds. */
  onTrim?: (anchor: string, end: number) => void;
  onResetTrim?: (anchor: string) => void;
  onThen?: (anchor: string, then: ClipEnd) => void;
  onUpdate?: ((anchors: string[]) => void) | null;
};

/** Opens a menu on right-click, the menu key or Shift+F10. */
export function menuHandlers(open: (at: { x: number; y: number }) => void) {
  return {
    onContextMenu: (event: ReactMouseEvent<HTMLElement>) => {
      event.preventDefault();
      open({ x: event.clientX, y: event.clientY });
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault();
      const box = event.currentTarget.getBoundingClientRect();
      open({ x: box.left, y: box.bottom + 4 });
    },
  };
}

/** A small menu at a point, with a word on every item. Closes on a pick, a click outside or Escape. */
export function StudioMenu({ label, at, items, onClose }: { label: string; at: { x: number; y: number }; items: StudioMenuItem[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const down = (event: PointerEvent) => { if (event.target instanceof Node && !box.current?.contains(event.target)) close.current(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close.current(); };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key);
    };
  }, []);
  const left = Math.max(8, Math.min(at.x, window.innerWidth - 248));
  const top = Math.max(8, Math.min(at.y, window.innerHeight - items.length * 34 - 16));
  return (
    <div
      ref={box}
      className={styles.menu}
      role="menu"
      aria-label={label}
      style={{ left, top }}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        if (buttons.length === 0) return;
        const now = buttons.findIndex((button) => button === document.activeElement);
        buttons[(now + (event.key === 'ArrowDown' ? 1 : buttons.length - 1) + buttons.length) % buttons.length]?.focus();
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          className={item.danger ? `${styles.menuItem} ${styles.menuDanger}` : styles.menuItem}
          role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
          aria-checked={item.checked}
          disabled={item.disabled}
          onClick={() => { onClose(); item.onSelect(); }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The film on a time ruler: picture on top, then clip sound, music, voice and text, each on its own lane, so
 * what plays when is visible at a glance. Clips keep their real lengths; a clip not made yet shows at its
 * planned length over the picture it starts from.
 */
export function Timeline(props: Props) {
  return studioNext('design') ? <DesignTimeline {...props} /> : <ClassicTimeline {...props} />;
}

function ClassicTimeline({ track, selection, url, at, onSelect, making, onOpen }: Props) {
  const sharedPlayback = useSharedPlayback();
  const spans: Array<{ anchor: string; start: number; seconds: number; index: number }> = [];
  let total = 0;
  track.anchors.forEach((anchor, index) => {
    if (!anchor.clip || index === track.anchors.length - 1) return;
    const seconds = anchor.clip.use ? clipPlaySeconds(anchor.clip) : anchor.clip.plannedSeconds;
    spans.push({ anchor: anchor.id, start: total, seconds, index });
    total += seconds;
  });
  const length = Math.max(total, 1);
  const pct = (seconds: number) => `${String((seconds / length) * 100)}%`;
  const ticks: number[] = [];
  for (let t = 0; t <= length; t += 5) ticks.push(t);
  const design = studioNext('design');
  // New design: the playhead is the preview's own clock, and the ruler seeks it.
  const live = design ? sharedPlayback : null;
  const head = live ? live.at : at;
  const ruler = live ? {
    role: 'slider',
    tabIndex: 0,
    'aria-label': 'Film time',
    'aria-valuemin': 0,
    'aria-valuemax': Math.floor(live.total),
    'aria-valuenow': Math.floor(live.at),
    'aria-valuetext': `${formatClock(live.at)} of ${formatClock(live.total)}`,
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      const box = event.currentTarget.getBoundingClientRect();
      event.currentTarget.setPointerCapture(event.pointerId);
      live.seek(rulerSeconds(event.clientX, box.left, box.width, length));
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.buttons !== 1) return;
      const box = event.currentTarget.getBoundingClientRect();
      live.seek(rulerSeconds(event.clientX, box.left, box.width, length));
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const next = stepSeek(live.at, event.key, live.total);
      if (next === null) return;
      event.preventDefault();
      live.seek(next);
    },
  } : { 'aria-hidden': true };
  const sound = studioNext('sound');
  const text = studioNext('text');
  // The design's sample lanes only on the demo screen; a real film shows what it has.
  const demoLanes = studioDemo().has('lanes');
  const lanes = demoLanes ? { clip: DEMO_CLIP_SOUND, music: DEMO_MUSIC, voice: DEMO_VOICE, text: DEMO_TEXT } : realLanes(track, spans, total);

  return (
    <section className={styles.timeline} aria-label="Timeline">
      <div className={styles.tlBody}>
        <span />
        <div className={live ? `${styles.tlRuler} ${playerStyles.ruler}` : styles.tlRuler} {...ruler}>
          {ticks.map((t) => (
            // The last marks sit at the right edge: their label runs left of the line, inside the timeline.
            <span key={t} className={t / length > 0.9 && t > 0 ? styles.tlTickEnd : undefined} style={{ left: pct(t) }}>{`${String(Math.floor(t / 60))}:${String(t % 60).padStart(2, '0')}`}</span>
          ))}
        </div>

        <Label icon={Video01Icon}>Picture</Label>
        <div className={`${styles.tlLane} ${styles.tlLaneVideo}`}>
          {spans.map((span) => {
            const anchor = track.anchors[span.index]!;
            const clip = anchor.clip!;
            const made = clip.use !== null;
            const selected = selection?.anchor === anchor.id && selection.clip;
            const cut = clip.then === 'cut';
            const state = making?.has(anchor.id) ? ', being made' : made ? '' : design ? ', not made' : ', not made yet';
            const about = `Clip ${String(span.index + 1)}→${String(span.index + 2)}, ${design ? formatSeconds(span.seconds) : `${String(span.seconds)} s`}${state}`;
            return (
              <button
                key={anchor.id}
                type="button"
                className={`${styles.tlBlock} ${made ? styles.tlClipMade : styles.tlClip} ${selected ? styles.tlClipSelected : ''}`}
                style={{ left: `calc(${pct(span.start)} + 1px)`, width: `calc(${pct(span.seconds)} - ${cut ? '4px' : '2px'})`, padding: 0, cursor: 'pointer', font: 'inherit' }}
                aria-label={about}
                title={about}
                aria-pressed={selected}
                onClick={() => onSelect({ anchor: anchor.id, clip: true })}
              >
                {anchor.image ? (
                  made && clip.use
                    ? <video src={`${url(clip.use)}#t=2`} muted preload="metadata" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                    : <img src={url(anchor.image)} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.38 }} />
                ) : null}
                {/* Just the clip's number: an empty clip shows faded with a dashed edge, one being made pulses. */}
                <span className={styles.tlClipTag}>
                  {span.index + 1}→{span.index + 2}
                  {making?.has(anchor.id) ? <span className={styles.tlMakingDot} aria-label="being made" /> : null}
                </span>
              </button>
            );
          })}
        </div>

        <Label icon={VolumeHighIcon}>Clip sound</Label>
        <Lane items={sound ? lanes.clip : []} pct={pct} tone={styles.tlSound} empty={track.sound.clipSound ? 'No clip with sound yet' : 'Clip sound is off'} wave />

        <Label icon={MusicNote01Icon}>Music</Label>
        <Lane items={sound ? lanes.music : []} pct={pct} tone={styles.tlMusic} add={sound && onOpen ? { label: 'Music', open: () => onOpen('sound') } : undefined} empty="No music" wave />

        <Label icon={VoiceIcon}>Voice</Label>
        <Lane items={sound ? lanes.voice : []} pct={pct} tone={styles.tlVoice} icon={VoiceIcon} add={sound && onOpen ? { label: 'Voiceover', open: () => onOpen('sound') } : undefined} empty="No voiceover" />

        <Label icon={SubtitleIcon}>Text</Label>
        <Lane items={text ? lanes.text : []} pct={pct} tone={styles.tlText} icon={TextFontIcon} add={text && onOpen ? { label: 'Title', open: () => onOpen('text') } : undefined} empty="No title or captions" />
        {head !== null ? <span className={styles.playhead} style={{ top: design ? 20 : 18, left: `calc(32px + (100% - 32px) * ${String(Math.min(1, head / length))})` }} /> : null}
      </div>
    </section>
  );
}

/** What the film has on each lane, in seconds of the timeline above (made clips at their length, empty ones as planned). */
function realLanes(track: StudioTrack, spans: Array<{ anchor: string; start: number; seconds: number; index: number }>, total: number): { clip: LaneItem[]; music: LaneItem[]; voice: LaneItem[]; text: LaneItem[] } {
  const models = new Map<string, string>();
  for (const entry of track.delivered) {
    const delivery = entry.delivery as { file?: string; model?: string };
    if (delivery.file && delivery.model) models.set(delivery.file, delivery.model);
  }
  const clip: LaneItem[] = track.sound.clipSound ? spans.flatMap((span) => {
    const use = track.anchors[span.index]!.clip!.use;
    if (!use) return [];
    const model = models.get(use);
    const known = model ? CLIP_MODELS.find((entry) => entry.id === model || model.endsWith(entry.id) || entry.name === model) : null;
    if (known && !known.sound) return [];
    return [{ id: `s-${span.anchor}`, start: span.start, end: span.start + span.seconds, label: `Clip ${String(span.index + 1)}→${String(span.index + 2)}`, detail: `${String(Math.round(track.sound.clipVolume * 100))}%` }];
  }) : [];
  const music: LaneItem[] = track.sound.music ? [{
    id: 'music',
    start: 0,
    end: total,
    label: track.labels[track.sound.music] ?? track.sound.music.split('/').pop() ?? 'Music',
    detail: `${String(Math.round(track.sound.musicVolume * 100))}%${track.sound.musicFade ? ', fades out at the end' : ''}`,
  }] : [];
  const captions = voiceCaptionLines(track);
  const voice: LaneItem[] = captions.map((line, index) => ({ id: `v${String(index)}`, start: line.start, end: Math.min(line.end, total), label: line.text }));
  // The title sits on the top half of the lane and the captions on the bottom half: on screen they show together.
  const both = Boolean(track.text.title) && track.text.captions && captions.length > 0;
  const text: LaneItem[] = [
    ...(track.text.title ? [{ id: 'title', start: 0, end: Math.min(track.text.titleSeconds, total), label: `Title: ${track.text.title}`, detail: track.text.subtitle || undefined, ...(both ? { row: 'top' as const } : {}) }] : []),
    ...(track.text.captions ? captions.map((line, index) => ({ id: `c${String(index)}`, start: line.start, end: Math.min(line.end, total), label: line.text, detail: 'Caption', ...(both ? { row: 'bottom' as const } : {}) })) : []),
  ];
  return { clip, music, voice, text: text.filter((item) => item.start < total) };
}

/** A lane's head: its icon, with the name as the tooltip and for screen readers. */
function Label({ icon, children }: { icon: typeof Video01Icon; children: string }) {
  const design = studioNext('design');
  return <span className={styles.tlLabel} title={children} aria-label={children} role="img"><HugeiconsIcon icon={icon} size={design ? 16 : 15} strokeWidth={design ? 1.5 : 1.8} /></span>;
}

function Lane({ items, pct, tone, empty, add, icon, wave = false }: { items: LaneItem[]; pct: (seconds: number) => string; tone: string; empty: string; add?: { label: string; open: () => void }; icon?: typeof Add01Icon; wave?: boolean }) {
  const design = studioNext('design');
  return (
    <div className={`${styles.tlLane} ${items.length === 0 && add ? styles.tlLaneOpen : ''}`} style={items.some((item) => item.row) ? { height: 42 } : undefined}>
      {items.length === 0 ? (add
        ? <button type="button" className={styles.tlAdd} onClick={add.open}><HugeiconsIcon icon={Add01Icon} size={design ? 16 : 12} strokeWidth={design ? 1.5 : 2} />{add.label}</button>
        : <span className={styles.tlEmpty}>{empty}</span>) : null}
      {items.map((item) => {
        const tip = item.detail ? `${item.label}, ${item.detail}` : item.label;
        const style = { left: pct(item.start), width: `calc(${pct(item.end - item.start)} - 2px)`, ...(item.row ? { top: item.row === 'top' ? 0 : '52%', bottom: item.row === 'top' ? '52%' : 0, fontSize: design ? 12 : 10.5 } : {}) };
        const inner = (
          <>
            {/* A block too short for its words shows the lane's icon instead. */}
            {icon ? <span className={styles.tlBlockIcon} aria-hidden="true"><HugeiconsIcon icon={icon} size={design ? 16 : 13} strokeWidth={design ? 1.5 : 1.9} /></span> : null}
            <span className={styles.tlBlockLabel} style={{ flex: wave ? 'none' : '1 1 auto', maxWidth: wave ? '45%' : undefined }}>{item.label}</span>
            {wave ? <Wave seed={item.id} /> : null}
          </>
        );
        // In a test build a block opens its panel, like the "+" button of an empty lane.
        return add
          ? <button key={item.id} type="button" className={`${styles.tlBlock} ${styles.tlBlockButton} ${tone}`} style={style} title={tip} aria-label={tip} onClick={add.open}>{inner}</button>
          : <span key={item.id} className={`${styles.tlBlock} ${tone}`} style={style} title={tip}>{inner}</span>;
      })}
    </div>
  );
}

// ---------- design (card v01): word labels, quiet lanes, shots over the clips, trim on the clip ----------

const LABEL_WIDTH = 68;
/** Room after the last clip for the last shot's thumbnail. */
const TAIL_WIDTH = 48;
/** A long film scrolls sideways rather than squeeze under this zoom. */
const MIN_PX_PER_SECOND = 12;

type DesignSpan = { anchor: TrackAnchor; clip: TrackClip; start: number; seconds: number; index: number };
type MenuState = { label: string; at: { x: number; y: number }; items: StudioMenuItem[] };

function DesignTimeline({ track, selection, url, at, onSelect, making, onOpen, busy = false, trimBlocker = null, onTrim, onResetTrim, onThen, onUpdate }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<{ anchor: string; x: number; from: number; seconds: number } | null>(null);
  const quote = usePendingQuote();
  // The playhead is the preview's own clock, and the ruler seeks it (c13).
  const live = useSharedPlayback();
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    setWidth(element.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const spans: DesignSpan[] = [];
  const starts: number[] = [];
  let total = 0;
  track.anchors.forEach((anchor, index) => {
    starts.push(total);
    if (!anchor.clip || index === track.anchors.length - 1) return;
    const seconds = anchor.clip.use ? clipPlaySeconds(anchor.clip) : anchor.clip.plannedSeconds;
    spans.push({ anchor, clip: anchor.clip, start: total, seconds, index });
    total += seconds;
  });
  const length = Math.max(total, 1);
  const pps = Math.max(MIN_PX_PER_SECOND, ((width || 548) - LABEL_WIDTH - TAIL_WIDTH) / length);
  const x = (seconds: number) => Math.round(seconds * pps);
  const sound = studioNext('sound');
  const text = studioNext('text');
  const demoLanes = studioDemo().has('lanes');
  const real = realLanes(track, spans.map((span) => ({ anchor: span.anchor.id, start: span.start, seconds: span.seconds, index: span.index })), total);
  const lanes = demoLanes
    ? { clip: DEMO_CLIP_SOUND, music: DEMO_MUSIC, voice: DEMO_VOICE, text: DEMO_TEXT }
    : { ...real, text: real.text.map((item) => (item.id === 'title' && track.text.title ? { ...item, label: track.text.title } : item)) };
  const blocked = busy || trimBlocker !== null;
  const commit = (anchorId: string, from: number, seconds: number, end: number | null, full: number) => {
    if (seconds === from) return;
    if (seconds >= full) {
      if (end !== null) onResetTrim?.(anchorId);
      return;
    }
    onTrim?.(anchorId, seconds);
  };

  return (
    <section className={styles.txPanel} aria-label="Timeline">
      <div ref={box} className={styles.txScroll}>
        <div className={styles.txRows} style={{ width: LABEL_WIDTH + x(length) + TAIL_WIDTH }}>
          <div className={`${styles.txLane} ${styles.txRuler}`}>
            <span className={styles.txLab} aria-hidden="true" />
            <div
              className={`${styles.txTrack} ${playerStyles.ruler}`}
              {...(live ? {
                role: 'slider',
                tabIndex: 0,
                'aria-label': 'Film time',
                'aria-valuemin': 0,
                'aria-valuemax': Math.floor(live.total),
                'aria-valuenow': Math.floor(live.at),
                'aria-valuetext': `${formatClock(live.at)} of ${formatClock(live.total)}`,
                onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
                  const left = event.currentTarget.getBoundingClientRect().left;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  live.seek(Math.max(0, Math.min(length, (event.clientX - left) / pps)));
                },
                onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
                  if (event.buttons !== 1) return;
                  const left = event.currentTarget.getBoundingClientRect().left;
                  live.seek(Math.max(0, Math.min(length, (event.clientX - left) / pps)));
                },
                onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
                  const next = stepSeek(live.at, event.key, live.total);
                  if (next === null) return;
                  event.preventDefault();
                  live.seek(next);
                },
              } : { 'aria-hidden': true })}
            >
              {rulerTicks(length, pps).map((t) => <span key={t} className={styles.txTick} style={{ left: x(t) }}>{formatClock(t)}</span>)}
            </div>
          </div>

          <div className={styles.txLane}>
            <span className={styles.txLab}>Shots</span>
            <div className={styles.txTrack}>
              {track.anchors.map((anchor, index) => {
                const name = `Shot ${shotTitle(track, anchor.id)}`;
                return (
                  <button
                    key={anchor.id}
                    type="button"
                    className={anchor.image ? styles.txShot : `${styles.txShot} ${styles.txShotOpen}`}
                    style={{ left: x(starts[index] ?? total) }}
                    aria-pressed={selection?.anchor === anchor.id && !selection.clip}
                    aria-label={name}
                    title={name}
                    onClick={() => onSelect({ anchor: anchor.id, clip: false })}
                  >
                    {anchor.image ? <img src={url(anchor.image)} alt="" loading="lazy" decoding="async" draggable={false} /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`${styles.txLane} ${styles.txClips}`}>
            <span className={styles.txLab}>Clips</span>
            <div className={styles.txTrack}>
              {spans.map((span) => {
                const { anchor, clip } = span;
                const made = clip.use !== null;
                const isMaking = making?.has(anchor.id) ?? false;
                const selected = selection?.anchor === anchor.id && selection.clip;
                const price = pendingPriceForClip(quote, span.index + 1);
                const full = clip.versions.find((version) => version.file === clip.use)?.seconds ?? span.seconds;
                const dragging = drag !== null && drag.anchor === anchor.id ? drag : null;
                const seconds = dragging ? dragging.seconds : span.seconds;
                const blockWidth = Math.max(6, x(seconds) - 4);
                const name = clipName(track, anchor.id);
                const about = tagTitle({ name, state: tagState(made, isMaking), seconds, then: clip.then, stale: clipState(track, span.index) === 'stale' }, price);
                return (
                  <div key={anchor.id} className={styles.txClipBox} style={{ left: x(span.start), width: blockWidth }}>
                    <button
                      type="button"
                      className={made ? styles.txClip : `${styles.txClip} ${styles.txTodo}`}
                      aria-pressed={selected}
                      aria-label={about}
                      title={about}
                      onClick={() => onSelect({ anchor: anchor.id, clip: true })}
                      {...menuHandlers((point) => {
                        const items = clipMenuItems(track, span.index, { busy, onThen, onUpdate });
                        if (items.length > 0) setMenu({ label: name, at: point, items });
                      })}
                    >
                      {/* The start shot's picture stands for the clip: only the stage plays video. */}
                      {anchor.image
                        ? <img src={url(anchor.image)} alt="" loading="lazy" decoding="async" draggable={false} />
                        : clip.use ? <LazyVideo src={url(clip.use)} /> : null}
                      <span className={styles.txTag}>
                        {span.index + 1}→{span.index + 2}
                        {isMaking ? <span className={styles.txDots} aria-hidden="true"><i /><i /><i /></span> : null}
                      </span>
                      {price !== null && blockWidth >= 52 ? <span className={`${styles.txTag} ${styles.txPrice}`}>{formatUsd(price)}</span> : null}
                    </button>
                    {selected && made && onTrim ? (
                      <span
                        className={styles.txGrip}
                        role="slider"
                        tabIndex={0}
                        aria-label={`End of ${name}`}
                        aria-valuemin={0.1}
                        aria-valuemax={full}
                        aria-valuenow={seconds}
                        aria-valuetext={formatSeconds(seconds)}
                        aria-disabled={blocked}
                        title={trimBlocker ?? 'Drag to end the clip sooner. Double-click for the full length.'}
                        onPointerDown={blocked ? undefined : (event) => {
                          event.preventDefault();
                          event.currentTarget.setPointerCapture(event.pointerId);
                          setDrag({ anchor: anchor.id, x: event.clientX, from: span.seconds, seconds: span.seconds });
                        }}
                        onPointerMove={(event) => { if (dragging) setDrag({ ...dragging, seconds: snapTrim(dragging.from + (event.clientX - dragging.x) / pps, full) }); }}
                        onPointerUp={() => {
                          if (!dragging) return;
                          setDrag(null);
                          commit(anchor.id, dragging.from, dragging.seconds, clip.end, full);
                        }}
                        onPointerCancel={() => setDrag(null)}
                        onDoubleClick={() => { if (!blocked && clip.end !== null) onResetTrim?.(anchor.id); }}
                        onKeyDown={(event) => {
                          if (blocked) return;
                          const step = event.key === 'ArrowRight' ? 0.1 : event.key === 'ArrowLeft' ? -0.1 : 0;
                          if (!step) return;
                          event.preventDefault();
                          commit(anchor.id, span.seconds, snapTrim(span.seconds + step, full), clip.end, full);
                        }}
                      >
                        {dragging ? <span className={styles.txTip}>{formatSeconds(dragging.seconds)}</span> : null}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          <DesignLane label="Clip sound" items={sound ? lanes.clip.map((item) => ({ ...item, label: `Sound of ${item.label.replace(/^Clip /, 'clip ')}` })) : []} x={x} wave words={false} />
          <DesignLane label="Music" items={sound ? lanes.music : []} x={x} wave add={sound && onOpen ? { label: 'Add music', open: () => onOpen('sound') } : undefined} />
          <DesignLane label="Voice" items={sound ? lanes.voice : []} x={x} add={sound && onOpen ? { label: 'Add voiceover', open: () => onOpen('sound') } : undefined} />
          <DesignLane label="Titles" items={text ? lanes.text : []} x={x} add={text && onOpen ? { label: 'Add a title', open: () => onOpen('text') } : undefined} />
          {live || at !== null ? <span className={styles.txHead} style={{ left: LABEL_WIDTH + x(Math.min(length, live ? live.at : at ?? 0)) }} /> : null}
        </div>
      </div>
      {menu ? <StudioMenu label={menu.label} at={menu.at} items={menu.items} onClose={() => setMenu(null)} /> : null}
    </section>
  );
}

/** One quiet lane: a word label, a thin line above, items that show their words (under 40 px wide, only in the tooltip). */
function DesignLane({ label, items, x, add, wave = false, words = true }: { label: string; items: LaneItem[]; x: (seconds: number) => number; add?: { label: string; open: () => void }; wave?: boolean; words?: boolean }) {
  const rows = items.some((item) => item.row);
  return (
    <div className={`${styles.txLane} ${styles.txLine}`} style={rows ? { height: 52 } : undefined}>
      <span className={styles.txLab}>{label}</span>
      <div className={styles.txTrack}>
        {items.length === 0 && add ? <button type="button" className={styles.txAdd} onClick={add.open}>{add.label}</button> : null}
        {items.map((item) => {
          const itemWidth = Math.max(4, x(item.end - item.start) - 4);
          const tip = item.detail ? `${item.label}, ${item.detail}` : item.label;
          const style = { left: x(item.start), width: itemWidth, top: item.row === 'bottom' ? 28 : 0 };
          const inner = (
            <>
              {words && itemWidth >= 40 ? <span className={wave ? styles.txFix : styles.txWords}>{item.label}</span> : null}
              {wave ? <Wave seed={item.id} /> : null}
            </>
          );
          return add
            ? <button key={item.id} type="button" className={`${styles.txItem} ${styles.txItemButton}`} style={style} title={tip} aria-label={tip} onClick={add.open}>{inner}</button>
            : <span key={item.id} className={styles.txItem} style={style} title={tip}>{inner}</span>;
        })}
      </div>
    </div>
  );
}

/** A clip's own frame, for a clip whose start shot has no picture: the player is mounted only once it scrolls into view. */
function LazyVideo({ src }: { src: string }) {
  const holder = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = holder.current;
    if (!element || seen) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setSeen(true); });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);
  return <span ref={holder} className={styles.txFrame}>{seen ? <video src={`${src}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" /> : null}</span>;
}

/** A drawn waveform: the design's stand-in for the file's real peaks. */
function Wave({ seed }: { seed: string }) {
  let value = [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 7);
  const bars = Array.from({ length: 90 }, (_, index) => {
    value = (value * 9301 + 49297) % 233280;
    const r = value / 233280;
    const envelope = 0.45 + 0.55 * Math.sin((index / 90) * Math.PI);
    return Math.max(0.12, r * envelope);
  });
  return (
    <svg className={styles.wave} viewBox="0 0 180 14" preserveAspectRatio="none" aria-hidden="true">
      {bars.map((h, index) => <rect key={index} x={index * 2} y={7 - h * 7} width="1.2" height={h * 14} fill="currentColor" />)}
    </svg>
  );
}
