export const DEFAULT_WORKSHOP_URL = 'http://127.0.0.1:4367';

export function workshopBase(value = process.env.WORKSHOP_URL ?? DEFAULT_WORKSHOP_URL, { localOnly = false } = {}) {
  const url = new URL(value);
  if (localOnly && (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash)) {
    throw new Error('工坊的 MCP 连接只接受本机 HTTP 服务，例如 http://127.0.0.1:4367');
  }
  return url;
}

export async function requestWorkshop(base, path, body, type = 'application/json') {
  let response;
  try {
    response = await fetch(new URL(path, base), body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': type },
      body: type === 'application/json' ? JSON.stringify(body) : body
    });
  } catch (cause) {
    throw new Error('无法连接本机工坊，请确认编辑器服务已经启动并检查连接地址', { cause });
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    const error = new Error(problem.error ?? `工坊请求失败（HTTP ${response.status}）`);
    error.status = response.status;
    error.details = problem.details ?? problem.issues;
    throw error;
  }
  return response;
}
