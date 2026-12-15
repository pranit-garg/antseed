import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ActionMenu, Button, ConfirmDialog, IconButton, Modal, Segmented, TextField } from '@antseed/ui';
import { HugeiconsIcon } from '@hugeicons/react';
import { Add01Icon, Download01Icon, Folder01Icon, MoreHorizontalIcon, MusicNote01Icon, PlayIcon, Redo02Icon, StopIcon, TextFontIcon, Undo02Icon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { STUDIO_MEDIA_TOOLS_MISSING, studioMediaKind, sumStudioCost, type StudioProjectDetail } from '../../../../shared/studio.js';
import {
  anchorName,
  clipName,
  clipPlaySeconds,
  clipsTouching,
  clipStaleReason,
  clipState,
  exportCheck,
  filmSpans,
  MAX_CLIP_SECONDS,
  MIN_CLIP_SECONDS,
  sceneRuns,
  shotTitle,
  STUDIO_ASPECT_RATIOS,
  trackRuntime,
  type SceneRun,
  type StudioEditResult,
  type StudioExportOptions,
  type StudioLibraryItem,
  type StudioTrack,
  type TrackAnchor,
  type TrackEdit,
} from '../../../../shared/studio-track.js';
import { formatStudioUsd, studioFileUrl } from '../../../modules/studio/board-view';
import { clipPlayerKey, clipRequestMessage, formatSeconds, formatTimecode, liveSelection, selectionContext, type TrackSelection } from '../../../modules/studio/track-view';
import type { HeldSend } from '../../../modules/studio/open-project';
import type { ChatContext } from '../views/ChatView';
import { FilmPlayer } from './FilmPlayer';
import { STUDIO_NEXT_FLAGS, STUDIO_NEXT_LABELS, setStudioNext, studioDemo, studioNext, studioNextAny, studioTestBuild } from './next/flags';
import { Composer, type ClipChoice } from './next/Composer';
import { TakeCompare, Takes } from './next/Takes';
import { useStudioSend, type StudioSend } from './next/useStudioSend';
import { ClipStage, makingNow, MakingStage, TileMaking, ToolbarMaking, useTicking, type Making } from './next/Progress';
import { menuHandlers, StudioMenu, Timeline } from './next/Timeline';
import { pendingPriceForClip, usePendingQuote } from './next/pendingQuote';
import { addShotMessage, clipMenuItems, dockStore, PLAN_FRAMES, readDockView, saveDockView, storyCells, tagTitle, type StoryCell, type StudioMenuItem } from './next/storyboard';
import { CastPanel, LibraryPanel, SoundPanel, TextOverlay, TextPanel } from './next/Panels';
import { ExportSheet, LookPicker } from './next/Sheets';
import { FilmPreview, FilmStage, Transport } from './next/Player';
import { spaceBelongsTo, usePlayback } from './next/usePlayback';
import { drawTextPictures } from './next/textPictures';
import { formatClock, formatSeconds as formatLength, formatUsd, joinFacts } from './next/format';
import { CLIP_MODELS } from './next/catalog';
import { setStudioChatChips } from './next/chatChips';
import { clipCost, useStudioPrices } from './next/studioPrices';
import { clipsMadeLabel, filmChips, filmCounts, lowestCost, missingEstimate, quoteButtonLabel, quoteRequest, slotsSeconds, trackSlots } from './next/filmCard';
import editorStyles from './next/editor.module.scss';
import nextStyles from './next/next.module.scss';
import styles from './TrackEditor.module.scss';

/** Redo, as the bridge takes it. Typed through unknown so this file compiles before the shared edit type lists it. */
const REDO_EDIT = { type: 'redo' } as unknown as TrackEdit;

const FILE_DRAG = 'application/x-antseed-studio-file';

/** Clips being made now (test feature: progress), for the storyboard tiles. */
const MakingContext = createContext<Making[]>([]);
const SHOT_DRAG = 'application/x-antseed-studio-shot';

type Selection = TrackSelection | null;

/** The settings card's wrapper takes no room of its own while it is shown; while the film plays it is hidden. */
const COMPOSER_SHOWN = { display: 'contents' } as const;

/** A clip nothing was picked for yet in the settings card. */
const NO_CHOICE: ClipChoice = {};

/** How long a clip asked for shows as updating before its Update button comes back. Look samples asked for wait as long. */
const UPDATE_WAIT_MS = 30 * 60 * 1000;

/** The agent was asked to remake this clip and has not delivered it yet. */
function clipUpdating(anchor: TrackAnchor): boolean {
  const asked = anchor.clip?.requestedAt;
  return asked !== null && asked !== undefined && Date.now() - asked < UPDATE_WAIT_MS;
}

type Props = {
  detail: StudioProjectDetail & { track: StudioTrack };
  canSend: boolean;
  /**
   * Called when a request starts, before its edit is saved. What it returns
   * sends the request, or drops it if the user has moved on to another
   * project or chat by then.
   */
  beginSend: () => HeldSend;
  /** The selection, for the chip in the chat composer, and the selection it is for. */
  onContext: (context: ChatContext | null, selection: TrackSelection | null) => void;
  onChanged: () => void;
};

export function TrackEditor({ detail, canSend, beginSend, onContext, onChanged }: Props) {
  const projectId = detail.project.id;
  const [track, setTrack] = useState(detail.track);
  const [chosen, setSelection] = useState<Selection>(null);
  const [time, setTime] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [replacing, setReplacing] = useState<{ anchor: string; file: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [confirmExport, setConfirmExport] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Design: the take playing beside the one in use. Looking at a take never changes the track.
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  // Studio test features (next/flags.ts): each one is off unless its flag is on.
  const demo = studioDemo();
  // The 11 Dec design system (card v10): one look, plain words, one number format. Off unless its switch is on.
  const [transportSlot, setTransportSlot] = useState<HTMLDivElement | null>(null);
  const design = studioNext('design');
  const iconStroke = design ? 1.5 : 1.8;
  const [panel, setPanel] = useState<'sound' | 'text' | 'cast' | null>(demo.has('sound') ? 'sound' : demo.has('text-panel') ? 'text' : demo.has('cast') ? 'cast' : null);
  const [sheet, setSheet] = useState<'export' | 'look' | null>(demo.has('export') ? 'export' : demo.has('look') ? 'look' : null);
  // Design: Storyboard first, then the view this film was last left on.
  const rememberView = design && studioNext('timeline');
  const [view, setView] = useState<'storyboard' | 'timeline'>(() => (rememberView ? readDockView(dockStore(), String(projectId)) ?? 'storyboard' : studioNext('timeline') ? 'timeline' : 'storyboard'));
  const viewFilm = useRef(projectId);
  useEffect(() => {
    if (!rememberView) return;
    if (viewFilm.current !== projectId) {
      viewFilm.current = projectId;
      setView(readDockView(dockStore(), String(projectId)) ?? 'storyboard');
      return;
    }
    saveDockView(dockStore(), String(projectId), view);
  }, [rememberView, projectId, view]);
  // What was picked for each clip in the settings card (model, camera move, takes), by anchor id: it survives Play and a look at another shot.
  const [choices, setChoices] = useState<ReadonlyMap<string, ClipChoice>>(() => new Map());
  // Look samples asked for in the chat, by look name, and when: their tiles say so until the samples land.
  const [samplesAsked, setSamplesAsked] = useState<ReadonlyMap<string, number>>(() => new Map());
  const libraryRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (libraryOpen) libraryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [libraryOpen]);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  // The file on disk wins whenever it changes, for example after the agent delivers a clip.
  useEffect(() => { setTrack(detail.track); }, [detail.track]);
  // Play stops once nothing is left to play (an Undo can take the last clip away), so no later clip starts on its own.
  // With sound or text on, the film plays as the export makes it: empty clips show their shot's picture.
  const draftPlayback = studioNext('sound') || studioNext('text');
  const hasPlayable = draftPlayback ? filmSpans(track, { stills: true }).length > 0 : track.anchors.some((anchor) => anchor.clip?.use);
  useEffect(() => { if (playing && !hasPlayable) setPlaying(false); }, [playing, hasPlayable]);

  const url = (file: string) => studioFileUrl(projectId, file, detail.files[file]);
  // A shot an Undo took away is no longer selected, so no control acts on it.
  const selection = liveSelection(track, chosen);
  useEffect(() => { if (chosen && !selection) setSelection(null); }, [chosen, selection]);
  const selected = selection ? track.anchors.find((anchor) => anchor.id === selection.anchor) ?? null : null;
  const selectedIndex = selected ? track.anchors.indexOf(selected) : -1;
  // Play goes back to the film.
  useEffect(() => { if (playing) setPreviewFile(null); }, [playing]);
  // A new take lands in the film; the take it replaced opens beside it to compare (design).
  const selectedClip = selection?.clip ? selected?.clip ?? null : null;
  const selectedClipId = selectedClip?.id ?? null;
  const selectedUse = selectedClip?.use ?? null;
  const selectedTakes = selectedClip?.versions.length ?? 0;
  const takesSeen = useRef<{ clip: string; use: string | null; count: number } | null>(null);
  useEffect(() => {
    const seen = takesSeen.current;
    if (design && seen && seen.clip === selectedClipId && seen.use !== null && selectedUse !== null && seen.use !== selectedUse && selectedTakes > seen.count) setPreviewFile(seen.use);
    takesSeen.current = selectedClipId !== null ? { clip: selectedClipId, use: selectedUse, count: selectedTakes } : null;
  }, [design, selectedClipId, selectedUse, selectedTakes]);

  // What is selected travels with the next chat message, as a chip.
  useEffect(() => {
    if (!selection || !selected) {
      onContext(null, null);
      return;
    }
    const context = selectionContext(track, selection, time, design);
    const thumbnail = selected.image ? url(selected.image) : null;
    onContext(context ? { ...context, thumbnail } : null, selection);
  }, [selection, track, time]); // eslint-disable-line react-hooks/exhaustive-deps

  function select(next: Selection) {
    setPlaying(false);
    setTime(null);
    setPreviewFile(null);
    setSelection(next);
  }

  // Dismiss leaves the track alone: the next read shows the notices gone.
  async function dismissNotices(): Promise<void> {
    await window.antseedDesktop?.studioEdit?.(projectId, { type: 'dismiss-notices' })?.catch(() => null);
    onChanged();
  }

  async function edit(change: TrackEdit): Promise<StudioEditResult | null> {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await window.antseedDesktop?.studioEdit?.(projectId, change);
      if (!result?.ok || !result.data) throw new Error(result?.error ?? 'Restart the desktop to edit the track.');
      if (mounted.current) {
        setTrack(result.data.track);
        if (result.data.message) setMessage(result.data.message);
      }
      onChanged();
      return result.data;
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
      return null;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function exportFilm(options?: StudioExportOptions) {
    setExporting(true);
    try {
      // The title, captions and end card go as pictures drawn here, so they work with any ffmpeg build.
      const text = await drawTextPictures(track, options ?? {}).catch(() => null);
      await edit(text ? { type: 'export', options: { ...options, text } } : options ? { type: 'export', options } : { type: 'export' });
    } finally {
      if (mounted.current) setExporting(false);
    }
  }

  /** Replacing an image the clips around it were made from asks first. */
  function replaceImage(anchorId: string, file: string, source: StudioTrack = track) {
    const anchor = source.anchors.find((entry) => entry.id === anchorId);
    if (!anchor || anchor.image === file) return;
    if (clipsTouching(source, anchorId, file).length > 0) setReplacing({ anchor: anchorId, file });
    else void edit({ type: 'set-image', anchor: anchorId, file });
  }

  /** An upload for one shot goes through the same check as a picture from the library. */
  async function uploadFor(anchorId: string) {
    const result = await edit({ type: 'import', anchor: anchorId });
    const file = result?.imported?.[0];
    if (result && file) replaceImage(anchorId, file, result.track);
  }

  async function insertImage(file: string) {
    const index = selected ? selectedIndex + 1 : track.anchors.length;
    const result = await edit({ type: 'add-anchor', index, file });
    const added = result?.track.anchors[index];
    if (added) select({ anchor: added.id, clip: false });
  }

  async function addAtEnd(scene: 'continue' | 'new', file: string | null = null) {
    const result = await edit({ type: 'add-anchor', index: track.anchors.length, file, scene });
    const added = result?.track.anchors.at(-1);
    if (added) select({ anchor: added.id, clip: false });
  }

  /**
   * The user moved on before the request reached the chat: the clips are no longer marked as asked for,
   * so Update shows again. Sent even after the editor closed.
   */
  function withdraw(asked: StudioTrack, anchorIds: string[]) {
    const at = asked.anchors.find((anchor) => anchor.id === anchorIds[0])?.clip?.requestedAt;
    if (at) void window.antseedDesktop?.studioEdit?.(projectId, { type: 'withdraw-request', clips: anchorIds, at })?.catch(() => null);
  }

  /** Update asks the project agent to remake out-of-date clips. It quotes in chat first, as for every clip. */
  async function updateClips(anchorIds: string[]) {
    if (!canSend || anchorIds.length === 0) return;
    const request = beginSend();
    const asked = await edit({ type: 'request', clips: anchorIds, images: [] });
    if (!asked) return;
    if (!request.still()) {
      withdraw(asked.track, anchorIds);
      return;
    }
    request.send(clipRequestMessage(asked.track, anchorIds));
    if (!mounted.current) return;
    // The selection goes with the reply to the quote, so it names this clip, or nothing for several.
    const only = anchorIds.length === 1 ? anchorIds[0]! : null;
    select(only ? { anchor: only, clip: true } : null);
  }

  const check = exportCheck(track);
  const outOfDate = track.anchors.filter((anchor, index) => anchor.clip && clipState(track, index) === 'stale');
  const waiting = outOfDate.filter(clipUpdating);
  const toUpdate = outOfDate.filter((anchor) => !clipUpdating(anchor));
  const onUpdate = canSend && !busy ? (anchorIds: string[]) => { void updateClips(anchorIds); } : null;
  const runtime = trackRuntime(track);
  const spent = sumStudioCost(track.spent);
  const notices = [...(detail.trackError ? [`${detail.trackError}.`] : []), ...detail.notices];
  // Trim and export run ffmpeg, which the desktop does not ship.
  const toolsMissing = detail.mediaTools ? null : STUDIO_MEDIA_TOOLS_MISSING;
  const exportBlocker = toolsMissing ?? check.blockers[0] ?? null;
  const ticking = useTicking((detail.jobs?.length ?? 0) > 0);
  const making = makingNow(track, detail.jobs, ticking);
  /** Pictures picked from disk into the project (cast, a look to match), without placing them on the storyboard. */
  const importPictures = async (): Promise<string[]> => (await edit({ type: 'import' }))?.imported ?? [];
  const selectedMaking = selection?.clip && selected ? making.find((entry) => entry.anchor === selected.id) ?? null : null;
  const comparing = design && !playing && previewFile !== null && selectedClip !== null && selectedClip.use !== null && selectedClip.use !== previewFile
    && selectedClip.versions.some((version) => version.file === previewFile) ? previewFile : null;
  /** Sends one message to the project chat. False when the chat did not take it. */
  const sendToChat = (text: string): boolean => {
    if (!canSend) return false;
    const request = beginSend();
    if (!request.still()) return false;
    request.send(text);
    return true;
  };
  // What the settings card, the panels and the look sheet send through: it also says why the chat cannot take a message now.
  const studioSend = useStudioSend({ canSend, deliver: sendToChat });
  // The film card (design): one length for the film, what is made, what is missing and what quoting it comes to.
  const prices = useStudioPrices();
  const slots = trackSlots(track);
  const counts = filmCounts(slots);
  const filmLength = slotsSeconds(slots);
  const missingNames = slots.filter((slot) => !slot.made).map((slot) => clipName(track, slot.anchor));
  // Each missing clip at the lowest live price for its length among the catalog's clip models; no figure if one has none.
  // Priced on the default clip model, the same one the New film estimate uses, so the two figures agree;
  // the lowest live price is the fallback when the default has none.
  const missingUsd = missingEstimate(slots, (seconds) => clipCost(prices.video(CLIP_MODELS[0].id), seconds)
    ?? lowestCost(CLIP_MODELS.map((model) => clipCost(prices.video(model.id), seconds))));
  const canRedo = (detail as unknown as { canRedo?: unknown }).canRedo === true;
  const [quoteAsked, setQuoteAsked] = useState(false);
  useEffect(() => { setQuoteAsked(false); }, [counts.missing]);
  // A quote already waiting in the chat: a second ask would only duplicate it.
  const pendingQuote = usePendingQuote();
  const quoteWaiting = design && pendingQuote !== null && pendingQuote.lines.length > 0;
  // Next steps for the chat, while the design switch is on; cleared when the editor closes.
  const chipsKey = design ? JSON.stringify(filmChips({ missing: quoteWaiting ? [] : missingNames, hasTitle: track.text.title !== '', hasShots: track.anchors.length > 0 })) : '';
  useEffect(() => {
    if (design) setStudioChatChips(JSON.parse(chipsKey) as ReturnType<typeof filmChips>);
  }, [design, chipsKey]);
  useEffect(() => () => { if (design) setStudioChatChips([]); }, [design]);
  const samplesAskedNow = [...samplesAsked].filter(([, at]) => Date.now() - at < UPDATE_WAIT_MS).map(([name]) => name);
  // The settings card stays mounted while the film plays, only hidden, so what was typed and picked is still there after.
  const composerOpen = studioNext('controls') && selected !== null;
  // Settings and takes under the preview take room from it, so the strip stays in view.
  const showComposer = composerOpen && !playing;
  // With the settings card on, takes sit inside it; without it, they get their own card.
  const showTakes = studioNext('takes') && !showComposer && selection?.clip === true && (selected?.clip?.versions.length ?? 0) > 0 && !playing;
  const takesInComposer = showComposer && studioNext('takes') && selection?.clip === true && (selected?.clip?.versions.length ?? 0) > 1;
  // With the design on the preview keeps one size whatever is selected or open.
  const reserve = design ? 586 : 400 + (showComposer ? 150 : 0) + (takesInComposer ? 110 : 0) + (showTakes ? 170 : 0) + (view === 'timeline' ? 60 : 0) + (panel === 'sound' ? 330 : panel === 'cast' ? 230 : panel === 'text' ? 300 : 0);
  const titleShown = studioNext('text') && track.text.title !== '' && !playing && (selection === null || (selection.anchor === track.anchors[0]?.id && !selection.clip));

  // The test build's calmer toolbar: play and undo, then the tools as one group with icons, then Export.
  const nextLayout = studioNextAny();
  const factsLine = (
        <p className={styles.facts}>
          {design ? (
            <span className={nextStyles.mono} title={spent > 0 ? 'What the agent reported for each delivered file' : undefined}>
              {joinFacts([track.anchors.length > 0 ? formatClock(runtime) : null, spent > 0 ? `${formatUsd(spent)} spent` : null])}
            </span>
          ) : (
            <>
              {track.anchors.length > 0 ? formatTimecode(runtime).replace(/\.\d$/, '') : ''}
              {spent > 0 ? <span title="What the agent reported for each delivered file">{track.anchors.length > 0 ? ', ' : ''}{formatStudioUsd(spent)} spent</span> : null}
            </>
          )}
          {toUpdate.length > 0 ? (
            <span className={styles.outOfDate}>
              <span className={`${styles.dot} ${styles.dotWarning}`} aria-hidden="true" />
              {toUpdate.length === 1 ? '1 clip' : `${String(toUpdate.length)} clips`} out of date
              {toUpdate.length > 1 ? (
                <Button size="sm" variant="outline" disabled={!onUpdate} title={canSend ? 'Ask the agent to remake them. It quotes first.' : design ? 'The film chat is busy' : 'The project chat is busy'} onClick={() => onUpdate?.(toUpdate.map((anchor) => anchor.id))}>Update all</Button>
              ) : null}
            </span>
          ) : waiting.length > 0 ? (
            design ? (
              <span className={styles.outOfDate}>Updating {waiting.length === 1 ? '1 clip' : `${String(waiting.length)} clips`}, the agent quotes in chat first</span>
            ) : (
              <span className={styles.outOfDate}>· Updating {waiting.length === 1 ? '1 clip' : `${String(waiting.length)} clips`}: the agent quotes in chat first</span>
            )
          ) : null}
        </p>
  );
  const playButton = (
    <IconButton label={playing ? 'Stop' : 'Play the film'} disabled={!hasPlayable && !playing} onClick={() => setPlaying(!playing)}>
      <HugeiconsIcon icon={playing ? StopIcon : PlayIcon} size={16} strokeWidth={iconStroke} />
    </IconButton>
  );
  // The dock's middle: the one play control. The preview's player puts its controls here (a portal), so the
  // film time, loop, sound and full screen sit beside Storyboard and Timeline as in the mock-up.
  const transport = <div ref={setTransportSlot} className={editorStyles.transport} />;
  const dockNote = toUpdate.length > 0 ? (
    <p className={editorStyles.dockNote} role="status">
      <span className={`${styles.dot} ${styles.dotWarning}`} aria-hidden="true" />
      {toUpdate.length === 1 ? '1 clip' : `${String(toUpdate.length)} clips`} out of date
      {toUpdate.length > 1 ? (
        <Button size="sm" variant="outline" disabled={!onUpdate} title={canSend ? 'Ask the agent to remake them. It quotes first.' : 'The film chat is busy'} onClick={() => onUpdate?.(toUpdate.map((anchor) => anchor.id))}>Update all</Button>
      ) : null}
    </p>
  ) : waiting.length > 0 ? (
    <p className={editorStyles.dockNote} role="status">Updating {waiting.length === 1 ? '1 clip' : `${String(waiting.length)} clips`}, the agent quotes in chat first</p>
  ) : <span />;
  const filmCard = (
    <section className={editorStyles.filmCard} aria-label="Film">
      <div className={editorStyles.filmRow}>
        <h2 className={editorStyles.filmName}>{detail.project.name}</h2>
        <span className={editorStyles.filmFacts}>
          <span className={editorStyles.num}>{formatClock(filmLength)}</span>, {clipsMadeLabel(counts, track.anchors.length)}
        </span>
        <span className={editorStyles.filmSpent} title="What the agent reported for each delivered file"><span className={editorStyles.num}>{formatUsd(spent)}</span> spent</span>
      </div>
      <div className={editorStyles.filmNext}>
        {counts.missing > 0 ? (
          <>
            <p className={editorStyles.filmHelp} role="status" aria-live="polite">
              {quoteWaiting ? 'Approve or change it in the chat.' : quoteAsked ? 'Asked. The quote shows in the chat.' : studioSend.reason ?? 'You approve the price in chat.'}
            </p>
            <button
              type="button"
              className={`${editorStyles.ghost} ${quoteWaiting ? '' : editorStyles.ink}`}
              disabled={studioSend.blocked !== null || quoteWaiting}
              onClick={() => { if (studioSend.send(quoteRequest(missingNames))) setQuoteAsked(true); }}
            >
              {quoteWaiting ? 'Quote waiting in chat' : quoteButtonLabel(counts.missing)}
              {!quoteWaiting && missingUsd !== null ? <span className={editorStyles.num}>about {formatUsd(missingUsd)}</span> : null}
            </button>
          </>
        ) : (
          <p className={editorStyles.filmHelp}>{counts.total > 0 ? 'All clips are made.' : 'A clip sits between two shots. Add a shot to get one.'}</p>
        )}
      </div>
    </section>
  );
  return (
    <MakingContext.Provider value={making}>
    <div className={[styles.editor, nextLayout ? nextStyles.editorNext : null, design ? styles.design : null, design ? nextStyles.design : null, design ? editorStyles.root : null].filter(Boolean).join(' ')} style={{ ['--preview-reserve' as string]: `${String(reserve)}px` }}>
      <div className={styles.toolbar}>
        {nextLayout ? null : factsLine}
        <ToolbarMaking making={making} />
        <div className={nextLayout ? `${styles.actions} ${nextStyles.actionsWide}` : styles.actions}>
        {design ? null : playButton}
        <IconButton
          label={detail.canUndo ? 'Undo your last edit. Delivered files and what was spent stay.' : 'Nothing to undo yet'}
          disabled={busy || !detail.canUndo}
          onClick={() => { void edit({ type: 'undo' }); }}
        >
          <HugeiconsIcon icon={Undo02Icon} size={16} strokeWidth={iconStroke} />
        </IconButton>
        {design ? (
          <IconButton
            label={canRedo ? 'Redo the edit you undid' : 'Nothing to redo'}
            disabled={busy || !canRedo}
            onClick={() => { void edit(REDO_EDIT); }}
          >
            <HugeiconsIcon icon={Redo02Icon} size={16} strokeWidth={iconStroke} />
          </IconButton>
        ) : null}
        {nextLayout ? (
          <div className={nextStyles.tools} role="group" aria-label="Tools">
            {studioNext('sound') ? <ToolButton icon={MusicNote01Icon} label="Sound" pressed={panel === 'sound'} onClick={() => setPanel(panel === 'sound' ? null : 'sound')} /> : null}
            {studioNext('text') ? <ToolButton icon={TextFontIcon} label="Text" pressed={panel === 'text'} onClick={() => setPanel(panel === 'text' ? null : 'text')} /> : null}
            {studioNext('cast') ? <ToolButton icon={UserGroupIcon} label="Cast" pressed={panel === 'cast'} onClick={() => setPanel(panel === 'cast' ? null : 'cast')} /> : null}
            <ToolButton icon={Folder01Icon} label="Library" pressed={libraryOpen} onClick={() => setLibraryOpen(!libraryOpen)} />
          </div>
        ) : (
          <>
            {studioNext('sound') ? <Button size="sm" variant="outline" aria-pressed={panel === 'sound'} onClick={() => setPanel(panel === 'sound' ? null : 'sound')}>Sound</Button> : null}
            {studioNext('text') ? <Button size="sm" variant="outline" aria-pressed={panel === 'text'} onClick={() => setPanel(panel === 'text' ? null : 'text')}>Text</Button> : null}
            {studioNext('cast') ? <Button size="sm" variant="outline" aria-pressed={panel === 'cast'} onClick={() => setPanel(panel === 'cast' ? null : 'cast')}>Cast</Button> : null}
            <Button size="sm" variant="outline" aria-pressed={libraryOpen} onClick={() => setLibraryOpen(!libraryOpen)}>Library</Button>
          </>
        )}
        {nextLayout ? <span className={nextStyles.toolbarGap} /> : null}
        {design ? (
          <button
            type="button"
            className={styles.exportButton}
            disabled={busy || (studioNext('export') ? toolsMissing !== null : exportBlocker !== null)}
            aria-busy={exporting}
            title={studioNext('export') ? (toolsMissing ?? 'Pick the shape, sound, captions and end card') : (exportBlocker ?? "Join the clips into one film in this film's folder")}
            onClick={() => {
              if (studioNext('export')) setSheet('export');
              else if (check.stale.length > 0) setConfirmExport(true);
              else void exportFilm();
            }}
          >
            <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={1.5} />
            {exporting ? 'Exporting' : 'Export'}
          </button>
        ) : studioNext('export') ? (
          <Button size="sm" variant="brand" disabled={busy || toolsMissing !== null} title={toolsMissing ?? 'Pick the shape, sound, captions and end card'} onClick={() => setSheet('export')} leadingIcon={nextLayout ? <HugeiconsIcon icon={Download01Icon} size={15} strokeWidth={1.8} /> : undefined}>{exporting ? 'Exporting…' : 'Export'}</Button>
        ) : (
        <Button
          size="sm"
          variant="brand"
          disabled={busy || exportBlocker !== null}
          title={exportBlocker ?? 'Join the clips into one video in this project folder'}
          onClick={() => { if (check.stale.length > 0) setConfirmExport(true); else void exportFilm(); }}
        >
          {exporting ? 'Exporting…' : 'Export'}
        </Button>
        )}
        <ActionMenu
          label="Film settings"
          width={studioNext('look') || studioNextAny() ? 240 : undefined}
          trigger={<HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={iconStroke} />}
          items={[
            ...(studioNext('look') ? [{ section: 'Look', label: track.look?.name ?? 'No set look', description: 'Change the film look…', onSelect: () => setSheet('look') }] : []),
            ...STUDIO_ASPECT_RATIOS.map((ratio) => ({
              section: 'Frame shape',
              label: ratio,
              checked: track.aspectRatio === ratio,
              onSelect: () => { void edit({ type: 'aspect', aspectRatio: ratio }); },
            })),
            ...((studioTestBuild() || (studioNextAny() && demo.has('flags'))) ? STUDIO_NEXT_FLAGS.map((flag) => ({
              section: 'Test features',
              label: STUDIO_NEXT_LABELS[flag],
              checked: studioNext(flag),
              onSelect: () => { setStudioNext(flag, !studioNext(flag)); window.location.reload(); },
            })) : []),
          ]}
        />
        </div>
      </div>

      {notices.map((notice, index) => (
        <Notice key={notice} warning>
          {notice}
          {index === notices.length - 1 && detail.notices.length > 0 ? (
            <> <Button size="sm" variant="link" className={styles.dismiss} onClick={() => { void dismissNotices(); }}>Dismiss</Button></>
          ) : null}
        </Notice>
      ))}
      {error ? <Notice warning role="alert">{error}</Notice> : null}
      {message ? <Notice>{message}</Notice> : null}

      {track.anchors.length === 0 ? (
        <EmptyStart busy={busy} planning={design && !canSend} onUpload={() => { void edit({ type: 'import', index: 0 }); }} onLibrary={() => setLibraryOpen(true)} />
      ) : (
        <>
          <Zone on={design} className={editorStyles.stage}>
          <Zone on={design} className={editorStyles.view}>
          {selectedMaking && selected && !playing ? (
            <MakingStage track={track} anchor={selected} making={selectedMaking} url={url} aspect={track.aspectRatio} />
          ) : comparing !== null && selected ? (
            <TakeCompare
              track={track}
              anchor={selected}
              file={comparing}
              url={url}
              aspect={track.aspectRatio}
              busy={busy}
              onClose={() => setPreviewFile(null)}
              onUse={(file) => { setPreviewFile(null); void edit({ type: 'use-version', anchor: selected.id, file, restore: true }); }}
            />
          ) : (
          <Preview
            overlay={titleShown ? <TextOverlay text={track.text} /> : null}
            track={track}
            selected={selected}
            selection={selection}
            playing={playing}
            busy={busy}
            url={url}
            onStop={() => setPlaying(false)}
            onPlayFailed={(anchorId) => {
              select({ anchor: anchorId, clip: true });
              setError(`${clipName(track, anchorId)} can't play: its file is missing, or the app can't play its format.`);
            }}
            onSelect={select}
            onTime={setTime}
            trimBlocker={toolsMissing}
            onTrim={(end) => { if (selected) void edit({ type: 'trim', anchor: selected.id, end }); }}
            onResetTrim={() => { if (selected) void edit({ type: 'reset-trim', anchor: selected.id }); }}
            onUpload={() => { if (selected) void uploadFor(selected.id); }}
            onLibrary={() => setLibraryOpen(true)}
            onDropImage={(file) => { if (selected) replaceImage(selected.id, file); }}
            stale={selected && selectedIndex >= 0 && clipState(track, selectedIndex) === 'stale' ? staleText(track, selectedIndex, design) : null}
            updating={selected ? clipUpdating(selected) : false}
            onUpdate={onUpdate && selected ? () => onUpdate([selected.id]) : null}
            transportSlot={design ? transportSlot : null}
          />
          )}
          </Zone>
          <Zone on={design} className={editorStyles.inspector}>
          {/* Hidden, not unmounted, while the film plays. The wrapper has no class, so the hidden attribute always wins. */}
          {composerOpen && selected && selection ? (
            <div key={`${selected.id}-${String(selection.clip)}`} hidden={playing} style={playing ? undefined : COMPOSER_SHOWN}>
              <Composer
                track={track}
                anchor={selected}
                clip={selection.clip}
                send={studioSend}
                choice={choices.get(selected.id) ?? NO_CHOICE}
                onChoice={(change) => setChoices((before) => new Map(before).set(selected.id, { ...before.get(selected.id), ...change }))}
                onPrompt={(text, forClip) => { void edit(forClip ? { type: 'clip', anchor: selected.id, prompt: text } : { type: 'anchor-prompt', anchor: selected.id, prompt: text }); }}
                onLength={(seconds) => { void edit({ type: 'clip', anchor: selected.id, plannedSeconds: seconds }); }}
                onThen={(then) => { void edit({ type: 'then', anchor: selected.id, then }); }}
                url={url}
                busy={busy}
                onUse={(file) => { void edit({ type: 'use-version', anchor: selected.id, file }); }}
                previewFile={comparing}
                onPreview={design ? setPreviewFile : undefined}
                making={design && selectedMaking !== null}
              />
            </div>
          ) : null}
          {showTakes && selected ? (
            <Takes track={track} anchor={selected} url={url} busy={busy} onUse={(file) => { void edit({ type: 'use-version', anchor: selected.id, file }); }} send={studioSend} />
          ) : null}
          {design && selected === null ? filmCard : null}
          </Zone>
          </Zone>
          <Zone on={design} className={editorStyles.dock}>
          {studioNext('timeline') ? (
            <div className={design ? editorStyles.dockHead : nextLayout ? nextStyles.viewRow : undefined}>
              <Segmented
                label="Storyboard or timeline"
                value={view}
                onChange={setView}
                options={[{ value: 'storyboard', label: 'Storyboard' }, { value: 'timeline', label: 'Timeline' }]}
                className={styles.viewSwitch}
              />
              {design ? <>{transport}{dockNote}</> : nextLayout ? factsLine : null}
            </div>
          ) : design ? (
            <div className={editorStyles.dockHead}><span />{transport}{dockNote}</div>
          ) : nextLayout ? factsLine : null}
          <Zone on={design} className={editorStyles.dockPanel}>
          {view === 'timeline' ? (
            <Timeline
              track={track}
              selection={selection}
              url={url}
              at={selection?.clip && selected ? track.anchors.slice(0, selectedIndex).reduce((sum, anchor) => sum + (anchor.clip ? (anchor.clip.use ? clipPlaySeconds(anchor.clip) : anchor.clip.plannedSeconds) : 0), 0) + (time ?? 0) : null}
              onSelect={select}
              making={new Set(making.map((entry) => entry.anchor))}
              onOpen={setPanel}
              busy={busy}
              trimBlocker={toolsMissing}
              onTrim={(anchor, end) => { void edit({ type: 'trim', anchor, end }); }}
              onResetTrim={(anchor) => { void edit({ type: 'reset-trim', anchor }); }}
              onThen={(anchor, then) => { void edit({ type: 'then', anchor, then }); }}
              onUpdate={onUpdate}
            />
          ) : (
          <Storyboard
            track={track}
            selection={selection}
            busy={busy}
            url={url}
            onSelect={select}
            edit={edit}
            onDropImage={replaceImage}
            onDropVideo={(anchor, file) => { void edit({ type: 'add-version', anchor, file }); }}
            onAddAtEnd={(scene, file) => { void addAtEnd(scene, file); }}
            onUpdate={onUpdate}
            onUpload={(anchor) => { void uploadFor(anchor); }}
            onLibrary={() => setLibraryOpen(true)}
            send={studioSend}
          />
          )}
          </Zone>
          </Zone>
        </>
      )}

      <Zone on={design} className={editorStyles.drawer}>
      {panel === 'sound' ? <SoundPanel track={track} url={url} busy={busy} onEdit={(change) => { void edit(change); }} onMusic={() => { void edit({ type: 'music' }); }} onClose={() => setPanel(null)} send={studioSend} /> : null}
      {panel === 'text' ? <TextPanel track={track} url={url} busy={busy} onEdit={(change) => { void edit(change); }} onClose={() => setPanel(null)} /> : null}
      {panel === 'cast' ? <CastPanel track={track} url={url} busy={busy} selected={selected && !selection?.clip ? selected : null} onEdit={(change) => { void edit(change); }} onImport={importPictures} send={studioSend} onClose={() => setPanel(null)} /> : null}
      </Zone>
      {sheet === 'export' ? (
        <ExportSheet
          track={track}
          onClose={() => setSheet(null)}
          onExport={(options) => { setSheet(null); void exportFilm(options); }}
          url={url}
          run={async (options) => {
            // The design's dialog stays open while it exports each ticked shape in turn, so it gets the file back.
            setExporting(true);
            try {
              const text = await drawTextPictures(track, options).catch(() => null);
              const result = await edit({ type: 'export', options: text ? { ...options, text } : options });
              return result ? (result.track.exports.at(-1) ?? null) : null;
            } finally {
              if (mounted.current) setExporting(false);
            }
          }}
          quote={counts.missing > 0 ? { label: quoteButtonLabel(counts.missing), usd: missingUsd, ask: () => studioSend.send(quoteRequest(missingNames)) } : null}
          quoteReason={studioSend.reason}
          toolsMissing={toolsMissing}
          error={error}
          onUpdate={onUpdate ? (anchorIds) => { setSheet(null); onUpdate(anchorIds); } : null}
        />
      ) : null}
      {sheet === 'look' ? (
        <LookPicker
          track={track}
          url={url}
          busy={busy}
          onEdit={(change) => { void edit(change); }}
          onImport={importPictures}
          onClose={() => setSheet(null)}
          send={studioSend}
          asked={samplesAskedNow}
          onAsked={(names) => {
            const at = Date.now();
            setSamplesAsked((before) => {
              const next = new Map(before);
              for (const name of names) next.set(name, at);
              return next;
            });
          }}
        />
      ) : null}

      {libraryOpen ? (
        <div ref={libraryRef} className={design ? editorStyles.drawer : undefined}>
          {design ? (
            <LibraryPanel
              items={detail.library}
              track={track}
              busy={busy}
              url={url}
              dragType={FILE_DRAG}
              insertLabel={selection ? `Insert after ${anchorName(track, selection.anchor)}` : 'Add at the end'}
              onAdd={() => { void edit({ type: 'import' }); }}
              onUse={(target, file) => {
                if (target.clip) void edit({ type: 'use-version', anchor: target.anchor, file });
                else replaceImage(target.anchor, file);
              }}
              onInsert={(file) => { void insertImage(file); }}
              onClose={() => setLibraryOpen(false)}
            />
          ) : (
          <Library
            items={detail.library}
            track={track}
            selection={selection}
            busy={busy}
            url={url}
            onUpload={() => { void edit({ type: 'import' }); }}
            onUseImage={(file) => { if (selected) replaceImage(selected.id, file); }}
            onInsertImage={(file) => { void insertImage(file); }}
            onUseVideo={(file) => { if (selected) void edit({ type: 'add-version', anchor: selected.id, file }); }}
            onClose={() => setLibraryOpen(false)}
          />
          )}
        </div>
      ) : null}

      {replacing ? (
        <ReplaceDialog
          track={track}
          anchorId={replacing.anchor}
          file={replacing.file}
          canSend={canSend}
          onCancel={() => setReplacing(null)}
          onReplace={async (remake) => {
            const target = replacing;
            setReplacing(null);
            const touching = clipsTouching(track, target.anchor, target.file);
            const request = beginSend();
            const next = await edit({ type: 'set-image', anchor: target.anchor, file: target.file });
            // Moved on meanwhile: the image stays replaced, and no clip is marked as asked for.
            if (!next || !remake || !request.still()) return;
            const asked = await edit({ type: 'request', clips: touching, images: [] });
            if (asked && !request.still()) withdraw(asked.track, touching);
            else if (asked) request.send(clipRequestMessage(asked.track, touching));
          }}
        />
      ) : null}

      <ConfirmDialog
        isOpen={confirmExport}
        onClose={() => setConfirmExport(false)}
        title="Export with earlier clips?"
        body={`${check.stale.join(', ')} ${check.stale.length === 1 ? 'is' : 'are'} out of date: made from ${design ? 'a picture' : 'an image'} you have since replaced, or made for a Cut where the film now extends, or the other way round. The export uses ${check.stale.length === 1 ? 'it' : 'them'} as ${check.stale.length === 1 ? 'it is' : 'they are'}.`}
        tone="primary"
        confirmLabel="Export as it is"
        onConfirm={() => { setConfirmExport(false); void exportFilm(); }}
      />
    </div>
    </MakingContext.Provider>
  );
}

function Notice({ children, warning = false, role = 'status' }: { children: ReactNode; warning?: boolean; role?: 'status' | 'alert' }) {
  return <p className={styles.notice} role={role}><span className={`${styles.dot} ${warning ? styles.dotWarning : ''}`} aria-hidden="true" />{children}</p>;
}

/** One zone of the design layout. With the design off it adds nothing, so the page is as before. */
function Zone({ on, className, children }: { on: boolean; className: string | undefined; children?: ReactNode }) {
  return on ? <div className={className}>{children}</div> : <>{children}</>;
}

function dragFile(event: DragEvent): string | null {
  return event.dataTransfer.getData(FILE_DRAG) || null;
}

/** A tool in the test build's toolbar group: icon and name, pressed while its panel is open. */
function ToolButton({ icon, label, pressed, onClick }: { icon: typeof PlayIcon; label: string; pressed: boolean; onClick: () => void }) {
  const design = studioNext('design');
  return (
    <button type="button" className={nextStyles.tool} aria-pressed={pressed} title={label} onClick={onClick}>
      <HugeiconsIcon icon={icon} size={design ? 16 : 15} strokeWidth={design ? 1.5 : 1.8} />
      <span className={nextStyles.toolLabel}>{label}</span>
    </button>
  );
}

function EmptyStart({ busy, planning = false, onUpload, onLibrary }: { busy: boolean; planning?: boolean; onUpload: () => void; onLibrary: () => void }) {
  const design = studioNext('design');
  // Design: while the agent writes the plan, empty frames stand where the shots will be.
  if (design && planning) {
    return (
      <div className={styles.sgPlan} role="status" aria-live="polite">
        <div className={styles.sgPlanFrames} aria-hidden="true">
          {Array.from({ length: PLAN_FRAMES }, (_, index) => <span key={index} className={styles.sgPlanFrame} />)}
        </div>
        <p className={styles.sgPlanText}>The plan is on its way in the chat.</p>
      </div>
    );
  }
  return (
    <div className={styles.empty}>
      <p className={styles.emptyText}>Add the {design ? 'pictures' : 'images'} your film moves between, or tell the agent what the film is about.</p>
      <div className={styles.row}>
        <Button disabled={busy} onClick={onUpload}>{design ? 'Upload pictures…' : 'Upload images…'}</Button>
        <Button variant="outline" disabled={busy} onClick={onLibrary}>From the library</Button>
      </div>
    </div>
  );
}

// ---------- preview ----------

function Preview({ overlay = null, track, selected, selection, playing, busy, url, onStop, onPlayFailed, onSelect, onTime, trimBlocker, onTrim, onResetTrim, onUpload, onLibrary, onDropImage, stale, updating, onUpdate, transportSlot = null }: {
  /** New design: the dock row's slot for the play controls; without it they sit under the preview. */
  transportSlot?: HTMLElement | null;
  track: StudioTrack;
  selected: TrackAnchor | null;
  selection: Selection;
  playing: boolean;
  busy: boolean;
  url: (file: string) => string;
  onStop: () => void;
  /** A clip in the film could not play: playback stops on it. */
  onPlayFailed: (anchorId: string) => void;
  onSelect: (selection: Selection) => void;
  onTime: (time: number | null) => void;
  /** Why a clip cannot be ended early here, or null. */
  trimBlocker: string | null;
  onTrim: (end: number) => void;
  onResetTrim: () => void;
  onUpload: () => void;
  onLibrary: () => void;
  onDropImage: (file: string) => void;
  /** Why the selected clip is out of date, or null. */
  stale: string | null;
  updating: boolean;
  onUpdate: (() => void) | null;
  /** Test feature: a title or caption drawn over the frame. */
  overlay?: ReactNode;
}) {
  const design = studioNext('design');
  const video = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState(0);
  // The time shown, and the moment the chat names, belong to the file on screen: they start again with
  // each clip and with each version of it (picked in the menu, from the library, or delivered).
  const shownFile = selection?.clip ? selected?.clip?.use ?? null : null;
  useEffect(() => {
    setNow(0);
    onTime(null);
  }, [selection?.anchor, selection?.clip, shownFile]); // eslint-disable-line react-hooks/exhaustive-deps
  const playable = track.anchors.filter((anchor) => anchor.clip?.use);
  const [w, h] = track.aspectRatio.split(':').map(Number) as [number, number];
  // The frame keeps the film's shape and fits the width, or 62% of the window height for a tall film.
  const frame = { aspectRatio: `${String(w)} / ${String(h)}`, ['--ar' as string]: String(w / h) };

  // New design: one film clock for the preview, the play control and the timeline. Nothing below runs with the switch off.
  const [loop, setLoop] = useState(false);
  const [soundOff, setSoundOff] = useState(false);
  const stageBox = useRef<HTMLDivElement>(null);
  const playback = usePlayback(track, { share: design, loopAnchor: design && loop && selection?.clip ? selection.anchor : null });
  const selectedSpan = selection ? playback.spans.find((span) => span.anchor === selection.anchor) ?? null : null;
  const spanStart = selectedSpan?.start ?? null;
  // Selecting a shot or clip moves the playhead to its start.
  useEffect(() => {
    if (design && spanStart !== null) playback.seek(spanStart);
  }, [design, selection?.anchor, selection?.clip]); // eslint-disable-line react-hooks/exhaustive-deps
  // A play asked for from outside the preview starts this clock, and the editor's own flag goes back, so nothing moves.
  useEffect(() => {
    if (!design || !playing) return;
    playback.play();
    onStop();
  }, [design, playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = playback.toggle;
  useEffect(() => {
    if (!design) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (spaceBelongsTo(event.target instanceof Element ? event.target : null)) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [design, toggle]);
  // Where the playhead is inside the selected made clip, for the chat chip and for ending the clip there.
  const insideClip = selection?.clip && selectedSpan?.kind === 'clip' && playback.at > selectedSpan.start && playback.at < selectedSpan.start + selectedSpan.seconds
    ? Math.round((playback.at - selectedSpan.start) * 10) / 10
    : null;
  const moment = design && !playback.playing ? insideClip : null;
  useEffect(() => {
    if (design) onTime(moment);
  }, [design, moment, selection?.anchor, selection?.clip, shownFile]); // eslint-disable-line react-hooks/exhaustive-deps
  const transportBar = design ? (
    <Transport
      docked={transportSlot !== null}
      playback={playback}
      loop={loop}
      canLoop={selection?.clip === true && selectedSpan !== null}
      onLoop={() => setLoop(!loop)}
      soundOff={soundOff}
      onSound={() => setSoundOff(!soundOff)}
      box={stageBox}
      before={stale && selection?.clip ? (
        <>
          <span>{updating ? 'Updating, the agent quotes in chat first' : stale}</span>
          {updating ? null : <Button size="sm" variant="outline" disabled={!onUpdate} onClick={() => onUpdate?.()}>Update</Button>}
        </>
      ) : null}
      after={selection?.clip && selected?.clip?.use ? (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || trimBlocker !== null || insideClip === null || insideClip < 0.1}
            title={trimBlocker ?? 'Move the playhead to where the clip should end'}
            onClick={() => {
              if (insideClip === null) return;
              playback.pause();
              onTrim(insideClip);
            }}
          >
            End clip here
          </Button>
          {selected.clip.end !== null ? <Button size="sm" variant="link" disabled={busy} onClick={onResetTrim}>Reset end</Button> : null}
        </>
      ) : null}
    />
  ) : null;
  const transport = transportBar && transportSlot ? createPortal(transportBar, transportSlot) : transportBar;
  // The film at the playhead: while it plays, with nothing selected, or with a clip selected that the film can show.
  // A selected clip that is not made shows its own stage (start shot, dots, end), not a still of the film.
  const notMadeSelected = selection?.clip === true && selected?.clip != null && selected.clip.use === null;
  if (design && playback.spans.length > 0 && (playback.playing || selection === null || (selection.clip && selectedSpan !== null && !notMadeSelected))) {
    return (
      <figure className={styles.stage}>
        <FilmStage track={track} frame={frame} url={url} playback={playback} soundOff={soundOff} box={stageBox} onFail={onPlayFailed} />
        {transport}
      </figure>
    );
  }

  if (!design && playing && (studioNext('sound') || studioNext('text'))) {
    return <FilmPreview track={track} frame={frame} url={url} onDone={onStop} onFail={(anchor) => onPlayFailed(anchor)} />;
  }

  if (!design && playing) {
    // The film plays from the first made clip through every made clip after it, and stops at an empty one.
    const first = track.anchors.findIndex((anchor) => anchor.clip?.use);
    const run: TrackAnchor[] = [];
    for (let at = Math.max(0, first); track.anchors[at]?.clip?.use; at += 1) run.push(track.anchors[at]!);
    const gap = track.anchors[Math.max(0, first) + run.length];
    if (run.length === 0) return <div className={styles.preview} style={frame}><span className={styles.placeholder}>Nothing to play yet.</span></div>;
    return (
      <FilmPlayer
        run={run}
        frame={frame}
        url={url}
        caption={(anchor) => `${clipName(track, anchor.id)}, ${String(playable.indexOf(anchor) + 1)} of ${String(playable.length)}`}
        onDone={() => {
          // An empty clip: stop there and show it, rather than skip over it.
          if (gap?.clip && !gap.clip.use) onSelect({ anchor: gap.id, clip: true });
          onStop();
        }}
        onStop={onStop}
        onFail={(anchor) => onPlayFailed(anchor.id)}
      />
    );
  }

  const shown = selected ?? track.anchors.find((anchor) => anchor.image) ?? track.anchors[0]!;
  const index = track.anchors.indexOf(shown);

  if (!selection?.clip) {
    const before = track.anchors[index - 1];
    return (
      <figure className={styles.stage}>
        <div
          className={styles.preview}
          style={frame}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); const file = dragFile(event); if (file && studioMediaKind(file) === 'image' && selected) onDropImage(file); }}
          ref={stageBox}
        >
          {overlay}
          {shown.image ? <img className={styles.media} src={url(shown.image)} alt={anchorName(track, shown.id)} /> : (
            <div className={styles.dropZone}>
              <span>{anchorName(track, shown.id)} has no {design ? 'picture' : 'image'} yet. Drop one here, or ask the agent for it.</span>
              {selected ? (
                <div className={styles.row}>
                  <Button size="sm" variant="outline" disabled={busy} onClick={onUpload}>{design ? 'Upload picture…' : 'Upload image…'}</Button>
                  <Button size="sm" variant="ghost" onClick={onLibrary}>From the library</Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
        <figcaption className={styles.captionRow}>
          {selected && shown.from && before?.clip?.id === shown.from.clip ? <span className={styles.caption}>Frame at {design ? <span className={nextStyles.mono}>{formatLength(shown.from.at)}</span> : formatSeconds(shown.from.at)} of {clipName(track, before.id)}</span> : null}
        </figcaption>
        {transport}
      </figure>
    );
  }

  const clip = shown.clip;
  const next = track.anchors[index + 1];
  if (!clip?.use) {
    if (design && clip) {
      return (
        <figure className={styles.stage}>
          <ClipStage track={track} anchor={shown} url={url} aspect={track.aspectRatio} making={null} box={stageBox} />
          {transport}
        </figure>
      );
    }
    const landsOn = next && clip?.then !== 'cut' ? next : null;
    return (
      <figure className={styles.stage}>
        <div ref={stageBox} className={`${styles.preview} ${styles.previewPair}`} style={frame}>
          <Frame file={shown.image} url={url} label={anchorName(track, shown.id)} />
          <span className={styles.pairArrow}>{clip ? `${String(clip.plannedSeconds)} s` : ''}{design ? '' : ' →'}</span>
          {landsOn ? <Frame file={landsOn.image} url={url} label={anchorName(track, landsOn.id)} /> : <span className={styles.pairOpen}>{next ? 'Cut' : 'Ends freely'}</span>}
        </div>
        <figcaption className={styles.captionRow}><span className={styles.caption}>{studioNext('controls') ? `${clipName(track, shown.id)} ${design ? 'is not made yet' : 'is empty'}. Set it up below, or say in the chat what should happen.` : `${clipName(track, shown.id)} ${design ? 'is not made yet' : 'is empty'}. Say in the chat what should happen; the agent quotes it first.`}</span></figcaption>
        {transport}
      </figure>
    );
  }

  const end = clip.end;
  return (
    <figure className={styles.stage}>
      <div className={styles.preview} style={frame}>
        <video
          key={clipPlayerKey(clip)}
          ref={video}
          className={styles.media}
          src={url(clip.use)}
          controls={!design}
          muted={!studioNext('sound')}
          playsInline
          preload="metadata"
          onTimeUpdate={(event) => {
            const at = event.currentTarget.currentTime;
            setNow(at);
            // The trimmed clip stops at its end frame, as it will in the film.
            if (end !== null && at > end + 0.05 && !event.currentTarget.paused) {
              event.currentTarget.pause();
              event.currentTarget.currentTime = end;
            }
          }}
          onPause={(event) => onTime(event.currentTarget.currentTime)}
          onSeeked={(event) => { if (event.currentTarget.paused) onTime(event.currentTarget.currentTime); }}
        />
      </div>
      <figcaption className={styles.captionRow}>
        {/* An out-of-date clip says why in place of the time (the player shows it), so the strip never moves. */}
        {stale ? (
          <span className={`${styles.caption} ${styles.staleLine}`}>
            <span className={`${styles.dot} ${styles.dotWarning}`} aria-hidden="true" />
            {updating ? 'Updating: the agent quotes in chat first.' : `${stale}.`}
          </span>
        ) : (
          <span className={styles.caption}>{design ? <span className={nextStyles.mono}>{formatTimecode(now)}{end !== null ? `, ends at ${formatLength(end)}` : ''}</span> : <>{formatTimecode(now)}{end !== null ? `, ends at ${formatSeconds(end)}` : ''}</>}</span>
        )}
        {stale && !updating ? <Button size="sm" variant="outline" disabled={!onUpdate} onClick={() => onUpdate?.()}>Update</Button> : null}
        <Button size="sm" variant="outline" disabled={busy || trimBlocker !== null || now < 0.1} title={trimBlocker ?? undefined} onClick={() => { video.current?.pause(); onTrim(video.current?.currentTime ?? now); }}>End clip here</Button>
        {end !== null ? <Button size="sm" variant="link" disabled={busy} onClick={onResetTrim}>Reset end</Button> : null}
      </figcaption>
    </figure>
  );
}

function Frame({ file, url, label }: { file: string | null; url: (file: string) => string; label: string }) {
  return file ? <img className={styles.pairFrame} src={url(file)} alt={label} /> : <span className={`${styles.pairFrame} ${styles.pairMissing}`}>{label}</span>;
}

// ---------- storyboard ----------

type StoryboardProps = {
  track: StudioTrack;
  selection: Selection;
  busy: boolean;
  url: (file: string) => string;
  onSelect: (selection: Selection) => void;
  edit: (change: TrackEdit) => Promise<StudioEditResult | null>;
  onDropImage: (anchor: string, file: string) => void;
  onDropVideo: (anchor: string, file: string) => void;
  onAddAtEnd: (scene: 'continue' | 'new', file: string | null) => void;
  onUpload: (anchor: string) => void;
  onLibrary: () => void;
  onUpdate: ((anchors: string[]) => void) | null;
  /** Design: how Add shot asks the chat. */
  send?: StudioSend;
};

function Storyboard(props: StoryboardProps) {
  const { track, selection, busy, url, onSelect, edit, onDropImage, onDropVideo, onAddAtEnd, onUpload, onLibrary, onUpdate } = props;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editingScene, setEditingScene] = useState<SceneRun | null>(null);
  const design = studioNext('design');
  if (design) return <ShotGrid {...props} />;
  // Every image on the strip has the same box: 92 px wide, or 96 px tall for a tall frame.
  const [w, h] = track.aspectRatio.split(':').map(Number) as [number, number];
  const size = w >= h ? { width: 92, height: Math.round((92 * h) / w) } : { width: Math.round((96 * w) / h), height: 96 };
  const runs = sceneRuns(track);
  const addEnd = (
    <li
      className={`${styles.shot} ${styles.addEnd}`}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); const file = dragFile(event); if (file && studioMediaKind(file) === 'image') onAddAtEnd('continue', file); }}
    >
      <div className={styles.shotHead} />
      <div className={styles.shotRow}>
      <ActionMenu
        label="Add a shot"
        align="start"
        width={220}
        triggerStyle="plain"
        className={styles.addButton}
        trigger={design ? <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={1.5} /> : <span aria-hidden="true">+</span>}
        items={[
          { label: 'Continue scene', description: design ? 'The last clip lands on the new picture' : 'The last clip lands on the new image', disabled: busy, onSelect: () => onAddAtEnd('continue', null) },
          { label: 'New scene', description: design ? 'A cut, then the new picture' : 'A cut, then the new image', disabled: busy, onSelect: () => onAddAtEnd('new', null) },
        ]}
      />
      </div>
    </li>
  );
  return (
    <div className={styles.storyboard}>
      {/* One group per scene: its name and place over its shots, a divider at each cut. */}
      <ol className={styles.strip} aria-label="Storyboard" style={{ ['--row-h' as string]: `${String(Math.max(size.height, 52))}px` }}>
        {runs.map((run, sceneIndex) => (
          <li key={run.first} className={styles.scene}>
            <button
              type="button"
              className={styles.sceneHead}
              title={run.world ? `${run.world}. Edit the scene` : 'Name the scene and say where it is'}
              disabled={busy}
              onClick={() => setEditingScene(run)}
            >
              <span className={styles.sceneName}>Scene {String(run.number)}{run.name ? `${design ? ', ' : ' · '}${run.name}` : ''}</span>
              <span className={styles.sceneWorld}>{run.world || (run.name ? '' : 'Name it and say where it is')}</span>
            </button>
            <ol className={styles.sceneShots} aria-label={`Scene ${String(run.number)}`}>
              {run.anchors.map((id) => {
                const index = track.anchors.findIndex((anchor) => anchor.id === id);
                const anchor = track.anchors[index]!;
                return (
                  <Shot
                    key={anchor.id}
                    track={track}
                    anchor={anchor}
                    index={index}
                    size={size}
                    selection={selection}
                    busy={busy}
                    renaming={renaming === anchor.id}
                    url={url}
                    onSelect={onSelect}
                    onRename={(on) => setRenaming(on ? anchor.id : null)}
                    edit={edit}
                    onDropImage={onDropImage}
                    onDropVideo={onDropVideo}
                    onUpload={onUpload}
                    onLibrary={onLibrary}
                    onUpdate={onUpdate}
                  />
                );
              })}
              {sceneIndex === runs.length - 1 ? addEnd : null}
            </ol>
          </li>
        ))}
        {runs.length === 0 ? addEnd : null}
      </ol>
      {editingScene ? (
        <SceneDialog
          run={editingScene}
          onCancel={() => setEditingScene(null)}
          onSave={(name, world) => { setEditingScene(null); void edit({ type: 'scene', anchor: editingScene.first, name, world }); }}
        />
      ) : null}
    </div>
  );
}

type GridMenu = { label: string; at: { x: number; y: number }; items: StudioMenuItem[] };

/** Design (card v04): every shot at once, four a row, the clip between two shots as a small tag. */
function ShotGrid({ track, selection, busy, url, onSelect, edit, onDropImage, onDropVideo, onAddAtEnd, onUpload, onLibrary, onUpdate, send }: StoryboardProps) {
  const makingList = useContext(MakingContext);
  const quote = usePendingQuote();
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<GridMenu | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editingScene, setEditingScene] = useState<SceneRun | null>(null);
  const [asked, setAsked] = useState(false);
  const count = track.anchors.length;
  useEffect(() => { setAsked(false); }, [count]);
  const chosen = selection?.anchor ?? null;
  // The selected shot stays in view, a new one at the end included.
  useEffect(() => {
    if (!chosen) return undefined;
    const frame = requestAnimationFrame(() => root.current?.querySelector(`[data-shot="${chosen}"]`)?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [chosen, count]);
  const cells = storyCells(track, new Set(makingList.map((entry) => entry.anchor)));
  const runs = sceneRuns(track);
  const fit = track.aspectRatio === '16:9' ? 'cover' : 'contain';
  const open = (label: string, items: StudioMenuItem[], at: { x: number; y: number }) => { if (items.length > 0) setMenu({ label, items, at }); };

  const shotMenu = (cell: StoryCell): StudioMenuItem[] => {
    const anchor = track.anchors[cell.index];
    if (!anchor) return [];
    const run = runs.find((entry) => entry.anchors.includes(cell.id));
    return [
      { label: 'Rename', onSelect: () => setRenaming(cell.id) },
      { label: 'Upload picture…', disabled: busy, onSelect: () => onUpload(cell.id) },
      { label: 'From the library…', onSelect: () => { onSelect({ anchor: cell.id, clip: false }); onLibrary(); } },
      ...(run ? [{ label: 'Scene name and place…', disabled: busy, onSelect: () => setEditingScene(run) }] : []),
      ...anchor.earlier.slice(-3).map((file) => ({ label: `Use ${track.labels[file] ?? file.split('/').pop() ?? file}`, disabled: busy, onSelect: () => onDropImage(cell.id, file) })),
      { label: 'Move earlier', disabled: busy || cell.index === 0, onSelect: () => { void edit({ type: 'move-anchor', anchor: cell.id, to: cell.index - 1 }); } },
      { label: 'Move later', disabled: busy || cell.index === count - 1, onSelect: () => { void edit({ type: 'move-anchor', anchor: cell.id, to: cell.index + 1 }); } },
      { label: 'Remove from the film', danger: true, disabled: busy, onSelect: () => { void edit({ type: 'remove-anchor', anchor: cell.id }).then((done) => { if (done) onSelect(null); }); } },
    ];
  };
  const clipMenu = (cell: StoryCell): StudioMenuItem[] => {
    const anchor = track.anchors[cell.index];
    return clipMenuItems(track, cell.index, {
      busy,
      onThen: (anchorId, then) => { void edit({ type: 'then', anchor: anchorId, then }); },
      onUse: (anchorId, file) => { void edit({ type: 'use-version', anchor: anchorId, file }); },
      onUpdate: anchor && clipUpdating(anchor) ? null : onUpdate,
    });
  };
  const addShot = () => {
    if (!send) { onAddAtEnd('continue', null); return; }
    if (send.send(addShotMessage(count))) setAsked(true);
  };

  return (
    <div ref={root} className={styles.sgPanel}>
      <ol className={styles.sgGrid} aria-label="Storyboard">
        {cells.map((cell) => {
          const tag = cell.tag;
          const price = tag ? pendingPriceForClip(quote, cell.index + 1) : null;
          const imageSelected = selection?.anchor === cell.id && !selection.clip;
          const clipSelected = selection?.anchor === cell.id && selection.clip;
          const shotLabel = `Shot ${cell.name}`;
          const tip = tag ? tagTitle(tag, price) : '';
          return (
            <li
              key={cell.id}
              data-shot={cell.id}
              className={cell.sceneStart ? `${styles.sgCell} ${styles.sgScene}` : styles.sgCell}
              onDragOver={(event) => { if (event.dataTransfer.types.includes(SHOT_DRAG)) event.preventDefault(); }}
              onDrop={(event) => {
                const moved = event.dataTransfer.getData(SHOT_DRAG);
                if (!moved || moved === cell.id) return;
                event.preventDefault();
                void edit({ type: 'move-anchor', anchor: moved, to: cell.index });
              }}
            >
              <button
                type="button"
                className={cell.image ? styles.sgThumb : `${styles.sgThumb} ${styles.sgThumbOpen}`}
                aria-pressed={imageSelected}
                aria-label={shotLabel}
                title={`${shotLabel}. Drag to reorder, right-click for more`}
                draggable
                onDragStart={(event) => { event.dataTransfer.setData(SHOT_DRAG, cell.id); event.dataTransfer.effectAllowed = 'move'; }}
                onClick={() => onSelect({ anchor: cell.id, clip: false })}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => { const file = dragFile(event); if (file && studioMediaKind(file) === 'image') { event.preventDefault(); onDropImage(cell.id, file); } }}
                {...menuHandlers((at) => open(shotLabel, shotMenu(cell), at))}
              >
                {cell.image
                  ? <img src={url(cell.image)} alt="" draggable={false} loading="lazy" decoding="async" style={{ objectFit: fit }} />
                  : <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={1.5} />}
              </button>
              {renaming === cell.id ? (
                <input
                  className={styles.sgInput}
                  aria-label={`Title of ${shotLabel}`}
                  defaultValue={track.anchors[cell.index]?.title ?? ''}
                  placeholder="Shot title"
                  maxLength={120}
                  autoFocus
                  onBlur={(event) => {
                    const before = track.anchors[cell.index]?.title ?? '';
                    setRenaming(null);
                    if (event.target.value.trim() !== before) void edit({ type: 'title', anchor: cell.id, title: event.target.value });
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') { event.currentTarget.value = track.anchors[cell.index]?.title ?? ''; event.currentTarget.blur(); }
                  }}
                />
              ) : (
                <span className={styles.sgName} title="Double-click to rename" onDoubleClick={() => setRenaming(cell.id)}>{cell.name}</span>
              )}
              {tag ? (
                <button
                  type="button"
                  className={tag.state === 'made' ? `${styles.sgTag} ${styles.sgTagMade}` : styles.sgTag}
                  aria-pressed={clipSelected}
                  aria-label={tip}
                  title={tip}
                  onClick={() => onSelect({ anchor: cell.id, clip: true })}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => { const file = dragFile(event); if (file && studioMediaKind(file) === 'video') { event.preventDefault(); onDropVideo(cell.id, file); } }}
                  {...menuHandlers((at) => open(tag.name, clipMenu(cell), at))}
                >
                  {tag.state === 'making'
                    ? <span className={styles.sgDots} aria-hidden="true"><i /><i /><i /></span>
                    : formatLength(tag.seconds)}
                  {tag.stale ? <span className={`${styles.dot} ${styles.dotWarning} ${styles.sgTagFlag}`} aria-hidden="true" /> : null}
                </button>
              ) : null}
            </li>
          );
        })}
        <li
          className={styles.sgCell}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); const file = dragFile(event); if (file && studioMediaKind(file) === 'image') onAddAtEnd('continue', file); }}
        >
          <button type="button" className={styles.sgAdd} disabled={busy || (send ? send.blocked !== null : false)} title={send?.reason ?? undefined} onClick={addShot}>
            <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={1.5} />
            Add shot
          </button>
          <span className={styles.sgName} role="status" aria-live="polite">{asked ? 'Asked in the chat' : ''}</span>
        </li>
      </ol>
      {menu ? <StudioMenu label={menu.label} at={menu.at} items={menu.items} onClose={() => setMenu(null)} /> : null}
      {editingScene ? (
        <SceneDialog
          run={editingScene}
          onCancel={() => setEditingScene(null)}
          onSave={(name, world) => { setEditingScene(null); void edit({ type: 'scene', anchor: editingScene.first, name, world }); }}
        />
      ) : null}
    </div>
  );
}

