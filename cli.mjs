import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { requestWorkshop, workshopBase } from './lib/local-api.mjs';

const [command, ...args] = process.argv.slice(2);
const usage = `xinshi 原型工坊 CLI
  node cli.mjs list
  node cli.mjs new "工程名称"
  node cli.mjs read PROJECT_ID
  node cli.mjs validate PROJECT_ID
  node cli.mjs apply PROJECT_ID REVISION OPERATIONS.json
  node cli.mjs check PROJECT_ID REVISION OPERATIONS.json
  node cli.mjs compose PROJECT_ID REVISION BRIEF.json
  node cli.mjs upload PROJECT_ID REVISION IMAGE_FILE [IMAGE_COMPONENT_ID]
  node cli.mjs import FILE.workshop.zip
  node cli.mjs export PROJECT_ID html|zip|project OUTPUT_FILE

OPERATIONS.json 为操作数组。设置 WORKSHOP_URL 可选择工坊实例，默认 http://127.0.0.1:4367。`;

const request = (path, body, type) => requestWorkshop(workshopBase(), path, body, type);
const pathFor = id => '/api/projects/' + encodeURIComponent(id);
const print = async response => console.log(JSON.stringify(await response.json(), null, 2));

try {
  if (!command || command === 'help' || command === '--help') {
    console.log(usage);
  } else if (command === 'list' && args.length === 0) {
    await print(await request('/api/projects'));
  } else if (command === 'new' && args.length === 1) {
    await print(await request('/api/projects', { name: args[0] }));
  } else if (['read', 'validate'].includes(command) && args.length === 1) {
    await print(await request(pathFor(args[0]) + (command === 'validate' ? '/validate' : '')));
  } else if (['apply', 'check', 'compose'].includes(command) && args.length === 3) {
    const [id, revision, filename] = args;
    const data = JSON.parse(await readFile(filename, 'utf8'));
    const composition = command === 'compose';
    const patch = composition ? { brief: data } : { operations: data };
    const result = await request(pathFor(id) + (composition ? '/compose' : '/operations'),
      { revision: Number(revision), dryRun: command === 'check', ...patch });
    await print(result);
  } else if (command === 'upload' && [3, 4].includes(args.length)) {
    const [id, revision, filename, component] = args;
    const query = new URLSearchParams({ name: basename(filename), revision });
    if (component) query.set('component', component);
    await print(await request(pathFor(id) + '/asset?' + query, await readFile(filename), 'application/octet-stream'));
  } else if (command === 'import' && args.length === 1) {
    await print(await request('/api/import', await readFile(args[0]), 'application/zip'));
  } else if (command === 'export' && args.length === 3) {
    const [id, format, filename] = args;
    const response = await request(pathFor(id) + '/export?format=' + encodeURIComponent(format));
    await writeFile(filename, Buffer.from(await response.arrayBuffer()), { flag: 'wx' });
    console.log(filename);
  } else {
    throw new Error(usage);
  }
} catch (error) {
  console.error(JSON.stringify({ error: error.message, status: error.status, details: error.details, cause: error.cause?.code }));
  process.exitCode = 1;
}
