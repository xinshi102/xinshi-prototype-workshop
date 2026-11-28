import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { join, win32 } from 'node:path';
import { chromium } from 'playwright-core';
import { isId, WorkshopError } from './project.mjs';

const VIEWPORTS = Object.freeze({
  desktop: Object.freeze({ width: 1280, height: 900 }),
  phone: Object.freeze({ width: 390, height: 844 })
});
const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
const CLICK_ROLES = ['button', 'link', 'checkbox'];
const ASSERT_ROLES = [...CLICK_ROLES, 'dialog', 'heading', 'textbox', 'img'];
const MAX_STEPS = 8;
const MAX_HEIGHT = 2400;
const STEP_TIMEOUT = 3000;
const APP_BINARIES = [
  ['Google Chrome for Testing.app', 'Google Chrome for Testing'],
  ['Google Chrome.app', 'Google Chrome']
];
const LOCAL_IMAGE = /^\/assets\/[a-f0-9]{64}\.(?:png|jpg|webp|gif)$/;
const PROTOTYPE = '[data-surface], [data-surface] *, .ws-toast';
const record = value => value && typeof value === 'object' && !Array.isArray(value);
let inProgress = 0;

function localPreviewUrl(baseUrl, projectId, device, surfaceId) {
  let url;
  try {
    if (typeof baseUrl !== 'string') throw new TypeError();
    url = new URL(baseUrl);
  } catch {
    throw new WorkshopError('需要本机原型工坊地址');
  }
  if (url.protocol !== 'http:' || !LOOPBACK.includes(url.hostname) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new WorkshopError('只接受本机原型工坊的 HTTP 地址');
  }
  if (!isId(projectId) || (surfaceId !== undefined && !isId(surfaceId))) {
    throw new WorkshopError('工程或画面标识无效');
  }
  url.pathname = '/preview/' + projectId;
  url.searchParams.set('device', device);
  url.searchParams.set('review', '1');
  if (surfaceId !== undefined) url.searchParams.set('surface', surfaceId);
  return url;
}

function checkSteps(steps) {
  if (!Array.isArray(steps) || steps.length > MAX_STEPS) throw new WorkshopError(`最多允许 ${MAX_STEPS} 个预览步骤`);
  function label(value) {
    return typeof value === 'string' && value.trim().length > 0 && value.length <= 240;
  }
  return steps.map((step, index) => {
    if (!record(step) || Object.keys(step).length !== 1) throw new WorkshopError(`预览步骤 ${index + 1} 无效`);
    if (Object.hasOwn(step, 'click')) {
      const target = step.click;
      if (record(target) && Object.keys(target).every(key => ['role', 'name'].includes(key)) &&
          CLICK_ROLES.includes(target.role ?? 'button') && label(target.name)) {
        return { action: 'click', role: target.role ?? 'button', name: target.name };
      }
    } else if (Object.hasOwn(step, 'fill')) {
      const target = step.fill;
      if (record(target) && Object.keys(target).every(key => ['name', 'value'].includes(key)) &&
          label(target.name) && typeof target.value === 'string' && target.value.length <= 300) {
        return { action: 'fill', role: 'textbox', name: target.name, value: target.value };
      }
    } else if (Object.hasOwn(step, 'expectVisible')) {
      const target = step.expectVisible;
      if (record(target) && Object.keys(target).every(key => ['role', 'name'].includes(key)) &&
          ASSERT_ROLES.includes(target.role) && label(target.name)) {
        return { action: 'expectVisible', role: target.role, name: target.name };
      }
      if (record(target) && Object.keys(target).length === 1 && label(target.text)) {
        return { action: 'expectVisible', text: target.text };
      }
    }
    throw new WorkshopError(`预览步骤 ${index + 1} 需要有名称的点击、填表或可见性检查目标`);
  });
}

const LINUX_BINARIES = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium'
];

