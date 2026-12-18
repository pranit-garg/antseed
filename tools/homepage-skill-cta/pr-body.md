Title: feat(website): lead the homepage hero with the agent skill

## Problem

The homepage hero offers two ways to start: download Antseed Desktop, or copy the gateway install command. The quickest way in for someone who already uses a coding agent is the setup skill (`/skill.md`), and the homepage never shows it. They have to find it on /agents or /integrations.

## Change

- The hero's install panel gets a first tab, **Agent skill**, open by default. It shows the line to paste into a coding agent, `Set me up with Antseed using antseed.com/skill.md`, with the same copy button the gateway command uses, and under it: "Paste it into your coding agent. Free models need nothing. Read the skill →". The link opens `/skill.md` (`pathname://`, as the /integrations "Read the skill" button does).
- **Desktop app** and **Set Up Gateway** follow as the second and third tabs, unchanged.
- `CommandRow` takes the line to copy as a prop (default: the gateway command, so the gateway tab is unchanged). The skill's line has no `$` prompt and wraps where the row is narrow, so it reads whole on a phone.
- Under 420px wide the three full tab names don't fit the bar (it needs about 312px), so the tabs read **Skill**, **Desktop** and **Gateway** there. Wider screens keep the full names.
- `CHANGELOG.md`: one `Website:` bullet under Unreleased / Changed.

Left out on purpose: no new analytics or tracking on the copy button, no change to `/skill.md` itself, the navbar, the phone menu or any other page. The skill tab has no phone-only face: the line can be copied on a phone too.

## Issue

- Type: feature or behaviour change. Agreed with Amos on the 17 Dec call: the homepage starts people on the skill first, then Desktop, then the gateway.
- Touches money paths: no

No issue.

## Evidence

- Test: `pnpm --filter @antseed/website typecheck` passes; `pnpm --filter @antseed/website test` passes (91 of 91, including the CSS order test); `pnpm --filter @antseed/website build` passes (Node 24.23.0, pnpm 12.26.0).
- Checked in the built site (Chromium): the skill tab is selected on load; clicking copy turns the icon into a tick and the clipboard holds exactly `Set me up with Antseed using antseed.com/skill.md`, at 1280 and 390 wide; "Read the skill →" opens `/skill.md` in a new tab and the homepage stays open; at 320, 360 and 390 wide no tab label is cut off.
- Preview of this branch (a test build, not the live site, not indexed): https://antseed-homepage-skill-preview.vercel.app
- Before and after (desktop 1280, phone 390, light and dark):

Desktop, light
![Desktop light, before and after](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/ba-1.png)

Desktop, dark
![Desktop dark, before and after](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/ba-2.png)

Phone, light and dark
![Phone, before and after](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/ba-3.png)

<details><summary>The visitor's path, step by step</summary>

![Step 1](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/j-1.png)
![Step 2](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/j-2.png)
![Step 3](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/j-3.png)
![Step 4](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/j-4.png)
![Step 5](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/j-5.png)
![Step 6](https://raw.githubusercontent.com/pranit-garg/antseed/chore/homepage-install-skill-screens/tools/homepage-skill-cta/screens/j-6.png)

</details>

- Also run: a coding agent given only `Set me up with Antseed using antseed.com/skill.md` in a fresh home with an unfunded test wallet read the skill, installed the CLI, started the gateway, made a key and got an answer through it at $0 (step 5 and 6 below).
- Not checked: Safari and Firefox (Chromium only); a real iPhone (phone size emulated in Chromium).

- [x] One problem only. No unrelated changes.
- [x] CHANGELOG.md updated, or this PR says it has no user-facing change.
- [ ] I have read the whole diff and I am responsible for it, including any AI-written code.
