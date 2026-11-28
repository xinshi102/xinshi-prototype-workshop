import { renderIcon } from './icons.js';

const STORAGE_KEY = 'xinshi-workshop-ui-v2';

export const EDITIONS = Object.freeze({
  personal: Object.freeze({ id: 'personal', brandName: '信使工坊', badge: '自用', documentSuffix: '信使工坊' }),
  public: Object.freeze({ id: 'public', brandName: '原型工坊', badge: '', documentSuffix: '原型工坊' })
});

function loadSettings() {
  const params = new URLSearchParams(location.search);
  const queryEdition = params.get('edition');
  let stored = {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (raw && typeof raw === 'object') stored = raw;
  } catch {}
  return {
    edition: Object.hasOwn(EDITIONS, queryEdition)
      ? queryEdition
      : (Object.hasOwn(EDITIONS, stored.edition) ? stored.edition : 'personal'),
    mode: ['system', 'light', 'dark'].includes(stored.mode) ? stored.mode : 'system',
    fromQuery: Object.hasOwn(EDITIONS, queryEdition)
  };
}

export function initThemeSystem({ personalButton, publicButton, modeButton, brandLabel, brandBadge }) {
  const state = loadSettings();
  const media = matchMedia('(prefers-color-scheme: dark)');

  function resolvedMode() {
    return state.mode === 'system' ? (media.matches ? 'dark' : 'light') : state.mode;
  }

  function apply() {
    const edition = EDITIONS[state.edition] ?? EDITIONS.personal;
    const mode = resolvedMode();
    const root = document.documentElement;
    root.dataset.edition = edition.id;
    root.dataset.themeMode = mode;
    root.style.colorScheme = mode;

    if (brandLabel) brandLabel.textContent = edition.brandName;
    if (brandBadge) {
      brandBadge.textContent = edition.badge;
      brandBadge.hidden = !edition.badge;
    }
    if (personalButton) personalButton.setAttribute('aria-pressed', String(edition.id === 'personal'));
    if (publicButton) publicButton.setAttribute('aria-pressed', String(edition.id === 'public'));
    if (modeButton) {
      const nextLabel = mode === 'dark' ? '切换到浅色模式' : '切换到深色模式';
      modeButton.innerHTML = renderIcon(mode === 'dark' ? 'sun' : 'moon');
      modeButton.title = nextLabel;
      modeButton.setAttribute('aria-label', nextLabel);
    }
  }

  function save() {
    try {
      const current = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        edition: state.fromQuery && Object.hasOwn(EDITIONS, current.edition) ? current.edition : state.edition,
        mode: state.mode
      }));
    } catch {}
  }

  function setEdition(next) {
    if (!Object.hasOwn(EDITIONS, next)) return;
    state.edition = next;
    state.fromQuery = false;
    save();
    apply();
  }

  function toggleMode() {
    state.mode = resolvedMode() === 'dark' ? 'light' : 'dark';
    save();
    apply();
  }

  if (personalButton) personalButton.onclick = () => setEdition('personal');
  if (publicButton) publicButton.onclick = () => setEdition('public');
  if (modeButton) modeButton.onclick = toggleMode;
  media.addEventListener('change', () => { if (state.mode === 'system') apply(); });
  apply();

  return {
    getEdition: () => EDITIONS[state.edition] ?? EDITIONS.personal,
    getMode: resolvedMode,
    setEdition
  };
}
