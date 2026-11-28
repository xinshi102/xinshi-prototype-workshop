import { appendFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const usage = '用法：node agent-client.mjs tools | guide | reference | call TOOL [PARAMETERS.json|-]';
const [command, toolName, input, ...rest] = process.argv.slice(2);
const resources = { guide: 'workshop://agent-guide', reference: 'workshop://operation-reference' };
const client = new Client({ name: 'workshop-local-client', version: '0.5.1' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('./agent-mcp.mjs', import.meta.url))],
  env: { WORKSHOP_URL: process.env.WORKSHOP_URL ?? 'http://127.0.0.1:4367',
    ...(process.env.WORKSHOP_CHROME_PATH ? { WORKSHOP_CHROME_PATH: process.env.WORKSHOP_CHROME_PATH } : {}) },
  stderr: 'inherit'
});

async function describeImages(content, previews = []) {
  const images = content.filter(part => part.type === 'image' && part.mimeType === 'image/png');
  if (!images.length) return [];
  const root = process.env.WORKSHOP_AGENT_IMAGES_DIR || tmpdir();
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, 'workshop-review-'));
  return Promise.all(images.map(async ({ data }, index) => {
    const name = previews[index]?.device;
    const file = join(directory, ['desktop', 'phone'].includes(name) ? name + '.png' : 'image-' + (index + 1) + '.png');
    await writeFile(file, Buffer.from(data, 'base64'));
    return file;
  }));
}

async function readArguments(filename) {
  if (!filename) return {};
  if (filename !== '-') return JSON.parse(await readFile(filename, 'utf8'));
  process.stdin.setEncoding('utf8');
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return JSON.parse(text);
}

const startedAt = Date.now();
try {
  const shape = command === 'tools' || Object.hasOwn(resources, command) ? !toolName :
    command === 'call' && toolName && !rest.length;
  if (!shape) throw new Error(usage);
  const args = command === 'call' ? await readArguments(input) : {};
  await client.connect(transport);
  if (command === 'tools') {
    console.log(JSON.stringify((await client.listTools()).tools, null, 2));
  } else if (Object.hasOwn(resources, command)) {
    const resource = await client.readResource({ uri: resources[command] });
    console.log(resource.contents[0].text);
  } else {
    const result = await client.callTool({ name: toolName, arguments: args });
    const payload = result.structuredContent ?? { result: result.content.find(part => part.type === 'text')?.text };
    const screenshotFiles = await describeImages(result.content, payload.previews);
    console.log(JSON.stringify(screenshotFiles.length ? { ...payload, screenshotFiles } : payload, null, 2));
    if (result.isError) process.exitCode = 1;
  }
} catch (error) {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
} finally {
  await client.close();
  if (process.env.WORKSHOP_AGENT_TRACE) {
    const record = { at: new Date(startedAt).toISOString(), name: toolName || command,
      ok: !process.exitCode, durationMs: Date.now() - startedAt };
    await appendFile(process.env.WORKSHOP_AGENT_TRACE, JSON.stringify(record) + '\n');
  }
}
