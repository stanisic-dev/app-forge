import './styles.css';
import { Session, type AgentEvent, type Recording } from '@app-forge/agent';
import { AnthropicProvider, MemoryKey, OpenAIProvider, type Price, type Provider } from '@app-forge/llm';
import {
  PREVIEW_CSP,
  PREVIEW_SANDBOX,
  VirtualFS,
  buildPreview,
  isPreviewMessage,
  parsePatch,
  renderDiffHtml,
  escapeHtml,
} from '@app-forge/sandbox';
import type { EditorView } from '@codemirror/view';
import { fileTree, initialState, reduce, snapshot, type LogEntry, type UiState } from './lib/store.js';
import { MAX_GAP_MS, ReplayPlayer, parseRecording } from './lib/replay.js';
import { createDemoProvider, turnsFromRecording } from './lib/mock-script.js';
import { formatClock, formatTokens, formatUsd } from './lib/format.js';
import { fileIcon, icons } from './ui/icons.js';
import { openModal, toast } from './ui/dialog.js';
import { startDictation, voiceSupported } from './ui/voice.js';
import { mountEditor } from './ui/editor.js';

type Mode = 'replay' | 'demo' | 'byok';

const REPLAY_URL = 'replays/habit-tracker.json';
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

let mode: Mode = 'replay';
let state: UiState = initialState();
let recording: Recording | null = null;
let player: ReplayPlayer | null = null;
let session: Session | null = null;
let selected: string | null = null;
let follow = true;
let editorMode: 'diff' | 'code' = 'diff';
let editor: EditorView | null = null;
let editorKey = '';
let previewVersion = -1;
let previewTimer: ReturnType<typeof setTimeout> | null = null;
let reloads = 0;
let consoleLines: { level: string; text: string }[] = [];
let stopDictation: (() => void) | null = null;
let byok: {
  provider: 'anthropic' | 'openai';
  model: string;
  baseUrl: string;
  key: MemoryKey;
  price: Price;
} | null = null;

