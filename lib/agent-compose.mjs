import { createHash } from 'node:crypto';
import { isId, MAX_BOARD_OBJECTS, MAX_OPERATIONS, WorkshopError } from './project.mjs';
import { ARTBOARD_LIMIT, MIN_ARTBOARD, childrenOf } from '../public/design.js';
import { effectiveSurface } from '../public/responsive.js';
import { planeOf } from '../public/stacking.js';
import { BASE_LAYER_ID } from './layer-ops.mjs';
import { ICONS } from '../public/icons.js';

const ID_PATTERN = '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$';
const HEX_PATTERN = '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$';
const idSchema = { type: 'string', pattern: ID_PATTERN };
const textSchema = (maxLength, description) => ({ type: 'string', minLength: 1, maxLength, description });
const choice = (values, description) => ({ type: 'string', enum: values, description });
const list = (items, minItems = 0) => ({ type: 'array', minItems, items });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });

const actionObjectSchema = object({
  kind: choice(['navigate', 'openOverlay', 'back', 'closeOverlay', 'setVariant', 'showToast'],
    '页面跳转、打开弹层、返回、关闭当前弹层、切换组件变体或弹出轻量提示'),
  targetId: { type: ['string', 'null'], pattern: ID_PATTERN, description: '跳转/打开弹层填写画板 ID；切换变体填写实例 ID 或 self' },
  variantId: { ...idSchema, description: 'setVariant 的目标变体 ID（默认为 base）' },
  message: textSchema(160, 'showToast 弹出的提示文字'),
  tone: choice(['neutral', 'success', 'warning'], 'showToast 提示样式')
}, ['kind']);

const actionSchema = object({
  text: textSchema(80, '按钮可见名称'),
  action: actionObjectSchema,
  weight: choice(['primary', 'secondary'], '按钮优先级。省略时每组首个按钮使用主样式')
}, ['text', 'action']);

const heroSchema = object({
  eyebrow: textSchema(70, '标题上方的栏目名或内容分类'),
  title: textSchema(150, '可编辑的大标题，省略 hero 时使用画板名称'),
  summary: textSchema(450, '主标题下面的一段说明'),
  assetId: idSchema,
  imageAlt: textSchema(120, '本地图片的替代文字'),
  actions: list(actionSchema)
}, ['title']);

const fieldSchema = object({
  kind: choice(['text', 'check'], '文字输入或勾选项'),
  label: textSchema(105, '可见标签和输入控件的可访问名称'),
  placeholder: textSchema(105, '文字输入的占位提示'),
  checked: { type: 'boolean' }
}, ['kind', 'label']);

const splitPaneSchema = object({
  title: textSchema(90, '分栏标题'),
  body: textSchema(450, '分栏说明文字'),
  items: list(object({
    title: textSchema(90, '条目名称'),
    body: textSchema(200, '条目说明')
  }, ['title', 'body']), 1),
  fields: list(fieldSchema, 1),
  actions: list(actionSchema)
}, ['title']);

const sectionSchema = object({
  kind: choice(['cards', 'detail', 'form', 'note', 'metrics', 'toolbar', 'table', 'tabs', 'timeline', 'split'],
    '卡片列表、正文、表单、提示、指标卡、工具栏、表格、交互标签页、时间线、双栏工作区'),
  title: textSchema(100, '区块标题'),
  body: textSchema(950, '正文、表单说明或提示文字'),
  phoneCards: choice(['stack', 'facts'], '手机卡片布局。facts 为紧凑的标签和内容行，桌面继续用卡片。'),
  cards: list(object({
    eyebrow: textSchema(55, '卡片的分类名称'),
    title: textSchema(90, '卡片标题'),
    body: textSchema(260, '卡片简述'),
    action: actionObjectSchema
  }, ['title', 'body']), 1),
  fields: list(fieldSchema, 1),
  actions: list(actionSchema),
  items: list(object({
    label: textSchema(45, 'metrics 指标名称'),
    value: textSchema(45, 'metrics 指标数值'),
    delta: textSchema(36, 'metrics 变化幅度'),
    tone: choice(['up', 'down', 'neutral'], 'metrics 趋势色调'),
    time: textSchema(40, 'timeline 时间节点'),
    title: textSchema(90, 'timeline 事件标题'),
    body: textSchema(220, 'timeline 事件说明'),
    badge: textSchema(30, 'timeline 状态标签')
  }), 1),
  searchPlaceholder: textSchema(80, 'toolbar 搜索框提示文字'),
  filters: list(textSchema(30, 'toolbar 筛选项标签'), 1),
  columns: list(textSchema(40, 'table 列标题'), 1),
  rows: list(object({
    cells: list(textSchema(120, 'table 单元格文本'), 1),
    badge: textSchema(30, '行状态标签'),
    badgeTone: choice(['neutral', 'success', 'warning', 'danger'], '行状态色调'),
    action: actionObjectSchema
  }, ['cells']), 1),
  tabs: list(object({
    id: idSchema,
    label: textSchema(40, '标签按钮文字'),
    summary: textSchema(240, '该标签页下的概览说明'),
    items: list(object({
      title: textSchema(90, '列表项标题'),
      body: textSchema(220, '列表项说明'),
      badge: textSchema(30, '标签')
    }, ['title', 'body']), 1)
  }, ['id', 'label']), 2),
  ratio: choice(['50-50', '35-65', '65-35'], 'split 双栏宽度比例'),
  left: splitPaneSchema,
  right: splitPaneSchema
}, ['kind']);

const navigationSchema = object({
  mode: choice(['topbar', 'sidebar', 'tabbar'], '全局导航形态：顶部栏、左侧栏或底部标签栏'),
  items: list(object({
    label: textSchema(36, '导航项名称'),
    targetId: idSchema,
    icon: choice(Object.keys(ICONS), '可选内置图标名')
  }, ['label', 'targetId']), 2)
}, ['mode', 'items']);

export const composeSchema = object({
  theme: choice(['paper', 'field', 'studio', 'signal', 'workbench', 'obsidian'],
    '白纸铅字(paper)、纸面绿(field)、明亮蓝(studio)、深色信号(signal)、效率工作台(workbench)或精密暗室(obsidian)。默认 field'),
  accent: { type: 'string', pattern: HEX_PATTERN, description: '可选的三位或六位十六进制主题色' },
  brand: textSchema(65, '用在页面顶部或导航栏的产品或团队名称'),
  startPageId: { ...idSchema, description: '指定起始页。已有内容的起始页默认保留' },
  extractComponents: { type: 'boolean', description: '是否自动把导航框架与 Tabs 抽成可复用主组件与变体（默认 true）' },
  navigation: navigationSchema,
  screens: list(object({
    id: idSchema,
    name: textSchema(120, '页面或弹层名称'),
    kind: choice(['page', 'overlay'], '页面或弹层。默认 page'),
    presentation: choice(['modal', 'drawer', 'sheet'], '弹层呈现形态：居中弹窗、右侧抽屉或底部抽屉'),
    hero: heroSchema,
    sections: list(sectionSchema)
  }, ['id', 'name']), 1)
}, ['screens']);

const SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
const SERIF = 'Georgia, "Songti SC", "Noto Serif CJK SC", serif';
const themes = {
  paper: {
    paper: '#ffffff', panel: '#fafafa', ink: '#111111', muted: '#666666', line: '#e4e4e7',
    accent: '#18181b', tint: '#f4f4f5', wash: '#ececee', artwork: '#f4f4f5', heading: SANS, icon: 'layers',
    success: '#16a34a', warning: '#d97706', danger: '#dc2626'
  },
  field: {
    paper: '#f6f5ed', panel: '#fffdf6', ink: '#202d26', muted: '#52675b', line: '#d8ded3',
    accent: '#286552', tint: '#e5ebda', wash: '#dddab9', artwork: '#dae7d5', heading: SERIF, icon: 'spark',
    success: '#1f7049', warning: '#a66213', danger: '#ab3b34'
  },
  studio: {
    paper: '#f3f5fa', panel: '#ffffff', ink: '#202c46', muted: '#52617d', line: '#d9e1f1',
    accent: '#315ebe', tint: '#e2eafa', wash: '#e7ddfb', artwork: '#dfeafe', heading: SANS, icon: 'layers',
    success: '#1d754e', warning: '#aa6612', danger: '#b73b35'
  },
  signal: {
    paper: '#141a29', panel: '#1c2537', ink: '#eef3f8', muted: '#b0bed1', line: '#364259',
    accent: '#d5eb8a', tint: '#253845', wash: '#384b60', artwork: '#28364c', heading: SANS, icon: 'spark',
    success: '#63d69b', warning: '#efc05e', danger: '#f37d75'
  },
  workbench: {
    paper: '#fafafa', panel: '#ffffff', ink: '#111827', muted: '#6b7280', line: '#e5e7eb',
    accent: '#18181b', tint: '#f3f4f6', wash: '#e5e7eb', artwork: '#f3f4f6', heading: SANS, icon: 'layers',
    success: '#16a34a', warning: '#d97706', danger: '#dc2626'
  },
  obsidian: {
    paper: '#111418', panel: '#181c23', ink: '#edf1f6', muted: '#95a2b3', line: '#2a313d',
    accent: '#5ca4ff', tint: '#1f2836', wash: '#252e3c', artwork: '#1d2738', heading: SANS, icon: 'spark',
    success: '#49c98f', warning: '#eab04c', danger: '#f07167'
  }
};

const frame = (x, y, width, height) => ({ x, y, width, height });
const px = value => value + 'px';
const asRecord = value => value && typeof value === 'object' && !Array.isArray(value);

function invalid(path, message) {
  throw new WorkshopError(path + ' · ' + message, 400, { path, message });
}

function ensure(condition, path, message) {
  if (!condition) invalid(path, message);
}

function checkSchema(value, schema, path) {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  ensure(types.includes(type), path, '类型无效');
  if (type === 'object') {
    for (const name of schema.required) ensure(Object.hasOwn(value, name), path + '.' + name, '缺少属性');
    for (const [name, inner] of Object.entries(value)) {
      ensure(Object.hasOwn(schema.properties, name), path + '.' + name, '未知属性');
      checkSchema(inner, schema.properties[name], path + '.' + name);
    }
  } else if (type === 'array') {
    ensure(value.length >= schema.minItems, path, '至少需要 ' + schema.minItems + ' 项');
    value.forEach((item, index) => checkSchema(item, schema.items, path + '[' + index + ']'));
  } else if (type === 'string') {
    if (schema.enum) ensure(schema.enum.includes(value), path, '请选择 ' + schema.enum.join('、'));
    if (schema.pattern) ensure(new RegExp(schema.pattern).test(value), path, '格式无效');
    if (schema.minLength) ensure(value.trim().length >= schema.minLength, path, '请填写内容');
    if (schema.maxLength) ensure(value.length <= schema.maxLength, path, '最多 ' + schema.maxLength + ' 个字符');
  }
}

