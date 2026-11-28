import { readFileSync } from 'node:fs';
import { assetFilename } from './project.mjs';
import { ICONS, renderIcon } from '../public/icons.js';
import { childrenOf, layerClass, layerStyle } from '../public/design.js';
import { effectiveSurface } from '../public/responsive.js';
import { BASE_VARIANT, effectiveMaster, findDefinition, percentFrame } from '../public/component-library.js';
import { orderedRoots, planePaint } from '../public/stacking.js';

export const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

const css = readFileSync(new URL('../public/prototype.css', import.meta.url), 'utf8');

function runtime(breakpoint, firstOverlay) {
  return `
const pages = new Map([...document.querySelectorAll('.ws-page')].map(el => [el.id, el]));
const overlays = new Map([...document.querySelectorAll('dialog')].map(el => [el.id, el]));
const stack = [];
let page = document.querySelector('.ws-page:not([hidden])');
let toastEl;
let toastTimer;
let hotspotsEnabled = true;
let hotspotTimer;
let openPinPopover = null;

function showToast(message, tone) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'ws-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    document.body.append(toastEl);
  }
  toastEl.textContent = message;
  toastEl.dataset.tone = tone || 'neutral';
  toastEl.hidden = false;
  toastEl.dataset.open = 'true';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.dataset.open = 'false'; toastEl.hidden = true; }, 2400);
}
function closePinBubble() {
  if (openPinPopover) {
    openPinPopover.hidden = true;
    openPinPopover = null;
  }
}
function pulseHotspots() {
  if (!hotspotsEnabled) return;
  const targets = [...document.querySelectorAll('.ws-page:not([hidden]) [data-action], dialog[open] [data-action]')];
  if (!targets.length) return;
  targets.forEach(el => el.classList.add('ws-hotspot-pulse'));
  clearTimeout(hotspotTimer);
  hotspotTimer = setTimeout(() => targets.forEach(el => el.classList.remove('ws-hotspot-pulse')), 700);
}
function fit(viewport) {
  const width = viewport.clientWidth;
  if (!width) return;
  const css = getComputedStyle(viewport);
  const basis = Number.parseFloat(css.getPropertyValue('--ws-width'));
  const height = Number.parseFloat(css.getPropertyValue('--ws-height'));
  if (!basis || !height) return;
  const scale = Math.min(1, width / basis);
  viewport.firstElementChild.style.setProperty('--ws-scale', scale);
  viewport.style.height = (height * scale) + 'px';
}
const viewports = [...document.querySelectorAll('.ws-viewport')];
const media = matchMedia('(max-width: ${breakpoint}px)');
const updateDevice = () => {
  const root = document.documentElement;
  const device = root.dataset.wsDevice;
  root.dataset.wsLayout = device === 'auto' ? (media.matches ? 'phone' : 'desktop') : device;
  viewports.forEach(fit);
};
const observer = new ResizeObserver(entries => entries.forEach(entry => fit(entry.target)));
viewports.forEach(viewport => observer.observe(viewport));
media.addEventListener('change', updateDevice);
updateDevice();
const initialOverlay = overlays.get(${JSON.stringify(firstOverlay ?? null)});
if (initialOverlay) {
  initialOverlay.showModal();
  const viewport = initialOverlay.querySelector('.ws-viewport');
  if (viewport) fit(viewport);
}
const pagePicker = document.querySelector('[data-ws-page-picker]');
function syncPagePicker() {
  if (pagePicker && page) pagePicker.value = page.id;
}
function show(next) {
  if (!next || next === page) return;
  closePinBubble();
  page.hidden = true;
  next.hidden = false;
  page = next;
  syncPagePicker();
  const viewport = page.querySelector('.ws-viewport');
  if (viewport) fit(viewport);
  page.querySelector('[data-page-title]').focus();
  window.scrollTo(0, 0);
}
if (pagePicker) {
  pagePicker.addEventListener('change', event => {
    const id = event.target.value;
    if (pages.has(id)) {
      overlays.forEach(o => { if (o.open) o.close(); });
      show(pages.get(id));
    } else if (overlays.has(id)) {
      const next = overlays.get(id);
      if (!next.open) next.showModal();
      const viewport = next.querySelector('.ws-viewport');
      if (viewport) fit(viewport);
    }
    syncPagePicker();
  });
}
const hotspotBtn = document.querySelector('[data-ws-hotspots]');
if (hotspotBtn) {
  hotspotBtn.addEventListener('click', () => {
    hotspotsEnabled = !hotspotsEnabled;
    hotspotBtn.setAttribute('aria-pressed', String(hotspotsEnabled));
    if (hotspotsEnabled) pulseHotspots();
  });
}
const pinsBtn = document.querySelector('[data-ws-pins-toggle]');
if (pinsBtn) {
  pinsBtn.addEventListener('click', () => {
    const on = pinsBtn.getAttribute('aria-pressed') !== 'true';
    pinsBtn.setAttribute('aria-pressed', String(on));
    document.documentElement.dataset.wsPins = on ? 'on' : 'off';
    if (!on) closePinBubble();
  });
}
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const target = event.target.closest?.('[data-action]:not(button)');
  if (!target) return;
  event.preventDefault();
  target.click();
});
document.addEventListener('click', event => {
  const pin = event.target.closest('[data-ws-pin]');
  if (pin) {
    event.stopPropagation();
    const bubble = pin.parentElement.querySelector('.ws-pin-bubble');
    if (bubble) {
      const willOpen = bubble.hidden;
      closePinBubble();
      if (willOpen) { bubble.hidden = false; openPinPopover = bubble; }
    }
    return;
  }
  if (!event.target.closest('.ws-pin-bubble')) closePinBubble();
  if (event.target.closest('.ws-preview-tools')) return;
  if (event.target instanceof HTMLDialogElement && event.target.open) {
    event.target.close();
    return;
  }
  const trigger = event.target.closest('[data-action]');
  if (!trigger) {
    pulseHotspots();
    return;
  }
  const { action, target, variantTarget, toast, toastTone } = trigger.dataset;
  const overlay = trigger.closest('dialog');
  if (action === 'navigate' && pages.has(target) && pages.get(target) !== page) {
    stack.push(page);
    overlay?.close();
    show(pages.get(target));
  }
  if (action === 'back' && stack.length) {
    overlay?.close();
    show(stack.pop());
  }
  if (action === 'openOverlay' && overlays.has(target) && !overlays.get(target).open) {
    overlay?.close();
    const next = overlays.get(target);
    next.showModal();
    const viewport = next.querySelector('.ws-viewport');
    if (viewport) fit(viewport);
  }
  if (action === 'closeOverlay') overlay?.close();
  if (action === 'setVariant') {
    const nextVariant = variantTarget || 'base';
    const host = target === 'self'
      ? trigger.closest('.ws-instance')
      : document.querySelector('[data-component="' + CSS.escape(target) + '"]');
    if (host) {
      host.dataset.variant = nextVariant;
      for (const layer of host.children) {
        if (layer.classList?.contains('ws-variant-layer')) {
          layer.hidden = layer.dataset.variantLayer !== nextVariant;
        }
      }
    }
  }
  if (action === 'showToast' && toast) showToast(toast, toastTone);
});
`;
}

