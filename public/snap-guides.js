function anchors(box) {
  return {
    x: [box.x, box.x + box.width / 2, box.x + box.width],
    y: [box.y, box.y + box.height / 2, box.y + box.height]
  };
}

export function computeSnap(moving, candidates, { threshold = 5 } = {}) {
  const m = anchors(moving);
  let bestX = { dist: threshold + 1, delta: 0, pos: null, spans: [] };
  let bestY = { dist: threshold + 1, delta: 0, pos: null, spans: [] };

  for (const cand of candidates) {
    if (!cand || !Number.isFinite(cand.x) || !Number.isFinite(cand.width)) continue;
    const c = anchors(cand);
    for (const mx of m.x) {
      for (const cx of c.x) {
        const delta = cx - mx;
        const dist = Math.abs(delta);
        if (dist <= threshold) {
          const span = [Math.min(moving.y, cand.y), Math.max(moving.y + moving.height, cand.y + cand.height)];
          if (dist < bestX.dist - 0.01) {
            bestX = { dist, delta, pos: cx, spans: [span] };
          } else if (Math.abs(dist - bestX.dist) <= 0.01 && bestX.pos === cx) {
            bestX.spans.push(span);
          }
        }
      }
    }
    for (const my of m.y) {
      for (const cy of c.y) {
        const delta = cy - my;
        const dist = Math.abs(delta);
        if (dist <= threshold) {
          const span = [Math.min(moving.x, cand.x), Math.max(moving.x + moving.width, cand.x + cand.width)];
          if (dist < bestY.dist - 0.01) {
            bestY = { dist, delta, pos: cy, spans: [span] };
          } else if (Math.abs(dist - bestY.dist) <= 0.01 && bestY.pos === cy) {
            bestY.spans.push(span);
          }
        }
      }
    }
  }

  const guides = [];
  if (bestX.pos !== null) {
    const start = Math.min(...bestX.spans.map(s => s[0]));
    const end = Math.max(...bestX.spans.map(s => s[1]));
    guides.push({ axis: 'x', pos: bestX.pos, start, end });
  }
  if (bestY.pos !== null) {
    const start = Math.min(...bestY.spans.map(s => s[0]));
    const end = Math.max(...bestY.spans.map(s => s[1]));
    guides.push({ axis: 'y', pos: bestY.pos, start, end });
  }
  return { dx: bestX.delta, dy: bestY.delta, guides };
}

export function createSnapOverlay(doc) {
  let layer;

  function ensureLayer(containerEl) {
    if (!containerEl) return null;
    if (!layer || !layer.isConnected || layer.parentElement !== containerEl) {
      layer?.remove();
      layer = doc.createElement('div');
      layer.className = 'ws-snap-overlay';
      layer.setAttribute('aria-hidden', 'true');
      containerEl.append(layer);
    }
    return layer;
  }

  return {
    show(containerEl, guides) {
      if (!guides?.length) {
        this.clear();
        return;
      }
      const host = ensureLayer(containerEl);
      if (!host) return;
      const lines = guides.map(guide => {
        const el = doc.createElement('div');
        el.className = guide.axis === 'x' ? 'ws-snap-line ws-snap-line-x' : 'ws-snap-line ws-snap-line-y';
        if (guide.axis === 'x') {
          el.style.left = guide.pos + 'px';
          el.style.top = guide.start + 'px';
          el.style.height = Math.max(1, guide.end - guide.start) + 'px';
        } else {
          el.style.top = guide.pos + 'px';
          el.style.left = guide.start + 'px';
          el.style.width = Math.max(1, guide.end - guide.start) + 'px';
        }
        return el;
      });
      host.replaceChildren(...lines);
    },
    clear() {
      if (layer) layer.replaceChildren();
    }
  };
}
