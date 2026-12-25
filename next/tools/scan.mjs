// A small JavaScript tokenizer for the static checks: comments dropped, strings kept apart from code.
// tokens: { type: 'str'|'word'|'num'|'punct'|'regex', value, line }. Template literals give one 'str' per text part.
import fs from 'node:fs'; import path from 'node:path';

const AFTER_WORD_REGEX = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
export function tokenize(src) {
  const out = []; let i = 0, line = 1, depth = 0; const templates = [];
  const push = (type, value, at = line) => out.push({ type, value, line: at });
  const count = (s) => { for (const c of s) if (c === '\n') line++; };
  function template() { // after ` or the } that closes ${}
    let s = ''; const at = line;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { s += src.slice(i, i + 2); i += 2; continue; }
      if (c === '`') { i++; push('str', s, at); return; }
      if (c === '$' && src[i + 1] === '{') { i += 2; push('str', s, at); push('punct', '${'); templates.push(depth); return; }
      if (c === '\n') line++;
      s += c; i++;
    }
  }
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2), end = e < 0 ? src.length : e + 2; count(src.slice(i, end)); i = end; continue; }
    if (c === '"' || c === "'") { let s = ''; i++; while (i < src.length && src[i] !== c && src[i] !== '\n') { if (src[i] === '\\') { s += src.slice(i, i + 2); i += 2; } else s += src[i++]; } i++; push('str', s); continue; }
    if (c === '`') { i++; template(); continue; }
    if (c === '/') {
      const p = out[out.length - 1];
      if (!p || (p.type === 'punct' && !/^[)\]}]$/.test(p.value)) || (p.type === 'word' && AFTER_WORD_REGEX.has(p.value))) {
        let j = i + 1, cls = false; while (j < src.length && src[j] !== '\n' && (cls || src[j] !== '/')) { if (src[j] === '\\') j++; else if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; j++; }
        j++; while (/[a-z]/i.test(src[j] || '')) j++; push('regex', src.slice(i, j)); i = j; continue;
      }
    }
    const word = /^[\p{ID_Start}$_#][\p{ID_Continue}$\u200c\u200d]*/u.exec(src.slice(i, i + 200));
    if (word) { push('word', word[0]); i += word[0].length; continue; }
    const n = /^\.?\d[\w.]*/.exec(src.slice(i, i + 60));
    if (n) { push('num', n[0]); i += n[0].length; continue; }
    if (c === '{') depth++;
    if (c === '}') { if (templates.length && templates[templates.length - 1] === depth) { templates.pop(); i++; push('punct', '}$'); template(); continue; } depth--; }
    const op = src.startsWith('...', i) ? '...' : src.startsWith('?.', i) ? '?.' : src.startsWith('=>', i) ? '=>' : c;
    push('punct', op); i += op.length;
  }
  return out;
}

export function listFiles(dir, skip = ['node_modules', 'shots', '.git']) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.includes(e.name)) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(f, skip)); else out.push(f);
  }
  return out;
}

const HAN = /\p{Script=Han}/u;
/** Chinese string literals with no English counterpart, as [{ line, text }]. A line marked "i18n-ok" is skipped. */
export function untranslated(src) {
  const T = tokenize(src), lines = src.split('\n'), out = [];
  const is = (k, v) => T[k] && T[k].type === 'punct' && T[k].value === v;
  const latin = (k) => T[k] && T[k].type === 'str' && !HAN.test(T[k].value);
  // the token at k begins an expression: walk to the end of it (a template has several parts)
  const skipExpr = (k) => { let d = 0; for (; k < T.length; k++) { const v = T[k].type === 'punct' ? T[k].value : ''; if (/^(\(|\[|\{|\$\{)$/.test(v)) d++; else if (/^(\)|\]|\}|\}\$)$/.test(v)) { if (!d) return k; d--; } else if (v === ',' && !d) return k; } return k; };
  // the object literal around token k has a key `en`
  const siblingEn = (k) => {
    let d = 0, a = k; for (; a >= 0; a--) { const v = T[a].type === 'punct' ? T[a].value : ''; if (/^(\}|\]|\)|\}\$)$/.test(v)) d++; else if (/^(\{|\[|\(|\$\{)$/.test(v)) { if (!d) { if (v === '{') break; return false; } d--; } }
    d = 0; for (let b = a + 1; b < T.length; b++) { const v = T[b].type === 'punct' ? T[b].value : ''; if (/^(\{|\[|\(|\$\{)$/.test(v)) d++; else if (/^(\}|\]|\)|\}\$)$/.test(v)) { if (!d) return false; d--; } else if (!d && (T[b].value === 'en' && (is(b + 1, ':') || is(b + 1, ',') || is(b + 1, '}')))) return true; }
    return false;
  };
  for (let k = 0; k < T.length; k++) {
    const x = T[k]; if (x.type !== 'str' || !HAN.test(x.value) || /i18n-ok/.test(lines[x.line - 1]) || /^(简体)?中文$/.test(x.value)) continue; // a language's own name stays as it is
    // start of the expression this literal belongs to (back over earlier template parts and concatenations)
    let s = k, d = 0; while (s > 0) { const p = T[s - 1], v = p.type === 'punct' ? p.value : ''; if (v === '}$' || v === '}' || v === ')' || v === ']') d++; else if (v === '${' || v === '{' || v === '(' || v === '[') { if (!d) break; d--; } else if (!d && (v === ',' || v === ':' || v === '?' || v === '=' || v === ';' || v === '=>')) break; s--; }
    const before = T[s - 1];
    if (is(s - 1, '(') && T[s - 2] && /^(t|tr|L|T)$/.test(T[s - 2].value) && is(skipExpr(s), ',')) continue; // t(zh, en)
    if (before && before.value === ':' && T[s - 2] && /^zh/.test(T[s - 2].value) && siblingEn(s - 2)) continue; // { zh, en }
    const e = skipExpr(s); if (is(e, ',') && latin(e + 1) && /[A-Za-z]/.test(T[e + 1].value)) continue; // ['中文', 'English']
    if (before && before.value === ':' && latin(s - 2) && is(s - 3, '?')) continue; // en ? 'English' : '中文'
    if (before && before.value === '?' && is(skipExpr(s), ':') === false && T.slice(k + 1, k + 3).some((y, j) => y.value === ':' && latin(k + 2 + j))) continue; // zh ? '中文' : 'English'
    out.push({ line: x.line, text: x.value.slice(0, 40) });
  }
  return out;
}

/** Uses of things that do not exist in the pure (Node) part of the game. */
export function impureUses(src) {
  const T = tokenize(src), out = [];
  for (let k = 0; k < T.length; k++) {
    const x = T[k]; if (x.type !== 'word') continue;
    const prev = T[k - 1]?.value, next = T[k + 1]?.value, member = prev === '.' || prev === '?.';
    const call = next === '.' || next === '?.' ? T[k + 2]?.value : null;
    if (!member && ((x.value === 'Math' && call === 'random') || (x.value === 'Date' && (call === 'now' || prev === 'new')) || (x.value === 'performance' && call))) out.push({ line: x.line, what: call ? `${x.value}.${call}` : 'new Date' });
    else if (!member && ((/^(window|document)$/.test(x.value) && call) || /^(localStorage|sessionStorage|requestAnimationFrame)$/.test(x.value))) out.push({ line: x.line, what: x.value });
  }
  return out;
}

export const strings = (src) => tokenize(src).filter((x) => x.type === 'str');