function verifyActionSpec(action, path, screen, kindAt) {
  const { kind, targetId, message } = action;
  if (kind === 'navigate' || kind === 'openOverlay') {
    const goal = kind === 'navigate' ? 'page' : 'overlay';
    ensure(kindAt(targetId) === goal, path + '.targetId', kind === 'navigate' ? '目标页面不存在' : '目标弹层不存在');
    ensure(targetId !== screen.id, path + '.targetId', '请选择另一个画板');
  } else if (kind === 'showToast') {
    ensure(targetId == null, path + '.targetId', '提示动作无需目标');
    ensure(typeof message === 'string' && message.trim().length > 0, path + '.message', '请填写提示文字');
  } else if (kind === 'setVariant') {
    ensure(typeof targetId === 'string' && targetId.length > 0, path + '.targetId', '请指定要切换变体的实例');
  } else {
    ensure(targetId == null, path + '.targetId', '此动作无需目标');
    if (kind === 'closeOverlay') ensure(screen.kind === 'overlay', path, '关闭弹层动作须放在弹层里');
  }
}

function verifyBrief(project, brief) {
  checkSchema(brief, composeSchema, 'brief');
  const existing = new Map(project.surfaces.map(surface => [surface.id, surface]));
  const created = new Map();
  const definitionIds = new Set(project.definitions.map(definition => definition.id));
  const assets = new Set(project.assets.map(asset => asset.id));
  brief.screens.forEach((screen, index) => {
    const path = 'brief.screens[' + index + ']';
    const found = existing.get(screen.id);
    const kind = screen.kind ?? 'page';
    ensure(!created.has(screen.id), path + '.id', '画板 ID 重复');
    ensure(!definitionIds.has(screen.id), path + '.id', '该 ID 已用于主组件');
    ensure(!found || found.kind === kind, path + '.kind', '已有画板的类型与简报不一致');
    ensure(!found?.components.length, path + '.id', '此画板已有内容。换一个画板 ID 可以保留现有设计');
    ensure(screen.presentation === undefined || kind === 'overlay', path + '.presentation', '只有弹层支持展示形态');
    created.set(screen.id, kind);
    if (screen.hero?.assetId) ensure(assets.has(screen.hero.assetId), path + '.hero.assetId', '找不到这个本地图片');
    if (screen.hero?.imageAlt) ensure(screen.hero.assetId, path + '.hero.imageAlt', '请同时提供本地图片 ID');
    for (const [i, section] of (screen.sections ?? []).entries()) {
      const before = path + '.sections[' + i + ']';
      const { kind: type, cards, fields, title, body, actions, phoneCards, items, columns, rows, tabs, left, right } = section;
      ensure(type === 'cards' ? cards?.length : cards === undefined, before + '.cards',
        type === 'cards' ? '请至少提供一张卡片' : '仅卡片区块使用 cards');
      ensure(type === 'form' ? fields?.length : fields === undefined, before + '.fields',
        type === 'form' ? '请至少提供一个表单控件' : '仅表单区块使用 fields');
      ensure(phoneCards === undefined || type === 'cards', before + '.phoneCards', '仅卡片区块使用手机卡片布局');
      if (type === 'metrics') {
        ensure(items?.length, before + '.items', '请至少提供一个指标项');
        items.forEach((item, k) => {
          ensure(typeof item.label === 'string' && typeof item.value === 'string', before + `.items[${k}]`, '指标项需要 label 和 value');
        });
      } else if (type === 'timeline') {
        ensure(items?.length, before + '.items', '请至少提供一个时间线节点');
        items.forEach((item, k) => {
          ensure(typeof item.time === 'string' && typeof item.title === 'string', before + `.items[${k}]`, '时间线需要 time 和 title');
        });
      } else {
        ensure(items === undefined, before + '.items', '仅指标卡或时间线使用 items');
      }
      if (type === 'table') {
        ensure(columns?.length && rows?.length, before, '表格区块需要 columns 和 rows');
        rows.forEach((row, k) => ensure(row.cells.length <= columns.length, before + `.rows[${k}].cells`, '单元格数不能超过列数'));
      } else {
        ensure(columns === undefined && rows === undefined, before, '仅表格区块使用 columns 和 rows');
      }
      if (type === 'tabs') {
        ensure(tabs?.length >= 2, before + '.tabs', '标签页至少需要 2 个标签');
        const tabIds = new Set();
        tabs.forEach((tab, k) => {
          ensure(!tabIds.has(tab.id), before + `.tabs[${k}].id`, '标签 ID 重复');
          tabIds.add(tab.id);
        });
      } else {
        ensure(tabs === undefined, before + '.tabs', '仅标签页区块使用 tabs');
      }
      if (type === 'split') {
        ensure(left && right, before, '双栏区块需要 left 和 right');
      } else {
        ensure(left === undefined && right === undefined, before, '仅双栏区块使用 left 和 right');
      }
      ensure(title || body || cards?.length || fields?.length || actions?.length || items?.length || rows?.length || tabs?.length || left || section.searchPlaceholder || section.filters?.length,
        before, '区块需要实际内容');
      for (const [fieldIndex, field] of (fields ?? []).entries()) {
        const label = before + '.fields[' + fieldIndex + ']';
        ensure(field.kind === 'text' ? field.checked === undefined : field.placeholder === undefined, label,
          field.kind === 'text' ? '文字输入无勾选状态' : '勾选项不使用占位提示');
      }
    }
  });
  const kindAt = id => created.get(id) ?? existing.get(id)?.kind;
  if (brief.startPageId) ensure(kindAt(brief.startPageId) === 'page', 'brief.startPageId', '起始页必须是已有或简报中的页面');
  if (brief.navigation) {
    ensure(brief.navigation.items.length <= 6, 'brief.navigation.items', '导航栏最多 6 项');
    brief.navigation.items.forEach((item, index) => {
      ensure(kindAt(item.targetId) === 'page', `brief.navigation.items[${index}].targetId`, '导航目标必须是已有或简报中的页面');
    });
  }
  for (const [i, screen] of brief.screens.entries()) {
    const screenPath = 'brief.screens[' + i + ']';
    const groups = [['hero', screen.hero], ...(screen.sections ?? []).map((section, j) => ['sections[' + j + ']', section])];
    for (const [key, group] of groups) {
      for (const [j, button] of (group?.actions ?? []).entries()) {
        verifyActionSpec(button.action, screenPath + '.' + key + '.actions[' + j + '].action', screen, kindAt);
      }
      for (const [j, card] of (group?.cards ?? []).entries()) {
        if (card.action) verifyActionSpec(card.action, screenPath + '.' + key + '.cards[' + j + '].action', screen, kindAt);
      }
      for (const [j, row] of (group?.rows ?? []).entries()) {
        if (row.action) verifyActionSpec(row.action, screenPath + '.' + key + '.rows[' + j + '].action', screen, kindAt);
      }
    }
  }
  ensure(new Set([...existing.keys(), ...created.keys()]).size <= 48, 'brief.screens', '工程最多支持 48 个页面和弹层');
  return existing;
}

