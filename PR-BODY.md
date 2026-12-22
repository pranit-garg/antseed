## Problem

The Studio beta (the 11 design picks from the 11 Dec review, and the quote and price fixes) existed only as a local test build, so nobody else could review it before it ships.

## Change

This brings the Studio test build into one branch, behind test-build switches (`VITE_STUDIO_NEXT`, `?next=` or the `antseed:studioNext` setting):

- New Studio home and New film flow, with progress and spend on each film card.
- A quote card in the Studio chat with waiting, paid and several-clips states.
- A new editor: film card, play controls beside Storyboard and Timeline, a timeline with lanes for clips, clip sound, music, voice and titles, a storyboard grid, and a clip card with Cut or Extend, model, length, sound and camera.
- Sound, Library and Export panels.
- Auto access for the Studio chat, with a spend cap per video.

Rebased on `main` after the Desktop 0.2.112 release. `main`'s newer Studio status line and box-ant work met this branch in `ChatBoxAnt`, `WalkingAnt` and `ChatView`: with the switches off `main`'s behaviour is kept, and with them on the beta ant line or speech bubble takes over. `main` was then merged in again, last after the Desktop 0.2.117 release. The only file both sides changed is `CHANGELOG.md`, and the Studio line sits under `## Unreleased`.

Left out on purpose: music doesn't dip under the voice yet, there's no cancel or progress percentage while a clip is being made, and there's no strip showing that Auto access is on. These come in follow-up PRs.

## Issue

- Type: feature or behaviour change
- Touches money paths: yes (quote card, approvals and the Auto access spend cap)

No issue. Opened as a draft so Javi and Shahaf can review the Studio beta before anything ships.

## Evidence

- Test: in `apps/desktop`, `pnpm exec vitest run --dir src/renderer`: 610 of 610 passed. Main process (`pnpm run build:main`, then `node --test` on `dist/main`): 628 passed, 3 skipped, 2 failed. Both failures are in `agent-skills.test` ("a key that cannot be written puts every swapped copy back" and "installing one agent after a failed sync..."), which this branch doesn't touch: they make a file read-only with `chmod`, and the run was as root, so the write didn't fail. `tsc` for the renderer and main configs: no errors.
- Before and after: the left of each picture is Studio on `main` as of 11 Dec; the right is this branch's test build on 13 Dec, before the rebase onto 0.2.112. The sidebar with the balance is cropped out.

![Studio home](https://raw.githubusercontent.com/pranit-garg/antseed/chore/studio-beta-screenshots/1-home.jpg)

![Editor and timeline](https://raw.githubusercontent.com/pranit-garg/antseed/chore/studio-beta-screenshots/2-editor.jpg)

![Quote card in the chat](https://raw.githubusercontent.com/pranit-garg/antseed/chore/studio-beta-screenshots/3-quote.jpg)

- Not checked: tests ran on Node 22, not 24, and before `main` was merged in. The commits that came in with `main` since then change no file this branch changes except `CHANGELOG.md`, and in `apps/desktop` they only bump the version and change two lines of `config-io.ts`, so the tests were not rerun. Screenshots were not retaken after the rebase. No hand check of Studio with every switch off beyond the tests.

- [ ] One problem only. No unrelated changes.
- [x] CHANGELOG.md updated, or this PR says it has no user-facing change.
- [ ] I have read the whole diff and I am responsible for it, including any AI-written code.