const WIN_BINARY_SUFFIXES = [
  ['Google', 'Chrome for Testing', 'Application', 'chrome.exe'],
  ['Google', 'Chrome', 'Application', 'chrome.exe'],
  ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
  ['Chromium', 'Application', 'chrome.exe']
];

export function chromeCandidates({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  const configured = env.WORKSHOP_CHROME_PATH?.trim();
  if (configured) return [configured];
  if (platform === 'darwin') {
    const locations = ['/Applications', join(home, 'Applications')];
    return locations.flatMap(directory =>
      APP_BINARIES.map(([app, executable]) => join(directory, app, 'Contents/MacOS', executable)));
  }
  if (platform === 'win32') {
    const roots = [env.LOCALAPPDATA, env.PROGRAMFILES, env['PROGRAMFILES(X86)']].filter(Boolean);
    return roots.flatMap(root =>
      WIN_BINARY_SUFFIXES.map(parts => win32.join(root, ...parts)));
  }
  return [...LINUX_BINARIES];
}

async function chromePath() {
  const mode = process.platform === 'win32' ? constants.F_OK : constants.X_OK;
  for (const file of chromeCandidates()) {
    try {
      await access(file, mode);
      return file;
    } catch {}
  }
  throw new WorkshopError('找不到可启动的 Chrome，请设置 WORKSHOP_CHROME_PATH', 503);
}

async function restrictPreviewNetwork(context, preview) {
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const sameOriginRead = url.origin === preview.origin && ['GET', 'HEAD'].includes(request.method());
    const requestedPreview = request.isNavigationRequest() && url.pathname === preview.pathname && url.search === preview.search;
    const image = request.resourceType() === 'image' && !url.search && LOCAL_IMAGE.test(url.pathname);
    if (!sameOriginRead || (!requestedPreview && !image)) return route.abort('blockedbyclient');
    const response = await route.fetch({ maxRedirects: 0, timeout: 6000 }).catch(() => null);
    if (!response) return route.abort('failed');
    // Playwright only routes the first URL in a browser redirect chain.
    try {
      if (response.status() >= 300 && response.status() < 400) return await route.abort('blockedbyclient');
      return await route.fulfill({ response });
    } finally {
      await response.dispose();
    }
  });
  await context.routeWebSocket('**/*', route => route.close({ code: 1008 }));
}

async function measure(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector('dialog[data-surface][open]');
    const visible = dialog ?? document.querySelector('.ws-page:not([hidden])');
    const doc = document.documentElement;
    const revision = doc.dataset.workshopRevision;
    return {
      surfaceId: visible?.dataset.surface,
      activeDialog: Boolean(dialog),
      ...(revision && /^\d+$/.test(revision) && Number.isSafeInteger(Number(revision)) ? { revision: Number(revision) } : {}),
      documentHeight: Math.max(doc.scrollHeight, document.body.scrollHeight, innerHeight),
      horizontalOverflow: Math.max(doc.scrollWidth, document.body.scrollWidth) > innerWidth
    };
  });
}

async function ensureRendered(page, device) {
  try {
    await page.waitForFunction(device => {
      const surface = document.querySelector('dialog[data-surface][open]') ?? document.querySelector('.ws-page:not([hidden])');
      const content = surface?.querySelector('.ws-artboard, .ws-content');
      if (!content || document.documentElement.dataset.wsLayout !== device || document.fonts.status !== 'loaded') return false;
      const bounds = content.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0 &&
        [...document.images].every(img => !img.getClientRects().length || img.complete);
    }, device, { timeout: 5000 });
  } catch {
    throw new WorkshopError('预览画面或资源未能在规定时间内加载', 422);
  }
  const failedImage = await page.evaluate(() => [...document.images].some(image =>
    image.getClientRects().length > 0 && image.naturalWidth === 0));
  if (failedImage) throw new WorkshopError('画面有图片未成功加载', 422);
}

