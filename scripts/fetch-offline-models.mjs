#!/usr/bin/env node
/**
 * 下载离线神经翻译模型（Helsinki-NLP OPUS-MT 的量化 ONNX 版本）到 resources/models/。
 * 离线翻译引擎（src/core/translate/offline.ts）在打包后从 resources/models 读取这些文件，
 * 运行时不访问网络。仅开发/打包前需要执行一次：npm run fetch:models
 *
 * 模型来源：
 *   - Xenova/opus-mt-en-zh（英语 → 中文）
 *   - Xenova/opus-mt-ja-en（日语 → 英语，中文经英文中转）
 * 许可：Helsinki-NLP OPUS-MT 为 CC-BY-4.0；ONNX 转换来自 Hugging Face Xenova 仓库。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = path.join(root, 'resources', 'models');

const MODELS = [
  {
    dir: 'opus-mt-en-zh',
    repo: 'Xenova/opus-mt-en-zh',
    files: [
      'config.json',
      'generation_config.json',
      'tokenizer.json',
      'tokenizer_config.json',
      'special_tokens_map.json',
      'vocab.json',
      'source.spm',
      'target.spm',
      'onnx/encoder_model_quantized.onnx',
      'onnx/decoder_model_merged_quantized.onnx',
    ],
  },
  {
    dir: 'opus-mt-ja-en',
    repo: 'Xenova/opus-mt-ja-en',
    files: [
      'config.json',
      'generation_config.json',
      'tokenizer.json',
      'tokenizer_config.json',
      'special_tokens_map.json',
      'vocab.json',
      'source.spm',
      'target.spm',
      'onnx/encoder_model_quantized.onnx',
      'onnx/decoder_model_merged_quantized.onnx',
    ],
  },
];

async function exists(file) {
  try {
    const st = await fs.stat(file);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

async function download(url, dest, size) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (size && buf.length !== size) throw new Error(`大小不符：期望 ${size}，实际 ${buf.length}`);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.part`;
      await fs.writeFile(tmp, buf);
      await fs.rename(tmp, dest);
      return buf.length;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
  return 0;
}

async function fetchMeta(repo) {
  const res = await fetch(`https://huggingface.co/api/models/${repo}?blobs=true`);
  if (!res.ok) throw new Error(`读取 ${repo} 元数据失败：HTTP ${res.status}`);
  const json = await res.json();
  const sizes = new Map();
  for (const s of json.siblings ?? []) sizes.set(s.rfilename, s.size ?? null);
  return sizes;
}

async function main() {
  for (const model of MODELS) {
    console.log(`\n== ${model.repo}`);
    const sizes = await fetchMeta(model.repo);
    for (const file of model.files) {
      const dest = path.join(outRoot, model.dir, file);
      const expected = sizes.get(file) ?? null;
      if (await exists(dest)) {
        const st = await fs.stat(dest);
        if (!expected || st.size === expected) {
          console.log(`  跳过（已存在） ${file} (${st.size.toLocaleString()} B)`);
          continue;
        }
      }
      const url = `https://huggingface.co/${model.repo}/resolve/main/${file}`;
      const written = await download(url, dest, expected);
      console.log(`  下载 ${file} → ${written.toLocaleString()} B`);
    }
  }
  console.log('\n模型已就绪：', outRoot);
}

main().catch((err) => {
  console.error('下载模型失败：', err?.message ?? err);
  process.exit(1);
});
