import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActionMenu } from '@antseed/ui';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDown01Icon, Camera01Icon, Copy01Icon, Image01Icon, MagicWand01Icon, Tick01Icon, Video01Icon, VolumeHighIcon, VolumeOffIcon } from '@hugeicons/core-free-icons';
import { STUDIO_CLIP_LIMIT_USD } from '../../../../../shared/studio-quote.js';
import { approveWords, chosenThen, makeButtonWords } from './clipStage';
import { formatUsd } from './format';
import { pendingPriceForClip, usePendingQuote } from './pendingQuote';
import card from './clipCard.module.scss';
import { anchorName, castNamed, clipName, type StudioTrack, type TrackAnchor } from '../../../../../shared/studio-track.js';
import { CAMERA_MOVES, CameraGlyph } from './camera';
import { CLIP_MODELS, EDIT_MODELS, SHOT_MODELS, type VideoModel } from './catalog';
import { useUiSelector } from '../../../hooks/useUiSelector';
import { studioDemo, studioNext } from './flags';
import { clipCost, fromPrice, imagePriceLine, lineCost, useStudioPrices } from './studioPrices';
import { TakeTiles, TakesStrip } from './Takes';
import type { StudioSend } from './useStudioSend';
import styles from './next.module.scss';

/** What the user picked for one clip in the settings card. TrackEditor keeps it, by anchor id. */
export type ClipChoice = { model?: string; camera?: string; takes?: number };

type Props = {
  track: StudioTrack;
  anchor: TrackAnchor;
  /** A clip is selected (true) or the shot's image (false). */
  clip: boolean;
  /** Sends one message to the project chat, and says why it cannot right now. The agent quotes before anything is paid. */
  send: StudioSend;
  /** The model, camera move and takes picked for this clip. They survive Play and a look at another shot. */
  choice: ClipChoice;
  onChoice: (change: ClipChoice) => void;
  /** Saves what was typed to the track: the clip's direction (true) or the shot's description (false). */
  onPrompt: (prompt: string, clip: boolean) => void;
  /** Writes the clip's planned length: the same value the storyboard's length handle sets. */
  onLength: (seconds: number) => void;
  /** Sets what follows the clip: a Cut (it ends freely) or an Extend (it lands on the next shot). Free. */
  onThen?: (then: 'cut' | 'extend') => void;
  /** For the takes row (takes flag): file URLs, and putting a take in the film. */
  url?: (file: string) => string;
  onUse?: (file: string) => void;
  busy?: boolean;
  /** Design: the take playing beside the one in use, and how a click on a take asks for that. */
  previewFile?: string | null;
  onPreview?: (file: string | null) => void;
  /** Design: this clip is being made now, so its settings are locked. */
  making?: boolean;
};

/** How long "Getting quote" stays after the chat is free again and no quote for this clip has shown. */
const QUOTE_WAIT_MS = 8000;

/** Settings under the preview: what the selected clip or shot should be, with the price before it is asked for. */
export function Composer(props: Props) {
  return props.clip && props.anchor.clip ? <ClipComposer {...props} /> : <ShotComposer {...props} />;
}

