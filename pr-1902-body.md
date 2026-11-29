## Problem

Studio's project chat shows the agent at work twice. The chat it reuses draws the small walking ant and its waiting line ("Brrrr...") under the messages for the whole request, while the ant peeking over the message box looks happy when the first words arrive and then rests with its idle face. During a long agent turn (tools, deliveries, more words) the box ant looks idle and a second, small ant does the thinking. In the desktop's design, the box ant is the one that listens, thinks, picks a provider and then looks happy or worried.

## Change

- `ChatView.tsx`: the embedded chat (Studio) no longer renders `WalkingAnt`. The main chat keeps it.
- `ChatBoxAnt.tsx`: a `thinksUntilDone` prop, set by the embedded chat. With it, the ant keeps its thinking face and motion for as long as the request runs, not only until the reply starts, and looks happy only when the request finishes with a reply. A stopped or failed request never makes it happy. Waiting before the reply, picking a provider, the worried face on an error and the idle face at the end are unchanged. In the main chat the happy face still comes when the reply starts (`turnsHappy` holds both rules).
- `state.ts` and `controller.ts`: `chatRepliesFinished` counts the requests in the open chat that finished with a reply. The controller raises it where it commits the finished reply, so stops, errors and replies finishing in another conversation leave it alone. The ant only reacts to it going up, so a count from before the ant appeared never makes it happy.
- `ChatBoxAnt.tsx`: a `phaseLabel` prop, set by the embedded chat to the request's real step (paying, switching mode). While the ant thinks, the step shows on one line beside it and screen readers hear it in place of "Antseed is thinking", as they did from the walking ant's status line. It hides with the ant when something sits where the ant peeks. Image requests pass nothing, since their placeholder already says what they are doing, and so does the main chat, which still has the walking ant's status line.

Left out on purpose: the main chat's walking ant (brought back on purpose in an earlier change), the waiting lines and their timer, and the 30-second "Still waiting on this provider" note, which in Studio would show during any agent turn longer than 30 seconds even while it is working. The Stop button stays.

## Issue

- Type: bug fix (UI)
- Touches money paths: no

No issue.

## Evidence

- Tests: `ChatBoxAnt.test.tsx` (new), `ChatView.test.tsx` (new) and one new test in `controller-chat.test.ts`. Seven of them fail on `main` and pass here. `turnsHappy` is new, so its main-chat test fails on `main` by not existing; it guards that the main chat's happy face is unchanged.
- Before (this branch's tests against `main`'s code):

```
 ❯ ui/components/chat/ChatBoxAnt.test.tsx (8 tests | 5 failed)
   × in Studio the ant keeps thinking while the agent works after its reply starts
     AssertionError: Expected values to be strictly equal: 'idle' !== 'think'
   × in the main chat the reply starting makes the ant happy, as before
     TypeError: turnsHappy is not a function
   × in Studio the stream opening keeps the ant thinking, and only a finished reply makes it happy
     TypeError: turnsHappy is not a function
   × a real step of the request shows beside the ant and is announced while it thinks
     AssertionError: The input did not match the regular expression /class="_phase_a5e054" aria-hidden="true">Switching to Private\.\.\.</
   × the step hides with the ant when something sits where it peeks
     AssertionError: The input did not match the regular expression /class="_phase_a5e054 _antHidden_a5e054"/
 ❯ ui/components/views/ChatView.test.tsx (2 tests | 1 failed)
   × shows the Studio agent at work on the ant above the box, without the walking ant
     AssertionError: expected '<link rel="preload" …' not to contain 'class="_container_29a46e"'
 ❯ modules/chat/controller-chat.test.ts (51 tests | 1 failed)
   × chat controller > counts a reply that finishes in the open chat, and not one that is stopped
     AssertionError: expected undefined to be +0 // Object.is equality
      Tests  7 failed | 54 passed (61)
```

- After (this branch):

```
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in Studio the ant keeps thinking while the agent works after its reply starts
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in the main chat the ant rests once the reply streams in, as before
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in Studio the ant rests once the turn ends
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in the main chat the reply starting makes the ant happy, as before
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in Studio the stream opening keeps the ant thinking, and only a finished reply makes it happy
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > a real step of the request shows beside the ant and is announced while it thinks
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > a step is neither shown nor announced once the ant has stopped thinking
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > the step hides with the ant when something sits where it peeks
 ✓ modules/chat/controller-chat.test.ts > chat controller > counts a reply that finishes in the open chat, and not one that is stopped
 ✓ ui/components/views/ChatView.test.tsx > shows the Studio agent at work on the ant above the box, without the walking ant
 ✓ ui/components/views/ChatView.test.tsx > keeps the walking ant in the main chat
 Test Files  3 passed (3)
      Tests  61 passed (61)
```

- Also run on this head: `pnpm --filter @antseed/desktop typecheck:renderer` and `test:renderer` (62 files, 410 tests pass). The desktop's script tests (13) and main-process tests (601) passed on the first commit; nothing outside the renderer changed since.
- Screenshots: the real `ChatView` in Studio's split pane, built with Vite from `main` and from this branch, with the same mid-turn state (the reply has started and a tool is running), taken 3 seconds in. Desktop at 1280 wide (chat pane cropped) and phone at 430 wide, light and dark. The step screenshots show the same state with a step set ("Switching to Private").
- Not checked: a live agent turn in a packaged app, Private mode's night faces (same code path, other images).

![Studio chat, desktop, light](https://raw.githubusercontent.com/pranit-garg/antseed/e3ca3f0dc8169bf60a16a1120a3a8452b6cca469/studio-chat-desktop-light.jpg)

<details><summary>Desktop, dark</summary>

![Studio chat, desktop, dark](https://raw.githubusercontent.com/pranit-garg/antseed/e3ca3f0dc8169bf60a16a1120a3a8452b6cca469/studio-chat-desktop-dark.jpg)
</details>

<details><summary>Phone width, light and dark</summary>

![Studio chat, phone, light](https://raw.githubusercontent.com/pranit-garg/antseed/e3ca3f0dc8169bf60a16a1120a3a8452b6cca469/studio-chat-phone-light.jpg)
![Studio chat, phone, dark](https://raw.githubusercontent.com/pranit-garg/antseed/e3ca3f0dc8169bf60a16a1120a3a8452b6cca469/studio-chat-phone-dark.jpg)
</details>

<details><summary>The request's step beside the ant, light and dark</summary>

![Step beside the ant, chat pane, light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/d3ffaee032bfe763f744c32926b11a21884f3398/studio-step-desktop.jpg)
![Step beside the ant, phone, light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/d3ffaee032bfe763f744c32926b11a21884f3398/studio-step-phone.jpg)
</details>

- [x] One problem only. No unrelated changes.
- [x] CHANGELOG.md updated, or this PR says it has no user-facing change.
- [ ] I have read the whole diff and I am responsible for it, including any AI-written code.