function styleValue(styles) {
  return Object.entries(styles).map(([key, val]) => key + ':' + val).join(';');
}

function styleAttr(styles) {
  const value = styleValue(styles);
  return value ? ' style="' + escape(value) + '"' : '';
}

function visibleStyle(surface, object, parent = null) {
  const style = { ...layerStyle(object, surface.layout, parent), ...planePaint(surface, object) };
  if (object.kind === 'instance' && surface.layout === 'flow' && object.frame) {
    style.width ??= object.frame.width + 'px';
    style.height ??= object.frame.height + 'px';
  }
  return style;
}

function collectDynamicInstances(project) {
  const dynamicInstances = new Set();
  const selfDynamicDefs = new Set();
  for (const surface of project.surfaces) {
    for (const component of surface.components) {
      if (component.action?.kind !== 'setVariant') continue;
      if (component.action.targetId === 'self' && component.kind === 'instance') dynamicInstances.add(component.id);
      else if (component.action.targetId) dynamicInstances.add(component.action.targetId);
    }
  }
  for (const definition of project.definitions) {
    if (definition.master.components.some(part => part.action?.kind === 'setVariant' && part.action.targetId === 'self')) {
      selfDynamicDefs.add(definition.id);
    }
  }
  return { dynamicInstances, selfDynamicDefs };
}

