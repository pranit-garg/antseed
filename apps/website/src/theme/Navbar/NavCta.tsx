import type {JSX} from 'react';
import clsx from 'clsx';
import NavLink from './NavLink';
import {GATEWAY} from '@site/src/lib/gateway';
import {AGENT_START} from '@site/src/lib/agentStart';
import styles from './NavCta.module.css';

/**
 * The bar's setup buttons: Set Up Gateway, and on a phone or tablet whose window is wide enough for the bar's links (from 1080px,
 * no burger to open the phone menu that carries it) the way to the homepage's agent prompt in its place. CSS swaps them (html[data-mobile-device], set
 * by Root.tsx).
 */
export function NavSetupLinks(): JSX.Element {
  return (
    <>
      <NavLink item={AGENT_START} className={clsx(styles.cta, styles.agentStart)} />
      <NavLink item={GATEWAY} className={clsx(styles.cta, styles.gateway)} />
    </>
  );
}
