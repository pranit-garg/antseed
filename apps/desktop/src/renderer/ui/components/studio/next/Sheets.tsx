import { useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button, Modal, Segmented, Switch, TextField } from '@antseed/ui';
import { HugeiconsIcon } from '@hugeicons/react';
import { Attachment01Icon, Cancel01Icon, CheckmarkCircle02Icon, Upload01Icon } from '@hugeicons/core-free-icons';
import { clipIsStale, exportCheck, filmSpans, STUDIO_END_CARD_SECONDS, voiceCaptionLines, type StudioExportOptions, type StudioTrack, type TrackEdit, type TrackLook } from '../../../../../shared/studio-track.js';
import { CLIP_MODELS, SHOT_MODELS } from './catalog';
import { studioNext } from './flags';
import { FILM_STARTS, FRAME_SHAPES, MAX_FILES, addFileLines, estimateHint, estimateLabel, filePathsReadable, pickedFilePath, radioStep, shapeHelp, startBrief, startEstimate, startFacts, type FilmShape, type FilmStart } from './newFilm';
import { fromPriceInline, lineCost, useStudioPrices } from './studioPrices';
import type { StudioSend } from './useStudioSend';
import { formatUsd } from './format';
import { draftCounts, draftTitle, exportButtonLabel, exportTitle } from './library';
import { PanelHeader, TextCanvas } from './Panels';
import { drawEndCard, loadLockup, monoFamily } from './textPictures';
import film from './newFilm.module.scss';
import styles from './next.module.scss';
import panel from './panels.module.scss';

const FORMATS = [
  { id: '16:9', name: 'X and YouTube', meta: '16:9, 1920×1080', w: 64, h: 36 },
  { id: '9:16', name: 'Reels and TikTok', meta: '9:16, 1080×1920', w: 27, h: 48 },
  { id: '1:1', name: 'Square', meta: '1:1, 1080×1080', w: 42, h: 42 },
] as const;

/** Export with a choice of shape, sound, captions and an end card, instead of one fixed file. */
/** Quoting the clips not made yet, from the export dialog: the button's words, the live sum, and the send. */
export type ExportQuote = { label: string; usd: number | null; ask: () => boolean };

type ExportDesignProps = {
  track: StudioTrack;
  onClose: () => void;
  url: (file: string) => string;
  /** Makes one export and resolves with its file, or null when it failed. */
  run: (options: StudioExportOptions) => Promise<string | null>;
  quote?: ExportQuote | null;
  /** Why the chat cannot take the quote request now, or null. */
  quoteReason?: string | null;
  /** Why this computer cannot export at all, or null. */
  toolsMissing?: string | null;
  /** The last export's error, in the editor's words. */
  error?: string;
  /** Asks the agent to remake out-of-date clips; null while it cannot be asked. */
  onUpdate?: ((anchors: string[]) => void) | null;
};

type ExportProps = { track: StudioTrack; onClose: () => void; onExport: (options: StudioExportOptions) => void } & Partial<Omit<ExportDesignProps, 'track' | 'onClose'>>;

export function ExportSheet({ onExport, url, run, ...rest }: ExportProps) {
  return studioNext('design') && url && run
    ? <ExportSheetDesign {...rest} url={url} run={run} />
    : <ExportSheetClassic track={rest.track} onClose={rest.onClose} onExport={onExport} />;
}

function AlertIcon() {
  return (
    <svg className={panel.noticeIcon} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4.5" />
      <path d="M12 15.75h.01" />
    </svg>
  );
}

function Tick() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 14l3.5 3.5L19 6.5" />
    </svg>
  );
}

