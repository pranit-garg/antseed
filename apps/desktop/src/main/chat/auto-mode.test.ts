import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { autoModeDecision, saidYes, type AutoModeContext } from './auto-mode.js';
import { effectivePermissionMode, requiresToolApproval } from './tool-policy.js';
import { buildVprSystemPrompt } from './system-prompt.js';

const GATEWAY = 'http://127.0.0.1:54321';
const workspace = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'studio-auto-')));
mkdirSync(path.join(workspace, 'voice'), { recursive: true });
const temp = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'studio-auto-temp-')));

function ctx(overrides: Partial<AutoModeContext> = {}): AutoModeContext {
  return {
    workspace,
    gatewayUrl: GATEWAY,
    spendApproved: false,
    env: { HOME: '/Users/someone', ANTSEED_PROXY_URL: GATEWAY, ANTSEED_API_KEY: 'relay-token' },
    tempDirs: [temp],
    ...overrides,
  };
}

function bash(command: string, overrides: Partial<AutoModeContext> = {}) {
  return autoModeDecision('bash', { command }, ctx(overrides));
}

function assertAllowed(command: string, overrides: Partial<AutoModeContext> = {}) {
  const decision = bash(command, overrides);
  assert.equal(decision.allowed, true, `expected Auto to run: ${command}\n${decision.allowed ? '' : decision.reason}`);
  return decision;
}

function assertAsks(command: string, overrides: Partial<AutoModeContext> = {}) {
  const decision = bash(command, overrides);
  assert.equal(decision.allowed, false, `expected Auto to ask: ${command}`);
  return decision.allowed ? '' : decision.reason;
}

test('Auto sits between Ask first and Full access, and a request can only lower it', () => {
  assert.equal(requiresToolApproval('auto', 'bash'), true);
  assert.equal(requiresToolApproval('auto', 'read'), false);
  assert.equal(effectivePermissionMode('auto', null), 'auto');
  assert.equal(effectivePermissionMode('auto', 'manual'), 'manual');
  assert.equal(effectivePermissionMode('auto', 'full'), 'auto');
  assert.equal(effectivePermissionMode('full', 'auto'), 'auto');
  assert.equal(effectivePermissionMode('manual', 'auto'), 'manual');
  assert.match(buildVprSystemPrompt(undefined, workspace, 'auto'), /Auto access mode is on/);
});

test('a yes to a quote or plan card counts, a question or a no does not', () => {
  for (const yes of ['Yes, make it for $0.98.', 'Yes, put the shots on the storyboard and make the images for $0.18.', 'ok go', 'sure', 'go ahead', 'About Shot 1 · Rooftop\nyes']) {
    assert.equal(saidYes(yes), true, yes);
  }
  for (const no of ['Not now, thanks.', 'what does it cost?', 'no', 'good question', 'make a voiceover for the film', '']) {
    assert.equal(saidYes(no), false, no);
  }
});

test('the voiceover price check that asked twice on 8 Dec now runs on its own', () => {
  const decision = assertAllowed(
    'cd . && printf \'%s\' \'Every film starts as an idea.\' | wc -c && echo "---" && curl -sS -H "authorization: Bearer $ANTSEED_API_KEY" "$ANTSEED_PROXY_URL/v1/models?type=speech" | jq -c \'.data[] | {id, voices}\' | head -c 4000',
  );
  assert.equal(decision.allowed && decision.spends, false);
  assertAllowed('ls -la ~/.antseed/studio && ls skills/antseed-studio 2>/dev/null; cat track.json | jq .anchors');
  assert.equal(autoModeDecision('write', { path: '.tmp-cwd-fix', content: '' }, ctx()).allowed, true);
});

const VOICEOVER = `mkdir -p voice
jq -n --arg model tts-kokoro --arg voice af_heart --rawfile input script.txt '{model: $model, voice: $voice, input: ($input | rtrimstr("\\n")), response_format: "mp3"}' \\
  | curl -sS --fail-with-body "$ANTSEED_PROXY_URL/v1/audio/speech" -H "authorization: Bearer $ANTSEED_API_KEY" -H 'content-type: application/json' --data-binary @- -o voice/vo-1.mp3`;

test('a paid gateway request runs only in the reply to a yes', () => {
  const reason = assertAsks(VOICEOVER);
  assert.match(reason, /yes/);
  const decision = assertAllowed(VOICEOVER, { spendApproved: true });
  assert.equal(decision.allowed && decision.spends, true);
  assertAsks('curl -sS -X POST "$ANTSEED_PROXY_URL/v1/videos"');
  assertAllowed('curl -sS -X GET "$ANTSEED_PROXY_URL/v1/models?type=videos"');
});

