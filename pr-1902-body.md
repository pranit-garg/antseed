## Problem

Studio's project chat shows the agent at work twice. The chat it reuses draws the small walking ant and its waiting line ("Brrrr...") under the messages for the whole request, while the ant peeking over the message box looks happy when the first words arrive and then rests with its idle face. During a long agent turn (tools, deliveries, more words) the box ant looks idle and a second, small ant does the thinking. In the desktop's design, the box ant is the one that listens, thinks, picks a provider and then looks happy or worried.

## Change

- `ChatView.tsx`: the embedded chat (Studio) no longer renders `WalkingAnt`. The main chat keeps it. While a Studio request runs, its status (a real step, like paying or switching mode, or the slow-provider note) shows on one muted line just above the box, to the ant's left, with no animation. A fresh payment step comes before the slow-provider note, since the request is still on the buyer's side. The line is part of the layout above the box, below the draft's attachments and the funding note, so it never draws over the messages and stays in view while you scroll back. While something covers the ant (the draft's attachment warning, an open model or seller menu), the line says "Thinking..." when there is no status. `_box-ant.scss` holds the ant's position, which the line keeps clear. An approval card already says what the agent waits on, and an image request's placeholder what it does, so neither gets a line. Screen readers hear the status from the ant, so the line is hidden from them. The line never takes more than one line of the messages' room: where the whole slow-provider note won't fit (Studio's chat pane is 340 to 480 px wide beside the editor), it shows the note's first sentence, "Still waiting on this provider.", by a container query on the line. Its tooltip always holds the whole status, and a status longer than the line ends in an ellipsis instead of wrapping.
- `ChatBoxAnt.tsx`: a `thinksUntilDone` prop, set by the embedded chat. With it, the ant keeps its thinking face and motion for as long as the request runs, not only until the reply starts, and looks happy only when the request finishes with a reply, text or image. A stopped, failed or unfinished request (cut off, or stopped at the output limit) never makes it happy. A new request (a queued message sent as soon as the last reply finished) ends the happy face, and a request in flight comes before it, so the next turn shows its thinking at once. A running request also comes before the worried face, so a warning that doesn't stop it (an image left out for a text-only model) doesn't hide the work; a request that fails ends, so its worried face still shows. Waiting before the reply, picking a provider, the worried face on an error and the idle face at the end are unchanged. The main chat keeps its order and its happy face when the reply starts. `happyChange` and `pickFace` hold both rules as plain functions.
- `ChatBoxAnt.tsx`: a `thinkingStatus` prop, set by the embedded chat to the request's status. While the ant thinks, screen readers hear it in place of "Antseed is thinking", as they did from the walking ant's status line, even while something hides the ant. The ant draws no text itself; the chat's line shows it. Image requests pass none, since their placeholder already says what they are doing, and so does the main chat, which still has the walking ant's status line.
- `state.ts` and `controller.ts`: `chatReplyCompletionVersion` advances each time a request finishes with a reply in the open chat. The controller advances it where it commits a finished text reply or image, so stops, errors, replies finishing in another conversation and a reply with no answer leave it alone; the reply itself is still kept. It is never reset, and the ant only reacts to it advancing, so a version from before the ant appeared never makes it happy. A reply is an answer when its last agent turn has words, or it made media in any turn (an image, a file, a video, or media a tool shows). The controller notes where each turn starts (how many text blocks earlier turns wrote), so words from earlier turns, before or after their tool, narrate the work ("I will run the tests") and don't count; neither do reasoning or the agent's ordinary tool work. `hasAnswerContent` holds that rule in `chat-shared.ts` and reads the reply as committed (`commitAssistantMessage` now returns it). The media check and `getToolKind` it shares with `ChatBubble` moved there from `ChatBubble.tsx` unchanged.
- `state.ts` and `controller.ts`: `chatProviderWaitStartedAt` says since when the open chat's request has waited on its provider for output: from each agent turn's start, or from the latest payment step while the request is still on the buyer's side (`restartProviderWaits`; the gateway's log lines don't say which request they belong to, so every waiting turn starts over), until that turn's first output (a non-blank text or reasoning delta, or a tool call). A text or reasoning block that opens empty is not output yet, so a provider that opens one and then stalls still gets the note. It starts with the first turn, so the send's own steps (a privacy switch, paying) never read as a slow provider. Each sending chat's turn is one record in the controller (its start, and whether it still waits on the provider), which also says which chats are sending. Studio uses it for the walking ant's 30-second note ("Still waiting on this provider. You can stop and try another model."), which now shows on Studio's status line. Since it counts only while the provider has sent nothing in the current turn, it doesn't show while the agent writes or runs a long tool. `thinking-status.ts` holds the note, its first sentence alone (`SLOW_SHORT_MESSAGE`) and its 30 seconds (the note and the 30 seconds moved from `WalkingAnt.tsx`), `useProviderSlow`, and `formatThinkingStatus`, which the walking ant, the box ant and the status line share. Image requests skip it, as their placeholder covers the wait, as in the main chat.
- `streaming-run.ts`, `preload.cts`, `bridge.ts` and `shared/chat-gateway-types.ts`: a reply cut off by a dropped connection, or stopped at the model's output limit, is still kept, as before, but its stream-done event now says it is unfinished (`unfinished: 'cut_off'`, followed by the network error, or `unfinished: 'length'`), and the controller does not count it as finished. `classifyReplyEndCandidate` in `stream-stop.ts` holds that rule and reads it from the reply itself (it takes in the old `isReplyCutOff`). A cut-off stays a candidate until the run checks that the stream did not reach its end, and only then goes into the event and the notice. The event's payload is one shared type, `ChatAiStreamDonePayload`, which the producer is checked against, and its reason is `UnfinishedReplyReason`; the channel is unchanged.

Left out on purpose: the main chat's walking ant (brought back on purpose in an earlier change), and in Studio the waiting lines and their running timer. The Stop button stays.

## Issue

- Type: bug fix (UI)
- Touches money paths: no

No issue.

## Evidence

- Tests: `ChatBoxAnt.test.tsx`, `ChatView.test.tsx`, `chat-shared.test.ts` and `thinking-status.test.tsx` (all new), twelve new tests in `controller-chat.test.ts`, and `reply-cut-off.test.ts` now tests `classifyReplyEndCandidate`. Twenty-nine of the renderer tests fail on `main` and pass here (the before run below leaves out `thinking-status.test.tsx`, whose module is new). `happyChange`, `pickFace`, `hasAnswerContent` and `classifyReplyEndCandidate` are new, so their tests fail on `main` by not existing; the main-chat ones guard that the main chat's ant is unchanged. The cut-off, output-limit, reasoning-only and narration tests also fail on the commits before their fixes (`expected 1 to be +0`), the image test on the commit before its own (`expected +0 to be 1`), and the provider-wait, words-after-a-tool, attachment, funding-note, empty-block, status-line, one-line and payment-step tests on the commits before theirs.
- Before (this branch's tests against `main`'s code):

```
 ❯ ui/components/chat/ChatBoxAnt.test.tsx (12 tests | 9 failed)
   × in Studio the ant keeps thinking while the agent works after its reply starts
     → Expected values to be strictly equal: 'idle' !== 'think'
   × in the main chat the reply starting makes the ant happy, as before
     → happyChange is not a function
   × in Studio the stream opening keeps the ant thinking, and only a finished reply makes it happy
     → happyChange is not a function
   × in Studio a queued message sent as a reply finishes ends the happy face, and the ant thinks at once
     → happyChange is not a function
   × in the main chat the worried and happy faces still come before the rest, as before
     → pickFace is not a function
   × in Studio a warning that does not stop the request leaves the ant thinking, and a failed request looks worried
     → pickFace is not a function
   × a real step of the request is announced while the ant thinks, and only the chat's line shows it
     → The input did not match the regular expression /aria-live="polite">Switching to Private\.\.\.</
   × a step is still announced while something sits where the ant peeks
     → The input did not match the regular expression /aria-live="polite">Switching to Private\.\.\.</
   × the slow-provider note is announced while the ant thinks, and not once it rests
     → The input did not match the regular expression /aria-live="polite">Still waiting on this provider\. You can stop and try another model\.</
 ❯ ui/components/chat/chat-shared.test.ts (2 tests | 2 failed)
   × a reply is an answer when its last turn has words, or it made media
     → hasAnswerContent is not a function
   × reasoning, blank words, earlier turns' words and the agent's ordinary tool work are not an answer
     → hasAnswerContent is not a function
 ❯ ui/components/views/ChatView.test.tsx (10 tests | 6 failed)
   × shows the Studio agent at work on the ant above the box, without the walking ant
     → expected '<link rel="preload" as="image" href="…' not to contain 'class="_container_29a46e"'
   × shows the request's step on one line just above the box, outside the messages, and the ant announces it
     → expected -1 to be greater than -1
   × renders both slow-note variants and announces the full text
     → expected '<link rel="preload" as="image" href="…' to contain '<p class="_chatStatusLine_621664" ari…'
   × shows a fresh payment step on that line, and announces it, in place of the slow-provider note
     → expected '<link rel="preload" as="image" href="…' to contain '<p class="_chatStatusLine_621664" ari…'
   × keeps that line between the box and the draft's attachments or the funding note
     → expected -1 to be greater than 4423
   × says the Studio agent is still at work on that line when a warning covers the ant
     → expected '<link rel="preload" as="image" href="…' to contain '<p class="_chatStatusLine_621664" ari…'
 ❯ modules/chat/controller-chat.test.ts (62 tests | 12 failed)
   × chat controller > counts a reply that finishes in the open chat, and not one that is stopped
     → expected undefined to be +0 // Object.is equality
   × chat controller > keeps a reply cut off by a dropped connection, without counting it as a finished answer
     → expected undefined to be +0 // Object.is equality
   × chat controller > keeps a reply that reached the output limit, without counting it as a finished answer
     → expected undefined to be +0 // Object.is equality
   × chat controller > keeps a reply with only reasoning, without counting it as a finished answer
     → expected undefined to be +0 // Object.is equality
   × chat controller > keeps a reply whose words came before an earlier turn's tool, without counting it as a finished answer
     → expected undefined to be +0 // Object.is equality
   × chat controller > keeps a reply whose words came after an earlier turn's tool, without counting it as a finished answer
     → expected undefined to be +0 // Object.is equality
   × chat controller > counts the words of a last turn that follows a tool as the answer
     → expected undefined to be 1 // Object.is equality
   × chat controller > tracks how long the open chat waits on its provider in each agent turn, from its start until it shows output
     → expected undefined to be null
   × chat controller > starts the open chat's wait on its provider over at each payment step, which comes before the provider
     → expected undefined to be 1000 // Object.is equality
   × chat controller > an empty text block keeps the open chat waiting on its provider until its first words
     → expected undefined to deeply equal Any<Number>
   × chat controller > an empty reasoning block keeps the open chat waiting on its provider until its first words
     → expected undefined to deeply equal Any<Number>
   × chat controller > counts a finished image in the open chat as a reply, and not a stopped or failed one
     → expected undefined to be +0 // Object.is equality
      Tests  29 failed | 57 passed (86)
```

- After (this branch):

```
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in Studio the ant keeps thinking while the agent works after its reply starts
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in the main chat the ant rests once the reply streams in, as before
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in Studio the ant rests once the turn ends
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in the main chat the reply starting makes the ant happy, as before
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in Studio the stream opening keeps the ant thinking, and only a finished reply makes it happy
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in Studio a queued message sent as a reply finishes ends the happy face, and the ant thinks at once
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in the main chat the worried and happy faces still come before the rest, as before
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > in Studio a warning that does not stop the request leaves the ant thinking, and a failed request looks worried
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > a real step of the request is announced while the ant thinks, and only the chat's line shows it
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > a step is not announced once the ant has stopped thinking
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > a step is still announced while something sits where the ant peeks
 ✓ ui/components/chat/ChatBoxAnt.test.tsx > the slow-provider note is announced while the ant thinks, and not once it rests
 ✓ ui/components/chat/chat-shared.test.ts > a reply is an answer when its last turn has words, or it made media
 ✓ ui/components/chat/chat-shared.test.ts > reasoning, blank words, earlier turns' words and the agent's ordinary tool work are not an answer
 ✓ ui/components/chat/thinking-status.test.tsx > a status says the slow-provider note first, then the step, and nothing without one
 ✓ ui/components/chat/thinking-status.test.tsx > a wait on the provider is slow once it lasts as long as the walking ant waits, and never without a wait
 ✓ ui/components/chat/thinking-status.test.tsx > a request that has waited long on its provider reads as slow from the start
 ✓ modules/chat/controller-chat.test.ts > chat controller > counts a reply that finishes in the open chat, and not one that is stopped
 ✓ modules/chat/controller-chat.test.ts > chat controller > keeps a reply cut off by a dropped connection, without counting it as a finished answer
 ✓ modules/chat/controller-chat.test.ts > chat controller > keeps a reply that reached the output limit, without counting it as a finished answer
 ✓ modules/chat/controller-chat.test.ts > chat controller > keeps a reply with only reasoning, without counting it as a finished answer
 ✓ modules/chat/controller-chat.test.ts > chat controller > keeps a reply whose words came before an earlier turn's tool, without counting it as a finished answer
 ✓ modules/chat/controller-chat.test.ts > chat controller > keeps a reply whose words came after an earlier turn's tool, without counting it as a finished answer
 ✓ modules/chat/controller-chat.test.ts > chat controller > counts the words of a last turn that follows a tool as the answer
 ✓ modules/chat/controller-chat.test.ts > chat controller > tracks how long the open chat waits on its provider in each agent turn, from its start until it shows output
 ✓ modules/chat/controller-chat.test.ts > chat controller > starts the open chat's wait on its provider over at each payment step, which comes before the provider
 ✓ modules/chat/controller-chat.test.ts > chat controller > an empty text block keeps the open chat waiting on its provider until its first words
 ✓ modules/chat/controller-chat.test.ts > chat controller > an empty reasoning block keeps the open chat waiting on its provider until its first words
 ✓ modules/chat/controller-chat.test.ts > chat controller > counts a finished image in the open chat as a reply, and not a stopped or failed one
 ✓ ui/components/views/ChatView.test.tsx > shows the Studio agent at work on the ant above the box, without the walking ant
 ✓ ui/components/views/ChatView.test.tsx > shows the request's step on one line just above the box, outside the messages, and the ant announces it
 ✓ ui/components/views/ChatView.test.tsx > renders both slow-note variants and announces the full text
 ✓ ui/components/views/ChatView.test.tsx > shows a fresh payment step on that line, and announces it, in place of the slow-provider note
 ✓ ui/components/views/ChatView.test.tsx > keeps that line between the box and the draft's attachments or the funding note
 ✓ ui/components/views/ChatView.test.tsx > says the Studio agent is still at work on that line when a warning covers the ant
 ✓ ui/components/views/ChatView.test.tsx > adds no line while an image request's placeholder says what it does
 ✓ ui/components/views/ChatView.test.tsx > says nothing of a slow provider once output has arrived
 ✓ ui/components/views/ChatView.test.tsx > adds no line while an approval card says what the agent waits on
 ✓ ui/components/views/ChatView.test.tsx > adds no line in the main chat, which keeps its walking ant
 Test Files  5 passed (5)
      Tests  89 passed (89)
```

- Also run on this head: `pnpm --filter @antseed/desktop typecheck:renderer`, `test:renderer` (64 files, 438 tests pass), `build:main` and the main-process tests (602 tests, none fail). The main-process tests ran as a normal user: two `agent-skills` tests that rely on a read-only file fail when run as root, on `main` too.
- Screenshots: the real `ChatView` in Studio's split pane, built with Vite from `main` and from this branch, with the same mid-turn state (the reply has started and a tool is running), taken 3 seconds in. Desktop at 1280 wide (chat pane cropped) and phone at 430 wide, light and dark. The step screenshots show the same state with a step set ("Switching to Private").
- The slow-provider screenshots show a later turn whose provider has sent nothing for 31 seconds: the chat pane at 480 and 390 wide, at 340 (Studio's narrowest pane) and at 600 (the chat below the editor in a narrow window), where the whole note fits.
- Layout check in Chromium, same build, Geist loaded, the chat pane at each width: the status line's rendered lines, the text shown, whether its text ends left of the ant, and its tooltip. The longest step label is "Received 402 Payment Required".

```
slow note | pane 340px | 1 line | "Still waiting on this provider." | clear of ant: true | tooltip: "Still waiting on this provider. You can stop and try another model."
slow note | pane 400px | 1 line | "Still waiting on this provider." | clear of ant: true | tooltip: "Still waiting on this provider. You can stop and try another model."
slow note | pane 480px | 1 line | "Still waiting on this provider." | clear of ant: true | tooltip: "Still waiting on this provider. You can stop and try another model."
slow note | pane 520px | 1 line | "Still waiting on this provider." | clear of ant: true | tooltip: "Still waiting on this provider. You can stop and try another model."
slow note | pane 560px | 1 line | "Still waiting on this provider. You can stop and try another model." | clear of ant: true | tooltip: "Still waiting on this provider. You can stop and try another model."
slow note | pane 760px | 1 line | "Still waiting on this provider. You can stop and try another model." | clear of ant: true | tooltip: "Still waiting on this provider. You can stop and try another model."
longest step | pane 340px | 1 line | "Received 402 Payment Required..." | clear of ant: true | tooltip: "Received 402 Payment Required..."
longest step | pane 400px | 1 line | "Received 402 Payment Required..." | clear of ant: true | tooltip: "Received 402 Payment Required..."
longest step | pane 480px | 1 line | "Received 402 Payment Required..." | clear of ant: true | tooltip: "Received 402 Payment Required..."
longest step | pane 520px | 1 line | "Received 402 Payment Required..." | clear of ant: true | tooltip: "Received 402 Payment Required..."
longest step | pane 560px | 1 line | "Received 402 Payment Required..." | clear of ant: true | tooltip: "Received 402 Payment Required..."
longest step | pane 760px | 1 line | "Received 402 Payment Required..." | clear of ant: true | tooltip: "Received 402 Payment Required..."
```
- The covered-status screenshots show the same slow turn while the funding note sits above the box (made-up credits, all in use), and the status line stays between it and the box.
- Not checked: a live agent turn in a packaged app, and Private mode's night faces (same code path, other images).

![Studio chat, desktop, light](https://raw.githubusercontent.com/pranit-garg/antseed/e3ca3f0dc8169bf60a16a1120a3a8452b6cca469/studio-chat-desktop-light.jpg)

<details><summary>Desktop, dark</summary>

![Studio chat, desktop, dark](https://raw.githubusercontent.com/pranit-garg/antseed/e3ca3f0dc8169bf60a16a1120a3a8452b6cca469/studio-chat-desktop-dark.jpg)
</details>

<details><summary>Phone width, light and dark</summary>

![Studio chat, phone, light](https://raw.githubusercontent.com/pranit-garg/antseed/e3ca3f0dc8169bf60a16a1120a3a8452b6cca469/studio-chat-phone-light.jpg)
![Studio chat, phone, dark](https://raw.githubusercontent.com/pranit-garg/antseed/e3ca3f0dc8169bf60a16a1120a3a8452b6cca469/studio-chat-phone-dark.jpg)
</details>

<details><summary>The request's step beside the ant, light and dark</summary>

![Step beside the ant, chat pane, light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/17f59292c1e52367398041293c3ba53db172bb66/studio-step-desktop.jpg)
![Step beside the ant, phone, light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/17f59292c1e52367398041293c3ba53db172bb66/studio-step-phone.jpg)
</details>

<details><summary>The slow-provider note beside the ant, light and dark</summary>

![Slow-provider note, chat pane, light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/17f59292c1e52367398041293c3ba53db172bb66/studio-slow-desktop.jpg)
![Slow-provider note, phone, light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/17f59292c1e52367398041293c3ba53db172bb66/studio-slow-phone.jpg)
![Slow-provider note, narrowest chat pane (340 px), light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/17f59292c1e52367398041293c3ba53db172bb66/studio-slow-narrow.jpg)
![Slow-provider note, wide chat pane (600 px), light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/17f59292c1e52367398041293c3ba53db172bb66/studio-slow-wide.jpg)
</details>

<details><summary>The status just above the box while the funding note covers it, light and dark</summary>

![Covered status above the box, chat pane, light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/17f59292c1e52367398041293c3ba53db172bb66/studio-covered-desktop.jpg)
![Covered status above the box, phone, light and dark](https://raw.githubusercontent.com/pranit-garg/antseed/17f59292c1e52367398041293c3ba53db172bb66/studio-covered-phone.jpg)
</details>

- [x] One problem only. No unrelated changes.
- [x] CHANGELOG.md updated, or this PR says it has no user-facing change.
- [ ] I have read the whole diff and I am responsible for it, including any AI-written code.
