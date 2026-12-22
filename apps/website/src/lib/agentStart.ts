/** The homepage block that copies the setup prompt for the visitor's coding agent (InstallPanel). */
export const AGENT_START_ID = 'start';

/** The way to it from the phone menu, and from the nav bar on a phone or tablet. */
export const AGENT_START = {href: `/#${AGENT_START_ID}`, label: 'Copy to your agent →'} as const;