// ---------- skeleton ----------
$('#app').innerHTML = `
<header class="topbar">
  <div class="brand">${icons.logo}<div><strong>app-forge</strong><span>describe it, watch it get built</span></div></div>
  <nav class="modes" role="tablist" aria-label="Mode">
    <button role="tab" data-mode="replay" aria-selected="true">${icons.replay}<span>Replay</span></button>
    <button role="tab" data-mode="demo" aria-selected="false">${icons.demo}<span>Demo</span></button>
    <button role="tab" data-mode="byok" aria-selected="false">${icons.key}<span>Your key</span></button>
  </nav>
  <div class="meter" aria-live="polite">
    <span class="pill status" id="status"></span>
    <span class="meter-item" title="Tokens in / out">${icons.coins}<b id="tok">0 / 0</b></span>
    <span class="meter-item" title="Estimated cost at your prices"><b id="cost">$0.00</b></span>
    <span class="meter-item" title="Iteration"><b id="iter">–</b></span>
  </div>
  <div class="top-actions">
    <a class="icon-btn" href="https://github.com/stanisic-dev/app-forge" target="_blank" rel="noopener" aria-label="Source on GitHub">${icons.github}</a>
    <button class="icon-btn" id="theme" type="button" aria-label="Toggle light and dark theme"></button>
  </div>
</header>
<div class="banner" id="banner"></div>
<nav class="pane-tabs" aria-label="Panels">
  <button data-pane="agent" class="on">${icons.bot}<span>Agent</span></button>
  <button data-pane="code">${icons.code}<span>Files</span></button>
  <button data-pane="preview">${icons.eye}<span>Preview</span></button>
</nav>
<main class="layout">
  <section class="panel agent" data-pane="agent" aria-label="Agent">
    <div class="composer">
      <label for="prompt" class="sr-only">Describe your app</label>
      <textarea id="prompt" rows="3" placeholder="Describe an app, or press the mic and say it…"></textarea>
      <div class="composer-row">
        <button class="icon-btn mic" id="mic" type="button" aria-label="Dictate with your voice">${icons.mic}</button>
        <span class="hint" id="hint"></span>
        <button class="btn danger" id="stop" type="button">${icons.stop}<span>Stop</span></button>
        <button class="btn primary" id="send" type="button">${icons.send}<span id="send-label">Build</span></button>
      </div>
      <div class="player" id="player" hidden>
        <button class="icon-btn" id="play" type="button" aria-label="Play">${icons.play}</button>
        <button class="icon-btn" id="step" type="button" aria-label="Next event">${icons.stepFwd}</button>
        <input type="range" id="scrub" min="0" max="1" value="0" aria-label="Replay position" />
        <span class="mono small" id="pos">0/0</span>
        <div class="speed" role="group" aria-label="Speed">
          <button data-speed="1" class="on">1×</button><button data-speed="2">2×</button><button data-speed="4">4×</button>
        </div>
      </div>
      <p class="thinking" id="thinking" hidden>${icons.spinner}<span></span></p>
    </div>
    <div class="agent-scroll" id="agent-scroll">
      <div class="section-head">${icons.plan}<h2>Plan</h2></div>
      <ol class="plan" id="plan"></ol>
      <div class="section-head">${icons.layers}<h2>Activity</h2></div>
      <ol class="log" id="log"></ol>
    </div>
  </section>
  <section class="panel code" data-pane="code" aria-label="Files">
    <div class="files-col">
      <div class="section-head">${icons.folder}<h2>Files</h2><label class="follow"><input type="checkbox" id="follow" checked /> <span>follow</span></label></div>
      <ul class="tree" id="tree"></ul>
    </div>
    <div class="editor-col">
      <div class="editor-head">
        <span class="path mono" id="path">No file yet</span>
        <span class="stats" id="stats"></span>
        <div class="seg" role="group" aria-label="View">
          <button data-view="diff" class="on">${icons.diff}<span>Diff</span></button>
          <button data-view="code">${icons.code}<span>Code</span></button>
        </div>
      </div>
      <div class="editor" id="editor"><div class="empty">${icons.file}<p>Files appear here as the agent writes them.</p></div></div>
    </div>
  </section>
  <section class="panel preview" data-pane="preview" aria-label="Preview">
    <div class="preview-head">
      <span class="pill" title="Generated code runs in an opaque-origin iframe with a strict CSP">${icons.shield}<span>sandboxed</span></span>
      <span class="reload" id="reload"></span>
      <div class="seg" role="group" aria-label="Viewport">
        <button data-vp="desktop" class="on" aria-label="Desktop width">${icons.desktop}</button>
        <button data-vp="phone" aria-label="Phone width">${icons.phone}</button>
      </div>
      <button class="icon-btn" id="rebuild" type="button" aria-label="Rebuild preview">${icons.refresh}</button>
    </div>
    <div class="frame-wrap" id="frame-wrap"><iframe id="frame" title="Live preview of the generated app"></iframe></div>
    <details class="console" id="console">
      <summary>${icons.terminal}<span>Console &amp; checks</span><b id="console-count"></b></summary>
      <ol id="console-list" class="mono small"></ol>
    </details>
  </section>
</main>`;

const frame = $<HTMLIFrameElement>('#frame');
frame.setAttribute('sandbox', PREVIEW_SANDBOX);
frame.setAttribute('csp', PREVIEW_CSP);
frame.setAttribute('referrerpolicy', 'no-referrer');
const promptBox = $<HTMLTextAreaElement>('#prompt');

// ---------- theme ----------
function setThemeIcon() {
  const dark = document.documentElement.dataset.theme !== 'light';
  $('#theme').innerHTML = dark ? icons.sun : icons.moon;
}
$('#theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem('app-forge:theme', next);
  } catch {
    /* private mode */
  }
  setThemeIcon();
});
setThemeIcon();

// ---------- events → state ----------
function price(): Price | undefined {
  return mode === 'byok' ? byok?.price : undefined;
}

