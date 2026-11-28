export const AUTO_DIRECTIONS = Object.freeze(['row', 'column']);
export const AUTO_ALIGN = Object.freeze(['start', 'center', 'end', 'stretch']);
export const AUTO_JUSTIFY = Object.freeze(['start', 'center', 'end', 'between']);
export const AUTO_LIMIT = 240;
export const DEFAULT_AUTO_LAYOUT = Object.freeze({
  direction: 'column',
  gap: 12,
  paddingX: 16,
  paddingY: 16,
  align: 'stretch',
  justify: 'start',
  wrap: false
});

const AUTO_KEYS = ['direction', 'gap', 'paddingX', 'paddingY', 'align', 'justify', 'wrap'];
const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const alignMap = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' };
const justifyMap = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' };

export function isAutoLayoutGroup(component) {
  return Boolean(component?.kind === 'group' && component.autoLayout);
}

export function normalizeAutoLayout(value) {
  const input = isRecord(value) ? value : {};
  return {
    direction: input.direction ?? DEFAULT_AUTO_LAYOUT.direction,
    gap: input.gap ?? DEFAULT_AUTO_LAYOUT.gap,
    paddingX: input.paddingX ?? DEFAULT_AUTO_LAYOUT.paddingX,
    paddingY: input.paddingY ?? DEFAULT_AUTO_LAYOUT.paddingY,
    align: input.align ?? DEFAULT_AUTO_LAYOUT.align,
    justify: input.justify ?? DEFAULT_AUTO_LAYOUT.justify,
    wrap: Boolean(input.wrap)
  };
}

export function validateAutoLayout(value, requireThat) {
  requireThat(isRecord(value), '自动布局配置须为对象');
  requireThat(Object.keys(value).every(key => AUTO_KEYS.includes(key)), '自动布局包含未知属性');
  requireThat(AUTO_DIRECTIONS.includes(value.direction), '自动布局方向须为 row 或 column');
  for (const key of ['gap', 'paddingX', 'paddingY']) {
    requireThat(Number.isFinite(value[key]) && value[key] >= 0 && value[key] <= AUTO_LIMIT,
      `自动布局 ${key} 须在 0–${AUTO_LIMIT} px 内`);
  }
  requireThat(AUTO_ALIGN.includes(value.align), '自动布局交叉轴对齐无效');
  requireThat(AUTO_JUSTIFY.includes(value.justify), '自动布局主轴分布无效');
  requireThat(value.wrap === undefined || typeof value.wrap === 'boolean', '自动布局换行选项须为布尔值');
}

export function autoLayoutContainerStyle(autoLayout) {
  const cfg = normalizeAutoLayout(autoLayout);
  return {
    display: 'flex',
    'flex-direction': cfg.direction,
    gap: cfg.gap + 'px',
    'padding-top': cfg.paddingY + 'px',
    'padding-bottom': cfg.paddingY + 'px',
    'padding-left': cfg.paddingX + 'px',
    'padding-right': cfg.paddingX + 'px',
    'align-items': alignMap[cfg.align],
    'justify-content': justifyMap[cfg.justify],
    'flex-wrap': cfg.wrap ? 'wrap' : 'nowrap'
  };
}

export function autoLayoutChildStyle(component, parentAutoLayout) {
  const cfg = normalizeAutoLayout(parentAutoLayout);
  const frame = component.frame ?? { width: 100, height: 40 };
  const stretchCross = cfg.align === 'stretch';
  return {
    position: 'relative',
    width: cfg.direction === 'column' && stretchCross ? '100%' : frame.width + 'px',
    height: cfg.direction === 'row' && stretchCross ? '100%' : frame.height + 'px',
    flex: component.layoutGrow ? '1 1 0%' : '0 0 auto'
  };
}

