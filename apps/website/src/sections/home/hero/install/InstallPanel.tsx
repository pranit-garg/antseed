import {useEffect, useRef, useState, type JSX, type RefObject} from 'react';
import clsx from 'clsx';
import {useLocation} from '@docusaurus/router';
import useBrokenLinks from '@docusaurus/useBrokenLinks';
import {AGENT_PROMPT, ASSETS} from '../data';
import {UI_ATTR} from '../seed/hand';
import {AGENT_START_ID} from '../../../../lib/agentStart';
import {useCopy} from '../../../../lib/useCopy';
import {CopyField} from '../../../../parts/CopyField';
import styles from './InstallPanel.module.css';

/** The skill the prompt points the agent at. */
const SKILL_HREF = '/skill.md';

function Check(): JSX.Element {
  return (
    <svg className={styles.check} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" /><path d="M7.4 12.4l3.1 3.1 6.1-6.7" />
    </svg>
  );
}

/**
 * Hands the prompt to the system's share sheet, so a visitor on a phone can send it to the computer their agent runs on. `ready` is
 * false until mounted, and where the browser has no share sheet. `failed` says the sheet would not open; closing it without sharing
 * is no failure, and neither is a second tap while it is open.
 */
function useSendPrompt(): {ready: boolean; failed: boolean; send: () => Promise<void>} {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => setReady(typeof navigator.share === 'function'), []);
  const send = async () => {
    setFailed(false);
    try {
      await navigator.share({title: 'Set up Antseed', text: AGENT_PROMPT});
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      setFailed(name !== 'AbortError' && name !== 'InvalidStateError');
    }
  };
  return {ready, failed, send};
}

/**
 * How to start, the same on every screen: a prompt to copy into a coding agent, which reads the setup skill and does the rest. Once
 * it is copied the block says so and where to paste it. The gateway the skill installs runs on a computer, so on a phone or tablet
 * both ways end there: an agent app that works on the computer, or the prompt sent to it. The two faces share one cell, so the block keeps its
 * height. Where the browser blocks copying, the prompt shows under the button, selected to copy by hand.
 */
export function InstallPanel({rootRef}: {rootRef?: RefObject<HTMLDivElement | null>}): JSX.Element {
  useBrokenLinks().collectAnchor(AGENT_START_ID);
  const {copied: justCopied, copy} = useCopy();
  const {ready: canSend, failed: sendFailed, send} = useSendPrompt();
  const [copied, setCopied] = useState(false);
  const [again, setAgain] = useState(false);
  const [manual, setManual] = useState(false);
  const done = useRef<HTMLParagraphElement>(null);
  const {hash} = useLocation();
  // the menu's link scrolls here: the keyboard and the screen reader come along
  useEffect(() => { if (hash === `#${AGENT_START_ID}`) document.getElementById(AGENT_START_ID)?.focus({preventScroll: true}); }, [hash]);
  // the copy button has left: a keyboard or screen reader goes on from the confirmation
  useEffect(() => { if (copied) done.current?.focus({preventScroll: true}); }, [copied]);
  // cleared first, so a second failed try shows the field again, focused and selected
  const onCopy = async () => {
    setManual(false);
    const ok = await copy(AGENT_PROMPT);
    setAgain(copied);
    setCopied(ok);
    setManual(!ok);
  };
  return (
    <div ref={rootRef} id={AGENT_START_ID} className={styles.install} role="group" aria-label="Set up Antseed with your agent" tabIndex={-1} {...{[UI_ATTR]: ''}}>
      <div className={styles.face} inert={copied}>
        <p className={styles.label}>Copy to your agent</p>
        <div className={styles.prompt}>
          <code className={styles.command}>{AGENT_PROMPT}</code>
          <button className={clsx(styles.action, styles.copy)} type="button" onClick={onCopy}>
            <img src={ASSETS.copy} width={14} height={14} alt="" />
            Copy<span className={styles.onPhone}>&nbsp;the prompt</span>
          </button>
        </div>
        {manual && (
          <div role="alert">
            <p className={styles.foot}>Your browser blocked copying. Copy this line by hand.</p>
            <CopyField value={AGENT_PROMPT} label="Prompt to copy" />
          </div>
        )}
        <p className={styles.foot}>
          Paste it into Claude Code, Codex or any agent<span className={styles.onPhone}> on your computer</span>. It starts you on free models.{' '}
          <a href={SKILL_HREF} target="_blank" rel="noopener">Read the skill →</a>
        </p>
      </div>
      <div className={styles.face} inert={!copied}>
        <p ref={done} className={styles.done} tabIndex={-1}>
          <Check />
          <span>
            <b>Copied to clipboard</b>{' '}
            <span className={styles.onMobile}>Antseed runs on your computer. Paste it there.</span>
            <span className={styles.onComputer}>Now paste it to your agent.</span>
          </span>
        </p>
        <ul className={styles.ways}>
          <li>
            <span className={styles.onMobile}><b>From this device</b> In Claude Code or Codex, pick your computer, not the cloud.</span>
            <span className={styles.onComputer}><b>On this computer</b> Open your agent and paste.</span>
          </li>
          <li>
            <span>
              <b><span className={styles.onMobile}>At your computer</span><span className={styles.onComputer}>On another computer</span></b>{' '}
              {canSend && !sendFailed ? 'Send yourself the prompt.' : 'Open antseed.com there and copy it.'}
            </span>
            {canSend && <button className={styles.action} type="button" onClick={send}>Send →</button>}
          </li>
        </ul>
        <p className={styles.foot}>
          <button type="button" onClick={onCopy}>{again && justCopied ? 'Copied' : 'Copy again'}</button>
          <span aria-hidden="true"> · </span>
          <a href={SKILL_HREF} target="_blank" rel="noopener">Read the skill →</a>
        </p>
        <p className={styles.said} role="status">
          {again && justCopied && 'Copied to clipboard'}{sendFailed && 'The share sheet did not open. Open antseed.com on your computer.'}
        </p>
      </div>
    </div>
  );
}
