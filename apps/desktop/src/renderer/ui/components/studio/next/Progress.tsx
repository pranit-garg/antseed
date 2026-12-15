import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { anchorName, clipName, shotTitle, type StudioTrack, type TrackAnchor } from '../../../../../shared/studio-track.js';
import { CONNECTOR_DOTS, STAGE_WIDTH, chosenThen, endSlotLines, formatElapsed, makingStatus, makingStep, notMadeLine, stageFrameSize, takingLonger, type MakingStep } from './clipStage';
import clipStyles from './clipCard.module.scss';
import type { StudioJob } from '../../../../../shared/studio.js';
import { CLIP_MODELS, EDIT_MODELS } from './catalog';
import { studioDemo, studioNext } from './flags';
import { formatSeconds, formatUsd } from './format';
import styles from './next.module.scss';

export type Making = {
  anchor: string; model: string; seconds: number; percent: number; leftSeconds: number; paid: number | null; late: boolean;
  /** Seconds since the job started, for the timer. */
  elapsedSeconds: number;
  /** Past the usual time plus a margin (clipStage.takingLonger). */
  long: boolean;
  /** The step the job reports, or null when it reports none. */
  step: MakingStep | null;
};

/**
 * How long a seller usually takes, by model family, in seconds. The video skill says videos commonly take 1 to
 * 10 minutes; these are the middle of what the network's sellers took in Nov and Dec 2026. The bar is a guide:
 * it never reaches 100% before the file lands, and says "taking longer than usual" past the guess.
 */
const TYPICAL_SECONDS: Array<[RegExp, number]> = [
  [/grok/i, 50],
  [/veo/i, 90],
  [/seedance/i, 110],
  [/minimax|hailuo/i, 150],
  [/wan/i, 140],
  [/kling.*edit|edit.*kling/i, 200],
  [/kling/i, 170],
];

function typicalSeconds(model: string): number {
  return TYPICAL_SECONDS.find(([pattern]) => pattern.test(model))?.[1] ?? 150;
}

/** "Kling V3 Pro" for "fal-ai/kling-video/v3/pro/image-to-video", or the id's last parts. */
export function modelLabel(id: string): string {
  if (!id) return 'Video model';
  const known = [...CLIP_MODELS, ...EDIT_MODELS].find((model) => model.id === id || id.endsWith(model.id) || id.split('@').pop() === model.id);
  if (known) return known.name;
  return id.split('@').pop()!.split('/').filter((part) => !/^(fal-ai|image-to-video|text-to-video|video)$/.test(part)).slice(-3).join(' ').replace(/-/g, ' ');
}

/**
 * Clips being made right now: one per job file the agent is waiting on (it writes one right after each paid
 * create and deletes it when the file is saved). A job whose file already landed on the clip is finished.
 */
export function makingNow(track: StudioTrack, jobs: StudioJob[] | undefined, now: number = Date.now()): Making[] {
  if (!studioNext('progress')) return [];
  if (studioDemo().has('progress')) {
    const anchor = track.anchors[5];
    return anchor?.clip ? [{ anchor: anchor.id, model: 'Kling V3 Standard', seconds: 5, percent: 62, leftSeconds: 50, paid: 0.72, late: false, elapsedSeconds: 42, long: false, step: 'competing' }] : [];
  }
  const making: Making[] = [];
  for (const job of jobs ?? []) {
    const anchor = track.anchors.find((entry) => entry.clip && entry.clip.id === job.clip);
    if (!anchor?.clip || anchor.clip.versions.some((version) => version.file === job.output)) continue;
    const typical = typicalSeconds(job.model);
    const elapsed = Math.max(0, (now - job.startedAt) / 1000);
    making.push({
      anchor: anchor.id,
      model: modelLabel(job.model),
      seconds: job.seconds ?? anchor.clip.plannedSeconds,
      percent: Math.min(95, Math.round((elapsed / typical) * 100)),
      leftSeconds: Math.max(0, Math.round(typical - elapsed)),
      paid: job.usd,
      late: elapsed > typical,
      elapsedSeconds: elapsed,
      long: takingLonger(elapsed, typical),
      // Read through unknown: the job type does not list a step yet. Without one the stage only says what is made.
      step: makingStep((job as unknown as { stage?: unknown }).stage),
    });
  }
  return making;
}

