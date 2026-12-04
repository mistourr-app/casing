import { PHASE } from '../engine/constants.js';
import { COPY } from './copy.js';

/** Native dialog result sheet with a single New action. */
export function createResultView(root, { onNew, onView } = {}) {
  const dialog = root.querySelector('#result');
  const kicker = root.querySelector('#result-kicker');
  const title = root.querySelector('#result-title');
  const text = root.querySelector('#result-text');
  const reason = root.querySelector('#result-reason');
  const viewButton = root.querySelector('#result-view');
  const newButton = root.querySelector('#result-new');

  viewButton.textContent = COPY.viewBoard;
  newButton.textContent = COPY.newHeist;
  newButton.setAttribute('aria-label', COPY.newHeistLabel);
  viewButton.addEventListener('click', () => {
    close();
    onView?.();
  });
  newButton.addEventListener('click', () => onNew?.());

  function isOpen() {
    return dialog.open || dialog.hasAttribute('open');
  }

  function show(run) {
    const copy = run.phase === PHASE.WON ? COPY.resultWon(run) : COPY.resultLost(run);
    kicker.textContent = copy.kicker;
    title.textContent = copy.title;
    text.textContent = copy.text;
    reason.textContent = copy.reason ?? '';
    reason.hidden = !copy.reason;
    viewButton.hidden = run.phase !== PHASE.LOST;

    if (isOpen()) return;
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    newButton.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen()) return;
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
  }

  return { show, close, isOpen };
}
