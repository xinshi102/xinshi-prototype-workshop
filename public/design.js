import { autoLayoutChildStyle, autoLayoutContainerStyle } from './auto-layout.js';

export const ACTIONABLE_KINDS = Object.freeze(['button', 'card', 'group', 'icon', 'image', 'shape', 'text', 'instance']);
export const OVERLAY_PRESENTATIONS = Object.freeze(['modal', 'drawer', 'sheet']);
export const HOVER_STYLE_KEYS = Object.freeze(['background-color', 'color', 'border-color', 'opacity', 'box-shadow']);

export const LAYERS = Object.freeze({
  button: { name: '按钮', icon: '▰', text: '新按钮', tag: 'button', className: 'ws-button', size: [132, 44] },
  text: { name: '文字', icon: 'Aa', text: '在这里输入文字', tag: 'p', className: 'ws-text', size: [240, 60] },
  card: { name: '卡片', icon: '▤', text: '卡片内容', tag: 'article', className: 'ws-card', size: [272, 112] },
  image: { name: '图片', icon: 'image', text: '图片占位', tag: 'div', className: 'ws-placeholder', size: [260, 160] },
  check: { name: '勾选框', icon: 'check', text: '勾选一项', tag: 'label', className: 'ws-check', size: [152, 36] },
  icon: { name: '图标', icon: 'spark', text: '', tag: 'div', className: 'ws-icon', size: [48, 48] },
  shape: { name: '形状', icon: '◻', text: '', tag: 'div', className: 'ws-shape', size: [144, 104] },
  input: { name: '输入框', icon: '▱', text: '', tag: 'input', className: 'ws-input', size: [240, 44] },
  group: { name: '容器', icon: 'layers', text: '', tag: 'div', className: 'ws-group', size: [288, 210] }
});

export const DEFAULT_FILL = '#ffffff';
export const SIZE_LIMIT = 8192;
export const ARTBOARD_LIMIT = 4096;
export const MIN_ARTBOARD = 120;
export const FRAME_LIMITS = Object.freeze({
  x: [-SIZE_LIMIT, SIZE_LIMIT], y: [-SIZE_LIMIT, SIZE_LIMIT],
  width: [4, SIZE_LIMIT], height: [4, SIZE_LIMIT]
});

const LENGTH = /^(?:0|-?\d+(?:\.\d+)?(?:px|%|em|rem|vw|vh))$/i;
const DIMENSION = /^(?:auto|none|0|\d+(?:\.\d+)?(?:px|%|em|rem|vw|vh))$/i;
const COLOR_PART = '(?:#[0-9a-f]{3,8}|rgba?\\( *[\\d.%]+ *, *[\\d.%]+ *, *[\\d.%]+(?: *, *[\\d.%]+)? *\\)|hsla?\\( *-?[\\d.]+ *, *[\\d.]+% *, *[\\d.]+%(?: *, *[\\d.]+)? *\\)|[a-z]+)';
export const COLOR = new RegExp('^' + COLOR_PART + '$', 'i');
const LENGTH_GROUP = /^(?:\d+(?:\.\d+)?(?:px|%|em|rem)?)(?: \d+(?:\.\d+)?(?:px|%|em|rem)?){0,3}$/;
const SHADOW = new RegExp('^(?:none|unset|(?:inset )?(?:-?\\d+(?:\\.\\d+)?(?:px)? +){2,4}' + COLOR_PART +
  '(?: *, *(?:inset )?(?:-?\\d+(?:\\.\\d+)?(?:px)? +){2,4}' + COLOR_PART + ')*)$', 'i');

