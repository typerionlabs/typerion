import {expect, onTestFinished, test} from 'vitest';

import {recordLiveSpeech} from '#/liveSpeech.fixture.ts';

/*
 * Tests.
 */

test('expired log entries stay silent while replacements and appended messages speak', async () => {
  const root = document.createElement('section');
  root.innerHTML =
    '<div role="log"><div>Kept before.</div><div>Expired.</div><div>Kept after.</div></div>' +
    '<div role="status">A longer status.</div>';
  document.body.append(root);
  const speech = recordLiveSpeech(root);
  onTestFinished(() => {
    speech.stop();
    root.remove();
  });
  const log = root.querySelector('[role="log"]')!;
  log.children[1]!.remove();
  await Promise.resolve();
  expect(speech.read()).toEqual([]);

  root.querySelector('[role="status"]')!.firstChild!.textContent = 'Shorter status.';
  await Promise.resolve();
  expect(speech.read()).toEqual(['Shorter status.']);

  const message = document.createElement('div');
  message.textContent = 'A new message.';
  log.append(message);
  await Promise.resolve();
  expect(speech.read()).toEqual(['Shorter status.', 'A new message.']);
});

test('replacing an expired log message with the same words speaks the new message', async () => {
  const root = document.createElement('section');
  root.innerHTML = '<div role="log"><div>Cell limit failed.</div></div>';
  document.body.append(root);
  const speech = recordLiveSpeech(root);
  onTestFinished(() => {
    speech.stop();
    root.remove();
  });
  const replacement = document.createElement('div');
  replacement.textContent = 'Cell limit failed.';
  root.querySelector('[role="log"]')!.replaceChildren(replacement);
  await Promise.resolve();
  expect(speech.read()).toEqual(['Cell limit failed.']);
});