function SheetNotice({ title, sub = null, role = 'status', children = null }: { title: string; sub?: React.ReactNode; role?: 'status' | 'alert' | 'note'; children?: React.ReactNode }) {
  return (
    <div className={panel.notice} role={role}>
      <AlertIcon />
      <div className={panel.noticeText}>
        <div className={panel.noticeTitle}>{title}</div>
        {sub ? <div className={panel.noticeSub}>{sub}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** One option of the export. A switch that has nothing to act on is disabled, and its line says why. */
function SheetRow({ title, sub, checked, disabled = false, onChange, children = null }: { title: string; sub: React.ReactNode; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className={panel.optRow}>
      <div className={panel.optText}>
        <div className={panel.title}>{title}</div>
        <div className={panel.sub}>{sub}</div>
      </div>
      {children}
      <Switch checked={checked} disabled={disabled} onChange={onChange} label="" ariaLabel={title} className={styles.bareSwitch} />
    </div>
  );
}

/** The end card as the export draws it, at thumbnail size. */
function EndCardThumb() {
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let on = true;
    void loadLockup().then((image) => { if (on) setLogo(image); });
    return () => { on = false; };
  }, []);
  return <TextCanvas className={panel.endThumb} watch={logo ? 'logo' : 'none'} label="End card preview" paint={(context, frame) => drawEndCard(context, frame.width, frame.height, frame.sans, monoFamily(), logo)} />;
}

/** Export (design, card v09): the draft notice first, shot 1 in each shape, several shapes in one go, no Sound switch. */
function ExportSheetDesign({ track, onClose, url, run, quote = null, quoteReason = null, toolsMissing = null, error = '', onUpdate = null }: ExportDesignProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    dialog.current?.focus();
    return () => { live.current = false; };
  }, []);
  const [shapes, setShapes] = useState<string[]>([track.aspectRatio]);
  const [title, setTitle] = useState(true);
  const [captions, setCaptions] = useState(true);
  const [endCard, setEndCard] = useState(true);
  const [progress, setProgress] = useState<{ at: number; of: number; name: string } | null>(null);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [playing, setPlaying] = useState(false);
  const counts = draftCounts(track);
  const draft = counts.missing > 0;
  const hasTitle = track.text.title !== '';
  const captionLines = track.text.captions ? voiceCaptionLines(track).length : 0;
  // The export always uses the mix set in Sound.
  const optionsFor = (shape: string): StudioExportOptions => ({ shape, stills: draft, sound: true, title: title && hasTitle, captions: captions && captionLines > 0, endCard });
  const check = exportCheck(track, optionsFor(shapes[0] ?? track.aspectRatio));
  const staleIds = track.anchors.filter((anchor, index) => anchor.clip !== null && clipIsStale(track, index)).map((anchor) => anchor.id);
  const seconds = Math.round(filmSpans(track, { stills: draft }).reduce((sum, span) => sum + span.seconds, 0) + (endCard ? STUDIO_END_CARD_SECONDS : 0));
  const first = track.anchors.find((anchor) => anchor.image)?.image ?? null;
  const running = progress !== null;
  const blocker = check.blockers[0] ?? null;
  const picked = FORMATS.filter((entry) => shapes.includes(entry.id));
  const lastSaved = saved && saved.length > 0 ? saved[saved.length - 1] ?? null : null;

  const start = async () => {
    const done: string[] = [];
    setSaved(null);
    setPlaying(false);
    for (const [index, entry] of picked.entries()) {
      if (live.current) setProgress({ at: index + 1, of: picked.length, name: entry.name });
      const file = await run(optionsFor(entry.id));
      if (file === null) break;
      done.push(file);
    }
    if (!live.current) return;
    setProgress(null);
    setSaved(done);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const stops = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button, input, video') ?? []).filter((stop) => stop.tabIndex >= 0 && !stop.hasAttribute('disabled'));
    const head = stops[0];
    const tail = stops[stops.length - 1];
    if (!head || !tail) return;
    const at = document.activeElement;
    if (event.shiftKey && (at === head || at === dialog.current)) {
      event.preventDefault();
      tail.focus();
    } else if (!event.shiftKey && at === tail) {
      event.preventDefault();
      head.focus();
    }
  };

  return createPortal(
    <div className={`${film.scrim} ${panel.scrim}`} onKeyDown={onKeyDown} onMouseDown={(event) => { if (event.target === event.currentTarget && !running) onClose(); }}>
      <div ref={dialog} className={`${styles.design} ${panel.dialog}`} role="dialog" aria-modal="true" aria-label={exportTitle(draft)} tabIndex={-1}>
        <PanelHeader title={exportTitle(draft)} sub={<><span className={panel.num}>{seconds}</span> s, MP4, saved to Exports in this film’s folder</>} onClose={onClose} />
        <div className={panel.sheetBody}>
          {toolsMissing ? <SheetNotice role="alert" title="Export and trim need ffmpeg" sub="Install ffmpeg and ffprobe on this computer, then restart the app." /> : null}
          {error ? <SheetNotice role="alert" title="The export did not finish" sub={error} /> : null}
          {blocker && !toolsMissing ? <SheetNotice role="alert" title="This film cannot be exported yet" sub={blocker} /> : null}
          {check.stale.length > 0 ? (
            <SheetNotice title={`${check.stale.join(', ')} ${check.stale.length === 1 ? 'is' : 'are'} out of date`} sub="Made from a picture you have since replaced, or for another join. The export uses them as they are.">
              <button type="button" className={panel.ghost} disabled={!onUpdate || running} onClick={() => onUpdate?.(staleIds)}>Update first</button>
            </SheetNotice>
          ) : null}
          {draft ? (
            <SheetNotice role="note" title={draftTitle(counts.missing, counts.total)} sub="This export is a draft. Clips not made yet show their still picture.">
              {quote ? (
                <button type="button" className={panel.ghost} disabled={quoteReason !== null || running} title={quoteReason ?? 'The agent quotes them in the chat'} onClick={() => { if (quote.ask()) onClose(); }}>
                  {quote.label}
                  {quote.usd !== null ? <span className={panel.about}>about <span className={panel.num}>{formatUsd(quote.usd)}</span></span> : null}
                </button>
              ) : null}
            </SheetNotice>
          ) : null}
          {progress ? (
            <SheetNotice title={`Exporting ${String(progress.at)} of ${String(progress.of)}`} sub={`${progress.name}. This can take a minute.`}>
              <span />
            </SheetNotice>
          ) : null}
          {progress ? (
            <div className={panel.progressBar} role="progressbar" aria-label="Export" aria-valuemin={0} aria-valuemax={progress.of} aria-valuenow={progress.at - 1}>
              <span style={{ width: `${String(Math.round(((progress.at - 0.5) / progress.of) * 100))}%` }} />
            </div>
          ) : null}
          {lastSaved && saved ? (
            <SheetNotice title={`${saved.length === 1 ? '1 file' : `${String(saved.length)} files`} saved`} sub="In Exports in this film’s folder, and under Exports in the Library.">
              <button type="button" className={panel.ghost} aria-expanded={playing} onClick={() => setPlaying(!playing)}>{playing ? 'Hide' : 'Play'}</button>
            </SheetNotice>
          ) : null}
          {lastSaved && playing ? <video className={panel.video} src={url(lastSaved)} controls autoPlay playsInline /> : null}

          <div className={panel.cards} role="group" aria-label="Shapes">
            {FORMATS.map((entry) => {
              const on = shapes.includes(entry.id);
              return (
                <button key={entry.id} type="button" role="checkbox" aria-checked={on} disabled={running} className={panel.card} onClick={() => setShapes(on ? shapes.filter((shape) => shape !== entry.id) : [...shapes, entry.id])}>
                  <span className={panel.zone}>
                    <span className={panel.pv} style={{ width: Math.round((64 * entry.w) / entry.h) }}>
                      {first ? <><img className={panel.pvFill} src={url(first)} alt="" /><img className={panel.pvPic} src={url(first)} alt="" /></> : null}
                    </span>
                  </span>
                  <span className={panel.cardTitle}>{entry.name}</span>
                  <span className={panel.cardSpec}>{entry.meta}</span>
                  <span className={panel.check} aria-hidden="true">{on ? <Tick /> : null}</span>
                </button>
              );
            })}
          </div>

          <SheetRow
            title="Title"
            sub={hasTitle ? <>“{track.text.title}” over the opening, <span className={panel.num}>{track.text.titleSeconds}</span> s</> : 'No title yet. Add one in Text.'}
            checked={title && hasTitle}
            disabled={!hasTitle || running}
            onChange={setTitle}
          />
          <SheetRow
            title="Captions"
            sub={captionLines > 0 ? `${String(captionLines)} ${captionLines === 1 ? 'line' : 'lines'} from the voiceover, drawn into the picture so they show with the sound off` : 'Captions come from the voiceover. Add one in Sound.'}
            checked={captions && captionLines > 0}
            disabled={captionLines === 0 || running}
            onChange={setCaptions}
          />
          <SheetRow title="End card" sub={<><span className={panel.num}>{STUDIO_END_CARD_SECONDS}</span> s at the end. Turn it off for client work.</>} checked={endCard} disabled={running} onChange={setEndCard}>
            <EndCardThumb />
          </SheetRow>
        </div>
        <div className={panel.foot}>
          <span className={panel.num}>{formatUsd(0)}</span>
          <span className={panel.footNote}>Made on your computer</span>
          <div className={panel.footActions}>
            <button type="button" className={panel.ghost} onClick={onClose}>{saved && saved.length > 0 ? 'Close' : 'Cancel'}</button>
            <button type="button" className={panel.green} disabled={running || picked.length === 0 || blocker !== null || toolsMissing !== null} aria-busy={running} onClick={() => { void start(); }}>
              {running ? 'Exporting' : exportButtonLabel(draft, picked.length)}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ExportSheetClassic({ track, onClose, onExport }: { track: StudioTrack; onClose: () => void; onExport: (options: StudioExportOptions) => void }) {
  const [format, setFormat] = useState<string>(track.aspectRatio);
  const [sound, setSound] = useState(true);
  const [title, setTitle] = useState(true);
  const [captions, setCaptions] = useState(true);
  const [endCard, setEndCard] = useState(true);
  const [stills, setStills] = useState(true);
  const empty = track.anchors.filter((anchor, index) => anchor.clip && index < track.anchors.length - 1 && !anchor.clip.use).length;
  const options: StudioExportOptions = { shape: format, stills: empty > 0 && stills, sound, title, captions, endCard };
  const check = exportCheck(track, options);
  const spans = filmSpans(track, { stills: options.stills });
  const seconds = Math.round(spans.reduce((sum, span) => sum + span.seconds, 0) + (endCard ? 2 : 0));
  const hasSound = track.sound.music !== null || track.sound.voice !== null || track.sound.clipSound;
  const soundParts = [track.sound.clipSound ? 'clip sound' : '', track.sound.music ? 'music' : '', track.sound.voice ? 'voiceover' : ''].filter(Boolean);
  const captionLines = voiceCaptionLines(track).length;
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Export the film"
      subtitle={`${String(seconds)} s, saved in this project's exports folder`}
      size="lg"
      footer={
        <div className={styles.sheetFoot}>
          <span className={styles.muted}>{check.blockers[0] ?? 'Free: made on your Mac, nothing is paid.'}</span>
          <span className={styles.formRow}>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="brand" disabled={check.blockers.length > 0} onClick={() => onExport(options)}>Export {FORMATS.find((entry) => entry.id === format)?.name ?? ''}</Button>
          </span>
        </div>
      }
    >
      <div className={styles.formStack}>
        <div className={styles.formats} role="radiogroup" aria-label="Shape">
          {FORMATS.map((entry) => (
            <button key={entry.id} type="button" role="radio" aria-checked={format === entry.id} className={styles.format} onClick={() => setFormat(entry.id)}>
              <span className={styles.formatShape}><span style={{ width: entry.w, height: entry.h }} /></span>
              <span className={styles.formatName}>{entry.name}</span>
              <span className={styles.formatMeta}>{entry.meta}{entry.id !== track.aspectRatio ? ', whole picture on a soft fill' : ', as made'}</span>
            </button>
          ))}
        </div>
        <div className={styles.optionRows}>
          {empty > 0 ? (
            <OptionRow title={`Fill the ${String(empty)} empty ${empty === 1 ? 'clip' : 'clips'} with their pictures`} detail="Exports a draft now: each empty clip shows its shot's picture for its planned length." checked={stills} onChange={setStills} />
          ) : null}
          <OptionRow title="Sound" detail={hasSound && soundParts.length > 0 ? `${soundParts.join(', ').replace(/^./, (c) => c.toUpperCase())}, mixed as set in Sound` : 'Nothing to mix yet: add music or a voiceover in Sound'} checked={sound} onChange={setSound} />
          <OptionRow title="Title" detail={track.text.title ? `“${track.text.title}” over the opening, ${String(track.text.titleSeconds)} s` : 'No title yet: add one in Text'} checked={title && track.text.title !== ''} onChange={setTitle} />
          <OptionRow title="Captions in the picture" detail={captionLines > 0 && track.text.captions ? `${String(captionLines)} lines from the voiceover, burned in so they show with the sound off` : 'Captions come from the voiceover\'s words'} checked={captions && captionLines > 0 && track.text.captions} onChange={setCaptions} />
          <OptionRow title="End card" detail="2 s at the end, in the film's shape" checked={endCard} onChange={setEndCard} />
        </div>
        {endCard ? (
          <div className={styles.endCard}>
            <span className={styles.endCardFrame}><span><b>Made with Antseed Studio</b>antseed.com</span></span>
            <span className={styles.muted}>The last frame of the film. Turn it off for client work.</span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function OptionRow({ title, detail, checked, onChange }: { title: string; detail: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className={styles.optionRow}>
      <span className={styles.optionText}><span>{title}</span><span>{detail}</span></span>
      <Switch checked={checked} onChange={onChange} label="" ariaLabel={title} />
    </div>
  );
}

/** Looks the picker offers, with the words that go into each prompt. Samples are Shot 1 redrawn by the agent. */
export const LOOK_PRESETS: TrackLook[] = [
  { name: 'Watercolor storybook', words: 'soft watercolor storybook illustration, ink outlines, warm paper texture, gentle light', sample: null },
  { name: 'Claymation', words: 'claymation, handmade plasticine models, visible fingerprints, miniature set, soft studio light', sample: null },
  { name: 'Anime', words: 'anime film still, clean cel shading, painted backgrounds, crisp line art', sample: null },
  { name: 'Cinematic', words: 'cinematic live-action film still, anamorphic lens, shallow depth of field, natural color grade', sample: null },
  { name: 'Paper cut', words: 'layered paper cut-out art, craft paper textures, soft shadows between layers', sample: null },
  { name: 'Ink, one color', words: 'single-color ink drawing, bold brush strokes, cream paper, one accent color', sample: null },
];

/** The image model a look sample is asked for with: Nano Banana 2. Its price comes from the live model list. */
const SAMPLE_MODEL = SHOT_MODELS[0]!;

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** One look for the whole film: every new shot and clip is asked for in it, so the film stays one piece. */
export function LookPicker({ track, url, busy, onEdit, onImport, send, asked, onAsked, onClose }: {
  track: StudioTrack;
  url: (file: string) => string;
  busy: boolean;
  onEdit: (edit: TrackEdit) => void;
  onImport: () => Promise<string[]>;
  /** Sends one message to the project chat, and says why it cannot right now. */
  send: StudioSend;
  /** Looks whose samples were asked for in the chat and have not landed yet. */
  asked: readonly string[];
  onAsked: (names: string[]) => void;
  onClose: () => void;
}) {
  const current = track.look;
  const looks = LOOK_PRESETS.map((preset) => {
    const sample = track.looks.find((entry) => entry.name.toLowerCase() === preset.name.toLowerCase());
    return sample ? { ...preset, ...sample, words: sample.words || preset.words } : preset;
  });
  // Samples the agent drew of looks the presets don't name are offered too.
  for (const extra of track.looks) if (!looks.some((entry) => entry.name.toLowerCase() === extra.name.toLowerCase())) looks.push(extra);
  if (current && !looks.some((entry) => entry.name.toLowerCase() === current.name.toLowerCase())) looks.unshift(current);
  const [picked, setPicked] = useState<string>(current?.name ?? '');
  const chosen = looks.find((entry) => entry.name === picked) ?? null;
  const first = track.anchors.find((anchor) => anchor.image);
  // A look whose sample was asked for is not offered again until it lands, or the wait for it is over.
  const missing = looks.filter((entry) => !entry.sample && entry.name !== current?.name && !asked.includes(entry.name));
  // One image at the lowest seller, from the live model list. Null while it lists none, and then no figure is shown.
  const prices = useStudioPrices();
  const sampleUsd = prices.image(SAMPLE_MODEL.id);
  // The newest send, for when the file picker answers: the agent may have started working while it was open.
  const sendNow = useRef(send);
  sendNow.current = send;
  // A picture imported for "Match a picture" whose request the chat did not take. The next press sends it, with no second import.
  const [held, setHeld] = useState<string | null>(null);
  const match = (file: string) => {
    if (sendNow.current.send(`Please describe the look of the picture ${file} in under 30 words (style, medium, light, colour) and save it as the film look, with that picture as its sample. It is free: no new image.`)) onClose();
    else setHeld(file);
  };
  const shots = track.anchors.filter((anchor) => anchor.image).length;
  const isCurrent = (picked === '' && current === null) || (current !== null && picked === current.name);
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Film look"
      subtitle="New shots and clips are made in this look. Each sample is Shot 1 redrawn."
      size="xl"
      footer={
        <div className={styles.sheetFoot}>
          <span className={styles.formRow}>
            <Button size="sm" variant="ghost" disabled={busy || send.blocked !== null} leadingIcon={<HugeiconsIcon icon={Upload01Icon} size={14} strokeWidth={1.8} />} onClick={() => { if (held) match(held); else void onImport().then((files) => { const file = files[0]; if (file) match(file); }); }}>{held ? 'Match the picture you picked' : 'Match a picture'}</Button>
            {missing.length > 0 && first ? (
              <Button size="sm" variant="outline" disabled={busy || send.blocked !== null} onClick={() => { if (send.send([
                `Please make look samples: redraw Shot 1 (${first.image ?? ''}) in each of these ${String(missing.length)} looks with ${SAMPLE_MODEL.name} (${SAMPLE_MODEL.id}), one image each at the film's frame shape.`,
                ...missing.map((entry) => `- ${entry.name}: ${entry.words} → looks/${slug(entry.name)}.png`),
                'Quote the total first. Then deliver them as one look-samples edit, as the antseed-studio skill says.',
              ].join('\n'))) { onAsked(missing.map((entry) => entry.name)); onClose(); } }}>Make {missing.length === 1 ? '1 sample' : `${String(missing.length)} samples`}, {fromPriceInline(lineCost(sampleUsd, missing.length))}</Button>
            ) : null}
            {send.reason ? <span className={styles.fine}>{send.reason}</span> : null}
          </span>
          <span className={styles.formRow}>
            {chosen && !isCurrent && shots > 0 ? <Button variant="outline" disabled={busy || send.blocked !== null} onClick={() => { if (send.send(`Please redraw all ${String(shots)} shots in the ${chosen.name} look (${chosen.words}), keeping what each shows. Quote first.`)) onClose(); }}>Redraw all {shots} shots, {fromPriceInline(lineCost(sampleUsd, shots))}</Button> : null}
            <Button disabled={busy} onClick={() => { if (!isCurrent) onEdit({ type: 'look', look: chosen ? { name: chosen.name, words: chosen.words, sample: chosen.sample } : null }); onClose(); }}>{isCurrent ? 'Keep this look' : chosen ? 'Use for new shots' : 'Use no set look'}</Button>
          </span>
        </div>
      }
    >
      <div className={styles.looks} role="radiogroup" aria-label="Look">
        <button type="button" role="radio" aria-checked={picked === ''} className={styles.look} onClick={() => setPicked('')}>
          {first?.image ? <img src={url(first.image)} alt="" /> : <span className={styles.lookEmpty}>No shots yet</span>}
          <span className={styles.lookName}>
            As the shots are now
            {current === null ? <span className={`${styles.tag} ${styles.tagGreen}`}>Your film now</span> : null}
          </span>
        </button>
        {looks.map((entry) => (
          <button key={entry.name} type="button" role="radio" aria-checked={picked === entry.name} className={styles.look} onClick={() => setPicked(entry.name)} title={entry.words}>
            {entry.sample ? <img src={url(entry.sample)} alt="" /> : <span className={styles.lookEmpty}>{asked.includes(entry.name) ? 'Sample asked for' : 'No sample yet'}<br />{entry.words.split(',')[0]}</span>}
            <span className={styles.lookName}>
              {entry.name}
              {current?.name === entry.name ? <span className={`${styles.tag} ${styles.tagGreen}`}>Your film now</span> : picked === entry.name ? <HugeiconsIcon icon={CheckmarkCircle02Icon} size={15} strokeWidth={1.8} /> : null}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

const STARTS = [
  { id: 'launch', name: 'Launch film', meta: '30 s, 6 shots, 16:9', shape: '16:9' },
  { id: 'explainer', name: 'Explainer', meta: '60 s, 10 shots, voiceover, 16:9', shape: '16:9' },
  { id: 'ad', name: 'Vertical ad', meta: '15 s, 4 shots, captions, 9:16', shape: '9:16' },
  { id: 'story', name: 'Short story', meta: '45 s, 8 shots, 16:9', shape: '16:9' },
] as const;

type NewFilmProps = {
  onClose: () => void;
  onCreate: (name: string, idea: string, shape: '16:9' | '9:16' | '1:1', start: string) => void;
  /** Where a picked file is on this Mac (Electron's webUtils.getPathForFile, once the preload offers it). Without it, File.path is read. */
  pathOf?: (file: File) => string | null;
};

/**
 * A new film starts from an idea: the agent answers with a shot plan and its prices, and makes nothing yet.
 * With the 'design' test switch on it is the idea-first dialog of card v08; with it off, today's dialog.
 */
export function NewFilmDialog(props: NewFilmProps) {
  const design = studioNext('design');
  return design ? <NewFilmDialogDesign {...props} /> : <NewFilmDialogClassic {...props} />;
}

/** Today's dialog, as it is with the 'design' switch off. */
function NewFilmDialogClassic({ onClose, onCreate }: NewFilmProps) {
  const [name, setName] = useState('');
  const [idea, setIdea] = useState('');
  const [start, setStart] = useState<string>('launch');
  const [shape, setShape] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const template = STARTS.find((entry) => entry.id === start);
    if (name.trim()) onCreate(name.trim(), idea.trim(), shape, template ? `${template.name} (${template.meta})` : '');
  };
  return (
    <Modal isOpen onClose={onClose} title="New film" size="md">
      <form className={styles.formStack} onSubmit={submit}>
        <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Lighthouse in a storm" maxLength={120} autoFocus />
        <label style={{ display: 'grid' }}>
          <span className={styles.fieldLabel}>What is it about?</span>
          <textarea className={styles.prompt} rows={3} value={idea} onChange={(event) => setIdea(event.target.value)} placeholder="A keeper climbs the lighthouse as the storm hits, and the light comes on just in time. Moody, painted look." />
        </label>
        <div>
          <p className={styles.fieldLabel}>Start from</p>
          <div className={styles.starts} role="radiogroup" aria-label="Start from">
            {STARTS.map((entry) => (
              <button key={entry.id} type="button" role="radio" aria-checked={start === entry.id} className={styles.start} onClick={() => { setStart(entry.id); setShape(entry.shape); }}>
                <span>{entry.name}</span>
                <span>{entry.meta}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className={styles.fieldLabel}>Frame shape</p>
          <Segmented label="Frame shape" value={shape} onChange={setShape} options={[{ value: '16:9', label: '16:9 wide' }, { value: '9:16', label: '9:16 tall' }, { value: '1:1', label: '1:1 square' }]} />
        </div>
        <div className={styles.sheetFoot}>
          <span className={styles.muted}>The agent sends a shot plan with prices. You approve every price before anything is spent.</span>
          <span className={styles.formRow}>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!name.trim()}>Create and plan</Button>
          </span>
        </div>
      </form>
    </Modal>
  );
}

/** The outline of each frame shape, drawn in a 24 box and shown at 16 px. */
const SHAPE_GLYPHS: Record<FilmShape, { x: number; y: number; width: number; height: number }> = {
  '16:9': { x: 0.75, y: 5.25, width: 22.5, height: 12 },
  '9:16': { x: 5.25, y: 0.75, width: 12, height: 22.5 },
  '1:1': { x: 3.75, y: 3.75, width: 16.5, height: 16.5 },
};

function ShapeGlyph({ shape }: { shape: FilmShape }) {
  const box = SHAPE_GLYPHS[shape];
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x={box.x} y={box.y} width={box.width} height={box.height} rx="2.25" />
    </svg>
  );
}

/** Arrow keys in a radio group: pick the next one and move the focus to it. */
function moveRadio(event: KeyboardEvent<HTMLButtonElement>, index: number, count: number, pick: (next: number) => void) {
  const next = radioStep(index, event.key, count);
  if (next === null) return;
  event.preventDefault();
  pick(next);
  event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
}

const ATTACH_LABEL = 'Add a logo, a screenshot or another file';

/** Card v08: the idea first, a live estimate on each start, the frame shape with where it is for, the name last and optional. */
function NewFilmDialogDesign({ onClose, onCreate, pathOf }: NewFilmProps) {
  // The sentence about other shapes is only true where the export sheet offers them.
  const reframe = studioNext('export');
  const [idea, setIdea] = useState('');
  const [start, setStart] = useState<string>('launch');
  const [shape, setShape] = useState<FilmShape>('16:9');
  const [name, setName] = useState('');
  const [fileNote, setFileNote] = useState('');
  const id = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const ideaBox = useRef<HTMLTextAreaElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);

  // Estimates use the first picture model and the first clip model of the catalog, at the lowest seller's live price.
  const prices = useStudioPrices();
  const pictureModel = SHOT_MODELS[0];
  const clipModel = CLIP_MODELS[0];
  const pictureUsd = pictureModel ? prices.image(pictureModel.id) : null;
  const clipRate = clipModel ? prices.video(clipModel.id) : null;
  const hint = pictureModel && clipModel ? estimateHint(pictureModel.name, clipModel.name) : undefined;

  // The paperclip only shows when the app can say where a picked file is.
  const canAttach = pathOf !== undefined || filePathsReadable(typeof File === 'undefined' ? null : File.prototype);
  const ready = idea.trim() !== '';
  const shapeAt = Math.max(0, FRAME_SHAPES.findIndex((entry) => entry.value === shape));

  // Typing starts in the idea; closing gives the focus back to where it was.
  useEffect(() => {
    const before = document.activeElement;
    ideaBox.current?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);

  // The idea box grows with its words, up to the height the stylesheet allows.
  useLayoutEffect(() => {
    const box = ideaBox.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${String(box.scrollHeight)}px`;
  }, [idea]);

  const plan = () => {
    if (!ready) {
      ideaBox.current?.focus();
      return;
    }
    onCreate(name.trim(), idea.trim(), shape, startBrief(FILM_STARTS.find((entry) => entry.id === start) ?? null));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    plan();
  };
  const pickStart = (entry: FilmStart | null) => {
    setStart(entry?.id ?? '');
    if (entry) setShape(entry.shape);
  };
  const addFiles = (files: File[]) => {
    if (files.length === 0) return;
    const paths = files.map((file) => pickedFilePath(file, pathOf)).filter((path): path is string => path !== null);
    const next = addFileLines(idea, paths);
    if (next === idea) {
      setFileNote(paths.length === 0 ? 'That file could not be added.' : `Up to ${String(MAX_FILES)} files, each one once.`);
    } else {
      setIdea(next);
      setFileNote('');
    }
    ideaBox.current?.focus();
  };
  const dropFiles = (event: DragEvent<HTMLDivElement>) => {
    if (!canAttach || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (event.type === 'drop') addFiles(Array.from(event.dataTransfer.files));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      plan();
      return;
    }
    if (event.key !== 'Tab') return;
    // Tab stays inside the dialog.
    const stops = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button, textarea, input') ?? []).filter((stop) => stop.tabIndex >= 0);
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return;
    const at = document.activeElement;
    if (event.shiftKey && (at === first || at === dialog.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && at === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      className={film.scrim}
      onKeyDown={onKeyDown}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        // A stray click outside does not throw away what was typed.
        if (idea.trim() === '' && name.trim() === '') onClose();
      }}
    >
      <div ref={dialog} className={film.dialog} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}>
        <h2 id={`${id}-title`} className={film.title}>New film</h2>
        <button type="button" className={film.close} aria-label="Close" onClick={onClose}>
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.5} />
        </button>
        <form onSubmit={submit} noValidate>
          <div className={film.group}>
            <label className={film.label} htmlFor={`${id}-idea`}>What is the film about?</label>
            <div className={film.idea} onDragOver={dropFiles} onDrop={dropFiles}>
              <textarea
                ref={ideaBox}
                id={`${id}-idea`}
                className={film.ideaText}
                rows={2}
                value={idea}
                onChange={(event) => setIdea(event.target.value)}
                placeholder="What happens, who is in it, how it should look"
              />
              {canAttach ? (
                <div
                  className={film.ideaBar}
                  onMouseDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    event.preventDefault();
                    ideaBox.current?.focus();
                  }}
                >
                  <button type="button" className={film.attach} aria-label={ATTACH_LABEL} title={ATTACH_LABEL} onClick={() => filePicker.current?.click()}>
                    <HugeiconsIcon icon={Attachment01Icon} size={16} strokeWidth={1.5} />
                  </button>
                  <input
                    ref={filePicker}
                    type="file"
                    multiple
                    hidden
                    tabIndex={-1}
                    onChange={(event) => {
                      addFiles(Array.from(event.target.files ?? []));
                      event.target.value = '';
                    }}
                  />
                </div>
              ) : null}
            </div>
            <p className={film.note} role="status">{fileNote}</p>
          </div>

          <div className={film.group}>
            <div className={film.label}>
              <span id={`${id}-start`}>Start from</span>
              <span className={film.aside} aria-live="polite">{start === '' ? 'The agent picks length and shots' : ''}</span>
            </div>
            <div className={film.starts} role="radiogroup" aria-labelledby={`${id}-start`}>
              {FILM_STARTS.map((entry, index) => {
                const on = start === entry.id;
                const estimate = estimateLabel(startEstimate(entry, pictureUsd, clipRate));
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on || (start === '' && index === 0) ? 0 : -1}
                    className={film.start}
                    title={estimate ? hint : undefined}
                    onClick={() => pickStart(on ? null : entry)}
                    onKeyDown={(event) => moveRadio(event, index, FILM_STARTS.length, (next) => pickStart(FILM_STARTS[next] ?? null))}
                  >
                    <span className={film.startTop}>
                      <span className={film.startName}>{entry.name}</span>
                      {estimate ? <span className={film.estimate}>{estimate}</span> : null}
                    </span>
                    <span className={film.startFacts}>{startFacts(entry)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={film.group}>
            <div className={film.label}>
              <span id={`${id}-shape`}>Frame shape</span>
            </div>
            <div className={film.shapes} role="radiogroup" aria-labelledby={`${id}-shape`} aria-describedby={`${id}-shape-help`}>
              <span className={film.thumb} style={{ transform: `translateX(${String(shapeAt * 100)}%)` }} aria-hidden="true" />
              {FRAME_SHAPES.map((entry, index) => (
                <button
                  key={entry.value}
                  type="button"
                  role="radio"
                  aria-checked={shape === entry.value}
                  tabIndex={shape === entry.value ? 0 : -1}
                  className={film.shape}
                  onClick={() => setShape(entry.value)}
                  onKeyDown={(event) => moveRadio(event, index, FRAME_SHAPES.length, (next) => {
                    const to = FRAME_SHAPES[next];
                    if (to) setShape(to.value);
                  })}
                >
                  <ShapeGlyph shape={entry.value} />
                  {entry.label}
                </button>
              ))}
            </div>
            <p id={`${id}-shape-help`} className={film.help}>{shapeHelp(shape, reframe)}</p>
          </div>

          <div className={film.group}>
            <label className={film.label} htmlFor={`${id}-name`}>
              <span>Name</span>
              <span className={film.aside}>Optional</span>
            </label>
            <input
              id={`${id}-name`}
              className={film.input}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Named from your idea if left empty"
              maxLength={120}
              autoComplete="off"
            />
          </div>

          <div className={film.foot}>
            <p className={film.footNote}>You approve every price before anything is spent.</p>
            <div className={film.actions}>
              <button type="button" className={film.cancel} onClick={onClose}>Cancel</button>
              <button type="submit" className={film.plan} aria-disabled={!ready} title={ready ? undefined : 'Describe the film first'}>Plan this film</button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