function apply(e: AgentEvent) {
  state = reduce(state, e, price());
  if (e.type === 'file_diff' && follow) selected = e.content === null ? selected : e.path;
  if (e.type === 'check_result') {
    for (const p of e.problems)
      consoleLines.push({
        level: p.severity === 'error' ? 'error' : 'warn',
        text: `check: ${p.file}${p.line ? `:${p.line}` : ''} ${p.message}`,
      });
  }
  render();
}

function resetView() {
  state = initialState();
  selected = null;
  consoleLines = [];
  reloads = 0;
  previewVersion = -1;
  editorKey = '';
  render();
}

// ---------- rendering ----------
const statusText: Record<UiState['status'], [string, string]> = {
  idle: ['Idle', icons.dot],
  running: ['Working', icons.spinner],
  stopped: ['Stopped', icons.stop],
  finished: ['Finished', icons.check],
  error: ['Error', icons.warn],
  capped: ['Iteration cap', icons.warn],
};

function render() {
  const [label, icon] = statusText[state.status];
  const st = $('#status');
  st.className = `pill status s-${state.status}`;
  st.innerHTML = `${icon}<span>${label}</span>`;
  $('#tok').textContent =
    `${formatTokens(state.usage.inputTokens)} / ${formatTokens(state.usage.outputTokens)}`;
  $('#cost').textContent =
    mode === 'byok' ? formatUsd(state.costUsd) : mode === 'demo' ? '$0 (mock)' : 'recorded';
  $('#iter').textContent = state.maxIterations ? `iter ${state.iteration}/${state.maxIterations}` : 'iter –';
  renderControls();
  renderPlan();
  renderLog();
  renderTree();
  renderEditor();
  schedulePreview();
  renderConsole();
}

function renderControls() {
  const live = mode !== 'replay';
  const running = live ? state.status === 'running' : Boolean(player?.playing);
  $<HTMLButtonElement>('#stop').disabled = !running;
  const send = $<HTMLButtonElement>('#send');
  send.disabled = !live || (mode === 'byok' && !byok);
  $('#send-label').textContent =
    live && state.status === 'running' ? 'Interrupt & send' : state.runs.length ? 'Send' : 'Build';
  promptBox.disabled = !live;
  $('#player').hidden = live;
  const hint = $('#hint');
  if (mode === 'replay') hint.textContent = 'Replaying a recorded real session';
  else if (mode === 'demo') hint.textContent = 'Scripted mock model · real agent loop';
  else hint.textContent = byok ? `${byok.provider} · ${byok.model}` : 'Connect a key first';
  hint.title = hint.textContent;
}

function renderPlan() {
  const el = $('#plan');
  if (!state.plan.length) {
    el.innerHTML = `<li class="empty-row">The plan shows up after the first reply.</li>`;
    return;
  }
  el.innerHTML = state.plan
    .map((s) => {
      const ic = s.status === 'done' ? icons.check : s.status === 'active' ? icons.spinner : icons.dot;
      return `<li class="step ${s.status}"><span class="step-icon">${ic}</span><span>${escapeHtml(s.title)}</span></li>`;
    })
    .join('');
}

function logIcon(l: LogEntry): string {
  switch (l.kind) {
    case 'run':
      return icons.user;
    case 'note':
      return icons.bot;
    case 'file':
      return fileIcon(l.path ?? '');
    case 'read':
      return icons.eye;
    case 'check':
      return l.ok ? icons.check : icons.cross;
    case 'done':
      return l.ok ? icons.check : icons.stop;
    case 'error':
      return icons.warn;
    default:
      return icons.dot;
  }
}

