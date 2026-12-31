// node tools/trial.mjs [--out dir]  ->  <out>/faceoff-trial.html (one file to open from disk) + <out>/page/index.html (for a sandboxed page host)
// The game without accounts: nothing is sent to the account server. See src/trial/trial.js.
import fs from 'node:fs'; import path from 'node:path';
import { root, arg } from './lib.mjs'; import { bundle } from './bundle.mjs';

const TITLE = '对枪 FaceOff 试玩版';
/** The whole game in one HTML text. */
export async function trialHtml(kind) {
  const { js, html } = await bundle({ trial: kind }), tag = /<script src="app\.js[^"]*"><\/script>/;
  if (!tag.test(html)) throw new Error('template.html has no app.js tag');
  return html.replace(/<title>[^<]*<\/title>/, () => `<title>${TITLE}</title>\n<meta name="claude:search" content="faceoff 对枪 fps shooter game trial 射击 试玩 1v1 2v2">`).replace(tag, () => `<script>${js}</script>`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(root, 'tools/trial.mjs')) {
  const out = path.resolve(arg('out') || path.join(root, 'dist/trial')); fs.mkdirSync(path.join(out, 'page'), { recursive: true });
  for (const [kind, name] of [['file', 'faceoff-trial.html'], ['page', 'page/index.html']]) { const text = await trialHtml(kind); fs.writeFileSync(path.join(out, name), text); console.log(`${path.join(out, name)}: ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`); }
}