/** Re-renders every second while something is being made, so the bar and the time left move. */
export function useTicking(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

function left(making: Making): string {
  if (making.late) return 'taking longer than usual';
  return making.leftSeconds >= 90 ? `about ${String(Math.round(making.leftSeconds / 60))} min left` : `about ${String(Math.max(5, making.leftSeconds))} s left`;
}

export function ToolbarMaking({ making }: { making: Making[] }) {
  if (making.length === 0) return null;
  const slowest = making.reduce((worst, entry) => (entry.late || entry.leftSeconds > worst.leftSeconds ? entry : worst), making[0]!);
  return (
    <span className={styles.queueChip} role="status">
      <span className={styles.pulse} aria-hidden="true" />
      Making {making.length === 1 ? '1 clip' : `${String(making.length)} clips`}, {left(slowest)}
    </span>
  );
}

export function TileMaking({ making }: { making: Making }) {
  const angle = Math.round(making.percent * 3.6);
  const design = studioNext('design');
  if (design) {
    // No ring that stops at 95%: three dots walk along the bottom edge for as long as the clip is made.
    return (
      <span className={clipStyles.tileDots} role="img" aria-label={making.long ? 'Making, taking longer than usual' : 'Making'}>
        <span className={clipStyles.tileWalker} aria-hidden="true"><span /><span /><span /></span>
        <span className={clipStyles.tileWord} aria-hidden="true">Making</span>
      </span>
    );
  }
  return (
    <span className={styles.progressRing} role={design ? 'img' : undefined} aria-label={`${String(making.percent)}% made`}>
      <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" fill="none" stroke="rgb(255 255 255 / 0.3)" strokeWidth="3" />
        <circle cx="18" cy="18" r="15" fill="none" stroke={design ? '#fff' : '#c6f06a'} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${String((angle / 360) * 94.2)} 94.2`} transform="rotate(-90 18 18)" />
        {/* New design: the ring alone (no type under 12 px); the percent is in the label, the toolbar and the preview. */}
        {design ? null : <text x="18" y="21.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#fff">{making.percent}%</text>}
      </svg>
    </span>
  );
}

/** A slot with a dotted outline of round dots: something not made, or an end the clip is free to find. */
function Slot({ size, children }: { size: { width: number; height: number }; children: ReactNode }) {
  const dots = Math.max(4, Math.round((2 * (size.width + size.height)) / 4) * 4);
  return (
    <span className={clipStyles.slot}>
      <svg width={size.width} height={size.height} viewBox={`0 0 ${String(size.width)} ${String(size.height)}`} aria-hidden="true">
        <rect x={0.5} y={0.5} width={size.width - 1} height={size.height - 1} rx={4.5} pathLength={dots} />
      </svg>
      <span>{children}</span>
    </span>
  );
}

/**
 * The stage for a clip that is not made yet or is being made (design): its start shot, a row of dots with the
 * length, then the shot it lands on or a dotted slot, and one line under them. While it is made the dots walk.
 */
export function ClipStage({ track, anchor, url, aspect, making, box }: { track: StudioTrack; anchor: TrackAnchor; url: (file: string) => string; aspect: string; making: Making | null; box?: RefObject<HTMLDivElement | null> }) {
  const clip = anchor.clip;
  const index = track.anchors.indexOf(anchor);
  const next = track.anchors[index + 1] ?? null;
  const [w, h] = aspect.split(':').map(Number);
  const ratio = (w ?? 16) / (h ?? 9);
  const size = stageFrameSize(ratio);
  const name = clipName(track, anchor.id);
  const lands = clip?.then === 'extend' && next ? next : null;
  const seconds = making ? making.seconds : clip?.plannedSeconds ?? 0;
  const ends = endSlotLines(chosenThen(clip?.then ?? null, next !== null), next ? index + 2 : null);
  const style = {
    aspectRatio: `${String(w ?? 16)} / ${String(h ?? 9)}`,
    width: STAGE_WIDTH,
    ['--ar' as string]: String(Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9),
    ['--fw' as string]: `${String(size.width)}px`,
    ['--fh' as string]: `${String(size.height)}px`,
  };
  return (
    <div ref={box} className={clipStyles.stage} style={style}>
      <div className={clipStyles.pair}>
        {anchor.image
          ? <img className={clipStyles.frame} src={url(anchor.image)} alt={`${anchorName(track, anchor.id)}${anchor.title ? `, ${anchor.title}` : ''}`} />
          : <Slot size={size}>{anchorName(track, anchor.id)} needs a picture</Slot>}
        <div className={clipStyles.conn}>
          {seconds > 0 ? <span className={`${clipStyles.num} ${clipStyles.dur}`}>{formatSeconds(seconds)}</span> : null}
          <span aria-hidden="true">
            {CONNECTOR_DOTS.map((left) => <span key={left} className={clipStyles.dot} style={{ left: `${String(left)}px` }} />)}
          </span>
          {making ? (
            <span className={clipStyles.walker} aria-hidden="true">
              {CONNECTOR_DOTS.slice(0, 3).map((left) => <span key={left} className={clipStyles.dot} style={{ left: `${String(left)}px` }} />)}
            </span>
          ) : null}
          {making ? <span className={clipStyles.makingWord} aria-hidden="true">Making</span> : null}
        </div>
        {lands ? (
          lands.image
            ? <img className={clipStyles.frame} src={url(lands.image)} alt={`${anchorName(track, lands.id)}${lands.title ? `, ${lands.title}` : ''}`} />
            : <Slot size={size}>{anchorName(track, lands.id)} needs a picture</Slot>
        ) : (
          <Slot size={size}>{ends.map((line, at) => <span key={line}>{at > 0 ? <br /> : null}{line}</span>)}</Slot>
        )}
        <span className={clipStyles.name}>{shotTitle(track, anchor.id)}</span>
        {lands ? <span className={`${clipStyles.name} ${clipStyles.nameEnd}`}>{shotTitle(track, lands.id)}</span> : null}
      </div>
      {making ? (
        <p className={`${clipStyles.status} ${clipStyles.statusOn}`}>
          <span role="status">{makingStatus(making.step, name, making.long)}</span>
          <span className={`${clipStyles.num} ${clipStyles.time}`} aria-label="Time so far">{formatElapsed(making.elapsedSeconds)}</span>
        </p>
      ) : (
        <p className={clipStyles.status}>{notMadeLine(name, studioNext('controls'))}</p>
      )}
    </div>
  );
}

/** The preview while the selected clip is made: its first frame, what is being made, and how long is left. */
export function MakingStage({ track, anchor, making, url, aspect }: { track: StudioTrack; anchor: TrackAnchor; making: Making; url: (file: string) => string; aspect: string }) {
  const next = track.anchors[track.anchors.indexOf(anchor) + 1];
  const [w, h] = aspect.split(':').map(Number);
  const design = studioNext('design');
  if (design) return <ClipStage track={track} anchor={anchor} url={url} aspect={aspect} making={making} />;
  return (
    <figure className={styles.progressStage} style={{ aspectRatio: `${String(w ?? 16)} / ${String(h ?? 9)}`, margin: 0, width: 'min(100%, calc(max(220px, 100vh - var(--preview-reserve, 400px)) * var(--ar, 1.7778)))', marginInline: 'auto' }}>
      {anchor.image ? <img src={url(anchor.image)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', filter: 'saturate(0.85)' }} /> : null}
      <figcaption className={styles.progressShade}>
        <p className={styles.progressTitle}>Making {clipName(track, anchor.id)}{next?.title && anchor.clip?.then === 'extend' ? `, landing on ${next.title}` : ''}</p>
        {design ? (
          <p className={styles.progressMeta}>{making.model}, <span className={styles.mono}>{formatSeconds(making.seconds)}, {making.percent}%</span>, {left(making)}{making.paid !== null ? <>, <span className={styles.mono}>{formatUsd(making.paid)}</span> approved</> : null}</p>
        ) : (
          <p className={styles.progressMeta}>{making.model}, {making.seconds} s, {making.percent}%, {left(making)}{making.paid !== null ? `, $${making.paid.toFixed(2)} approved` : ''}</p>
        )}
        <div className={styles.bar}><span style={{ width: `${String(making.percent)}%` }} /></div>
      </figcaption>
    </figure>
  );
}