export const STYLE_RULES = Object.freeze({
  width: DIMENSION, height: DIMENSION,
  'background-color': COLOR, color: COLOR, 'border-color': COLOR,
  'border-width': LENGTH_GROUP, 'border-radius': LENGTH_GROUP,
  'border-style': /^(none|solid|dashed|dotted|double|groove|ridge|inset|outset)$/,
  'padding-top': DIMENSION, 'padding-right': DIMENSION, 'padding-bottom': DIMENSION, 'padding-left': DIMENSION,
  'font-family': /^[^<>{};()\\`\[\]\/]{1,120}$/,
  'font-size': DIMENSION, 'font-weight': /^(normal|bold|bolder|lighter|[1-9]\d{0,2}|1000)$/,
  'letter-spacing': LENGTH, 'line-height': /^(?:normal|\d+(?:\.\d+)?(?:px|%|em|rem)?)$/,
  'text-align': /^(left|center|right|justify|start|end)$/,
  'font-style': /^(normal|italic|oblique)$/,
  'text-decoration': /^(none|underline|line-through|overline)$/,
  rotate: /^-?\d{1,4}(?:\.\d+)?deg$/,
  opacity: /^(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)$/,
  'box-shadow': SHADOW, overflow: /^(visible|hidden|auto|scroll|clip)$/,
  'object-fit': /^(contain|cover|fill|none|scale-down)$/,
  'backdrop-filter': /^(?:none|blur\(\d+(?:\.\d+)?px\))$/i,
  'text-overflow': /^(clip|ellipsis)$/,
  'white-space': /^(normal|nowrap|pre-wrap)$/,
  'background-image': new RegExp('^(?:none|linear-gradient\\( *(?:(?:-?\\d+(?:\\.\\d+)?deg|to (?:top|bottom|left|right)(?: (?:top|bottom|left|right))?) *, *)?' +
    COLOR_PART + '(?: +\\d+(?:\\.\\d+)?%)?(?: *, *' + COLOR_PART + '(?: +\\d+(?:\\.\\d+)?%)?){1,5} *\\))$', 'i')
});

const common = ['background-color', 'border-color', 'border-style', 'border-width', 'border-radius', 'opacity',
  'box-shadow', 'backdrop-filter', 'width', 'height', 'overflow', 'rotate'];
const padding = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'];
const typeStyle = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height',
  'letter-spacing', 'text-align', 'text-decoration'];
export function editableStyles(kind, free) {
  const fields = [...common];
  if (kind !== 'image' && kind !== 'shape') fields.push(...padding);
  if (['button', 'text', 'card', 'check', 'input'].includes(kind)) fields.push(...typeStyle);
  if (kind === 'icon') fields.push('color');
  if (kind === 'image') fields.push('object-fit');
  return free ? fields.filter(field => field !== 'width' && field !== 'height') : fields;
}

export function defaultCanvas(kind, layout) {
  return kind === 'overlay'
    ? { width: 440, height: 360, background: DEFAULT_FILL }
    : { width: layout === 'flow' ? 750 : 960, height: 680, background: DEFAULT_FILL };
}

export function layerBounds(kind, board, index = 0) {
  const [width, height] = LAYERS[kind].size;
  const [w, h] = [Math.min(width, Math.max(4, board.width - 40)), Math.min(height, Math.max(4, board.height - 40))];
  const n = 28 + (index % 9) * 18;
  return { x: Math.max(0, Math.min(n, board.width - w - 12)), y: Math.max(0, Math.min(n, board.height - h - 12)), width: w, height: h };
}

export function childrenOf(surface, parentId = null) {
  return surface.components.filter(component => (component.parentId ?? null) === parentId);
}

export function layerName(component) {
  return component.name || component.text.trim().split('\n', 1)[0].slice(0, 28) || LAYERS[component.kind].name;
}

export function layerClass(component, hasAsset) {
  const { kind } = component;
  if (hasAsset) return 'ws-image';
  if (kind === 'text' && component.variant === 'heading') return 'ws-heading';
  if (kind === 'icon') return 'ws-icon ws-icon-' + component.iconSize;
  if (kind === 'shape' && component.shape === 'ellipse') return 'ws-shape ws-ellipse';
  return LAYERS[kind].className;
}

export function layerStyle(component, layout, parent = null) {
  const style = { ...component.style };
  if (layout === 'free') {
    if (parent?.autoLayout) {
      Object.assign(style, autoLayoutChildStyle(component, parent.autoLayout));
    } else {
      const { x, y, width, height } = component.frame;
      Object.assign(style, { position: 'absolute', left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
    }
  }
  if (component.kind === 'group' && component.autoLayout) {
    Object.assign(style, autoLayoutContainerStyle(component.autoLayout));
  }
  if (component.hidden) style.display = 'none';
  return style;
}