function ClipComposer({ track, anchor, send, choice, onChoice, onPrompt, onLength, onThen, url, onUse, busy = false, previewFile = null, onPreview, making = false }: Props) {
  const clip = anchor.clip!;
  const design = studioNext('design');
  const index = track.anchors.indexOf(anchor);
  const next = track.anchors[index + 1] ?? null;
  const demo = studioDemo();
  // Bypass permissions: the agent shows the price and spends without waiting, so the small print must not promise a yes.
  const bypass = useUiSelector((state) => state.chatPermissionMode === 'full') && studioNext('auto');
  // Design: no choice yet reads as Cut, so Get quote is live; asking for it saves the Cut on the track.
  const then = design ? chosenThen(clip.then, next !== null) : clip.then;
  const extend = then === 'extend';
  const made = clip.use !== null;
  const canChange = made && studioNext('editclip');
  const [mode, setMode] = useState<'new' | 'change'>(canChange && demo.has('change') ? 'change' : 'new');
  // The direction is saved to the track as it is typed, so Play or a look at another shot does not lose it.
  const direction = useSavedText(clip.prompt, (text) => onPrompt(text, true));
  const prompt = direction.text;
  const [change, setChange] = useState(demo.has('change') ? 'Make the lightning brighter and the waves bigger. Keep the ant, the lantern and the ending the same.' : '');
  // Worked out on every render: once the clip extends, a model that cannot land on the next shot is never named.
  const models = extend ? CLIP_MODELS.filter((entry) => entry.landsOnNext) : CLIP_MODELS;
  const model = models.find((entry) => entry.id === choice.model) ?? models[0]!;
  const [editModel, setEditModel] = useState<VideoModel>(EDIT_MODELS[0]!);
  // The length is the storyboard's planned length, moved to the nearest one this model offers.
  const seconds = nearest(model.lengths, clip.plannedSeconds || 5);
  const [sound, setSound] = useState(true);
  const camera = choice.camera ?? (demo.has('camera') ? 'push' : 'still');
  const takes = choice.takes ?? (demo.has('takes') ? 2 : 1);
  const [open, setOpen] = useState<'model' | 'camera' | null>(demo.has('camera') ? 'camera' : demo.has('models') ? 'model' : null);
  const hasSound = sound && model.sound;
  const showCamera = studioNext('camera');
  const showTakes = studioNext('takes');
  // Live prices at the lowest seller. Null while the model list has none, and then no figure is shown.
  const prices = useStudioPrices();
  const rate = prices.video(model.id);
  const price = mode === 'change' ? clipCost(prices.video(editModel.id), clipSeconds(clip)) : clipCost(rate, seconds, showTakes ? takes : 1);
  // Why this clip cannot be asked for yet. Shown in place of the small print, with Make off.
  let notReady: string | null = null;
  if (mode === 'new') {
    if (next && then === null) notReady = 'Choose Cut or Extend first';
    else if (!anchor.image) notReady = `${anchorName(track, anchor.id)} needs a picture first`;
    else if (next && extend && !next.image) notReady = `${anchorName(track, next.id)} needs a picture first`;
  }
  const reason = notReady ?? send.reason;
  const from = anchor.title || anchorName(track, anchor.id);
  const to = next ? next.title || anchorName(track, next.id) : null;
  // Design: a quote that waits in the chat for this clip, and whether one was just asked for here.
  const pending = usePendingQuote();
  const waitingUsd = design && studioNext('quote') ? pendingPriceForClip(pending, index + 1) : null;
  const [asked, setAsked] = useState(false);
  const blocked = send.blocked;
  useEffect(() => {
    if (!asked || blocked !== null) return undefined;
    const timer = window.setTimeout(() => setAsked(false), QUOTE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [asked, blocked]);

  const make = () => {
    if (reason !== null) return;
    const cast = studioNext('cast') ? castNamed(track, `${prompt} ${change}`) : [];
    const castLine = cast.length > 0 ? `- Cast, keep them the same, send these as reference pictures: ${cast.map((member) => `${member.handle} ${member.name} (${member.refs.join(', ')})`).join('; ')}` : null;
    const lookLine = studioNext('look') && track.look ? `- Look: ${track.look.name}: ${track.look.words}` : null;
    if (mode === 'change') {
      const version = clip.versions.find((entry) => entry.file === clip.use);
      send.send([
        `Please change ${clipName(track, anchor.id)} (clip ${clip.id}), the take in use (${clip.use ?? ''}).`,
        `- Change: ${change.trim()}`,
        `- Keep everything else as it is. Model: ${editModel.name} (${editModel.id}), ${editModel.resolution}, ${String(clipSeconds(clip))} s.`,
        ...(castLine ? [castLine] : []),
        `- Deliver it as a new version of this clip, with startFrame ${version?.from ?? anchor.image ?? 'null'} and endFrame ${version?.to ?? 'null'}.`,
        'Quote the price first.',
      ].join('\n'));
      return;
    }
    if (design && next && clip.then === null && onThen) onThen('cut');
    const move = CAMERA_MOVES.find((entry) => entry.id === camera);
    send.send([
      `Please make ${clipName(track, anchor.id)} (clip ${clip.id})${showTakes && takes > 1 ? ` as ${String(takes)} takes` : ''}.`,
      `- Start frame: ${anchor.image ?? '(no image yet)'} (${anchorName(track, anchor.id)})`,
      next && extend
        ? `- End frame: ${next.image ?? '(no image yet)'} (${anchorName(track, next.id)}). Extend: the clip must land exactly on this image.`
        : next
          ? `- End frame: none. Cut: the clip ends on its own last frame, and the film cuts to ${anchorName(track, next.id)}.`
          : '- End frame: none. This is the last clip of the film.',
      `- Direction: ${prompt.trim() || 'none given; write one from the two frames and the scene.'}${showCamera && move && move.id !== 'still' ? ` ${move.words}` : ''}`,
      ...(lookLine ? [lookLine] : []),
      ...(castLine ? [castLine] : []),
      `- Model: ${model.name} (${model.id}), ${String(seconds)} s, ${model.resolution}, sound ${hasSound ? 'on' : 'off'}.`,
      `Quote the total first${showTakes && takes > 1 ? ' (one line per take)' : ''}. Deliver each file through deliveries/ as the antseed-studio skill says.`,
    ].join('\n'));
  };

  if (design) {
    const name = clipName(track, anchor.id);
    const changing = canChange && mode === 'change';
    const words = makeButtonWords({ bypass, made, takes: showTakes ? takes : 1, change: changing });
    const ready = !changing && !making && waitingUsd !== null ? pending : null;
    const getting = asked && !bypass && !changing && !making && ready === null;
    const changePrice = clipCost(prices.video(editModel.id), clipSeconds(clip));
    const chevron = <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2} />;
    const thenWord = then === 'extend' ? 'Extend' : then === 'cut' ? 'Cut' : 'Cut or Extend';
    const cameraWord = `Camera: ${(CAMERA_MOVES.find((entry) => entry.id === camera)?.name ?? camera).toLowerCase()}`;
    const takesWord = `${String(takes)} ${takes === 1 ? 'take' : 'takes'}`;
    const locked = (label: ReactNode) => <button type="button" className={card.chip} disabled><span className={card.chipLabel}>{label}</span>{chevron}</button>;
    const helper: ReactNode = making ? 'Settings unlock when the clip is ready.'
      : ready ? (ready.lines.some((line) => line.clip !== index + 1) ? 'Quote ready, with other items in chat' : 'Quote ready')
      : getting ? 'Getting quote. It shows in the chat.'
      : reason !== null ? reason
      : bypass ? <>Bypass is on. This spends without asking, up to <span className={card.num}>{formatUsd(STUDIO_CLIP_LIMIT_USD)}</span> per video.</>
      : 'You approve the price in chat.';
    return (
      <section className={card.card} aria-label={`Settings for ${name}`}>
        <div className={card.r1}>
          <h3 className={card.title}>{name}</h3>
          <span className={card.sub}>{from}{to ? ` to ${to}` : ''}</span>
          {showTakes && url && onPreview ? <TakeTiles track={track} anchor={anchor} url={url} previewFile={previewFile} onPreview={onPreview} /> : null}
        </div>

        {changing ? (
          <textarea
            className={card.prompt}
            rows={2}
            value={change}
            placeholder="Say what to change, for example: brighter lightning, keep the ant the same"
            onChange={(event) => setChange(event.target.value)}
            aria-label="What to change in this take"
          />
        ) : (
          <textarea
            className={card.prompt}
            rows={2}
            value={prompt}
            disabled={making}
            placeholder="What happens in this clip"
            onChange={(event) => direction.type(event.target.value)}
            onBlur={direction.save}
            aria-label="What happens in this clip"
          />
        )}

        <div className={card.r3}>
          {changing ? (
            <>
              <ModelChip models={EDIT_MODELS} value={editModel} onChange={setEditModel} open={open === 'model'} onOpen={(on) => setOpen(on ? 'model' : null)} perClip={clipSeconds(clip)} chipClass={card.chip} />
              <span className={card.note}>Keeps the rest of the take, <span className={card.num}>{formatLength(clipSeconds(clip))}</span></span>
            </>
          ) : (
            <>
              {next && onThen ? (making ? locked(thenWord) : (
                <ActionMenu
                  label="Cut or Extend"
                  triggerStyle="plain"
                  align="start"
                  width={320}
                  className={`${card.chip} ${then ? '' : card.chipAsk}`}
                  trigger={<><span className={card.chipLabel}>{thenWord}</span>{chevron}</>}
                  items={[
                    { label: `Cut: starts on shot ${String(index + 1)}, then cuts to shot ${String(index + 2)}`, checked: then === 'cut', onSelect: () => onThen('cut') },
                    { label: `Extend: starts on shot ${String(index + 1)} and lands on shot ${String(index + 2)}`, checked: then === 'extend', onSelect: () => onThen('extend') },
                  ]}
                />
              )) : null}
              {making ? locked(model.name) : (
                <ModelChip models={models} value={model} onChange={(value) => onChoice({ model: value.id })} open={open === 'model'} onOpen={(on) => setOpen(on ? 'model' : null)} perClip={seconds} chipClass={card.chip} />
              )}
              {making ? locked(<span className={card.num}>{formatLength(seconds)}</span>) : (
                <ActionMenu
                  label="Length"
                  triggerStyle="plain"
                  align="start"
                  className={card.chip}
                  trigger={<><span className={card.num}>{formatLength(seconds)}</span>{chevron}</>}
                  items={model.lengths.map((length) => ({ label: `${String(length)} s`, description: fromPrice(clipCost(rate, length)), checked: length === seconds, onSelect: () => onLength(length) }))}
                />
              )}
              <button
                type="button"
                className={`${card.chip} ${card.chipToggle} ${hasSound ? card.chipOn : ''}`}
                aria-pressed={hasSound}
                disabled={making || !model.sound}
                title={model.sound ? 'The model makes a sound track for this clip' : `${model.name} makes no sound`}
                onClick={() => setSound(!sound)}
              >
                {hasSound ? 'Sound on' : 'Sound off'}
              </button>
              {showCamera ? (making ? locked(cameraWord) : (
                <CameraChip value={camera} onChange={(id) => onChoice({ camera: id })} open={open === 'camera'} onOpen={(on) => setOpen(on ? 'camera' : null)} chipClass={card.chip} />
              )) : null}
            </>
          )}
        </div>

        <div className={card.r4}>
          <p className={card.help} role="status" aria-live="polite">{helper}</p>
          {ready ? (
            <>
              <button type="button" className={`${card.btn} ${card.textBtn}`} disabled={blocked !== null} onClick={() => { send.send('Not now, thanks.'); }}>Not now</button>
              <button type="button" className={card.btn} disabled={blocked !== null} onClick={() => { send.send(approveWords(ready.totalUsd, ready.id)); }}>
                Approve<span className={card.num}>{formatUsd(ready.totalUsd)}</span>
              </button>
            </>
          ) : (
            <>
              {showTakes && !changing ? (making ? locked(takesWord) : (
                <ActionMenu
                  label="Takes"
                  triggerStyle="plain"
                  align="start"
                  className={card.chip}
                  trigger={<><span className={card.chipLabel}>{takesWord}</span>{chevron}</>}
                  items={[1, 2, 3, 4].map((count) => ({ label: `${String(count)} ${count === 1 ? 'take' : 'takes'}`, description: `${fromPrice(clipCost(rate, seconds, count))}, pick the best after`, checked: count === takes, onSelect: () => onChoice({ takes: count }) }))}
                />
              )) : null}
              {canChange && !making ? (
                <button type="button" className={`${card.btn} ${card.textBtn}`} title={!changing && changePrice !== null ? `About ${formatUsd(changePrice)} with ${editModel.name}` : undefined} onClick={() => setMode(changing ? 'new' : 'change')}>
                  {changing ? 'Back' : 'Change this take'}
                </button>
              ) : null}
              <button
                type="button"
                className={card.btn}
                disabled={making || getting || reason !== null || (changing && !change.trim())}
                onClick={() => { make(); if (!changing && !bypass) setAsked(true); }}
              >
                {making ? 'Making clip' : getting ? 'Getting quote' : words.label}
                {making || getting || price === null ? null : <span className={card.num}>{words.about ? 'about ' : ''}{formatUsd(price)}</span>}
              </button>
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card} aria-label={`Settings for ${clipName(track, anchor.id)}`}>
      <div className={styles.cardHead}>
        <HugeiconsIcon icon={Video01Icon} size={16} strokeWidth={1.8} />
        <h3 className={styles.cardTitle}>{clipName(track, anchor.id)}</h3>
        <span className={styles.cardSub}>
          {from}{to ? ` → ${to}` : ''}, {extend ? `Extend, lands on ${next ? anchorName(track, next.id) : 'the next shot'}` : clip.then === 'cut' ? 'Cut, ends freely' : 'Cut or Extend not chosen yet'}
        </span>
        <span className={styles.spacer} />
        {canChange ? (
          <div className={styles.modeSwitch} role="radiogroup" aria-label="New take or change this take">
            <button type="button" role="radio" aria-checked={mode === 'new'} onClick={() => setMode('new')}>New take</button>
            <button type="button" role="radio" aria-checked={mode === 'change'} onClick={() => setMode('change')}>Change this take</button>
          </div>
        ) : null}
      </div>

      {showTakes && url && onUse && clip.versions.length > 1 ? <TakesStrip track={track} anchor={anchor} url={url} busy={busy} onUse={onUse} /> : null}

      {mode === 'change' ? (
        <textarea
          className={styles.prompt}
          rows={2}
          value={change}
          placeholder="Say what to change, for example: brighter lightning, keep the ant the same"
          onChange={(event) => setChange(event.target.value)}
          aria-label="What to change in this take"
        />
      ) : (
        <textarea
          className={styles.prompt}
          rows={2}
          value={prompt}
          placeholder="What happens in this clip"
          onChange={(event) => direction.type(event.target.value)}
          onBlur={direction.save}
          aria-label="What happens in this clip"
        />
      )}

      <div className={styles.makeRow}>
        <div className={styles.chips}>
          {mode === 'change' ? (
            <>
              <ModelChip models={EDIT_MODELS} value={editModel} onChange={setEditModel} open={open === 'model'} onOpen={(on) => setOpen(on ? 'model' : null)} perClip={clipSeconds(clip)} />
              <span className={styles.muted}>Keeps the rest of the take, {formatLength(clipSeconds(clip))}</span>
            </>
          ) : (
            <>
              {next && onThen ? (
                <ActionMenu
                  label="Cut or Extend"
                  triggerStyle="plain"
                  align="start"
                  width={250}
                  className={`${styles.chip} ${clip.then ? '' : styles.chipAsk}`}
                  trigger={<>{clip.then === 'extend' ? `Extend into ${String(index + 2)}` : clip.then === 'cut' ? `Cut to ${String(index + 2)}` : 'Cut or Extend?'} <span className={styles.caret}>▾</span></>}
                  items={[
                    { label: `Cut to ${anchorName(track, next.id)}`, description: 'A hard cut; the clip ends freely', checked: clip.then === 'cut', onSelect: () => onThen('cut') },
                    { label: `Extend into ${anchorName(track, next.id)}`, description: 'The clip lands on the next shot’s picture', checked: clip.then === 'extend', onSelect: () => onThen('extend') },
                  ]}
                />
              ) : null}
              <ModelChip models={models} value={model} onChange={(value) => onChoice({ model: value.id })} open={open === 'model'} onOpen={(on) => setOpen(on ? 'model' : null)} perClip={seconds} />
              <ActionMenu
                label="Length"
                triggerStyle="plain"
                align="start"
                className={styles.chip}
                trigger={<>{seconds} s <span className={styles.caret}>▾</span></>}
                items={model.lengths.map((length) => ({ label: `${String(length)} s`, description: fromPrice(clipCost(rate, length)), checked: length === seconds, onSelect: () => onLength(length) }))}
              />
              <button
                type="button"
                className={styles.chip}
                aria-pressed={hasSound}
                disabled={!model.sound}
                title={model.sound ? 'The model makes a sound track for this clip' : `${model.name} makes no sound`}
                onClick={() => setSound(!sound)}
              >
                <HugeiconsIcon icon={hasSound ? VolumeHighIcon : VolumeOffIcon} size={14} strokeWidth={1.8} />
                <span className={hasSound ? undefined : styles.chipOff}>{model.sound ? (hasSound ? 'Sound' : 'No sound') : 'No sound'}</span>
              </button>
              {showCamera ? <CameraChip value={camera} onChange={(id) => onChoice({ camera: id })} open={open === 'camera'} onOpen={(on) => setOpen(on ? 'camera' : null)} /> : null}
              {showTakes ? (
                <ActionMenu
                  label="Takes"
                  triggerStyle="plain"
                  align="start"
                  className={styles.chip}
                  trigger={<><HugeiconsIcon icon={Copy01Icon} size={14} strokeWidth={1.8} /> {takes} {takes === 1 ? 'take' : 'takes'} <span className={styles.caret}>▾</span></>}
                  items={[1, 2, 3, 4].map((count) => ({ label: `${String(count)} ${count === 1 ? 'take' : 'takes'}`, description: `${fromPrice(clipCost(rate, seconds, count))}, pick the best after`, checked: count === takes, onSelect: () => onChoice({ takes: count }) }))}
                />
              ) : null}
            </>
          )}
        </div>
      </div>
      <div className={styles.footRow}>
        <p className={styles.fine}>
          {reason !== null ? reason : bypass ? <>Bypass permissions is on. This spends right away, up to <span className={styles.mono}>$5.00</span> per video.</> : studioNext('quote') ? 'The price shows in the chat as a card. You approve it there.' : 'The agent quotes this in the chat first. Nothing is paid until you say yes.'}
        </p>
        <button type="button" className={styles.make} disabled={reason !== null || (mode === 'change' && !change.trim())} onClick={make}>
          <HugeiconsIcon icon={MagicWand01Icon} size={15} strokeWidth={1.8} />
          {mode === 'change' ? 'Change take' : showTakes && takes > 1 ? `Make ${String(takes)} takes` : made ? 'Make another take' : 'Make clip'}
          <span className={styles.makePrice}>{fromPrice(price)}</span>
        </button>
      </div>
    </section>
  );
}

function ShotComposer({ track, anchor, send, onPrompt }: Props) {
  // What is typed is saved to the shot as it is typed, the same as a clip's direction.
  const words = useSavedText(anchor.prompt, (text) => onPrompt(text, false));
  const prompt = words.text;
  const [model, setModel] = useState(SHOT_MODELS[0]!);
  const prices = useStudioPrices();
  const lowest = prices.lowestImage(SHOT_MODELS.map((entry) => entry.id));
  return (
    <section className={styles.card} aria-label={`Settings for ${anchorName(track, anchor.id)}`}>
      <div className={styles.cardHead}>
        <HugeiconsIcon icon={Image01Icon} size={16} strokeWidth={1.8} />
        <h3 className={styles.cardTitle}>{anchorName(track, anchor.id)}{anchor.title ? ` · ${anchor.title}` : ''}</h3>
        <span className={styles.cardSub}>The picture this shot starts from</span>
      </div>
      <textarea className={styles.prompt} rows={2} value={prompt} placeholder="What is in this shot" onChange={(event) => words.type(event.target.value)} onBlur={words.save} aria-label="What is in this shot" />
      <div className={styles.makeRow}>
        <div className={styles.chips}>
          <ActionMenu
            label="Image model"
            triggerStyle="plain"
            align="start"
            width={260}
            className={styles.chip}
            trigger={<><HugeiconsIcon icon={Image01Icon} size={14} strokeWidth={1.8} /> {model.name} <span className={styles.caret}>▾</span></>}
            items={SHOT_MODELS.map((entry) => ({ label: entry.name, description: imagePriceLine(prices.image(entry.id), entry.id === lowest), checked: entry.id === model.id, onSelect: () => setModel(entry) }))}
          />
          <span className={styles.muted}>{track.look && studioNext('look') ? `In the ${track.look.name} look` : 'Same look as the rest of the film'}{studioNext('cast') && track.cast.length > 0 ? `. Type ${track.cast[0]!.handle} for the cast` : ''}</span>
        </div>
        <span className={styles.spacer} />
        {send.reason ? <span className={styles.fine}>{send.reason}</span> : null}
        <button
          type="button"
          className={styles.make}
          disabled={send.blocked !== null || !prompt.trim()}
          onClick={() => {
            const cast = studioNext('cast') ? castNamed(track, prompt) : [];
            send.send([
              `Please make a new image for ${anchorName(track, anchor.id)} (anchor ${anchor.id}).`,
              `- What is in it: ${prompt.trim()}`,
              ...(studioNext('look') && track.look ? [`- Look: ${track.look.name}: ${track.look.words}`] : []),
              ...(cast.length > 0 ? [`- Cast, keep them the same, send these as reference pictures: ${cast.map((member) => `${member.handle} ${member.name} (${member.refs.join(', ')})`).join('; ')}`] : []),
              `- Model: ${model.name} (${model.id}), at the track's frame shape.`,
              'Quote the price first.',
            ].join('\n'));
          }}
        >
          <HugeiconsIcon icon={MagicWand01Icon} size={15} strokeWidth={1.8} />
          {anchor.image ? 'New image' : 'Make image'}
          <span className={styles.makePrice}>{fromPrice(lineCost(prices.image(model.id)))}</span>
        </button>
      </div>
    </section>
  );
}

function ModelChip({ models, value, onChange, open, onOpen, perClip, chipClass }: { models: VideoModel[]; value: VideoModel; onChange: (model: VideoModel) => void; open: boolean; onOpen: (open: boolean) => void; perClip: number; chipClass?: string | undefined }) {
  const prices = useStudioPrices();
  // Among the models listed here, at this length: the one with the lowest live price, when there is more than one to compare.
  const lowest = prices.lowestVideo(models.map((model) => model.id), perClip);
  return (
    <Pop up open={open} onOpen={onOpen} chipClass={chipClass} trigger={chipClass ? <><span className={card.chipLabel}>{value.name}</span><HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2} /></> : <><HugeiconsIcon icon={Video01Icon} size={14} strokeWidth={1.8} /> {value.name} <span className={styles.caret}>▾</span></>} label="Model">
      <p className={styles.popoverTitle}>Model and price for {perClip} s</p>
      <div className={styles.modelList} role="radiogroup" aria-label="Model">
        {models.map((model) => (
          <button key={model.id} type="button" role="radio" aria-checked={model.id === value.id} className={styles.modelRow} onClick={() => { onChange(model); onOpen(false); }}>
            <span className={styles.tick}>{model.id === value.id ? <HugeiconsIcon icon={Tick01Icon} size={14} strokeWidth={2} /> : null}</span>
            <span className={styles.modelName}>
              <span>{model.name}</span>
              <span className={styles.tags}>
                <span className={styles.tag}>{model.resolution}</span>
                {model.sound ? <span className={styles.tag}>Sound</span> : null}
                {model.landsOnNext ? <span className={styles.tag}>Lands on next shot</span> : null}
                {model.id === lowest ? <span className={`${styles.tag} ${styles.tagGreen}`}>Lowest price</span> : null}
                {model.note ? <span className={`${styles.tag} ${styles.tagGreen}`}>{model.note}</span> : null}
              </span>
            </span>
            <span className={styles.modelPrice}>{fromPrice(clipCost(prices.video(model.id), perClip))}</span>
          </button>
        ))}
      </div>
    </Pop>
  );
}

function CameraChip({ value, onChange, open, onOpen, chipClass }: { value: string; onChange: (id: string) => void; open: boolean; onOpen: (open: boolean) => void; chipClass?: string | undefined }) {
  const move = CAMERA_MOVES.find((entry) => entry.id === value) ?? CAMERA_MOVES[0]!;
  return (
    <Pop up end open={open} onOpen={onOpen} label="Camera" chipClass={chipClass} trigger={chipClass ? <><span className={card.chipLabel}>Camera: {move.name.toLowerCase()}</span><HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2} /></> : <><HugeiconsIcon icon={Camera01Icon} size={14} strokeWidth={1.8} /> {move.name} <span className={styles.caret}>▾</span></>}>
      <p className={styles.popoverTitle}>Camera move, free and added to the prompt</p>
      <div className={styles.moves} role="radiogroup" aria-label="Camera move">
        {CAMERA_MOVES.map((entry) => (
          <button key={entry.id} type="button" role="radio" aria-checked={entry.id === value} className={styles.move} onClick={() => { onChange(entry.id); onOpen(false); }}>
            <CameraGlyph id={entry.id} />
            {entry.name}
          </button>
        ))}
      </div>
    </Pop>
  );
}

/** A chip that opens a small panel under it, and closes on a click outside. */
export function Pop({ open, onOpen, trigger, label, children, up = false, end = false, chipClass }: { open: boolean; onOpen: (open: boolean) => void; trigger: ReactNode; label: string; children: ReactNode; up?: boolean; end?: boolean; chipClass?: string | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event: PointerEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) onOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', key); };
  }, [open, onOpen]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className={chipClass ?? styles.chip} aria-expanded={open} aria-haspopup="dialog" aria-label={label} onClick={() => onOpen(!open)}>{trigger}</button>
      {open ? <div className={`${styles.popover} ${up ? styles.popoverUp : ''} ${end ? styles.popoverEnd : ''}`} role="dialog" aria-label={label}>{children}</div> : null}
    </div>
  );
}

