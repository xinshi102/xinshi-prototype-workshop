const CODE_LABELS = {
  OFF_CANVAS: '超出画板',
  CLIPPED_BY_CONTAINER: '被容器裁切',
  UNREACHABLE_PAGE: '页面不可达',
  OVERLAY_NO_CLOSE_ACTION: '弹层缺少关闭',
  PHONE_USES_SCALED_DESKTOP: '未单独启用手机版'
};

export function createAuditPanel({ button, panel, api, getProjectId, onLocate }) {
  function close(restoreFocus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus({ preventScroll: true });
  }

  function renderResult(report) {
    panel.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'audit-head';
    const title = document.createElement('strong');
    const warnCount = report.counts?.warning ?? 0;
    const infoCount = report.counts?.info ?? 0;
    title.textContent = warnCount + infoCount === 0
      ? '体检通过 · 无问题'
      : `发现 ${warnCount} 处警告 · ${infoCount} 处提示`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'quiet';
    closeBtn.textContent = '收起';
    closeBtn.onclick = () => close(true);
    head.append(title, closeBtn);
    panel.append(head);

    button.textContent = warnCount ? `体检 (${warnCount})` : '体检';
    button.dataset.hasWarnings = String(warnCount > 0);

    if (!report.findings?.length) {
      const ok = document.createElement('p');
      ok.className = 'hint audit-ok';
      ok.textContent = '桌面与手机画板的边界、裁切及页面可达性均正常。';
      panel.append(ok);
      return;
    }

    const list = document.createElement('div');
    list.className = 'audit-list';
    for (const item of report.findings) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'audit-item';
      row.dataset.severity = item.severity;

      const meta = document.createElement('div');
      meta.className = 'audit-item-meta';
      const tag = document.createElement('span');
      tag.className = 'audit-tag';
      tag.textContent = CODE_LABELS[item.code] ?? item.code;
      const scope = document.createElement('small');
      scope.textContent = `${item.device === 'phone' ? '手机' : '桌面'} · ${item.label || item.surfaceId}`;
      meta.append(tag, scope);

      const msg = document.createElement('div');
      msg.className = 'audit-item-msg';
      msg.textContent = item.message;

      row.append(meta, msg);
      row.onclick = () => {
        close();
        onLocate({ surfaceId: item.surfaceId, device: item.device, componentId: item.componentId });
      };
      list.append(row);
    }
    panel.append(list);
  }

  async function run() {
    const id = getProjectId();
    if (!id) return;
    if (!panel.hidden) {
      close();
      return;
    }
    button.disabled = true;
    try {
      const report = await api(`/api/projects/${encodeURIComponent(id)}/audit?device=both`);
      renderResult(report);
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
    } finally {
      button.disabled = false;
    }
  }

  button.onclick = () => { run().catch(() => {}); };
  document.addEventListener('pointerdown', event => {
    if (!panel.hidden && !panel.contains(event.target) && !button.contains(event.target)) close();
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      event.stopPropagation();
      close(true);
    }
  }, true);

  return { close, resetBadge() { button.textContent = '体检'; delete button.dataset.hasWarnings; } };
}
