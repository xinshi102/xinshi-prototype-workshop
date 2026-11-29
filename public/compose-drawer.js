import { PROJECT_TEMPLATES } from './templates.js';

const SECTION_CHOICES = [
  ['metrics', '指标卡组'],
  ['toolbar', '筛选工具栏'],
  ['table', '数据表格'],
  ['tabs', '交互标签页'],
  ['cards', '内容卡片'],
  ['timeline', '时间线'],
  ['split', '双栏工作区'],
  ['form', '表单输入']
];

export function createComposeDrawer({ drawerEl, openBtn, api, getProject, onApplied, onStatus }) {
  if (!drawerEl) return { open() {}, close() {} };

  let mode = 'visual';

  function buildBriefFromForm() {
    const theme = drawerEl.querySelector('[data-compose-theme]').value;
    const brand = drawerEl.querySelector('[data-compose-brand]').value.trim() || '工作台';
    const pageTitle = drawerEl.querySelector('[data-compose-title]').value.trim() || '总览页面';
    const navMode = drawerEl.querySelector('[data-compose-nav]').value;
    const selectedSections = [...drawerEl.querySelectorAll('[data-compose-sec]:checked')].map(el => el.value);

    const sections = [];
    for (const kind of selectedSections) {
      if (kind === 'metrics') {
        sections.push({
          kind: 'metrics', title: '核心指标',
          items: [
            { label: '活跃项目', value: '12', delta: '+3', tone: 'up' },
            { label: '本周交付', value: '28', delta: '+14%', tone: 'up' },
            { label: '组件复用', value: '84%', delta: '健康', tone: 'neutral' }
          ]
        });
      } else if (kind === 'toolbar') {
        sections.push({ kind: 'toolbar', title: '筛选操作', searchPlaceholder: '搜索关键词...', filters: ['全部', '进行中', '已完成'] });
      } else if (kind === 'table') {
        sections.push({
          kind: 'table', title: '数据明细', columns: ['名称', '负责人', '更新时间'],
          rows: [
            { cells: ['主工作区排版', '信使', '刚刚'], badge: '进行中', badgeTone: 'neutral' },
            { cells: ['白纸主题规范', '设计组', '今天'], badge: '已完成', badgeTone: 'success' }
          ]
        });
      } else if (kind === 'tabs') {
        sections.push({
          kind: 'tabs', title: '分类视图',
          tabs: [
            { id: 't1', label: '推荐视图', summary: '优先查看今日重点任务。', items: [{ title: '任务 A', body: '已对齐交付时间线' }] },
            { id: 't2', label: '归档记录', summary: '过往迭代沉淀归档。', items: [{ title: '版本回顾', body: '保留全部决策记录' }] }
          ]
        });
      } else if (kind === 'cards') {
        sections.push({
          kind: 'cards', title: '精选模块',
          cards: [
            { eyebrow: '01', title: '核心能力', body: '支持跨页面连线与自动布局排版。' },
            { eyebrow: '02', title: '快速验证', body: '可一键导出独立 HTML 演示包。' }
          ]
        });
      } else if (kind === 'timeline') {
        sections.push({
          kind: 'timeline', title: '最近动态',
          items: [
            { time: '14:00', title: '方案定稿', body: '确认桌面与手机双断点结构', badge: '通过' },
            { time: '11:20', title: '初次生成', body: '生成页面骨架与主组件', badge: '记录' }
          ]
        });
      } else if (kind === 'split') {
        sections.push({
          kind: 'split', title: '双栏工作区', ratio: '50-50',
          left: { title: '左侧概览', body: '聚焦核心输入与摘要。' },
          right: { title: '右侧明细', body: '展示上下文和交互动作。' }
        });
      } else if (kind === 'form') {
        sections.push({
          kind: 'form', title: '快速提交',
          fields: [{ kind: 'text', label: '项目名称', placeholder: '输入名称...' }, { kind: 'check', label: '同步通知协作方', checked: true }],
          actions: [{ text: '提交保存', action: { kind: 'showToast', targetId: null, message: '已保存提交' }, weight: 'primary' }]
        });
      }
    }

    const screenId = 'gen-' + crypto.randomUUID().slice(0, 6);
    const screen = {
      id: screenId,
      name: pageTitle,
      hero: {
        eyebrow: brand.toUpperCase(),
        title: pageTitle,
        summary: '由工坊简报生成器构建，可在画布中自由微调所有文案与样式。'
      },
      ...(sections.length ? { sections } : {})
    };
    const brief = { theme, brand, screens: [screen] };
    if (navMode !== 'none') {
      brief.navigation = {
        mode: navMode,
        items: [
          { label: pageTitle.slice(0, 12), targetId: screenId, icon: 'layers' },
          { label: '返回首页', targetId: getProject()?.startPageId || 'home', icon: 'home' }
        ]
      };
    }
    return brief;
  }

  function render() {
    drawerEl.innerHTML = `
      <div class="compose-panel" role="dialog" aria-label="AI 简报生成器">
        <header class="compose-header">
          <div>
            <h2>AI 简报生成页面</h2>
            <p class="hint">调用本地 compose 引擎自动排版，支持 ⌘Z 一键撤销。</p>
          </div>
          <button type="button" class="quiet" data-compose-close aria-label="关闭">×</button>
        </header>
        <div class="segments compose-tabs" role="group">
          <button type="button" data-compose-mode="visual" aria-pressed="true">可视构建</button>
          <button type="button" data-compose-mode="json" aria-pressed="false">JSON 简报</button>
        </div>
        <div class="compose-body">
          <div data-compose-visual>
            <div class="compose-presets">
              <span class="token-row-label">快速套用模板简报</span>
              <div class="token-pills" data-preset-chips></div>
            </div>
            <div class="fields-2">
              <label>视觉主题
                <select data-compose-theme>
                  <option value="paper">白纸铅字 (paper)</option>
                  <option value="workbench">效率工作台 (workbench)</option>
                  <option value="studio">明亮现代蓝 (studio)</option>
                  <option value="obsidian">精密暗室 (obsidian)</option>
                </select>
              </label>
              <label>全局导航
                <select data-compose-nav>
                  <option value="none">无全局导航</option>
                  <option value="topbar">顶部导航栏</option>
                  <option value="sidebar">侧边导航栏</option>
                  <option value="tabbar">底部 TabBar</option>
                </select>
              </label>
            </div>
            <div class="fields-2">
              <label>品牌 / 团队名<input type="text" data-compose-brand value="信使工坊" maxlength="60"></label>
              <label>新增页面标题<input type="text" data-compose-title value="新建原型页" maxlength="60"></label>
            </div>
            <div class="compose-sections">
              <span class="token-row-label">包含页面区块</span>
              <div class="compose-sec-grid">
                ${SECTION_CHOICES.map(([val, label], i) =>
                  `<label class="checkbox-field"><input type="checkbox" data-compose-sec value="${val}"${i < 2 ? ' checked' : ''}>${label}</label>`
                ).join('')}
              </div>
            </div>
          </div>
          <div data-compose-json hidden>
            <label>粘贴或微调 workshop_compose JSON
              <textarea rows="14" data-compose-raw spellcheck="false"></textarea>
            </label>
          </div>
          <p class="compose-result hint" data-compose-feedback></p>
        </div>
        <footer class="compose-footer">
          <button type="button" data-compose-dry>试算校验</button>
          <button type="button" class="primary" data-compose-run>生成到当前工程</button>
        </footer>
      </div>
    `;

    const chips = drawerEl.querySelector('[data-preset-chips]');
    for (const tpl of PROJECT_TEMPLATES.filter(t => t.brief)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = tpl.name;
      b.onclick = () => {
        mode = 'json';
        syncTabs();
        drawerEl.querySelector('[data-compose-raw]').value = JSON.stringify(tpl.brief, null, 2);
        drawerEl.querySelector('[data-compose-feedback]').textContent = `已载入「${tpl.name}」多页简报，可点击试算或直接生成。`;
      };
      chips.append(b);
    }

    function syncTabs() {
      for (const btn of drawerEl.querySelectorAll('[data-compose-mode]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.composeMode === mode));
      }
      drawerEl.querySelector('[data-compose-visual]').hidden = mode !== 'visual';
      drawerEl.querySelector('[data-compose-json]').hidden = mode !== 'json';
    }

    for (const btn of drawerEl.querySelectorAll('[data-compose-mode]')) {
      btn.onclick = () => {
        if (btn.dataset.composeMode === 'json' && !drawerEl.querySelector('[data-compose-raw]').value.trim()) {
          drawerEl.querySelector('[data-compose-raw]').value = JSON.stringify(buildBriefFromForm(), null, 2);
        }
        mode = btn.dataset.composeMode;
        syncTabs();
      };
    }

    async function execute(dryRun) {
      const project = getProject();
      if (!project) return;
      const feedback = drawerEl.querySelector('[data-compose-feedback]');
      let brief;
      try {
        brief = mode === 'json' ? JSON.parse(drawerEl.querySelector('[data-compose-raw]').value) : buildBriefFromForm();
      } catch {
        feedback.textContent = 'JSON 格式有误，请检查括号与引号。';
        return;
      }
      feedback.textContent = dryRun ? '正在试算结构…' : '正在生成页面并自动排版…';
      try {
        const res = await api(`/api/projects/${project.id}/compose`, {
          revision: project.revision,
          brief,
          dryRun
        });
        if (dryRun) {
          feedback.textContent = `校验通过：将新增/更新 ${res.surfaces?.length ?? 0} 个画板，共 ${res.operationCount} 步操作。`;
        } else {
          const firstAdded = res.surfaces?.[0]?.id;
          onApplied(res.project, firstAdded);
          onStatus(`已通过简报生成 ${res.surfaces?.length ?? 1} 个画板（可用 ⌘Z 撤销）`);
          close();
        }
      } catch (err) {
        feedback.textContent = '生成失败：' + err.message;
      }
    }

    drawerEl.querySelector('[data-compose-close]').onclick = close;
    drawerEl.querySelector('[data-compose-dry]').onclick = () => execute(true);
    drawerEl.querySelector('[data-compose-run]').onclick = () => execute(false);
  }

  function open() {
    render();
    drawerEl.hidden = false;
  }
  function close() {
    drawerEl.hidden = true;
  }

  if (openBtn) openBtn.onclick = open;
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !drawerEl.hidden) close();
  });

  return { open, close };
}
