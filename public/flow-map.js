export function createFlowMap({ modalEl, toggleBtn, getProject, getCurrentSurfaceId, onJumpSurface }) {
  if (!modalEl) return { open() {}, close() {} };

  function renderMiniWireframe(board) {
    const w = Math.max(1, board.canvas?.width || 960);
    const h = Math.max(1, board.canvas?.height || 680);
    const items = board.components.slice(0, 36).filter(c => !c.hidden && c.frame);
    return items.map(c => {
      const left = (c.frame.x / w * 100).toFixed(2);
      const top = (c.frame.y / h * 100).toFixed(2);
      const width = Math.max(4, c.frame.width / w * 100).toFixed(2);
      const height = Math.max(3, c.frame.height / h * 100).toFixed(2);
      const role = c.action?.kind === 'navigate' || c.action?.kind === 'openOverlay' ? 'action' : c.kind;
      return `<span class="flow-mini-box" data-role="${role}" style="left:${left}%;top:${top}%;width:${width}%;height:${height}%"></span>`;
    }).join('');
  }

  function collectEdges(project) {
    const edges = [];
    for (const surface of project.surfaces) {
      for (const comp of surface.components) {
        const kind = comp.action?.kind;
        if ((kind === 'navigate' || kind === 'openOverlay') && comp.action.targetId) {
          edges.push({
            from: surface.id,
            to: comp.action.targetId,
            kind,
            label: (comp.text || comp.name || '点击').trim().split('\n', 1)[0].slice(0, 14)
          });
        }
      }
    }
    return edges;
  }

  function drawEdges(canvasWrap, cardMap, edges) {
    const svg = canvasWrap.querySelector('.flow-map-svg');
    if (!svg) return;
    const base = canvasWrap.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${Math.max(1, canvasWrap.scrollWidth)} ${Math.max(1, canvasWrap.scrollHeight)}`);
    svg.innerHTML = `<defs>
      <marker id="flow-arrow-page" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M1 1.5 8.5 5 1 8.5Z" fill="var(--wire-page)"/>
      </marker>
      <marker id="flow-arrow-overlay" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M1 1.5 8.5 5 1 8.5Z" fill="var(--wire-overlay)"/>
      </marker>
    </defs>`;

    const pairIndex = new Map();
    for (const edge of edges) {
      const fromEl = cardMap.get(edge.from);
      const toEl = cardMap.get(edge.to);
      if (!fromEl || !toEl) continue;
      const a = fromEl.getBoundingClientRect();
      const b = toEl.getBoundingClientRect();
      const pairKey = edge.from + '->' + edge.to;
      const seq = pairIndex.get(pairKey) ?? 0;
      pairIndex.set(pairKey, seq + 1);
      const offset = (seq - 0.5) * 14;

      const x1 = a.left - base.left + a.width / 2 + canvasWrap.scrollLeft;
      const y1 = a.top - base.top + a.height / 2 + canvasWrap.scrollTop + offset;
      const x2 = b.left - base.left + b.width / 2 + canvasWrap.scrollLeft;
      const y2 = b.top - base.top + b.height / 2 + canvasWrap.scrollTop + offset;
      const dx = Math.abs(x2 - x1);
      const curve = Math.max(40, dx * 0.42);
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const d = x2 >= x1
        ? `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}`
        : `M ${x1} ${y1} C ${x1 - curve} ${y1 + 48}, ${x2 + curve} ${y2 + 48}, ${x2} ${y2}`;
      path.setAttribute('d', d);
      path.setAttribute('class', 'flow-edge');
      path.dataset.kind = edge.kind;
      path.setAttribute('marker-end', edge.kind === 'openOverlay' ? 'url(#flow-arrow-overlay)' : 'url(#flow-arrow-page)');
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = edge.label;
      path.append(title);
      svg.append(path);
    }
  }

  function render() {
    const project = getProject();
    if (!project) return;
    const currentId = getCurrentSurfaceId();
    const pages = project.surfaces.filter(s => s.kind === 'page');
    const overlays = project.surfaces.filter(s => s.kind === 'overlay');
    const edges = collectEdges(project);

    modalEl.innerHTML = `
      <div class="flow-map-dialog" role="dialog" aria-modal="true" aria-label="全局页面流程总览">
        <header class="flow-map-header">
          <div>
            <h2>全局流程总览</h2>
            <p class="hint">共 ${pages.length} 个页面、${overlays.length} 个弹层、${edges.length} 条交互连线 · 点击画板卡片直接跳转编辑</p>
          </div>
          <div class="flow-map-legend">
            <span><i class="legend-line" data-kind="navigate"></i>页面跳转</span>
            <span><i class="legend-line" data-kind="openOverlay"></i>打开弹层</span>
            <button type="button" class="quiet" data-flow-close>关闭</button>
          </div>
        </header>
        <div class="flow-map-canvas">
          <svg class="flow-map-svg" aria-hidden="true"></svg>
          <div class="flow-map-rows">
            <section class="flow-map-section">
              <h3>页面 (${pages.length})</h3>
              <div class="flow-map-grid" data-kind="page"></div>
            </section>
            ${overlays.length ? `<section class="flow-map-section">
              <h3>弹层 (${overlays.length})</h3>
              <div class="flow-map-grid" data-kind="overlay"></div>
            </section>` : ''}
          </div>
        </div>
      </div>
    `;

    const cardMap = new Map();
    const renderCards = (list, targetGrid) => {
      for (const board of list) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'flow-card';
        card.setAttribute('aria-current', String(board.id === currentId));
        const outCount = edges.filter(e => e.from === board.id).length;
        card.innerHTML = `
          <div class="flow-card-head">
            <strong></strong>
            ${board.id === project.startPageId ? '<span class="flow-badge">起始页</span>' : ''}
          </div>
          <div class="flow-card-thumb">
            ${renderMiniWireframe(board)}
          </div>
          <div class="flow-card-meta">
            <span class="flow-card-size"></span>
            <span>${outCount ? outCount + ' 条连线' : '无外链'}</span>
          </div>
        `;
        card.querySelector('strong').textContent = board.name;
        card.querySelector('.flow-card-thumb').style.backgroundColor = board.canvas?.background || '#ffffff';
        card.querySelector('.flow-card-size').textContent = `${board.canvas?.width || 960} × ${board.canvas?.height || 680}`;
        card.onclick = () => {
          close();
          onJumpSurface(board.id);
        };
        cardMap.set(board.id, card);
        targetGrid.append(card);
      }
    };

    renderCards(pages, modalEl.querySelector('.flow-map-grid[data-kind="page"]'));
    const overlayGrid = modalEl.querySelector('.flow-map-grid[data-kind="overlay"]');
    if (overlayGrid) renderCards(overlays, overlayGrid);

    modalEl.querySelector('[data-flow-close]').onclick = close;
    const canvasWrap = modalEl.querySelector('.flow-map-canvas');
    requestAnimationFrame(() => drawEdges(canvasWrap, cardMap, edges));
  }

  function open() {
    modalEl.hidden = false;
    render();
  }
  function close() {
    modalEl.hidden = true;
  }

  if (toggleBtn) toggleBtn.onclick = open;
  modalEl.addEventListener('click', event => {
    if (event.target === modalEl) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modalEl.hidden) close();
  });

  return { open, close };
}
