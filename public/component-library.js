export const BASE_VARIANT = 'base';

const baseVariant = Object.freeze({ id: BASE_VARIANT, name: '默认', overrides: Object.freeze({}) });

export function findDefinition(project, id) {
  return project?.definitions?.find(definition => definition.id === id);
}

export function findVariant(definition, id = BASE_VARIANT) {
  if (!definition) return undefined;
  return id === BASE_VARIANT ? baseVariant : definition.variants.find(variant => variant.id === id);
}

export function layerWithVariant(layer, override) {
  const projection = structuredClone(layer);
  if (!override) return projection;

  const { frame, style, hoverStyle, autoLayout, ...properties } = override;
  Object.assign(projection, properties);
  if (projection.variant === null) delete projection.variant;
  if (frame) projection.frame = { ...projection.frame, ...frame };
  if (autoLayout === null) delete projection.autoLayout;
  else if (autoLayout) projection.autoLayout = { ...projection.autoLayout, ...autoLayout };
  if (hoverStyle === null) delete projection.hoverStyle;
  else if (hoverStyle) {
    const effectiveHover = { ...projection.hoverStyle };
    for (const [key, value] of Object.entries(hoverStyle)) {
      if (value === null) delete effectiveHover[key];
      else effectiveHover[key] = value;
    }
    if (Object.keys(effectiveHover).length) projection.hoverStyle = effectiveHover;
    else delete projection.hoverStyle;
  }
  if (style) {
    const effective = { ...projection.style };
    for (const [key, value] of Object.entries(style)) {
      if (value === null) delete effective[key];
      else effective[key] = value;
    }
    if (Object.keys(effective).length) projection.style = effective;
    else delete projection.style;
  }
  return projection;
}

export function effectiveMaster(definition, variantId = BASE_VARIANT) {
  const variant = findVariant(definition, variantId);
  if (!variant) return undefined;
  const { components, ...board } = definition.master;
  return {
    ...structuredClone(board),
    components: components.map(layer => {
      const override = Object.hasOwn(variant.overrides, layer.id) ? variant.overrides[layer.id] : undefined;
      return layerWithVariant(layer, override);
    })
  };
}

export function resolvedInstance(project, node) {
  if (node?.kind !== 'instance') return undefined;
  const definition = findDefinition(project, node.definitionId);
  const variant = findVariant(definition, node.variantId);
  if (!variant) return undefined;
  return { definition, variant, surface: effectiveMaster(definition, variant.id) };
}

export function percentFrame(frame, parent) {
  const horizontal = Math.max(1, parent.width);
  const vertical = Math.max(1, parent.height);
  return {
    left: frame.x / horizontal * 100 + '%',
    top: frame.y / vertical * 100 + '%',
    width: frame.width / horizontal * 100 + '%',
    height: frame.height / vertical * 100 + '%'
  };
}