function actionMarkup(object) {
  const action = object.action;
  if (!action) return { extraClass: '', data: '' };
  let data = ` data-action="${escape(action.kind)}" data-target="${escape(action.targetId ?? '')}"`;
  if (action.kind === 'setVariant') data += ` data-variant-target="${escape(action.variantId ?? BASE_VARIANT)}"`;
  if (action.kind === 'showToast') {
    data += ` data-toast="${escape(action.message ?? '')}" data-toast-tone="${escape(action.tone ?? 'neutral')}"`;
  }
  if (object.kind !== 'button') data += ' role="button" tabindex="0"';
  return { extraClass: ' ws-clickable', data };
}

function renderObject(object, surface, context) {
  const { project, assets, responsive, templateParent, parent = null, dynamicInstances, selfDynamicDefs } = context;
  const image = object.kind === 'image' ? assets.get(object.assetId) : null;
  const baseClass = object.kind === 'instance' ? 'ws-instance' : layerClass(object, Boolean(image));
  const { extraClass, data } = actionMarkup(object);
  const className = baseClass + extraClass;
  const renderedStyle = templateParent
    ? (parent?.autoLayout
      ? layerStyle(object, 'free', parent)
      : { ...layerStyle(object, 'free', parent), ...percentFrame(object.frame, templateParent) })
    : responsive ? {} : visibleStyle(surface, object, parent);
  const marker = templateParent ? 'data-symbol-part' : 'data-component';
  const attr = ` class="${className}" ${marker}="${escape(object.id)}"${data}${styleAttr(renderedStyle)}`;
  const text = escape(object.text);
  switch (object.kind) {
    case 'button':
      return `<button${attr} type="button">${text}</button>`;
    case 'text': {
      const tag = object.variant === 'heading' ? (surface.kind === 'overlay' ? 'h3' : 'h2') : 'p';
      return `<${tag}${attr}>${text}</${tag}>`;
    }
    case 'card':
      return `<article${attr}>${text}</article>`;
    case 'check':
      return `<label${attr}><input type="checkbox"${object.checked ? ' checked' : ''}> ${text}</label>`;
    case 'icon':
      return `<div${attr} role="img" aria-label="${text || escape(ICONS[object.iconKey].label)}">${renderIcon(object.iconKey)}</div>`;
    case 'image':
      return image ? `<img${attr} alt="${text}" src="${escape(image)}">` :
        `<div${attr}>${text || '图片占位'}</div>`;
    case 'input':
      return `<input${attr} type="text" aria-label="${escape(object.name || object.placeholder || '输入框')}" placeholder="${escape(object.placeholder)}" value="${text}">`;
    case 'shape':
      return `<div${attr} aria-hidden="true"></div>`;
    case 'group': {
      const inside = templateParent
        ? { ...context, parent: object, templateParent: object.frame }
        : { ...context, parent: object };
      return `<div${attr}>${childrenOf(surface, object.id).map(child => renderObject(child, surface, inside)).join('\n')}</div>`;
    }
    case 'instance': {
      const definition = findDefinition(project, object.definitionId);
      const isDynamic = dynamicInstances.has(object.id) || selfDynamicDefs.has(object.definitionId);
      if (!isDynamic) {
        const master = effectiveMaster(definition, object.variantId);
        const inside = { ...context, parent: null, templateParent: master.canvas };
        const children = orderedRoots(master).map(child => renderObject(child, master, inside)).join('\n');
        return `<div${attr} data-definition="${escape(definition.id)}" data-variant="${escape(object.variantId)}">${children}</div>`;
      }
      const variants = [{ id: BASE_VARIANT }, ...definition.variants];
      const layers = variants.map(variant => {
        const master = effectiveMaster(definition, variant.id);
        const inside = { ...context, parent: null, templateParent: master.canvas };
        const children = orderedRoots(master).map(child => renderObject(child, master, inside)).join('\n');
        const hidden = variant.id === object.variantId ? '' : ' hidden';
        return `<div class="ws-variant-layer" data-variant-layer="${escape(variant.id)}"${hidden}>${children}</div>`;
      }).join('\n');
      return `<div${attr} data-definition="${escape(definition.id)}" data-variant="${escape(object.variantId)}">${layers}</div>`;
    }
  }
}

