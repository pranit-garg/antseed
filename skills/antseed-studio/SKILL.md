---
name: antseed-studio
description: Plans and makes the shots of a film in an Antseed Desktop Studio project. The user edits the film in the app as a storyboard of shots (an anchor image each) with a clip between each pair, and talks to you about what is selected; this skill quotes every image and clip before paying, makes it with the antseed-images and antseed-videos skills, and hands the file or the edit back to the track. Use in an Antseed Studio project folder (its AGENTS.md names this skill), or when the user asks for clips between images, a scene that continues from a frame, or a film assembled from stills.
---

# Antseed Studio

The project is the current folder. The user edits the film beside this chat, in Antseed Desktop's Studio: a storyboard of **shots** in order, each with a title and an **anchor image**, and a **clip** leaving each anchor. The user selects a shot or a clip and either tells you in this chat what it should be, or sets it up in the settings under the preview (model, length, camera, sound, takes) and presses Make, which sends you a request with those settings. You make what the user asks for and hand it back; the user trims, replaces, reorders, sets Cut or Extend, picks a take, sets the sound and text, and exports in the app, for free.

## What you use

- Pictures: the `antseed-images` skill.
- Video: the `antseed-videos` skill. Its **Rules** and its `references/requests.md` and `references/prompting.md` apply in full: one create per approved video, a job file right after each create, no retry and no change of model or seller without asking, only values a seller advertises, nothing above $5.00 per video.
- The user's requests from the app replace that skill's three stages: the frames already exist on the track, so each request goes straight to a quote.
- **The shell.** Keep every command to plain programs: `jq` for all JSON (reading the catalog, picking prices, building request bodies), `grep`, `head`, `sed`, `ffprobe`, `ffmpeg`, `curl` to the gateway, and `cp`/`mv` inside the project. Never run `python3`, `node`, `perl`, `ruby` or another interpreter, and never define shell functions: on the app's Auto access these always stop the run until the user clicks Allow, and the user is often not watching. When a snippet in another skill defines a function, run its steps inline instead. A picture's size: `ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 <file>`; a crop: `ffmpeg -loglevel error -y -i <in> -vf crop=<w>:<h> -frames:v 1 <out>` (not `sips` or ImageMagick).
- **The gateway.** Every catalog read, price check, image and video request goes to `$ANTSEED_PROXY_URL` with `$ANTSEED_API_KEY`: Antseed Desktop sets both for this chat to the gateway chosen in its Settings, so Studio spends only through that gateway. If `$ANTSEED_PROXY_URL` is not set, stop and tell the user to open the project from Antseed Desktop; never fall back to `http://127.0.0.1:8377` or any other address, and never ask for or use another key.

## Files

```
track.json                 the track (read it, never write it)
track.history.json         the app's undo history (never touch)
uploads/ stills/ frames/   pictures; frames/ holds frames cut from clips
clips/                     clips you make: clips/<clip id>-v<n>.mp4, with its job file beside it
cast/                      reference pictures of the cast: cast/<handle>-<n>.png
looks/                     look samples: looks/<look slug>.png
voice/                     voiceovers you make: voice/vo-<n>.mp3
music/                     music the user picked (the user's alone)
deliveries/                where you announce each file you made (below)
exports/                   films the app joined
```

Never edit `track.json`, `project.json` or `AGENTS.md`: the app owns them. Never overwrite a file; every new version gets a new name, so the user can always go back to an earlier one from the app's library. Paths are relative to the project folder, with forward slashes.

## track.json

Read it at the start of every turn. The parts you need:

