/**
 * Lines the walking ant shows while a reply is on its way. One is picked at
 * random per turn and re-rolled every few seconds. Keep them short, kind and
 * work-safe; the ant adds the trailing ellipsis.
 */
export const THINKING_PHRASES: readonly string[] = [
  // The originals.
  'Hodl',
  'Brrrr',
  'NGMI',
  'WAGMI',
  'To the moon',
  'Wen channel',
  'gm',
  'Stacking sats',
  'Few understand',
  'LFG',
  'Probably nothing',
  'Aping in',
  'This is the way',
  'Ser, pls wait',
  'Number go up',
  'Diamond hands',
  'p2p2pinging',
  'Foraging for tokens',
  'Pinning to the DHT',
  'Sharding the prompt',
  // More in the old voice.
  'Wen answer',
  'Purr',
  'Ant doing ant things',
  'Probably something',
  'Smol ant, big model',
  'Big ant energy',
  'Wise ant says wait',
  'Ant locked in',
  'Grinding',
  'Tiny ant, huge brain',
  'Ant never sleeps',
  'Gang gang',
];

/**
 * The ant's own lines (one-ant test build, 9 Dec): an ant on the open intelligence network, in place of the crypto
 * memes. Playful, never a fake status (real steps show as they are), and no line claims a speed, a price or a promise.
 */
export const ANT_PHRASES: readonly string[] = [
  'Ants on it',
  'Antennae up',
  'Following the trail',
  'Six legs, full speed',
  'Tiny ant, big model',
  'Going peer to peer',
  'Asking around the network',
  'Tapping antennae with a provider',
  'Carrying it back to the nest',
  'Lifting fifty times my weight',
  'Marching in a straight line',
  'Leaving a trail for next time',
];

/** In Studio the ant is also on set. */
export const STUDIO_PHRASES: readonly string[] = [
  'Lights, camera, antennae',
  'Quiet on set',
  'Rolling camera',
  'Framing the shot',
  'Finding my best side',
  'Directing six-legged extras',
  'Lining up the next take',
  'Pulling focus',
  'Holding the boom mic',
  'Waiting for golden hour',
  'Ants on it',
  'Six legs, full speed',
  'Carrying it back to the nest',
  'Tapping antennae with a provider',
];

/**
 * Studio, 11 Dec design. Planning lines show while the agent reads, plans or prices: none of them
 * says a take is being made, so nothing reads as spend already started.
 */
export const STUDIO_PLANNING_PHRASES: readonly string[] = [
  'Sketching the storyboard',
  'Scouting locations',
  'Checking the call sheet',
  'Still carrying it',
  'The seed is heavier than it looked',
  'Stopped to look at a leaf. Back now',
  'Queueing behind the other ants',
  'Took the long way round',
];

/** Only while a paid picture or clip is really being made. */
export const STUDIO_MAKING_PHRASES: readonly string[] = [
  'Rolling camera',
  'Quiet on set',
  'Pulling focus',
  'Holding the boom mic',
  'Still carrying it',
  'Queueing behind the other ants',
];

/** A line from `list`, never the one showing now. */
export function pickPhrase(list: readonly string[], exclude?: string, random: () => number = Math.random): string {
  const pick = () => list[Math.floor(random() * list.length)]!;
  for (let i = 0; i < 6; i += 1) {
    const phrase = pick();
    if (phrase !== exclude) return phrase;
  }
  return pick();
}

export function pickThinkingPhrase(exclude?: string, random: () => number = Math.random): string {
  const pick = () => THINKING_PHRASES[Math.floor(random() * THINKING_PHRASES.length)];
  for (let i = 0; i < 6; i += 1) {
    const phrase = pick();
    if (phrase !== exclude) return phrase;
  }
  return pick();
}
