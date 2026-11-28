export function createAnnotationLayer({ stageArea, toggleBtn, getSurface, isFree, getArtboardRect, onAdd, onEdit, onRemove }) {
  if (!stageArea) return { sync() {}, isPlacing: () => false, close() {} };

  const overlay = document.createElement('div');
  overlay.className = 'annotation-overlay';
  overlay.hidden = true;
  stageArea.append(overlay);

  const popover = document.createElement('div');
  popover.className = 'annotation-popover';
  popover.hidden = true;
  stageArea.append(popover);

  let placing = false;
  let activeNoteId = null;

  function closePopover() {
    popover.hidden = true;
    activeNoteId = null;
  }

  function setPlacing(next) {
    placing = Boolean(next);
    if (toggleBtn) toggleBtn.setAttribute('aria-pressed', String(placing));
    overlay.dataset.placing = String(placing);
    if (!placing) closePopover();
    sync();
  }

  function openEditor({ mode, x, y, note }) {
    closePopover();
    activeNoteId = note?.id ?? null;
    popover.innerHTML = `
      <div class="annotation-popover-head">
        <strong>${mode === 'add' ? '新增原型批注' : '编辑批注'}</strong>
        <button type="button" class="quiet" data-note-close aria-label="关闭">×</button>
      </div>
      <label>标题<input type="text" maxlength="120" data-note-title placeholder="例如：此处超出省略 / 点击校验"></label>
      <label>详细说明<textarea rows="3" maxlength="1200" data-note-body placeholder="补充状态流转、接口约束或边界条件…"></textarea></label>
      <div class="annotation-popover-actions">
        ${mode === 'edit' ? '<button type="button" class="quiet danger" data-note-delete>删除</button>' : '<span></span>'}
        <button type="button" class="primary" data-note-save>保存批注</button>
      </div>
    `;
    const titleInput = popover.querySelector('[data-note-title]');
    const bodyInput = popover.querySelector('[data-note-body]');
    titleInput.value = note?.title ?? '';
    bodyInput.value = note?.body ?? '';

    const rect = getArtboardRect();
    const pxX = rect ? rect.left + (note?.x ?? x) * rect.scale : 80;
    const pxY = rect ? rect.top + (note?.y ?? y) * rect.scale : 80;
    const areaRect = stageArea.getBoundingClientRect();
    popover.style.left = Math.max(12, Math.min(areaRect.width - 270, pxX + 14)) + 'px';
    popover.style.top = Math.max(12, Math.min(areaRect.height - 230, pxY - 12)) + 'px';
    popover.hidden = false;
    titleInput.focus();

    popover.querySelector('[data-note-close]').onclick = closePopover;
    popover.querySelector('[data-note-save]').onclick = () => {
      const title = titleInput.value.trim();
      if (!title) { titleInput.focus(); return; }
      const body = bodyInput.value.trim();
      if (mode === 'add') onAdd({ x, y, title, body });
      else onEdit({ id: note.id, title, body });
      closePopover();
      setPlacing(false);
    };
    const delBtn = popover.querySelector('[data-note-delete]');
    if (delBtn) {
      delBtn.onclick = () => {
        onRemove(note.id);
        closePopover();
      };
    }
  }

  overlay.addEventListener('click', event => {
    const surface = getSurface();
    if (!surface || !placing || !isFree()) return;
    if (event.target.closest('.annotation-pin')) return;
    const rect = getArtboardRect();
    if (!rect || !rect.scale) return;
    const x = Math.round((event.offsetX) / rect.scale);
    const y = Math.round((event.offsetY) / rect.scale);
    if (x < 0 || y < 0) return;
    openEditor({ mode: 'add', x, y });
  });

  function sync() {
    const surface = getSurface();
    const notes = surface?.annotations ?? [];
    const visible = Boolean(surface && isFree() && (placing || notes.length));
    overlay.hidden = !visible;
    if (!visible) {
      closePopover();
      return;
    }
    const rect = getArtboardRect();
    if (!rect) { overlay.hidden = true; return; }
    overlay.style.left = rect.left + 'px';
    overlay.style.top = rect.top + 'px';
    overlay.style.width = rect.width + 'px';
    overlay.style.height = rect.height + 'px';
    overlay.replaceChildren(...notes.map((note, idx) => {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'annotation-pin';
      pin.style.left = (note.x * rect.scale) + 'px';
      pin.style.top = (note.y * rect.scale) + 'px';
      pin.textContent = String(idx + 1);
      pin.title = note.title + (note.body ? ' · ' + note.body : '');
      pin.setAttribute('aria-pressed', String(note.id === activeNoteId));
      pin.onclick = event => {
        event.stopPropagation();
        openEditor({ mode: 'edit', note });
      };
      return pin;
    }));
  }

  if (toggleBtn) {
    toggleBtn.onclick = () => setPlacing(!placing);
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (placing || !popover.hidden)) {
      closePopover();
      setPlacing(false);
    }
  });

  return { sync, isPlacing: () => placing, close: () => setPlacing(false) };
}
