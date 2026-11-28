import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { zipSync, unzipSync } from 'fflate';
import { ASSET_LIMIT, PROJECT_ASSET_LIMIT, assertProject, assetFilename, isId, projectId, upgradeProject, WorkshopError } from './project.mjs';
import { relativeAssetUrls, renderPrototype } from './render.mjs';

const manifestLimit = 2 * 1024 * 1024;
export const packLimit = PROJECT_ASSET_LIMIT + 2 * manifestLimit;
export const assetPattern = /^[a-f0-9]{64}\.(png|jpg|webp|gif)$/;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function imageMime(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  const signature = bytes.toString('ascii', 0, 6);
  if (signature === 'GIF87a' || signature === 'GIF89a') return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  throw new WorkshopError('请选择 PNG、JPEG、WebP 或 GIF 图片');
}

function verifyAsset(asset, raw) {
  const bytes = Buffer.from(raw);
  if (bytes.length !== asset.bytes || sha256(bytes) !== asset.sha256 || imageMime(bytes) !== asset.mime) {
    throw new WorkshopError(`图片「${asset.name}」与工程记录不一致`, 422);
  }
  return bytes;
}

async function atomicWrite(path, contents) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    const file = await open(temp, 'wx', 0o600);
    try {
      await file.writeFile(contents);
      await file.sync();
    } finally {
      await file.close();
    }
    await renameWithRetry(temp, path);
  } finally {
    await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

async function renameWithRetry(from, to) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if ((error?.code !== 'EPERM' && error?.code !== 'EBUSY') || attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 30 * (attempt + 1)));
    }
  }
}

