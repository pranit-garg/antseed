import { HugeiconsIcon } from '@hugeicons/react';
import { Add01Icon, CheckmarkCircle02Icon } from '@hugeicons/core-free-icons';
import { Button } from '@antseed/ui';
import { clipName, type StudioTrack, type TrackAnchor } from '../../../../../shared/studio-track.js';
import { CLIP_MODELS, usd } from './catalog';
import { studioNext } from './flags';
import { formatSeconds, formatUsd, joinFacts } from './format';
import { modelLabel } from './Progress';
import type { StudioSend } from './useStudioSend';
import { STAGE_WIDTH } from './clipStage';
import styles from './next.module.scss';
import clipStyles from './clipCard.module.scss';

type Props = {
  track: StudioTrack;
  anchor: TrackAnchor;
  url: (file: string) => string;
  busy: boolean;
  onUse: (file: string) => void;
  /** Asks the project chat for another take, and says why it cannot right now. */
  send: StudioSend;
};

/** Every take of the selected clip side by side, with what each cost, and one tap to put a take in the film. */
export function Takes({ track, anchor, url, busy, onUse, send }: Props) {
  const design = studioNext('design');
  const clip = anchor.clip;
  if (!clip || clip.versions.length === 0) return null;
  const paid = new Map<string, { usd: number; model: string }>();
  for (const entry of track.delivered ?? []) {
    const delivery = entry.delivery as { file?: string; usd?: number; model?: string } | undefined;
    if (delivery?.file) paid.set(delivery.file, { usd: delivery.usd ?? 0, model: delivery.model ?? '' });
  }
  return (
    <section className={styles.card} aria-label={`Takes of ${clipName(track, anchor.id)}`}>
      <div className={styles.cardHead}>
        <h3 className={styles.cardTitle}>Takes of {clipName(track, anchor.id)}</h3>
        <span className={styles.cardSub}>Each take stays here. Pick the one the film uses.</span>
      </div>
      <div className={styles.takes}>
        {clip.versions.map((version, index) => {
          const inUse = version.file === clip.use;
          const cost = paid.get(version.file);
          return (
            <div key={version.file} className={`${styles.take} ${inUse ? styles.takeInUse : ''}`}>
              <div className={styles.takeMedia}>
                <video src={`${url(version.file)}#t=2.5`} muted preload="metadata" playsInline aria-label={`Take ${String(index + 1)}`} />
                <span className={styles.takeBadge}>Take {index + 1}</span>
              </div>
              <div className={styles.takeFoot}>
                <span className={styles.takeMeta}>
                  <span>{modelName(cost?.model, design)}</span>
                  <span>{design ? joinFacts([version.seconds ? formatSeconds(version.seconds) : null, cost ? formatUsd(cost.usd) : null]) : `${version.seconds ? `${version.seconds.toFixed(1)} s` : ''}${cost ? `, ${usd(cost.usd)}` : ''}`}</span>
                </span>
                {inUse ? (
                  <span className={styles.approved}><HugeiconsIcon icon={CheckmarkCircle02Icon} size={design ? 16 : 15} strokeWidth={design ? 1.5 : 1.8} />In the film</span>
                ) : (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => onUse(version.file)}>Use this</Button>
                )}
              </div>
            </div>
          );
        })}
        <button type="button" className={styles.takeAdd} disabled={send.blocked !== null} onClick={() => { send.send(`Please make another take of ${clipName(track, anchor.id)} with the same settings. Quote first.`); }}>
          <HugeiconsIcon icon={Add01Icon} size={design ? 16 : 18} strokeWidth={design ? 1.5 : 1.8} />
          Another take
          {send.reason ? <span className={styles.fine}>{send.reason}</span> : null}
        </button>
      </div>
    </section>
  );
}

function modelName(id: string | undefined, design = false): string {
  if (!id) return 'From your library';
  // New design: a model the catalog does not know still reads as a name, not as a raw id.
  return CLIP_MODELS.find((model) => model.id === id || id.endsWith(model.id))?.name ?? (design ? modelLabel(id) : id.split('/').slice(-2).join(' '));
}

/** What each delivered file cost and which model made it, by file. */
function takeCosts(track: StudioTrack): Map<string, { usd: number; model: string }> {
  const paid = new Map<string, { usd: number; model: string }>();
  for (const entry of track.delivered ?? []) {
    const delivery = entry.delivery as { file?: string; usd?: number | null; model?: string } | undefined;
    if (delivery?.file) paid.set(delivery.file, { usd: delivery.usd ?? 0, model: delivery.model ?? '' });
  }
  return paid;
}