export function computeAutoChildBoxes(parentInnerBox, autoLayout, children) {
  const cfg = normalizeAutoLayout(autoLayout);
  const boxes = new Map();
  const visible = children.filter(child => !child.hidden && child.frame);
  if (!visible.length) return boxes;

  const isRow = cfg.direction === 'row';
  const mainAxis = isRow ? 'width' : 'height';
  const crossAxis = isRow ? 'height' : 'width';
  const mainStart = parentInnerBox[isRow ? 'x' : 'y'] + (isRow ? cfg.paddingX : cfg.paddingY);
  const crossStart = parentInnerBox[isRow ? 'y' : 'x'] + (isRow ? cfg.paddingY : cfg.paddingX);
  const innerMain = Math.max(0, parentInnerBox[mainAxis] - 2 * (isRow ? cfg.paddingX : cfg.paddingY));
  const innerCross = Math.max(0, parentInnerBox[crossAxis] - 2 * (isRow ? cfg.paddingY : cfg.paddingX));

  // Partition children into flex lines (single line unless wrap is enabled).
  const lines = [];
  let line = [];
  let lineMain = 0;
  for (const child of visible) {
    const baseMain = child.layoutGrow ? 0 : child.frame[mainAxis];
    const needed = line.length ? baseMain + cfg.gap : baseMain;
    if (cfg.wrap && line.length && lineMain + needed > innerMain) {
      lines.push(line);
      line = [child];
      lineMain = baseMain;
    } else {
      line.push(child);
      lineMain += needed;
    }
  }
  if (line.length) lines.push(line);

  const lineMetrics = lines.map(items => {
    const fixedMain = items.reduce((sum, item) => sum + (item.layoutGrow ? 0 : item.frame[mainAxis]), 0);
    const gaps = cfg.gap * Math.max(0, items.length - 1);
    const growCount = items.filter(item => item.layoutGrow).length;
    const remaining = Math.max(0, innerMain - fixedMain - gaps);
    const growSize = growCount ? remaining / growCount : 0;
    const totalMain = fixedMain + gaps + (growCount ? remaining : 0);
    const maxCross = Math.max(0, ...items.map(item => item.frame[crossAxis]));
    return { items, growSize, totalMain, maxCross };
  });

  const totalLinesCross = lineMetrics.reduce((sum, item) => sum + item.maxCross, 0) +
    cfg.gap * Math.max(0, lineMetrics.length - 1);
  let crossCursor = crossStart;

  for (const metric of lineMetrics) {
    const lineCross = lines.length === 1 && !cfg.wrap ? innerCross : Math.max(metric.maxCross, cfg.align === 'stretch' && lines.length === 1 ? innerCross : metric.maxCross);
    const freeMain = Math.max(0, innerMain - metric.totalMain);
    let mainGap = cfg.gap;
    let mainCursor = mainStart;
    if (cfg.justify === 'center') mainCursor += freeMain / 2;
    else if (cfg.justify === 'end') mainCursor += freeMain;
    else if (cfg.justify === 'between' && metric.items.length > 1 && !metric.items.some(item => item.layoutGrow)) {
      mainGap = cfg.gap + freeMain / (metric.items.length - 1);
    }

    for (const child of metric.items) {
      const mSize = child.layoutGrow ? metric.growSize : child.frame[mainAxis];
      const cSize = cfg.align === 'stretch' ? Math.max(0, lineCross) : child.frame[crossAxis];
      let cOffset = crossCursor;
      if (cfg.align === 'center') cOffset += (lineCross - cSize) / 2;
      else if (cfg.align === 'end') cOffset += lineCross - cSize;
      boxes.set(child.id, isRow
        ? { x: mainCursor, y: cOffset, width: mSize, height: cSize }
        : { x: cOffset, y: mainCursor, width: cSize, height: mSize });
      mainCursor += mSize + mainGap;
    }
    crossCursor += (lines.length === 1 && !cfg.wrap ? Math.max(innerCross, totalLinesCross) : lineCross) + cfg.gap;
  }
  return boxes;
}