export function makeStore(directory) {
  const projects = join(directory, 'projects');
  const assets = join(directory, 'assets');
  const libraryFile = join(directory, 'library.json');
  async function readLibraryFile() {
    try {
      const parsed = JSON.parse(await readFile(libraryFile, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
  return {
    async start() {
      await mkdir(projects, { recursive: true, mode: 0o700 });
      await mkdir(assets, { recursive: true, mode: 0o700 });
    },
    async listLibrary() {
      const items = await readLibraryFile();
      return items.sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'zh-CN'));
    },
    async saveLibraryItem(input) {
      if (!input || typeof input !== 'object' || typeof input.name !== 'string' || !input.name.trim()) {
        throw new WorkshopError('常备组件需要有效名称');
      }
      if (!input.master || typeof input.master !== 'object' || !Array.isArray(input.master.components)) {
        throw new WorkshopError('常备组件缺少主组件内容');
      }
      const items = await readLibraryFile();
      if (items.length >= 120) throw new WorkshopError('个人常备库最多保存 120 个组件');
      const entry = {
        id: 'lib-' + randomUUID(),
        name: input.name.trim().slice(0, 80),
        createdAt: new Date().toISOString(),
        master: structuredClone(input.master),
        variants: Array.isArray(input.variants) ? structuredClone(input.variants) : []
      };
      items.push(entry);
      await atomicWrite(libraryFile, JSON.stringify(items, null, 2) + '\n');
      return entry;
    },
    async removeLibraryItem(id) {
      if (!isId(id)) throw new WorkshopError('常备组件标识无效');
      const items = await readLibraryFile();
      const index = items.findIndex(item => item.id === id);
      if (index === -1) throw new WorkshopError('找不到该常备组件', 404);
      items.splice(index, 1);
      await atomicWrite(libraryFile, JSON.stringify(items, null, 2) + '\n');
    },
    async save(project) {
      project = assertProject(project);
      const manifest = JSON.stringify(project, null, 2) + '\n';
      if (Buffer.byteLength(manifest) > manifestLimit) throw new WorkshopError('工程文字或组件数据超过 2 MiB');
      await atomicWrite(join(projects, project.id + '.json'), manifest);
      return project;
    },
    async read(id) {
      if (!isId(id)) throw new WorkshopError('项目标识无效');
      try {
        return upgradeProject(JSON.parse(await readFile(join(projects, id + '.json'), 'utf8')));
      } catch (error) {
        if (error.code === 'ENOENT') throw new WorkshopError('找不到此工程', 404);
        throw error;
      }
    },
    async list() {
      const names = (await readdir(projects)).filter(name => name.endsWith('.json'));
      const entries = await Promise.all(names.map(name => this.read(name.slice(0, -5))));
      return entries.map(({ id, name, revision }) => ({ id, name, revision }))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    },
    async duplicate(id) {
      const source = assertProject(await this.read(id));
      const copy = {
        ...structuredClone(source),
        id: projectId(),
        revision: 0,
        name: (source.name + ' 副本').slice(0, 120)
      };
      return this.save(copy);
    },
    async remove(id) {
      if (!isId(id)) throw new WorkshopError('项目标识无效');
      try {
        await unlink(join(projects, id + '.json'));
      } catch (error) {
        if (error.code === 'ENOENT') throw new WorkshopError('找不到此工程', 404);
        throw error;
      }
    },
    describeAsset(bytes, name) {
      if (bytes.length > ASSET_LIMIT) throw new WorkshopError('单张图片最多 8 MiB', 413);
      const mime = imageMime(bytes);
      return { id: 'img-' + randomUUID(), name: name.trim().slice(0, 120) || '图片',
        bytes: bytes.length, mime, sha256: sha256(bytes) };
    },
    async saveAsset(asset, raw) {
      const filename = assetFilename(asset);
      const bytes = verifyAsset(asset, raw);
      // Content-addressed assets can be shared across projects and repeated uploads.
      const path = join(assets, filename);
      try {
        verifyAsset(asset, await readFile(path));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await atomicWrite(path, bytes);
      }
    },
    async readAsset(filename) {
      if (!assetPattern.test(filename)) throw new WorkshopError('图片路径无效');
      try {
        return await readFile(join(assets, filename));
      } catch (error) {
        if (error.code === 'ENOENT') throw new WorkshopError('找不到本地图片', 404);
        throw error;
      }
    },
    async importPack(raw) {
      let expanded = 0;
      const names = new Set();
      let unpacked;
      try {
        unpacked = unzipSync(raw, { filter: ({ name, originalSize }) => {
          const asset = name.startsWith('assets/') && assetPattern.test(name.slice(7));
          const manifest = name === 'project.json';
          if ((!asset && !manifest) || names.has(name) || names.size >= 65) {
            throw new WorkshopError('请选择原型工坊导出的可编辑工程包 .workshop.zip');
          }
          names.add(name);
          expanded += originalSize;
          if (originalSize > (asset ? ASSET_LIMIT : manifestLimit) || expanded > packLimit) {
            throw new WorkshopError('工程包解压后超过大小限制', 413);
          }
          return true;
        } });
      } catch (error) {
        if (error instanceof WorkshopError) throw error;
        throw new WorkshopError('无法读取此 ZIP 工程包');
      }
      if (!unpacked['project.json']) throw new WorkshopError('工程包缺少 project.json');
      let project;
      try {
        project = JSON.parse(Buffer.from(unpacked['project.json']).toString('utf8'));
      } catch {
        throw new WorkshopError('工程包里的 project.json 无法读取');
      }
      project = assertProject(project);
      const expected = new Set(project.assets.map(asset => 'assets/' + assetFilename(asset)));
      if (names.size !== expected.size + 1 || [...expected].some(name => !names.has(name))) {
        throw new WorkshopError('工程包的图片文件与项目清单不一致');
      }
      for (const asset of project.assets) verifyAsset(asset, unpacked['assets/' + assetFilename(asset)]);
      for (const asset of project.assets) await this.saveAsset(asset, unpacked['assets/' + assetFilename(asset)]);
      return this.save({ ...project, id: projectId(), revision: 0 });
    },
    async export(project, format) {
      project = assertProject(project);
      const projectPack = format === 'project';
      const assetUrls = relativeAssetUrls(project);
      const images = await Promise.all(project.assets.map(async asset => {
        const file = assetFilename(asset);
        return [assetUrls.get(asset.id), verifyAsset(asset, await this.readAsset(file)), asset];
      }));
      if (format === 'html') {
        const embedded = new Map(images.map(([, bytes, asset]) => [asset.id, `data:${asset.mime};base64,${bytes.toString('base64')}`]));
        return Buffer.from(renderPrototype(project, embedded));
      }
      const files = Object.fromEntries(images.map(([path, bytes]) => [path, bytes]));
      if (projectPack) files['project.json'] = Buffer.from(JSON.stringify(project, null, 2) + '\n');
      else files['index.html'] = Buffer.from(renderPrototype(project, assetUrls));
      return zipSync(files, { level: 0 });
    }
  };
}