/** A scene's name and its one line about place, time and light, which the agent starts every prompt in the scene with. */
function SceneDialog({ run, onCancel, onSave }: { run: SceneRun; onCancel: () => void; onSave: (name: string, world: string) => void }) {
  const [name, setName] = useState(run.name);
  const [world, setWorld] = useState(run.world);
  const design = studioNext('design');
  return (
    <Modal isOpen onClose={onCancel} title={`Scene ${String(run.number)}`} size="sm">
      <form className={styles.sceneForm} onSubmit={(event) => { event.preventDefault(); onSave(name, world); }}>
        <TextField label={design ? 'Scene name' : 'Name'} value={name} maxLength={120} placeholder="The getaway" autoFocus onChange={(event) => setName(event.currentTarget.value)} />
        <TextField label={design ? 'Where it is' : 'Where and when'} value={world} maxLength={400} placeholder="Highway at dusk, red sports car, police lights" onChange={(event) => setWorld(event.currentTarget.value)} />
        <p className={styles.dialogText}>The agent starts every {design ? 'picture' : 'image'} and clip prompt in this scene with this line, so its shots look like one place.</p>
        <div className={styles.dialogActions}>
          <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function Shot({ track, anchor, index, size, selection, busy, renaming, url, onSelect, onRename, edit, onDropImage, onDropVideo, onUpload, onLibrary, onUpdate }: {
  track: StudioTrack;
  anchor: TrackAnchor;
  index: number;
  size: { width: number; height: number };
  selection: Selection;
  busy: boolean;
  renaming: boolean;
  url: (file: string) => string;
  onSelect: (selection: Selection) => void;
  onRename: (on: boolean) => void;
  edit: (change: TrackEdit) => Promise<StudioEditResult | null>;
  onDropImage: (anchor: string, file: string) => void;
  onDropVideo: (anchor: string, file: string) => void;
  onUpload: (anchor: string) => void;
  onLibrary: () => void;
  onUpdate: ((anchors: string[]) => void) | null;
}) {
  const next = track.anchors[index + 1];
  const clip = anchor.clip;
  const state = clip ? clipState(track, index) : null;
  const imageSelected = selection?.anchor === anchor.id && !selection.clip;
  const clipSelected = selection?.anchor === anchor.id && selection.clip;
  const active = selection?.anchor === anchor.id;
  const title = shotTitle(track, anchor.id);
  const design = studioNext('design');
  const item = useRef<HTMLLIElement>(null);
  // The selected shot stays in view on the strip, a new one at the end included.
  useEffect(() => {
    if (!active) return undefined;
    // After layout, so a shot just added at the end is measured before the strip scrolls to it.
    const frame = requestAnimationFrame(() => item.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [active, selection?.clip, track.anchors.length]);

  const menu = [
    { section: anchorName(track, anchor.id), label: 'Rename', onSelect: () => onRename(true) },
    { section: anchorName(track, anchor.id), label: design ? 'Upload picture…' : 'Upload image…', disabled: busy, onSelect: () => onUpload(anchor.id) },
    { section: anchorName(track, anchor.id), label: 'From the library…', onSelect: () => { onSelect({ anchor: anchor.id, clip: false }); onLibrary(); } },
    ...anchor.earlier.map((file) => ({ section: design ? 'Earlier pictures' : 'Earlier images', label: track.labels[file] ?? file.split('/').pop() ?? file, disabled: busy, onSelect: () => onDropImage(anchor.id, file) })),
    ...(clip?.versions ?? []).map((version, number) => ({
      section: `${design ? 'Takes' : 'Versions'} of ${clipName(track, anchor.id)}`,
      label: `${design ? 'Take ' : 'v'}${String(number + 1)}${version.seconds ? `, ${design ? formatLength(version.seconds) : formatSeconds(version.seconds)}` : ''}${version.label ? `, ${version.label}` : ''}`,
      checked: version.file === clip?.use,
      disabled: busy,
      onSelect: () => { void edit({ type: 'use-version', anchor: anchor.id, file: version.file }); },
    })),
    { section: 'Order', label: 'Move earlier', disabled: busy || index === 0, onSelect: () => { void edit({ type: 'move-anchor', anchor: anchor.id, to: index - 1 }); } },
    { section: 'Order', label: 'Move later', disabled: busy || !next, onSelect: () => { void edit({ type: 'move-anchor', anchor: anchor.id, to: index + 1 }); } },
    { section: 'Order', label: design ? 'Remove from the film' : 'Remove from track', description: 'Its files stay in the library', tone: 'danger' as const, disabled: busy, onSelect: () => { void edit({ type: 'remove-anchor', anchor: anchor.id }).then((done) => { if (done) onSelect(null); }); } },
  ];

  return (
    <li
      ref={item}
      className={`${styles.shot} ${active ? styles.shotActive : ''}`}
      onDragOver={(event) => { if (event.dataTransfer.types.includes(SHOT_DRAG)) event.preventDefault(); }}
      onDrop={(event) => {
        const moved = event.dataTransfer.getData(SHOT_DRAG);
        if (!moved || moved === anchor.id) return;
        event.preventDefault();
        void edit({ type: 'move-anchor', anchor: moved, to: index });
      }}
    >
      <div className={styles.shotHead}>
        {renaming ? (
          <input
            className={styles.titleInput}
            aria-label={`Title of ${anchorName(track, anchor.id)}`}
            defaultValue={anchor.title}
            placeholder="Shot title"
            maxLength={120}
            autoFocus
            onBlur={(event) => { onRename(false); if (event.target.value.trim() !== anchor.title) void edit({ type: 'title', anchor: anchor.id, title: event.target.value }); }}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.currentTarget.value = anchor.title; event.currentTarget.blur(); } }}
          />
        ) : (
          <span
            className={styles.title}
            title={`${title}. Double-click to rename, drag to reorder`}
            draggable
            onDragStart={(event) => { event.dataTransfer.setData(SHOT_DRAG, anchor.id); event.dataTransfer.effectAllowed = 'move'; }}
            onDoubleClick={() => onRename(true)}
            onClick={() => onSelect({ anchor: anchor.id, clip: false })}
          >
            {title}
          </span>
        )}
        {active ? (
          <ActionMenu
            label={`Actions for ${anchorName(track, anchor.id)}`}
            width={230}
            className={styles.shotMenu}
            trigger={<HugeiconsIcon icon={MoreHorizontalIcon} size={design ? 16 : 14} strokeWidth={design ? 1.5 : 1.8} />}
            items={menu}
          />
        ) : null}
      </div>
      <div className={styles.shotRow}>
        <button
          type="button"
          className={design && !anchor.image ? `${styles.image} ${styles.imageNotMade}` : styles.image}
          style={{ width: `${String(size.width)}px`, height: `${String(size.height)}px` }}
          aria-pressed={imageSelected}
          aria-label={anchorName(track, anchor.id)}
          onClick={() => onSelect({ anchor: anchor.id, clip: false })}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { const file = dragFile(event); if (file && studioMediaKind(file) === 'image') { event.preventDefault(); onDropImage(anchor.id, file); } }}
        >
          {anchor.image ? <img src={url(anchor.image)} alt="" draggable={false} /> : <span className={styles.imageEmpty}>{design ? <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={1.5} /> : '+'}</span>}
        </button>
        {clip ? (
          <ClipTile
            track={track}
            anchor={anchor}
            selected={clipSelected}
            busy={busy}
            stale={state === 'stale' ? staleText(track, index, design) : null}
            updating={state === 'stale' && clipUpdating(anchor)}
            onUpdate={onUpdate ? () => onUpdate([anchor.id]) : null}
            url={url}
            onSelect={() => onSelect({ anchor: anchor.id, clip: true })}
            onLength={(seconds) => { void edit({ type: 'clip', anchor: anchor.id, plannedSeconds: seconds }); }}
            onDropVideo={(file) => onDropVideo(anchor.id, file)}
          />
        ) : null}
        {clip && next ? (
          <ActionMenu
            label={`After ${clipName(track, anchor.id)}: ${clip.then === 'cut' ? 'Cut' : clip.then === 'extend' ? 'Extend' : 'not chosen'}`}
            align="start"
            width={240}
            triggerStyle="plain"
            className={`${styles.marker} ${clip.then === null ? styles.markerOpen : ''}`}
            trigger={<span aria-hidden="true">{design ? (clip.then === 'cut' ? 'Cut' : clip.then === 'extend' ? 'Extend' : 'Choose') : clip.then === 'cut' ? '✂' : clip.then === 'extend' ? '→' : '?'}</span>}
            items={[
              { label: `Cut to ${anchorName(track, next.id)}`, description: 'A hard cut; a new scene starts', checked: clip.then === 'cut', disabled: busy, onSelect: () => { void edit({ type: 'then', anchor: anchor.id, then: 'cut' }); } },
              {
                label: clip.end !== null && next.from?.clip !== clip.id ? 'Extend from this frame' : `Extend into ${anchorName(track, next.id)}`,
                description: clip.end !== null && next.from?.clip !== clip.id ? `The end frame becomes ${anchorName(track, next.id)}` : `The clip lands on ${anchorName(track, next.id)}`,
                checked: clip.then === 'extend',
                disabled: busy,
                onSelect: () => { void edit({ type: 'then', anchor: anchor.id, then: 'extend' }); },
              },
            ]}
          />
        ) : null}
      </div>
    </li>
  );
}

