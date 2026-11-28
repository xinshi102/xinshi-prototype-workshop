import { ICONS, renderIcon } from './icons.js';
import { editableStyles, FRAME_LIMITS, LAYERS, STYLE_RULES, childrenOf, layerClass, layerName, layerStyle } from './design.js';
import { styleSectors } from './inspector.js';
import { findDefinition, percentFrame, resolvedInstance } from './component-library.js';
import { objectSiblings, orderedRoots, planeOf, planePaint, surfacePlane } from './stacking.js';
import { computeSnap, createSnapOverlay } from './snap-guides.js';

const assetExtensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const escapeText = value => String(value).replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
const modelId = model => model?.getAttributes()['data-ws-id'];
const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value));
const numberFromStyle = (style, unit) => Number.parseFloat(style[unit]);

export function createWorkspaceCanvas(hooks) {
  let active;
  let resources;
  let library;
  let sceneSignature;
  let device = 'desktop';
  let phoneBreakpoint = 600;
  let currentModels = new Map();
  let drawing = false;
  const frameDocs = new WeakSet();
  let blockDrag = false;
  let pointerDrop = null;
  let directDrag = null;
  let moveMembers;
  let snapContext = null;
  let snapOverlay = null;
  let inlineEditor = null;
  let autoFit = true;
  let spacePressed = false;
  let panDrag = null;
  let marqueeDrag = null;
  let altDuplicate = false;

  const mount = document.getElementById('canvas');
  const stage = mount.closest('.stage');
  const root = () => editor.getWrapper()?.components().at(0);
  const layer = id => active?.components.find(component => component.id === id);
  const selected = () => editor.getSelectedAll().map(modelId).filter(Boolean);
  const free = () => active?.layout === 'free';

  function layerLocked(id) {
    let component = layer(id);
    if (!component) return false;
    if (surfacePlane(active, planeOf(active, component))?.locked) return true;
    while (component) {
      if (component.locked) return true;
      component = layer(component.parentId);
    }
    return false;
  }
  const instanceType = { name: '组件实例', icon: 'spark', tag: 'div' };
  const objectTitle = object => object.kind === 'instance'
    ? object.name || findDefinition(library, object.definitionId)?.name || '组件实例'
    : layerName(object);
  function paintedStyle(component) {
    const parent = component.parentId ? layer(component.parentId) : null;
    const style = { ...layerStyle(component, active.layout, parent), ...planePaint(active, component) };
    if (component.kind === 'instance' && active.layout === 'flow' && component.frame) {
      style.width ??= component.frame.width + 'px';
      style.height ??= component.frame.height + 'px';
    }
    return style;
  }

  function visualSignature(surface) {
    const untilStyles = surface.components.map(({ frame, style, hidden, name, locked, phone, constraints, ...other }) => other);
    const dependencies = [...new Set(surface.components.filter(item => item.kind === 'instance').map(item => item.definitionId))]
      .map(id => findDefinition(library, id));
    return JSON.stringify([surface.id, surface.layout, surface.name, surface.layers, untilStyles, dependencies]);
  }

  function definition(component, temporary = false, expanded = new Map(), template = null) {
    const instance = component.kind === 'instance';
    const spec = instance ? instanceType : LAYERS[component.kind];
    const asset = resources?.find(resource => resource.id === component.assetId);
    const hasAsset = Boolean(asset);
    const geometry = !temporary && !template && free();
    const parent = component.parentId ? (template?.surface ?? active)?.components.find(item => item.id === component.parentId) : null;
    const inAuto = Boolean(parent?.autoLayout);
    const locked = Boolean(template) || (!temporary && layerLocked(component.id));
    const isContainer = component.kind === 'group';
    const attributes = {
      class: instance ? 'ws-instance' : layerClass(component, hasAsset), 'data-ws-item': component.kind
    };
    if (isContainer && component.autoLayout) attributes['data-ws-auto-layout'] = 'true';
    if (template) attributes['data-ws-symbol-part'] = component.id;
    else if (component.id) attributes['data-ws-id'] = component.id;
    if (locked) attributes['data-ws-locked'] = '';
    if (component.kind === 'button') attributes.type = 'button';
    if (component.kind === 'input') Object.assign(attributes, {
      placeholder: component.placeholder || '输入内容', value: component.text, tabindex: '-1'
    });
    if (hasAsset) Object.assign(attributes, {
      src: '/assets/' + asset.sha256 + '.' + assetExtensions[asset.mime],
      alt: component.text, draggable: 'false'
    });

    let content = hasAsset || ['input', 'shape', 'group'].includes(component.kind) ? '' : escapeText(component.text);
    if (component.kind === 'icon') content = renderIcon(component.iconKey);
    if (component.kind === 'check') content = '<input type="checkbox" disabled' + (component.checked ? ' checked' : '') + '> ' + content;
    let nested = [];
    if (!temporary && isContainer) {
      const children = childrenOf(template?.surface ?? active, component.id);
      const inner = template ? { surface: template.surface, parentFrame: component.frame } : null;
      nested = children.map(child => definition(child, false, expanded, inner));
    }
    if (instance) {
      const result = resolvedInstance(library, component);
      if (result) {
        attributes['data-ws-definition'] = result.definition.id;
        attributes['data-ws-variant'] = result.variant.id;
        const inside = { surface: result.surface, parentFrame: result.surface.canvas };
        nested = orderedRoots(result.surface).map(child => definition(child, false, expanded, inside));
      }
    }
    return {
      tagName: hasAsset ? 'img' : spec.tag,
      name: spec.name,
      icon: Object.hasOwn(ICONS, spec.icon) ? renderIcon(spec.icon) : '',
      attributes,
      draggable: locked ? false : '[data-ws-root], [data-ws-item="group"]',
      droppable: isContainer && !locked ? '[data-ws-item]' : false,
      dmode: geometry && !inAuto ? 'absolute' : '',
      resizable: geometry && !locked ? { minDim: 4, unitWidth: 'px', unitHeight: 'px' } : false,
      style: temporary ? {} : template
        ? (inAuto ? layerStyle(component, 'free', parent) : { ...layerStyle(component, 'free', parent), ...percentFrame(component.frame, template.parentFrame) })
        : paintedStyle(component),
      stylable: locked || instance ? false : editableStyles(component.kind, geometry),
      selectable: !locked,
      hoverable: !locked,
      locked,
      layerable: !template,
      editable: false,
      copyable: false,
      removable: false,
      open: isContainer && (expanded.get(component.id) ?? true),
      badgable: false,
      toolbar: locked ? [] : [{
        command: 'tlb-move', label: '↕', attributes: { title: geometry ? '拖动图层' : '拖动调整顺序' }
      }],
      content,
      components: nested
    };
  }

  function layerRow({ component, el }) {
    const id = modelId(component);
    const state = layer(id);
    const row = el.querySelector(':scope > [data-toggle-select]');
    if (!row) return;
    if (!state) {
      if (component === root()) {
        row.querySelector('[data-toggle-visible]')?.remove();
        row.querySelector('.gjs-layer-item-right')?.remove();
        row.querySelector('[data-name]')?.addEventListener('click', () => select([], true));
      }
      return;
    }
    el.dataset.workshopLayer = id;
    const visibility = row.querySelector('[data-toggle-visible]');
    if (visibility) visibility.hidden = Boolean(surfacePlane(active, planeOf(active, state))?.hidden);
    if (row.querySelector('.layer-lock')) { paintLayerRow(row, state); return; }
    const label = row.querySelector('[data-name]');
    label.tabIndex = 0;
    label.setAttribute('role', 'button');
    label.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        label.click();
      }
    });
    if (visibility) {
      visibility.tabIndex = 0;
      visibility.setAttribute('role', 'button');
      visibility.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          visibility.click();
        }
      });
    }
    const controls = row.querySelector('.gjs-layer-item-right');
    const lock = document.createElement('button');
    lock.type = 'button';
    lock.className = 'layer-lock';
    lock.dataset.lockLayer = id;
    lock.addEventListener('click', event => {
      event.stopPropagation();
      const current = layer(id);
      if (current) hooks.onLock(id, !current.locked);
    });
    controls.prepend(lock);
    paintLayerRow(row, state);
  }
  function paintLayerRow(row, state) {
    const label = row.querySelector('[data-name]');
    label.textContent = objectTitle(state);
    label.title = objectTitle(state);
    label.setAttribute('aria-label', '选择对象 ' + objectTitle(state));
    row.querySelector('[data-toggle-visible]')?.setAttribute('aria-label', (state.hidden ? '显示 ' : '隐藏 ') + objectTitle(state));
    const lock = row.querySelector('.layer-lock');
    if (lock) {
      lock.innerHTML = state.locked ? renderIcon('lock') : renderIcon('unlock');
      lock.setAttribute('aria-pressed', String(Boolean(state.locked)));
      lock.setAttribute('aria-label', (state.locked ? '解锁 ' : '锁定 ') + objectTitle(state));
      lock.title = state.locked ? '解锁' : '锁定';
    }
  }

  const editor = window.grapesjs.init({
    container: '#canvas', height: '100%', width: '100%', storageManager: false,
    telemetry: false, cssIcons: '', nativeDnD: false, avoidInlineStyle: false, forceClass: false, showOffsets: false,
    panels: { defaults: [] }, noticeOnUnload: false, keymaps: { defaults: {} },
    selectorManager: { componentFirst: true }, multipleSelection: true,
    deviceManager: { devices: [
      { id: 'desktop', name: '桌面', width: '', widthMedia: '' },
      { id: 'phone', name: '手机', width: '390px', widthMedia: '600px' }
    ] },
    canvas: { infiniteCanvas: true, styles: ['/prototype.css'], customBadgeLabel: () => '' },
    layerManager: {
      appendTo: '#layer-tree', showWrapper: false, scrollCanvas: false, scrollLayers: false,
      extend: { handleEdit() {}, handleEditEnd() {} },
      onRender: layerRow
    },
    styleManager: { appendTo: '#native-styles', sectors: styleSectors },
    blockManager: {
      appendTo: '#drag-blocks',
      blocks: Object.entries(LAYERS).map(([kind, spec]) => ({
        id: kind,
        label: '<span class="block-icon" aria-hidden="true">' +
          (Object.hasOwn(ICONS, spec.icon) ? renderIcon(spec.icon) : spec.icon) + '</span>' + spec.name,
        content: definition({ kind, text: spec.text, iconKey: 'spark', iconSize: 'md', shape: 'rect' }, true)
      }))
    }
  });
  editor.UndoManager.stop();

  function viewportSize() {
    const box = editor.Canvas.getElement().getBoundingClientRect();
    return { width: Math.round(box.width), height: Math.round(box.height) };
  }
  function arrangeFrame(fit = false) {
    if (!active) return;
    const frame = editor.Canvas.getFrames()[0];
    const viewport = viewportSize();
    if (!frame || viewport.width < 2 || viewport.height < 2) return;
    const dimensions = free() ? active.canvas : viewport;
    const handle = editor.Devices.get(device);
    const config = { width: dimensions.width + 'px', height: dimensions.height + 'px',
      widthMedia: device === 'desktop' ? '' : phoneBreakpoint + 'px' };
    if (Object.entries(config).some(([key, value]) => handle.get(key) !== value)) handle.set(config);
    if (editor.Devices.getSelected() !== handle) editor.Devices.select(device);
    if (free()) {
      const { width, height } = dimensions;
      frame.set({ x: (viewport.width - width) / 2, y: (viewport.height - height) / 2 });
      if (fit) {
        const zoom = Math.floor(100 * Math.min((viewport.width - 44) / width, (viewport.height - 44) / height, active.kind === 'component' ? 1.65 : 1));
        editor.Canvas.setZoom(Math.max(8, zoom));
        editor.Canvas.setCoords(0, 0);
      }
    } else {
      frame.set({ x: 0, y: 0 });
      editor.Canvas.setZoom(100);
      editor.Canvas.setCoords(0, 0);
    }
    hooks.onZoom(editor.Canvas.getZoom());
  }
  function zoom(change) {
    if (!free()) return;
    autoFit = change === 'fit';
    if (autoFit) arrangeFrame(true);
    else {
      editor.Canvas.setZoom(clamp(change === 'actual' ? 100 : editor.Canvas.getZoom() + change, [8, 200]));
      hooks.onZoom(editor.Canvas.getZoom());
    }
  }
  editor.on('canvas:zoom', () => hooks.onZoom(editor.Canvas.getZoom()));
  editor.on('canvas:coords frame:resized', () => hooks.onGeometry());
  new ResizeObserver(() => arrangeFrame(autoFit)).observe(mount);

  function rememberModels(model) {
    model.components().forEach(child => {
      const id = modelId(child);
      if (id) currentModels.set(id, child);
      rememberModels(child);
    });
  }
  function select(ids, notify = false) {
    const models = ids.map(id => currentModels.get(id)).filter(Boolean);
    const wasDrawing = drawing;
    drawing = true;
    try {
      editor.select(models);
    } finally {
      drawing = wasDrawing;
    }
    if (notify) hooks.onSelect(selected());
  }
  function reselectOnCanvas(ids) {
    const allowed = ids.filter(id => !layerLocked(id));
    select(allowed);
  }
  function draw(surface, project, ids, options = {}) {
    const previous = active;
    const desktopOrPhone = options.device ?? 'desktop';
    const screenChanged = previous?.id !== surface.id || previous.layout !== surface.layout || device !== desktopOrPhone;
    device = desktopOrPhone;
    stage.dataset.width = device === 'phone' ? 'narrow' : 'wide';
    const breakpointChanged = phoneBreakpoint !== project.phoneBreakpoint;
    phoneBreakpoint = project.phoneBreakpoint;
    library = project;
    const nextSignature = visualSignature(surface);
    const rebuild = options.resetCanvas || !previous || sceneSignature !== nextSignature ||
      previous.components.some((component, i) => component.locked !== surface.components[i]?.locked) ||
      JSON.stringify(resources) !== JSON.stringify(project.assets);
    sceneSignature = nextSignature;
    const resized = previous?.canvas.width !== surface.canvas.width || previous?.canvas.height !== surface.canvas.height;
    active = surface;
    resources = project.assets;
    drawing = true;
    try {
      const wrapper = editor.getWrapper();
      wrapper.set({ droppable: false, selectable: false, highlightable: false });
      const boardStyle = { 'background-color': active.canvas.background };
      if (free()) {
        boardStyle['--ws-width'] = active.canvas.width + 'px';
        boardStyle['--ws-height'] = active.canvas.height + 'px';
      } else {
        boardStyle['min-height'] = '100vh';
      }
      if (rebuild || !root()) {
        const expanded = new Map([...currentModels].map(([id, model]) => [id, editor.Layers.isOpen(model)]));
        const scroll = !screenChanged && editor.Canvas.getWindow()?.scrollY;
        editor.select();
        editor.setComponents([{
          tagName: 'main', attributes: { class: free() ? 'ws-artboard' : 'ws-content', 'data-ws-root': '',
            'data-ws-empty': String(!active.components.length) },
          name: '画板', open: true, style: boardStyle,
          selectable: false, hoverable: false, highlightable: false, draggable: false, removable: false, droppable: '[data-ws-item]',
          components: [
            ...(free() ? [] : [{
              tagName: 'h1', attributes: { class: 'ws-page-title' }, content: escapeText(active.name),
              selectable: false, hoverable: false, draggable: false, droppable: false, layerable: false, editable: false
            }]),
            ...orderedRoots(active).map(component => definition(component, false, expanded))
          ]
        }]);
        const model = root();
        currentModels = new Map();
        rememberModels(model);
        // Keep the GrapesJS wrapper in the layer tree so its sorter can resolve
        // every ancestor. showWrapper:false keeps its row out of the UI.
        editor.Layers.setRoot(wrapper);
        editor.Layers.setOpen(model, true);
        reselectOnCanvas(ids);
        if (scroll) editor.Canvas.getWindow()?.scrollTo(0, scroll);
      } else {
        root().setStyle(boardStyle);
        for (const layerState of active.components) {
          const model = currentModels.get(layerState.id);
          if (!model) continue;
          const expected = paintedStyle(layerState);
          const existing = Object.fromEntries(Object.entries(model.getStyle()).filter(([key]) => !key.startsWith('__')));
          if (JSON.stringify(existing) !== JSON.stringify(expected)) model.setStyle(expected);
          const row = document.querySelector('[data-workshop-layer="' + layerState.id + '"] > [data-toggle-select]');
          if (row) paintLayerRow(row, layerState);
        }
        if (ids.join('|') !== selected().join('|')) reselectOnCanvas(ids);
        if (options.refreshStyle && editor.getSelected()) editor.Styles.select(editor.getSelected());
      }
      const doc = editor.Canvas.getDocument();
      if (doc) {
        doc.documentElement.style.backgroundColor = active.canvas.background;
        doc.body.style.backgroundColor = active.canvas.background;
      }
      if (screenChanged) autoFit = true;
      if (screenChanged || resized || breakpointChanged) arrangeFrame(autoFit);
      editor.refresh({ tools: true });
    } finally {
      drawing = false;
    }
  }

  function selectionChanged() {
    if (!drawing) queueMicrotask(() => { if (!drawing) hooks.onSelect(selected()); });
  }
  editor.on('component:toggled', selectionChanged);
  editor.on('component:selected', selectionChanged);
  editor.on('component:deselected', selectionChanged);

  function dropTarget(model) {
    const parent = model.parent();
    const parentId = modelId(parent) ?? null;
    if (parent !== root() && layer(parentId)?.kind !== 'group') return null;
    const own = layer(modelId(model));
    const layerId = parentId ? planeOf(active, layer(parentId)) : own ? planeOf(active, own) : hooks.getActiveLayer();
    const siblings = parent.components().filter(sibling => sibling === model ||
      (modelId(sibling) && (parentId != null || planeOf(active, layer(modelId(sibling))) === layerId)));
    return { parent, parentId, layerId, index: siblings.indexOf(model) };
  }
  editor.on('block:click', block => {
    if (!active || hooks.isBusy() || blockDrag) return;
    hooks.onInsert(block.getId());
  });
  editor.on('block:drag:start', () => {
    blockDrag = true;
    pointerDrop = null;
    hooks.onBusy(true);
  });
  editor.on('block:drag:stop', (model, block) => {
    blockDrag = false;
    hooks.onBusy(false);
    if (!model || !active || !block) return;
    const target = dropTarget(model);
    const point = pointerDrop;
    pointerDrop = null;
    if (!target || hooks.isBusy() || layerLocked(target.parentId)) {
      model.remove();
      return;
    }
    if (free()) {
      const parent = target.parent.getEl();
      const bounds = parent.getBoundingClientRect();
      if (point) {
        target.point = { x: point.x - bounds.left - parent.clientLeft, y: point.y - bounds.top - parent.clientTop };
      }
    }
    model.remove();
    hooks.onInsert(block.getId(), target);
  });

  function currentFrame(model, previousFrame, state) {
    const css = model.getStyle();
    const inAuto = Boolean(state?.parentId && layer(state.parentId)?.autoLayout);
    const properties = { x: 'left', y: 'top', width: 'width', height: 'height' };
    return Object.fromEntries(Object.entries(properties).map(([key, property]) => {
      if (inAuto && (key === 'x' || key === 'y')) return [key, previousFrame[key]];
      if (inAuto && typeof css[property] === 'string' && css[property].endsWith('%')) return [key, previousFrame[key]];
      const changed = numberFromStyle(css, property);
      const value = Number.isFinite(changed) ? changed : previousFrame[key];
      return [key, clamp(Math.round(value * 10) / 10, FRAME_LIMITS[key])];
    }));
  }

  editor.on('component:drag:start', ({ target }) => {
    hooks.onBusy(true);
    snapContext = null;
    altDuplicate = Boolean(directDrag?.alt);
    if (free()) {
      const primary = layer(modelId(target));
      if (primary) {
        moveMembers = selected().map(layer).filter(item => item && !layerLocked(item.id) &&
          (item.parentId ?? null) === (primary.parentId ?? null));
        const parentObj = primary.parentId ? layer(primary.parentId) : null;
        if (!parentObj?.autoLayout && primary.frame) {
          const parentBox = parentObj ? parentObj.frame : active.canvas;
          const selectedSet = new Set(selected());
          const candidates = [
            { x: 0, y: 0, width: parentBox.width, height: parentBox.height },
            ...active.components
              .filter(item => !item.hidden && item.id !== primary.id && !selectedSet.has(item.id) &&
                (item.parentId ?? null) === (primary.parentId ?? null) && item.frame)
              .map(item => item.frame)
          ];
          const containerEl = parentObj ? currentModels.get(parentObj.id)?.getEl() : root()?.getEl();
          snapContext = { width: primary.frame.width, height: primary.frame.height, candidates, containerEl };
        }
      }
    }
  });
  editor.on('component:drag', ({ target }) => {
    if (!free() || !snapContext || !target) return;
    const css = target.getStyle();
    const x = numberFromStyle(css, 'left');
    const y = numberFromStyle(css, 'top');
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const { dx, dy, guides } = computeSnap({ x, y, width: snapContext.width, height: snapContext.height },
      snapContext.candidates, { threshold: 5 });
    if (dx || dy) {
      target.addStyle({
        left: Math.round((x + dx) * 10) / 10 + 'px',
        top: Math.round((y + dy) * 10) / 10 + 'px'
      });
    }
    snapOverlay?.show(snapContext.containerEl, guides);
  });
  editor.on('component:drag:end', ({ target, event, cancelled }) => {
    const moving = moveMembers;
    const isAltDup = altDuplicate;
    moveMembers = null;
    altDuplicate = false;
    snapContext = null;
    snapOverlay?.clear();
    hooks.onBusy(false);
    const state = layer(modelId(target));
    if (drawing || cancelled || !state || layerLocked(state.id)) return;
    if (isAltDup && free() && event) {
      setTimeout(() => editor.getModel().unset('_cmpDrag'), 0);
      const frame = currentFrame(target, state.frame);
      const dx = frame.x - state.frame.x;
      const dy = frame.y - state.frame.y;
      const items = moving?.some(item => item.id === state.id) ? moving : [state];
      previewFrames(items.map(item => ({ id: item.id, frame: item.frame })));
      if (dx || dy) hooks.onAltDuplicate?.(items, dx, dy);
      return;
    }
    const targetLayer = dropTarget(target);
    if (!targetLayer) return;
    const wasParent = state.parentId ?? null;
    const wasIndex = objectSiblings(active, state).indexOf(state);
    if (targetLayer.parentId !== wasParent || targetLayer.index !== wasIndex) {
      hooks.onTreeMove(state.id, targetLayer.parentId, targetLayer.index, targetLayer.layerId);
      return;
    }
    if (!free() || !event) return;
    // GrapesJS 0.23.9 suppresses the synthetic click after an absolute drag.
    // If the browser emits no click, clear the flag before the next real one.
    setTimeout(() => editor.getModel().unset('_cmpDrag'), 0);
    const frame = currentFrame(target, state.frame);
    const dx = frame.x - state.frame.x;
    const dy = frame.y - state.frame.y;
    if (!dx && !dy) return;
    const items = moving?.some(item => item.id === state.id) ? moving : [state];
    hooks.onFrames(items.map(item => ({ id: item.id, frame: {
      x: clamp(item.frame.x + dx, FRAME_LIMITS.x), y: clamp(item.frame.y + dy, FRAME_LIMITS.y)
    } })));
  });
  editor.on('component:resize:start', () => hooks.onBusy(true));
  editor.on('component:resize:end', ({ component, moved }) => {
    hooks.onBusy(false);
    const state = layer(modelId(component));
    if (drawing || !free() || !state || layerLocked(state.id) || moved === false) return;
    const frame = currentFrame(component, state.frame, state);
    if (Object.keys(frame).some(key => frame[key] !== state.frame[key])) hooks.onFrames([{ id: state.id, frame }]);
  });
  editor.on('layer:component', model => {
    const state = layer(modelId(model));
    if (!state || drawing || surfacePlane(active, planeOf(active, state))?.hidden) return;
    const hidden = !editor.Layers.isVisible(model);
    if (hidden !== Boolean(state.hidden)) hooks.onVisibility(state.id, hidden);
  });
  editor.on('component:styleUpdate', (model, { style } = {}) => {
    const state = layer(modelId(model));
    if (!state || state.kind === 'instance' || drawing || layerLocked(state.id) || style?.__p !== false) return;
    const patch = {};
    for (const key of editableStyles(state.kind, free())) {
      if (!Object.hasOwn(style, key)) continue;
      const next = String(style[key] ?? '').trim();
      if (next === (state.style?.[key] ?? '')) continue;
      if (next && !STYLE_RULES[key].test(next)) {
        hooks.onStyleError(key, next);
        return;
      }
      patch[key] = next || null;
    }
    if (Object.keys(patch).length) hooks.onStyle(state.id, patch);
  });

  function openContextMenu(event, doc) {
    if (!active) return;
    event.preventDefault();
    event.stopPropagation();
    const frame = doc?.defaultView?.frameElement;
    if (!frame) {
      hooks.onContextMenu({ x: event.clientX, y: event.clientY });
      return;
    }

    const bounds = frame.getBoundingClientRect();
    // GrapesJS lets ordinary pointer events pass through locked objects and inputs.
    doc.documentElement.classList.add('ws-context-pick');
    const hit = doc.elementFromPoint(event.clientX, event.clientY) ?? event.target;
    doc.documentElement.classList.remove('ws-context-pick');
    const id = hit.closest?.('[data-ws-id]')?.getAttribute('data-ws-id');
    const board = root()?.getEl();
    const boardBounds = board?.getBoundingClientRect();
    const point = board?.contains(hit) && boardBounds ? {
      x: event.clientX - boardBounds.left - board.clientLeft,
      y: event.clientY - boardBounds.top - board.clientTop
    } : undefined;
    hooks.onContextMenu({
      id, point,
      x: bounds.left + (event.clientX + frame.clientLeft) * (bounds.width / frame.offsetWidth || 1),
      y: bounds.top + (event.clientY + frame.clientTop) * (bounds.height / frame.offsetHeight || 1)
    });
  }

  mount.closest('.stage-area').addEventListener('contextmenu', openContextMenu);

  function startInlineEdit(id, elTarget, doc) {
    const state = layer(id);
    if (!state || layerLocked(id) || hooks.isBusy() || inlineEditor) return;
    if (!['text', 'button', 'card', 'check'].includes(state.kind)) return;
    const box = elTarget.getBoundingClientRect();
    if (box.width < 8 || box.height < 8) return;
    const cs = doc.defaultView.getComputedStyle(elTarget);
    const input = doc.createElement('textarea');
    input.className = 'ws-inline-editor';
    input.value = state.text;
    input.maxLength = 3000;
    Object.assign(input.style, {
      left: box.left + 'px',
      top: box.top + 'px',
      width: Math.max(80, box.width) + 'px',
      height: Math.max(32, box.height) + 'px',
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
      textAlign: cs.textAlign,
      color: cs.color,
      backgroundColor: state.kind === 'text' ? active.canvas.background : cs.backgroundColor,
      padding: state.kind === 'check' ? '4px 8px' : cs.padding,
      borderRadius: cs.borderRadius
    });
    inlineEditor = input;
    hooks.onBusy(true);
    doc.body.append(input);
    input.focus();
    input.select();

    let done = false;
    function finish(save) {
      if (done) return;
      done = true;
      const next = input.value;
      input.remove();
      inlineEditor = null;
      hooks.onBusy(false);
      if (save && next !== state.text) hooks.onTextEdit?.(state.id, next);
    }
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey || (!event.shiftKey && ['button', 'check'].includes(state.kind)))) {
        event.preventDefault();
        finish(true);
      }
    });
  }

  function setSpacePan(activeState, doc) {
    if (spacePressed === activeState) return;
    spacePressed = activeState;
    mount.classList.toggle('ws-pan-ready', spacePressed);
    doc?.documentElement?.classList.toggle('ws-pan-ready', spacePressed);
    if (!spacePressed) {
      panDrag = null;
      mount.classList.remove('ws-panning');
      doc?.documentElement?.classList.remove('ws-panning');
    }
  }

  function isEditableTarget(target) {
    return Boolean(target?.closest?.('input, textarea, select, [contenteditable=true]'));
  }

  function bindFrame() {
    const doc = editor.Canvas.getDocument();
    if (!doc || frameDocs.has(doc)) return;
    frameDocs.add(doc);
    snapOverlay = createSnapOverlay(doc);
    doc.addEventListener('scroll', () => hooks.onGeometry(), true);
    doc.defaultView.addEventListener('resize', () => hooks.onGeometry());
    doc.addEventListener('contextmenu', event => openContextMenu(event, doc), true);
    doc.addEventListener('pointerdown', hooks.onDismissContextMenu, true);
    doc.addEventListener('dblclick', event => {
      const element = event.target.closest?.('[data-ws-id]');
      const id = element?.getAttribute('data-ws-id');
      if (id) {
        event.preventDefault();
        event.stopPropagation();
        startInlineEdit(id, element, doc);
      }
    }, true);
    doc.addEventListener('mousedown', event => {
      if (event.button !== 0 || hooks.isBusy() || inlineEditor) return;
      if (spacePressed && free()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        panDrag = { sx: event.screenX, sy: event.screenY, coords: editor.Canvas.getCoords() };
        doc.documentElement.classList.add('ws-panning');
        return;
      }
      if (!free() || event.shiftKey || event.metaKey || event.ctrlKey) {
        if (free() && !event.target.closest?.('[data-ws-id]') && event.shiftKey) {
          // Shift+marquee on background starts additive marquee
        } else {
          return;
        }
      }
      const element = event.target.closest?.('[data-ws-id]');
      if (!element) {
        const box = doc.createElement('div');
        box.className = 'ws-marquee';
        doc.body.append(box);
        marqueeDrag = {
          doc,
          startX: event.clientX,
          startY: event.clientY,
          additive: event.shiftKey,
          el: box,
          moved: false
        };
        return;
      }
      if (event.shiftKey) return;
      const id = element.getAttribute('data-ws-id');
      if (!id || layerLocked(id)) return;
      const hitObj = layer(id);
      if (hitObj?.parentId && layer(hitObj.parentId)?.autoLayout) return;
      const selection = selected();
      let dragId = id;
      for (let object = layer(id); object; object = layer(object.parentId)) {
        if (selection.includes(object.id)) {
          dragId = object.id;
          break;
        }
      }
      directDrag = { id: dragId, x: event.clientX, y: event.clientY, start: event, alt: event.altKey };
    }, true);
    doc.addEventListener('mousemove', event => {
      if (blockDrag) pointerDrop = { x: event.clientX, y: event.clientY };
      if (panDrag && (event.buttons & 1)) {
        editor.Canvas.setCoords(
          panDrag.coords.x + (event.screenX - panDrag.sx),
          panDrag.coords.y + (event.screenY - panDrag.sy)
        );
        hooks.onGeometry();
        return;
      }
      if (marqueeDrag && (event.buttons & 1)) {
        const left = Math.min(marqueeDrag.startX, event.clientX);
        const top = Math.min(marqueeDrag.startY, event.clientY);
        const width = Math.abs(event.clientX - marqueeDrag.startX);
        const height = Math.abs(event.clientY - marqueeDrag.startY);
        if (width > 4 || height > 4) marqueeDrag.moved = true;
        Object.assign(marqueeDrag.el.style, {
          left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px',
          display: marqueeDrag.moved ? 'block' : 'none'
        });
        return;
      }
      if (!directDrag || !(event.buttons & 1)) return;
      if (Math.hypot(event.clientX - directDrag.x, event.clientY - directDrag.y) < 4) return;
      const model = currentModels.get(directDrag.id);
      if (model) {
        if (!selected().includes(directDrag.id)) editor.select(model);
        if (editor.getSelected() !== model) {
          const others = selected().filter(id => id !== directDrag.id);
          select([...others, directDrag.id], true);
        }
        editor.runCommand('tlb-move', { target: editor.getSelectedAll(), event: directDrag.start });
      }
      directDrag = null;
    }, true);
    doc.addEventListener('mouseup', event => {
      if (blockDrag) pointerDrop = { x: event.clientX, y: event.clientY };
      if (panDrag) {
        panDrag = null;
        doc.documentElement.classList.remove('ws-panning');
      }
      if (marqueeDrag) {
        const current = marqueeDrag;
        marqueeDrag = null;
        const rect = current.el.getBoundingClientRect();
        current.el.remove();
        if (current.moved && rect.width > 4 && rect.height > 4) {
          const hits = [];
          for (const [id, model] of currentModels) {
            if (layerLocked(id)) continue;
            const obj = layer(id);
            if (!obj || obj.hidden) continue;
            const el = model.getEl();
            const r = el?.getBoundingClientRect();
            if (!r || r.width < 1 || r.height < 1) continue;
            const overlap = !(r.right < rect.left || r.left > rect.right || r.bottom < rect.top || r.top > rect.bottom);
            if (overlap) hits.push(id);
          }
          // Prefer top-level matching items or leaves avoiding selecting both parent and its own child when parent is fully inside
          const hitSet = new Set(hits);
          const filtered = hits.filter(id => {
            for (let p = layer(layer(id)?.parentId); p; p = layer(p.parentId)) {
              if (hitSet.has(p.id)) return false;
            }
            return true;
          });
          const next = current.additive ? [...new Set([...selected(), ...filtered])] : filtered;
          if (next.length || !current.additive) select(next, true);
        }
      }
      directDrag = null;
    }, true);
    doc.addEventListener('wheel', event => {
      if (!free()) {
        event.stopPropagation();
        return;
      }
      if (event.metaKey || event.ctrlKey) {
        event.preventDefault();
        event.stopPropagation();
        zoom(event.deltaY < 0 ? 10 : -10);
      }
    }, { capture: true, passive: false });
    doc.addEventListener('keydown', event => {
      if (event.code === 'Space' && !isEditableTarget(event.target) && free() && !inlineEditor) {
        event.preventDefault();
        setSpacePan(true, doc);
        return;
      }
      hooks.onKeyDown(event);
    }, true);
    doc.addEventListener('keyup', event => {
      if (event.code === 'Space') setSpacePan(false, doc);
    }, true);
  }
  window.addEventListener('keydown', event => {
    if (event.code === 'Space' && !isEditableTarget(event.target) && free() && !inlineEditor) {
      setSpacePan(true, editor.Canvas.getDocument());
    }
  });
  window.addEventListener('keyup', event => {
    if (event.code === 'Space') setSpacePan(false, editor.Canvas.getDocument());
  });
  window.addEventListener('blur', () => {
    setSpacePan(false, editor.Canvas.getDocument());
    if (marqueeDrag) { marqueeDrag.el.remove(); marqueeDrag = null; }
  });
  editor.on('canvas:frame:load:body', bindFrame);
  editor.on('load', () => {
    bindFrame();
    mount.querySelector('.gjs-cv-canvas')?.addEventListener('wheel', event => {
      if (!free()) {
        event.stopImmediatePropagation();
      } else {
        autoFit = false;
        if (event.metaKey || event.ctrlKey) {
          event.preventDefault();
          event.stopImmediatePropagation();
          zoom(event.deltaY < 0 ? 10 : -10);
        }
      }
    }, { capture: true, passive: false });
    const blocks = document.getElementById('drag-blocks').querySelectorAll('.gjs-block');
    blocks.forEach((block, index) => {
      block.tabIndex = 0;
      block.setAttribute('role', 'button');
      block.setAttribute('aria-label', '插入' + Object.values(LAYERS)[index].name);
      block.onkeydown = event => {
        if (['Enter', ' '].includes(event.key)) {
          event.preventDefault();
          block.click();
        }
      };
    });
    hooks.onReady();
  });

  function captureFlow() {
    const board = root()?.getEl();
    const main = board?.getBoundingClientRect();
    if (!main) return null;
    const frames = {};
    for (const [id, model] of currentModels) {
      const element = model.getEl();
      const box = element?.getBoundingClientRect();
      const container = model.parent().getEl();
      const parent = container.getBoundingClientRect();
      if (!box || box.width < 4 || box.height < 4) continue;
      frames[id] = { x: Math.round(box.x - parent.x - container.clientLeft), y: Math.round(box.y - parent.y - container.clientTop),
        width: Math.ceil(box.width), height: Math.ceil(box.height) };
    }
    const title = board.querySelector('.ws-page-title')?.getBoundingClientRect();
    const titleFrame = title ? { x: Math.round(title.x - main.x), y: Math.round(title.y - main.y),
      width: Math.ceil(title.width), height: Math.max(20, Math.ceil(title.height)) } : null;
    return { frames, titleFrame, canvas: { width: clamp(Math.round(main.width), [120, 4096]),
      height: clamp(Math.ceil(Math.max(480, board.scrollHeight)), [120, 4096]) } };
  }

  function objectBounds(id) {
    const element = currentModels.get(id)?.getEl();
    const frame = editor.Canvas.getFrameEl();
    const bounds = element?.getBoundingClientRect();
    if (!frame || !bounds?.width || !bounds.height) return null;
    const viewport = frame.getBoundingClientRect();
    const sx = viewport.width / frame.offsetWidth;
    const sy = viewport.height / frame.offsetHeight;
    return {
      x: viewport.left + (bounds.right + frame.clientLeft) * sx,
      y: viewport.top + (bounds.top + bounds.height / 2 + frame.clientTop) * sy,
      viewport
    };
  }

  function previewFrames(changes) {
    const wasDrawing = drawing;
    drawing = true;
    try {
      for (const { id, frame } of changes) {
        const model = currentModels.get(id);
        if (!model || !frame) continue;
        const patch = {};
        if (frame.x !== undefined) patch.left = frame.x + 'px';
        if (frame.y !== undefined) patch.top = frame.y + 'px';
        if (Object.keys(patch).length) model.addStyle(patch);
      }
    } finally {
      drawing = wasDrawing;
    }
    hooks.onGeometry();
  }

  function artboardBounds() {
    const board = root()?.getEl();
    const frameEl = editor.Canvas.getFrameEl();
    if (!board || !frameEl) return null;
    const viewport = frameEl.getBoundingClientRect();
    const area = mount.closest('.stage-area')?.getBoundingClientRect();
    if (!area || !frameEl.offsetWidth) return null;
    const scale = viewport.width / frameEl.offsetWidth;
    return {
      left: viewport.left - area.left + frameEl.clientLeft * scale,
      top: viewport.top - area.top + frameEl.clientTop * scale,
      width: board.offsetWidth * scale,
      height: board.offsetHeight * scale,
      scale
    };
  }

  return {
    draw, select, zoom, captureFlow, layerLocked, objectBounds, previewFrames, artboardBounds,
    refreshStyle() { if (editor.getSelected()) editor.Styles.select(editor.getSelected()); },
    resetSelection() { select([], true); }
  };
}