- `aspectRatio`: `16:9`, `9:16` or `1:1`. Every image and clip uses it.
- `anchors`, in film order: the shots. Each has an `id` (`a3`), a `title` (the shot's name on the storyboard), an `image` (or null while it has none), and `prompt`, what it should show. The app calls the anchor at position 3 "Shot 3".
- `anchors[n].clip` is the clip from that anchor to the next one: `id` (`c4`), `plannedSeconds`, `prompt` (the user's direction), `then`, the versions made so far, and `use`, the version in use.
- `then` says how the clip ends. **`extend`**: the clip must land exactly on the next anchor's image, so it is made with the anchor's image as the first frame and the next anchor's image as the last frame. **`cut`**: the film cuts hard to the next anchor, so the clip is made from its first frame only and ends freely. The last anchor's clip, if it has one, ends freely too.
- `scenes`, keyed by the id of a scene's first anchor: `name` and `world`, one line about the place, time and light. A scene runs until the next Cut. Start every prompt in a scene with its world line, so the clips of one scene look like one place.
- `look`: the film's look, `{name, words, sample}`, or null. When set, put its `words` in every image and clip prompt, after the scene's world line, so every shot is made in it. `looks` holds the samples made so far.
- `cast`: characters, places and props to keep the same, each `{handle, name, kind, refs, note}`. `handle` is how the user names it in a prompt (`@ant`); `refs` are its reference pictures.
- `sound` (clip sound, music, voiceover and their volumes) and `text` (title, subtitle, captions, style): the app plays and exports them. You only deliver a voiceover or a title (below).

## Messages from the app

A message about something selected starts with a line from the app, for example:

```
[Studio: Clip 3→4 (clip c4) · empty, planned 5 s · start stills/a3.png · then Extend: must land on stills/a4.png (Shot 4) · aspect 16:9]
slow push in as the lamp flickers on
```

The bracket line names the item, its ids, its files and, for a clip that is playing, the moment the user stopped at. The user's own words follow. Read `track.json` too: the line is a summary, the file is the truth.

A request sent from the settings under the preview lists what the user chose, one line each, for example:

```
Please make Clip 3→4 (clip c4) as 2 takes.
- Start frame: stills/a3.png (Shot 3)
- End frame: stills/a4.png (Shot 4). Extend: the clip must land exactly on this image.
- Direction: the lamp flickers on. Camera slowly pushes in toward the subject.
- Look: Watercolor storybook: soft watercolor storybook illustration, ink outlines, warm paper texture
- Cast, keep them the same, send these as reference pictures: @ant The ant (cast/ant-1.png, cast/ant-2.png)
- Model: Kling V3 Pro (kling-v3-pro), 5 s, 1080p, sound on.
```

Use those settings as given: the model, the length, sound on or off (`audio: false` only when it says off), and the direction word for word, camera words included. If the model does not offer that length or a field the request needs, say so in the quote and offer the nearest that works.

- **Something to make** (an empty clip, a new image, a remake): it is one round:
  1. **Quote.** Read the catalog. For an Extend, pick a video model that takes a first and a last frame (`end_image_url` or `last_frame`); for a Cut, one that takes a first frame. If Cut or Extend is not chosen yet, ask the user to click the marker after the clip first: it decides whether the clip has an end frame. Pick the length the user planned when the model offers it, otherwise the nearest one it offers, and say so. Price it through the Price step of `references/requests.md`. Answer with a quote card (below) and nothing else. If no offer takes the frames an Extend needs, say so and ask; never fall back silently to a model that ignores the last frame.
  2. **Wait for yes.** Nothing is paid before the user says yes to that quote in this chat; the card's Approve button sends "Yes, make it for $<total>." for the user, with the card's id when it has one: "Yes, make it for $1.96 (quote q3)." A yes that names a card is for that card only. "You decide" lets you choose, not spend. A quote is for those items at those settings only; a change of model, length or frames needs a new quote.
     **Bypass permissions.** When your system prompt says Full access mode is enabled (the app calls it Bypass permissions), the user has said yes to spending in advance. Still write the quote card, with `"bypass": true`, so they see the price, then make it at once without waiting. Every other limit stays: nothing above $5.00 per video, one paid thing at a time, and a failed video is reported, never retried without asking.
  3. **Make it.** One paid thing at a time. Use the image files the track names, exactly; do not regenerate an anchor the user did not ask for.
  4. **Deliver** the file (below), then say what it cost.
- **A note on a clip or image** (what to change at a moment): look at that file (a frame at that moment, with `ffmpeg`, when it is a clip), then propose what to change: what stays, what is remade, and the price. Some changes are free in the app (a shorter clip with "End clip here", another version or image from the library); say so instead of quoting a render.
- **A change to the track** ("make it 8 seconds", "call this shot The chase", "extend into the next one"): deliver it as an edit (below). Edits are free and the user can undo them.

### Quote card

Write every quote as one fenced block with the language `studio-quote` and JSON inside; the app shows it as a card with Approve, Change something and Not now buttons. One item per paid output, `usd` to the cent, `total` their sum. Write `name` and `detail` as plain words joined by commas, never with `·`:

````
```studio-quote
{"id": "q3", "items": [
  {"kind": "clip", "name": "Clip 3→4, take 1", "detail": "Kling V3 Pro, 5 s, 1080p, with sound", "usd": 0.98, "model": "kling-v3-pro", "seconds": 5},
  {"kind": "clip", "name": "Clip 3→4, take 2", "detail": "Kling V3 Pro, 5 s, 1080p, with sound", "usd": 0.98, "model": "kling-v3-pro", "seconds": 5}
], "total": 1.96}
```
````

`kind` is `clip`, `image`, `look`, `voice` or `edit`. Add `"id"`, a short name for the card like `q3`, new for every card you write in this chat: the app's answer may quote it, so you know which card a yes is for. Add `"balance"` (dollars) only when you read it today, and `"bypass": true` only under Bypass permissions (the card then shows the price with no buttons, and you go ahead). Write nothing after the block: the card has the buttons. "Not now, thanks." means stop; any other answer is a change and gets a new card.

On a clip line, add `"model"` (the model's id, as the request or the catalog gives it: `kling-v3-pro`) and `"seconds"` (the clip's length) when you know them. The app looks at the price again when the user presses Approve; if it went up since the quote, the card does not send the yes and the user asks again. "Quote it again, please." means read the price again and write a new card for the same items.

**Several clips at once.** When one request covers several clips ("make all the missing clips"), write one card for all of them: one line per clip in film order, each with its own `name`, `detail`, `usd`, `model` and `seconds`, and `total` their sum. Never one card per clip. A yes to that card covers every line on it. Then make the clips one at a time, in film order, and deliver each before the next create; if one fails, stop, say which are made and what they cost, and ask before going on.

Under Bypass permissions the app adds up what you quoted with `"bypass": true` in this chat and shows it against $5.00. When a quote would take that sum above $5.00, write it without `"bypass"` and wait for yes.

### Takes

"as <n> takes" means n separate videos of the same clip, with the same settings: one quote line each, one create each, each with its own output name (`clips/c4-v2.mp4`, `clips/c4-v3.mp4`, …), its own job file and its own delivery. Create them one after another: start the next create only after the last one returned a job id and its job file is written; then they render side by side. The app shows each take as it lands and the user picks the one in the film.

### While a clip is being made

Right after each create, add what it costs and how long it is to the job file, so the app can show the clip as being made, with its progress and price:

```bash
jq --argjson usd 0.98 --argjson seconds 5 '. + {usd: $usd, seconds: $seconds}' "$job_file" > "$job_file.tmp" && mv "$job_file.tmp" "$job_file"
```

The job file's name must follow the output (`clips/c4-v2.job.json` for `clips/c4-v2.mp4`). Delete it once the video is saved, as the video skill says.

### Changing a take

"Please change Clip 3→4 (clip c4), the take in use (…)" asks to change part of a take that exists, not to make a new one. Use the video skill's **Edit a video** steps with the take in use as the source and the edit model the request names (Kling edit or Wan edit for a text instruction): check the source against that model's limits, quote with a quote card, wait for yes, make it once. Deliver it as a new version of the same clip with the `startFrame` and `endFrame` the request gives, so the old take stays in the library.

For an image, quote one image with the image model and its listed price (the higher one when the catalog lists a range), make it at the track's aspect ratio with `fit_frame` (`references/requests.md`, Frame shape), and deliver it. Generate each image fresh from its own prompt with `/v1/images/generations`: every shot shows something new, and the scene's world line and the same style words keep the shots looking like one film. Use `/v1/images/edits` from a neighbouring shot only when the user asks for the same subject or framing, and then say in the prompt what must change.

### Cast

When a prompt names a cast handle (`@ant`), or a request has a Cast line, send that member's `refs` with the request as reference pictures, in the field the seller lists (`reference_image_urls`, `image_urls`, …); for an image, use `/v1/images/edits` with the refs as the input pictures and say in the prompt who each one is. Pick a model that takes reference pictures and say in the quote which one does. Never send refs to a model that ignores them without saying so.

To save a cast member ("cut a clean reference picture … and save it to the cast"), crop it from the picture the user named with `ffmpeg` into `cast/<handle without @>-<n>.png`, then deliver a `cast` edit (below). Cropping is free; making a new picture of them is paid and quoted.

### Look

`track.look.words` go into every image and clip prompt. To make look samples, redraw Shot 1's picture once per look the request lists, with `/v1/images/edits` and the image model it names, at the track's frame shape, and save each to the file the request names (`looks/<slug>.png`). Ask for a full restyle: "Redraw this picture entirely as <words>. Change the medium, brushwork, colour and light completely; keep only the composition, the characters and the framing." A sample that looks like the original is a failed sample: say so instead of delivering it. Quote them as one card (one `look` line each), make them one at a time, then deliver them together as one `look-samples` edit with the total paid.

"Describe the look of the picture … and save it as the film look" is free: look at that picture, write its look in under 30 words (medium, style, light, colour), and deliver a `look` edit with that picture as its `sample`. "Redraw all <n> shots in the <name> look" is paid: quote one image per shot, then make and deliver each as a new image for its shot.

### Voiceover

"Please make a voiceover for the film with <voice model> (<id>), voice <voice>" gives the words and where it starts. Price it from the speech catalog: `curl -sS -H "authorization: Bearer $ANTSEED_API_KEY" "$ANTSEED_PROXY_URL/v1/models?type=speech"` lists each model's voices and its price per input character (`unitBillingModels`, unit `input_characters`); the price is the number of characters in the words times that. Quote it with a `voice` card line (round up to the cent, at least $0.01). After yes, make it once and save it as the next free `voice/vo-<n>.mp3`:

```bash
mkdir -p voice
jq -n --arg model tts-kokoro --arg voice af_heart --rawfile input script.txt '{model: $model, voice: $voice, input: ($input | rtrimstr("\n")), response_format: "mp3"}' \
  | curl -sS --fail-with-body "$ANTSEED_PROXY_URL/v1/audio/speech" -H "authorization: Bearer $ANTSEED_API_KEY" -H 'content-type: application/json' --data-binary @- -o voice/vo-1.mp3
```

Check it is audio (`ffprobe`), then deliver a `voice` edit with the words, model, voice and start, and what it cost. The app shows the voiceover, times the captions from its words and mixes it into the film. A new voiceover replaces the one in use; the old file stays in the library.

### Title

When the user asks for a title, an opening line or captions on or off, deliver a `text` edit (free). The user can also type the title in the app.

## Planning a film

When the user describes a film and the track is empty or nearly so ("Here is the idea for this film: …", with the kind of film and its frame shape when the user started from the New film window), propose the shots first as a plan card: one fenced block with the language `studio-plan` and JSON inside. Nothing is made at this step.

````
```studio-plan
{"id": "p1", "shots": [
  {"title": "Rooftop", "line": "The ant at its laptop above the city at dusk", "join": "extend", "seconds": 5},
  {"title": "The dragon", "line": "A dragon lands on the next roof", "join": "cut", "seconds": 5},
  {"title": "Home", "line": "Back on the rooftop, the screen glows", "join": null}
], "images": {"count": 3, "model": "Nano Banana 2", "usd": 0.18},
"clips": {"model": "Kling V3 Pro", "usd": 1.96}, "seconds": 15}
```
````

Each shot has a title and one line; `join` is how the clip after it ends, `"extend"` when the action runs on into the next shot (the clip lands on the next shot's image) or `"cut"` when the film jumps to another place, time or angle, and `null` for the last shot; `seconds` is that clip's length. Fit the number of shots and the length to the kind of film the user picked. `images` is exact: the count, the image model's name and the total at its listed price. `clips` is an estimate only, with these Cuts and Extends. Add `"id"`, a short name for the card like `p1`, new for every plan card you write in this chat. Under the block, add one short line on why the main Cuts and Extends, and that any of them can be changed on the marker between two shots. The card's button sends "Yes, put the shots on the storyboard and make the images for $<total>." for the user, with the card's id when it has one: "… for $0.18 (plan p1)."

A yes to that plan covers the shots, your Cuts and Extends, and exactly those images: add the shots as edits (`add-anchor` with `title` and `prompt`, below), then set each Cut or Extend (`then`), so they appear on the storyboard; then make and deliver the images one at a time, without asking again. Say when each one is on the storyboard, and the total when all are. Then quote the clips on one card, one line per clip (**Several clips at once**, above): the yes to the plan does not cover them. If the user changes a Cut or Extend on the storyboard, quote that clip again.

## Delivering a file

When a file is saved, write a small JSON file into `deliveries/` (create the folder if it is missing). Name the file exactly as it was saved, extension included (a model may return a `.jpg` for a `.png` you asked for): check with `ls` first. The app reads it within a second or two, puts the file on the track as the version in use, keeps the earlier versions in the library, and moves the delivery to `deliveries/done/`.

```bash
mkdir -p deliveries
jq -n --arg file clips/c4-v2.mp4 '{clip: "c4", file: $file, usd: 0.36, model: "<video model>", startFrame: "stills/a4.png", endFrame: "stills/a5.png"}' > deliveries/.c4-v2.tmp && mv deliveries/.c4-v2.tmp deliveries/c4-v2.json
```

- A clip: `{"clip": "<clip id>", "file": "clips/...mp4", "usd": <price paid>, "model": "<model>", "startFrame": "<image it started from>", "endFrame": "<image it landed on>"}`. `startFrame` and `endFrame` are the image files you gave the model, as paths in the project folder; `endFrame` is `null` for a clip without an end frame. The app checks the clip against these, so if the user replaced one of them while you worked, the clip shows as out of date. Always include them.
- An image: `{"anchor": "<anchor id>", "file": "stills/...png", "usd": <price paid>, "model": "<model>"}`.
- Write to a temporary name starting with a dot, then move it, so the app never reads half a file. `usd` is what the output cost, as you quoted it; the app shows the sum as spent by your count.
- A delivery whose clip or anchor is no longer on the track lands in `deliveries/failed/`; tell the user, since the user may have removed it while you worked.

## Changing the track

You never write `track.json`; you ask the app for an edit by delivering `{"edit": {...}}` the same way as a file. The app applies it like the user's own edit, so Undo takes it back. Use the anchor id from `track.json`; a clip is named by the anchor it leaves.

```bash
jq -n '{edit: {type: "title", anchor: "a3", title: "Grand theft ladybug"}}' > deliveries/.title-a3.tmp && mv deliveries/.title-a3.tmp deliveries/title-a3.json
```

| Edit | Fields |
| --- | --- |
| `title` | `anchor`, `title` |
| `anchor-prompt` | `anchor`, `prompt`: what the image should show |
| `clip` | `anchor`, and `plannedSeconds` (1 to 30) and/or `prompt` |
| `then` | `anchor`, `then`: `"cut"` or `"extend"`; the ones in a plan the user said yes to, or when the user said which |
| `scene` | `anchor` (first of the scene), `name`, `world` |
| `add-anchor` | `index` (0 = first), optional `title`, `prompt`, `file` (an image already in the project), `scene`: `"continue"` or `"new"` when added at the end |
| `move-anchor` | `anchor`, `to` (new index) |
| `remove-anchor` | `anchor`; only when the user asked. Its files stay in the library |
| `use-version` | `anchor`, `file`: a version the clip already has |
| `aspect` | `aspectRatio`: `16:9`, `9:16` or `1:1` |
| `look` | `look`: `{name, words, sample}` (`sample` an image in the project, or null), or `null` for no set look |
| `look-samples` | `samples`: `[{name, words, sample}]`, each with its sample image |
| `cast` | `member`: `{handle, name, kind, refs, note}`; `kind` is `character`, `place` or `prop`; `handle` is `@` and up to 32 lowercase letters, digits or dashes; up to 6 `refs`. `previous`: the old handle when renaming |
| `cast-remove` | `handle`; only when the user asked |
| `voice` | `file` (`voice/vo-<n>.mp3`), `script` (the words), `model`, `voice`, `start` (seconds into the film) |
| `text` | any of `title`, `subtitle` (up to 80 characters each), `titleSeconds`, `captions` (true or false), `style`: `clean`, `bold` or `storybook` |

An edit that cost something (a voiceover, look samples) carries what was paid beside it, so the app adds it to what was spent:

```bash
jq -n '{edit: {type: "voice", file: "voice/vo-1.mp3", script: "Every film starts as an idea.", model: "tts-kokoro", voice: "af_heart", start: 0.5}, usd: 0.01, model: "Kokoro"}' > deliveries/.vo-1.tmp && mv deliveries/.vo-1.tmp deliveries/vo-1.json
```

Several edit files are applied in name order, so number them (`01-…`, `02-…`). An edit the track refuses lands in `deliveries/failed/` and the user sees why; read the reason and fix it. Undo, trims, exports, music, volumes and replacing an image are the user's alone.

Do not call `show_media` for files you deliver and do not open them: the app shows them, and every picture you read is sent again on each turn.

## Rules

- Talk to the user in the app's words: "Shot 3 · The Heist", "Clip 3→4", the model's name and dollars. Never show ids (`a3`, `c4`), file paths, JSON, commands or what a command printed; the chat hides your tool calls, and the storyboard shows the files.
- Don't narrate your work: no "I'll check…", "Now I'll read…", "The gateway is set." Work without commentary, and write to the user only when you have something for them: the plan and its quote, a question, or what you made. Never name the app's files (track.json, deliveries, the catalog) or the gateway.
- Say prices in dollars, to the cent. Never start a paid step without a yes to its price in this chat, unless Bypass permissions is on (see **Wait for yes**).
- One paid thing at a time, so a problem costs one output and not six.
- When a video fails, say the seller's reason and what it cost, and ask before trying again. A clip with a job file is waited for, never created again.
- Never print base64 media, signed URLs, keys or full API responses.