function rgb(hex) {
  const value = hex.slice(1);
  const full = value.length === 3 ? Array.from(value, digit => digit + digit).join('') : value;
  return full.match(/../g).map(channel => Number.parseInt(channel, 16));
}
function mix(left, right, ratio) {
  const pixels = rgb(right);
  return '#' + rgb(left).map((channel, i) => Math.round(channel * (1 - ratio) + pixels[i] * ratio).toString(16).padStart(2, '0')).join('');
}
function luminance(hex) {
  return rgb(hex).map(x => x / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
}
function contrast(left, right) {
  const one = luminance(left);
  const two = luminance(right);
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}
function paletteFor(brief) {
  const theme = themes[brief.theme ?? 'field'];
  const accent = brief.accent || theme.accent;
  const dark = luminance(theme.paper) < 0.25;
  return {
    ...theme, accent, dark,
    accentInk: contrast(accent, theme.paper) >= 4.5 ? accent : theme.ink,
    onAccent: contrast('#ffffff', accent) >= contrast('#080e13', accent) ? '#ffffff' : '#080e13',
    artwork: brief.accent ? mix(theme.artwork, accent, 0.18) : theme.artwork,
    rowHover: mix(theme.panel, accent, dark ? 0.16 : 0.06),
    pillSuccessBg: mix(theme.panel, theme.success, dark ? 0.22 : 0.12),
    pillWarningBg: mix(theme.panel, theme.warning, dark ? 0.22 : 0.12),
    pillDangerBg: mix(theme.panel, theme.danger, dark ? 0.22 : 0.12)
  };
}

function add(layers, key, kind, name, bounds, props = {}) {
  const node = { key, kind, name, frame: bounds, ...props };
  layers.push(node);
  return node;
}

function estimatedWidth(value, size) {
  return Array.from(value).reduce((units, char) => {
    if (/\s/.test(char)) return units + 0.35;
    if (/[ilI.,:;!|'\x60]/.test(char)) return units + 0.32;
    if (/[MWmw@#%&]/.test(char)) return units + 0.87;
    return units + (/^[\x20-\x7e]$/.test(char) ? 0.63 : 1.04);
  }, 0) * size;
}

function wrapCount(line, columns, size) {
  let rows = 1;
  let used = 0;
  for (const part of line.match(/[A-Za-z0-9]+|\s+|[^\x00-\x7f]|[^\s]/gu) ?? []) {
    const count = estimatedWidth(part, size);
    if (used && used + count > columns && part.trim()) { rows += 1; used = 0; }
    if (count > columns) {
      rows += Math.floor((count - 1) / columns);
      used = count % columns;
    } else {
      used += count;
    }
  }
  return rows;
}

function textHeight(value, width, size, leading) {
  const columns = Math.max(1, width * 0.94);
  const rows = value.split('\n').reduce((sum, line) => sum + wrapCount(line, columns, size), 0);
  return Math.ceil(rows * size * leading + Math.max(4, size * 0.1));
}

function text(layers, key, parentKey, name, value, x, y, w, typography, extra = {}) {
  const { size, leading = 1.4, color, weight = 400, family = SANS, tracking, heading = false, align } = typography;
  const height = textHeight(value, w, size, leading);
  const style = {
    color, 'font-size': px(size), 'font-weight': String(weight), 'line-height': String(leading), 'font-family': family
  };
  if (tracking || heading) style['letter-spacing'] = tracking ?? '0px';
  if (align) style['text-align'] = align;
  const props = { parentKey, text: value, style, ...extra };
  if (heading) props.variant = 'heading';
  add(layers, key, 'text', name, frame(x, y, w, height), props);
  return height;
}

function shape(layers, key, parentKey, name, bounds, color, radius = 0, style = {}, ellipse = false) {
  return add(layers, key, 'shape', name, bounds, {
    parentKey, shape: ellipse ? 'ellipse' : 'rect',
    style: { 'background-color': color, 'border-radius': ellipse ? '50%' : px(radius), ...style }
  });
}

function actions(layers, key, parent, buttons, y, width, palette) {
  let x = 0;
  let row = 0;
  buttons.forEach((spec, index) => {
    const primary = spec.weight ? spec.weight === 'primary' : index === 0;
    const w = Math.min(width, Math.max(124, Math.ceil(estimatedWidth(spec.text, 15) + 34)));
    if (x > 0 && x + w > width) {
      y += row + 10;
      x = 0;
      row = 0;
    }
    const h = Math.max(46, textHeight(spec.text, w - 28, 15, 1.22) + 20);
    add(layers, key + '-action-' + (index + 1), 'button', spec.text, frame(x, y, w, h), {
      parentKey: parent, text: spec.text, action: spec.action,
      hoverStyle: { 'background-color': primary ? mix(palette.accent, '#000000', 0.12) : palette.tint },
      style: {
        color: primary ? palette.onAccent : palette.ink, 'background-color': primary ? palette.accent : palette.panel,
        'border-color': primary ? palette.accent : palette.line, 'border-radius': '9px', 'border-width': '1px',
        'font-size': '15px', 'font-weight': '650', 'line-height': '1.22', 'text-align': 'center',
        'padding-top': '7px', 'padding-bottom': '7px', 'padding-left': '13px', 'padding-right': '13px'
      }
    });
    x += w + 10;
    row = Math.max(row, h);
  });
  return y + row;
}

function header(layers, screen, brand, layout, palette) {
  const { content, margin, startX, compact } = layout;
  const label = brand ?? screen.name;
  const top = compact ? 18 : 30;
  const band = add(layers, 'header', 'group', '页眉', frame(startX, top, content, 52));
  shape(layers, 'brand-mark', 'header', '品牌标记', frame(0, 1, 32, 32), palette.accent, 9);
  shape(layers, 'brand-mark-cut', 'header', '品牌标记细节', frame(11, 10, 10, 13), palette.onAccent, 2, { rotate: '-25deg' });
  const location = brand && brand !== screen.name && screen.name !== screen.hero?.title ? screen.name : null;
  const nameWidth = location ? Math.round(content * (compact ? 0.55 : 0.66)) : content - 43;
  const height = text(layers, 'brand-name', 'header', '品牌名称', label, 43, 5, nameWidth,
    { size: 16, weight: 720, color: palette.ink });
  const locationWidth = content - 55 - nameWidth;
  let sideHeight = 0;
  if (location) {
    sideHeight = textHeight(location, locationWidth, 13, 1.35);
    add(layers, 'page-location', 'text', '当前位置', frame(content - locationWidth, 9, locationWidth, sideHeight), {
      parentKey: 'header', text: location, style: {
        'font-size': '13px', 'line-height': '1.35', 'font-weight': '560', color: palette.muted, 'text-align': 'right'
      }
    });
  }
  band.frame.height = Math.max(47, height + 15, sideHeight + 19);
  shape(layers, 'header-rule', 'header', '页眉分隔线', frame(0, band.frame.height - 2, content, 4), palette.line, 0, { opacity: '0.52' });
  return top + band.frame.height;
}

function visual(layers, hero, x, y, width, height, palette) {
  const parent = 'hero-visual';
  add(layers, parent, 'group', '主视觉', frame(x, y, width, height), {
    parentKey: 'hero', style: { 'background-color': palette.artwork, 'border-radius': '22px', overflow: 'hidden' }
  });
  if (hero.assetId) {
    add(layers, 'hero-photo', 'image', '主视觉图片', frame(0, 0, width, height), {
      parentKey: parent, text: hero.imageAlt ?? hero.title, assetId: hero.assetId, style: { 'object-fit': 'cover', 'border-radius': '22px' }
    });
    return;
  }
  const r = Math.round(Math.min(width, height) * 0.60);
  shape(layers, 'hero-disc', parent, '图形主色块', frame(Math.round(width * 0.40), Math.round(height * 0.15), r, r),
    palette.accent, 0, {}, true);
  const orbit = Math.round(r * 0.76);
  shape(layers, 'hero-light', parent, '图形辅色块', frame(Math.round(width * 0.24), Math.round(height * 0.34), orbit, orbit),
    palette.wash, 0, { opacity: '0.9' }, true);
  shape(layers, 'hero-arc', parent, '图形描边', frame(Math.round(width * 0.39), Math.round(height * 0.11), r + 14, r + 14),
    'transparent', 0, { 'border-width': '1px', 'border-style': 'solid', 'border-color': palette.panel, opacity: '0.72' }, true);
  shape(layers, 'hero-line', parent, '图形细节线', frame(22, height - 30, Math.round(width * 0.18), 4),
    palette.accent, 2, { opacity: '0.7' });
  add(layers, 'hero-icon', 'icon', '主视觉图形', frame(width - 53, 13, 42, 42), {
    parentKey: parent, iconKey: palette.icon, iconSize: 'sm', style: { color: palette.ink }
  });
}

function heroArea(layers, screen, layout, palette, y) {
  const { startX, content, compact, overlay, hasNav } = layout;
  const hero = screen.hero ?? { title: screen.name };
  const graphic = !overlay || Boolean(hero.assetId);
  const stacked = compact || overlay;
  const pictureWidth = stacked ? content : Math.round(content * 0.42);
  const copyWidth = stacked ? content : content - pictureWidth - 40;
  const pictureHeight = overlay ? 148 : stacked ? 200 : hasNav ? 260 : 360;
  const group = add(layers, 'hero', 'group', '主区', frame(startX, y, content, 4));
  const copy = add(layers, 'hero-copy', 'group', '主区文字与动作', frame(0, 0, copyWidth, 4), { parentKey: 'hero' });
  const size = overlay ? 30 : compact ? 36 : hasNav ? 44 : 64;
  let cursor = 0;
  if (hero.eyebrow) cursor += text(layers, 'hero-eyebrow', copy.key, '主区栏目', hero.eyebrow, 0, cursor, copyWidth,
    { size: 13, weight: 680, tracking: '0.07em', color: palette.accentInk }) + (compact ? 10 : 14);
  cursor += text(layers, 'hero-title', copy.key, '主标题', hero.title, 0, cursor, copyWidth,
    { size, weight: 720, tracking: '-0.036em', leading: 1.12, color: palette.ink, family: palette.heading, heading: true });
  if (hero.summary) {
    cursor += 12;
    cursor += text(layers, 'hero-summary', copy.key, '主区简介', hero.summary, 0, cursor, copyWidth,
      { size: overlay || compact ? 15 : 17, leading: 1.55, color: palette.muted });
  }
  if (hero.actions?.length) cursor = actions(layers, 'hero', copy.key, hero.actions, cursor + (compact ? 14 : 18), copyWidth, palette);
  copy.frame.height = cursor;
  if (!graphic) group.frame.height = cursor;
  else {
    const pictureY = stacked ? cursor + 22 : 0;
    if (!stacked) copy.frame.y = Math.max(0, Math.floor((pictureHeight - cursor) / 2));
    visual(layers, hero, stacked ? 0 : content - pictureWidth, pictureY, pictureWidth, pictureHeight, palette);
    group.frame.height = Math.max(copy.frame.y + cursor, pictureY + pictureHeight);
  }
  return y + group.frame.height;
}

const FACT_GAP = 8;
const CARD_PARTS = { eyebrow: '卡片分类', title: '卡片标题', body: '卡片正文' };
const FACT_TYPE = {
  eyebrow: { size: 12, leading: 1.35, weight: 680 },
  title: { size: 18, leading: 1.24, weight: 700 },
  body: { size: 14, leading: 1.42, weight: 400 }
};

function factParts(entry, width) {
  const pad = 13;
  const labelWidth = entry.eyebrow ? Math.max(42, Math.min(72, Math.floor(width * 0.17))) : 0;
  const x = pad + (entry.eyebrow ? labelWidth + 7 : 0);
  const mainWidth = width - x - pad - 1;
  const parts = {};
  function part(key, x, y, w) {
    const { size, leading } = FACT_TYPE[key];
    const h = textHeight(entry[key], w, size, leading);
    parts[key] = frame(x, y, w, h);
    return y + h;
  }
  const labelBottom = entry.eyebrow ? part('eyebrow', pad, pad + 3, labelWidth) : 0;
  const titleBottom = part('title', x, pad, mainWidth);
  const bodyBottom = part('body', x, titleBottom + 2, mainWidth);
  return { parts, height: Math.max(labelBottom, bodyBottom) + 10 };
}

function card(layers, prefix, parent, entry, x, y, w, palette, facts) {
  const root = add(layers, prefix, 'group', '卡片 · ' + entry.title, frame(x, y, w, 4), {
    parentKey: parent,
    ...(entry.action ? { action: entry.action, hoverStyle: { 'border-color': palette.accent, 'background-color': palette.rowHover } } : {}),
    style: { 'background-color': palette.panel, 'border-radius': '16px', 'border-color': palette.line,
      'border-style': 'solid', 'border-width': '1px' }
  });
  if (facts) {
    const { parts, height } = factParts(entry, w);
    const colors = { eyebrow: palette.accentInk, title: palette.ink, body: palette.muted };
    for (const [key, box] of Object.entries(parts)) {
      text(layers, prefix + '-' + key, root.key, CARD_PARTS[key], entry[key], box.x, box.y, box.width,
        { ...FACT_TYPE[key], color: colors[key], tracking: '0px' });
    }
    root.frame.height = height;
    return root;
  }
  const inset = 19;
  const inner = w - 2 * inset - 2;
  let cursor = 19;
  if (entry.eyebrow) cursor += text(layers, prefix + '-eyebrow', root.key, '卡片分类', entry.eyebrow, inset, cursor, inner,
    { size: 12, weight: 680, tracking: '0.048em', color: palette.accentInk }) + 8;
  cursor += text(layers, prefix + '-title', root.key, '卡片标题', entry.title, inset, cursor, inner,
    { size: 22, leading: 1.24, weight: 700, color: palette.ink }) + 7;
  cursor += text(layers, prefix + '-body', root.key, '卡片正文', entry.body, inset, cursor, inner,
    { size: 15, leading: 1.55, color: palette.muted });
  root.frame.height = cursor + 17;
  return root;
}

function formField(layers, key, parent, field, x, y, width, palette) {
  if (field.kind === 'check') {
    const height = Math.max(34, textHeight(field.label, width - 30, 15, 1.5) + 4);
    add(layers, key, 'check', field.label, frame(x, y, width, height), {
      parentKey: parent, text: field.label, checked: field.checked ?? false,
      style: { color: palette.ink, 'font-size': '15px', 'line-height': '1.5' }
    });
    return y + height + 10;
  }
  const title = text(layers, key + '-label', parent, '字段标签', field.label, x, y, width,
    { size: 14, weight: 650, color: palette.ink });
  add(layers, key, 'input', field.label, frame(x, y + title + 4, width, 45), {
    parentKey: parent, placeholder: field.placeholder ?? '', style: {
      'background-color': palette.panel, 'border-color': palette.line, 'border-radius': '10px', color: palette.ink,
      'font-size': '15px'
    }
  });
  return y + title + 62;
}

function deltaColors(tone, palette) {
  if (tone === 'up' || tone === 'success') return { color: palette.success, bg: palette.pillSuccessBg };
  if (tone === 'down' || tone === 'danger') return { color: palette.danger, bg: palette.pillDangerBg };
  if (tone === 'warning') return { color: palette.warning, bg: palette.pillWarningBg };
  return { color: palette.muted, bg: palette.tint };
}

function renderMetricsSection(layers, key, section, width, cursor, compact, palette) {
  const cols = compact ? 2 : Math.min(4, section.items.length);
  const gap = compact ? 10 : 14;
  const colWidth = Math.floor((width - gap * (cols - 1)) / cols);
  const rowWrap = add(layers, key + '-grid', 'group', '指标网格', frame(0, cursor, width, 4), {
    parentKey: key,
    autoLayout: { direction: 'row', gap, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: true }
  });
  let maxCardH = 92;
  section.items.forEach((item, index) => {
    const cardKey = key + '-metric-' + (index + 1);
    const padX = compact ? 14 : 18;
    const padY = compact ? 14 : 16;
    const inner = colWidth - padX * 2 - 2;
    const mCard = add(layers, cardKey, 'group', '指标 · ' + item.label, frame(0, 0, colWidth, 96), {
      parentKey: rowWrap.key,
      autoLayout: { direction: 'column', gap: 6, paddingX: padX, paddingY: padY, align: 'start', justify: 'start', wrap: false },
      style: {
        'background-color': palette.panel, 'border-color': palette.line, 'border-style': 'solid',
        'border-width': '1px', 'border-radius': '14px'
      }
    });
    const labelH = text(layers, cardKey + '-label', cardKey, '指标名称', item.label, 0, 0, inner,
      { size: 12, weight: 620, color: palette.muted });
    const valueH = text(layers, cardKey + '-value', cardKey, '指标数值', item.value, 0, 0, inner,
      { size: compact ? 24 : 28, leading: 1.15, weight: 740, color: palette.ink, tracking: '-0.02em' });
    let deltaH = 0;
    if (item.delta) {
      const colors = deltaColors(item.tone, palette);
      const pillW = Math.min(inner, Math.max(64, Math.ceil(estimatedWidth(item.delta, 12) + 20)));
      deltaH = textHeight(item.delta, pillW - 16, 12, 1.3) + 6;
      add(layers, cardKey + '-delta', 'text', '变化幅度', frame(0, 0, pillW, deltaH), {
        parentKey: cardKey, text: item.delta, style: {
          color: colors.color, 'background-color': colors.bg, 'border-radius': '999px',
          'font-size': '12px', 'font-weight': '650', 'line-height': '1.3', 'text-align': 'center',
          'padding-top': '3px', 'padding-bottom': '3px', 'padding-left': '8px', 'padding-right': '8px'
        }
      });
    }
    const cardH = padY * 2 + labelH + valueH + (deltaH ? deltaH + 12 : 6) + 4;
    mCard.frame.height = cardH;
    maxCardH = Math.max(maxCardH, cardH);
  });
  const rows = Math.ceil(section.items.length / cols);
  rowWrap.frame.height = rows * maxCardH + (rows - 1) * gap;
  return cursor + rowWrap.frame.height;
}

function renderToolbarSection(layers, key, section, width, cursor, compact, palette) {
  const bar = add(layers, key + '-bar', 'group', '工具条', frame(0, cursor, width, 54), {
    parentKey: key,
    autoLayout: { direction: 'row', gap: 10, paddingX: 12, paddingY: 10, align: 'center', justify: 'between', wrap: true },
    style: {
      'background-color': palette.panel, 'border-color': palette.line, 'border-style': 'solid',
      'border-width': '1px', 'border-radius': '14px'
    }
  });
  const searchW = compact ? width - 26 : Math.min(280, Math.round(width * 0.34));
  if (section.searchPlaceholder) {
    add(layers, key + '-search', 'input', '搜索框', frame(0, 0, searchW, 38), {
      parentKey: bar.key, placeholder: section.searchPlaceholder,
      style: {
        'background-color': palette.paper, 'border-color': palette.line, 'border-radius': '9px',
        color: palette.ink, 'font-size': '13.5px'
      }
    });
  }
  if (section.filters?.length) {
    const chipsW = Math.min(width - 26, section.filters.reduce((sum, f) => sum + Math.ceil(estimatedWidth(f, 13) + 28) + 8, 8));
    const chips = add(layers, key + '-filters', 'group', '筛选标签', frame(0, 0, chipsW, 34), {
      parentKey: bar.key,
      autoLayout: { direction: 'row', gap: 6, paddingX: 0, paddingY: 0, align: 'center', justify: 'start', wrap: true }
    });
    section.filters.forEach((label, idx) => {
      const active = idx === 0;
      const w = Math.max(60, Math.ceil(estimatedWidth(label, 13) + 24));
      add(layers, key + '-filter-' + (idx + 1), 'button', label, frame(0, 0, w, 32), {
        parentKey: chips.key, text: label,
        action: { kind: 'showToast', targetId: null, message: `已切换筛选：${label}`, tone: 'neutral' },
        hoverStyle: { 'border-color': palette.accent },
        style: {
          color: active ? palette.accentInk : palette.muted,
          'background-color': active ? palette.tint : palette.paper,
          'border-color': active ? palette.accent : palette.line,
          'border-width': '1px', 'border-style': 'solid', 'border-radius': '999px',
          'font-size': '12.5px', 'font-weight': active ? '650' : '500', 'line-height': '1.2', 'text-align': 'center',
          'padding-top': '5px', 'padding-bottom': '5px', 'padding-left': '10px', 'padding-right': '10px'
        }
      });
    });
  }
  if (section.actions?.length) {
    const btnsW = Math.min(width - 26, section.actions.reduce((sum, a) => sum + Math.max(96, Math.ceil(estimatedWidth(a.text, 13.5) + 28)) + 8, 0));
    const actGroup = add(layers, key + '-toolbar-actions', 'group', '工具栏操作', frame(0, 0, btnsW, 38), {
      parentKey: bar.key,
      autoLayout: { direction: 'row', gap: 8, paddingX: 0, paddingY: 0, align: 'center', justify: 'end', wrap: true }
    });
    section.actions.forEach((spec, idx) => {
      const primary = spec.weight ? spec.weight === 'primary' : idx === 0;
      const w = Math.max(96, Math.ceil(estimatedWidth(spec.text, 13.5) + 28));
      add(layers, key + '-action-' + (idx + 1), 'button', spec.text, frame(0, 0, w, 36), {
        parentKey: actGroup.key, text: spec.text, action: spec.action,
        hoverStyle: { 'background-color': primary ? mix(palette.accent, '#000000', 0.12) : palette.tint },
        style: {
          color: primary ? palette.onAccent : palette.ink,
          'background-color': primary ? palette.accent : palette.paper,
          'border-color': primary ? palette.accent : palette.line,
          'border-width': '1px', 'border-style': 'solid', 'border-radius': '9px',
          'font-size': '13.5px', 'font-weight': '640', 'line-height': '1.2', 'text-align': 'center',
          'padding-top': '6px', 'padding-bottom': '6px', 'padding-left': '12px', 'padding-right': '12px'
        }
      });
    });
  }
  const estimatedRows = compact ? (section.searchPlaceholder ? 1 : 0) + (section.filters?.length ? 1 : 0) + (section.actions?.length ? 1 : 0) : 1;
  bar.frame.height = Math.max(58, estimatedRows * 46 + 20);
  return cursor + bar.frame.height;
}

function renderTableSection(layers, key, section, width, cursor, compact, palette) {
  const hasBadgeCol = section.rows.some(row => Boolean(row.badge));
  const totalCols = section.columns.length + (hasBadgeCol ? 1 : 0);
  const panel = add(layers, key + '-table', 'group', '数据表格', frame(0, cursor, width, 80), {
    parentKey: key,
    autoLayout: { direction: 'column', gap: compact ? 10 : 0, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: false },
    style: compact
      ? { 'background-color': 'transparent', 'border-width': '0px', 'border-style': 'none', 'border-radius': '0px', overflow: 'visible' }
      : { 'background-color': palette.panel, 'border-color': palette.line, 'border-style': 'solid',
        'border-width': '1px', 'border-radius': '14px', overflow: 'hidden' }
  });
  const innerW = compact ? width : width - 2;
  const colW = compact ? width - 30 : Math.floor((innerW - 32 - Math.max(0, totalCols - 1) * 12) / totalCols);
  const headRow = add(layers, key + '-thead', 'group', '表头', frame(0, 0, innerW, 42), {
    parentKey: panel.key,
    ...(compact ? { hidden: true } : {}),
    autoLayout: { direction: 'row', gap: 12, paddingX: 16, paddingY: 11, align: 'center', justify: 'start', wrap: false },
    style: { 'background-color': palette.tint }
  });
  section.columns.forEach((col, cIndex) => {
    text(layers, `${key}-th-${cIndex + 1}`, headRow.key, col, col, 0, 0, colW,
      { size: 12.5, weight: 680, color: palette.muted }, { layoutGrow: true, ...(compact ? { hidden: true } : {}) });
  });
  if (hasBadgeCol) {
    text(layers, `${key}-th-status`, headRow.key, '状态', '状态', 0, 0, colW,
      { size: 12.5, weight: 680, color: palette.muted }, compact ? { hidden: true } : {});
  }
  let tableH = compact ? 0 : 42;
  section.rows.forEach((row, rIndex) => {
    shape(layers, `${key}-sep-${rIndex + 1}`, panel.key, '行分隔线', frame(0, 0, innerW, 4), palette.line, 0,
      { opacity: '0.45' }, false);
    if (compact) layers.at(-1).hidden = true;
    const rKey = `${key}-row-${rIndex + 1}`;
    const cellHeights = row.cells.map((cell, cIndex) =>
      textHeight(cell, colW, compact ? (cIndex === 0 ? 15 : 13.5) : 14, 1.45));
    const badgeH = row.badge ? textHeight(row.badge, Math.max(44, Math.min(colW, 120) - 14), 12, 1.3) + 6 : 0;
    const rH = compact
      ? 28 + cellHeights.reduce((sum, h) => sum + h + 6, 0) + (badgeH ? badgeH + 6 : 0)
      : Math.max(50, ...cellHeights.map(h => h + 24));
    const rGroup = add(layers, rKey, 'group', '数据行 ' + (rIndex + 1), frame(0, 0, innerW, rH), {
      parentKey: panel.key,
      ...(row.action ? { action: row.action, hoverStyle: { 'border-color': palette.accent, 'background-color': palette.rowHover } } : {}),
      autoLayout: compact
        ? { direction: 'column', gap: 6, paddingX: 14, paddingY: 13, align: 'stretch', justify: 'start', wrap: false }
        : { direction: 'row', gap: 12, paddingX: 16, paddingY: 12, align: 'center', justify: 'start', wrap: false },
      style: compact
        ? { 'background-color': palette.panel, 'border-color': palette.line, 'border-style': 'solid', 'border-width': '1px', 'border-radius': '12px' }
        : { 'background-color': palette.panel, 'border-width': '0px', 'border-style': 'none', 'border-radius': '0px' }
    });
    section.columns.forEach((col, cIndex) => {
      const value = row.cells[cIndex] ?? '—';
      text(layers, `${rKey}-cell-${cIndex + 1}`, rGroup.key, col, value, 0, 0, colW,
        { size: compact ? (cIndex === 0 ? 15 : 13.5) : 14, weight: cIndex === 0 ? 660 : 400, color: cIndex === 0 ? palette.ink : palette.muted },
        compact ? {} : { layoutGrow: true });
    });
    if (hasBadgeCol) {
      if (row.badge) {
        const colors = deltaColors(row.badgeTone, palette);
        const bw = Math.min(colW, Math.max(60, Math.ceil(estimatedWidth(row.badge, 12) + 20)));
        const bh = textHeight(row.badge, bw - 14, 12, 1.3) + 6;
        add(layers, `${rKey}-badge`, 'text', '状态', frame(0, 0, bw, bh), {
          parentKey: rGroup.key, text: row.badge, style: {
            color: colors.color, 'background-color': colors.bg, 'border-radius': '999px',
            'font-size': '12px', 'font-weight': '650', 'text-align': 'center',
            'padding-top': '3px', 'padding-bottom': '3px', 'padding-left': '8px', 'padding-right': '8px'
          }
        });
      } else {
        text(layers, `${rKey}-badge-empty`, rGroup.key, '状态', '—', 0, 0, colW,
          { size: 13, color: palette.muted }, compact ? { hidden: true } : {});
      }
    }
    tableH += rH + (compact ? (rIndex > 0 ? 10 : 0) : 4);
  });
  panel.frame.height = tableH + (compact ? 2 : 2);
  return cursor + panel.frame.height;
}

function renderTimelineSection(layers, key, section, width, cursor, compact, palette) {
  const wrap = add(layers, key + '-timeline', 'group', '时间线', frame(0, cursor, width, 4), {
    parentKey: key,
    autoLayout: { direction: 'column', gap: 12, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: false }
  });
  let totalH = 0;
  section.items.forEach((item, index) => {
    const rowKey = `${key}-tl-${index + 1}`;
    const cardW = Math.max(120, width - 30);
    const padX = compact ? 14 : 18;
    const inner = cardW - padX * 2 - 2;
    const tH = textHeight(item.time, inner, 12, 1.35);
    const titleH = textHeight(item.title, inner, 16, 1.3);
    const bodyH = item.body ? textHeight(item.body, inner, 14, 1.5) + 4 : 0;
    const badgeH = item.badge ? 26 : 0;
    const cardH = 14 * 2 + tH + titleH + bodyH + badgeH + 14;
    const row = add(layers, rowKey, 'group', '节点 · ' + item.title, frame(0, 0, width, cardH), {
      parentKey: wrap.key,
      autoLayout: { direction: 'row', gap: 14, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: false }
    });
    const rail = add(layers, `${rowKey}-rail`, 'group', '轨道', frame(0, 0, 16, cardH), {
      parentKey: row.key,
      autoLayout: { direction: 'column', gap: 4, paddingX: 2, paddingY: 8, align: 'center', justify: 'start', wrap: false }
    });
    shape(layers, `${rowKey}-dot`, rail.key, '节点圆点', frame(0, 0, 10, 10), index === 0 ? palette.accent : palette.line, 0, {}, true);
    if (index < section.items.length - 1) {
      shape(layers, `${rowKey}-stem`, rail.key, '连接线', frame(0, 0, 4, Math.max(12, cardH - 30)), palette.line, 2, { opacity: '0.7' }, false);
    }
    const bodyCard = add(layers, `${rowKey}-card`, 'group', item.title, frame(0, 0, cardW, cardH), {
      parentKey: row.key, layoutGrow: true,
      autoLayout: { direction: 'column', gap: 5, paddingX: padX, paddingY: 14, align: 'start', justify: 'start', wrap: false },
      style: {
        'background-color': palette.panel, 'border-color': palette.line, 'border-style': 'solid',
        'border-width': '1px', 'border-radius': '14px'
      }
    });
    text(layers, `${rowKey}-time`, bodyCard.key, '时间', item.time, 0, 0, inner,
      { size: 12, weight: 650, color: palette.accentInk });
    text(layers, `${rowKey}-title`, bodyCard.key, '标题', item.title, 0, 0, inner,
      { size: 16, weight: 700, color: palette.ink });
    if (item.body) {
      text(layers, `${rowKey}-body`, bodyCard.key, '说明', item.body, 0, 0, inner,
        { size: 14, leading: 1.5, color: palette.muted });
    }
    if (item.badge) {
      const bw = Math.min(inner, Math.max(58, Math.ceil(estimatedWidth(item.badge, 12) + 18)));
      add(layers, `${rowKey}-badge`, 'text', '标签', frame(0, 0, bw, 24), {
        parentKey: bodyCard.key, text: item.badge, style: {
          color: palette.accentInk, 'background-color': palette.tint, 'border-radius': '999px',
          'font-size': '12px', 'font-weight': '620', 'text-align': 'center',
          'padding-top': '3px', 'padding-bottom': '3px', 'padding-left': '8px', 'padding-right': '8px'
        }
      });
    }
    totalH += cardH + (index > 0 ? 12 : 0);
  });
  wrap.frame.height = Math.max(40, totalH);
  return cursor + wrap.frame.height;
}

function renderSplitSection(layers, key, section, width, cursor, compact, palette) {
  const ratios = { '50-50': [0.5, 0.5], '35-65': [0.35, 0.65], '65-35': [0.65, 0.35] };
  const [leftRatio] = ratios[section.ratio ?? '50-50'];
  const gap = compact ? 12 : 16;
  const leftW = compact ? width : Math.floor((width - gap) * leftRatio);
  const rightW = compact ? width : width - gap - leftW;
  const container = add(layers, key + '-split', 'group', '双栏工作区', frame(0, cursor, width, 160), {
    parentKey: key,
    autoLayout: { direction: compact ? 'column' : 'row', gap, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: false }
  });

  function buildPane(paneKey, pane, w, isLeft) {
    const padX = compact ? 16 : 20;
    const padY = compact ? 16 : 20;
    const inner = w - padX * 2 - 2;
    const box = add(layers, paneKey, 'group', pane.title, frame(0, 0, w, 120), {
      parentKey: container.key,
      ...(compact ? {} : { layoutGrow: !isLeft }),
      autoLayout: { direction: 'column', gap: 10, paddingX: padX, paddingY: padY, align: 'stretch', justify: 'start', wrap: false },
      style: {
        'background-color': palette.panel, 'border-color': palette.line, 'border-style': 'solid',
        'border-width': '1px', 'border-radius': '16px'
      }
    });
    let h = padY * 2;
    h += text(layers, `${paneKey}-title`, paneKey, '分栏标题', pane.title, 0, 0, inner,
      { size: 20, weight: 700, color: palette.ink }) + 10;
    if (pane.body) {
      h += text(layers, `${paneKey}-body`, paneKey, '分栏正文', pane.body, 0, 0, inner,
        { size: 14.5, leading: 1.55, color: palette.muted }) + 10;
    }
    if (pane.items?.length) {
      pane.items.forEach((item, idx) => {
        const iKey = `${paneKey}-item-${idx + 1}`;
        const ih = textHeight(item.title, inner - 24, 15, 1.3) + textHeight(item.body, inner - 24, 13.5, 1.45) + 24;
        const itemBox = add(layers, iKey, 'group', item.title, frame(0, 0, inner, ih), {
          parentKey: paneKey,
          autoLayout: { direction: 'column', gap: 4, paddingX: 12, paddingY: 10, align: 'stretch', justify: 'start', wrap: false },
          style: { 'background-color': palette.paper, 'border-radius': '10px' }
        });
        text(layers, `${iKey}-t`, itemBox.key, '条目标题', item.title, 0, 0, inner - 24,
          { size: 15, weight: 650, color: palette.ink });
        text(layers, `${iKey}-b`, itemBox.key, '条目说明', item.body, 0, 0, inner - 24,
          { size: 13.5, leading: 1.45, color: palette.muted });
        h += ih + 10;
      });
    }
    if (pane.fields?.length) {
      pane.fields.forEach((field, idx) => {
        const fKey = `${paneKey}-field-${idx + 1}`;
        if (field.kind === 'check') {
          const ch = Math.max(32, textHeight(field.label, inner - 30, 14.5, 1.4) + 4);
          add(layers, fKey, 'check', field.label, frame(0, 0, inner, ch), {
            parentKey: paneKey, text: field.label, checked: field.checked ?? false,
            style: { color: palette.ink, 'font-size': '14.5px' }
          });
          h += ch + 10;
        } else {
          const lh = text(layers, `${fKey}-label`, paneKey, '字段标签', field.label, 0, 0, inner,
            { size: 13.5, weight: 640, color: palette.ink });
          add(layers, fKey, 'input', field.label, frame(0, 0, inner, 42), {
            parentKey: paneKey, placeholder: field.placeholder ?? '', style: {
              'background-color': palette.paper, 'border-color': palette.line, 'border-radius': '9px',
              color: palette.ink, 'font-size': '14px'
            }
          });
          h += lh + 42 + 20;
        }
      });
    }
    if (pane.actions?.length) {
      const act = add(layers, `${paneKey}-actions`, 'group', '分栏动作', frame(0, 0, inner, 48), { parentKey: paneKey });
      act.frame.height = actions(layers, paneKey, act.key, pane.actions, 0, inner, palette);
      h += act.frame.height + 10;
    }
    box.frame.height = Math.max(100, h);
    return box.frame.height;
  }

  const leftH = buildPane(`${key}-left`, section.left, leftW, true);
  const rightH = buildPane(`${key}-right`, section.right, rightW, false);
  container.frame.height = compact ? leftH + rightH + gap : Math.max(leftH, rightH);
  return cursor + container.frame.height;
}

function renderTabsSection(layers, key, section, width, cursor, compact, palette, screenId, tabCaptures) {
  const tabs = section.tabs;
  const maxItems = Math.max(1, ...tabs.map(tab => tab.items?.length ?? 0));
  const tabSummaries = tabs.map(tab => tab.summary ?? '');
  const maxSummaryH = Math.max(24, ...tabSummaries.map(s => (s ? textHeight(s, width - 44, 14.5, 1.5) : 0)));
  const itemHeight = compact ? 74 : 68;
  const contentPad = compact ? 16 : 20;
  const contentH = contentPad * 2 + (tabSummaries.some(Boolean) ? maxSummaryH + 10 : 0) + maxItems * (itemHeight + 8) + 8;
  const barH = compact ? 52 : 48;
  const totalH = barH + 12 + contentH;

  const rootKey = key + '-tabs';
  const root = add(layers, rootKey, 'group', section.title ? '标签组 · ' + section.title : '标签切换组', frame(0, cursor, width, totalH), {
    parentKey: key,
    autoLayout: { direction: 'column', gap: 12, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: false }
  });
  const bar = add(layers, `${rootKey}-bar`, 'group', '标签栏', frame(0, 0, width, barH), {
    parentKey: root.key,
    autoLayout: { direction: 'row', gap: 8, paddingX: 4, paddingY: 4, align: 'center', justify: 'start', wrap: true },
    style: { 'background-color': palette.tint, 'border-radius': '12px' }
  });

  const buttonKeys = [];
  tabs.forEach((tab, idx) => {
    const active = idx === 0;
    const btnW = Math.min(width - 16, Math.max(88, Math.ceil(estimatedWidth(tab.label, 14) + 28)));
    const bKey = `${rootKey}-btn-${idx + 1}`;
    buttonKeys.push(bKey);
    add(layers, bKey, 'button', tab.label, frame(0, 0, btnW, 38), {
      parentKey: bar.key, text: tab.label,
      action: { kind: 'setVariant', targetId: 'self', variantId: active ? 'base' : 'tab-' + tab.id },
      hoverStyle: { 'border-color': palette.accent },
      style: {
        color: active ? palette.onAccent : palette.muted,
        'background-color': active ? palette.accent : palette.panel,
        'border-color': active ? palette.accent : palette.line,
        'border-width': '1px', 'border-style': 'solid', 'border-radius': '9px',
        'font-size': '14px', 'font-weight': active ? '680' : '540', 'line-height': '1.2', 'text-align': 'center',
        'padding-top': '6px', 'padding-bottom': '6px', 'padding-left': '12px', 'padding-right': '12px'
      }
    });
  });

  const panel = add(layers, `${rootKey}-panel`, 'group', '标签内容区', frame(0, 0, width, contentH), {
    parentKey: root.key, layoutGrow: true,
    autoLayout: { direction: 'column', gap: 8, paddingX: contentPad, paddingY: contentPad, align: 'stretch', justify: 'start', wrap: false },
    style: {
      'background-color': palette.panel, 'border-color': palette.line, 'border-style': 'solid',
      'border-width': '1px', 'border-radius': '14px'
    }
  });
  const inner = width - contentPad * 2 - 2;
  const first = tabs[0];
  const summaryKey = `${rootKey}-summary`;
  const hasAnySummary = tabSummaries.some(Boolean);
  if (hasAnySummary) {
    text(layers, summaryKey, panel.key, '标签说明', first.summary ?? ' ', 0, 0, inner,
      { size: 14.5, leading: 1.5, color: palette.muted });
  }
  const itemKeys = [];
  for (let idx = 0; idx < maxItems; idx++) {
    const slot = first.items?.[idx];
    const rowKey = `${rootKey}-item-${idx + 1}`;
    const row = add(layers, rowKey, 'group', '内容行 ' + (idx + 1), frame(0, 0, inner, itemHeight), {
      parentKey: panel.key, hidden: !slot,
      autoLayout: { direction: 'column', gap: 4, paddingX: 14, paddingY: 11, align: 'stretch', justify: 'start', wrap: false },
      style: { 'background-color': palette.paper, 'border-radius': '10px' }
    });
    const tKey = `${rowKey}-title`;
    const bKey = `${rowKey}-body`;
    text(layers, tKey, row.key, '条目名称', slot?.title ?? ' ', 0, 0, inner - 28,
      { size: 15, weight: 660, color: palette.ink });
    text(layers, bKey, row.key, '条目说明', slot?.body ?? ' ', 0, 0, inner - 28,
      { size: 13.5, leading: 1.45, color: palette.muted });
    itemKeys.push({ rowKey, tKey, bKey });
  }

  tabCaptures.push({
    screenId, rootKey, barKey: bar.key, panelKey: panel.key,
    summaryKey: hasAnySummary ? summaryKey : null,
    buttonKeys, itemKeys, tabs, palette
  });
  return cursor + totalH;
}

function sectionArea(layers, section, index, layout, palette, y, screenId, tabCaptures) {
  const { startX, content, compact, overlay, device } = layout;
  const key = 'section-' + (index + 1);
  const note = section.kind === 'note';
  const groupStyle = note ? { 'background-color': palette.tint, 'border-radius': '17px' } : {};
  const group = add(layers, key, 'group', section.title ?? labelFor[section.kind] ?? '区块', frame(startX, y, content, 4), { style: groupStyle });
  const inset = note ? (compact ? 18 : 26) : 0;
  const width = content - inset * 2;
  const twoColumn = !compact && !overlay && ['detail', 'form'].includes(section.kind) && Boolean(section.title);
  const bodyX = twoColumn ? Math.floor(width * 0.34) : inset;
  const bodyWidth = twoColumn ? width - bodyX : width;
  let cursor = inset;
  let titleBottom = inset;

  if (!note && !overlay) {
    shape(layers, key + '-rule', key, '内容分隔线', frame(0, 0, content, 4), palette.line, 0, { opacity: '0.50' });
    cursor += compact ? 19 : 24;
  }
  if (section.title) {
    const titleWidth = twoColumn ? bodyX - 30 : width;
    titleBottom = cursor + text(layers, key + '-title', key, '区块标题', section.title, inset, cursor, titleWidth,
      { size: compact ? 24 : 30, leading: 1.2, weight: 690, family: palette.heading, color: palette.ink, heading: true });
    if (!twoColumn) cursor = titleBottom + 10;
  }
  if (section.body) {
    cursor += text(layers, key + '-body', key, '区块正文', section.body, bodyX, cursor, bodyWidth,
      { size: compact ? 15.5 : 17, leading: 1.52, color: palette.muted }) + 10;
  }

  if (section.cards) {
    const facts = device === 'phone' && section.phoneCards === 'facts';
    const columns = compact || overlay ? 1 : Math.min(3, section.cards.length);
    const gap = facts ? FACT_GAP : compact ? 12 : 16;
    const colWidth = Math.floor((width - gap * (columns - 1)) / columns);
    cursor += 6;
    for (let start = 0; start < section.cards.length; start += columns) {
      const row = section.cards.slice(start, start + columns).map((entry, col) =>
        card(layers, key + '-card-' + (start + col + 1), key, entry, col * (colWidth + gap), cursor, colWidth, palette, facts));
      const tallest = Math.max(...row.map(item => item.frame.height));
      row.forEach(item => { item.frame.height = tallest; });
      cursor += tallest + gap;
    }
  }
  if (section.fields) {
    section.fields.forEach((field, offset) => {
      cursor = formField(layers, key + '-field-' + (offset + 1), key, field, bodyX, cursor, Math.min(584, bodyWidth), palette);
    });
  }
  if (section.kind === 'metrics') cursor = renderMetricsSection(layers, key, section, width, cursor + 4, compact, palette);
  if (section.kind === 'toolbar') cursor = renderToolbarSection(layers, key, section, width, cursor + 4, compact, palette);
  if (section.kind === 'table') cursor = renderTableSection(layers, key, section, width, cursor + 4, compact, palette);
  if (section.kind === 'timeline') cursor = renderTimelineSection(layers, key, section, width, cursor + 4, compact, palette);
  if (section.kind === 'split') cursor = renderSplitSection(layers, key, section, width, cursor + 4, compact, palette);
  if (section.kind === 'tabs') cursor = renderTabsSection(layers, key, section, width, cursor + 4, compact, palette, screenId, tabCaptures);

  if (section.actions?.length && section.kind !== 'toolbar') {
    const act = add(layers, key + '-actions', 'group', '区块动作', frame(bodyX, cursor + 6, bodyWidth, 4), { parentKey: key });
    act.frame.height = actions(layers, key, act.key, section.actions, 0, bodyWidth, palette);
    cursor = act.frame.y + act.frame.height;
  }
  group.frame.height = Math.max(4, Math.max(cursor, titleBottom) + inset);
  return y + group.frame.height;
}

const labelFor = {
  cards: '卡片列表', detail: '详情', form: '表单', note: '提示',
  metrics: '指标概览', toolbar: '工具栏', table: '数据表格', tabs: '标签页', timeline: '时间线', split: '双栏工作区'
};

function hasClose(screen) {
  return [screen.hero, ...(screen.sections ?? [])].some(part => part?.actions?.some(spec => spec.action.kind === 'closeOverlay'));
}

function buildNavigationNodes(layers, navigation, activePageId, device, brand, width, totalHeight, palette, { keyPrefix = 'nav-shell', hidden = false, forceTop = false } = {}) {
  const mode = forceTop ? 'topbar' : navigation.mode;
  const items = navigation.items;
  const isSidebar = mode === 'sidebar';
  const bounds = isSidebar
    ? frame(0, 0, 224, totalHeight)
    : mode === 'tabbar'
      ? frame(0, Math.max(0, totalHeight - (device === 'phone' ? 62 : 66)), width, device === 'phone' ? 62 : 66)
      : frame(0, 0, width, device === 'phone' ? 54 : 60);
  const nav = add(layers, keyPrefix, 'group', isSidebar ? '侧边导航栏' : mode === 'tabbar' ? '底部标签栏' : '顶部导航栏', bounds, {
    ...(hidden ? { hidden: true } : {}),
    autoLayout: isSidebar
      ? { direction: 'column', gap: 8, paddingX: 16, paddingY: 22, align: 'stretch', justify: 'start', wrap: false }
      : { direction: 'row', gap: 8, paddingX: device === 'phone' ? 10 : 28, paddingY: 10, align: 'center', justify: mode === 'tabbar' ? 'between' : 'start', wrap: false },
    style: {
      'background-color': palette.panel, 'border-color': palette.line, 'border-style': 'solid',
      'border-width': isSidebar ? '0px 1px 0px 0px' : mode === 'tabbar' ? '1px 0px 0px 0px' : '0px 0px 1px 0px'
    }
  });
  if (isSidebar || (device === 'desktop' && mode === 'topbar' && brand)) {
    const brandW = isSidebar ? 190 : Math.min(200, Math.ceil(estimatedWidth(brand ?? '工作台', 15) + 40));
    const brandRow = add(layers, `${keyPrefix}-brand`, 'group', '品牌标识区', frame(0, 0, brandW, 36), {
      parentKey: nav.key,
      autoLayout: { direction: 'row', gap: 9, paddingX: 4, paddingY: 2, align: 'center', justify: 'start', wrap: false }
    });
    shape(layers, `${keyPrefix}-mark`, brandRow.key, '品牌标记', frame(0, 0, 24, 24), palette.accent, 7);
    text(layers, `${keyPrefix}-brand-name`, brandRow.key, '品牌名称', brand ?? '工作台', 0, 0, brandW - 36,
      { size: 15, weight: 720, color: palette.ink }, { layoutGrow: true });
  }
  const itemW = isSidebar ? 190 : Math.floor((width - (device === 'phone' ? 20 : 56) - (items.length - 1) * 8 - (!isSidebar && device === 'desktop' && brand ? 210 : 0)) / items.length);
  items.forEach((item, idx) => {
    const active = item.targetId === activePageId;
    const itemKey = `${keyPrefix}-item-${idx + 1}`;
    add(layers, itemKey, 'button', item.label, frame(0, 0, Math.max(64, itemW), isSidebar ? 40 : 38), {
      parentKey: nav.key, text: item.label, layoutGrow: !isSidebar,
      action: { kind: 'navigate', targetId: item.targetId },
      hoverStyle: { 'background-color': palette.tint },
      style: {
        color: active ? palette.accentInk : palette.muted,
        'background-color': active ? palette.tint : 'transparent',
        'border-color': 'transparent', 'border-width': '1px', 'border-style': 'solid', 'border-radius': '9px',
        'font-size': device === 'phone' ? '12.5px' : '14px', 'font-weight': active ? '680' : '540',
        'line-height': '1.2', 'text-align': isSidebar ? 'left' : 'center',
        'padding-top': '7px', 'padding-bottom': '7px', 'padding-left': '12px', 'padding-right': '12px'
      }
    });
  });
  return nav;
}

function arrange(screen, device, brand, palette, navigation, { includeNav = true } = {}) {
  const overlay = screen.kind === 'overlay';
  const presentation = overlay ? (screen.presentation ?? 'modal') : null;
  const compact = device === 'phone' || overlay;
  const width = overlay
    ? (presentation === 'drawer' ? (device === 'phone' ? 348 : 440)
      : presentation === 'sheet' ? (device === 'phone' ? 390 : 520)
        : (device === 'phone' ? 348 : 480))
    : (device === 'phone' ? 390 : 1200);
  const hasNav = !overlay && Boolean(navigation);
  const isSidebarDesktop = hasNav && navigation.mode === 'sidebar' && device === 'desktop';
  const sidebarOffset = isSidebarDesktop ? 224 : 0;
  const sideMargin = overlay ? (device === 'phone' ? 22 : 30) : (compact ? 24 : isSidebarDesktop ? 44 : 66);
  const startX = sidebarOffset + sideMargin;
  const content = width - sidebarOffset - sideMargin * 2;
  const layout = { content, margin: sideMargin, startX, compact, overlay, device, hasNav };
  const layers = [];
  const tabCaptures = [];

  let cursor;
  if (overlay) {
    shape(layers, 'overlay-rule', undefined, '弹层主题线', frame(startX, 24, 37, 4), palette.accent, 2);
    cursor = heroArea(layers, screen, layout, palette, 43);
  } else if (hasNav) {
    const topSpace = navigation.mode === 'tabbar' ? (compact ? 22 : 34)
      : isSidebarDesktop ? 32 : (compact ? 72 : 84);
    cursor = screen.hero ? heroArea(layers, screen, layout, palette, topSpace) : topSpace;
  } else {
    cursor = header(layers, screen, brand, layout, palette) + (compact ? 24 : 42);
    cursor = heroArea(layers, screen, layout, palette, cursor);
  }
  for (const [index, section] of (screen.sections ?? []).entries()) {
    cursor = sectionArea(layers, section, index, layout, palette, cursor + (overlay ? 15 : compact ? 22 : 38), screen.id, tabCaptures);
  }
  if (overlay && !hasClose(screen)) {
    const close = add(layers, 'overlay-controls', 'group', '弹层操作', frame(startX, cursor + 13, content, 4));
    close.frame.height = actions(layers, 'overlay', close.key, [{ text: '关闭', action: { kind: 'closeOverlay' } }], 0, content, palette);
    cursor = close.frame.y + close.frame.height;
  }
  const bottomNavReserve = hasNav && navigation.mode === 'tabbar' ? (compact ? 74 : 84) : 0;
  const minH = overlay
    ? (presentation === 'drawer' ? 680 : 156)
    : (compact ? 510 : 606);
  const height = Math.max(minH, cursor + bottomNavReserve + (overlay ? 22 : compact ? 30 : 54));

  if (hasNav && includeNav) {
    if (isSidebarDesktop) {
      buildNavigationNodes(layers, navigation, navigation.items[0].targetId, 'desktop', brand, width, height, palette, { keyPrefix: 'nav-shell' });
    } else if (navigation.mode === 'sidebar' && device === 'phone') {
      buildNavigationNodes(layers, navigation, navigation.items[0].targetId, 'phone', brand, width, height, palette, { keyPrefix: 'nav-phone', forceTop: true });
    } else {
      buildNavigationNodes(layers, navigation, navigation.items[0].targetId, device, brand, width, height, palette, { keyPrefix: 'nav-shell' });
    }
  }
  return { canvas: { width, height, background: overlay ? palette.panel : palette.paper }, layers, tabCaptures };
}

export function reflowPhoneFacts(project, { surfaceId, sectionId }) {
  const raw = project.surfaces.find(board => board.id === surfaceId);
  ensure(raw?.phone && raw.layout === 'free', 'surfaceId', '请选择已启用自由手机布局的画板');
  const board = effectiveSurface(raw, 'phone');
  const section = board.components.find(object => object.id === sectionId);
  ensure(section?.kind === 'group' && section.parentId == null && section.frame.width >= 170,
    'sectionId', '请选择画板上的卡片区块');

  const children = childrenOf(board, section.id);
  const cards = children.flatMap(root => {
    if (root.kind !== 'group') return [];
    const direct = childrenOf(board, root.id);
    const parts = Object.fromEntries(Object.entries(CARD_PARTS).map(([key, name]) => [
      key, direct.find(object => object.kind === 'text' && object.name === name)
    ]));
    if (parts.title && parts.body) return [{ root, parts }];
    const texts = direct.filter(object => object.kind === 'text' && object.frame).sort((a, b) => a.frame.y - b.frame.y);
    if (texts.length === 2) return [{ root, parts: { title: texts[0], body: texts[1] } }];
    if (texts.length === 3) return [{ root, parts: { eyebrow: texts[0], title: texts[1], body: texts[2] } }];
    return [];
  }).sort((a, b) => a.root.frame.y - b.root.frame.y || a.root.frame.x - b.root.frame.x);
  ensure(cards.length, 'sectionId', '此区块需要包含带标题和正文的卡片容器');

  const edits = [];
  const edit = (object, frame, style) => edits.push({ op: 'component.editPhone', componentId: object.id, frame, style });
  const end = Math.max(...cards.map(({ root }) => root.frame.y + root.frame.height));
  let y = cards[0].root.frame.y;
  for (const { root, parts } of cards) {
    const content = Object.fromEntries(Object.entries(parts).filter(([, object]) => object).map(([key, object]) => [key, object.text]));
    const { parts: boxes, height } = factParts(content, section.frame.width);
    edit(root, frame(0, y, section.frame.width, height));
    for (const [key, box] of Object.entries(boxes)) {
      const { size, leading } = FACT_TYPE[key];
      edit(parts[key], box, { 'font-size': px(size), 'line-height': String(leading), 'letter-spacing': '0px' });
    }
    y += height + FACT_GAP;
  }
  const delta = y - FACT_GAP - end;
  const roots = childrenOf(board);
  const cardIds = new Set(cards.map(({ root }) => root.id));
  const sectionEnd = section.frame.y + section.frame.height;
  const sameLayer = planeOf(raw, section);
  const below = roots.filter(object => object.id !== section.id && object.frame.y >= sectionEnd && planeOf(raw, object) === sameLayer);
  const untouched = roots.filter(object => object.id !== section.id && !below.includes(object));
  if (delta) {
    edit(section, { height: section.frame.height + delta });
    for (const child of children) {
      if (!cardIds.has(child.id) && child.frame.y >= end) edit(child, { y: child.frame.y + delta });
    }
    for (const object of below) edit(object, { y: object.frame.y + delta });
    const bottom = Math.max(0, ...untouched.map(object => object.frame.y + object.frame.height)
      .filter(edge => edge <= board.canvas.height));
    const height = Math.max(MIN_ARTBOARD, bottom, board.canvas.height + delta);
    ensure(height <= ARTBOARD_LIMIT, 'sectionId', '排版后的手机画板超过尺寸限制');
    edits.push({ op: 'surface.editPhone', surfaceId, canvas: { height: Math.ceil(height) } });
  }
  return { operations: edits, reflow: { surfaceId, sectionId, cards: cards.length, heightChange: delta } };
}

function allocateId(source, used) {
  const name = source.length <= 80 ? source :
    source.slice(0, 67) + '-' + createHash('sha256').update(source).digest('hex').slice(0, 12);
  let id = name;
  for (let next = 2; used.has(id); next += 1) id = name.slice(0, 74) + '-' + next;
  used.add(id);
  return id;
}

function styleDelta(base, target) {
  const keys = new Set([...Object.keys(base ?? {}), ...Object.keys(target ?? {})]);
  return Object.fromEntries([...keys].filter(key => base?.[key] !== target?.[key]).map(key => [key, target?.[key] ?? null]));
}

function buildLayerOperations(screen, desktop, phone, used, usedActions, layerId) {
  const ids = new Map(desktop.layers.map(node => [node.key, allocateId(screen.id + '-' + node.key, used)]));
  const phoneNodes = new Map(phone.layers.map(node => [node.key, node]));
  const ops = desktop.layers.flatMap(node => {
    const { key, parentKey, action, ...design } = node;
    const other = phoneNodes.get(key);
    const phonePatch = {};
    if (other) {
      phonePatch.frame = other.frame;
      const style = styleDelta(node.style, other.style);
      if (Object.keys(style).length) phonePatch.style = style;
      if (other.hidden !== undefined && other.hidden !== node.hidden) phonePatch.hidden = other.hidden;
      if (other.autoLayout && JSON.stringify(other.autoLayout) !== JSON.stringify(node.autoLayout)) {
        phonePatch.autoLayout = other.autoLayout;
      }
    }
    const op = {
      op: 'component.add', surfaceId: screen.id, id: ids.get(key), ...design,
      name: design.name.slice(0, 120),
      ...(Object.keys(phonePatch).length ? { phone: phonePatch } : {})
    };
    if (parentKey) op.parentId = ids.get(parentKey);
    else if (layerId) op.layerId = layerId;
    if (!action) return [op];
    const actionOp = {
      op: 'action.set', componentId: op.id, kind: action.kind, targetId: action.targetId ?? null,
      actionId: allocateId(op.id + '-click', usedActions)
    };
    if (action.kind === 'setVariant') actionOp.variantId = action.variantId ?? 'base';
    if (action.kind === 'showToast') {
      actionOp.message = action.message;
      if (action.tone) actionOp.tone = action.tone;
    }
    return [op, actionOp];
  });
  return { ops, ids };
}

function emitTabComponentOperations(capture, ids, used, usedDefIds) {
  const { screenId, rootKey, buttonKeys, summaryKey, itemKeys, tabs, palette } = capture;
  const rootId = ids.get(rootKey);
  const defId = allocateId(`${screenId}-${rootKey}-def`, usedDefIds);
  const partIds = {};
  for (const [key, compId] of ids.entries()) {
    if (key === rootKey || key.startsWith(rootKey + '-')) {
      partIds[compId] = allocateId(`${defId}-${key.slice(rootKey.length) || 'root'}`, used);
    }
  }
  const ops = [{
    op: 'definition.capture', componentId: rootId, id: defId, name: '标签切换组', partIds
  }];
  tabs.forEach((tab, tabIdx) => {
    if (tabIdx === 0) return;
    const variantId = 'tab-' + tab.id;
    ops.push({ op: 'definition.addVariant', definitionId: defId, id: variantId, name: tab.label });
    buttonKeys.forEach((bKey, btnIdx) => {
      const active = btnIdx === tabIdx;
      ops.push({
        op: 'definition.editVariant', definitionId: defId, variantId,
        componentId: partIds[ids.get(bKey)],
        style: {
          color: active ? palette.onAccent : palette.muted,
          'background-color': active ? palette.accent : palette.panel,
          'border-color': active ? palette.accent : palette.line,
          'font-weight': active ? '680' : '540'
        }
      });
    });
    if (summaryKey) {
      ops.push({
        op: 'definition.editVariant', definitionId: defId, variantId,
        componentId: partIds[ids.get(summaryKey)], text: tab.summary ?? ' '
      });
    }
    itemKeys.forEach((slotKeys, itemIdx) => {
      const slot = tab.items?.[itemIdx];
      ops.push({
        op: 'definition.editVariant', definitionId: defId, variantId,
        componentId: partIds[ids.get(slotKeys.rowKey)], hidden: !slot
      });
      if (slot) {
        ops.push(
          { op: 'definition.editVariant', definitionId: defId, variantId, componentId: partIds[ids.get(slotKeys.tKey)], text: slot.title },
          { op: 'definition.editVariant', definitionId: defId, variantId, componentId: partIds[ids.get(slotKeys.bKey)], text: slot.body }
        );
      }
    });
  });
  return ops;
}

function emitNavExtractionOperations({ navPages, navigation, brand, palette, pageIds, desktops, phones, used, usedDefIds, usedActions }) {
  const ops = [];
  const first = navPages[0];
  const firstScreenId = first.id;
  const firstIds = pageIds.get(firstScreenId);
  const firstDesktop = desktops.get(firstScreenId);
  const firstPhone = phones.get(firstScreenId);
  const isSidebar = navigation.mode === 'sidebar';

  const captureNavShell = (keyPrefix, defBaseName, masterName, forcePhoneBar = false) => {
    const rootCompId = firstIds.get(keyPrefix);
    const defId = allocateId(defBaseName, usedDefIds);
    const partIds = {};
    for (const [key, compId] of firstIds.entries()) {
      if (key === keyPrefix || key.startsWith(keyPrefix + '-')) {
        partIds[compId] = allocateId(`${defId}-${key.slice(keyPrefix.length) || 'root'}`, used);
      }
    }
    ops.push({ op: 'definition.capture', componentId: rootCompId, id: defId, name: masterName, partIds });
    const baseTarget = navigation.items[0].targetId;
    navigation.items.forEach((item, idx) => {
      if (idx === 0) return;
      const variantId = 'active-' + item.targetId;
      ops.push({ op: 'definition.addVariant', definitionId: defId, id: variantId, name: item.label });
      navigation.items.forEach((other, j) => {
        const active = j === idx;
        ops.push({
          op: 'definition.editVariant', definitionId: defId, variantId,
          componentId: partIds[firstIds.get(`${keyPrefix}-item-${j + 1}`)],
          style: {
            color: active ? palette.accentInk : palette.muted,
            'background-color': active ? palette.tint : 'transparent',
            'font-weight': active ? '680' : '540'
          }
        });
      });
    });
    const variantFor = pageId => navigation.items.some(i => i.targetId === pageId) && pageId !== baseTarget
      ? 'active-' + pageId : 'base';

    if (variantFor(firstScreenId) !== 'base') {
      ops.push({ op: 'instance.chooseVariant', componentId: rootCompId, variantId: variantFor(firstScreenId) });
    }
    if (isSidebar && !forcePhoneBar) {
      ops.push({ op: 'component.editPhone', componentId: rootCompId, hidden: true });
    }
    const firstDesktopNav = firstDesktop.layers.find(l => l.key === keyPrefix);
    const firstPhoneNav = firstPhone.layers.find(l => l.key === keyPrefix);
    for (const page of navPages.slice(1)) {
      const pDesktop = desktops.get(page.id);
      const pPhone = phones.get(page.id);
      const pLayer = pPhone.layers.find(l => l.key === keyPrefix);
      const instId = allocateId(`${page.id}-${keyPrefix}`, used);
      const dFrame = forcePhoneBar
        ? pLayer.frame
        : isSidebar
          ? { ...firstDesktopNav.frame, height: pDesktop.canvas.height }
          : navigation.mode === 'tabbar'
            ? { ...firstDesktopNav.frame, y: Math.max(0, pDesktop.canvas.height - firstDesktopNav.frame.height) }
            : firstDesktopNav.frame;
      ops.push({
        op: 'instance.insert', surfaceId: page.id, id: instId,
        definitionId: defId, variantId: variantFor(page.id), frame: dFrame
      });
      if (forcePhoneBar) {
        ops.push({ op: 'component.edit', componentId: instId, hidden: true });
        ops.push({ op: 'component.editPhone', componentId: instId, hidden: false, frame: pLayer.frame });
      } else if (isSidebar) {
        ops.push({ op: 'component.editPhone', componentId: instId, hidden: true });
      } else {
        const phoneRef = pLayer?.frame ?? firstPhoneNav?.frame;
        if (phoneRef) {
          const pFrame = navigation.mode === 'tabbar'
            ? { ...phoneRef, y: Math.max(0, pPhone.canvas.height - phoneRef.height) }
            : phoneRef;
          ops.push({ op: 'component.editPhone', componentId: instId, frame: pFrame });
        }
      }
    }
  };

  if (isSidebar) {
    // Capture desktop sidebar on first page, and add compact phone topbar for phone views.
    captureNavShell('nav-shell', 'nav-sidebar-def', '侧边导航栏', false);
    // Add phone-only topbar on first page, then capture & insert on other pages.
    const phoneBarLayers = [];
    buildNavigationNodes(phoneBarLayers, navigation, navigation.items[0].targetId, 'phone', brand,
      firstPhone.canvas.width, firstPhone.canvas.height, palette, { keyPrefix: 'nav-phone', hidden: true, forceTop: true });
    for (const node of phoneBarLayers) {
      const { key, parentKey, action, ...design } = node;
      const cid = allocateId(`${firstScreenId}-${key}`, used);
      firstIds.set(key, cid);
      const op = {
        op: 'component.add', surfaceId: firstScreenId, id: cid, ...design,
        name: design.name.slice(0, 120),
        ...(parentKey ? { parentId: firstIds.get(parentKey) } : {}),
        ...(key === 'nav-phone' ? { phone: { hidden: false, frame: node.frame } } : {})
      };
      ops.push(op);
      if (action) {
        ops.push({
          op: 'action.set', componentId: cid, kind: action.kind, targetId: action.targetId ?? null,
          actionId: allocateId(cid + '-click', usedActions)
        });
      }
    }
    captureNavShell('nav-phone', 'nav-mobile-def', '移动端导航栏', true);
  } else {
    captureNavShell('nav-shell', 'nav-shell-def', navigation.mode === 'tabbar' ? '底部标签栏' : '顶部导航栏', false);
  }
  return ops;
}

export function composePrototype(project, brief) {
  ensure(asRecord(project) && Array.isArray(project.surfaces) && Array.isArray(project.definitions) &&
    Array.isArray(project.assets), 'project', '需要已经加载的 v3 工程');
  const existing = verifyBrief(project, brief);
  const palette = paletteFor(brief);
  const allComponents = [...project.surfaces, ...project.definitions.map(item => item.master)].flatMap(item => item.components);
  const used = new Set(allComponents.map(item => item.id));
  const usedActions = new Set(allComponents.filter(item => item.action).map(item => item.action.id));
  const usedDefIds = new Set([...project.definitions.map(d => d.id), ...project.surfaces.map(s => s.id), ...brief.screens.map(s => s.id)]);
  const extract = brief.extractComponents !== false;
  const pageScreens = brief.screens.filter(screen => (screen.kind ?? 'page') === 'page');
  const shouldExtractNav = extract && Boolean(brief.navigation) && pageScreens.length >= 2;
  const firstNavPageId = pageScreens[0]?.id;

  const operations = [];
  const draw = [];
  const postDraw = [];
  const surfaces = [];
  const pageIds = new Map();
  const desktops = new Map();
  const phones = new Map();

  for (const [index, screen] of brief.screens.entries()) {
    const kind = screen.kind ?? 'page';
    const includeNav = !shouldExtractNav || screen.id === firstNavPageId;
    const desktop = arrange(screen, 'desktop', brief.brand, palette, kind === 'page' ? brief.navigation : null, { includeNav });
    const phone = arrange(screen, 'phone', brief.brand, palette, kind === 'page' ? brief.navigation : null,
      { includeNav: includeNav && (!shouldExtractNav || brief.navigation?.mode !== 'sidebar') });
    if (shouldExtractNav && kind === 'page' && brief.navigation?.mode === 'sidebar') {
      const pPhone = arrange(screen, 'phone', brief.brand, palette, brief.navigation, { includeNav: true });
      phones.set(screen.id, pPhone);
      phone.canvas = pPhone.canvas;
    } else {
      phones.set(screen.id, phone);
    }
    desktops.set(screen.id, desktop);

    const path = 'brief.screens[' + index + ']';
    ensure(Math.max(desktop.canvas.height, phone.canvas.height) <= ARTBOARD_LIMIT, path,
      '内容超过画板最大高度。请拆成多个页面或缩短区块');
    ensure(desktop.layers.length <= MAX_BOARD_OBJECTS, path, '画板对象太多。请拆成多个页面');
    const { id, name } = screen;
    const previous = existing.get(id);
    if (previous) {
      if (previous.name !== name) operations.push({ op: 'surface.rename', surfaceId: id, name });
      operations.push({ op: 'surface.setLayout', surfaceId: id, layout: 'free', canvas: desktop.canvas });
      if (screen.presentation) operations.push({ op: 'surface.edit', surfaceId: id, presentation: screen.presentation });
    } else {
      operations.push({ op: 'surface.add', id, name, kind, layout: 'free', canvas: desktop.canvas,
        ...(screen.presentation ? { presentation: screen.presentation } : {}) });
    }
    operations.push({ op: 'surface.enablePhone', surfaceId: id, canvas: phone.canvas });
    const base = previous?.layers.find(layer => layer.id === BASE_LAYER_ID);
    let layerId;
    if (base?.locked || base?.hidden) {
      layerId = allocateId('composition', new Set(previous.layers.map(layer => layer.id)));
      operations.push({ op: 'layer.add', surfaceId: id, id: layerId, name: '生成设计' });
    }
    const { ops, ids } = buildLayerOperations(screen, desktop, phone, used, usedActions, layerId);
    draw.push(...ops);
    pageIds.set(id, ids);

    if (extract) {
      for (const capture of desktop.tabCaptures) {
        postDraw.push(...emitTabComponentOperations(capture, ids, used, usedDefIds));
      }
    }
    surfaces.push({ id, name, kind, desktop: desktop.canvas, phone: phone.canvas, objects: desktop.layers.length });
  }

  const current = existing.get(project.startPageId);
  const firstPage = surfaces.find(surface => surface.kind === 'page');
  const start = brief.startPageId ?? (current?.components.length ? current.id : firstPage?.id ?? current?.id);
  ensure(isId(start), 'brief.startPageId', '工程需要一个起始页');
  if (start !== project.startPageId) operations.push({ op: 'project.setStart', surfaceId: start });
  operations.push(...draw, ...postDraw);

  if (shouldExtractNav) {
    operations.push(...emitNavExtractionOperations({
      navPages: pageScreens, navigation: brief.navigation, brand: brief.brand, palette,
      pageIds, desktops, phones, used, usedDefIds, usedActions
    }));
  }

  ensure(operations.length <= MAX_OPERATIONS, 'brief.screens', `简报超过一次提交的 ${MAX_OPERATIONS} 条操作。请拆成几批生成`);
  return { operations, surfaces };
}
