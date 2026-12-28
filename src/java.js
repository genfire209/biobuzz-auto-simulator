// Java -> JavaScript translator for FTC OpModes.
// parseJava(text, fileName) gives a syntax tree, compileJava(files) gives JS source.
// Every Java method becomes a generator, so a blocking call such as sleep() can pause it.

class JavaError extends Error {
  constructor(msg, file, line) { super(msg); this.file = file; this.line = line; }
}

/* ---------- tokens ---------- */
function lexJava(src, file) {
  const out = []; let i = 0, line = 1; const n = src.length;
  const ops = ['>>>=', '<<=', '>>=', '...', '->', '::', '++', '--', '&&', '||', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<'];
  const err = m => { throw new JavaError(m, file, line); };
  const esc = () => { // src[i] is the char after the backslash
    const c = src[i++];
    if (c === 'u') { while (src[i] === 'u') i++; const h = src.substr(i, 4); i += 4; return String.fromCharCode(parseInt(h, 16)); }
    if (/[0-7]/.test(c)) { let s = c; while (s.length < 3 && /[0-7]/.test(src[i] || '')) s += src[i++]; return String.fromCharCode(parseInt(s, 8)); }
    return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', s: ' ' }[c] ?? c;
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c <= ' ' || c === '\u00a0' || c === '\ufeff') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) err('A /* comment is never closed'); for (; i < e + 2; i++) if (src[i] === '\n') line++; continue; }
    if (src.startsWith('"""', i)) {
      const l0 = line; i += 3; let s = '';
      while (!src.startsWith('"""', i)) { if (i >= n) err('A """ text block is never closed'); if (src[i] === '\\') { i++; if (src[i] === '\n') { i++; line++; } else s += esc(); } else { if (src[i] === '\n') line++; s += src[i++]; } }
      i += 3; s = s.replace(/^[^\n]*\n/, ''); const ls = s.split('\n'); const ind = Math.min(...ls.filter((x, k) => x.trim() || k === ls.length - 1).map(x => x.match(/^\s*/)[0].length));
      out.push({ k: 'str', v: ls.map(x => x.slice(ind)).join('\n'), line: l0 }); continue;
    }
    if (c === '"' || c === "'") {
      i++; let s = '';
      while (src[i] !== c) { if (i >= n || src[i] === '\n') err('Missing closing ' + c); if (src[i] === '\\') { i++; s += esc(); } else s += src[i++]; }
      i++; out.push({ k: c === '"' ? 'str' : 'char', v: s, line }); continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let m = /^0[xX][0-9a-fA-F_]+[lL]?|^0[bB][01_]+[lL]?/.exec(src.substr(i, 40)), t, v;
      if (m) { t = /[lL]$/.test(m[0]) ? 'long' : 'int'; v = Number(m[0].replace(/_|[lL]$/g, '')); if (t === 'int') v |= 0; }
      else {
        m = /^(\d[\d_]*)?(\.\d[\d_]*|\.)?([eE][+-]?\d+)?[lLfFdD]?/.exec(src.substr(i, 60)); const s = m[0].replace(/_/g, '');
        t = /[lL]$/.test(s) ? 'long' : /[fF]$/.test(s) ? 'float' : /[.eEdD]/.test(s) ? 'double' : 'int';
        v = Number(s.replace(/[lLfFdD]$/, ''));
      }
      i += m[0].length; out.push({ k: 'num', v, t, line }); continue;
    }
    if (/[A-Za-z_$\u0080-\uffff]/.test(c)) { let j = i + 1; while (j < n && /[\w$\u0080-\uffff]/.test(src[j])) j++; out.push({ k: 'id', v: src.slice(i, j), line }); i = j; continue; }
    // '>' is always one token here, so that generics such as List<List<X>> work
    const op = c === '>' ? (src[i + 1] === '=' ? '>=' : '>') : ops.find(o => src.startsWith(o, i)) || c;
    if (!'(){}[];,.@=<>!~?:+-*/&|^%'.includes(op[0])) err('Unexpected character "' + c + '"');
    out.push({ k: 'op', v: op, line, at: i }); i += op.length;
  }
  out.push({ k: 'eof', v: 'end of file', line }); return out;
}

