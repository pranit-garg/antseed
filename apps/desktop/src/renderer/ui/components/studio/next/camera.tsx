/** Camera moves a clip can ask for. Each adds a plain line to the prompt the agent sends to the model. */
export type CameraMove = { id: string; name: string; words: string };

export const CAMERA_MOVES: CameraMove[] = [
  { id: 'still', name: 'Still', words: 'The camera stays still.' },
  { id: 'push', name: 'Push in', words: 'The camera slowly pushes in.' },
  { id: 'pull', name: 'Pull back', words: 'The camera slowly pulls back to reveal more.' },
  { id: 'pan', name: 'Pan', words: 'The camera pans slowly from left to right.' },
  { id: 'orbit', name: 'Orbit', words: 'The camera orbits slowly around the subject.' },
  { id: 'crane', name: 'Crane up', words: 'The camera rises up and over the scene.' },
  { id: 'follow', name: 'Follow', words: 'The camera follows the subject as it moves.' },
  { id: 'handheld', name: 'Handheld', words: 'Handheld camera, small natural shake.' },
];

/** A small drawing of each move: the frame, and an arrow for the way the camera goes. */
export function CameraGlyph({ id, size = 34 }: { id: string; size?: number }) {
  const stroke = { stroke: 'currentColor', strokeWidth: 1.6, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const frame = <rect x="6" y="9" width="28" height="18" rx="2.5" {...stroke} />;
  const body = (() => {
    switch (id) {
      case 'push':
        return <><rect x="13" y="13.5" width="14" height="9" rx="1.5" {...stroke} /><path d="M7 10l5 3.5M33 10l-5 3.5M7 26l5-3.5M33 26l-5-3.5" {...stroke} /></>;
      case 'pull':
        return <><rect x="13" y="13.5" width="14" height="9" rx="1.5" {...stroke} /><path d="M12 13.5 8 11M28 13.5l4-2.5M12 22.5 8 25M28 22.5l4 2.5" {...stroke} /><path d="M8 13v-2h2M32 13v-2h-2M8 23v2h2M32 23v2h-2" {...stroke} /></>;
      case 'pan':
        return <><path d="M11 18h18" {...stroke} /><path d="m25 14 4 4-4 4" {...stroke} /></>;
      case 'orbit':
        return <><ellipse cx="20" cy="18" rx="10" ry="4.5" {...stroke} /><circle cx="20" cy="18" r="1.8" fill="currentColor" /><path d="m27 13.2 3 1.2-1.2 3" {...stroke} /></>;
      case 'crane':
        return <><path d="M20 24V12" {...stroke} /><path d="m16 16 4-4 4 4" {...stroke} /></>;
      case 'follow':
        return <><circle cx="24" cy="18" r="2.2" fill="currentColor" /><path d="M10 18h9" {...stroke} strokeDasharray="2 2.5" /><path d="m16.5 15 3 3-3 3" {...stroke} /></>;
      case 'handheld':
        return <path d="M10 18c2-3 3 3 5 0s3 3 5 0 3 3 5 0 3 3 5 0" {...stroke} />;
      default:
        return <circle cx="20" cy="18" r="2.2" fill="currentColor" />;
    }
  })();
  return (
    <svg width={size} height={size * 0.9} viewBox="0 0 40 36" aria-hidden="true">
      {frame}
      {body}
    </svg>
  );
}
