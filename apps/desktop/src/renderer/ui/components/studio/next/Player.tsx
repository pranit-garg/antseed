import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { FullScreenIcon, PauseIcon, PlayIcon, RepeatIcon, VolumeHighIcon, VolumeOffIcon } from '@hugeicons/core-free-icons';
import type { FilmSpan } from '../../../../../shared/studio-track.js';
import { filmTimeLabel, playFailed, spanAt, type Playback } from './usePlayback';
import playerStyles from './player.module.scss';
import { captionAt, clipName, anchorName, filmSpans, voiceCaptionLines, type StudioTrack } from '../../../../../shared/studio-track.js';
import { studioNext } from './flags';
import { formatSeconds } from './format';
import { TextOverlay } from './Panels';
import styles from './next.module.scss';
import editorStyles from '../TrackEditor.module.scss';

/**
 * The whole film as the export makes it: every made clip, and each empty clip as its shot's picture for its
 * planned length, with the clips' own sound, the music and the voiceover, and the title and captions on top.
 * One clock drives it all, so the sound and the words stay where the export puts them. Two video players take
 * turns, the next clip loaded under the one playing, so a cut swaps in the same frame.
 */
export function FilmPreview({ track, frame, url, onDone, onFail }: {
  track: StudioTrack;
  frame: CSSProperties;
  url: (file: string) => string;
  onDone: () => void;
  onFail: (anchor: string) => void;
}) {
  const spans = useMemo(() => filmSpans(track, { stills: true }), [track]);
  const total = spans.reduce((sum, span) => sum + span.seconds, 0);
  const lines = useMemo(() => voiceCaptionLines(track), [track]);
  const [at, setAt] = useState(0);
  const players = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)] as const;
  const music = useRef<HTMLAudioElement>(null);
  const voice = useRef<HTMLAudioElement>(null);
  const started = useRef(0);
  const current = spans.findIndex((span) => at >= span.start && at < span.start + span.seconds);
  const index = current < 0 ? spans.length - 1 : current;
  const span = spans[index];
  // Clip spans alternate between the two players by their order among clips, so the next one is always loaded in the other.
  const clipOrder = spans.filter((entry) => entry.kind === 'clip');
  const slotOf = (spanIndex: number) => clipOrder.indexOf(spans[spanIndex]!) % 2;
  const nextClip = spans.slice(index + 1).find((entry) => entry.kind === 'clip');
  const loaded: [string | null, string | null] = [null, null];
  if (span?.kind === 'clip') loaded[slotOf(index)] = track.anchors[span.index]!.clip!.use;
  if (nextClip) {
    const slot = clipOrder.indexOf(nextClip) % 2;
    if (loaded[slot] === null) loaded[slot] = track.anchors[nextClip.index]!.clip!.use;
  }
  const sound = studioNext('sound');
  const design = studioNext('design');

  // The clock.
  useEffect(() => {
    started.current = performance.now();
    let frameId = requestAnimationFrame(function tick() {
      const now = (performance.now() - started.current) / 1000;
      if (now >= total) {
        onDone();
        return;
      }
      setAt(now);
      frameId = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frameId);
  }, [total]); // eslint-disable-line react-hooks/exhaustive-deps

  // The span playing: its clip starts from its first frame, with its sound if the film keeps clip sound.
  useEffect(() => {
    if (!span) return;
    players.forEach((ref, slot) => {
      const player = ref.current;
      if (!player) return;
      const active = span.kind === 'clip' && slotOf(index) === slot;
      if (active) {
        player.currentTime = Math.max(0, at - span.start);
        player.muted = !(sound && track.sound.clipSound);
        player.volume = track.sound.clipVolume;
        void player.play().catch(() => onFail(span.anchor));
      } else {
        player.pause();
        player.muted = true;
      }
    });
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps

  // Music and voice: started once, at the film time they belong to.
  useEffect(() => {
    if (!sound) return undefined;
    const tracks: Array<[HTMLAudioElement | null, number, number]> = [
      [music.current, 0, track.sound.musicVolume],
      [voice.current, track.sound.voice?.start ?? 0, track.sound.voiceVolume],
    ];
    const timers = tracks.map(([element, start, level]) => {
      if (!element) return 0;
      element.volume = Math.min(1, level);
      element.currentTime = 0;
      return window.setTimeout(() => { void element.play().catch(() => undefined); }, Math.max(0, start * 1000));
    });
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      music.current?.pause();
      voice.current?.pause();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The music fades over the last 2.5 s, as in the export.
  useEffect(() => {
    if (!sound || !music.current || !track.sound.musicFade) return;
    const left = total - at;
    music.current.volume = Math.max(0, Math.min(1, track.sound.musicVolume * (left < 2.5 ? left / 2.5 : 1)));
  }, [Math.floor(at * 4)]); // eslint-disable-line react-hooks/exhaustive-deps

  const anchor = span ? track.anchors[span.index] : null;
  const showTitle = studioNext('text') && at < track.text.titleSeconds;
  const caption = studioNext('text') && track.text.captions ? captionAt(lines, at) : null;
  return (
    <figure className={editorStyles.stage}>
      <div className={`${editorStyles.preview} ${editorStyles.film} ${styles.playerStage}`} style={frame}>
        {span?.kind === 'still' && anchor?.image ? <img className={editorStyles.media} src={url(anchor.image)} alt="" /> : null}
        {([0, 1] as const).map((slot) => (
          <video
            key={slot}
            ref={players[slot]}
            className={styles.playerMedia}
            data-on={span?.kind === 'clip' && slotOf(index) === slot}
            src={loaded[slot] ? url(loaded[slot]!) : undefined}
            preload="auto"
            muted
            playsInline
            aria-hidden={!(span?.kind === 'clip' && slotOf(index) === slot)}
            onError={() => { if (span?.kind === 'clip' && slotOf(index) === slot) onFail(span.anchor); }}
          />
        ))}
        {studioNext('text') ? <TextOverlay text={track.text} title={showTitle} caption={caption} /> : null}
        {sound && track.sound.music ? <audio ref={music} src={url(track.sound.music)} preload="auto" /> : null}
        {sound && track.sound.voice ? <audio ref={voice} src={url(track.sound.voice.file)} preload="auto" /> : null}
      </div>
      <figcaption className={editorStyles.captionRow}>
        {design ? <span className={editorStyles.captionTime}>{formatClock(at)} of {formatClock(total)}</span> : null}
        <span className={editorStyles.caption}>
          {design
            ? (anchor ? (span?.kind === 'still' ? `${clipName(track, anchor.id)} is not made, so ${anchorName(track, anchor.id)}'s picture shows for ${formatSeconds(span.seconds)}` : clipName(track, anchor.id)) : '')
            : <>{anchor ? (span?.kind === 'still' ? `${clipName(track, anchor.id)} is empty: ${anchorName(track, anchor.id)}'s picture for ${String(span.seconds)} s` : clipName(track, anchor.id)) : ''}{anchor ? ', ' : ''}{formatClock(at)} of {formatClock(total)}</>}
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * The film at the playhead, playing or paused (new design): the made clip's frame, or the shot's picture for a
 * clip not made yet, with the title and captions on top. The playback hook owns the clock; this follows it, and
 * lends it the playing clip's own time so picture and sound stay together.
 */
export function FilmStage({ track, frame, url, playback, soundOff, box, onFail }: {
  track: StudioTrack;
  frame: CSSProperties;
  url: (file: string) => string;
  playback: Playback;
  soundOff: boolean;
  box: RefObject<HTMLDivElement | null>;
  onFail: (anchor: string) => void;
}) {
  const { spans, at, playing, waiting, seeks, total } = playback;
  const lines = useMemo(() => voiceCaptionLines(track), [track]);
  const first = useRef<HTMLVideoElement>(null);
  const second = useRef<HTMLVideoElement>(null);
  const players = [first, second] as const;
  const music = useRef<HTMLAudioElement>(null);
  const voice = useRef<HTMLAudioElement>(null);
  const applied = useRef<{ anchor: string; seeks: number; slot: number } | null>(null);
  const sound = studioNext('sound');
  const words = studioNext('text');
  const index = spanAt(spans, at);
  const span = index >= 0 ? spans[index] : undefined;
  // Clips take turns in the two players, so the next one is loaded under the one on screen.
  const clips = spans.filter((entry) => entry.kind === 'clip');
  const slotOf = (entry: FilmSpan) => clips.indexOf(entry) % 2;
  const fileOf = (entry: FilmSpan) => track.anchors[entry.index]?.clip?.use ?? null;
  const active = span?.kind === 'clip' ? slotOf(span) : -1;
  const loaded: Array<string | null> = [null, null];
  if (span && active >= 0) loaded[active] = fileOf(span);
  const nextClip = spans.slice(index + 1).find((entry) => entry.kind === 'clip');
  if (nextClip && (loaded[slotOf(nextClip)] ?? null) === null) loaded[slotOf(nextClip)] = fileOf(nextClip);
  const clipMuted = soundOff || !(sound && track.sound.clipSound);

  // The clock reads the playing clip here. It gets nothing until this stage has moved the player to the clock's span and seek.
  useEffect(() => {
    const clock = playback.clip;
    clock.current = (anchor, count) => {
      const mark = applied.current;
      if (!mark || mark.anchor !== anchor || mark.seeks !== count) return null;
      const player = [first, second][mark.slot]?.current;
      if (!player) return null;
      if (player.ended) return Infinity;
      if (player.seeking || player.readyState < 3) return null;
      return player.currentTime;
    };
    return () => { clock.current = null; };
  }, [playback.clip]);

  // The clip on screen sits at the playhead, playing or paused; the other player waits, silent.
  useEffect(() => {
    players.forEach((ref, slot) => {
      const player = ref.current;
      if (!player) return;
      if (span && slot === active) {
        player.currentTime = Math.max(0, at - span.start);
        player.muted = clipMuted;
        player.volume = track.sound.clipVolume;
        if (playing) {
          void player.play().catch((error: unknown) => {
            if (!playFailed(error)) return;
            playback.pause();
            onFail(span.anchor);
          });
        } else {
          player.pause();
        }
      } else {
        player.pause();
        player.muted = true;
      }
    });
    applied.current = span && active >= 0 ? { anchor: span.anchor, seeks, slot: active } : null;
  }, [index, seeks, playing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const player = active >= 0 ? players[active]?.current : null;
    if (player) player.muted = clipMuted;
  }, [clipMuted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Music and voice follow the clock: they wait while a clip loads and are pulled back if they drift. The music fades over the last 2.5 s, as in the export.
  useEffect(() => {
    const follow = (element: HTMLAudioElement | null, offset: number, level: number) => {
      if (!element) return;
      element.muted = soundOff;
      element.volume = Math.max(0, Math.min(1, level));
      const want = at - offset;
      const on = playing && !waiting && want >= 0 && (!Number.isFinite(element.duration) || want < element.duration);
      if (!on) {
        if (!element.paused) element.pause();
        return;
      }
      if (Math.abs(element.currentTime - want) > 0.3) element.currentTime = want;
      if (element.paused) void element.play().catch(() => undefined);
    };
    const left = total - at;
    follow(music.current, 0, track.sound.musicVolume * (track.sound.musicFade && left < 2.5 ? left / 2.5 : 1));
    follow(voice.current, track.sound.voice?.start ?? 0, track.sound.voiceVolume);
  }, [playing, waiting, seeks, soundOff, Math.floor(at * 4)]); // eslint-disable-line react-hooks/exhaustive-deps

  // A layout effect, so the sound is stopped while the elements are still here.
  useLayoutEffect(() => () => {
    music.current?.pause();
    voice.current?.pause();
  }, []);

  const anchor = span ? track.anchors[span.index] ?? null : null;
  const caption = words && track.text.captions ? captionAt(lines, at) : null;
  return (
    <div ref={box} className={`${editorStyles.preview} ${editorStyles.film} ${styles.playerStage}`} style={frame}>
      {span?.kind === 'still' && anchor?.image ? <img className={editorStyles.media} src={url(anchor.image)} alt={clipName(track, anchor.id)} /> : null}
      {([0, 1] as const).map((slot) => {
        const file = loaded[slot] ?? null;
        return (
          <video
            key={slot}
            ref={players[slot]}
            className={styles.playerMedia}
            data-on={slot === active}
            src={file ? url(file) : undefined}
            preload="auto"
            muted
            playsInline
            aria-hidden={slot !== active}
            onError={() => {
              if (slot !== active || !span) return;
              playback.pause();
              onFail(span.anchor);
            }}
          />
        );
      })}
      {span?.kind === 'still' && anchor ? <span className={playerStyles.notMade}>Not made yet, showing {anchorName(track, anchor.id).toLowerCase()}</span> : null}
      {words ? <TextOverlay text={track.text} title={at < track.text.titleSeconds} caption={caption} /> : null}
      {sound && track.sound.music ? <audio ref={music} src={url(track.sound.music)} preload="auto" /> : null}
      {sound && track.sound.voice ? <audio ref={voice} src={url(track.sound.voice.file)} preload="auto" /> : null}
    </div>
  );
}

/** The one play control: play or pause, film time, loop, sound and full screen. `before` and `after` sit at its sides. */
export function Transport({ playback, loop, canLoop, onLoop, soundOff, onSound, box, before = null, after = null, docked = false }: {
  playback: Playback;
  loop: boolean;
  /** A clip is selected, so there is something to loop. */
  canLoop: boolean;
  onLoop: () => void;
  soundOff: boolean;
  onSound: () => void;
  /** What goes full screen. */
  box: RefObject<HTMLDivElement | null>;
  before?: ReactNode;
  after?: ReactNode;
  /** In the dock row beside Storyboard and Timeline: the controls, then `after`; `before` is left to the dock's own note. */
  docked?: boolean;
}) {
  const { at, total, playing } = playback;
  const fullScreen = () => {
    const element = box.current;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else if (element) void element.requestFullscreen().catch(() => undefined);
  };
  const controls = (
      <div className={playerStyles.controls} role="group" aria-label="Playback">
        <button type="button" className={playerStyles.play} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (Space)' : 'Play (Space)'} disabled={total <= 0} onClick={playback.toggle}>
          <HugeiconsIcon icon={playing ? PauseIcon : PlayIcon} size={16} strokeWidth={1.5} />
        </button>
        <span className={playerStyles.time} role="timer" aria-label={filmTimeLabel(at, total)}>
          {formatClock(Math.min(at, total))}<span className={playerStyles.timeTotal}> / {formatClock(total)}</span>
        </span>
        <div className={playerStyles.ghosts}>
          <button type="button" className={playerStyles.ghost} aria-label="Loop this clip" title={canLoop ? 'Loop this clip' : 'Select a clip to loop it'} aria-pressed={loop && canLoop} disabled={!canLoop} onClick={onLoop}>
            <HugeiconsIcon icon={RepeatIcon} size={16} strokeWidth={1.5} />
          </button>
          <button type="button" className={soundOff ? `${playerStyles.ghost} ${playerStyles.ghostOff}` : playerStyles.ghost} aria-label={soundOff ? 'Sound is off, turn it on' : 'Sound is on, turn it off'} title={soundOff ? 'Sound off' : 'Sound on'} onClick={onSound}>
            <HugeiconsIcon icon={soundOff ? VolumeOffIcon : VolumeHighIcon} size={16} strokeWidth={1.5} />
          </button>
          <button type="button" className={playerStyles.ghost} aria-label="Full screen" title="Full screen" onClick={fullScreen}>
            <HugeiconsIcon icon={FullScreenIcon} size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>
  );
  if (docked) {
    return (
      <div className={playerStyles.docked}>
        {controls}
        {after ? <div className={playerStyles.side}>{after}</div> : null}
      </div>
    );
  }
  return (
    <div className={playerStyles.transport}>
      <div className={playerStyles.side}>{before}</div>
      {controls}
      <div className={`${playerStyles.side} ${playerStyles.sideEnd}`}>{after}</div>
    </div>
  );
}

function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, '0')}`;
}