let renderedLog = 0;
function renderLog() {
  const el = $('#log');
  if (state.log.length < renderedLog) {
    el.innerHTML = '';
    renderedLog = 0;
  }
  for (const l of state.log.slice(renderedLog)) {
    const li = document.createElement('li');
    li.className = `log-${l.kind}${l.ok === false ? ' bad' : l.ok ? ' good' : ''}`;
    const detail =
      l.kind === 'file' && l.patch
        ? `<details><summary>${escapeHtml(l.detail ?? '')}</summary>${renderDiffHtml(
            parsePatch(l.patch)
              .slice(0, 2)
              .map((h) => ({ ...h, lines: h.lines.slice(0, 18) })),
          )}</details>`
        : l.detail
          ? `<p>${escapeHtml(l.detail)}</p>`
          : '';
    li.innerHTML = `<span class="log-icon">${logIcon(l)}</span><div><div class="log-title"><span>${escapeHtml(l.title)}</span><time class="mono">${formatClock(l.at)}</time></div>${detail}</div>`;
    if (l.path && l.kind === 'file') {
      li.querySelector('.log-title span')?.addEventListener('click', () => selectFile(l.path as string));
      li.querySelector('.log-title span')?.classList.add('link');
    }
    el.append(li);
  }
  renderedLog = state.log.length;
  const scroller = $('#agent-scroll');
  if (state.log.length) scroller.scrollTop = scroller.scrollHeight;
  if (!state.log.length) el.innerHTML = `<li class="empty-row">Nothing yet.</li>`;
}

function renderTree() {
  const el = $('#tree');
  const items = fileTree(state);
  if (!items.length) {
    el.innerHTML = `<li class="empty-row">No files.</li>`;
    return;
  }
  el.innerHTML = items
    .map(({ path, name, depth, file }) => {
      const deleted = file.content === null;
      const badge = deleted
        ? '<span class="badge del">deleted</span>'
        : `<span class="badge add">+${file.added}</span>${file.removed ? `<span class="badge del">−${file.removed}</span>` : ''}`;
      const fresh = file.lastSeq === state.lastSeq ? ' fresh' : '';
      return `<li><button type="button" data-path="${escapeHtml(path)}" class="${path === selected ? 'on' : ''}${deleted ? ' gone' : ''}${fresh}" style="--depth:${depth}">${fileIcon(path)}<span class="name">${depth ? `<span class="dir">${escapeHtml(path.split('/').slice(0, -1).join('/'))}/</span>` : ''}${escapeHtml(name)}</span>${badge}</button></li>`;
    })
    .join('');
}

function selectFile(path: string) {
  selected = path;
  follow = false;
  $<HTMLInputElement>('#follow').checked = false;
  render();
  if (matchMedia('(max-width: 899px)').matches) showPane('code');
}

function renderEditor() {
  const file = selected ? state.files[selected] : undefined;
  const key = file ? `${file.path}:${file.lastSeq}:${editorMode}` : 'none';
  if (key === editorKey) return;
  editorKey = key;
  editor?.destroy();
  editor = null;
  const host = $('#editor');
  if (!file || file.content === null) {
    $('#path').textContent = file ? `${file.path} (deleted)` : 'No file yet';
    $('#stats').innerHTML = '';
    host.innerHTML = `<div class="empty">${icons.file}<p>${file ? 'This file was deleted.' : 'Files appear here as the agent writes them.'}</p></div>`;
    return;
  }
  $('#path').textContent = file.path;
  $('#stats').innerHTML =
    `<span class="badge add">+${file.added}</span><span class="badge del">−${file.removed}</span><span class="muted">${file.before === null ? 'new file' : `change ${file.changes}`}</span>`;
  host.innerHTML = '';
  // A brand-new file has nothing to compare with: show it as code with the "new file" badge.
  editor = mountEditor(
    host,
    file.path,
    file.content,
    file.before,
    file.before === null ? 'code' : editorMode,
  );
}

function schedulePreview() {
  if (state.fileVersion === previewVersion) return;
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(buildFrame, 220);
}

function buildFrame() {
  previewTimer = null;
  previewVersion = state.fileVersion;
  const files = snapshot(state);
  const result = buildPreview(new VirtualFS(files));
  frame.classList.toggle('waiting', !('index.html' in files));
  frame.srcdoc = result.html;
  if (state.fileVersion > 0) {
    reloads++;
    const r = $('#reload');
    r.innerHTML = `${icons.refresh}<span>reloaded ×${reloads}</span>`;
    r.classList.remove('flash');
    void r.offsetWidth;
    r.classList.add('flash');
  } else $('#reload').textContent = '';
}

