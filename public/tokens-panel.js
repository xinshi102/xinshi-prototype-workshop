const SWATCHES = [
  ['#ffffff', '纯白'], ['#fafafa', '纸灰'], ['#f4f4f5', '浅灰'], ['#e4e4e7', '线框灰'],
  ['#a1a1aa', '中灰'], ['#52525b', '石墨灰'], ['#18181b', '铅墨黑'], ['#09090b', '纯黑'],
  ['#2563eb', '钴蓝'], ['#16a34a', '通行绿'], ['#d97706', '琥珀'], ['#dc2626', '警示红']
];

const PROJECT_ACCENTS = [
  ['#18181b', '铅墨'], ['#2563eb', '钴蓝'], ['#0f766e', '青石'], ['#b45309', '赭石'], ['#dc2626', '朱砂']
];

const TYPE_TOKENS = [
  ['大标题', { 'font-size': '28px', 'font-weight': '700', 'line-height': '1.25' }],
  ['小标题', { 'font-size': '18px', 'font-weight': '650', 'line-height': '1.35' }],
  ['正文', { 'font-size': '14px', 'font-weight': '450', 'line-height': '1.6' }],
  ['注释', { 'font-size': '12px', 'font-weight': '500', 'line-height': '1.45' }]
];

const RADIUS_TOKENS = [
  ['0', '0px'], ['6', '6px'], ['10', '10px'], ['16', '16px'], ['全圆', '999px']
];

const SHADOW_TOKENS = [
  ['无', 'none'],
  ['轻', '0px 2px 8px 0px rgba(9,9,11,0.06)'],
  ['中', '0px 8px 24px 0px rgba(9,9,11,0.10)'],
  ['浮层', '0px 18px 44px 0px rgba(9,9,11,0.16)']
];

export function createTokensPanel({ mount, artboardMount, getSingle, getProject, onApplyStyle, onBatchOps }) {
  if (mount) {
    const header = document.createElement('div');
    header.className = 'tokens-header';
    header.innerHTML = '<span>设计规范预设</span><small>点选=填充 · Shift=文字 · Alt=描边</small>';

    const swatchRow = document.createElement('div');
    swatchRow.className = 'token-swatches';
    for (const [hex, name] of SWATCHES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'token-swatch';
      btn.style.backgroundColor = hex;
      btn.title = `${name} (${hex})`;
      btn.setAttribute('aria-label', `${name} ${hex}`);
      btn.onclick = event => {
        const obj = getSingle();
        if (!obj) return;
        const prop = event.altKey ? 'border-color' : event.shiftKey ? 'color' : (obj.kind === 'text' || obj.kind === 'icon' || obj.kind === 'check' ? 'color' : 'background-color');
        onApplyStyle(obj.id, { [prop]: hex });
      };
      swatchRow.append(btn);
    }

    const typeGroup = document.createElement('div');
    typeGroup.className = 'token-row';
    typeGroup.innerHTML = '<span class="token-row-label">字阶</span>';
    const typePills = document.createElement('div');
    typePills.className = 'token-pills';
    for (const [label, patch] of TYPE_TOKENS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.onclick = () => {
        const obj = getSingle();
        if (obj) onApplyStyle(obj.id, patch);
      };
      typePills.append(btn);
    }
    typeGroup.append(typePills);

    const radiusGroup = document.createElement('div');
    radiusGroup.className = 'token-row';
    radiusGroup.innerHTML = '<span class="token-row-label">圆角</span>';
    const radiusPills = document.createElement('div');
    radiusPills.className = 'token-pills';
    for (const [label, radius] of RADIUS_TOKENS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.onclick = () => {
        const obj = getSingle();
        if (obj) onApplyStyle(obj.id, { 'border-radius': radius });
      };
      radiusPills.append(btn);
    }
    radiusGroup.append(radiusPills);

    const shadowGroup = document.createElement('div');
    shadowGroup.className = 'token-row';
    shadowGroup.innerHTML = '<span class="token-row-label">阴影</span>';
    const shadowPills = document.createElement('div');
    shadowPills.className = 'token-pills';
    for (const [label, shadow] of SHADOW_TOKENS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.onclick = () => {
        const obj = getSingle();
        if (obj) onApplyStyle(obj.id, { 'box-shadow': shadow });
      };
      shadowPills.append(btn);
    }
    shadowGroup.append(shadowPills);

    mount.replaceChildren(header, swatchRow, typeGroup, radiusGroup, shadowGroup);
  }

  if (artboardMount) {
    const label = document.createElement('div');
    label.className = 'token-row-label';
    label.textContent = '工程主色一键替换';
    const row = document.createElement('div');
    row.className = 'token-swatches';
    for (const [hex, name] of PROJECT_ACCENTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'token-swatch';
      btn.style.backgroundColor = hex;
      btn.title = `将工程主按钮切换为「${name}」(${hex})`;
      btn.setAttribute('aria-label', `将工程主色替换为 ${name}`);
      btn.onclick = () => {
        const project = getProject();
        if (!project) return;
        const knownAccents = new Set([...PROJECT_ACCENTS.map(([c]) => c.toLowerCase()), '#245b48', '#286552', '#23634d', '#275f4b', '#1f5c4b', '#315ebe', '#5ca4ff']);
        const ops = [];
        for (const surface of project.surfaces) {
          for (const c of surface.components) {
            const bg = c.style?.['background-color']?.toLowerCase();
            if (c.kind === 'button' && (!bg || knownAccents.has(bg))) {
              ops.push({
                op: 'component.edit',
                componentId: c.id,
                style: { 'background-color': hex, 'border-color': hex, color: '#ffffff' }
              });
            }
          }
        }
        if (ops.length) onBatchOps(ops, `已将工程主按钮更新为${name}`);
      };
      row.append(btn);
    }
    artboardMount.replaceChildren(label, row);
  }
}
