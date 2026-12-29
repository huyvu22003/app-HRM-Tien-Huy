import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { mkdir, copyFile } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const runtime = dirname(require.resolve('onnxruntime-web/wasm'));
const output = new URL('../public/mask-models/', import.meta.url);
await mkdir(output, { recursive: true });
for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  await copyFile(join(runtime, name), new URL(name, output));
}
console.log('Prepared local single-thread mask detection runtime.');
