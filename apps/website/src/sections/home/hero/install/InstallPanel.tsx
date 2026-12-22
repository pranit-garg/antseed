import {useEffect, useState, type JSX, type RefObject} from 'react';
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
 * How to start, the same on every screen: a prompt to copy into a coding agent, which reads the setup skill and does the rest. The
 * block only copies: once it has, the line over the prompt says so and to paste it, and the skill works out where to set Antseed up.
 * Where the browser blocks copying, the prompt shows under the button, selected to copy by hand.
 */
export function InstallPanel({rootRef}: {rootRef?: RefObject<HTMLDivElement | null>}): JSX.Element {
  useBrokenLinks().collectAnchor(AGENT_START_ID);
  const {copied: justCopied, copy} = useCopy();
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const {hash} = useLocation();
  // the menu's link scrolls here: the keyboard and the screen reader come along
  useEffect(() => { if (hash === `#${AGENT_START_ID}`) document.getElementById(AGENT_START_ID)?.focus({preventScroll: true}); }, [hash]);
  // cleared first, so a second failed try shows the field again, focused and selected
  const onCopy = async () => {
    setManual(false);
    const ok = await copy(AGENT_PROMPT);
    setCopied(ok);
    setManual(!ok);
  };
  return (
    <div ref={rootRef} id={AGENT_START_ID} className={styles.install} role="group" aria-label="Set up Antseed with your agent" tabIndex={-1} {...{[UI_ATTR]: ''}}>
      <p className={styles.label} role="status">
        {copied
          ? <><Check /><span><b>Copied to clipboard</b> Now paste it to your agent.</span></>
          : 'Copy to your agent'}
      </p>
      <div className={styles.prompt}>
        <code className={styles.command}>{AGENT_PROMPT}</code>
        <button className={styles.copy} type="button" onClick={onCopy}>
          <img src={ASSETS.copy} width={14} height={14} alt="" />
          {justCopied ? 'Copied' : copied ? 'Copy again' : <>Copy<span className={styles.onPhone}>&nbsp;the prompt</span></>}
        </button>
      </div>
      {manual && (
        <div role="alert">
          <p className={styles.foot}>Your browser blocked copying. Copy this line by hand.</p>
          <CopyField value={AGENT_PROMPT} label="Prompt to copy" />
        </div>
      )}
      <p className={styles.foot}>
        Paste it into Claude Code, Codex or any coding agent.{' '}
        <a href={SKILL_HREF} target="_blank" rel="noopener">Read the skill →</a>
      </p>
    </div>
  );
}