/* ---------- parser ---------- */
const PRIM = new Set(['int', 'long', 'double', 'float', 'boolean', 'byte', 'short', 'char', 'void']);
const MODS = new Set(['public', 'private', 'protected', 'static', 'final', 'abstract', 'synchronized', 'volatile', 'transient', 'native', 'strictfp', 'default', 'sealed']);
const KW = new Set(['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'return', 'break', 'continue', 'new', 'try', 'catch', 'finally', 'throw', 'class', 'interface', 'enum', 'instanceof', 'this', 'super', 'null', 'true', 'false', 'import', 'package', 'extends', 'implements', 'throws', 'assert', ...PRIM]);

function parseJava(src, file) {
  const T = lexJava(src, file); let p = 0;
  const is = (v, o = 0) => T[p + o] && T[p + o].v === v && T[p + o].k !== 'str' && T[p + o].k !== 'char';
  const eat = v => is(v) ? (p++, true) : false;
  const fail = (m, t = T[p]) => { throw new JavaError(m, file, t.line); };
  const need = v => { if (!eat(v)) { const at = v === ';' && p ? T[p - 1] : T[p]; fail(`Expected "${v}" but found "${T[p].v}"`, at); } };
  const ident = () => { const t = T[p]; if (t.k !== 'id' || (KW.has(t.v))) fail(`Expected a name but found "${t.v}"`); p++; return t.v; };
  const tryDo = f => { const s = p; try { return f(); } catch (e) { if (!(e instanceof JavaError)) throw e; p = s; return null; } };

  function annotations() {
    const a = [];
    while (is('@') && !is('interface', 1)) {
      p++; let name = ident(); while (eat('.')) name = ident();
      const an = { name, args: {} };
      if (eat('(')) {
        let d = 1; const s = p;
        while (d) { if (T[p].k === 'eof') fail('Unclosed annotation'); if (is('(')) d++; if (is(')')) d--; p++; }
        for (let k = s; k < p - 1; k++) if (T[k].k === 'id' && T[k + 1].v === '=' && T[k + 2].k === 'str') an.args[T[k].v] = T[k + 2].v;
      }
      a.push(an);
    }
    return a;
  }
  function mods() { const m = new Set(), an = []; for (;;) { an.push(...annotations()); if (T[p].k === 'id' && MODS.has(T[p].v) && !(is('default') && (is(':', 1) || is('->', 1)))) m.add(T[p++].v); else if (is('non') && is('-', 1)) p += 3; else break; } return { m, an }; }
  function typeArgs() { const a = []; if (!eat('<')) return a; if (eat('>')) return a; do { annotations(); if (eat('?')) { if (eat('extends') || eat('super')) a.push(type()); else a.push({ n: 'Object', d: 0 }); } else a.push(type()); while (eat('&')) type(); } while (eat(',')); need('>'); return a; }
  function type() {
    annotations(); const t = T[p]; if (t.k !== 'id' || (KW.has(t.v) && !PRIM.has(t.v))) fail(`Expected a type but found "${t.v}"`);
    p++; const path = [t.v]; let args = [];
    if (!PRIM.has(t.v)) { args = typeArgs(); while (is('.') && T[p + 1].k === 'id' && !KW.has(T[p + 1].v)) { p++; path.push(T[p++].v); args = typeArgs(); } }
    let d = 0; while (is('[') && is(']', 1)) { p += 2; d++; }
    while (path.length > 1 && /^[a-z]/.test(path[0])) path.shift();
    return { n: path.join('.'), d, args };
  }
  function skipTypeParams() { if (is('<')) { let d = 0; do { if (is('<')) d++; if (is('>')) d--; p++; } while (d); } }
  function params() {
    need('('); const ps = [];
    if (!is(')')) do { mods(); const t = type(); let va = eat('...'); if (is('this')) { p++; continue; } const n = ident(); while (is('[')) { p += 2; t.d++; } if (va) t.d++; ps.push({ n, t, va }); } while (eat(','));
    need(')'); return ps;
  }

  /* classes */
  function classDecl(md, line) {
    const kind = T[p].v; p++; const c = { k: 'class', kind, name: ident(), mods: md.m, an: md.an, line, file, sup: null, ifs: [], fields: [], methods: [], ctors: [], inits: [], classes: [], consts: [] };
    if (kind === 'record') { skipTypeParams(); c.rec = params(); }
    skipTypeParams();
    if (eat('extends')) { if (kind === 'interface') do c.ifs.push(type()); while (eat(',')); else c.sup = type(); }
    if (eat('implements')) do c.ifs.push(type()); while (eat(','));
    if (eat('permits')) do type(); while (eat(','));
    classBody(c); return c;
  }
  function classBody(c) {
    need('{');
    if (c.kind === 'enum') {
      while (!is(';') && !is('}')) { annotations(); const line = T[p].line, n = ident(); const args = is('(') ? callArgs() : []; let body = null; if (is('{')) { body = { k: 'class', kind: 'class', name: '', mods: new Set(), an: [], line, file, sup: { n: c.name, d: 0 }, ifs: [], fields: [], methods: [], ctors: [], inits: [], classes: [], consts: [] }; classBody(body); } c.consts.push({ n, args, body, line }); if (!eat(',')) break; }
      eat(';');
    }
    while (!eat('}')) {
      if (T[p].k === 'eof') fail(`Class ${c.name || ''} is missing a closing }`);
      if (eat(';')) continue;
      const md = mods(), line = T[p].line;
      if (is('@') && is('interface', 1)) { p += 2; ident(); block(); continue; }
      if (is('class') || is('interface') || is('enum') || (is('record') && T[p + 1].k === 'id' && (is('(', 2) || is('<', 2)))) { const k = classDecl(md, line); if (c.kind === 'interface' || k.kind !== 'class') k.mods.add('static'); c.classes.push(k); continue; }
      if (is('{')) { c.inits.push({ st: md.m.has('static'), body: block(), line }); continue; }
      skipTypeParams();
      if (T[p].k === 'id' && T[p].v === c.name && (is('(', 1) || (c.kind === 'record' && is('{', 1)))) { p++; const compact = !is('('); const ps = compact ? c.rec : params(); if (eat('throws')) do type(); while (eat(',')); c.ctors.push({ ps, body: block(), line, compact }); continue; }
      const t = type(), n = ident();
      if (is('(')) {
        const ps = params(); while (is('[')) { p += 2; t.d++; } if (eat('throws')) do type(); while (eat(','));
        let body = null; if (is('{')) body = block(); else { if (eat('default')) { expr(); } need(';'); }
        c.methods.push({ n, t, ps, body, st: md.m.has('static'), an: md.an, line }); continue;
      }
      p--; const st = md.m.has('static') || c.kind === 'interface';
      do { const l = T[p].line, fn = ident(); const ft = { ...t }; while (is('[')) { p += 2; ft.d++; } c.fields.push({ n: fn, t: ft, init: eat('=') ? varInit(ft) : null, st, line: l }); } while (eat(','));
      need(';');
    }
  }
  const varInit = t => is('{') ? arrayInit(t) : expr();
  function arrayInit(t) { const line = T[p].line; need('{'); const el = { ...t, d: t.d - 1 }, xs = []; while (!is('}')) { xs.push(varInit(el)); if (!eat(',')) break; } need('}'); return { k: 'arr', xs, t, line }; }

  /* statements */
  function block() { const line = T[p].line; need('{'); const b = []; while (!is('}')) { if (T[p].k === 'eof') fail('Missing a closing }'); b.push(stmt()); } p++; return { k: 'block', b, line }; }
  function localVar() {
    return tryDo(() => { mods(); const isVar = is('var') && T[p + 1].k === 'id'; const t = isVar ? (p++, { n: '?', d: 0, inf: 1 }) : type(); if (T[p].k !== 'id' || KW.has(T[p].v) || !(is('=', 1) || is(';', 1) || is(',', 1) || is(':', 1) || is('[', 1))) fail('not a declaration'); return t; });
  }
  function declRest(t, line) { const ds = []; do { const n = ident(); const vt = { ...t }; while (is('[')) { p += 2; vt.d++; } ds.push({ n, t: vt, init: eat('=') ? varInit(vt) : null }); } while (eat(',')); return { k: 'var', ds, line }; }
  function stmt() {
    const t = T[p], line = t.line;
    if (is('{')) return block();
    if (eat(';')) return { k: 'empty', line };
    if (t.k === 'id') {
      if (is(':', 1) && !KW.has(t.v)) { p += 2; return { k: 'label', n: t.v, s: stmt(), line }; }
      switch (t.v) {
        case 'if': { p++; need('('); const c = expr(); need(')'); const a = stmt(); return { k: 'if', c, a, b: eat('else') ? stmt() : null, line }; }
        case 'while': { p++; need('('); const c = expr(); need(')'); return { k: 'while', c, s: stmt(), line }; }
        case 'do': { p++; const s = stmt(); need('while'); need('('); const c = expr(); need(')'); need(';'); return { k: 'do', c, s, line }; }
        case 'for': {
          p++; need('('); let init = null;
          if (!is(';')) { const s = p, vt = localVar(); if (vt) { if (is(':', 1)) { const n = ident(); p++; const it = expr(); need(')'); return { k: 'each', n, t: vt, it, s: stmt(), line }; } init = declRest(vt, line); } else { p = s; const es = []; do es.push(expr()); while (eat(',')); init = { k: 'exprs', es, line }; } }
          need(';'); const c = is(';') ? null : expr(); need(';'); const up = []; if (!is(')')) do up.push(expr()); while (eat(',')); need(')'); return { k: 'for', init, c, up, s: stmt(), line };
        }
        case 'switch': { const e = switchX(); if (is('.')) { p = T.indexOf(t); break; } eat(';'); return { k: 'switch', sw: e, line }; }
        case 'return': { p++; const e = is(';') ? null : expr(); need(';'); return { k: 'ret', e, line }; }
        case 'break': case 'continue': { p++; const l = is(';') ? null : ident(); need(';'); return { k: t.v, l, line }; }
        case 'throw': { p++; const e = expr(); need(';'); return { k: 'throw', e, line }; }
        case 'assert': { p++; expr(); if (eat(':')) expr(); need(';'); return { k: 'empty', line }; }
        case 'yield': if (!['=', '.', '(', '++', '--'].includes(T[p + 1].v)) { p++; const e = expr(); need(';'); return { k: 'yield', e, line }; } break;
        case 'synchronized': if (is('(', 1)) { p += 2; expr(); need(')'); return block(); } break;
        case 'try': {
          p++; const res = []; if (eat('(')) { while (!is(')')) { const vt = localVar(); if (!vt) { expr(); } else res.push(declRest(vt, line)); if (!eat(';')) break; } need(')'); }
          const b = block(), cs = []; while (eat('catch')) { need('('); mods(); const ts = [type()]; while (eat('|')) ts.push(type()); const n = ident(); need(')'); cs.push({ ts, n, b: block() }); }
          return { k: 'try', res, b, cs, f: eat('finally') ? block() : null, line };
        }
      }
      const s0 = p, md = tryDo(mods);
      if (md && (is('class') || is('enum') || is('interface') || (is('record') && is('(', 2)))) return { k: 'lclass', c: classDecl(md, line), line };
      p = s0; const vt = localVar(); if (vt) { const d = declRest(vt, line); need(';'); return d; } p = s0;
    }
    const e = expr(); need(';'); return { k: 'expr', e, line };
  }
  function switchX() {
    const line = T[p].line; need('switch'); need('('); const e = expr(); need(')'); need('{'); const cs = [];
    while (!eat('}')) {
      const l = T[p].line; let ls = [], def = false;
      if (eat('default')) def = true; else { need('case'); do { if (eat('default')) def = true; else ls.push(ternary()); } while (eat(',')); }
      if (eat('->')) { const s = is('{') || is('throw') ? stmt() : { k: 'arrowx', e: expr(), line: l }; if (s.k === 'arrowx') need(';'); cs.push({ ls, def, b: [s], arrow: true, line: l }); }
      else { need(':'); const b = []; while (!is('case') && !(is('default') && (is(':', 1) || is('->', 1))) && !is('}')) b.push(stmt()); cs.push({ ls, def, b, line: l }); }
    }
    return { k: 'switchx', e, cs, line };
  }

  /* expressions */
  function callArgs() { need('('); const a = []; if (!is(')')) do a.push(expr()); while (eat(',')); need(')'); return a; }
  const ASG = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=']);
  function isLambda() {
    if (T[p].k === 'id' && !KW.has(T[p].v) && is('->', 1)) return true;
    if (!is('(')) return false; let d = 0, q = p; do { if (T[q].k === 'op') { if (T[q].v === '(') d++; if (T[q].v === ')') d--; } if (T[q].k === 'eof') return false; q++; } while (d); return T[q].v === '->' && T[q].k === 'op';
  }
  function lambda() {
    const line = T[p].line, ps = [];
    if (eat('(')) { if (!is(')')) do { const s = p; const t = tryDo(() => { mods(); const t = type(); if (T[p].k !== 'id') fail(''); return t; }); if (!t) p = s; ps.push({ n: ident(), t: t || { n: '?', d: 0 } }); } while (eat(',')); need(')'); } else ps.push({ n: ident(), t: { n: '?', d: 0 } });
    need('->'); return { k: 'lam', ps, b: is('{') ? block() : null, e: is('{') || T[p - 1].v === '}' ? null : undefined, line };
  }
  function expr() {
    if (isLambda()) { const line = T[p].line, s = p; const l = lambda0(line); return l; }
    const a = ternary(), t = T[p];
    if (t.k === 'op' && ASG.has(t.v)) { p++; return { k: 'asg', op: t.v, a, b: is('{') ? arrayInit({ n: '?', d: 1 }) : expr(), line: t.line }; }
    if (is('>') && is('>', 1) && (is('>=', 2) || (is('>', 2) && is('>=', 3)))) { const u = is('>', 2); p += u ? 4 : 3; return { k: 'asg', op: u ? '>>>=' : '>>=', a, b: expr(), line: t.line }; }
    if (is('>') && is('>=', 1) && T[p + 1].at === t.at + 1) { p += 2; return { k: 'asg', op: '>>=', a, b: expr(), line: t.line }; }
    return a;
  }
  function lambda0(line) {
    const ps = [];
    if (eat('(')) { if (!is(')')) do { const s = p; let t = tryDo(() => { mods(); const t = type(); if (T[p].k !== 'id') fail('x'); return t; }); if (!t) p = s; ps.push({ n: ident(), t: t && t.n !== 'var' ? t : { n: '?', d: 0 } }); } while (eat(',')); need(')'); } else ps.push({ n: ident(), t: { n: '?', d: 0 } });
    need('->'); return is('{') ? { k: 'lam', ps, b: block(), line } : { k: 'lam', ps, e: expr(), line };
  }
  function ternary() { const c = bin(0); if (is('?')) { const line = T[p].line; p++; const a = isLambda() ? expr() : ternary(); need(':'); const b = isLambda() ? expr() : ternary(); return { k: 'cond', c, a, b, line }; } return c; }
  const PREC = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>=', 'instanceof'], ['<<', '>>', '>>>'], ['+', '-'], ['*', '/', '%']];
  function binop() { // glue '>' '>' back together
    if (T[p].k === 'op' && T[p].v === '>') { const adj = (a, b) => T[a].k === 'op' && T[b].v === '>' && T[b].k === 'op' && T[b].at === T[a].at + 1; if (adj(p, p + 1)) { if (adj(p + 1, p + 2)) return ['>>>', 3]; if (!(T[p + 2].v === '>=' && T[p + 2].at === T[p + 1].at + 1)) return ['>>', 2]; return [null, 0]; } if (T[p + 1].v === '>=' && T[p + 1].at === T[p].at + 1) return [null, 0]; }
    if (T[p].k === 'op' || is('instanceof')) return [T[p].v, 1]; return [null, 0];
  }
  function bin(l) {
    if (l === PREC.length) return unary();
    let a = bin(l + 1);
    for (;;) {
      const [o, n] = binop(); if (!o || !PREC[l].includes(o)) return a; const line = T[p].line; p += n;
      if (o === 'instanceof') { mods(); const t = type(); a = { k: 'inst', a, t, v: T[p].k === 'id' && !KW.has(T[p].v) ? ident() : null, line }; }
      else a = { k: 'bin', op: o, a, b: bin(l + 1), line };
    }
  }
  function unary() {
    const t = T[p], line = t.line;
    if (t.k === 'op') {
      if (t.v === '++' || t.v === '--') { p++; return { k: 'inc', op: t.v, pre: true, a: unary(), line }; }
      if (['+', '-', '!', '~'].includes(t.v)) { p++; return { k: 'un', op: t.v, a: unary(), line }; }
      if (t.v === '(') {
        const s = p, ct = tryDo(() => { p++; const t = type(); while (eat('&')) type(); need(')'); return t; });
        if (ct) { const x = T[p]; if ((PRIM.has(ct.n) && !ct.d) || isLambda() || x.k === 'str' || x.k === 'num' || x.k === 'char' || (x.k === 'id' && x.v !== 'instanceof') || (x.k === 'op' && ['(', '!', '~'].includes(x.v))) { return { k: 'cast', t: ct, a: isLambda() ? expr() : unary(), line }; } }
        p = s;
      }
    }
    return postfix();
  }
  function primary() {
    const t = T[p], line = t.line;
    if (t.k === 'num') { p++; return { k: 'num', v: t.v, t: t.t, line }; }
    if (t.k === 'str') { p++; return { k: 'str', v: t.v, line }; }
    if (t.k === 'char') { p++; return { k: 'char', v: t.v, line }; }
    if (eat('(')) { const e = expr(); need(')'); return { k: 'par', e, line }; }
    if (t.k !== 'id') fail(`Unexpected "${t.v}"`);
    if (is('switch')) return switchX();
    if (t.v === 'true' || t.v === 'false') { p++; return { k: 'bool', v: t.v === 'true', line }; }
    if (t.v === 'null') { p++; return { k: 'null', line }; }
    if (t.v === 'this') { p++; if (is('(')) return { k: 'thiscall', args: callArgs(), line }; return { k: 'this', line }; }
    if (t.v === 'super') { p++; if (is('(')) return { k: 'supercall', args: callArgs(), line }; if (eat('::')) return { k: 'mref', a: { k: 'super', line }, n: ident(), line }; need('.'); const n = ident(); return is('(') ? { k: 'supm', n, args: callArgs(), line } : { k: 'field', a: { k: 'this', line }, n, line }; }
    if (t.v === 'new') return newX(null);
    if (PRIM.has(t.v)) { const ty = type(); if (eat('::')) { need('new'); return { k: 'mrefnew', t: ty, line }; } need('.'); need('class'); return { k: 'classlit', t: ty, line }; }
    // Type::method or Type[]::new or Type<..>::new
    const s = p, mt = tryDo(() => { const ty = type(); if (!is('::')) fail('x'); return ty; });
    if (mt && (mt.d || mt.args.length || is('new', 1))) { p++; if (eat('new')) return { k: 'mrefnew', t: mt, line }; return { k: 'mref', a: { k: 'name', n: mt.n.split('.').pop(), line }, n: ident(), line }; } p = s;
    const at = tryDo(() => { const ty = type(); if (!ty.d) fail('x'); need('.'); need('class'); return ty; }); if (at) return { k: 'classlit', t: at, line }; p = s;
    const n = ident(); if (is('(')) return { k: 'call', a: null, n, args: callArgs(), line }; return { k: 'name', n, line };
  }
  function newX(outer) {
    const line = T[p].line; need('new'); annotations(); const nm = T[p]; let t;
    { p++; const path = [nm.v]; let args = []; if (!PRIM.has(nm.v)) { if (is('<')) args = typeArgs(); while (is('.')) { p++; path.push(ident()); args = is('<') ? typeArgs() : args; } } while (path.length > 1 && /^[a-z]/.test(path[0])) path.shift(); t = { n: path.join('.'), d: 0, args }; }
    if (is('[')) { const dims = []; let d = 0; while (is('[')) { p++; if (eat(']')) d++; else { dims.push(expr()); need(']'); d++; } } t.d = d; if (is('{')) return arrayInit(t); return { k: 'newarr', t, dims, line }; }
    const args = callArgs(); let body = null;
    if (is('{')) { body = { k: 'class', kind: 'class', name: '', mods: new Set(), an: [], line, file, sup: t, ifs: [], fields: [], methods: [], ctors: [], inits: [], classes: [], consts: [], anon: true }; classBody(body); }
    return { k: 'new', t, args, body, outer, line };
  }
  function postfix() {
    let a = primary();
    for (;;) {
      const line = T[p].line;
      if (eat('.')) {
        if (is('<')) typeArgs();
        if (is('new')) { a = newX(a); continue; } if (eat('class')) { a = { k: 'classlit', t: { n: a.n || '?', d: 0 }, a, line }; continue; } if (eat('this')) { a = { k: 'qthis', n: a.n, line }; continue; }
        if (is('super')) { p++; need('.'); const n = ident(); a = { k: 'supm', n, args: callArgs(), line }; continue; }
        const n = ident(); a = is('(') ? { k: 'call', a, n, args: callArgs(), line } : { k: 'field', a, n, line };
      } else if (eat('[')) { const i = expr(); need(']'); a = { k: 'idx', a, i, line }; }
      else if (is('++') || is('--')) { a = { k: 'inc', op: T[p++].v, a, line }; }
      else if (eat('::')) { a = eat('new') ? { k: 'mrefnew', t: { n: a.n, d: 0 }, line } : { k: 'mref', a, n: ident(), line }; }
      else return a;
    }
  }

  /* file */
  const cu = { file, pkg: '', imports: [], statics: [], classes: [] };
  const s = p, md = mods(); if (is('package')) { p++; cu.pkg = ident(); while (eat('.')) cu.pkg += '.' + ident(); need(';'); } else p = s;
  while (is('import') || is(';')) { if (eat(';')) continue; const line = T[p].line; p++; const st = eat('static'); const path = [ident()]; while (eat('.')) { if (eat('*')) { path.push('*'); break; } path.push(ident()); } need(';'); (st ? cu.statics : cu.imports).push({ path, line }); }
  while (T[p].k !== 'eof') { if (eat(';')) continue; const m = mods(), line = T[p].line; if (is('@')) { p += 2; ident(); block(); continue; } if (!is('class') && !is('interface') && !is('enum') && !is('record')) fail(`Expected a class but found "${T[p].v}"`); const c = classDecl(m, line); c.top = true; cu.classes.push(c); }
  return cu;
}

/* ---------- code generation ---------- */
const JSRES = new Set(['in', 'function', 'var', 'let', 'const', 'delete', 'arguments', 'eval', 'with', 'yield', 'typeof', 'debugger', 'export', 'await', 'async', 'of', 'undefined', 'NaN', 'Infinity', 'Math', 'Object', 'S', 'R', 'K']);
const jsn = n => JSRES.has(n) || n.startsWith('$') ? n + '$v' : n;
const INTS = new Set(['int', 'long', 'short', 'byte', 'Integer', 'Long', 'Short', 'Byte']);
const FLTS = new Set(['double', 'float', 'Double', 'Float']);
const INTRET = new Set(['getCurrentPosition', 'getTargetPosition', 'size', 'length', 'ordinal', 'indexOf', 'lastIndexOf', 'intValue', 'parseInt', 'round', 'getFiducialId', 'floorDiv', 'floorMod', 'nanoTime', 'currentTimeMillis', 'nextInt', 'longValue', 'parseLong', 'getElapsedTime', 'red', 'green', 'blue', 'alpha', 'getChainIndex', 'hashCode', 'compareTo', 'compare']);
const DBLRET = new Set(['getX', 'getY', 'getHeading', 'x', 'y', 'heading', 'getPower', 'getVelocity', 'seconds', 'milliseconds', 'getPosition', 'toRadians', 'toDegrees', 'hypot', 'sqrt', 'sin', 'cos', 'tan', 'atan', 'atan2', 'asin', 'acos', 'pow', 'floor', 'ceil', 'signum', 'random', 'parseDouble', 'doubleValue', 'getVoltage', 'getDistance', 'getPosX', 'getPosY', 'getYaw', 'getElapsedTimeSeconds', 'getCurrentTValue', 'getRuntime', 'exp', 'log', 'rint', 'getTx', 'getTy', 'getTa', 'getTargetXDegrees', 'getTargetYDegrees', 'getTargetArea', 'distanceFrom', 'getDistanceRemaining', 'clip', 'cbrt']);
const typeName = t => t ? t.n + '[]'.repeat(t.d || 0) : '?';

function compileJava(files, sdkHas) {
  // a class written with its full package name counts as imported
  const cus = files.map(f => { const u = parseJava(f.text, f.name); for (const m of f.text.matchAll(/\b((?:[a-z]\w*\.){2,})([A-Z]\w*)/g)) if (!u.imports.some(i => i.path[i.path.length - 1] === m[2])) u.imports.push({ path: [...m[1].split('.').filter(Boolean), m[2]] }); return u; }), classes = Object.create(null), tops = Object.create(null), warns = [];
  let uid = 0;
  function reg(c, outer, cu, key) {
    c.outer = outer; c.cu = cu; c.key = key || (outer ? outer.key + '.' + c.name : c.name);
    if (!c.anon && !key) { if (!outer && tops[c.name]) throw new JavaError(`Class ${c.name} is in two files (${tops[c.name].file} and ${c.file}). Remove one.`, c.file, c.line); if (!outer) tops[c.name] = c; }
    c.id = 'C' + (uid++); classes[c.id] = c; c.fmap = Object.create(null); c.mmap = Object.create(null);
    if (c.kind === 'record') { for (const f of c.rec) { c.fields.push({ n: f.n, t: f.t, init: null, st: false, line: c.line }); if (!c.methods.some(m => m.n === f.n && !m.ps.length)) c.methods.push({ n: f.n, t: f.t, ps: [], line: c.line, an: [], body: { k: 'block', line: c.line, b: [{ k: 'ret', line: c.line, e: { k: 'field', a: { k: 'this' }, n: f.n } }] } }); } const set = c.rec.map(f => ({ k: 'expr', line: c.line, e: { k: 'asg', op: '=', a: { k: 'field', a: { k: 'this' }, n: f.n }, b: { k: 'name', n: f.n } } })); const cp = c.ctors.find(x => x.compact); if (cp) cp.body.b.push(...set); else if (!c.ctors.some(x => x.ps.length === c.rec.length)) c.ctors.push({ ps: c.rec, line: c.line, body: { k: 'block', b: set, line: c.line } }); }
    for (const f of c.fields) c.fmap[f.n] = f; for (const k of c.consts) c.fmap[k.n] = { n: k.n, st: true, t: { n: c.name, d: 0 }, en: true };
    for (const m of c.methods) (c.mmap[m.n] ||= []).push(m);
    for (const k of c.classes) reg(k, c, cu);
  }
  for (const cu of cus) for (const c of cu.classes) reg(c, null, cu);
  const fileIdx = Object.fromEntries(files.map((f, i) => [f.name, i]));

  /* type name -> {u: class info} user class | {s: 'js path'} SDK class | null */
  const nested = (c, n, seen = new Set()) => { if (!c || seen.has(c)) return null; seen.add(c); const k = c.classes.find(x => x.name === n) || (c.locals && c.locals[n]); if (k) return k; const s = superOf(c); if (s) { const r = nested(s, n, seen); if (r) return r; } for (const i of c.ifs) { const u = resolveT(i.n, c.outer || c, true); if (u && u.u && u.u !== c) { const r = nested(u.u, n, seen); if (r) return r; } } return null; };
  function superOf(c) { if (c.supc !== undefined) return c.supc; c.supc = null; if (c.sup) { const r = resolveT(c.sup.n, c.outer || c, true, c); if (r && r.u && r.u !== c) c.supc = r.u; } return c.supc; }
  const imp = new Map();
  // An SDK name only counts when the file imports it. Otherwise it is one of the team's own classes that was not added.
  const LANG = /^(String|Math|Integer|Double|Long|Float|Boolean|Character|Number|Object|System|Thread|StringBuilder|StringBuffer|Runnable|Iterable|Comparable|Cloneable|AutoCloseable|Override|Deprecated|SuppressWarnings|Throwable|\w*Exception|\w*Error|Constants|FConstants|LConstants)$/;
  function known(h, cu) {
    if (!cu || LANG.test(h)) return true; const im = cu.imports.find(i => i.path[i.path.length - 1] === h); if (im) return !im.path.includes('teamcode');
    const star = cu.imports.filter(i => i.path[i.path.length - 1] === '*' && !i.path.includes('teamcode')); return star.some(i => (sdkHas.pedro && sdkHas.pedro.has(h)) === /pedropathing/.test(i.path.join('.')));
  }
  function resolveT(n, c, quiet, self) {
    const parts = n.split('.'); let cur = null; const h = parts[0];
    for (let k = c; k && !cur; k = k.outer) { if (k.name === h && k !== self) cur = { u: k }; else { const x = k.classes.find(x => x.name === h && x !== self) || (k.locals && k.locals[h]); if (x) cur = { u: x }; else if (!self) { const y = nested(k, h); if (y) cur = { u: y }; } } }
    if (!cur && tops[h] && tops[h] !== self) cur = { u: tops[h] };
    const cu = c && c.cu;
    if (!cur && cu) for (const i of cu.imports) { const q = i.path; if (q[q.length - 1] === h) { const up = q.filter(x => /^[A-Z]/.test(x)); if (up.length > 1) { cur = resolvePath(up); } } if (q[q.length - 1] === '*') { const up = q.filter(x => /^[A-Z]/.test(x)); if (up.length) { const r = resolvePath([...up, h]); if (r) cur = r; } } if (cur) break; }
    if (!cur && sdkHas([h]) && known(h, cu)) cur = { s: h };
    if (!cur) return null;
    for (const q of parts.slice(1)) { if (cur.u) { const x = nested(cur.u, q); if (!x) return null; cur = { u: x }; } else if (sdkHas((cur.s + '.' + q).split('.'))) cur = { s: cur.s + '.' + q }; else return null; }
    return cur;
  }
  function resolvePath(up) { if (tops[up[0]]) { let u = tops[up[0]]; for (const q of up.slice(1)) { u = nested(u, q); if (!u) return null; } return { u }; } return sdkHas(up) ? { s: up.join('.') } : null; }
  const findField = (c, n) => { for (let k = c, g = 0; k && g < 30; k = superOf(k), g++) { if (k.fmap[n]) return { c: k, f: k.fmap[n] }; for (const i of k.ifs) { const u = resolveT(i.n, k, true); if (u && u.u && u.u !== k) { const r = findField(u.u, n); if (r) return r; } } } return null; };
  const findMeth = (c, n) => { for (let k = c, g = 0; k && g < 30; k = superOf(k), g++) { if (k.mmap[n]) return { c: k, m: k.mmap[n] }; for (const i of k.ifs) { const u = resolveT(i.n, k, true); if (u && u.u && u.u !== k) { const r = findMeth(u.u, n); if (r) return r; } } } return null; };
  const sdkBase = c => { let k = c; for (let g = 0; k && g < 30; g++) { const s = superOf(k); if (!s) return k.sup ? k.sup.n : null; k = s; } return null; };
  const BASEF = new Set(['telemetry', 'hardwareMap', 'gamepad1', 'gamepad2', 'time']);

  function genClass(c, depth) {
    const me = '$t' + depth, F = fileIdx[c.file];
    let scopes, ctxStatic = false, swDepth = 0;
    const loc = (n) => { for (let i = scopes.length - 1; i >= 0; i--) if (Object.hasOwn(scopes[i], n)) return scopes[i][n]; return null; };
    const push = () => scopes.push({}), pop = () => scopes.pop();
    const decl = (n, t) => { scopes[scopes.length - 1][n] = { js: jsn(n), t: typeName(t) }; return jsn(n); };
    const err = (m, x) => { throw new JavaError(m, c.file, x && x.line); };
    const tref = r => r.u ? `K(${JSON.stringify(r.u.id)})` : 'S.' + r.s;
    const errT = (n, x) => { const im = c.cu.imports.find(i => i.path[i.path.length - 1] === n.split('.')[0]); if (im && im.path.includes('teamcode')) err(`This code uses your class ${n}, but ${im.path.filter(q => /^[A-Z]/.test(q))[0]}.java is not in the simulator. Add that file too.`, x); if (!im && !n.includes('.')) err(sdkHas([n]) && !(sdkHas.pedro && sdkHas.pedro.has(n)) ? `${n} is used here but not imported. Add its import line at the top, or add ${n}.java if it is your own class.` : `The simulator cannot find ${n}. If it is your own class, add ${n}.java too.`, x); return `S.$unknown(${JSON.stringify(n)})`; };
    const typeRef = (n, x) => { const r = resolveT(n, c, true); return r ? tref(r) : errT(n, x); };
    // JS path to the instance of an enclosing class
    function pathTo(k, viaStatic) { let cur = c, p = me, d = depth; while (cur && cur !== k) { let s = superOf(cur); while (s) { if (s === k) return p; s = superOf(s); } if (cur.closure) { d = cur.outerDepth; p = '$t' + d; } else p += '.$outer'; cur = cur.outer; } return p; }
    const isNum = t => INTS.has(t) || FLTS.has(t) || t === 'char';
    const val = r => r.c;
    const X = e => ex(e).c;
    const cplus = (r) => /^[fF]loat$/.test(r.t) ? `S.$fs(${r.c})` : FLTS.has(r.t) ? `S.$ds(${r.c})` : r.t === 'String' || INTS.has(r.t) ? (r.t === 'String' ? `S.$s(${r.c})` : r.c) : `S.$s(${r.c})`;
    const toT = (r, t) => { // assignment conversion
      if (r.lam) return r.c; if ((t === 'int' || t === 'long' || t === 'short' || t === 'byte') && r.t === 'char') return `${r.c}.charCodeAt(0)`; if (t === 'char' && INTS.has(r.t)) return `String.fromCharCode(${r.c})`; if (FLTS.has(t) && r.t === 'char') return `${r.c}.charCodeAt(0)`; return r.c;
    };
    const argl = as => as.map(X).join(', ');
    function nameX(n, e) { // value of a simple name, or null
      const l = loc(n); if (l) return { c: l.js, t: l.t };
      for (let k = c; k; k = k.outer) {
        const f = findField(k, n);
        if (f) { if (f.f.st) return { c: `K("${f.c.id}").${n}`, t: typeName(f.f.t) }; return { c: `${pathTo(k)}.${n}`, t: typeName(f.f.t) }; }
        if (k.capt) { const v = k.capt(n); if (v) return { c: v.js, t: v.t }; }
        if (BASEF.has(n) && sdkBase(k)) return { c: `${pathTo(k)}.${n}`, t: n === 'time' ? 'double' : '?' };
      }
      for (const i of c.cu.statics) { const q = i.path, last = q[q.length - 1], up = q.filter(x => /^[A-Z]/.test(x)); if (last === n && !(up[up.length - 1] === n && /[a-z]/.test(n) && q[q.length - 2] !== up[up.length - 2])) { const o = resolvePath(up[up.length - 1] === n ? up.slice(0, -1) : up); if (o) return { c: `${tref(o)}.${n}`, t: o.u && o.u.fmap[n] ? typeName(o.u.fmap[n].t) : '?' }; } if (last === '*') { const o = resolvePath(up); if (o && o.u && findField(o.u, n)) return { c: `${tref(o)}.${n}`, t: typeName(findField(o.u, n).f.t) }; if (o && o.s && sdkHas([...o.s.split('.'), n])) return { c: `S.${o.s}.${n}`, t: '?' }; } }
      return null;
    }
    // an expression that may be a type: gives {ty: resolved}
    function tyX(e) { if (e.k === 'name') { if (nameX(e.n)) return null; const r = resolveT(e.n, c, true); if (r) return r; if (/^[a-z]/.test(e.n)) return 'pkg'; return null; } if (e.k === 'field') { const q = tyX(e.a); if (!q) return null; if (q === 'pkg') { if (/^[a-z]/.test(e.n)) return 'pkg'; return resolveT(e.n, c, true) || null; } if (q.u) { if (findField(q.u, e.n)) return null; const x = nested(q.u, e.n); return x ? { u: x } : null; } if (sdkHas([...q.s.split('.'), e.n]) === 'class') return { s: q.s + '.' + e.n }; } return null; }
    const userT = t => { if (!t || /\[\]$/.test(t)) return null; const r = resolveT(t, c, true); return r && r.u; };
    const retT = (ms, n) => { const a = ms.filter(m => m.ps.length === n || m.ps.some(p => p.va)); return a.length ? typeName(a[0].t) : '?'; };
    const guess = n => INTRET.has(n) ? (n === 'round' || n === 'nanoTime' || n === 'currentTimeMillis' ? 'long' : 'int') : DBLRET.has(n) ? 'double' : '?';

    function ex(e) {
      switch (e.k) {
        case 'num': return { c: FLTS.has(e.t) && !Number.isFinite(e.v) ? 'Infinity' : String(e.v), t: e.t };
        case 'str': return { c: JSON.stringify(e.v), t: 'String' };
        case 'char': return { c: JSON.stringify(e.v), t: 'char' };
        case 'bool': return { c: String(e.v), t: 'boolean' };
        case 'null': return { c: 'null', t: 'null' };
        case 'par': { const r = ex(e.e); return { ...r, c: `(${r.c})` }; }
        case 'this': return { c: me, t: c.name || '?', self: c };
        case 'qthis': { for (let k = c; k; k = k.outer) if (k.name === e.n) return { c: pathTo(k), t: k.name, self: k }; return { c: me, t: '?' }; }
        case 'name': { const r = nameX(e.n, e); if (r) return r; const t = tyX(e); if (t && t !== 'pkg') return { c: tref(t), t: '?', ty: t }; if (/^[A-Z]/.test(e.n)) return { c: errT(e.n, e), t: '?' }; const pe = !c.sup || superOf(c) ? 0 : resolveT(c.sup.n, c, true); if (!pe && c.sup && !superOf(c)) err(`"${e.n}" is not defined here. It may come from ${c.sup.n}.java: add that file too.`, e); err(`"${e.n}" is not defined. Check the spelling, or add the file it comes from.`, e); break; }
        case 'field': {
          const t = tyX(e); if (t && t !== 'pkg') return { c: tref(t), t: '?', ty: t };
          const q = tyX(e.a);
          if (q === 'pkg') { const nm = []; for (let k = e; k; k = k.a) nm.unshift(k.n); return { c: errT(nm.find(x => /^[A-Z]/.test(x)) || nm[0], e), t: '?' }; }
          if (q && q.u) { const f = findField(q.u, e.n); if (!f) err(`${q.u.name} has no "${e.n}"`, e); return { c: `K("${f.c.id}").${e.n}`, t: typeName(f.f.t) }; }
          if (q && q.s) return { c: `S.$sf(${tref(q)}, ${JSON.stringify(e.n)}, ${JSON.stringify(q.s)})`, t: q.s === 'Math' ? 'double' : /^(Integer|Long)$/.test(q.s) ? 'int' : '?' };
          const a = ex(e.a), u = a.self || userT(a.t); const f = u && findField(u, e.n);
          if (/\[\]$/.test(a.t) && e.n === 'length') return { c: `S.$n(${a.c}, "length").length`, t: 'int' };
          if (f && f.f.st) return { c: `K("${f.c.id}").${e.n}`, t: typeName(f.f.t) };
          return { c: `S.$n(${a.c}, ${JSON.stringify(e.n)}).${e.n}`, t: f ? typeName(f.f.t) : e.n === 'length' ? 'int' : /^(left|right)_(stick|trigger)/.test(e.n) ? 'float' : '?', lv: `${a.c}.${e.n}` };
        }
        case 'idx': { const a = ex(e.a), i = ex(e.i); return { c: `S.$ix(${a.c}, ${i.c})`, t: a.t.replace(/\[\]$/, ''), arr: a.c, i: i.c }; }
        case 'call': return callX(e);
        case 'supm': { const s = superOf(c), as = argl(e.args); if (s && findMeth(s, e.n)) return { c: `(yield* K("${s.id}").prototype.$m_${e.n}.call(${me}${as ? ', ' + as : ''}))`, t: retT(findMeth(s, e.n).m, e.args.length) }; if (e.n === 'toString') return { c: `"${c.name}"`, t: 'String' }; return { c: `(yield* S.$sup(${me}, "${e.n}", [${as}]))`, t: '?' }; }
        case 'new': {
          const as = argl(e.args);
          if (e.body) { const k = e.body; k.outer = c; k.cu = c.cu; k.closure = !ctxStatic || true; k.outerDepth = depth; const r = resolveT(k.sup.n, c, true); if (!r && !/^(Runnable|Supplier|Consumer|Function|BooleanSupplier|DoubleSupplier|Comparator|Thread|Callable|Iterator|Iterable)$/.test(k.sup.n)) errT(k.sup.n, e); if (r && r.u && r.u.kind === 'interface') { k.ifs = [k.sup]; k.sup = null; } if (!k.id) { reg(k, c, c.cu, c.key + '$anon'); k.closure = true; k.outerDepth = depth; } const sv = scopes.map(s => s); k.capt = n => { for (let i = sv.length - 1; i >= 0; i--) if (Object.hasOwn(sv[i], n)) return sv[i][n]; return null; }; k.stat = ctxStatic; return { c: `(yield* S.$new(${genClass(k, depth + 1)}, [${as}], ${me}))`, t: e.t.n }; }
          const r = resolveT(e.t.n, c, true);
          if (r && r.u) { if (r.u.kind === 'interface' || r.u.mods.has('abstract')) err(`${r.u.name} is ${r.u.kind === 'interface' ? 'an interface' : 'abstract'}, so it cannot be created with "new"`, e); const inner = r.u.outer && !r.u.mods.has('static') && !r.u.closure; let o = 'null'; if (inner) o = e.outer ? X(e.outer) : pathTo(r.u.outer); return { c: `(yield* S.$new(${tref(r)}, [${as}], ${o}))`, t: e.t.n }; }
          return { c: `(yield* S.$newS(${r ? tref(r) : errT(e.t.n, e)}, [${as}]))`, t: e.t.n };
        }
        case 'newarr': { const z = zero({ n: e.t.n, d: e.t.d - e.dims.length }); return { c: `S.$arr([${e.dims.map(X).join(', ')}], ${z})`, t: typeName(e.t) }; }
        case 'arr': return { c: `[${e.xs.map(x => toT(ex(x), typeName({ ...e.t, d: e.t.d - 1 }))).join(', ')}]`, t: typeName(e.t) };
        case 'cast': { const a = ex(e.a), t = typeName(e.t); if (a.lam) return a; if (INTS.has(t) && PRIM.has(t)) { if (a.t === 'char') return { c: `${a.c}.charCodeAt(0)`, t }; if (INTS.has(a.t) && t !== 'byte' && t !== 'short') return { c: t === 'int' && a.t === 'long' ? `(${a.c} | 0)` : a.c, t }; return { c: t === 'byte' ? `(S.$int(${a.c}) << 24 >> 24)` : `S.$int(${a.c})`, t }; } if (t === 'char') return { c: a.t === 'char' ? a.c : `String.fromCharCode(${a.c})`, t }; if (t === 'float') return { c: `Math.fround(${a.c})`, t }; if (t === 'double') return { c: a.t === 'char' ? `${a.c}.charCodeAt(0)` : `(${a.c})`, t }; const u = resolveT(e.t.n, c, true); if (u && u.u && !e.t.d) return { c: `S.$cast(${a.c}, ${tref(u)})`, t }; return { c: a.c, t }; }
        case 'un': { const a = ex(e.a); if (e.op === '!') return { c: `!${a.c}`, t: 'boolean' }; if (a.t === 'char') a.c = `${a.c}.charCodeAt(0)`; return { c: `(${e.op} ${a.c})`, t: a.t === 'char' ? 'int' : a.t }; }
        case 'inc': { const a = lval(e.a); const o = e.op[0]; if (a.t === 'char') return { c: `(${a.set(`String.fromCharCode(${a.get}.charCodeAt(0) ${o} 1)`)})`, t: 'char' }; return { c: `(${a.set(a.t === 'int' ? `(${a.get} ${o} 1 | 0)` : `${a.get} ${o} 1`)}${e.pre ? '' : ` ${o === '+' ? '-' : '+'} 1`})`, t: a.t }; }
        case 'asg': return asgX(e);
        case 'cond': { const cc = X(e.c), a = ex(e.a), b = ex(e.b); return { c: `(${cc} ? ${a.c} : ${b.c})`, t: a.t === b.t ? a.t : a.t === 'null' ? b.t : b.t === 'null' ? a.t : isNum(a.t) && isNum(b.t) ? (FLTS.has(a.t) || FLTS.has(b.t) ? 'double' : 'int') : '?' }; }
        case 'inst': { const a = X(e.a); const r = resolveT(e.t.n, c, true); const T = r ? tref(r) : 'null'; if (e.v) { const j = decl(e.v, e.t); hoist.push(j); return { c: `S.$inst(${j} = ${a}, ${T}, "${e.t.n}")`, t: 'boolean' }; } return { c: `S.$inst(${a}, ${T}, "${e.t.n}")`, t: 'boolean' }; }
        case 'bin': return binX(e);
        case 'lam': { const st = lamDepth; lamDepth++; push(); const ps = e.ps.map(p => decl(p.n, p.t)); const sh = hoist; hoist = []; let b; if (e.b) b = blockBody(e.b); else { const r = X(e.e); b = `$.l = ${F * 100000 + e.line}; return ${r};`; } b = (hoist.length ? `let ${[...new Set(hoist)].join(', ')}; ` : '') + b; hoist = sh; pop(); lamDepth = st; return { c: `S.$lam(function* (${ps.join(', ')}) { ${b} })`, t: '?', lam: true }; }
        case 'mref': { const t = e.a.k === 'super' ? null : tyX(e.a); if (e.a.k === 'super') return { c: `S.$lam(function* (...a) { return yield* S.$sup(${me}, "${e.n}", a); })`, t: '?', lam: true }; if (t && t !== 'pkg') return { c: `S.$mref(${tref(t)}, "${e.n}")`, t: '?', lam: true }; return { c: `S.$bref(${X(e.a)}, "${e.n}")`, t: '?', lam: true }; }
        case 'mrefnew': return { c: e.t.d ? `S.$lam(function* (n) { return S.$arr([n], ${zero({ n: e.t.n, d: e.t.d - 1 })}); })` : `S.$lam(function* (...a) { return yield* S.$new(${typeRef(e.t.n, e)}, a, ${me}); })`, t: '?', lam: true };
        case 'classlit': { const n = e.a ? (e.a.k === 'field' ? e.a.n : e.a.n) : e.t.n; const r = PRIM.has(e.t.n) ? null : e.a ? tyX(e.a) : resolveT(n, c, true); return { c: `S.$cl("${n.split('.').pop()}", ${r && r !== 'pkg' ? tref(r) : 'null'})`, t: 'Class' }; }
        case 'switchx': return { c: `(yield* (function* () { ${switchS(e, true)} })())`, t: swT(e) };
        case 'thiscall': case 'supercall': err('this(...) or super(...) must be the first line of a constructor', e);
      }
      err('The simulator does not understand this code', e);
    }
    let hoist = [], lamDepth = 0;
    const swT = e => { for (const k of e.cs) if (k.arrow && k.b[0].k === 'arrowx') { try { return ex(k.b[0].e).t; } catch (x) { return '?'; } } return '?'; };
    function lval(a) {
      if (a.k === 'par') return lval(a.e); const r = ex(a);
      if (a.k === 'idx') { const i = `$i${uid++}`, o = `$o${uid++}`; hoist.push(i, o); return { t: r.t, get: `${o}[${i}]`, set: v => `(${o} = ${r.arr}, ${i} = S.$ck(${o}, ${r.i}), ${o}[${i}] = ${v})`, plain: v => `S.$ax(${r.arr}, ${r.i}, ${v})` }; }
      if (r.lv) { const o = `$o${uid++}`; hoist.push(o); const base = r.lv.slice(0, r.lv.lastIndexOf('.')), n = a.n; return { t: r.t, get: `${o}.${n}`, set: v => `(${o} = S.$n(${base}, "${n}"), ${o}.${n} = ${v})` }; }
      return { t: r.t, get: r.c, set: v => `(${r.c} = ${v})` };
    }
    function asgX(e) {
      const l = lval(e.a); let r = e.b.k === 'arr' ? ex({ ...e.b, t: { n: l.t.replace(/(\[\])+$/, ''), d: (l.t.match(/\[\]/g) || []).length } }) : ex(e.b);
      if (e.op === '=') return { c: (l.plain || l.set)(toT(r, l.t)), t: l.t };
      const o = e.op.slice(0, -1);
      if (o === '+' && l.t === 'String') return { c: l.set(`S.$s(${l.get}) + ${cplus(r)}`), t: 'String' };
      if ('&|^'.includes(o) && (l.t === 'boolean' || r.t === 'boolean')) return { c: l.set(`!!(${l.get} ${o} ${r.c})`), t: 'boolean' };
      let v = `${l.get} ${o} (${r.c})`; if (INTS.has(l.t)) v = o === '/' || !INTS.has(r.t) ? `S.$int(${o === '/' && INTS.has(r.t) ? `S.$idiv(${l.get}, ${r.c})` : v})` : l.t === 'int' && o === '*' ? `Math.imul(${l.get}, ${r.c})` : l.t === 'int' && '+-'.includes(o) ? `(${v} | 0)` : v;
      if (l.t === 'char') v = `String.fromCharCode(${l.get}.charCodeAt(0) ${o} (${r.c}))`;
      return { c: l.set(v), t: l.t };
    }
    function binX(e) {
      const a = ex(e.a), b = ex(e.b), o = e.op;
      if (o === '&&' || o === '||') return { c: `(${a.c} ${o} ${b.c})`, t: 'boolean' };
      if (o === '==' || o === '!=') { if ((a.t === 'char') !== (b.t === 'char') && (INTS.has(a.t) || INTS.has(b.t))) { if (a.t === 'char') a.c += '.charCodeAt(0)'; else b.c += '.charCodeAt(0)'; } return { c: `(${a.c} ${o}= ${b.c})`, t: 'boolean' }; }
      if (o === '+' && (a.t === 'String' || b.t === 'String')) return { c: `(${cplus(a)} + ${cplus(b)})`, t: 'String' };
      if (o === '+' && (!isNum(a.t) || !isNum(b.t)) && !(isNum(a.t) && b.t === '?') && !(a.t === '?' && isNum(b.t)) && !(a.t === '?' && b.t === '?')) return { c: `(S.$s(${a.c}) + S.$s(${b.c}))`, t: 'String' };
      if (o === '+' && (a.t === '?' || b.t === '?')) return { c: `S.$add(${a.c}, ${b.c})`, t: '?' };
      for (const q of [a, b]) if (q.t === 'char') { q.c = `${q.c}.charCodeAt(0)`; q.t = 'int'; }
      if (['<', '>', '<=', '>='].includes(o)) return { c: `(${a.c} ${o} ${b.c})`, t: 'boolean' };
      if ('&|^'.includes(o) && (a.t === 'boolean' || b.t === 'boolean')) return { c: `!!(${a.c} ${o} ${b.c})`, t: 'boolean' };
      const ii = INTS.has(a.t) && INTS.has(b.t), lg = ii && (/^[lL]ong$/.test(a.t) || /^[lL]ong$/.test(b.t)), t = ii ? (lg ? 'long' : 'int') : a.t === '?' && b.t === '?' ? '?' : 'double';
      if (o === '/' && ii) return { c: `S.$idiv(${a.c}, ${b.c})`, t };
      if (o === '%' && ii) return { c: `S.$imod(${a.c}, ${b.c})`, t };
      if (ii && !lg && o === '*') return { c: `Math.imul(${a.c}, ${b.c})`, t };
      if (ii && !lg && (o === '+' || o === '-')) return { c: `(${a.c} ${o} ${b.c} | 0)`, t };
      return { c: `(${a.c} ${o} ${b.c})`, t };
    }
    const PR = { addData: 2, println: 1, print: 1, append: 1, setValue: 1 };
    const hint = (e, m) => { const na = e.args.length; if (!na || m.m.filter(q => q.ps.length === na).length < 2) return argl(e.args); const xs = e.args.map(ex); return xs.map((x, i) => i < na - 1 ? x.c : `S.$hv(${x.c}, ${JSON.stringify(xs.map(q => q.t))})`).join(', '); };
    function callX(e) {
      const as = argl(e.args), n = e.n, na = e.args.length;
      if (!e.a) {
        for (let k = c; k; k = k.outer) {
          const m = findMeth(k, n);
          if (m) { const st = m.m[0].st; const t = retT(m.m, na); if (!m.m.some(q => q.ps.length === na || q.ps.some(p => p.va))) err(`${n}(...) is called with ${na} value${na === 1 ? '' : 's'}, but it needs ${m.m.map(q => q.ps.length).join(' or ')}`, e); return { c: `(yield* ${st ? `K("${m.c.id}")` : pathTo(k)}.$m_${n}(${hint(e, m)}))`, t }; }
          const b = sdkBase(k); if (b) { let top = k; while (superOf(top)) top = superOf(top); const r = resolveT(b, top, true); if (!r) { const im = top.cu.imports.find(i => i.path[i.path.length - 1] === b); if (!im || im.path.includes('teamcode')) err(`${top.name} extends ${b}, but ${b}.java is not in the simulator. Add that file too.`, k); } if (r && r.s && sdkHas([...r.s.split('.'), 'prototype', n])) return { c: `(yield* S.$i(${pathTo(k)}, "${n}", [${as}]))`, t: guess(n) }; }
        }
        for (const i of c.cu.statics) { const q = i.path, up = q.filter(x => /^[A-Z]/.test(x)); if (q[q.length - 1] === n || q[q.length - 1] === '*') { const o = resolvePath(up); if (o && (o.u ? findMeth(o.u, n) : sdkHas([...o.s.split('.'), n]))) return { c: `(yield* S.$i(${tref(o)}, "${n}", [${as}]))`, t: o.u ? retT(findMeth(o.u, n).m, na) : guess(n) }; } }
        if (['getClass', 'hashCode', 'toString', 'equals', 'name', 'ordinal', 'getMessage', 'values', 'valueOf'].includes(n)) return { c: `(yield* S.$i(${n === 'values' || n === 'valueOf' ? `K("${c.id}")` : me}, "${n}", [${as}]))`, t: guess(n) };
        const b = sdkBase(c); if (b && !resolveT(b, c, true)) return { c: `(yield* S.$i(${me}, "${n}", [${as}]))`, t: '?' };
        err(`The method ${n}(...) is not defined. Check the spelling, or add the file it comes from.`, e);
      }
      const q = tyX(e.a);
      if (q && q !== 'pkg') {
        if (q.u) { const m = findMeth(q.u, n); if (!m && !['values', 'valueOf'].includes(n)) err(`${q.u.name} has no method ${n}(...)`, e); return { c: `(yield* S.$i(${tref(q)}, "${n}", [${m ? hint(e, m) : as}]))`, t: m ? retT(m.m, na) : '?' }; }
        const args = e.args.map(ex); let t = guess(n);
        if (q.s === 'Math') { if (['abs', 'max', 'min'].includes(n)) t = args.every(a => INTS.has(a.t)) ? args.some(a => a.t === 'long') ? 'long' : 'int' : args.some(a => a.t === '?') ? '?' : 'double'; return { c: `S.Math.${n}(${args.map(a => a.c).join(', ')})`, t }; }
        if (q.s === 'String') t = 'String'; if ((q.s === 'Double' || q.s === 'Integer') && n === 'toString') t = 'String';
        if (q.s === 'Range' && n === 'clip' && args.every(a => INTS.has(a.t))) t = 'int';
        if (q.s === 'String' && n === 'valueOf' || n === 'toString' && /^(Integer|Double|Long|Float|Boolean|Character|String)$/.test(q.s)) return { c: cplus(args[0] || { c: '""', t: 'String' }), t: 'String' };
        return { c: `(yield* S.$i(${tref(q)}, "${n}", [${args.map(a => a.c).join(', ')}], ${JSON.stringify(q.s)}))`, t };
      }
      const a = ex(e.a), u = a.self || userT(a.t), m = u && findMeth(u, n);
      if (u && !m && u.kind !== 'interface' && !sdkBase(u) && !['equals', 'hashCode', 'toString', 'name', 'ordinal', 'compareTo', 'getClass', 'getDeclaringClass'].includes(n) && !u.ifs.length) err(`${u.name} has no method ${n}(...)`, e);
      let t = m ? retT(m.m, na) : guess(n);
      if (['toString', 'name', 'substring', 'trim', 'toUpperCase', 'toLowerCase', 'replace', 'getDeviceName', 'getMessage', 'repeat', 'concat'].includes(n) && !m) t = 'String';
      if (['equals', 'isBusy', 'isEmpty', 'contains', 'startsWith', 'endsWith', 'containsKey', 'hasNext', 'isValid'].includes(n) && !m) t = 'boolean';
      if (a.t === 'String' && n === 'charAt') t = 'char';
      let g = !m && /<(.+)>$/.test(a.t) ? null : null; if (!m && e.a.k === 'name' && loc(e.a.n) === null && ['get', 'remove', 'getFirst', 'getLast', 'peek', 'poll', 'pop', 'next', 'getOrDefault'].includes(n)) { const f = [c, c.outer].map(k => k && findField(k, e.a.n)).find(Boolean); g = f && f.f.t.args && f.f.t.args.length ? typeName(f.f.t.args[f.f.t.args.length - 1]) : null; }
      if (!m && loc(e.a.n) && loc(e.a.n).g && ['get', 'remove', 'getFirst', 'getLast', 'peek', 'poll', 'pop', 'next', 'getOrDefault'].includes(n)) g = loc(e.a.n).g;
      let al = as; if (m) al = hint(e, m); else if (PR[n] === na) { const xs = e.args.map(ex), z = xs[na - 1]; if (FLTS.has(z.t)) al = [...xs.slice(0, -1).map(x => x.c), cplus(z)].join(', '); }
      return { c: `(yield* S.$i(${a.c}, "${n}", [${al}]))`, t: g || t };
    }
    function zero(t) { if (t.d) return 'null'; if (t.n === 'boolean') return 'false'; if (t.n === 'char') return '"\\0"'; return PRIM.has(t.n) ? '0' : 'null'; }

    /* statements */
    const L = s => `$.l = ${F * 100000 + s.line};`;
    function blockBody(b) { push(); const s = b.b.map(st).join('\n'); pop(); return s; }
    function st(s) {
      switch (s.k) {
        case 'empty': return '';
        case 'block': return `{ ${blockBody(s)} }`;
        case 'var': return L(s) + ' ' + s.ds.map(d => { let r = d.init ? ex(d.init) : null; const t = d.t.inf ? { n: r ? r.t : '?', d: 0 } : d.t; const j = decl(d.n, t); const sc = scopes[scopes.length - 1][d.n]; if (d.t.args && d.t.args.length) sc.g = typeName(d.t.args[d.t.args.length - 1]); return `let ${j}${r ? ' = ' + toT(r, typeName(t)) : ''};`; }).join(' ');
        case 'expr': return L(s) + ' ' + X(s.e) + ';';
        case 'exprs': return s.es.map(X).join(', ') + ';';
        case 'arrowx': return L(s) + ' ' + X(s.e) + ';';
        case 'if': { const cc = X(s.c); return `${L(s)} if (${cc}) { ${sc(s.a)} }${s.b ? ` else { ${sc(s.b)} }` : ''}`; }
        case 'while': { const q = '$q' + uid++; const cc = X(s.c); return `{ let ${q} = -1; ${lab(s)}while ((${L(s).slice(0, -1)}, ${q} === $.now ? yield* $.spin() : 0, ${q} = $.now, ${cc})) { ${sc(s.s)} } }`; }
        case 'do': { const q = '$q' + uid++; const b = sc(s.s), cc = X(s.c); return `{ let ${q} = $.now; ${lab(s)}do { ${b} } while ((${L(s).slice(0, -1)}, ${q} === $.now ? yield* $.spin() : 0, ${q} = $.now, ${cc})); }`; }
        case 'for': { push(); const i = s.init ? st(s.init) : ''; const forever = !s.c || (!s.up.length); const q = '$q' + uid++; let cc = s.c ? X(s.c) : 'true'; if (forever) cc = `(${q} === $.now ? yield* $.spin() : 0, ${q} = $.now, ${cc})`; const up = s.up.map(X).join(', '); const b = sc(s.s); pop(); return `{ let ${q} = -1; ${i} ${lab(s)}for (; ${cc}; ${up}) { $.guard(); ${b} } }`; }
        case 'each': { const it = X(s.it); push(); const v = decl(s.n, s.t); const b = sc(s.s); pop(); return `${L(s)} ${lab(s)}for (let ${v} of S.$iter(${it})) { ${b} }`; }
        case 'label': s.s.lab = s.n; return ['while', 'do', 'for', 'each'].includes(s.s.k) ? st(s.s) : `${s.n}$l: { ${st(s.s)} }`;
        case 'ret': return `${L(s)} return${s.e ? ' ' + toT(ex(s.e), curRet) : ''};`;
        case 'yield': return `${L(s)} return ${X(s.e)};`;
        case 'break': return s.l ? `break ${s.l}$l;` : 'break;';
        case 'continue': return s.l ? `continue ${s.l}$l;` : 'continue;';
        case 'throw': return `${L(s)} throw S.$throw(${X(s.e)});`;
        case 'switch': return `${L(s)} ${switchS(s.sw, false)}`;
        case 'lclass': { const k = s.c; k.outer = c; k.cu = c.cu; reg(k, c, c.cu, c.key + '$' + k.name); k.closure = true; k.outerDepth = depth; (c.locals ||= {})[k.name] = k; const sv = scopes.slice(); k.capt = n => { for (let i = sv.length - 1; i >= 0; i--) if (Object.hasOwn(sv[i], n)) return sv[i][n]; return null; }; return `R["${k.id}"] = ${genClass(k, depth + 1)};`; }
        case 'try': {
          push(); const rs = s.res.map(st).join(' '), names = s.res.flatMap(r => r.ds.map(d => jsn(d.n))); let b = `${rs} ${blockBody(s.b)}`; if (names.length) b = `${rs} try { ${blockBody(s.b)} } finally { ${names.map(n => `if (${n}) yield* S.$i(${n}, "close", []);`).join(' ')} }`; pop();
          let o = `try { ${b} }`;
          if (s.cs.length) { o += ' catch ($e) { $e = S.$catch($e); '; s.cs.forEach((k, i) => { push(); const v = decl(k.n, k.ts[0]); const cond = k.ts.map(t => { const r = resolveT(t.n, c, true); return `S.$isx($e, "${t.n.split('.').pop()}", ${r && r.u ? tref(r) : 'null'})`; }).join(' || '); o += `${i ? ' else ' : ''}if (${cond}) { let ${v} = $e; ${blockBody(k.b)} }`; pop(); }); o += ' else throw $e; }'; }
          return o + (s.f ? ` finally { if (!$.dead) { ${blockBody(s.f)} } }` : '');
        }
      }
      err('The simulator does not understand this statement', s);
    }
    const lab = s => s.lab ? s.lab + '$l: ' : '';
    const sc = s => { push(); const r = st(s); pop(); return r; };
    function switchS(e, asX) {
      const r = ex(e.e); push(); let o = `switch (S.$sw(${r.c})) { `;
      const isEnumNames = e.cs.some(k => k.ls.some(l => l.k === 'name'));
      for (const k of e.cs) {
        for (const l of k.ls) { let v; if (l.k === 'name') { const en = userT(r.t); if (en && en.kind === 'enum') { if (!en.fmap[l.n] || !en.fmap[l.n].en) err(`${en.name} has no value ${l.n}`, k); v = JSON.stringify(l.n); } else { const q = nameX(l.n); v = q && (isNum(r.t) || r.t === 'String' || r.t === 'char') ? q.c : JSON.stringify(l.n); } } else if (l.k === 'null') v = 'null'; else v = `S.$sw(${X(l)})`; o += `case ${v}: `; }
        if (k.def) o += 'default: ';
        if (k.arrow) { const b = k.b[0]; if (b.k === 'arrowx') o += asX ? `{ ${L(b)} return ${X(b.e)}; }` : `{ ${st(b)} break; }`; else o += `{ ${st(b)} ${asX ? '' : 'break;'} }`; } else o += k.b.map(st).join('\n');
        o += '\n';
      }
      pop(); return o + ' }';
    }

    /* members */
    let curRet = '?';
    function method(ps, body, st_, pre = '', ret = '?') { scopes = [{}]; hoist = []; ctxStatic = st_; curRet = ret; const names = ps.map(p => { const j = decl(p.n, p.t); if (p.t.args && p.t.args.length) scopes[0][p.n].g = typeName(p.t.args[p.t.args.length - 1]); return j; }); const b = body ? blockBody(body) : ''; return `function* (${names.join(', ')}) { const ${me} = this; ${hoist.length ? `let ${[...new Set(hoist)].join(', ')};` : ''} ${pre} ${b} }`; }
    const ov = m => `{ n: ${m.ps.length}, va: ${!!m.ps.some(p => p.va)}, ts: ${JSON.stringify(m.ps.map(p => typeName(p.t)))}, f: `;
    let o = `S.$class({ id: "${c.id}", name: ${JSON.stringify(c.name || (c.sup ? c.sup.n : 'anonymous'))}, kind: "${c.kind}", abs: ${c.mods.has('abstract')}, `;
    const s = superOf(c); if (c.sup && !s) { const r = resolveT(c.sup.n, c.outer || c, true, c); if (!r && !c.anon) { const im = c.cu.imports.find(i => i.path[i.path.length - 1] === c.sup.n); if (!im || im.path.includes('teamcode')) err(`${c.name} extends ${c.sup.n}, but ${c.sup.n}.java is not in the simulator. Add that file too.`, c); } o += `sup: () => ${r ? tref(r) : 'null'}, `; } else if (s) o += `sup: () => K("${s.id}"), `;
    o += `ifs: () => [${c.ifs.map(i => resolveT(i.n, c.outer || c, true)).filter(r => r && r.u && r.u !== c).map(tref).join(', ')}], `;
    const saveScopes = scopes;
    o += 'methods: { ' + Object.entries(c.mmap).map(([n, ms]) => { const live = ms.filter(m => m.body); return live.length ? `${n}: [${live.map(m => ov(m) + method(m.ps, m.body, m.st, '', typeName(m.t)) + `, st: ${m.st} }`).join(', ')}]` : ''; }).filter(Boolean).join(',\n') + ' },\n';
    o += 'ctors: [' + c.ctors.map(k => { const f = k.body.b[0]; let pre = '', b = k.body; const first = f && f.k === 'expr' && (f.e.k === 'thiscall' || f.e.k === 'supercall') ? f.e : null; scopes = [{}]; hoist = []; k.ps.forEach(p => decl(p.n, p.t)); if (first) { b = { ...b, b: b.b.slice(1) }; const as = argl(first.args); pre = first.k === 'thiscall' ? `yield* S.$ctor(${me}, K0, [${as}]);` : `yield* S.$sctor(${me}, K0, [${as}]); yield* K0.$fields.call(${me});`; } else pre = `yield* S.$sctor(${me}, K0, []); yield* K0.$fields.call(${me});`; const h = hoist; const src = method(k.ps, b, false, pre).replace(/^/, ''); return ov(k) + (h.length ? src.replace(`const ${me} = this;`, `const ${me} = this; let ${[...new Set(h)].join(', ')};`) : src) + ' }'; }).join(', ') + '],\n';
    const finit = (stat) => { scopes = [{}]; hoist = []; ctxStatic = stat; let b = ''; const items = [...c.fields.filter(f => !!f.st === stat).map(f => ({ line: f.line, f })), ...c.inits.filter(i => !!i.st === stat).map(i => ({ line: i.line, i }))].sort((a, b) => a.line - b.line); if (stat) c.consts.forEach((k, i) => { if (k.body) { k.body.outer = c; reg(k.body, c, c.cu, c.key + '.' + k.n); k.body.closure = true; k.body.outerDepth = depth; k.body.supc = c; } b += `$.l = ${F * 100000 + k.line}; K0.${k.n} = yield* S.$new(${k.body ? genClass(k.body, depth + 1) : 'K0'}, [${argl(k.args)}], null, "${k.n}", ${i}); K0.$vals.push(K0.${k.n});\n`; }); for (const it of items) if (it.f && !it.f.init) b += `${stat ? 'K0' : me}.${it.f.n} = ${zero(it.f.t)};\n`; for (const it of items) { if (it.f) { if (it.f.init) b += `${L(it.f)} ${stat ? 'K0' : me}.${it.f.n} = ${toT(ex(it.f.init), typeName(it.f.t))};\n`; } else b += `{ ${blockBody(it.i.body)} }\n`; } return `function* () { const ${me} = this; ${hoist.length ? `let ${[...new Set(hoist)].join(', ')};` : ''} ${b} }`; };
    o += `fields: ${finit(false)},\nstatics: ${finit(true)} })`;
    scopes = saveScopes;
    return `((() => { const K0 = ${o}; return K0; })())`;
  }
  const code = Object.values(classes).filter(c => !c.anon).map(c => `R["${c.id}"] = ${genClass(c, 0)};`).join('\n');
  const opmodes = [];
  for (const c of Object.values(classes)) { if (c.anon || !c.top) continue; const a = c.an.find(x => x.name === 'Autonomous') || c.an.find(x => x.name === 'TeleOp'); if (a) opmodes.push({ id: c.id, cls: c.name, name: a.args.name || c.name, auto: a.name === 'Autonomous', off: c.an.some(x => x.name === 'Disabled'), file: c.file, line: c.line }); }
  return { code, opmodes, warns, tree: cus };
}
if (typeof module !== 'undefined') module.exports = { parseJava, compileJava, JavaError };