function clipSeconds(clip: NonNullable<TrackAnchor['clip']>): number {
  const version = clip.versions.find((entry) => entry.file === clip.use);
  return Math.round(clip.end ?? version?.seconds ?? clip.plannedSeconds);
}

/** How long after the last key a typed prompt is saved to the track. */
const SAVE_AFTER_MS = 600;

/**
 * A prompt box whose text is saved to the track: on blur, 600 ms after the last key, and when the box goes away.
 * The track's text comes in only when nothing typed is waiting to be saved, so a delivery never overwrites typing.
 */
function useSavedText(saved: string, onSave: (text: string) => void): { text: string; type: (text: string) => void; save: () => void } {
  const [text, setText] = useState(saved);
  const typed = useRef(saved);
  const dirty = useRef(false);
  const timer = useRef<number | null>(null);
  const latest = useRef({ saved, onSave });
  latest.current = { saved, onSave };
  const save = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    const words = typed.current.trim();
    if (words !== latest.current.saved.trim()) latest.current.onSave(words);
  }, []);
  const type = (value: string) => {
    typed.current = value;
    dirty.current = true;
    setText(value);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(save, SAVE_AFTER_MS);
  };
  // The track's text (a delivery, an Undo) replaces the box only when nothing typed is unsaved and it reads differently.
  useEffect(() => {
    if (dirty.current || saved.trim() === typed.current.trim()) return;
    typed.current = saved;
    setText(saved);
  }, [saved]);
  // Leaving the clip or the shot saves what was typed last.
  useEffect(() => save, [save]);
  return { text, type, save };
}

function nearest(values: number[], target: number): number {
  return values.reduce((best, value) => (Math.abs(value - target) < Math.abs(best - target) ? value : best), values[0] ?? target);
}

function formatLength(seconds: number): string {
  return `${String(seconds)} s`;
}