async function runSteps(page, steps) {
  const interactions = [];
  for (const [index, step] of steps.entries()) {
    const locator = step.role ? page.getByRole(step.role, { name: step.name, exact: true }) :
      page.getByText(step.text, { exact: true });
    const target = locator.and(page.locator(PROTOTYPE)).filter({ visible: true });
    const { value, ...description } = step;
    try {
      if (step.action === 'click') await target.click({ timeout: STEP_TIMEOUT });
      else if (step.action === 'fill') {
        await target.fill(value, { timeout: STEP_TIMEOUT });
        if (await target.inputValue({ timeout: STEP_TIMEOUT }) !== value) throw new Error('输入值未更新');
      } else await target.waitFor({ state: 'visible', timeout: STEP_TIMEOUT });
    } catch {
      const { surfaceId } = await measure(page);
      throw new WorkshopError(`预览步骤 ${index + 1} 未找到唯一可操作目标「${step.name ?? step.text}」`, 422,
        { step: index + 1, ...description, surfaceId });
    }
    const { surfaceId } = await measure(page);
    interactions.push({ step: index + 1, ...description, surfaceId });
  }
  return interactions;
}

export async function capturePrototype(options = {}) {
  if (!record(options)) throw new WorkshopError('预览参数需要 JSON 对象');
  const { baseUrl, projectId, device = 'desktop', surfaceId, steps = [] } = options;
  if (typeof device !== 'string' || !Object.hasOwn(VIEWPORTS, device)) throw new WorkshopError('设备须为 desktop 或 phone');
  const preview = localPreviewUrl(baseUrl, projectId, device, surfaceId);
  const semanticSteps = checkSteps(steps);
  if (inProgress >= 2) throw new WorkshopError('已有两个预览截图正在生成', 429);
  inProgress += 1;
  let browser;
  try {
    const executablePath = await chromePath();
    try {
      browser = await chromium.launch({ executablePath, headless: true, timeout: 8000 });
    } catch {
      throw new WorkshopError('本机 Chrome 无法启动', 503);
    }
    const viewport = { ...VIEWPORTS[device] };
    const context = await browser.newContext({
      viewport, deviceScaleFactor: 1, locale: 'zh-CN', reducedMotion: 'reduce',
      serviceWorkers: 'block', acceptDownloads: false
    });
    await restrictPreviewNetwork(context, preview);
    const page = await context.newPage();
    context.on('page', popup => popup.close().catch(() => {}));
    page.on('dialog', dialog => dialog.dismiss().catch(() => {}));
    let response;
    try {
      response = await page.goto(preview.href, { waitUntil: 'load', timeout: 8000 });
    } catch {
      throw new WorkshopError('无法打开本机原型预览', 502);
    }
    if (!response?.ok()) throw new WorkshopError('本机预览返回错误', response?.status() >= 400 ? response.status() : 502);
    await ensureRendered(page, device);
    const initial = await measure(page);
    if (surfaceId !== undefined && initial.surfaceId !== surfaceId) {
      throw new WorkshopError(`未能打开预览画面 ${surfaceId}`, 422, { surfaceId: initial.surfaceId });
    }
    const interactions = await runSteps(page, semanticSteps);
    if (interactions.length) await ensureRendered(page, device);
    const state = await measure(page);
    const capturedHeight = state.activeDialog ? viewport.height : Math.min(state.documentHeight, MAX_HEIGHT);
    const png = await page.screenshot({
      type: 'png', ...(state.activeDialog ? {} : {
        fullPage: true, clip: { x: 0, y: 0, width: viewport.width, height: capturedHeight }
      }),
      animations: 'disabled', caret: 'hide', scale: 'css', timeout: 6000
    });
    return {
      png, viewport, surfaceId: state.surfaceId, device, interactions, url: preview.href,
      ...(state.revision === undefined ? {} : { revision: state.revision }),
      geometryHints: { horizontalOverflow: state.horizontalOverflow, documentHeight: state.documentHeight,
        capturedHeight: png.readUInt32BE(20), truncated: !state.activeDialog && state.documentHeight > MAX_HEIGHT,
        viewportOnly: state.activeDialog }
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
    inProgress -= 1;
  }
}