const PX_PER_SECOND = 14;

/** What the tooltip says about an out-of-date clip. */
function staleText(track: StudioTrack, index: number, design = false): string {
  const picture = design ? 'picture' : 'image';
  const next = track.anchors[index + 1];
  const shot = next ? anchorName(track, next.id) : 'the next shot';
  switch (clipStaleReason(track, index)) {
    case 'cut': return `Made for a Cut: it doesn't land on ${shot}'s ${picture}`;
    case 'end': return `Lands on an earlier ${picture} of ${shot}`;
    case 'extend': return `Made for an Extend: it lands on ${shot}'s ${picture}`;
    default: return design ? 'Made from a picture you have since replaced' : 'Made from an image you have since replaced';
  }
}

function ClipTile({ track, anchor, selected, busy, stale, updating, onUpdate, url, onSelect, onLength, onDropVideo }: {
  track: StudioTrack;
  anchor: TrackAnchor;
  selected: boolean;
  busy: boolean;
  /** Why the clip is out of date, or null. */
  stale: string | null;
  /** Asked for again and not delivered yet. */
  updating: boolean;
  onUpdate: (() => void) | null;
  url: (file: string) => string;
  onSelect: () => void;
  onLength: (seconds: number) => void;
  onDropVideo: (file: string) => void;
}) {
  const clip = anchor.clip!;
  const makingList = useContext(MakingContext);
  const design = studioNext('design');
  const [dragging, setDragging] = useState<{ x: number; from: number; seconds: number } | null>(null);
  const seconds = dragging?.seconds ?? (clip.use ? clipPlaySeconds(clip) : clip.plannedSeconds);
  const width = Math.max(84, Math.min(220, 56 + seconds * 8));
  const empty = !clip.use;

  const startDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging({ x: event.clientX, from: clip.plannedSeconds, seconds: clip.plannedSeconds });
  };
  const moveDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!dragging) return;
    const value = Math.round(dragging.from + (event.clientX - dragging.x) / PX_PER_SECOND);
    setDragging({ ...dragging, seconds: Math.max(MIN_CLIP_SECONDS, Math.min(MAX_CLIP_SECONDS, value)) });
  };
  const endDrag = () => {
    if (!dragging) return;
    if (dragging.seconds !== clip.plannedSeconds) onLength(dragging.seconds);
    setDragging(null);
  };

  return (
    <div className={styles.clipWrap} style={{ width: `${String(width)}px` }}>
      <button
        type="button"
        className={`${styles.clip} ${empty ? styles.clipEmpty : styles.clipMade} ${stale ? styles.clipStale : ''}`}
        aria-pressed={selected}
        aria-label={`${clipName(track, anchor.id)}, ${empty ? `${design ? 'not made' : 'empty'}, ${String(clip.plannedSeconds)} s planned` : stale ? `out of date: ${stale}` : 'ready'}`}
        title={stale ?? undefined}
        onClick={onSelect}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { const file = dragFile(event); if (file && studioMediaKind(file) === 'video') { event.preventDefault(); onDropVideo(file); } }}
      >
        {/* A frame of the clip in use: in colour, or greyed while it is made from an image since replaced. */}
        {clip.use ? <video className={styles.clipFrame} src={`${url(clip.use)}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true" /> : null}
        <span className={styles.clipName}>{clipName(track, anchor.id).replace('Clip ', '')}</span>
        {(() => { const making = makingList.find((entry) => entry.anchor === anchor.id); return making ? <TileMaking making={making} /> : null; })()}
        {stale ? (
          <span className={design ? `${styles.clipMeta} ${styles.clipMetaWords}` : styles.clipMeta}>{updating ? (design ? 'Updating' : 'Updating…') : '\u00a0'}</span>
        ) : (
          <span className={styles.clipMeta}>{design ? formatLength(seconds) : formatSeconds(seconds)}</span>
        )}
      </button>
      {stale && !updating ? (
        <button
          type="button"
          className={styles.clipUpdate}
          disabled={!onUpdate}
          aria-label={`Update ${clipName(track, anchor.id)}`}
          title={onUpdate ? (design ? 'Ask the agent to remake it from the new pictures. It quotes first.' : 'Ask the agent to remake it from the new images. It quotes first.') : design ? 'The film chat is busy' : 'The project chat is busy'}
          onClick={(event) => { event.stopPropagation(); onUpdate?.(); }}
        >
          {design ? 'Update' : '↻ Update'}
        </button>
      ) : null}
      {empty && selected ? (
        <span
          className={styles.lengthHandle}
          role="slider"
          tabIndex={0}
          aria-label="Length to make"
          aria-valuemin={MIN_CLIP_SECONDS}
          aria-valuemax={MAX_CLIP_SECONDS}
          aria-valuenow={seconds}
          aria-disabled={busy}
          title="Drag to change the length to make"
          onPointerDown={busy ? undefined : startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={() => setDragging(null)}
          onKeyDown={(event) => {
            if (busy) return;
            const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            const value = Math.max(MIN_CLIP_SECONDS, Math.min(MAX_CLIP_SECONDS, clip.plannedSeconds + step));
            if (value !== clip.plannedSeconds) onLength(value);
          }}
        >
          {dragging ? <span className={styles.lengthTip}>{design ? formatLength(dragging.seconds) : formatSeconds(dragging.seconds)}</span> : null}
        </span>
      ) : null}
    </div>
  );
}

// ---------- library ----------

const LIBRARY_STATUS: Record<StudioLibraryItem['status'], string | null> = { 'in-use': 'In use', earlier: 'Earlier version', export: 'Export', unused: null };

function Library({ items, track, selection, busy, url, onUpload, onUseImage, onInsertImage, onUseVideo, onClose }: {
  items: StudioLibraryItem[];
  track: StudioTrack;
  selection: Selection;
  busy: boolean;
  url: (file: string) => string;
  onUpload: () => void;
  onUseImage: (file: string) => void;
  onInsertImage: (file: string) => void;
  onUseVideo: (file: string) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<'all' | 'image' | 'video'>('all');
  const [picked, pick] = useState<string | null>(null);
  const design = studioNext('design');
  const shown = items.filter((item) => filter === 'all' || item.kind === filter);
  const item = items.find((entry) => entry.file === picked) ?? null;
  const target = selection ? (selection.clip ? clipName(track, selection.anchor) : anchorName(track, selection.anchor)) : null;
  return (
    <section className={styles.library} aria-label="Library">
      <div className={styles.libraryHead}>
        <h3 className={styles.heading}>Library</h3>
        <Segmented label="Show" value={filter} options={[{ value: 'all', label: 'All' }, { value: 'image', label: design ? 'Pictures' : 'Images' }, { value: 'video', label: design ? 'Clips' : 'Videos' }]} onChange={setFilter} />
        <Button size="sm" variant="outline" disabled={busy} onClick={onUpload}>Upload…</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      <p className={styles.hint}>{design ? 'Everything this film has made or been given, earlier takes included. Drag a picture onto a shot, a clip onto its place in the film, or pick one.' : 'Everything this project has made or been given, earlier versions included. Drag a picture onto a shot, a video onto a clip, or pick one.'}</p>
      {shown.length === 0 ? <p className={styles.hint}>Nothing here yet.</p> : (
        <ul className={styles.libraryGrid}>
          {shown.map((entry) => (
            <li key={entry.file}>
              <button
                type="button"
                className={styles.libraryItem}
                aria-pressed={picked === entry.file}
                draggable
                onDragStart={(event) => { event.dataTransfer.setData(FILE_DRAG, entry.file); event.dataTransfer.effectAllowed = 'copy'; }}
                onClick={() => pick(picked === entry.file ? null : entry.file)}
                title={entry.file}
              >
                {entry.kind === 'image'
                  ? <img src={url(entry.file)} alt="" draggable={false} loading="lazy" />
                  : <video src={url(entry.file)} muted preload="metadata" />}
                <span className={styles.libraryLabel}>{entry.label}</span>
                {LIBRARY_STATUS[entry.status] ? <span className={styles.libraryStatus}>{LIBRARY_STATUS[entry.status]}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      {item ? (
        <div className={styles.row}>
          <span className={styles.hint}>{item.label}</span>
          {item.kind === 'image' && selection && !selection.clip ? <Button size="sm" disabled={busy} onClick={() => onUseImage(item.file)}>Use for {target}</Button> : null}
          {item.kind === 'image' ? <Button size="sm" variant="outline" disabled={busy} onClick={() => onInsertImage(item.file)}>{selection ? `Insert after ${anchorName(track, selection.anchor)}` : 'Add at the end'}</Button> : null}
          {item.kind === 'video' && selection?.clip ? <Button size="sm" disabled={busy} onClick={() => onUseVideo(item.file)}>Use for {target}</Button> : null}
          {item.kind === 'video' && !selection?.clip ? <span className={styles.hint}>{design ? 'Select a clip on the storyboard to use this one.' : 'Select a clip on the storyboard to use this video.'}</span> : null}
        </div>
      ) : null}
    </section>
  );
}

// ---------- replace ----------

function ReplaceDialog({ track, anchorId, file, canSend, onCancel, onReplace }: {
  track: StudioTrack;
  anchorId: string;
  file: string;
  canSend: boolean;
  onCancel: () => void;
  onReplace: (remake: boolean) => Promise<void>;
}) {
  const touching = clipsTouching(track, anchorId, file).map((id) => clipName(track, id));
  const design = studioNext('design');
  return (
    <Modal isOpen onClose={onCancel} title={`Replace the ${design ? 'picture' : 'image'} of ${anchorName(track, anchorId)}?`} size="sm">
      <p className={styles.dialogText}>
        {touching.join(' and ')} {touching.length === 1 ? 'was' : 'were'} not made from this {design ? 'picture' : 'image'}. Make {touching.length === 1 ? 'it' : 'them'} again so the film matches, or keep {touching.length === 1 ? 'it' : 'them'} as {touching.length === 1 ? 'it is' : 'they are'}. The old {design ? 'picture' : 'image'} and clips stay in the library.
      </p>
      <div className={styles.dialogActions}>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="outline" onClick={() => { void onReplace(false); }}>{design ? 'Replace picture only' : 'Replace image only'}</Button>
        <Button disabled={!canSend} onClick={() => { void onReplace(true); }}>Replace and get a quote</Button>
      </div>
    </Modal>
  );
}
