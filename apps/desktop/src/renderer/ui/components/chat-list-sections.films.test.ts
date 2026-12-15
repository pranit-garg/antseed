import { describe, expect, it } from 'vitest';
import { buildChatSections, filmNameMap, studioFilmName } from './chat-list-sections';

const FILM_FOLDER = '/Users/me/.antseed/studio/studio-launch-film-test';

describe('filmNameMap', () => {
  it('maps a film id to its trimmed name and skips blank names', () => {
    const names = filmNameMap([
      { id: 'studio-launch-film-test', name: '  Studio launch film (test copy) ' },
      { id: 'blank', name: '   ' },
    ]);
    expect(names.get('studio-launch-film-test')).toBe('Studio launch film (test copy)');
    expect(names.has('blank')).toBe(false);
  });
});

describe('studioFilmName', () => {
  const names = filmNameMap([{ id: 'studio-launch-film-test', name: 'Studio launch film' }]);

  it('names a folder whose parent is the Studio folder', () => {
    expect(studioFilmName(FILM_FOLDER, names)).toBe('Studio launch film');
    expect(studioFilmName('C:\\Users\\me\\.antseed\\studio\\studio-launch-film-test', names)).toBe('Studio launch film');
  });

  it('returns null for other folders, unknown films and a missing map', () => {
    expect(studioFilmName('/Users/me/code/studio-launch-film-test', names)).toBeNull();
    expect(studioFilmName('/Users/me/.antseed/studio/other-film', names)).toBeNull();
    expect(studioFilmName(FILM_FOLDER, undefined)).toBeNull();
    expect(studioFilmName('studio-launch-film-test', names)).toBeNull();
  });
});

describe('buildChatSections with film names', () => {
  const conversations = [
    { id: 'a', workspacePath: FILM_FOLDER, updatedAt: 3 },
    { id: 'b', workspacePath: '/Users/me/code/studio-launch-film-test', updatedAt: 2 },
    { id: 'c', workspacePath: '/Users/me/code/site', updatedAt: 1 },
  ];

  it('keeps folder names when no film names are passed', () => {
    const sections = buildChatSections(conversations, { defaultWorkspace: '/Users/me/default' });
    expect(sections.map((section) => section.label)).toEqual([
      'studio-launch-film-test · studio',
      'studio-launch-film-test · code',
      'site',
    ]);
    expect(sections.some((section) => section.film)).toBe(false);
  });

  it('labels a film folder with the film name and leaves other folders alone', () => {
    const sections = buildChatSections(conversations, {
      defaultWorkspace: '/Users/me/default',
      filmNames: filmNameMap([{ id: 'studio-launch-film-test', name: 'Studio launch film' }]),
    });
    expect(sections.map((section) => section.label)).toEqual([
      'Studio launch film',
      'studio-launch-film-test',
      'site',
    ]);
    expect(sections[0]?.film).toBe(true);
    expect(sections[0]?.key).toBe(FILM_FOLDER);
    expect(sections[1]?.film).toBeUndefined();
  });
});