function renderConsole() {
  const list = $('#console-list');
  list.innerHTML =
    consoleLines
      .slice(-80)
      .map((l) => `<li class="c-${l.level}">${escapeHtml(l.text)}</li>`)
      .join('') || '<li class="muted">No output.</li>';
  const errors = consoleLines.filter((l) => l.level === 'error').length;
  $('#console-count').textContent = consoleLines.length
    ? `${consoleLines.length}${errors ? ` · ${errors} errors` : ''}`
    : '';
}

window.addEventListener('message', (e) => {
  // Only trust messages that come from our own preview frame.
  if (e.source !== frame.contentWindow || !isPreviewMessage(e.data)) return;
  consoleLines.push({ level: e.data.level, text: e.data.text });
  renderConsole();
});

// ---------- modes ----------
function setBanner(html: string, kind = '') {
  const b = $('#banner');
  b.className = `banner ${kind}`;
  b.innerHTML = html;
}

async function loadRecording(): Promise<Recording> {
  if (recording) return recording;
  const res = await fetch(REPLAY_URL);
  if (!res.ok) throw new Error(`could not load ${REPLAY_URL} (${res.status})`);
  recording = parseRecording(await res.json());
  return recording;
}

async function switchMode(next: Mode) {
  player?.pause();
  if (session) await session.stop();
  session = null;
  mode = next;
  document
    .querySelectorAll<HTMLButtonElement>('.modes button')
    .forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === next)));
  document.body.dataset.mode = next;
  resetView();
  if (next === 'replay') {
    const rec = await loadRecording();
    setBanner(
      `${icons.replay}<span><b>Replay.</b> A real session recorded with <span class="mono">${escapeHtml(rec.model)}</span>: “${escapeHtml(rec.title)}”. It was stopped after two files on purpose, then resumed with a follow-up. Long model waits are shortened.</span>`,
    );
    player = new ReplayPlayer(rec.events, {
      onEvent: (e) => apply(e),
      onReset: () => resetView(),
      onState: (s) => {
        const scrub = $<HTMLInputElement>('#scrub');
        scrub.max = String(s.total);
        scrub.value = String(s.index);
        $('#pos').textContent = `${s.index}/${s.total}`;
        $('#play').innerHTML = s.playing ? icons.pause : icons.play;
        $('#play').setAttribute('aria-label', s.playing ? 'Pause' : 'Play');
        const next = rec.events[s.index];
        const prev = rec.events[s.index - 1];
        const realGap = next && prev ? next.at - prev.at : 0;
        const thinking = $('#thinking');
        thinking.hidden = !(s.playing && realGap > MAX_GAP_MS);
        (thinking.lastElementChild as HTMLElement).textContent =
          `Model is writing… (real wait ${(realGap / 1000).toFixed(1)} s, shortened)`;
        renderControls();
      },
    });
    promptBox.value = rec.prompts[0] ?? '';
    player.play();
  } else if (next === 'demo') {
    const rec = await loadRecording();
    setBanner(
      `${icons.demo}<span><b>Demo.</b> The real agent loop with a scripted mock model (replies rebuilt from the recording). Stop and interrupt are real; your text does not change the scripted replies. Use <b>Your key</b> for a real model.</span>`,
    );
    session = new Session({
      provider: createDemoProvider(turnsFromRecording(rec), { delayMs: 1400 }),
      actionDelayMs: 650,
    });
    session.subscribe(apply);
    promptBox.value = rec.prompts[0] ?? '';
  } else {
    setBanner(
      `${icons.key}<span><b>Your key.</b> Your API key stays in this tab's memory only and is sent only to the provider you choose. Reloading the page forgets it. <button class="link-btn" id="connect" type="button">${byok ? 'Change key' : 'Connect a key'}</button>${byok ? ` <button class="link-btn" id="forget" type="button">Forget key</button>` : ''}</span>`,
      'warn',
    );
    $('#connect')?.addEventListener('click', openKeyModal);
    $('#forget')?.addEventListener('click', () => {
      byok?.key.clear();
      byok = null;
      toast('Key removed from memory', 'ok');
      void switchMode('byok');
    });
    if (byok) startByokSession();
    else openKeyModal();
    promptBox.value = '';
  }
  render();
}