function artboardStyle(canvas) {
  return { '--ws-width': canvas.width + 'px', '--ws-height': canvas.height + 'px' };
}

function stageStyle(surface) {
  const fill = { 'background-color': surface.canvas.background };
  if (surface.kind === 'overlay' && surface.layout === 'free') fill['--ws-dialog-width'] = surface.canvas.width + 'px';
  return fill;
}

function hoverRulesForSurface(surface) {
  return surface.components.filter(object => object.hoverStyle && Object.keys(object.hoverStyle).length).map(object =>
    `[data-surface="${escape(surface.id)}"] [data-component="${escape(object.id)}"]:hover {${styleValue(object.hoverStyle)}}`
  );
}

function hoverRulesForDefinitions(project) {
  const rules = [];
  for (const definition of project.definitions) {
    const variants = [{ id: BASE_VARIANT }, ...definition.variants];
    for (const variant of variants) {
      const master = effectiveMaster(definition, variant.id);
      for (const part of master.components) {
        if (part.hoverStyle && Object.keys(part.hoverStyle).length) {
          rules.push(`[data-definition="${escape(definition.id)}"][data-variant="${escape(variant.id)}"] [data-symbol-part="${escape(part.id)}"]:hover {${styleValue(part.hoverStyle)}}`);
        }
      }
    }
  }
  return rules;
}

function responsiveRules(surface) {
  if (!surface.phone || surface.layout !== 'free') return '';
  return ['desktop', 'phone'].map(device => {
    const view = effectiveSurface(surface, device);
    const byId = new Map(view.components.map(item => [item.id, item]));
    const scope = `html[data-ws-layout="${device}"] [data-surface="${surface.id}"]`;
    return [
      `${scope} {${styleValue(stageStyle(view))}}`,
      `${scope} > .ws-viewport {${styleValue(artboardStyle(view.canvas))}}`,
      `${scope} .ws-artboard {background-color:${view.canvas.background}}`,
      ...view.components.map(object => {
        const selector = `${scope} [data-component="${object.id}"]`;
        const parent = object.parentId ? byId.get(object.parentId) : null;
        return `${selector} {${styleValue(visibleStyle(view, object, parent))}}`;
      })
    ].join('\n');
  }).join('\n');
}

function renderAnnotations(surface) {
  const notes = surface.annotations;
  if (!notes?.length) return '';
  return `<div class="ws-pin-layer">${notes.map((note, idx) =>
    `<div class="ws-pin-item" style="left:${Math.round(note.x)}px;top:${Math.round(note.y)}px">` +
    `<button type="button" class="ws-pin" data-ws-pin="${escape(note.id)}" aria-label="批注 ${idx + 1}: ${escape(note.title)}">${idx + 1}</button>` +
    `<div class="ws-pin-bubble" hidden><strong>${escape(note.title)}</strong>` +
    (note.body ? `<p>${escape(note.body)}</p>` : '') +
    `</div></div>`
  ).join('')}</div>`;
}

