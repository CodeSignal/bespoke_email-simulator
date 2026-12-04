// @vitest-environment happy-dom
/**
 * Accessibility regressions for the 2026-10-06 fixes (S6, S1, S5, S7, S3,
 * S2, S4, M4, M6, M9, M2, M7, M11, N2, N4, N8, N9, and Shift+Tab in the
 * recipient combobox), the 2026-10-12 focus/reflow/scroll fixes (S8, S9,
 * S10, S11), and the remaining 12 Oct findings (M12, M13, N10).
 *
 * public/app.js reads the document while the module loads, so this mounts
 * public/index.html first and imports the module after that. Vitest skips
 * the network boot; the tests then call the same UI functions the page uses.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeAccessibleDescription, computeAccessibleName } from 'dom-accessibility-api';
import { contrastRatio, over, parseColor } from '../design-system/tests/helpers/contrast.js';
import { resolveDocumentLanguage } from '../lib/helpers.js';

const { riveOptions } = vi.hoisted(() => ({ riveOptions: [] }));

vi.mock('@rive-app/canvas', () => ({
  RuntimeLoader: {
    setWasmUrl() {},
  },
  Rive: class {
    constructor(options) {
      riveOptions.push(options);
      this.viewModelInstance = null;
    }

    resizeDrawingSurfaceToCanvas() {}
  },
}));

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const strings = JSON.parse(readFileSync(join(root, 'i18n/en.json'), 'utf8')).strings;

const LEARNER = 'alex@northwind.test';
const DANA = 'dana@acme.test';
const SAM = 'sam@acme.test';
const QUOTE_BODY = 'Please review the Friday shipment.';

const CHARACTERS = [
  { id: 'dana', name: 'Dana Reyes', email: DANA, role: 'Vendor' },
  { id: 'sam', name: 'Sam Okonkwo', email: SAM, role: 'Buyer' },
];

function installPage() {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (!body) throw new Error('public/index.html is missing a body');
  document.body.innerHTML = body[1];
}

installPage();
for (const file of [
  'design-system/colors/colors.css',
  'design-system/components/button/button.css',
  'public/app.css',
]) {
  const style = document.createElement('style');
  style.textContent = readFileSync(join(root, file), 'utf8');
  document.head.appendChild(style);
}
const { mailAppTestHooks } = await import('../public/app.js');
const mail = mailAppTestHooks();
mail.initRecipientPickers();

function threads() {
  return [
    {
      id: 'thread-quote',
      subject: 'Vendor quote',
      emails: [
        {
          id: 'email-quote',
          from: { name: 'Dana Reyes', email: DANA },
          to: [{ name: 'Alex', email: LEARNER }],
          date: '2026-10-05T15:00:00.000Z',
          body: QUOTE_BODY,
        },
      ],
    },
    {
      id: 'thread-blank',
      subject: '',
      emails: [
        {
          id: 'email-blank',
          from: { name: 'Sam Okonkwo', email: SAM },
          to: [{ name: 'Alex', email: LEARNER }],
          date: '2026-09-01T15:00:00.000Z',
          body: 'A thread that was sent without a subject line.',
        },
      ],
    },
  ];
}

function nextFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function statusEl() {
  return document.getElementById('mailViewStatus');
}

function clickThread(threadId) {
  const row = document.querySelector(`.mail-row[data-thread-id="${threadId}"]`);
  expect(row, `mail row ${threadId}`).toBeTruthy();
  row.click();
  return row;
}

function setViewport(width, height) {
  window.innerWidth = width;
  window.innerHeight = height;
  window.happyDOM?.setViewport?.({ width, height });
}

function rect(top, left, width, height) {
  return {
    x: left,
    y: top,
    top,
    left,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON() { return this; },
  };
}

function mockRect(el, box) {
  el.getBoundingClientRect = () => box;
}

async function resetMailbox() {
  setViewport(1280, 800);
  clearTimeout(mail.state.draftSaveTimer);
  mail.resetDraftWriteQueue();
  const { state } = mail;
  state.config = {
    strings,
    learner: { email: LEARNER, displayName: 'Alex' },
    characters: CHARACTERS,
    assistant: { enabled: false },
  };
  state.session = { threads: threads(), drafts: [], readEmailIds: [] };
  state.activeMailbox = 'inbox';
  state.activeThreadId = null;
  state.view = 'list';
  state.composingNew = false;
  state.forwardOf = null;
  state.replying = null;
  state.selectedEmailId = null;
  state.replyToEmailId = null;
  state.recipients = { to: [], cc: [] };
  state.openRecipientField = null;
  state.recipientQuery = { to: '', cc: '' };
  state.recipientActiveIndex = 0;
  state.attachments = [];
  mail.clearComposerHeight();
  statusEl().textContent = '';
  const composerStatus = document.getElementById('composerStatus');
  if (composerStatus) composerStatus.textContent = '';
  const preview = document.getElementById('attachmentPreview');
  if (preview) {
    preview.innerHTML = '';
    preview.hidden = true;
  }
  document.documentElement.lang = 'en';
  mail.renderShell();
  // Drop an "Opened:" callback queued by the previous test.
  await nextFrame();
  if (state.view !== 'thread') statusEl().textContent = '';
  if (composerStatus) composerStatus.textContent = '';
}

function showComposer() {
  mail.state.composingNew = true;
  mail.renderShell();
  mail.renderRecipientPickers();
}

function typeRecipient(field, query) {
  const input = document.getElementById(field === 'cc' ? 'composeCcInput' : 'composeToInput');
  input.focus();
  input.value = query;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input;
}

function keydown(target, key, { shiftKey = false } = {}) {
  const event = new KeyboardEvent('keydown', {
    key,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

beforeEach(async () => {
  await resetMailbox();
});

describe('English catalog', () => {
  it('keeps the strings the recipient fields and opened-thread status use', () => {
    expect(strings).toMatchObject({
      To: 'To',
      Cc: 'Cc',
      'Add a recipient': 'Add a recipient',
      'No more people to add': 'No more people to add',
      Opened: 'Opened',
      '(no subject)': '(no subject)',
      'Upload failed': 'Upload failed',
      'File type not allowed': 'File type not allowed',
      'Message the AI Assistant': 'Message the AI Assistant',
      'Resize compose panel': 'Resize compose panel',
    });
  });
});

describe('S6 recipient field names', () => {
  it('names To and Cc separately after the picker renders', () => {
    showComposer();

    const toInput = document.getElementById('composeToInput');
    const ccInput = document.getElementById('composeCcInput');
    expect(computeAccessibleName(toInput)).toBe(`${strings.To}, ${strings['Add a recipient']}`);
    expect(computeAccessibleName(ccInput)).toBe(`${strings.Cc}, ${strings['Add a recipient']}`);
    expect(toInput.hasAttribute('aria-labelledby')).toBe(false);
    expect(ccInput.hasAttribute('aria-labelledby')).toBe(false);
    expect(document.getElementById('composeToMenu').getAttribute('aria-labelledby')).toBe('composeToLabel');
    expect(document.getElementById('composeCcMenu').getAttribute('aria-labelledby')).toBe('composeCcLabel');
  });

  it('keeps the To or Cc prefix when nobody is left to add', () => {
    showComposer();
    mail.state.recipients = { to: [DANA], cc: [SAM] };
    mail.state.recipientQuery.to = 'pat';
    mail.state.openRecipientField = 'to';
    mail.renderRecipientPickers();

    const toInput = document.getElementById('composeToInput');
    const ccInput = document.getElementById('composeCcInput');
    const emptyHint = strings['No more people to add'];
    expect(computeAccessibleName(toInput)).toBe(`${strings.To}, ${emptyHint}`);
    expect(computeAccessibleName(ccInput)).toBe(`${strings.Cc}, ${emptyHint}`);
    expect(toInput.hasAttribute('aria-labelledby')).toBe(false);
    expect(ccInput.hasAttribute('aria-labelledby')).toBe(false);
    expect(document.querySelector('#composeToMenu .recipient-picker__empty').textContent).toBe(emptyHint);
    expect(document.getElementById('composeToMenu').getAttribute('aria-labelledby')).toBe('composeToLabel');
    expect(document.getElementById('composeCcMenu').getAttribute('aria-labelledby')).toBe('composeCcLabel');
  });
});

describe('S1 opened thread status', () => {
  it('announces the subject on a status outside the reading pane', async () => {
    const pane = document.getElementById('readingPane');
    const status = statusEl();
    expect(pane.hasAttribute('aria-live')).toBe(false);
    expect(status.getAttribute('role')).toBe('status');
    expect(pane.contains(status)).toBe(false);

    clickThread('thread-quote');
    await nextFrame();

    expect(pane.hasAttribute('aria-live')).toBe(false);
    expect(status.textContent).toBe(`${strings.Opened}: Vendor quote`);
    expect(status.textContent).not.toContain('Friday shipment');
    expect(pane.textContent).toContain(QUOTE_BODY);
    expect(pane.contains(status)).toBe(false);
  });

  it('uses the catalog fallback when the thread has no subject', async () => {
    clickThread('thread-blank');
    await nextFrame();
    expect(statusEl().textContent).toBe(`${strings.Opened}: ${strings['(no subject)']}`);
  });

  it('clears the status when going back to the list, and a pending frame does not restore it', async () => {
    clickThread('thread-quote');
    expect(statusEl().textContent).toBe('');
    mail.backToList();
    await nextFrame();
    expect(statusEl().textContent).toBe('');

    clickThread('thread-quote');
    await nextFrame();
    expect(statusEl().textContent).toBe(`${strings.Opened}: Vendor quote`);
    mail.backToList();
    expect(statusEl().textContent).toBe('');
    await nextFrame();
    expect(statusEl().textContent).toBe('');
  });

  it('clears the status when switching mailboxes', async () => {
    clickThread('thread-quote');
    await nextFrame();
    expect(statusEl().textContent).toBe(`${strings.Opened}: Vendor quote`);

    document.querySelector('#mailboxList [data-mailbox="sent"]').click();
    expect(mail.state.view).toBe('list');
    expect(statusEl().textContent).toBe('');
    await nextFrame();
    expect(statusEl().textContent).toBe('');
  });

  it('sets the status again when the same thread is opened again', async () => {
    clickThread('thread-quote');
    await nextFrame();
    mail.backToList();
    expect(statusEl().textContent).toBe('');

    clickThread('thread-quote');
    await nextFrame();
    expect(statusEl().textContent).toBe(`${strings.Opened}: Vendor quote`);
  });

  it('does not copy the message body into the status when the open thread re-renders', async () => {
    clickThread('thread-quote');
    await nextFrame();
    const opened = `${strings.Opened}: Vendor quote`;
    expect(statusEl().textContent).toBe(opened);

    mail.renderThread('thread-quote');
    expect(statusEl().textContent).toBe(opened);
    expect(document.getElementById('readingPane').textContent).toContain(QUOTE_BODY);
    expect(document.getElementById('readingPane').hasAttribute('aria-live')).toBe(false);
  });
});

describe('S5 focus when the list and thread change', () => {
  it('moves focus out of the hidden list when a row opens', () => {
    clickThread('thread-blank');

    expect(document.getElementById('mailList').hidden).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('backBtn'));
    expect(document.getElementById('mailList').contains(document.activeElement)).toBe(false);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('returns focus to the row that was open', () => {
    clickThread('thread-blank');
    mail.backToList();

    const restored = document.querySelector('.mail-row[data-thread-id="thread-blank"]');
    const other = document.querySelector('.mail-row[data-thread-id="thread-quote"]');
    expect(document.activeElement).toBe(restored);
    expect(document.activeElement).not.toBe(other);
    expect(document.activeElement).not.toBe(document.body);
  });
});

const appCss = readFileSync(join(root, 'public/app.css'), 'utf8');

// Declarations of the app.css rule whose selector list includes `selector`.
function appCssRule(selector) {
  for (const match of appCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (match[1].split(',').some((part) => part.trim() === selector)) return match[2];
  }
  return '';
}

function onScreen(el) {
  return el.isConnected && !el.closest('[hidden], .visually-hidden');
}

describe('S8 focus target when a thread opens', () => {
  it('focuses Back, which is on screen, instead of the visually hidden toolbar heading', () => {
    const row = document.querySelector('.mail-row[data-thread-id="thread-quote"]');
    row.focus();
    row.click();

    const back = document.getElementById('backBtn');
    expect(document.getElementById('mailToolbarTitle').classList.contains('visually-hidden')).toBe(true);
    expect(document.activeElement).toBe(back);
    expect(onScreen(back)).toBe(true);
    expect(computeAccessibleName(back)).toBe(strings['Back to inbox']);
  });

  it('draws a 2px focus ring on Back', () => {
    expect(appCssRule('.mail-back:focus-visible .icon-button')).toMatch(/outline:\s*2px solid/);
  });

  it('keeps the opened-thread status and still returns to the row on Back', async () => {
    clickThread('thread-quote');
    await nextFrame();
    expect(statusEl().textContent).toBe(`${strings.Opened}: Vendor quote`);

    mail.backToList();
    expect(document.activeElement).toBe(document.querySelector('.mail-row[data-thread-id="thread-quote"]'));
  });
});

describe('S9 focus when the composer closes', () => {
  async function settle() {
    await Promise.resolve();
    await nextFrame();
  }

  function expectComposerClosedWithFocusOn(target) {
    const composer = document.getElementById('composer');
    expect(composer.hidden).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    expect(composer.contains(document.activeElement)).toBe(false);
    expect(document.activeElement).toBe(target);
    expect(onScreen(target)).toBe(true);
  }

  it('returns to the toolbar Compose button after Close', async () => {
    const opener = document.getElementById('toolbarComposeBtn');
    opener.focus();
    mail.startCompose({ blank: true });
    expect(document.getElementById('composer').hidden).toBe(false);
    expect(document.activeElement).toBe(document.getElementById('composeToInput'));

    mail.closeComposer();
    await settle();

    expectComposerClosedWithFocusOn(opener);
  });

  it('returns to the rail Compose button after Close', async () => {
    const opener = document.getElementById('composeBtn');
    opener.focus();
    mail.startCompose({ blank: true });
    mail.closeComposer();
    await settle();

    expectComposerClosedWithFocusOn(opener);
  });

  it('returns to the opener after Cancel on a new message', async () => {
    const opener = document.getElementById('toolbarComposeBtn');
    opener.focus();
    mail.startCompose({ blank: true });
    mail.cancelComposer();
    await settle();

    expectComposerClosedWithFocusOn(opener);
  });

  it('finds the re-rendered draft row that opened the message', async () => {
    mail.state.session.drafts = [{
      id: 'draft-1',
      scope: 'new',
      to: [DANA],
      cc: [],
      subject: 'Pricing',
      body: 'Draft body',
      updated_at: '2026-10-08T14:15:00.000Z',
    }];
    mail.selectMailbox('drafts');
    const row = document.querySelector('.mail-row[data-draft-id="draft-1"]');
    row.focus();
    row.click();
    await settle();
    expect(document.getElementById('composer').hidden).toBe(false);

    mail.closeComposer();
    await settle();

    const restored = document.querySelector('.mail-row[data-draft-id="draft-1"]');
    expectComposerClosedWithFocusOn(restored);
  });

  it('falls back to the toolbar Compose button when the opener is gone', async () => {
    document.activeElement?.blur();
    mail.startCompose({ blank: true });
    mail.closeComposer();
    await settle();

    expectComposerClosedWithFocusOn(document.getElementById('toolbarComposeBtn'));
  });

  it('returns to the rebuilt thread Reply button after closing a reply', async () => {
    clickThread('thread-quote');
    const reply = document.querySelector('.thread-actions [data-reply-mode="reply"]');
    reply.focus();
    reply.click();
    expect(document.getElementById('composer').hidden).toBe(false);
    expect(reply.isConnected).toBe(false);

    mail.closeComposer();
    await settle();

    const restored = document.querySelector('.thread-actions [data-reply-mode="reply"]');
    expectComposerClosedWithFocusOn(restored);
  });

  it('returns to the per-message Reply all button after Cancel', async () => {
    clickThread('thread-quote');
    const action = document.querySelector('[data-email-id="email-quote"] .email__action[data-reply-mode="replyAll"]');
    action.focus();
    action.click();
    expect(document.getElementById('composer').hidden).toBe(false);

    mail.cancelComposer();
    await settle();

    const restored = document.querySelector('[data-email-id="email-quote"] .email__action[data-reply-mode="replyAll"]');
    expectComposerClosedWithFocusOn(restored);
  });

  it('falls back to Back when a reply was opened from somewhere that is gone', async () => {
    clickThread('thread-quote');
    document.activeElement?.blur();
    mail.startReply('reply');
    mail.closeComposer();
    await settle();

    expectComposerClosedWithFocusOn(document.getElementById('backBtn'));
  });

  it('does not pull focus back if the learner moved on while the draft saved', async () => {
    const opener = document.getElementById('toolbarComposeBtn');
    opener.focus();
    mail.startCompose({ blank: true });
    const elsewhere = document.getElementById('assistantInput');
    mail.closeComposer();
    elsewhere.focus();
    await settle();

    expect(document.activeElement).toBe(elsewhere);
  });
});

describe('S10 message header at 320px', () => {
  function header() {
    mail.state.session.threads[0].emails.push({
      id: 'email-reply',
      from: { name: 'Alex', email: LEARNER },
      to: [{ name: 'Dana Reyes', email: DANA }],
      date: '2026-10-05T16:00:00.000Z',
      body: 'Thanks, Dana.',
      outbound: true,
    });
    clickThread('thread-quote');
    return [...document.querySelectorAll('#readingPane .email__row--from')];
  }

  it('wraps the sender, address, and date instead of clipping them', () => {
    setViewport(320, 800);
    const rows = header();
    expect(rows.length).toBe(2);
    for (const row of rows) {
      expect(getComputedStyle(row).flexWrap).toBe('wrap');
      for (const part of row.querySelectorAll('.email__from, .email__address, .email__date')) {
        const style = getComputedStyle(part);
        expect(style.whiteSpace).toBe('normal');
        expect(style.textOverflow).not.toBe('ellipsis');
        expect(style.overflow).not.toBe('hidden');
      }
    }
  });

  it('keeps the one-line desktop header at 1280px', () => {
    setViewport(1280, 900);
    const [row] = header();
    expect(getComputedStyle(row).flexWrap).not.toBe('wrap');
    expect(getComputedStyle(row.querySelector('.email__from')).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(row.querySelector('.email__from')).textOverflow).toBe('ellipsis');
    expect(getComputedStyle(row.querySelector('.email__date')).whiteSpace).toBe('nowrap');
  });
});

describe('S11 keyboard-scrollable assistant transcript', () => {
  afterEach(() => {
    document.getElementById('assistantChips').hidden = true;
    document.getElementById('assistantChips').replaceChildren();
  });

  function transcript() {
    return document.getElementById('assistantContent');
  }

  it('is a named, focusable region that wraps the existing log', () => {
    mail.applyScenarioChrome();
    const region = transcript();
    const log = document.getElementById('assistantMessages');

    expect(region.getAttribute('role')).toBe('region');
    expect(region.tabIndex).toBe(0);
    expect(computeAccessibleName(region)).toBe(strings['AI Assistant conversation']);
    expect(region.contains(log)).toBe(true);
    expect(log.getAttribute('role')).toBe('log');
    expect(log.getAttribute('aria-live')).toBe('polite');
    expect(region.hasAttribute('aria-live')).toBe(false);
  });

  it('takes keyboard focus with or without quick-action chips', () => {
    const region = transcript();
    const chips = document.getElementById('assistantChips');

    chips.hidden = true;
    region.focus();
    expect(document.activeElement).toBe(region);

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'assistant__chip';
    chip.textContent = 'Summarize';
    chips.appendChild(chip);
    chips.hidden = false;
    region.blur();
    region.focus();
    expect(document.activeElement).toBe(region);
    expect(region.tabIndex).toBe(0);
  });

  it('localizes the region name', () => {
    mail.state.config.strings = { ...strings, 'AI Assistant conversation': 'Conversación con el asistente' };
    mail.applyScenarioChrome();
    expect(computeAccessibleName(transcript())).toBe('Conversación con el asistente');
  });

  it('draws a focus ring on the region', () => {
    expect(appCssRule('.assistant__content:focus-visible')).toMatch(/outline:\s*2px solid/);
  });

  it('does not route assistant updates through the mail or composer status', () => {
    mail.state.assistant.persisted = [
      { role: 'user', content: 'Earlier question' },
      { role: 'assistant', content: 'Earlier answer' },
    ];
    mail.renderAssistant([]);
    expect(statusEl().textContent).toBe('');
    expect(document.getElementById('composerStatus').textContent).toBe('');
    expect(document.getElementById('readingPane').hasAttribute('aria-live')).toBe(false);
    mail.state.assistant.persisted = [];
    mail.renderAssistant([]);
  });
});

describe('recipient combobox Shift+Tab', () => {
  it('does not commit or rebuild chips, and blur only closes the query', () => {
    showComposer();
    mail.state.recipients.to = [DANA];
    mail.renderRecipientPickers();
    const input = typeRecipient('to', 'Sam');
    const remove = document.querySelector('#composeToChips .recipient-picker__remove');
    const menu = document.getElementById('composeToMenu');

    expect(remove).toBeTruthy();
    expect(menu.hidden).toBe(false);
    expect(menu.querySelector(`[data-email="${SAM}"]`)).toBeTruthy();

    const shiftTab = keydown(input, 'Tab', { shiftKey: true });

    expect(shiftTab.defaultPrevented).toBe(false);
    expect(mail.state.recipients.to).toEqual([DANA]);
    expect(input.value).toBe('Sam');
    expect(remove.isConnected).toBe(true);

    input.blur();

    expect(menu.hidden).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(mail.state.recipientQuery.to).toBe('');
    expect(input.value).toBe('');
    expect(remove.isConnected).toBe(true);
    expect(document.getElementById('composeToChips').contains(remove)).toBe(true);
    expect(mail.state.recipients.to).toEqual([DANA]);
  });

  it('still commits the highlighted match on Tab', () => {
    showComposer();
    const input = typeRecipient('to', 'Sam');
    const tab = keydown(input, 'Tab');

    expect(tab.defaultPrevented).toBe(true);
    expect(mail.state.recipients.to).toEqual([SAM]);
  });

  it('still commits the highlighted match on Enter', () => {
    showComposer();
    const input = typeRecipient('to', 'Sam');
    const enter = keydown(input, 'Enter');

    expect(enter.defaultPrevented).toBe(true);
    expect(mail.state.recipients.to).toEqual([SAM]);
  });
});

describe('S7 composer does not cover focused controls', () => {
  const panel = rect(200, 12, 400, 260);

  function rows() {
    return [...document.querySelectorAll('#threadList .mail-row')];
  }

  async function openNewMessage() {
    showComposer();
    await nextFrame();
    const composer = document.getElementById('composer');
    expect(composer.classList.contains('is-new')).toBe(true);
    expect(composer.hidden).toBe(false);
    mockRect(composer, panel);
    return composer;
  }

  it('drops a fully covered mail row from the tab order and leaves a row above it', async () => {
    const composer = await openNewMessage();
    const [above, covered] = rows();
    mockRect(above, rect(80, 20, 360, 36));
    mockRect(covered, rect(240, 20, 360, 36));
    mockRect(document.getElementById('composerCloseBtn'), rect(208, 360, 26, 26));

    mail.syncCoveredFocus();

    expect(covered.getAttribute('tabindex')).toBe('-1');
    expect(covered.hasAttribute('data-focus-covered')).toBe(true);
    expect(above.hasAttribute('tabindex')).toBe(false);
    expect(document.getElementById('composerCloseBtn').getAttribute('tabindex')).not.toBe('-1');
    expect(composer.contains(document.getElementById('composerCloseBtn'))).toBe(true);
  });

  it('keeps a row that only partly overlaps the panel in the tab order', async () => {
    await openNewMessage();
    const [above, partial] = rows();
    mockRect(above, rect(80, 20, 360, 36));
    mockRect(partial, rect(180, 20, 360, 40));

    mail.syncCoveredFocus();

    expect(partial.hasAttribute('tabindex')).toBe(false);
    expect(above.hasAttribute('tabindex')).toBe(false);
  });

  it('moves focus off a covered row onto a row that stays above the panel', async () => {
    await openNewMessage();
    const [above, covered] = rows();
    mockRect(above, rect(80, 20, 360, 36));
    mockRect(covered, rect(240, 20, 360, 36));
    covered.focus();

    mail.syncCoveredFocus();

    expect(document.activeElement).toBe(above);
    expect(covered.getAttribute('tabindex')).toBe('-1');
  });

  it('restores a row once it is no longer fully underneath the panel', async () => {
    await openNewMessage();
    const covered = rows()[1];
    mockRect(covered, rect(240, 20, 360, 36));
    mail.syncCoveredFocus();
    expect(covered.getAttribute('tabindex')).toBe('-1');

    mockRect(covered, rect(80, 20, 360, 36));
    mail.syncCoveredFocus();

    expect(covered.hasAttribute('tabindex')).toBe(false);
    expect(covered.hasAttribute('data-focus-covered')).toBe(false);
  });

  it('does not leave new rows out of the tab order after the overlay closes', async () => {
    await openNewMessage();
    mockRect(rows()[1], rect(240, 20, 360, 36));
    mail.syncCoveredFocus();

    mail.state.composingNew = false;
    mail.renderShell();
    await nextFrame();

    expect(document.getElementById('composer').hidden).toBe(true);
    for (const row of rows()) {
      expect(row.getAttribute('tabindex')).not.toBe('-1');
    }
  });

  it('uses the same tab-order rule for a sticky reply composer', async () => {
    clickThread('thread-quote');
    mail.state.replying = 'reply';
    mail.state.composingNew = false;
    mail.renderShell();
    await nextFrame();

    const composer = document.getElementById('composer');
    expect(composer.classList.contains('is-inline')).toBe(true);
    expect(composer.classList.contains('is-new')).toBe(false);
    expect(composer.hidden).toBe(false);
    mockRect(composer, panel);

    const [visible, covered] = [...document.querySelectorAll('#readingPane .email__action')];
    expect(visible).toBeTruthy();
    expect(covered).toBeTruthy();
    expect(composer.contains(visible)).toBe(false);
    mockRect(visible, rect(80, 20, 32, 32));
    mockRect(covered, rect(240, 60, 32, 32));

    mail.syncCoveredFocus();

    expect(covered.getAttribute('tabindex')).toBe('-1');
    expect(visible.hasAttribute('tabindex')).toBe(false);
    expect(document.getElementById('readingPane').contains(composer)).toBe(true);
  });
});

describe('S3 narrow shell reflow', () => {
  function shell() {
    return {
      app: document.getElementById('mailApp'),
      rail: document.getElementById('threadRail'),
      assistant: document.getElementById('assistantPanel'),
      main: document.getElementById('mailMain'),
      list: document.getElementById('mailList'),
      pane: document.getElementById('readingPane'),
      folders: document.getElementById('railDrawerBtn'),
      assistantBtn: document.getElementById('assistantDrawerBtn'),
    };
  }

  it('drawers the rail and keeps the list and reading pane in the main column at 320px', () => {
    setViewport(320, 800);
    mail.applyNarrowShell();
    const ui = shell();

    expect(ui.app.classList.contains('is-narrow')).toBe(true);
    expect(ui.rail.hidden).toBe(true);
    expect(ui.assistant.hidden).toBe(true);
    expect(ui.folders.hidden).toBe(false);
    expect(ui.folders.getAttribute('aria-expanded')).toBe('false');
    expect(ui.assistantBtn.hidden).toBe(true);
    expect(ui.main.contains(ui.list)).toBe(true);
    expect(ui.main.contains(ui.pane)).toBe(true);
    expect(ui.rail.contains(ui.list)).toBe(false);
    expect(ui.assistant.contains(ui.list)).toBe(false);
    expect(ui.list.hidden).toBe(false);
    expect(ui.pane.hidden).toBe(true);

    ui.folders.click();
    expect(ui.rail.hidden).toBe(false);
    expect(ui.rail.classList.contains('is-drawer-open')).toBe(true);
    expect(ui.folders.getAttribute('aria-expanded')).toBe('true');
    expect(ui.main.inert).toBe(true);

    document.querySelector('#mailboxList [data-mailbox="sent"]').click();
    expect(ui.rail.hidden).toBe(true);
    expect(ui.folders.getAttribute('aria-expanded')).toBe('false');
    expect(mail.state.view).toBe('list');
    expect(ui.main.contains(ui.list)).toBe(true);
    expect(ui.main.inert).toBe(false);
  });

  it('opens the assistant drawer when the assistant is enabled, and Escape closes it', () => {
    mail.state.config.assistant.enabled = true;
    setViewport(320, 800);
    mail.applyNarrowShell();
    const ui = shell();

    expect(ui.assistantBtn.hidden).toBe(false);
    ui.assistantBtn.click();

    expect(ui.assistant.hidden).toBe(false);
    expect(ui.assistant.classList.contains('is-drawer-open')).toBe(true);
    expect(ui.assistantBtn.getAttribute('aria-expanded')).toBe('true');
    expect(ui.rail.hidden).toBe(true);
    expect(ui.main.contains(ui.list)).toBe(true);
    expect(ui.main.contains(ui.pane)).toBe(true);

    const escape = keydown(document.getElementById('assistantDrawerCloseBtn'), 'Escape');
    expect(escape.defaultPrevented).toBe(true);
    expect(ui.assistant.hidden).toBe(true);
    expect(ui.assistantBtn.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the list and the reading pane in one column while a thread is open', () => {
    setViewport(320, 800);
    mail.applyNarrowShell();
    clickThread('thread-quote');
    const ui = shell();

    expect(ui.main.contains(ui.list)).toBe(true);
    expect(ui.main.contains(ui.pane)).toBe(true);
    expect(ui.list.hidden).toBe(true);
    expect(ui.pane.hidden).toBe(false);
    expect(ui.rail.contains(ui.pane)).toBe(false);
    expect(ui.assistant.contains(ui.pane)).toBe(false);
  });

  it('leaves the desktop three-column shell in place at 1280px', () => {
    setViewport(320, 800);
    mail.applyNarrowShell();
    document.getElementById('railDrawerBtn').click();

    setViewport(1280, 900);
    mail.applyNarrowShell();
    const ui = shell();

    expect(ui.app.classList.contains('is-narrow')).toBe(false);
    expect(ui.rail.hidden).toBe(false);
    expect(ui.rail.classList.contains('is-drawer-open')).toBe(false);
    expect(ui.assistant.hidden).toBe(false);
    expect(ui.folders.hidden).toBe(true);
    expect(ui.assistantBtn.hidden).toBe(true);
    expect(ui.main.inert).toBe(false);
    expect(ui.main.contains(ui.list)).toBe(true);
    expect(ui.main.contains(ui.pane)).toBe(true);
  });
});

describe('Collapsible mailbox rail (desktop)', () => {
  const collapseBtn = () => document.getElementById('railCollapseBtn');
  const showBtn = () => document.getElementById('railDrawerBtn');
  const rail = () => document.getElementById('threadRail');
  const app = () => document.getElementById('mailApp');

  beforeEach(() => {
    sessionStorage.clear();
    mail.state.railCollapsed = false;
    mail.applyNarrowShell();
  });

  afterEach(() => {
    sessionStorage.clear();
    mail.state.railCollapsed = false;
    mail.applyNarrowShell();
  });

  it('hides the rail and moves focus to the toolbar button that brings it back', () => {
    expect(rail().hidden).toBe(false);
    expect(showBtn().hidden).toBe(true);
    expect(collapseBtn().hidden).toBe(false);
    expect(computeAccessibleName(collapseBtn())).toBe('Hide folders');

    collapseBtn().click();

    expect(app().classList.contains('is-rail-collapsed')).toBe(true);
    expect(rail().hidden).toBe(true);
    expect(getComputedStyle(rail()).display).toBe('none');
    expect(showBtn().hidden).toBe(false);
    expect(getComputedStyle(showBtn()).display).toBe('inline-flex');
    expect(computeAccessibleName(showBtn())).toBe('Show folders');
    expect(showBtn().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(showBtn());
    expect(sessionStorage.getItem('cosmoMail.railCollapsed')).toBe('1');

    showBtn().click();

    expect(app().classList.contains('is-rail-collapsed')).toBe(false);
    expect(rail().hidden).toBe(false);
    expect(showBtn().hidden).toBe(true);
    expect(document.activeElement).toBe(collapseBtn());
    expect(sessionStorage.getItem('cosmoMail.railCollapsed')).toBe('0');
  });

  it('uses the drawer below 960px and restores the collapsed rail on desktop', () => {
    collapseBtn().click();

    setViewport(320, 800);
    mail.applyNarrowShell();
    expect(app().classList.contains('is-rail-collapsed')).toBe(false);
    expect(collapseBtn().hidden).toBe(true);
    expect(computeAccessibleName(showBtn())).toBe('Folders');
    showBtn().click();
    expect(rail().classList.contains('is-drawer-open')).toBe(true);
    expect(mail.state.railCollapsed).toBe(true);
    document.getElementById('railDrawerCloseBtn').click();

    setViewport(1280, 800);
    mail.applyNarrowShell();
    expect(app().classList.contains('is-rail-collapsed')).toBe(true);
    expect(rail().hidden).toBe(true);
    expect(showBtn().hidden).toBe(false);
  });

  it('moves focus to the toolbar button when widening hides a focused rail', () => {
    collapseBtn().click();
    setViewport(320, 800);
    mail.applyNarrowShell();
    showBtn().click();
    const sent = document.querySelector('#mailboxList [data-mailbox="sent"]');
    sent.focus();
    expect(document.activeElement).toBe(sent);

    setViewport(1280, 800);
    mail.applyNarrowShell();

    expect(rail().hidden).toBe(true);
    expect(document.activeElement).toBe(showBtn());
  });

  it('keeps focus outside the rail when widening hides it', () => {
    collapseBtn().click();
    setViewport(320, 800);
    mail.applyNarrowShell();
    const compose = document.getElementById('toolbarComposeBtn');
    compose.focus();

    setViewport(1280, 800);
    mail.applyNarrowShell();

    expect(rail().hidden).toBe(true);
    expect(document.activeElement).toBe(compose);
  });

  it('starts from the scenario setting unless the learner chose in this tab', () => {
    mail.state.config.ui = { railCollapsed: true };
    expect(mail.readRailCollapsed()).toBe(true);
    sessionStorage.setItem('cosmoMail.railCollapsed', '0');
    expect(mail.readRailCollapsed()).toBe(false);
    sessionStorage.clear();
    mail.state.config.ui = {};
    expect(mail.readRailCollapsed()).toBe(false);
  });
});

describe('S2 toast auto-dismiss', () => {
  const DISMISS_MS = 8000;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    document.getElementById('mailToasts')?.replaceChildren();
  });

  function showInboundToast() {
    const thread = mail.state.session.threads.find((item) => item.id === 'thread-quote');
    mail.showMailToast(thread, thread.emails[0]);
    const toast = document.querySelector('#mailToasts .mail-toast:last-child');
    expect(toast).toBeTruthy();
    return toast;
  }

  function pointer(el, type) {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true }));
  }

  function inboxRow() {
    return document.querySelector('.mail-row[data-thread-id="thread-quote"]');
  }

  it('dismisses the toast after eight seconds and keeps the inbox row', () => {
    const toast = showInboundToast();
    expect(inboxRow()).toBeTruthy();

    vi.advanceTimersByTime(DISMISS_MS - 1);
    expect(toast.isConnected).toBe(true);
    vi.advanceTimersByTime(1);

    expect(toast.isConnected).toBe(false);
    expect(document.querySelector('#mailToasts .mail-toast')).toBeNull();
    expect(inboxRow()).toBeTruthy();
  });

  it('preserves elapsed time across hover pause and resume', () => {
    const toast = showInboundToast();
    vi.advanceTimersByTime(3000);
    pointer(toast, 'pointerenter');
    vi.advanceTimersByTime(20000);
    expect(toast.isConnected).toBe(true);

    pointer(toast, 'pointerleave');
    vi.advanceTimersByTime(4999);
    expect(toast.isConnected).toBe(true);
    vi.advanceTimersByTime(1);
    expect(toast.isConnected).toBe(false);
    expect(inboxRow()).toBeTruthy();
  });

  it('does not resume the timer while focus moves between controls inside the toast', () => {
    const toast = showInboundToast();
    const open = toast.querySelector('.mail-toast__open');
    const close = toast.querySelector('.mail-toast__close');
    vi.advanceTimersByTime(2000);
    open.focus();
    vi.advanceTimersByTime(10000);
    expect(toast.isConnected).toBe(true);
    expect(document.activeElement).toBe(open);

    close.focus();
    expect(document.activeElement).toBe(close);
    expect(toast.contains(document.activeElement)).toBe(true);
    vi.advanceTimersByTime(10000);
    expect(toast.isConnected).toBe(true);
  });

  it('resumes the timer only after focus leaves the toast', () => {
    const toast = showInboundToast();
    const open = toast.querySelector('.mail-toast__open');
    const close = toast.querySelector('.mail-toast__close');
    vi.advanceTimersByTime(2500);
    open.focus();
    close.focus();
    pointer(toast, 'pointerenter');
    pointer(toast, 'pointerleave');
    vi.advanceTimersByTime(20000);
    expect(toast.isConnected).toBe(true);
    expect(toast.contains(document.activeElement)).toBe(true);

    document.getElementById('composeBtn').focus();
    expect(toast.contains(document.activeElement)).toBe(false);
    vi.advanceTimersByTime(5499);
    expect(toast.isConnected).toBe(true);
    vi.advanceTimersByTime(1);
    expect(toast.isConnected).toBe(false);
  });

  it('dismisses a paused toast without a stale timer removing the next one', () => {
    const first = showInboundToast();
    vi.advanceTimersByTime(1000);
    pointer(first, 'pointerenter');
    first.querySelector('.mail-toast__close').click();
    expect(first.isConnected).toBe(false);
    expect(inboxRow()).toBeTruthy();

    const second = showInboundToast();
    vi.advanceTimersByTime(DISMISS_MS - 1);
    expect(second.isConnected).toBe(true);
    vi.advanceTimersByTime(1);
    expect(second.isConnected).toBe(false);
    expect(inboxRow()).toBeTruthy();
  });

  it('opens the thread from a paused toast and leaves later toasts on their own timer', () => {
    const toast = showInboundToast();
    const open = toast.querySelector('.mail-toast__open');
    open.focus();
    vi.advanceTimersByTime(3000);
    open.click();

    expect(toast.isConnected).toBe(false);
    expect(mail.state.view).toBe('thread');
    expect(mail.state.activeThreadId).toBe('thread-quote');
    expect(mail.state.session.threads.some((item) => item.id === 'thread-quote')).toBe(true);

    const later = showInboundToast();
    vi.advanceTimersByTime(DISMISS_MS - 1);
    expect(later.isConnected).toBe(true);
    vi.advanceTimersByTime(20000);
    expect(later.isConnected).toBe(false);
  });
});

describe('S4 skip to mail', () => {
  function sequentialFocusable() {
    return [...document.body.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
      .filter((el) => {
        if (el.closest('[hidden]')) return false;
        if (el.disabled) return false;
        if (el.matches('input[type="hidden"]')) return false;
        const tab = el.getAttribute('tabindex');
        if (tab !== null && Number(tab) < 0) return false;
        return true;
      });
  }

  it('is the first focusable element and targets #mailMain', () => {
    const skip = document.getElementById('skipToMail');
    const main = document.getElementById('mailMain');
    const focusable = sequentialFocusable();

    expect(skip).toBeTruthy();
    expect(skip.textContent.trim()).toBe('Skip to mail');
    expect(skip.getAttribute('href')).toBe('#mailMain');
    expect(focusable[0]).toBe(skip);
    expect(focusable.includes(main)).toBe(false);
  });

  it('moves focus to #mailMain when activated', () => {
    const skip = document.getElementById('skipToMail');
    const main = document.getElementById('mailMain');
    skip.focus();
    expect(document.activeElement).toBe(skip);

    skip.click();

    expect(document.activeElement).toBe(main);
    expect(main.getAttribute('tabindex')).toBe('-1');
  });

  it('keeps #mailMain out of the sequential tab order', () => {
    const main = document.getElementById('mailMain');
    const focusable = sequentialFocusable();

    expect(main.getAttribute('tabindex')).toBe('-1');
    expect(main.tabIndex).toBe(-1);
    expect(focusable.includes(main)).toBe(false);
    expect(focusable[0].getAttribute('href')).toBe('#mailMain');
    expect(focusable[1]).not.toBe(main);
  });
});

describe('M4 document language', () => {
  const en = JSON.parse(readFileSync(join(root, 'i18n/en.json'), 'utf8'));
  const spanish = {
    languageNames: ['es', 'spanish', 'español'],
    strings: { Mail: 'Correo' },
  };

  it('follows the resolved scenario language, including a non-English catalog', () => {
    document.documentElement.lang = 'fr';
    mail.state.config.documentLanguage = resolveDocumentLanguage('English', [en]);
    mail.applyScenarioChrome();
    expect(document.documentElement.lang).toBe('en');

    mail.state.config.documentLanguage = resolveDocumentLanguage('Spanish', [en, spanish]);
    mail.applyScenarioChrome();
    expect(document.documentElement.lang).toBe('es');
  });

  it('accepts a catalog tag that uses a BCP 47 singleton subtag', () => {
    const extension = {
      languageNames: ['es-u-ca-gregory', 'spanish'],
      strings: { Mail: 'Correo' },
    };
    const privateUse = {
      languageNames: ['es-x-custom', 'spanish'],
      strings: {},
    };
    const malformed = {
      languageNames: ['es-u', 'es-u-c', 'english', 'spanish'],
      strings: {},
    };

    document.documentElement.lang = 'en';
    const tag = resolveDocumentLanguage('Spanish', [en, extension]);
    expect(tag).toBe('es-u-ca-gregory');
    mail.state.config.documentLanguage = tag;
    mail.applyScenarioChrome();
    expect(document.documentElement.lang).toBe('es-u-ca-gregory');

    expect(resolveDocumentLanguage('Spanish', [privateUse])).toBe('es-x-custom');
    expect(resolveDocumentLanguage('Spanish', [malformed])).toBe('');
  });

  it('does not clear lang when the catalog does not identify a language', () => {
    document.documentElement.lang = 'en';
    const unnamed = { languageNames: ['spanish'], strings: { Mail: 'Correo' } };
    expect(resolveDocumentLanguage('Spanish', [unnamed])).toBe('');
    expect(resolveDocumentLanguage('Spanish', [])).toBe('');
    expect(resolveDocumentLanguage('', [en])).toBe('');

    mail.state.config.documentLanguage = resolveDocumentLanguage('Spanish', [unnamed]);
    mail.applyScenarioChrome();
    expect(document.documentElement.lang).toBe('en');

    mail.state.config.documentLanguage = 'spanish';
    mail.applyScenarioChrome();
    expect(document.documentElement.lang).toBe('en');

    delete mail.state.config.documentLanguage;
    mail.applyScenarioChrome();
    expect(document.documentElement.lang).toBe('en');
  });
});

describe('M6 composer status', () => {
  const sent = 'Mensaje enviado';
  const failed = 'No se pudo enviar';
  const rejected = 'Tipo de archivo no permitido';

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function composerStatusEl() {
    return document.getElementById('composerStatus');
  }

  function useStatusStrings() {
    mail.state.config.strings = {
      ...strings,
      'Message sent': sent,
      'Send failed': failed,
      'File type not allowed': rejected,
      'Sending…': 'Enviando…',
    };
  }

  function expectComposerAnnouncement(text) {
    const status = composerStatusEl();
    const pane = document.getElementById('readingPane');
    const log = document.getElementById('assistantMessages');
    expect(status).toBeTruthy();
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toBe(text);
    expect(pane.contains(status)).toBe(false);
    expect(log.contains(status)).toBe(false);
    expect(pane.hasAttribute('aria-live')).toBe(false);
    expect(status).not.toBe(statusEl());
    expect(statusEl().textContent).toBe(`${strings.Opened}: Vendor quote`);
  }

  async function openQuote() {
    clickThread('thread-quote');
    await nextFrame();
    expect(statusEl().textContent).toBe(`${strings.Opened}: Vendor quote`);
  }

  async function prepareSend() {
    await openQuote();
    useStatusStrings();
    mail.state.session.sessionId = 'session-1';
    mail.state.recipients.to = [DANA];
    document.getElementById('composeSubject').value = 'Quote reply';
    document.getElementById('sendBtn').disabled = false;
  }

  it('announces a successful send outside the reading pane and the assistant log', async () => {
    await prepareSend();
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('/api/email/send')) {
        return {
          ok: true,
          json: async () => ({
            email: { id: 'email-sent' },
            thread: mail.state.session.threads[0],
            responders: [],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    }));

    await mail.sendEmail();
    await nextFrame();

    expectComposerAnnouncement(sent);
  });

  it('announces a failed send and keeps the opened thread announcement', async () => {
    await prepareSend();
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 500,
      json: async () => ({}),
    })));

    await mail.sendEmail();
    await nextFrame();

    expectComposerAnnouncement(failed);
    expect(document.getElementById('sendBtn').textContent).toBe(strings.Send);
  });

  it('announces a rejected attachment without replacing the opened thread status', async () => {
    await openQuote();
    useStatusStrings();
    mail.state.config.attachments = { enabled: true, allowedTypes: ['.pdf'] };
    mail.state.assistant.chat = {};

    await mail.handleComposerFiles([new File(['notes'], 'notes.exe', { type: 'application/octet-stream' })]);
    await nextFrame();

    expectComposerAnnouncement(rejected);
  });
});

describe('M13 failed upload', () => {
  const failed = 'Fallo al subir';
  const rejected = 'Tipo de archivo no permitido';

  function expectComposerAnnouncement(text) {
    const status = document.getElementById('composerStatus');
    const pane = document.getElementById('readingPane');
    const log = document.getElementById('assistantMessages');
    expect(status.textContent).toBe(text);
    expect(pane.contains(status)).toBe(false);
    expect(log.contains(status)).toBe(false);
    expect(pane.hasAttribute('aria-live')).toBe(false);
    expect(status).not.toBe(statusEl());
    expect(statusEl().textContent).toBe(`${strings.Opened}: Vendor quote`);
  }

  async function openQuote() {
    clickThread('thread-quote');
    await nextFrame();
    expect(statusEl().textContent).toBe(`${strings.Opened}: Vendor quote`);
  }

  it('announces a rejected upload on #composerStatus and marks the chip failed', async () => {
    await openQuote();
    mail.state.config.strings = {
      ...strings,
      'Upload failed': failed,
      'File type not allowed': rejected,
    };
    mail.state.config.attachments = { enabled: true, allowedTypes: ['.pdf'] };
    mail.state.assistant.chat = {
      uploadFiles: vi.fn(async () => {
        throw new Error('upload rejected');
      }),
    };

    const file = new File(['notes'], 'notes.pdf', { type: 'application/pdf' });
    await mail.handleComposerFiles([file]);
    await nextFrame();

    const chip = document.querySelector('.composer__attachment');
    expect(chip).toBeTruthy();
    expect(chip.textContent).toContain('notes.pdf');
    expect(chip.textContent).toContain('(failed)');
    expectComposerAnnouncement(failed);
    expect(mail.state.assistant.chat.uploadFiles).toHaveBeenCalledTimes(1);
  });

  it('still announces a disallowed type only on #composerStatus', async () => {
    await openQuote();
    mail.state.config.strings = {
      ...strings,
      'Upload failed': failed,
      'File type not allowed': rejected,
    };
    mail.state.config.attachments = { enabled: true, allowedTypes: ['.pdf'] };
    mail.state.assistant.chat = {
      uploadFiles: vi.fn(async () => {
        throw new Error('should not upload');
      }),
    };

    await mail.handleComposerFiles([new File(['notes'], 'notes.exe', { type: 'application/octet-stream' })]);
    await nextFrame();

    expect(mail.state.attachments).toEqual([]);
    expect(document.querySelector('.composer__attachment')).toBeNull();
    expect(mail.state.assistant.chat.uploadFiles).not.toHaveBeenCalled();
    expectComposerAnnouncement(rejected);
  });

  it('keeps the type warning when a mixed selection also fails to upload', async () => {
    await openQuote();
    mail.state.config.strings = {
      ...strings,
      'Upload failed': failed,
      'File type not allowed': rejected,
    };
    mail.state.config.attachments = { enabled: true, allowedTypes: ['.pdf'] };
    mail.state.assistant.chat = {
      uploadFiles: vi.fn(async () => {
        throw new Error('upload rejected');
      }),
    };

    await mail.handleComposerFiles([
      new File(['notes'], 'notes.exe', { type: 'application/octet-stream' }),
      new File(['notes'], 'notes.pdf', { type: 'application/pdf' }),
    ]);
    await nextFrame();

    const chip = document.querySelector('.composer__attachment');
    expect(chip.textContent).toContain('notes.pdf');
    expect(chip.textContent).toContain('(failed)');
    expect(mail.state.assistant.chat.uploadFiles).toHaveBeenCalledTimes(1);
    expectComposerAnnouncement(`${rejected}. ${failed}`);
  });

  it('still announces only the type warning when the allowed file uploads', async () => {
    await openQuote();
    mail.state.config.strings = {
      ...strings,
      'Upload failed': failed,
      'File type not allowed': rejected,
    };
    mail.state.config.attachments = { enabled: true, allowedTypes: ['.pdf'] };
    mail.state.assistant.chat = {
      uploadFiles: vi.fn(async (files) => files.map((file) => ({ name: file.name }))),
    };

    await mail.handleComposerFiles([
      new File(['notes'], 'notes.exe', { type: 'application/octet-stream' }),
      new File(['notes'], 'notes.pdf', { type: 'application/pdf' }),
    ]);
    await nextFrame();

    const chip = document.querySelector('.composer__attachment');
    expect(chip.textContent).toContain('notes.pdf');
    expect(chip.textContent).not.toContain('(failed)');
    expectComposerAnnouncement(rejected);
  });
});

describe('Attachment thumbnails', () => {
  const { createObjectURL, revokeObjectURL } = URL;
  afterEach(() => {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  });

  it('shows a local preview for an image in the composer and revokes it on remove', async () => {
    clickThread('thread-quote');
    await nextFrame();
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
    mail.state.config.attachments = { enabled: true, allowedTypes: ['.png', '.pdf'] };
    mail.state.assistant.chat = { uploadFiles: vi.fn(async (files) => files.map((file) => ({ name: file.name }))) };

    await mail.handleComposerFiles([
      new File(['png'], 'photo.png', { type: 'image/png' }),
      new File(['%PDF'], 'brief.pdf', { type: 'application/pdf' }),
    ]);

    const [imageChip, pdfChip] = document.querySelectorAll('.composer__attachment');
    const thumb = imageChip.querySelector('img.attachment-thumb');
    expect(thumb.getAttribute('src')).toBe('blob:photo');
    expect(thumb.alt).toBe('');
    expect(pdfChip.querySelector('img')).toBeNull();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

    imageChip.querySelector('.composer__attachment-remove').click();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo');
  });

  it('releases preview URLs when the composer is cleared', async () => {
    clickThread('thread-quote');
    await nextFrame();
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
    mail.state.config.attachments = { enabled: true, allowedTypes: ['.png'] };
    mail.state.assistant.chat = { uploadFiles: vi.fn(async (files) => files.map((file) => ({ name: file.name }))) };

    await mail.handleComposerFiles([new File(['png'], 'photo.png', { type: 'image/png' })]);
    mail.startCompose({ blank: true });

    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo');
  });

  it('shows a sent image thumbnail and falls back to the name when the URL fails', () => {
    const list = mail.renderAttachmentList([
      { name: 'photo.png', type: 'image/png', ref: { url: 'https://files.test/photo.png' } },
    ]);
    const chip = list.querySelector('.email__attachment--preview');
    expect(computeAccessibleName(chip)).toBe(`${strings['Preview attachment']}: photo.png`);
    const thumb = chip.querySelector('img.attachment-thumb');
    expect(thumb.getAttribute('src')).toBe('https://files.test/photo.png');

    thumb.dispatchEvent(new Event('error'));
    expect(list.querySelector('img')).toBeNull();
    expect(list.querySelector('button')).toBeNull();
    expect(list.querySelector('.email__attachment').textContent).toBe('photo.png');
  });
});

describe('Assistant chat attachments', () => {
  const pdf = () => new File(['%PDF'], 'brief.pdf', { type: 'application/pdf' });
  const docx = () => new File(['doc'], 'notes.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const ref = { id: 'file-1', mediaType: 'application/pdf', url: 'https://files.test/brief.pdf', filename: 'brief.pdf' };

  beforeEach(() => {
    mail.state.config.attachments = { enabled: true, allowedTypes: ['.pdf', '.docx'] };
    mail.state.assistant.attachments = [];
    mail.state.assistant.persisted = [];
    mail.state.assistant.chat = {
      status: 'idle',
      messages: [],
      uploadFiles: vi.fn(async (files) => files.map(() => ref)),
      send: vi.fn(async () => {}),
    };
    document.getElementById('assistantAttachments').innerHTML = '';
    document.getElementById('assistantAttachStatus').textContent = '';
  });

  afterEach(() => {
    mail.state.assistant.chat = null;
    mail.state.assistant.attachments = [];
  });

  it('uploads only types Cosmo can read and announces the rejected one', async () => {
    await mail.handleAssistantFiles([pdf(), docx()]);
    await nextFrame();

    expect(mail.state.assistant.chat.uploadFiles).toHaveBeenCalledTimes(1);
    expect(mail.state.assistant.chat.uploadFiles.mock.calls[0][0].map((f) => f.name)).toEqual(['brief.pdf']);
    const chips = document.querySelectorAll('#assistantAttachments .assistant__attachment');
    expect([...chips].map((c) => c.textContent)).toEqual(['brief.pdf']);
    expect(document.getElementById('assistantAttachStatus').textContent).toBe('File type not allowed');
  });

  it('sends uploaded files with the message and clears the chips', async () => {
    await mail.handleAssistantFiles([pdf()]);
    const input = document.getElementById('assistantInput');
    input.disabled = false;
    input.value = 'What is the deadline in this brief?';

    await mail.sendAssistant();

    const [trigger, vars, options] = mail.state.assistant.chat.send.mock.calls[0];
    expect(trigger).toBe('assistant-message');
    expect(vars.USER_MESSAGE).toBe('What is the deadline in this brief?');
    expect(vars.FILES).toEqual([ref]);
    expect(options.userMessage).toEqual({ content: 'What is the deadline in this brief?', files: [ref] });
    expect(mail.state.assistant.attachments).toEqual([]);
    expect(document.getElementById('assistantAttachments').hidden).toBe(true);
  });

  it('keeps the attachments for a retry when send rejects', async () => {
    await mail.handleAssistantFiles([pdf()]);
    mail.state.assistant.chat.send = vi.fn(async () => { throw new Error('offline'); });
    const input = document.getElementById('assistantInput');
    input.disabled = false;
    input.value = 'Read this';

    await mail.sendAssistant();

    expect(mail.state.assistant.attachments.map((item) => item.ref)).toEqual([ref]);
    const chips = document.querySelectorAll('#assistantAttachments .assistant__attachment');
    expect([...chips].map((c) => c.textContent)).toEqual(['brief.pdf']);
  });

  it('omits FILES when nothing is attached', async () => {
    const input = document.getElementById('assistantInput');
    input.disabled = false;
    input.value = 'Summarize this thread';

    await mail.sendAssistant();

    const [, vars, options] = mail.state.assistant.chat.send.mock.calls[0];
    expect(vars).not.toHaveProperty('FILES');
    expect(options.userMessage).toEqual({ content: 'Summarize this thread' });
  });

  it('holds Send while a file is still uploading', async () => {
    let finish;
    mail.state.assistant.chat.uploadFiles = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    const input = document.getElementById('assistantInput');
    input.disabled = false;
    input.value = 'Read this';

    const pending = mail.handleAssistantFiles([pdf()]);
    expect(document.getElementById('assistantSendBtn').disabled).toBe(true);
    await mail.sendAssistant();
    expect(mail.state.assistant.chat.send).not.toHaveBeenCalled();

    finish([ref]);
    await pending;
    expect(document.getElementById('assistantSendBtn').disabled).toBe(false);
  });

  it('shows attached file names on live and saved user messages', () => {
    mail.state.assistant.persisted = [
      { role: 'user', content: 'Earlier question', files: [{ name: 'old.pdf', type: 'application/pdf' }] },
      { role: 'assistant', content: 'Earlier answer' },
    ];
    mail.renderAssistant([
      {
        id: 'u1',
        role: 'user',
        parts: [
          { type: 'text', text: 'Use this brief' },
          { type: 'file', id: 'file-1', mediaType: 'application/pdf', url: ref.url, filename: 'brief.pdf' },
        ],
      },
    ]);

    const rows = document.querySelectorAll('#assistantMessages .assistant__row--user');
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('.assistant__msg-files').textContent).toBe('old.pdf');
    expect(rows[1].querySelector('.assistant__msg-files').textContent).toBe('brief.pdf');
    expect(rows[1].querySelector('.assistant__msg--user').textContent).toBe('Use this brief');
  });
});

describe('M9 recipient remove target', () => {
  it('shows a remove control of at least 24 by 24 without hover', () => {
    showComposer();
    mail.state.recipients.to = [DANA];
    mail.renderRecipientPickers();

    const remove = document.querySelector('#composeToChips .recipient-picker__remove');
    const style = getComputedStyle(remove);
    expect(remove.matches(':hover')).toBe(false);
    expect(Number.parseFloat(style.opacity)).toBeGreaterThan(0);
    expect(Number.parseFloat(style.width)).toBeGreaterThanOrEqual(24);
    expect(Number.parseFloat(style.height)).toBeGreaterThanOrEqual(24);
    expect(computeAccessibleName(remove)).toBe(`${strings.Remove} Dana Reyes`);
  });
});

describe('M2 reduced motion', () => {
  let realMatchMedia;

  beforeEach(() => {
    realMatchMedia = window.matchMedia.bind(window);
    riveOptions.length = 0;
    mail.resetThinkingIndicator();
  });

  afterEach(() => {
    window.matchMedia = realMatchMedia;
    mail.resetThinkingIndicator();
    vi.restoreAllMocks();
  });

  function preferReducedMotion(reduce) {
    window.matchMedia = (query) => {
      const media = String(query);
      if (media.includes('prefers-reduced-motion')) {
        return {
          matches: reduce,
          media,
          onchange: null,
          addEventListener() {},
          removeEventListener() {},
          addListener() {},
          removeListener() {},
          dispatchEvent() { return false; },
        };
      }
      return realMatchMedia(media);
    };
  }

  async function scrollBehaviors(run) {
    const seen = [];
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation((options) => {
      seen.push(options);
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return seen.filter((options) => options && Object.hasOwn(options, 'behavior'));
  }

  async function appScrolls() {
    mail.selectThread('thread-quote');
    await nextFrame();
    const reply = await scrollBehaviors(() => {
      mail.startReply('reply');
    });
    const arrive = await scrollBehaviors(async () => {
      mail.scrollToEmail('email-quote');
      await nextFrame();
    });
    mail.state.view = 'list';
    mail.state.replying = null;
    mail.state.composingNew = false;
    mail.state.activeThreadId = null;
    const inserted = await scrollBehaviors(() => mail.insertProposedDraft({
      to: [DANA],
      cc: [],
      subject: 'Quote',
      body: 'Please send the revised quote.',
    }));
    return [...reply, ...arrive, ...inserted];
  }

  it('uses instant scroll and does not autoplay thinking when motion is reduced', async () => {
    preferReducedMotion(true);
    const scrolls = await appScrolls();
    expect(scrolls.length).toBeGreaterThan(0);
    expect(scrolls.every((options) => options.behavior === 'auto')).toBe(true);

    mail.resetThinkingIndicator();
    riveOptions.length = 0;
    mail.thinkingIndicator();
    expect(riveOptions.at(-1)?.autoplay).toBe(false);
  });

  it('keeps smooth scroll and thinking autoplay without reduced motion', async () => {
    preferReducedMotion(false);
    const scrolls = await appScrolls();
    expect(scrolls.length).toBeGreaterThan(0);
    expect(scrolls.every((options) => options.behavior === 'smooth')).toBe(true);

    mail.resetThinkingIndicator();
    riveOptions.length = 0;
    mail.thinkingIndicator();
    expect(riveOptions.at(-1)?.autoplay).toBe(true);
  });
});

function tokenColor(name) {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

function contrastAfterOpacity(style, behind) {
  const opacity = Number.parseFloat(style.opacity);
  const text = parseColor(style.color);
  const fill = parseColor(style.backgroundColor);
  text.alpha = (text.alpha ?? 1) * opacity;
  fill.alpha = (fill.alpha ?? 1) * opacity;
  return contrastRatio(over(text, behind), over(fill, behind));
}

describe('M7 disabled primary button', () => {
  it('keeps a disabled Send button visible without fading the enabled colors', () => {
    const send = document.getElementById('sendBtn');
    send.disabled = true;
    expect(send.disabled).toBe(true);
    expect(send.classList.contains('button-primary')).toBe(true);

    const enabled = document.createElement('button');
    enabled.type = 'button';
    enabled.className = 'button button-primary';
    enabled.textContent = strings.Send;
    send.parentElement.appendChild(enabled);

    const enabledStyle = getComputedStyle(enabled);
    const disabledStyle = getComputedStyle(send);
    const surface = tokenColor('--Colors-Surface-Container-Base');
    const ratio = contrastAfterOpacity(disabledStyle, surface);
    const enabledOpacity = enabledStyle.opacity === '' ? 1 : Number.parseFloat(enabledStyle.opacity);

    expect(disabledStyle.cursor).toBe('not-allowed');
    expect(enabledOpacity).toBe(1);
    expect(enabledStyle.backgroundColor).toBe(tokenColor('--Colors-Buttons-Primary-Default'));
    expect(enabledStyle.color).toBe(tokenColor('--Colors-Buttons-Primary-Default-Text'));
    expect(disabledStyle.backgroundColor).not.toBe(enabledStyle.backgroundColor);
    expect(
      ratio >= 4.5 || Number.parseFloat(disabledStyle.opacity) >= 0.5,
    ).toBe(true);
    expect(ratio).toBeGreaterThanOrEqual(4.5);

    for (const variant of ['button-secondary', 'button-tertiary']) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `button ${variant}`;
      button.disabled = true;
      button.textContent = strings.Cancel;
      send.parentElement.appendChild(button);
      expect(Number.parseFloat(getComputedStyle(button).opacity)).toBeGreaterThanOrEqual(0.5);
      expect(getComputedStyle(button).cursor).toBe('not-allowed');
      button.remove();
    }

    enabled.remove();
  });
});

describe('M11 assistant live regions', () => {
  afterEach(() => {
    mail.state.assistant.persisted = [];
    mail.state.assistant.suggestedReplies = null;
    mail.state.assistant.quickDraft = null;
    mail.state.assistant.triageRanking = null;
    mail.state.assistant.quickActionBusy = false;
    mail.state.assistant.thinkingSince = null;
    mail.state.assistant.thinkingKind = null;
    mail.state.assistant.thoughtMs = {};
    mail.state.assistant.chat = null;
    mail.state.view = 'list';
    mail.state.activeThreadId = null;
    mail.resetThinkingIndicator();
    mail.renderAssistant([]);
    mail.renderQuickResultPanel();
    document.getElementById('assistantQuickResult').hidden = true;
  });

  it('keeps earlier message nodes when a later turn or token arrives', () => {
    mail.state.assistant.persisted = [
      { role: 'user', content: 'Earlier question' },
      { role: 'assistant', content: 'Earlier answer' },
    ];
    mail.renderAssistant([]);
    const log = document.getElementById('assistantMessages');
    const earlier = [...log.querySelectorAll('.assistant__msg')];
    expect(earlier.map((node) => node.textContent)).toEqual([
      'Earlier question',
      expect.stringContaining('Earlier answer'),
    ]);

    mail.renderAssistant([
      { id: 'live-user', role: 'user', content: 'Next question' },
      {
        id: 'live-ai',
        role: 'assistant',
        status: 'streaming',
        parts: [{ type: 'text', text: 'Hel' }],
      },
    ]);
    const during = [...log.querySelectorAll('.assistant__msg')];
    expect(during[0]).toBe(earlier[0]);
    expect(during[1]).toBe(earlier[1]);
    const streaming = during.at(-1);
    expect(streaming.textContent).toContain('Hel');

    mail.renderAssistant([
      { id: 'live-user', role: 'user', content: 'Next question' },
      {
        id: 'live-ai',
        role: 'assistant',
        status: 'streaming',
        parts: [{ type: 'text', text: 'Hello there' }],
      },
    ]);
    const after = [...log.querySelectorAll('.assistant__msg')];
    expect(after[0]).toBe(earlier[0]);
    expect(after[1]).toBe(earlier[1]);
    expect(after.at(-1)).toBe(streaming);
    expect(streaming.textContent).toContain('Hello there');
    expect(document.getElementById('readingPane').hasAttribute('aria-live')).toBe(false);
    expect(statusEl().textContent).toBe('');
    expect(document.getElementById('composerStatus').textContent).toBe('');
  });

  it('localizes the typing indicator label', () => {
    mail.state.config.strings = { ...strings, 'Thinking…': 'Pensando…' };
    mail.renderAssistant([
      { id: 'empty-ai', role: 'assistant', status: 'ready', content: '' },
    ]);
    const typing = document.querySelector('#assistantMessages .assistant__typing');
    expect(typing).toBeTruthy();
    expect(typing.querySelectorAll('.assistant__typing-dot').length).toBe(3);
    expect(typing.getAttribute('aria-label')).toBe('Pensando…');
  });

  it('places the thinking status outside the message log', () => {
    mail.state.assistant.quickActionBusy = true;
    mail.state.assistant.thinkingSince = 10;
    mail.state.assistant.thinkingKind = 'quick';
    mail.updateAssistantThinking();

    const log = document.getElementById('assistantMessages');
    const status = document.querySelector('.assistant__status');
    expect(status).toBeTruthy();
    expect(status.getAttribute('role')).toBe('status');
    expect(log.contains(status)).toBe(false);
    expect(status.previousElementSibling).toBe(log);
    expect(log.getAttribute('aria-busy')).toBe('true');
    expect(document.getElementById('readingPane').contains(status)).toBe(false);
    expect(statusEl().contains(status)).toBe(false);
    expect(document.getElementById('composerStatus').contains(status)).toBe(false);
    expect(status.textContent).toContain(strings['Working…']);
  });

  it('updates suggestion text in the same node and restores cycle focus', () => {
    mail.state.assistant.suggestedReplies = {
      threadId: 'thread-quote',
      replies: ['Alpha reply', 'Beta reply'],
      index: 0,
    };
    mail.selectThread('thread-quote');

    const body = document.querySelector('#assistantSuggestions .assistant__suggestion-body');
    expect(body).toBeTruthy();
    expect(body.getAttribute('aria-live')).toBe('polite');
    expect(body.textContent).toBe('Alpha reply');
    const next = document.querySelector('#assistantSuggestions .assistant__cycle[data-step="1"]');
    next.click();

    expect(document.querySelector('#assistantSuggestions .assistant__suggestion-body')).toBe(body);
    expect(body.textContent).toBe('Beta reply');
    expect(document.activeElement).toBe(next);
    expect(document.getElementById('readingPane').hasAttribute('aria-live')).toBe(false);
    expect(statusEl().textContent).not.toContain('Beta reply');
    expect(document.getElementById('composerStatus').textContent).not.toContain('Beta reply');
  });
});

describe('N2 assistant send shortcut', () => {
  const shortcut = strings['Enter sends. Shift+Enter inserts a newline.'];

  it('describes Enter to send and leaves Shift+Enter as a newline', () => {
    mail.applyScenarioChrome();
    mail.bindAssistantComposer();
    const input = document.getElementById('assistantInput');
    expect(computeAccessibleDescription(input)).toBe(shortcut);
    expect(computeAccessibleName(input)).toBe(strings['Message the AI Assistant']);

    const send = vi.fn(async () => {});
    mail.state.assistant.chat = { status: 'idle', send };
    input.value = 'hello';
    const shifted = keydown(input, 'Enter', { shiftKey: true });
    expect(shifted.defaultPrevented).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(input.value).toBe('hello');

    const enter = keydown(input, 'Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(send).toHaveBeenCalled();
  });
});

describe('N4 in-app mailto control', () => {
  it('opens compose without navigating to a fragment', () => {
    mail.initMailtoCompose();
    const hash = location.hash;
    const thread = mail.state.session.threads.find((item) => item.id === 'thread-quote');
    thread.emails[0].body = 'Write to [Dana Reyes](mailto:dana@acme.test) today.';
    mail.selectThread('thread-quote');

    const control = document.querySelector('.email__body .js-compose-mailto');
    expect(control?.tagName).toBe('BUTTON');
    expect(control.hasAttribute('href')).toBe(false);
    control.click();

    expect(location.hash).toBe(hash);
    expect(mail.state.composingNew).toBe(true);
    expect(mail.state.recipients.to).toContain(DANA);
  });
});

describe('date stamps', () => {
  const iso = '2026-10-12T16:51:00.000Z';
  const earlierThisYear = '2026-01-05T16:51:00.000Z';

  it('formats thread and list dates in the scenario language', () => {
    mail.state.config.documentLanguage = 'es';
    const expected = [
      new Date(iso).toLocaleDateString('es', { year: 'numeric', month: 'short', day: 'numeric' }),
      new Date(iso).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' }),
    ].join(' ');
    expect(mail.formatDate(iso)).toBe(expected);
    expect(mail.formatDate(iso)).not.toMatch(/Oct 12, 2026/);
    const list = mail.formatListDate(earlierThisYear);
    expect(list.toLowerCase()).toMatch(/ene/);
    expect(list).not.toMatch(/Jan/);
  });

  it('falls back to the browser locale when the catalog has no language tag', () => {
    delete mail.state.config.documentLanguage;
    expect(mail.formatDate(iso)).toBe(
      [
        new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
        new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
      ].join(' '),
    );
  });

  it('canonicalizes a valid tag and falls back when Intl rejects it', () => {
    const browser = [
      new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
      new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
    ].join(' ');
    mail.state.config.documentLanguage = 'ES';
    expect(mail.formatDate(iso)).toBe(
      [
        new Date(iso).toLocaleDateString('es', { year: 'numeric', month: 'short', day: 'numeric' }),
        new Date(iso).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' }),
      ].join(' '),
    );

    mail.state.config.documentLanguage = 'zh-min-nan';
    expect(mail.formatDate(iso)).toBe(browser);
  });
});

describe('composer resize', () => {
  function handle() {
    return document.getElementById('composerResize');
  }

  function key(el, keyName, { shiftKey = false } = {}) {
    const event = new KeyboardEvent('keydown', { key: keyName, shiftKey, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event;
  }

  it('exposes a labeled horizontal separator on the compose panel', () => {
    showComposer();
    mail.applyScenarioChrome();
    const resize = handle();
    expect(resize).toBeTruthy();
    expect(resize.getAttribute('role')).toBe('separator');
    expect(resize.getAttribute('aria-orientation')).toBe('horizontal');
    expect(resize.tabIndex).toBe(0);
    expect(computeAccessibleName(resize)).toBe(strings['Resize compose panel']);
    expect(document.getElementById('composer').contains(resize)).toBe(true);
  });

  it('localizes the resize control', () => {
    mail.state.config.strings = {
      ...strings,
      'Resize compose panel': 'Cambiar el tamaño del panel de redacción',
    };
    mail.applyScenarioChrome();
    expect(computeAccessibleName(handle())).toBe('Cambiar el tamaño del panel de redacción');
  });

  it('shrinks and grows the panel from the keyboard and remembers the height', () => {
    showComposer();
    const composer = document.getElementById('composer');
    Object.defineProperty(composer, 'offsetHeight', { configurable: true, value: 360 });

    mail.applyComposerHeight(360);
    expect(composer.classList.contains('is-resized')).toBe(true);
    expect(composer.style.getPropertyValue('--composer-height')).toBe('360px');

    const down = key(handle(), 'ArrowDown');
    expect(down.defaultPrevented).toBe(true);
    expect(mail.state.composerHeight).toBe(344);
    expect(composer.style.getPropertyValue('--composer-height')).toBe('344px');
    expect(sessionStorage.getItem('cosmoMail.composerHeight')).toBe('344');

    key(handle(), 'ArrowUp', { shiftKey: true });
    expect(mail.state.composerHeight).toBe(392);
    expect(handle().getAttribute('aria-valuenow')).toBe('392');
  });

  it('clamps Home and End to the available range', () => {
    showComposer();
    setViewport(1280, 800);
    mail.applyComposerHeight(300);
    key(handle(), 'End');
    expect(mail.state.composerHeight).toBe(160);
    expect(handle().getAttribute('aria-valuemin')).toBe('160');

    key(handle(), 'Home');
    const max = Number(handle().getAttribute('aria-valuemax'));
    expect(mail.state.composerHeight).toBe(max);
    expect(max).toBeGreaterThan(160);
  });

  it('follows a pointer drag on the handle', () => {
    showComposer();
    const composer = document.getElementById('composer');
    Object.defineProperty(composer, 'offsetHeight', { configurable: true, value: 400 });
    mail.applyComposerHeight(400);

    const resize = handle();
    resize.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientY: 420,
    }));
    document.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      clientY: 500,
    }));
    document.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      clientY: 500,
    }));

    expect(mail.state.composerHeight).toBe(320);
    expect(composer.style.getPropertyValue('--composer-height')).toBe('320px');
  });
});

describe('composer send chrome', () => {
  it('localizes Send on the composer button and the assistant send control', () => {
    mail.state.config.strings = {
      ...strings,
      Send: 'Enviar',
      Mailbox: 'Buzón',
      Folders: 'Carpetas',
      Mail: 'Correo',
      Conversation: 'Conversación',
    };
    mail.applyScenarioChrome();
    expect(document.getElementById('sendBtn').textContent).toBe('Enviar');
    const assistantSend = document.getElementById('assistantSendBtn');
    expect(assistantSend.getAttribute('aria-label')).toBe('Enviar');
    expect(assistantSend.title).toBe('Enviar');
    expect(document.getElementById('threadRail').getAttribute('aria-label')).toBe('Buzón');
    expect(document.getElementById('mailboxList').getAttribute('aria-label')).toBe('Carpetas');
    expect(document.getElementById('mailList').getAttribute('aria-label')).toBe('Correo');
    expect(document.getElementById('readingPane').getAttribute('aria-label')).toBe('Conversación');
  });
});

describe('M12 assistant placeholder name', () => {
  it('keeps the accessible name while the visible placeholder is a hint', () => {
    mail.applyScenarioChrome();
    const input = document.getElementById('assistantInput');
    expect(input.placeholder).toBe(strings['Ask me anything...']);
    expect(computeAccessibleName(input)).toBe(strings['Message the AI Assistant']);
    expect(input.getAttribute('aria-label')).toBe(strings['Message the AI Assistant']);
  });
});

describe('N10 recipient option names', () => {
  function openToMenu() {
    showComposer();
    mail.state.openRecipientField = 'to';
    mail.renderRecipientPickers();
    return [...document.querySelectorAll('#composeToMenu [role="option"]')];
  }

  it('separates the person from the role the same way mail rows join parts', () => {
    const options = openToMenu();
    const dana = options.find((option) => option.dataset.email === DANA);
    expect(dana).toBeTruthy();
    expect(dana.querySelector('.dropdown-menu-item-label').textContent).toBe('Dana Reyes');
    expect(dana.querySelector('.recipient-picker__option-meta').textContent).toBe('Vendor');
    expect(computeAccessibleName(dana)).toBe('Dana Reyes. Vendor');
    expect(dana.getAttribute('aria-label')).toBe('Dana Reyes. Vendor');
  });

  it('falls back to the email when the option has no role', () => {
    mail.state.config.characters = [
      ...CHARACTERS,
      { id: 'pat', name: 'Pat Lee', email: 'pat@acme.test' },
    ];
    const options = openToMenu();
    const pat = options.find((option) => option.dataset.email === 'pat@acme.test');
    expect(pat).toBeTruthy();
    expect(pat.querySelector('.dropdown-menu-item-label').textContent).toBe('Pat Lee');
    expect(pat.querySelector('.recipient-picker__option-meta').textContent).toBe('pat@acme.test');
    expect(computeAccessibleName(pat)).toBe('Pat Lee. pat@acme.test');
    expect(pat.getAttribute('aria-label')).toBe('Pat Lee. pat@acme.test');
  });
});

describe('N8 mail row names', () => {
  function rowName(row) {
    const from = row.querySelector('.mail-row__from').textContent;
    const subject = row.querySelector('.mail-row__subject').textContent;
    const date = row.querySelector('.mail-row__date').textContent;
    return { from, subject, date };
  }

  it('separates sender, subject, and time for an unread inbox row', () => {
    const row = document.querySelector('.mail-row[data-thread-id="thread-quote"]');
    const { from, subject, date } = rowName(row);
    expect(computeAccessibleName(row)).toBe(`${from}. ${subject}. ${date}. ${strings.New}`);
    expect(row.hasAttribute('title')).toBe(false);
    expect(computeAccessibleName(row)).not.toContain(QUOTE_BODY);
  });

  it('localizes a missing inbox subject in the row name', () => {
    mail.state.config.strings = { ...strings, '(no subject)': '(sin asunto)' };
    mail.renderShell();
    const row = document.querySelector('.mail-row[data-thread-id="thread-blank"]');
    expect(row.querySelector('.mail-row__subject').textContent).toBe('(sin asunto)');
    expect(computeAccessibleName(row)).toContain('(sin asunto)');
  });

  it('uses the same pieces for a draft row', () => {
    mail.state.session.drafts = [{
      id: 'draft-1',
      scope: 'new',
      to: [DANA],
      cc: [],
      subject: 'Pricing',
      body: 'Please review the attached numbers.',
      updated_at: '2026-10-08T14:15:00.000Z',
    }];
    mail.selectMailbox('drafts');
    const row = document.querySelector('#threadList .mail-row');
    const { from, subject, date } = rowName(row);
    expect(computeAccessibleName(row)).toBe(`${from}. ${subject}. ${date}`);
    expect(computeAccessibleName(row)).not.toContain(strings.New);
    expect(row.hasAttribute('title')).toBe(false);
    expect(computeAccessibleName(row)).not.toContain('Please review the attached numbers.');
  });
});

describe('N9 list separators', () => {
  function expectBorderRule() {
    expect(document.querySelectorAll('#threadList hr').length).toBe(0);
    const containers = document.querySelectorAll('#threadList .mail-item__container');
    expect(containers.length).toBeGreaterThan(0);
    for (const container of containers) {
      const rule = getComputedStyle(container);
      expect(rule.borderBottomStyle).toBe('solid');
      expect(Number.parseFloat(rule.borderBottomWidth)).toBeGreaterThan(0);
    }
  }

  it('draws inbox rules as borders', () => {
    expectBorderRule();
  });

  it('draws draft rules as borders', () => {
    mail.state.session.drafts = [{
      id: 'draft-1',
      scope: 'new',
      to: [DANA],
      cc: [],
      subject: 'Pricing',
      body: 'Draft body',
      updated_at: '2026-10-08T14:15:00.000Z',
    }];
    mail.selectMailbox('drafts');
    expectBorderRule();
  });
});

describe('delete drafts', () => {
  const pricing = {
    id: 'draft-1',
    scope: 'new',
    to: [DANA],
    cc: [],
    subject: 'Pricing',
    body: 'Draft body',
    updated_at: '2026-10-08T14:15:00.000Z',
  };
  const followup = {
    id: 'draft-2',
    scope: 'new',
    to: [SAM],
    cc: [],
    subject: 'Follow-up',
    body: 'Checking in',
    updated_at: '2026-10-08T15:15:00.000Z',
  };

  function showDrafts(drafts) {
    mail.state.session.drafts = drafts;
    mail.selectMailbox('drafts');
  }

  async function flushDraftWrites() {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  it('names a delete control on each draft row', () => {
    showDrafts([pricing]);
    const remove = document.querySelector('.mail-item__delete');
    expect(remove).toBeTruthy();
    expect(computeAccessibleName(remove)).toBe(strings['Delete draft']);
    expect(document.querySelector('.mail-row').contains(remove)).toBe(false);
  });

  it('removes only the chosen draft from the folder', async () => {
    showDrafts([pricing, followup]);
    const row = document.querySelector('.mail-row[data-draft-id="draft-1"]');
    row.closest('.mail-item').querySelector('.mail-item__delete').click();
    await flushDraftWrites();

    expect(mail.state.session.drafts.map((draft) => draft.id)).toEqual(['draft-2']);
    expect(document.querySelector('.mail-row[data-draft-id="draft-1"]')).toBeNull();
    expect(document.querySelector('.mail-row[data-draft-id="draft-2"]')).toBeTruthy();
    expect(document.getElementById('composer').hidden).toBe(true);
  });

  it('shows the empty drafts folder after the last draft is deleted', async () => {
    showDrafts([pricing]);
    document.querySelector('.mail-item__delete').click();
    await flushDraftWrites();

    expect(mail.state.session.drafts).toEqual([]);
    expect(document.querySelector('.mail-list__empty-title').textContent).toBe(strings['No drafts']);
  });

  it('closes an open composer without putting the draft back', async () => {
    showDrafts([pricing]);
    mail.startCompose({ blank: false, draft: pricing });
    expect(document.getElementById('composer').hidden).toBe(false);

    document.querySelector('.mail-item__delete').click();
    await Promise.resolve();
    await nextFrame();

    expect(mail.state.composingNew).toBe(false);
    expect(document.getElementById('composer').hidden).toBe(true);
    expect(mail.state.session.drafts).toEqual([]);
  });

  it('clears attachments when the open new-message draft is deleted', async () => {
    showDrafts([pricing]);
    mail.startCompose({ blank: false, draft: pricing });
    mail.state.attachments = [{ file: { name: 'deck.pdf' }, status: 'ready' }];

    await mail.deleteDraft(pricing);

    expect(mail.state.attachments).toEqual([]);
    expect(mail.state.composingNew).toBe(false);
  });

  it('keeps the draft and stays quiet when the session save fails', async () => {
    mail.state.session.sessionId = 'session-1';
    showDrafts([pricing]);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 })));

    await mail.deleteDraft(pricing);
    await nextFrame();

    expect(mail.state.session.drafts).toEqual([pricing]);
    expect(document.querySelector('.mail-row[data-draft-id="draft-1"]')).toBeTruthy();
    expect(document.getElementById('composerStatus').textContent).toBe('');
  });

  it('lets a later delete win over an in-flight save', async () => {
    mail.state.session.sessionId = 'session-1';
    showDrafts([pricing]);
    mail.startCompose({ blank: false, draft: pricing });

    const bodies = [];
    let releaseFirst;
    vi.stubGlobal('fetch', vi.fn((_url, opts) => {
      bodies.push(JSON.parse(opts.body).drafts.map((item) => item.id));
      if (bodies.length === 1) {
        return new Promise((resolve) => {
          releaseFirst = () => resolve({ ok: true, json: async () => ({}) });
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    }));

    const save = mail.saveDraftNow();
    const remove = mail.deleteDraft(pricing);
    await Promise.resolve();
    releaseFirst();
    await save;
    await remove;

    expect(mail.state.session.drafts).toEqual([]);
    expect(bodies.at(-1)).toEqual([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
});

describe('Forward', () => {
  const FORWARD_OF = { threadId: 'thread-quote', emailId: 'email-quote' };

  function forwardButton() {
    return document.querySelector('[data-email-id="email-quote"] .email__action[data-reply-mode="forward"]');
  }

  async function settle() {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    await nextFrame();
  }

  it('names the message action group and its Forward button', () => {
    clickThread('thread-quote');
    const group = document.querySelector('[data-email-id="email-quote"] .email__actions');
    expect(computeAccessibleName(group)).toBe(strings['Message actions']);
    expect(computeAccessibleName(forwardButton())).toBe(strings.Forward);
    expect(document.querySelector('.thread-actions [data-reply-mode="forward"]').textContent).toBe(strings.Forward);
  });

  it('opens a new message with the subject and a preview of the original', async () => {
    clickThread('thread-quote');
    forwardButton().focus();
    forwardButton().click();
    await Promise.resolve();

    const { state } = mail;
    expect(state.composingNew).toBe(true);
    expect(state.forwardOf).toEqual(FORWARD_OF);
    expect(state.recipients.to).toEqual([]);
    expect(document.getElementById('composeSubject').value).toBe('Fwd: Vendor quote');
    expect(document.getElementById('composerTitle').textContent).toBe(strings.Forward);
    expect(document.activeElement).toBe(document.getElementById('composeToInput'));

    const preview = document.getElementById('composerForwarded');
    expect(preview.hidden).toBe(false);
    expect(computeAccessibleName(preview)).toBe(strings['Forwarded message']);
    expect(preview.textContent).toContain(QUOTE_BODY);
    expect(preview.textContent).toContain('Dana Reyes <dana@acme.test>');
  });

  it('forwards the thread tip from the footer button', async () => {
    clickThread('thread-quote');
    document.querySelector('.thread-actions [data-reply-mode="forward"]').click();
    await Promise.resolve();
    expect(mail.state.forwardOf).toEqual(FORWARD_OF);
  });

  it('keeps the forward on its draft and drops it for a plain new message', async () => {
    clickThread('thread-quote');
    await mail.startForward('email-quote');
    expect(mail.state.session.drafts).toEqual([]);
    mail.state.session.sessionId = 'session-1';
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) })));
    await mail.saveDraftNow();
    expect(mail.state.session.drafts).toEqual([
      expect.objectContaining({ scope: 'new', subject: 'Fwd: Vendor quote', forwardOf: FORWARD_OF }),
    ]);

    mail.closeComposer();
    await settle();
    expect(mail.state.composingNew).toBe(false);
    mail.startCompose({ blank: true });
    expect(mail.state.forwardOf).toBeNull();
    expect(document.getElementById('composerForwarded').hidden).toBe(true);

    mail.startCompose({ draft: mail.state.session.drafts[0] });
    expect(mail.state.forwardOf).toEqual(FORWARD_OF);
    expect(document.getElementById('composerForwarded').hidden).toBe(false);
  });

  it('sends forwardOf and renders the original under the cover note', async () => {
    clickThread('thread-quote');
    await mail.startForward('email-quote');
    mail.state.session.sessionId = 'session-1';
    mail.state.recipients.to = [SAM];
    document.getElementById('sendBtn').disabled = false;

    const sent = {
      id: 'email-fwd',
      from: { name: 'Alex', email: LEARNER },
      to: [{ name: 'Sam Okonkwo', email: SAM }],
      date: '2026-10-06T15:00:00.000Z',
      subject: 'Fwd: Vendor quote',
      body: '',
      outbound: true,
      forwarded: {
        emailId: 'email-quote',
        from: { name: 'Dana Reyes', email: DANA },
        to: [{ name: 'Alex', email: LEARNER }],
        cc: [],
        date: '2026-10-05T15:00:00.000Z',
        subject: 'Vendor quote',
        body: QUOTE_BODY,
        attachments: [{ name: 'quote.txt', text: 'Total: $1,200' }],
      },
    };
    let payload;
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      if (String(url).includes('/api/email/send')) {
        payload = JSON.parse(opts.body);
        return {
          ok: true,
          json: async () => ({
            email: sent,
            thread: { id: 'thread-fwd', subject: 'Fwd: Vendor quote', emails: [sent] },
            responders: [],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    }));

    await mail.sendEmail();

    expect(payload.forwardOf).toEqual(FORWARD_OF);
    expect(payload.threadId).toBeNull();
    expect(mail.state.forwardOf).toBeNull();
    expect(mail.state.activeThreadId).toBe('thread-fwd');
    const block = document.querySelector('[data-email-id="email-fwd"] .email__forwarded');
    expect(computeAccessibleName(block)).toBe(strings['Forwarded message']);
    expect(block.textContent).toContain(QUOTE_BODY);
    expect(computeAccessibleName(block.querySelector('.email__attachment--preview')))
      .toBe(`${strings['Preview attachment']}: quote.txt`);
  });

  it('returns focus to the per-message Forward button after Close', async () => {
    clickThread('thread-quote');
    forwardButton().focus();
    forwardButton().click();
    await Promise.resolve();

    mail.closeComposer();
    await settle();

    expect(document.getElementById('composer').hidden).toBe(true);
    expect(document.activeElement).toBe(forwardButton());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
});