function makeProvider(): Provider | null {
  if (!byok) return null;
  return byok.provider === 'anthropic'
    ? new AnthropicProvider({ key: byok.key, model: byok.model, browser: true })
    : new OpenAIProvider({ key: byok.key, model: byok.model, baseUrl: byok.baseUrl });
}

function startByokSession() {
  const provider = makeProvider();
  if (!provider) return;
  session = new Session({ provider, maxIterations: 8 });
  session.subscribe(apply);
}

function openKeyModal() {
  const form = document.createElement('div');
  form.className = 'key-form';
  form.innerHTML = `
    <div class="seg wide" role="radiogroup" aria-label="Provider">
      <button type="button" role="radio" data-p="anthropic" aria-checked="true" class="on">Anthropic</button>
      <button type="button" role="radio" data-p="openai" aria-checked="false">OpenAI-compatible</button>
    </div>
    <label>Model <input id="k-model" autocomplete="off" spellcheck="false" value="claude-sonnet-5-5" /></label>
    <label class="k-base" hidden>Base URL <input id="k-base" autocomplete="off" spellcheck="false" value="https://api.openai.com/v1" /></label>
    <label>API key <input id="k-key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your key" /></label>
    <div class="row2"><label>Input $ / 1M tokens <input id="k-in" inputmode="decimal" value="3" /></label><label>Output $ / 1M tokens <input id="k-out" inputmode="decimal" value="15" /></label></div>
    <p class="fine">${icons.shield}<span>Kept in memory only (never localStorage, never a server of ours). Sent only to <b class="mono" id="k-host">api.anthropic.com</b>. The prices are yours to set; they only drive the cost meter.</span></p>
    <p class="form-error" id="k-err" role="alert"></p>`;
  let provider: 'anthropic' | 'openai' = 'anthropic';
  const host = () =>
    provider === 'anthropic'
      ? 'api.anthropic.com'
      : (() => {
          try {
            return new URL(form.querySelector<HTMLInputElement>('#k-base')!.value).host;
          } catch {
            return '(invalid URL)';
          }
        })();
  form.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) =>
    b.addEventListener('click', () => {
      provider = b.dataset.p as typeof provider;
      form.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-checked', String(x === b));
      });
      form.querySelector<HTMLElement>('.k-base')!.hidden = provider !== 'openai';
      form.querySelector<HTMLInputElement>('#k-model')!.value =
        provider === 'anthropic' ? 'claude-sonnet-5-5' : 'gpt-4.1';
      form.querySelector('#k-host')!.textContent = host();
    }),
  );
  form
    .querySelector('#k-base')
    ?.addEventListener('input', () => (form.querySelector('#k-host')!.textContent = host()));
  openModal({
    title: 'Use your own key',
    icon: icons.key,
    body: form,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Connect',
        kind: 'primary',
        onClick: () => {
          const key = form.querySelector<HTMLInputElement>('#k-key')!;
          const model = form.querySelector<HTMLInputElement>('#k-model')!.value.trim();
          const baseUrl = form.querySelector<HTMLInputElement>('#k-base')!.value.trim();
          const err = form.querySelector('#k-err')!;
          if (!key.value.trim() || !model) {
            err.textContent = 'A key and a model name are required.';
            return false;
          }
          if (provider === 'openai' && !/^https:\/\//.test(baseUrl)) {
            err.textContent = 'The base URL must start with https://';
            return false;
          }
          byok = {
            provider,
            model,
            baseUrl,
            key: new MemoryKey(key.value),
            price: {
              input: Number(form.querySelector<HTMLInputElement>('#k-in')!.value) || 0,
              output: Number(form.querySelector<HTMLInputElement>('#k-out')!.value) || 0,
            },
          };
          key.value = '';
          toast(`Connected: ${byok.provider} · ${byok.model}`, 'ok');
          void switchMode('byok');
          return undefined;
        },
      },
    ],
  });
}