function renderSurface(surface, project, assets, dynamicState, review) {
  const id = escape(surface.id);
  const name = escape(surface.name);
  const overlay = surface.kind === 'overlay';
  const free = surface.layout === 'free';
  const responsive = free && Boolean(surface.phone);
  const headingTag = overlay ? 'h2' : 'h1';
  const heading = `<${headingTag} class="${free ? 'ws-screen-reader' : 'ws-page-title'}" data-page-title tabindex="-1">${name}</${headingTag}>`;
  const items = orderedRoots(surface).map(object => renderObject(object, surface, {
    project, assets, responsive, parent: null, ...dynamicState
  })).join('\n');
  const pins = review ? '' : renderAnnotations(surface);
  const body = free
    ? `<div class="ws-viewport"${responsive ? '' : styleAttr(artboardStyle(surface.canvas))}><div class="ws-artboard"${responsive ? '' : styleAttr({ 'background-color': surface.canvas.background })}>${heading}${items}${pins}</div></div>`
    : `<div class="ws-content">${heading}${items}${pins}</div>`;
  const attr = ` id="${id}" data-surface="${id}"${responsive ? '' : styleAttr(stageStyle(surface))}`;
  if (overlay) {
    const presentation = escape(surface.presentation ?? 'modal');
    return `<dialog class="ws-overlay${free ? ' ws-overlay-free' : ''}"${attr} data-presentation="${presentation}" aria-label="${name}">${body}</dialog>`;
  }
  return `<section class="ws-page${free ? ' ws-page-free' : ''}"${attr}${surface.id === project.startPageId ? '' : ' hidden'}>${body}</section>`;
}

export function renderPrototype(project, assetUrls, { editorHref, device = 'auto', surfaceId, review = false } = {}) {
  const target = project.surfaces.find(surface => surface.id === surfaceId);
  const visibleProject = target?.kind === 'page' ? { ...project, startPageId: target.id } : project;
  const mode = ['desktop', 'phone'].includes(device) ? device : 'auto';
  const layout = mode === 'phone' ? 'phone' : 'desktop';
  const dynamicState = collectDynamicInstances(visibleProject);
  const markup = project.surfaces.map(surface => renderSurface(surface, visibleProject, assetUrls, dynamicState, review)).join('\n');
  const styles = [
    ...project.surfaces.map(responsiveRules).filter(Boolean),
    ...project.surfaces.flatMap(hoverRulesForSurface),
    ...hoverRulesForDefinitions(visibleProject)
  ].join('\n');
  const targetQuery = target ? '&amp;surface=' + encodeURIComponent(target.id) : '';
  const hasAnnotations = project.surfaces.some(s => s.annotations?.length);
  const surfaceOptions = project.surfaces.map(s =>
    `<option value="${escape(s.id)}"${s.id === (target?.id ?? visibleProject.startPageId) ? ' selected' : ''}>${s.kind === 'overlay' ? '弹层 · ' : ''}${escape(s.name)}</option>`
  ).join('');
  const previewTools = !review ? `<nav class="ws-preview-tools" aria-label="预览方式">
    <select class="ws-preview-select" data-ws-page-picker aria-label="跳转页面">${surfaceOptions}</select>
    ${editorHref ? [['auto', '随窗口'], ['desktop', '桌面'], ['phone', '手机']].map(([value, label]) =>
      `<a href="?device=${value}${targetQuery}"${mode === value ? ' aria-current="page"' : ''}>${label}</a>`).join('') : ''}
    <button type="button" data-ws-hotspots aria-pressed="true" title="点击空白处闪烁提示可交互区域">热点提示</button>
    ${hasAnnotations ? '<button type="button" data-ws-pins-toggle aria-pressed="false" title="显示/隐藏需求批注">批注</button>' : ''}
    ${editorHref ? `<a href="${escape(editorHref)}">返回编辑</a>` : ''}
  </nav>` : '';
  return `<!doctype html>
<html lang="zh-CN" data-ws-device="${mode}" data-ws-layout="${layout}" data-ws-pins="off" data-workshop-revision="${project.revision}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,"><title>${escape(project.name)}</title><style>${css}\n${styles}</style></head>
<body>${previewTools}${markup}
<script>${runtime(project.phoneBreakpoint, target?.kind === 'overlay' ? target.id : null)}</script></body></html>`;
}

export function relativeAssetUrls(project) {
  return new Map(project.assets.map(asset => [asset.id, 'assets/' + assetFilename(asset)]));
}