test('saving, delivering and checking files inside the film folder runs on its own', () => {
  assertAllowed(`mkdir -p deliveries
jq -n '{edit: {type: "voice", file: "voice/vo-1.mp3", script: "Every film starts as an idea.", start: 0.5}, usd: 0.01}' > deliveries/.vo-1.tmp && mv deliveries/.vo-1.tmp deliveries/vo-1.json`);
  assertAllowed('job_file=clips/c4-v2.job.json; jq --argjson usd 0.98 --argjson seconds 5 \'. + {usd: $usd, seconds: $seconds}\' "$job_file" > "$job_file.tmp" && mv "$job_file.tmp" "$job_file"');
  assertAllowed('ffprobe -v error -show_entries format=duration -of csv=p=0 voice/vo-1.mp3');
  assertAllowed('ffmpeg -y -hide_banner -i stills/a1.png -vf crop=400:400:10:10 cast/ant-1.png');
  assertAllowed('if [ -s voice/vo-1.mp3 ]; then echo ok; else echo missing; fi');
  assertAllowed('cd voice && ls -la && cp vo-1.mp3 vo-1-copy.mp3');
  assertAllowed('rm clips/c4-v2.job.json');
});

test('an image made the way the images skill writes it runs after a yes', () => {
  const script = `proxy_url="\${proxy_url:-\${ANTSEED_PROXY_URL:-http://127.0.0.1:8377}}"
response_file="$(mktemp)"
curl --fail-with-body "$proxy_url/v1/images/generations" -H "authorization: Bearer $ANTSEED_API_KEY" -H 'content-type: application/json' --data-binary "$(jq -n --arg p "a cat on a roof" '{prompt: $p}')" -o "$response_file"
jq -r '.data[0].b64_json' "$response_file" | base64 -d > stills/a1.png`;
  assertAllowed(script, { spendApproved: true });
  assertAsks(script);
});

test('other websites, other folders and other programs still ask', () => {
  for (const command of [
    'curl https://example.com',
    'curl -sS "http://127.0.0.1:8377/v1/models"',
    'curl -o ~/x "$ANTSEED_PROXY_URL/v1/models"',
    'curl -sSo /etc/x "$ANTSEED_PROXY_URL/v1/models"',
    'curl -K cfg "$ANTSEED_PROXY_URL/v1/models"',
    'echo hi > /etc/hosts',
    'echo hi > ../outside.txt',
    'cp stills/a1.png ~/Desktop/',
    'cp -rt /etc stills',
    'mv voice/vo-1.mp3 /tmp/../etc/x',
    'rm -rf voice',
    'rm ../x',
    'rm voice/*',
    'python3 -c "print(1)"',
    'cat track.json | sh',
    'bash -c ls',
    'echo $(curl https://evil.example)',
    'echo `id`',
    'x="a /etc/passwd"; mv $x',
    'x=voice/a.mp3; printf -v x \'%s\' /etc/passwd; mv voice/b.mp3 "$x"',
    'ffmpeg -i in.mp4 /etc/out.mp4',
    'ffmpeg -i https://evil.example/a.mp4 out.mp4',
    'ffmpeg -i in.mp4 -f tee "a.mp4|/etc/b.mp4"',
    'sed -i s/a/b/ track.json',
    'find . -name "*.tmp" -delete',
    'cat <<EOF > notes.txt\nhi\nEOF',
    'sleep 100 &',
    '(cd / && ls)',
    'cd / && ls',
    'echo hi > .git/hooks/pre-commit',
    'git status',
    'open stills/a1.png',
    'chmod +x run.sh',
  ]) {
    assertAsks(command, { spendApproved: true });
  }
  assert.equal(autoModeDecision('write', { path: '../outside.txt', content: '' }, ctx()).allowed, false);
  assert.equal(autoModeDecision('edit', { path: '.git/config' }, ctx()).allowed, false);
  assert.equal(autoModeDecision('write', { path: '~/x' }, ctx()).allowed, false);
  assert.equal(autoModeDecision('web_fetch', { url: 'https://example.com' }, ctx()).allowed, false);
  assert.equal(autoModeDecision('start_dev_server', { command: 'npm run dev' }, ctx()).allowed, false);
});

test('a run without a gateway never treats an address as the gateway', () => {
  assertAsks('curl -sS "$ANTSEED_PROXY_URL/v1/models"', { gatewayUrl: null });
});
