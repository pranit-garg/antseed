import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, EmptyState, LoadingRows, Modal, TextField } from '@antseed/ui';
import { HugeiconsIcon } from '@hugeicons/react';
import { Film01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons';
import type { StudioProjectSummary } from '../../../../shared/studio.js';
import { formatRelativeTime } from '../../../core/format';
import { useCachedResource } from '../../../modules/app/cached-resource';
import { getUiStateRef } from '../../../core/store';
import { studioFileUrl } from '../../../modules/studio/board-view';
import { openStudioProject, holdSend, useOpenStudioProject } from '../../../modules/studio/open-project';
import { studioProjectResource, studioProjectsResource } from '../../../modules/studio/resources';
import { composerContext, type OfferedContext, type TrackSelection } from '../../../modules/studio/track-view';
import { useActions } from '../../hooks/useActions';
import { useUiSelector } from '../../hooks/useUiSelector';
import { useRetainedState } from '../../hooks/useRetainedState';
import type { ViewName } from '../../types';
import { StudioBoard } from '../studio/StudioBoard';
import { TrackEditor } from '../studio/TrackEditor';
import { studioDemo, studioNext } from '../studio/next/flags';
import { NewFilmDialog } from '../studio/next/Sheets';
import { VprPage } from '../vpr/VprKit';
import { ChatView, type ChatContext } from './ChatView';
import styles from './StudioView.module.scss';
import home from '../studio/next/home.module.scss';
import { countsLine, editedAgo, FILM_STARTS, planRequest, shotIndexAt, spentText, UNTITLED_FILM, type PlanBrief } from '../studio/next/homeCards';

const EMPTY_ANT_URL = new URL('../../../assets/v4/ant/idle.png', import.meta.url).href;

type Props = { onSelectView?: (view: ViewName) => void };

const AGENT_HINT = 'Tell the agent what the film is about, or select a shot or a clip and say what it should do. It quotes every image and clip before anything is paid for.';

export function StudioView({ onSelectView }: Props) {
  const openProjectId = useOpenStudioProject();
  const setOpenProjectId = openStudioProject;
  return (
    <section className="view view-studio view-pinned-header" role="tabpanel">
      {openProjectId ? (
        <StudioProject key={openProjectId} id={openProjectId} onClose={() => setOpenProjectId(null)} onSelectView={onSelectView} />
      ) : (
        <StudioProjects onOpen={setOpenProjectId} />
      )}
    </section>
  );
}

function StudioProjects({ onOpen }: { onOpen: (id: string) => void }) {
  const design = studioNext('design');
  const projects = useCachedResource(studioProjectsResource);
  const [creating, setCreating] = useState(() => studioDemo().has('new-film'));
  // The start the user picked on a first visit; it goes to the agent with the idea.
  const [starter, setStarter] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<StudioProjectSummary | null>(null);
  const [deleting, setDeleting] = useState<StudioProjectSummary | null>(null);
  const [alert, setAlert] = useState('');
  const [now] = useState(() => Date.now());
  const list = projects.data;
  const closeCreate = () => {
    setCreating(false);
    setStarter(null);
  };

  const dialogs = creating && studioNext('plan') ? (
    <NewFilmDialog
      onClose={closeCreate}
      pathOf={(file) => window.antseedDesktop?.pathForFile?.(file) ?? null}
      onCreate={(name, idea, shape, start) => {
        // A film left without a name is made as "Untitled film", and the agent is asked to name it.
        const named = name.trim() !== '';
        const kind = starter;
        void window.antseedDesktop?.studioCreate?.(named ? name : UNTITLED_FILM).then(async (result) => {
          if (!result?.ok || !result.data) return;
          const id = result.data.id;
          // The frame shape is set before the plan, so the agent plans the shots in it.
          if (shape !== '16:9') await window.antseedDesktop?.studioEdit?.(id, { type: 'aspect', aspectRatio: shape })?.catch(() => null);
          closeCreate();
          void studioProjectsResource.reload();
          // The idea goes to the project agent once its chat is open; it answers with a shot plan.
          if (idea) {
            window.sessionStorage.setItem(`antseed:studioIdea:${id}`, JSON.stringify({
              idea,
              shape,
              start,
              ...(kind ? { kind } : {}),
              ...(named ? {} : { nameIt: true }),
            }));
          }
          onOpen(id);
        });
      }}
    />
  ) : creating ? (
    <NewProjectDialog
      onClose={closeCreate}
      onCreated={(id) => {
        closeCreate();
        void studioProjectsResource.reload();
        onOpen(id);
      }}
    />
  ) : null;

  if (design) {
    const duplicate = (project: StudioProjectSummary) => {
      setAlert('');
      void Promise.resolve(window.antseedDesktop?.studioDuplicate?.(project.id))
        .then((result) => { if (!result?.ok) setAlert(result?.error ?? 'Could not duplicate the film'); })
        .catch((err: unknown) => { setAlert(err instanceof Error ? err.message : 'Could not duplicate the film'); })
        .finally(() => { void studioProjectsResource.reload(); });
    };
    return (
      <div className={home.page} data-view-scroll>
        <div className={home.titleLine}>
          <div className={home.titleGroup}>
            <h1 className={home.title}>Studio</h1>
            <span className={home.beta}>Beta</span>
          </div>
          <button type="button" className={home.newFilm} onClick={() => setCreating(true)}>New film</button>
        </div>
        <p className={home.sub}>Storyboard a film shot by shot. The agent prices every image and clip, and you approve before anything is spent.</p>
        <div className={home.body}>
          {alert ? <p className={`${styles.notice} ${home.alert}`} role="alert"><span className={styles.dot} aria-hidden="true" />{alert}</p> : null}
          {list === null ? (
            projects.error
              ? <p className={styles.notice} role="status"><span className={styles.dot} aria-hidden="true" />{projects.error}</p>
              : <LoadingRows rows={3} height={56} />
          ) : list.length === 0 ? (
            <div className={home.empty}>
              <img className={home.emptyAnt} src={EMPTY_ANT_URL} alt="" width={72} height={72} />
              <h2 className={home.lead}>Start with an idea.<span>The agent prices every shot.</span></h2>
              <p className={home.emptyBody}>Describe the film, get a shot plan with a price on each picture and clip, and approve what you want made. Trimming and reordering are free.</p>
              <div className={home.starts}>
                {FILM_STARTS.map((start) => (
                  <button
                    key={start}
                    type="button"
                    className={home.ghost}
                    onClick={() => {
                      setStarter(start);
                      setCreating(true);
                    }}
                  >
                    {start}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className={home.grid}>
              {list.map((project) => (
                <FilmCard
                  key={project.id}
                  project={project}
                  now={now}
                  onOpen={onOpen}
                  onRename={setRenaming}
                  onDuplicate={duplicate}
                  onDelete={setDeleting}
                />
              ))}
            </ul>
          )}
        </div>
        {dialogs}
        {renaming ? (
          <RenameFilmDialog
            project={renaming}
            onClose={() => setRenaming(null)}
            onDone={() => {
              setRenaming(null);
              void studioProjectsResource.reload();
            }}
          />
        ) : null}
        {deleting ? (
          <DeleteFilmDialog
            project={deleting}
            onClose={() => setDeleting(null)}
            onDone={() => {
              setDeleting(null);
              void studioProjectsResource.reload();
            }}
          />
        ) : null}
      </div>
    );
  }

  return (
    <VprPage
      title="Studio"
      root
      subtitle="Make a film as a storyboard of shots with a generated clip between each pair. Trim, replace and reorder for free; the agent quotes every image and clip before anything is paid for."
      action={<Button variant="brand" onClick={() => setCreating(true)}>New project</Button>}
    >
      <div className={styles.column}>
        {list === null ? (
          projects.error
            ? <p className={styles.notice} role="status"><span className={styles.dot} aria-hidden="true" />{projects.error}</p>
            : <LoadingRows rows={3} height={56} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={<HugeiconsIcon icon={Film01Icon} size={20} strokeWidth={1.6} />}
            title="No projects yet"
            body="A project keeps its images, clips, earlier versions and exports together, in one folder on this computer."
          />
        ) : (
          <ul className={styles.projects}>
            {list.map((project) => <ProjectCard key={project.id} project={project} onOpen={onOpen} />)}
          </ul>
        )}
      </div>
      {dialogs}
    </VprPage>
  );
}

type FilmCardProps = {
  project: StudioProjectSummary;
  now: number;
  onOpen: (id: string) => void;
  onRename: (project: StudioProjectSummary) => void;
  onDuplicate: (project: StudioProjectSummary) => void;
  onDelete: (project: StudioProjectSummary) => void;
};

function FilmCard({ project, now, onOpen, onRename, onDuplicate, onDelete }: FilmCardProps) {
  const [menu, setMenu] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [shot, setShot] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const stills = project.stills ?? [];
  const pictures = stills.length > 0
    ? stills.map((path) => studioFileUrl(project.id, path, project.updatedAt))
    : project.cover ? [studioFileUrl(project.id, project.cover.path, project.cover.version)] : [];
  const current = shot !== null && shot < pictures.length ? shot : 0;
  const edited = editedAgo(project.updatedAt, now);
  const spent = spentText(project.spentUsd);

  useEffect(() => {
    if (!menu) return undefined;
    const onDown = (event: MouseEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenu(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const pick = (run: () => void) => () => {
    setMenu(false);
    run();
  };

  return (
    <li
      className={home.card}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu(true);
      }}
    >
      <button type="button" className={home.open} onClick={() => onOpen(project.id)}>
        <span
          className={home.thumb}
          onMouseEnter={() => setHovered(true)}
          onMouseMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setShot(shotIndexAt(event.clientX - rect.left, rect.width, pictures.length));
          }}
          onMouseLeave={() => setShot(null)}
        >
          {pictures.length === 0 ? <HugeiconsIcon icon={Film01Icon} size={16} strokeWidth={1.5} /> : null}
          {pictures.slice(0, hovered ? pictures.length : 1).map((src, index) => (
            <img key={src} src={src} alt="" loading="lazy" className={index === current ? undefined : home.shotOff} />
          ))}
          {pictures.length > 1 ? (
            <span className={home.dots} aria-hidden="true">
              {pictures.map((src, index) => <i key={src} className={index === current ? home.dotOn : undefined} />)}
            </span>
          ) : null}
        </span>
        <span className={`${home.row} ${home.rowFirst}`}>
          <span className={home.name} title={project.name}>{project.name}</span>
          {edited ? <span className={home.edited}>{edited}</span> : null}
        </span>
        <span className={home.row}>
          <span className={home.meta}>{countsLine(project)}</span>
          {spent ? <span className={home.spent}>{spent}</span> : null}
        </span>
      </button>
      <div className={home.menuHost} ref={menuRef}>
        <button
          type="button"
          className={home.more}
          aria-label={`Options for ${project.name}`}
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu((open) => !open)}
        >
          <HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={1.5} />
        </button>
        {menu ? (
          <div className={home.menu} role="menu" aria-label={`Options for ${project.name}`}>
            <button type="button" role="menuitem" className={home.item} autoFocus onClick={pick(() => onRename(project))}>Rename</button>
            <button type="button" role="menuitem" className={home.item} onClick={pick(() => onDuplicate(project))}>Duplicate</button>
            <button type="button" role="menuitem" className={home.item} onClick={pick(() => onOpen(project.id))}>Export</button>
            <span className={home.hairline} role="separator" />
            <button type="button" role="menuitem" className={`${home.item} ${home.itemDanger}`} onClick={pick(() => onDelete(project))}>Delete</button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function RenameFilmDialog({ project, onClose, onDone }: { project: StudioProjectSummary; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(project.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.antseedDesktop?.studioRename?.(project.id, name);
      if (result?.ok) onDone();
      else setError(result?.error ?? 'Could not rename the film');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={busy ? () => {} : onClose} title="Rename film" size="sm">
      <form className={styles.form} onSubmit={(event) => { void submit(event); }}>
        <TextField
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={error}
          maxLength={120}
          autoFocus
        />
        <div className={styles.formActions}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy || !name.trim()}>Rename</Button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteFilmDialog({ project, onClose, onDone }: { project: StudioProjectSummary; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.antseedDesktop?.studioDelete?.(project.id);
      if (result?.ok) onDone();
      else setError(result?.error ?? 'Could not move the film to the Trash');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={busy ? () => {} : onClose} title="Delete film" size="sm">
      <div className={styles.form}>
        <p className={home.confirm}>Move {project.name} to the Trash? You can restore it from the Trash.</p>
        {error ? <p className={styles.notice} role="alert"><span className={styles.dot} aria-hidden="true" />{error}</p> : null}
        <div className={styles.formActions}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => { void remove(); }} disabled={busy}>Move to Trash</Button>
        </div>
      </div>
    </Modal>
  );
}

function ProjectCard({ project, onOpen }: { project: StudioProjectSummary; onOpen: (id: string) => void }) {
  const shots = project.shotCount === 0 ? 'Empty' : `${String(project.shotCount)} shot${project.shotCount === 1 ? '' : 's'}`;
  return (
    <li>
      <button type="button" className={styles.project} onClick={() => onOpen(project.id)}>
        <span className={styles.cover}>
          {project.cover ? (
            <img src={studioFileUrl(project.id, project.cover.path, project.cover.version)} alt="" loading="lazy" />
          ) : (
            <HugeiconsIcon icon={Film01Icon} size={22} strokeWidth={1.5} />
          )}
        </span>
        <span className={styles.projectName} title={project.name}>{project.name}</span>
        <span className={styles.projectMeta}>{shots} · {formatRelativeTime(project.updatedAt)}</span>
      </button>
    </li>
  );
}

function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.antseedDesktop?.studioCreate?.(name);
      if (result?.ok && result.data) onCreated(result.data.id);
      else setError(result?.error ?? 'Could not create the project');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={busy ? () => {} : onClose} title="New project" size="sm">
      <form className={styles.form} onSubmit={(event) => { void submit(event); }}>
        <TextField
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Lighthouse in a storm"
          hint="You can describe the idea to the agent next."
          error={error}
          maxLength={120}
          autoFocus
        />
        <div className={styles.formActions}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create project'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function StudioProject({ id, onClose, onSelectView }: { id: string; onClose: () => void; onSelectView?: (view: ViewName) => void }) {
  const actions = useActions();
  const resource = useMemo(() => studioProjectResource(id), [id]);
  const project = useCachedResource(resource);
  const [chatReady, setChatReady] = useState(false);
  const [offered, setOffered] = useState<OfferedContext<ChatContext>>({ context: null, selection: null });
  // The selection whose chip the user removed: it stays off until they select again.
  const [dismissed, setDismissed] = useState<TrackSelection | null>(null);
  const context = composerContext(offered, dismissed);
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState('');
  const sending = useUiSelector(state => state.chatSending || state.chatInputDisabled || !state.chatSelectedModelId);
  const hasOpenChat = useUiSelector((state) => state.chatActiveConversation !== null);
  const splitRef = useRef<HTMLDivElement>(null);
  const onShow = (): boolean => !splitRef.current?.closest('[aria-hidden="true"]');
  // The chat this project talks to, or false once it is off screen or closed.
  const projectChat = (): string | null | false => (splitRef.current && onShow() ? getUiStateRef().chatActiveConversation : false);

  useEffect(() => {
    if (!onShow()) return undefined;
    let current = true;
    void actions.openStudioProject(id).finally(() => {
      if (current) setChatReady(true);
    });
    return () => {
      current = false;
      actions.leaveStudioProject();
    };
  }, [actions, id]);

  useEffect(() => {
    if (chatReady && !hasOpenChat && onShow()) void actions.openStudioProject(id);
  }, [actions, chatReady, hasOpenChat, id]);

  useEffect(() => {
    if (!chatReady || !studioNext('plan')) return;
    const key = `antseed:studioIdea:${id}`;
    const saved = window.sessionStorage.getItem(key);
    if (!saved) return;
    window.sessionStorage.removeItem(key);
    let brief: PlanBrief;
    try {
      brief = JSON.parse(saved) as PlanBrief;
    } catch {
      brief = { idea: saved };
    }
    void actions.sendMessage(planRequest(brief));
  }, [actions, chatReady, id]);

  const detail = project.data;
  return (
    <VprPage title={detail?.project.name ?? 'Studio'} onBack={onClose} fill>
      <div className={styles.split} ref={splitRef}>
        <div className={styles.boardPane} data-view-scroll>
          {detail ? (
            detail.track ? (
              <TrackEditor
                detail={{ ...detail, track: detail.track }}
                canSend={chatReady && !sending}
                beginSend={() => holdSend(projectChat, (text) => { void actions.sendMessage(text); })}
                onContext={(next, selection) => setOffered({ context: next, selection })}
                onChanged={() => { void resource.reload(); }}
              />
            ) : (
              <>
                <div className={styles.legacy}>
                  <p className={styles.notice} role="status"><span className={styles.dot} aria-hidden="true" />This project was made as a storyboard. Open it in the editor to trim, replace and export it; its shots and titles are kept, and its clips each end in a Cut.</p>
                  <Button
                    size="sm"
                    disabled={converting}
                    onClick={() => {
                      setConverting(true);
                      setConvertError('');
                      // A failed attempt says why and leaves the button on, so the user can try again.
                      void Promise.resolve(window.antseedDesktop?.studioEdit?.(id, { type: 'convert' }))
                        .then((result) => { if (!result?.ok) setConvertError(result?.error ?? 'Could not open the track editor'); })
                        .catch((err: unknown) => { setConvertError(err instanceof Error ? err.message : 'Could not open the track editor'); })
                        .finally(() => {
                          setConverting(false);
                          void resource.reload();
                        });
                    }}
                  >
                    Open in the editor
                  </Button>
                  {convertError ? <p className={styles.notice} role="alert"><span className={styles.dot} aria-hidden="true" />{convertError}</p> : null}
                </div>
                <StudioBoard detail={detail} />
              </>
            )
          ) : project.error ? (
            <p className={`${styles.notice} ${styles.paneNotice}`} role="status"><span className={styles.dot} aria-hidden="true" />{project.error}</p>
          ) : (
            <div className={styles.paneNotice}><LoadingRows rows={4} height={40} /></div>
          )}
        </div>
        <aside className={styles.chatPane} aria-label="Project agent">
          {chatReady && detail ? <ChatView embedded emptyHint={AGENT_HINT} context={context} onClearContext={() => setDismissed(offered.selection)} onSelectView={onSelectView} /> : null}
        </aside>
      </div>
    </VprPage>
  );
}
