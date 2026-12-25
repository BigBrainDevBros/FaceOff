// t(zh, en, vars): every text the player sees. Owned by the lead.
let lang = 'zh';
export const setLang = (l) => { lang = l === 'en' ? 'en' : 'zh'; };
export const getLang = () => lang;
export const t = (zh, en, vars) => { let s = lang === 'en' && en != null ? en : zh; if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)); return s; };
export const tt = (o) => (typeof o === 'string' ? o : t(o.zh, o.en));