// ---------- controls ----------
document
  .querySelectorAll<HTMLButtonElement>('.modes button')
  .forEach((b) =>
    b.addEventListener(
      'click',
      () => void switchMode(b.dataset.mode as Mode).catch((err: Error) => toast(err.message, 'warn')),
    ),
  );

async function send() {
  const text = promptBox.value.trim();
  if (!session || !text) {
    if (!text) promptBox.focus();
    return;
  }
  stopDictation?.();
  const wasRunning = session.running;
  promptBox.value = '';
  if (wasRunning) toast('Stopping the current run and sending your new instruction', 'info');
  const result = await session.send(text);
  if (result.reason === 'error' && mode === 'demo')
    toast('The demo script has no more replies. Switch modes to start over, or use your own key.', 'warn');
}

$('#send').addEventListener('click', () => void send());
promptBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    void send();
  }
});
$('#stop').addEventListener('click', () => {
  if (mode === 'replay') player?.pause();
  else void session?.stop();
});
$('#play').addEventListener('click', () => (player?.playing ? player.pause() : player?.play()));
$('#step').addEventListener('click', () => player?.step());
$<HTMLInputElement>('#scrub').addEventListener('input', (e) =>
  player?.seek(Number((e.target as HTMLInputElement).value)),
);
document.querySelectorAll<HTMLButtonElement>('.speed button').forEach((b) =>
  b.addEventListener('click', () => {
    if (player) player.speed = Number(b.dataset.speed);
    document.querySelectorAll('.speed button').forEach((x) => x.classList.toggle('on', x === b));
  }),
);
$('#tree').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-path]');
  if (btn?.dataset.path) selectFile(btn.dataset.path);
});
$<HTMLInputElement>('#follow').addEventListener('change', (e) => {
  follow = (e.target as HTMLInputElement).checked;
});
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
  b.addEventListener('click', () => {
    editorMode = b.dataset.view as typeof editorMode;
    document.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('on', x === b));
    renderEditor();
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-vp]').forEach((b) =>
  b.addEventListener('click', () => {
    $('#frame-wrap').classList.toggle('phone', b.dataset.vp === 'phone');
    document.querySelectorAll('[data-vp]').forEach((x) => x.classList.toggle('on', x === b));
  }),
);
$('#rebuild').addEventListener('click', () => {
  previewVersion = -1;
  buildFrame();
});

function showPane(p: string) {
  document.body.dataset.pane = p;
  document
    .querySelectorAll<HTMLButtonElement>('.pane-tabs button')
    .forEach((x) => x.classList.toggle('on', x.dataset.pane === p));
}
document
  .querySelectorAll<HTMLButtonElement>('.pane-tabs button')
  .forEach((b) => b.addEventListener('click', () => showPane(b.dataset.pane ?? 'agent')));
showPane('agent');

const mic = $<HTMLButtonElement>('#mic');
if (!voiceSupported()) {
  mic.disabled = true;
  mic.title = 'Voice input needs the Web Speech API (Chrome, Edge or Safari)';
}
mic.addEventListener('click', () => {
  if (stopDictation) {
    stopDictation();
    return;
  }
  const base = promptBox.value ? `${promptBox.value.trim()} ` : '';
  mic.classList.add('live');
  mic.setAttribute('aria-pressed', 'true');
  stopDictation = startDictation(
    (text) => {
      promptBox.value = base + text;
    },
    () => {
      stopDictation = null;
      mic.classList.remove('live');
      mic.setAttribute('aria-pressed', 'false');
    },
  );
});

// Expose a tiny read-only handle for the e2e suite and the hero-clip script.
(window as unknown as { __appForge: unknown }).__appForge = {
  get state() {
    return state;
  },
  get mode() {
    return mode;
  },
};

void switchMode(new URLSearchParams(location.search).get('mode') === 'demo' ? 'demo' : 'replay').catch(
  (err: Error) => setBanner(`${icons.warn}<span>${escapeHtml(err.message)}</span>`, 'warn'),
);