/** The takes as small numbered pictures in the clip card's first row (design). A click plays one in the preview; the track stays as it is. */
export function TakeTiles({ track, anchor, url, previewFile, onPreview }: { track: StudioTrack; anchor: TrackAnchor; url: (file: string) => string; previewFile: string | null; onPreview: (file: string | null) => void }) {
  const clip = anchor.clip;
  if (!clip || clip.versions.length === 0) return null;
  const paid = takeCosts(track);
  return (
    <div className={clipStyles.takes} role="group" aria-label={`Takes of ${clipName(track, anchor.id)}`}>
      {clip.versions.map((version, index) => {
        const used = version.file === clip.use;
        const cost = paid.get(version.file);
        const words = joinFacts([`Take ${String(index + 1)}`, used ? 'used in the film' : 'click to compare', modelName(cost?.model, true), cost ? `paid ${formatUsd(cost.usd)}` : null]);
        return (
          <button
            key={version.file}
            type="button"
            className={clipStyles.take}
            data-used={used ? '' : undefined}
            aria-pressed={previewFile === version.file}
            aria-label={words}
            title={words}
            onClick={() => onPreview(used || previewFile === version.file ? null : version.file)}
          >
            <video src={`${url(version.file)}#t=0.5`} muted preload="metadata" playsInline tabIndex={-1} aria-hidden="true" />
            <span className={clipStyles.takeTag}>{index + 1}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Two takes side by side in the preview (design): the one in the film and the one clicked. Only "Use this" changes the film. */
export function TakeCompare({ track, anchor, file, url, aspect, busy, onUse, onClose }: { track: StudioTrack; anchor: TrackAnchor; file: string; url: (file: string) => string; aspect: string; busy: boolean; onUse: (file: string) => void; onClose: () => void }) {
  const clip = anchor.clip;
  if (!clip || clip.use === null) return null;
  const numberOf = (take: string) => clip.versions.findIndex((version) => version.file === take) + 1;
  const [w, h] = aspect.split(':').map(Number);
  const shape = `${String(w ?? 16)} / ${String(h ?? 9)}`;
  return (
    <section className={`${clipStyles.stage} ${clipStyles.compare}`} style={{ aspectRatio: shape, width: STAGE_WIDTH, ['--ar' as string]: String((w ?? 16) / (h ?? 9)) }} aria-label={`Compare takes of ${clipName(track, anchor.id)}`}>
      <figure className={clipStyles.compareItem}>
        <video className={clipStyles.compareVideo} style={{ aspectRatio: shape }} src={url(clip.use)} controls muted playsInline preload="metadata" aria-label={`Take ${String(numberOf(clip.use))}, used in the film`} />
        <figcaption className={clipStyles.compareFoot}><span>Take {numberOf(clip.use)}, used in the film</span></figcaption>
      </figure>
      <figure className={clipStyles.compareItem}>
        <video key={file} className={clipStyles.compareVideo} style={{ aspectRatio: shape }} src={url(file)} controls autoPlay loop muted playsInline preload="metadata" aria-label={`Take ${String(numberOf(file))}`} />
        <figcaption className={clipStyles.compareFoot}>
          <span>Take {numberOf(file)}</span>
          <button type="button" className={`${clipStyles.btn} ${clipStyles.textBtn}`} onClick={onClose}>Close</button>
          <button type="button" className={`${clipStyles.btn} ${clipStyles.ghost}`} disabled={busy} onClick={() => onUse(file)}>Use this</button>
        </figcaption>
      </figure>
    </section>
  );
}

/** The same takes, small, inside the clip's settings card. */
export function TakesStrip({ track, anchor, url, busy, onUse }: Omit<Props, 'send'>) {
  const design = studioNext('design');
  const clip = anchor.clip;
  if (!clip || clip.versions.length === 0) return null;
  const paid = new Map<string, { usd: number; model: string }>();
  for (const entry of track.delivered ?? []) {
    const delivery = entry.delivery as { file?: string; usd?: number; model?: string } | undefined;
    if (delivery?.file) paid.set(delivery.file, { usd: delivery.usd ?? 0, model: delivery.model ?? '' });
  }
  return (
    <div className={styles.strip} role="list" aria-label={`Takes of ${clipName(track, anchor.id)}`}>
      {clip.versions.map((version, index) => {
        const inUse = version.file === clip.use;
        const cost = paid.get(version.file);
        return (
          <div key={version.file} role="listitem" className={`${styles.mini} ${inUse ? styles.takeInUse : ''}`}>
            <div className={styles.takeMedia}>
              <video src={`${url(version.file)}#t=2.5`} muted preload="metadata" playsInline aria-label={`Take ${String(index + 1)}`} />
              <span className={styles.takeBadge}>{inUse && !design ? '✓ ' : ''}Take {index + 1}</span>
            </div>
            <span className={styles.miniMeta}>
              <span>{modelName(cost?.model, design)}{cost ? (design ? <>, <span className={styles.mono}>{formatUsd(cost.usd)}</span></> : `, ${usd(cost.usd)}`) : ''}</span>
              {inUse ? <span className={styles.miniUse}>In the film</span> : <button type="button" className={styles.miniButton} disabled={busy} onClick={() => onUse(version.file)}>Use this</button>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
