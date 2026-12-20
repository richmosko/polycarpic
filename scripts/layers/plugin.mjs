import path from 'node:path';
import { callArguments, stripComments } from './sql-text.mjs';

// Custom rules the boundaries plugin cannot express (ARCH §2.1, SECURITY A-39, A-40).
// All of them are enabled from generate.mjs; none is configured by hand.

const staticValue = (node) => {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
};

// gitignore-style: later entries win, a leading ! re-allows, a trailing * is a prefix, an inner * is one segment.
const toRegex = (p) =>
  new RegExp(
    '^' +
      p
        .replace(/[.+?^${}()|[\]\\]/g, (c) => '\\' + c)
        .replace(/\*$/, '\u0000')
        .replace(/\*/g, '[^/]*')
        .replace(/\u0000/, '.*') +
      '$',
  );
const matches = (spec, list) => {
  let hit = false;
  for (const entry of list) {
    const neg = entry.startsWith('!');
    if (toRegex(neg ? entry.slice(1) : entry).test(spec)) hit = !neg;
  }
  return hit;
};

const namedImportsOnly = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { specifiers: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }],
  },
  create(context) {
    const list = context.options[0]?.specifiers ?? [];
    return {
      ImportDeclaration(node) {
        const spec = node.source.value;
        if (!matches(spec, list)) return;
        for (const s of node.specifiers) {
          if (s.type === 'ImportDefaultSpecifier' || s.type === 'ImportNamespaceSpecifier') {
            context.report({ node: s, message: `'${spec}' allows named imports only here; a default or namespace import reaches members the lint cannot see.` });
          }
        }
      },
      ImportExpression(node) {
        const spec = staticValue(node.source);
        if (spec !== null && matches(spec, list)) {
          context.report({ node, message: `import('${spec}') yields a namespace; '${spec}' allows named imports only here.` });
        }
      },
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
          const spec = staticValue(node.arguments[0]);
          if (spec !== null && matches(spec, list)) {
            context.report({ node, message: `require('${spec}') yields a namespace; '${spec}' allows named imports only here.` });
          }
        }
      },
    };
  },
};

// Specifiers that must not appear in any import form. The static forms are covered by
// no-restricted-imports (which ignores import() and require()); this rule closes those two.
const noBannedSpecifier = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { specifiers: { type: 'array', items: { type: 'string' } }, message: { type: 'string' } }, additionalProperties: false }],
  },
  create(context) {
    const { specifiers = [], message = 'This specifier is not allowed in this package.' } = context.options[0] ?? {};
    const check = (node, spec) => {
      if (spec !== null && matches(spec, specifiers)) context.report({ node, message: `'${spec}': ${message}` });
    };
    return {
      ImportExpression: (node) => check(node, staticValue(node.source)),
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') check(node, staticValue(node.arguments[0]));
      },
    };
  },
};

const noComputedImport = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    // Every non-static specifier is reported, relative or not (no-relative-cross-package also reports the relative ones).
    return {
      ImportExpression(node) {
        if (staticValue(node.source) !== null) return;
        context.report({ node, message: 'import() with a computed specifier hides a cross-package edge from the layer lint.' });
      },
      CallExpression(node) {
        if (node.callee.type !== 'Identifier' || node.callee.name !== 'require' || !node.arguments[0]) return;
        if (staticValue(node.arguments[0]) !== null) return;
        context.report({ node, message: 'require() with a computed specifier hides a cross-package edge from the layer lint.' });
      },
    };
  },
};

// Refused (architect ruling, POLY-82 + addendum 1): SET, SET SESSION (incl. CHARACTERISTICS), RESET,
// SET LOCAL ROLE | SESSION AUTHORIZATION, and set_config() unless its third argument is the literal true.
// Other SET LOCAL, SET TRANSACTION and SET CONSTRAINTS pass (transaction-scoped).
const SLOT = '\u0000';
// POLY-131 W1: a statement start is also the text after BEGIN, THEN, ELSE, LOOP or DO (a PL/pgSQL body is one statement).
// POLY-188 F11 (seceng ruling §3): after a template slot, which may be any text (an UPDATE's table too), only session-only forms are
// read: RESET, SET plus a session keyword not followed by '=', and SET name TO. A slot then SET name = value is the stated limit.
const SESSION_SET = /(^|;|\b(?:BEGIN|THEN|ELSE|LOOP|DO)\b|\bEXECUTE\s+E?'|\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$)\s*(RESET\s+\S|SET\s+(?!LOCAL\b|TRANSACTION\b|CONSTRAINTS\b)\S|SET\s+LOCAL\s+(ROLE|SESSION\s+AUTHORIZATION)\b)|\u0000\s*(RESET\s+\S|SET\s+(?:(?:ROLE|SESSION|LOCAL\s+(?:ROLE|SESSION)|SCHEMA|NAMES|TIME\s+ZONE|SEED|XML\s+OPTION)\b(?!\s*=)|(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+")(?:\s*\.\s*(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+"))*\s+TO)\b)/i;
const SET_CONFIG = /(?<![A-Za-z0-9_$])"?set_config"?\s*\(/gi;
const UESCAPE_CALL = /U&"(?:[^"]|"")*"(?:\s*UESCAPE\s*'[^']')?\s*[(.]/i;
// POLY-131 S4 + W3: every set_config call is visited (a nested one too). It needs exactly three top-level arguments, the third the
// bare literal true, and a first argument that is not the role or session_authorization setting.
const setConfigNotLocal = (text) => {
  if (UESCAPE_CALL.test(text)) return true;
  for (const m of text.matchAll(SET_CONFIG)) {
    const args = callArguments(text, m.index + m[0].length - 1);
    if (args === null || args.length !== 3) return true;
    if (/^'\s*(role|session_authorization)\s*'$/i.test(args[0].trim())) return true;
    if (!/^(true|'true')$/i.test(args[2].trim())) return true;
  }
  return false;
};
// LX-3 (seceng ruling R6): the quote-reading setting is refused where it is set: after SET (LOCAL, SESSION, ALTER ... SET), quoted or
// not, and as the literal first argument of the settings function.
// POLY-188 F8 (seceng ruling §1, SECURITY A-39): an EXECUTE at a statement start must take one plain '…' literal and ';', as the
// migration file check's dynamic-execute does. Anchors: start of text, ';', a slot, BEGIN, THEN, ELSE, LOOP, DO, a dollar tag, and the
// three places PL/pgSQL runs a dynamic string: IN (FOR r IN EXECUTE), QUERY (RETURN QUERY EXECUTE), FOR (OPEN c FOR EXECUTE).
const EXECUTE_AT_START = /(?:^|;|\u0000|\b(?:BEGIN|THEN|ELSE|LOOP|DO|IN|QUERY|FOR)\b|\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$)\s*(?=EXECUTE\b)/gi;
const EXECUTE_PERMITTED = [
  /^EXECUTE\s+ON\b/i,
  /^EXECUTE\s+(?:FUNCTION|PROCEDURE)\s+(?:(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+")\s*\.\s*)?(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+")\s*\(/i,
  // One plain literal, '' an escape, no slot inside, then ';'.
  /^EXECUTE\s+'(?:[^'\u0000]|'')*'\s*;/i,
];
const dynamicExecute = (text) => {
  for (const m of text.matchAll(EXECUTE_AT_START)) {
    const rest = text.slice(m.index + m[0].length);
    if (!EXECUTE_PERMITTED.some((p) => p.test(rest))) return true;
  }
  return false;
};
const SCS_SET = /\bSET\s+(?:(?:LOCAL|SESSION)\s+)?"?standard_conforming_strings"?/i;
const scsViaSetConfig = (text) => {
  for (const m of text.matchAll(SET_CONFIG)) {
    const args = callArguments(text, m.index + m[0].length - 1);
    if (args !== null && /^'\s*standard_conforming_strings\s*'$/i.test(args[0].trim())) return true;
  }
  return false;
};
const sqlText = (node) =>
  node.type === 'TemplateLiteral' ? node.quasis.map((q) => q.value.cooked ?? '').join(SLOT) : staticValue(node);
// POLY-131 W2: a concatenation is folded; a part that is not a literal becomes a slot.
const foldSql = (node) =>
  node.type === 'BinaryExpression' && node.operator === '+' ? foldSql(node.left) + foldSql(node.right)
    : node.type === 'Literal' && typeof node.value === 'string' ? node.value
    : node.type === 'TemplateLiteral' ? sqlText(node)
    : SLOT;
const SQL_CALLS = new Set(['raw', 'query', 'execute', 'unsafe']);
const calleeName = (c) => (c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? c.property.name : null);
const objectName = (c) => (c.type === 'MemberExpression' && c.object.type === 'Identifier' ? c.object.name : null);

// mode 'all': every string and template literal (packages/db and packages/auth hold the connection and pool).
// mode 'sql': sql-tagged templates and the first argument of sql.raw / .query / .execute / .unsafe only,
// so UI copy such as "Set your password" does not trip it. Drivers are banned elsewhere, so nothing else sends SQL.
const noSessionSet = {
  meta: { type: 'problem', schema: [{ type: 'object', properties: { mode: { enum: ['all', 'sql'] }, dynamicExecute: { type: 'boolean' } }, additionalProperties: false }] },
  create(context) {
    const mode = context.options[0]?.mode ?? 'all';
    // POLY-188: off only for the paths in layers.json dynamicExecuteExempt; the SET checks stay on there.
    const checkExecute = context.options[0]?.dynamicExecute ?? true;
    const test = (node, text) => {
      // Comments are stripped first (quote-aware, sql-text.mjs) so a leading "-- note" or "/* c */" cannot hide the statement and a
      // marker inside a string cannot hide the rest. No /m flag: a line that merely starts with SET inside UPDATE ... SET must not match.
      if (text === null) return;
      text = stripComments(text);
      if (SCS_SET.test(text) || scsViaSetConfig(text)) {
        // Refused only where it is set (seceng ruling R6): prose that merely names the setting passes.
        context.report({ node, message: 'Session-level SET is refused (ARCH §3.3, SECURITY A-39): standard_conforming_strings must not be changed, it changes how this lint reads quotes.' });
      } else if (SESSION_SET.test(text) || setConfigNotLocal(text)) {
        context.report({ node, message: 'Session-level SET is refused (ARCH §3.3, SECURITY A-39); use SET LOCAL inside the transaction.' });
      }
      // Reported in addition to the SET checks, never in their else branch.
      if (checkExecute && dynamicExecute(text)) {
        context.report({ node, message: "Dynamic EXECUTE is refused (SECURITY A-39): an EXECUTE must take one plain '…' literal followed by ;, so this lint can read the statement." });
      }
    };
    if (mode === 'all') {
      return {
        Literal: (node) => typeof node.value === 'string' && test(node, node.value),
        TemplateLiteral: (node) => test(node, sqlText(node)),
        // POLY-188 F3: the outermost '+' is folded too; each part is still read alone above, since a slot can hide text from the fold.
        BinaryExpression(node) {
          if (node.operator !== '+' || (node.parent.type === 'BinaryExpression' && node.parent.operator === '+')) return;
          test(node, foldSql(node));
        },
      };
    }
    return {
      TaggedTemplateExpression(node) {
        if (calleeName(node.tag) === 'sql' || objectName(node.tag) === 'sql') test(node, sqlText(node.quasi));
      },
      CallExpression(node) {
        const name = calleeName(node.callee);
        if (!SQL_CALLS.has(name) || !node.arguments[0]) return;
        const a = node.arguments[0];
        if (a.type === 'Literal' || a.type === 'TemplateLiteral' || a.type === 'BinaryExpression') test(a, foldSql(a));
      },
    };
  },
};

// ---- POLY-108 U5 (POLY-189): journal SQL stays in packages/ledger ----------------------------------------------------------
// The journal tables are written in an order the ledger package owns (counter, entry, lines). Text that names one of them as an identifier,
// bare, public.-qualified or double-quoted, is refused in every non-test source file outside the allow list. Comments are stripped first
// (sql-text.mjs); a concatenation is folded, a part that is not a literal becomes a slot. Test files are out of scope.
const journalSql = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { root: { type: 'string' }, tables: { type: 'array', items: { type: 'string' } }, allow: { type: 'array', items: { type: 'string' } } }, required: ['root', 'tables', 'allow'], additionalProperties: false }],
  },
  create(context) {
    const { root, tables, allow } = context.options[0];
    const rel = relOf(context, root);
    if (rel.startsWith('..') || TEST_FILE.test(rel) || allow.some((a) => rel === a || (a.endsWith('/') && rel.startsWith(a)))) return {};
    const named = new RegExp(`(?<![A-Za-z0-9_$\\u0080-\\uffff])"?(?:${tables.join('|')})"?(?![A-Za-z0-9_$\\u0080-\\uffff])`);
    const test = (node, text) => {
      if (text === null) return;
      if (named.test(stripComments(text))) {
        context.report({ node, message: `Journal SQL belongs in packages/ledger: this text names a journal table (${tables.join(', ')}). Post and read through @poly/ledger (POLY-108 U5).` });
      }
    };
    return {
      Literal: (node) => typeof node.value === 'string' && test(node, node.value),
      TemplateLiteral: (node) => test(node, sqlText(node)),
      BinaryExpression(node) {
        if (node.operator === '+' && node.parent.type !== 'BinaryExpression') test(node, foldSql(node));
      },
    };
  },
};

const BANNED_MEMBERS = new Set(['encrypt', 'decrypt', 'wrapKey', 'unwrapKey']);
const ALLOWED_MEMBERS = new Set(['digest', 'sign', 'verify']);

const isGlobalCrypto = (n) =>
  (n.type === 'Identifier' && n.name === 'crypto') ||
  (n.type === 'MemberExpression' && !n.computed && n.property.name === 'crypto' &&
    n.object.type === 'Identifier' && ['globalThis', 'self', 'window', 'global'].includes(n.object.name));

const noWebcryptoMembers = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    return {
      MemberExpression(node) {
        const isSubtle = !node.computed ? node.property.name === 'subtle' : staticValue(node.property) === 'subtle';
        if (!isSubtle || !isGlobalCrypto(node.object)) return;
        const p = node.parent;
        let member = null;
        if (p.type === 'MemberExpression' && p.object === node) {
          member = !p.computed ? p.property.name : staticValue(p.property);
        }
        if (member !== null && ALLOWED_MEMBERS.has(member)) return;
        const what = member !== null && BANNED_MEMBERS.has(member) ? `crypto.subtle.${member}` : 'crypto.subtle used other than for digest, sign or verify';
        context.report({ node, message: `${what} is refused outside packages/secrets (SECURITY A-39).` });
      },
    };
  },
};

// ---- POLY-140: relative path imports ---------------------------------------------------------------------------------
// Path arithmetic over the layer map: no resolver, no filesystem, so a target that does not exist yet is still refused.
// A path import skips a package's `exports` and the subpath allow-list; the only legal cross-package edge is `@poly/<name>`.
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const isPathSpec = (s) => /^(\.\.?\/|\/|file:)/.test(s) || s === '.' || s === '..';
const segMatch = (pat, seg) =>
  pat.includes('*') ? new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '[^/]*') + '$').test(seg) : pat === seg;
// Does a (possibly glob) target cover or sit inside the directory `dir`?
const reaches = (targetSegs, dir) => {
  const d = dir.split('/');
  for (let i = 0; i < Math.min(targetSegs.length, d.length); i++) {
    if (targetSegs[i] === '**') return true;
    if (!segMatch(targetSegs[i], d[i])) return false;
  }
  return true;
};
// Static prefix of a computed specifier: a template with expressions or a `+` chain.
const computedPrefix = (n) => {
  if (n.type === 'TemplateLiteral' && n.expressions.length > 0) return n.quasis[0].value.cooked ?? '';
  if (n.type === 'BinaryExpression' && n.operator === '+') {
    let l = n.left;
    while (l.type === 'BinaryExpression' && l.operator === '+') l = l.left;
    return staticValue(l);
  }
  return null;
};

// Condition 4, one separable branch: a non-test file under <dir>/src never leaves its package by path.
const srcStaysInPackage = ({ isSrc, isTest, inside }) => isSrc && !isTest && !inside;

const noRelativeCrossPackage = {
  meta: {
    type: 'problem',
    schema: [{
      type: 'object',
      properties: { root: { type: 'string' }, dir: { type: 'string' }, packages: { type: 'object', additionalProperties: { type: 'string' } }, outsideRoots: { type: 'array', items: { type: 'string' } } },
      required: ['root', 'dir', 'packages'],
      additionalProperties: false,
    }],
  },
  create(context) {
    const { root, dir, packages, outsideRoots = [] } = context.options[0];
    const rel = path.relative(root, context.filename).split(path.sep).join('/');
    if (rel.startsWith('..')) return {};
    const fileDir = path.posix.dirname(rel);
    const isSrc = rel.startsWith(`${dir}/src/`);
    const isTest = TEST_FILE.test(rel);
    const others = Object.entries(packages).filter(([, d]) => d !== dir);
    const within = (t, d) => t === d || t.startsWith(d + '/');
    const refuse = (node, why) => context.report({ node, message: `Relative import refused: ${why}. Import another package by its @poly name (ARCH §2.1).` });

    const checkSpec = (node, raw, computed) => {
      const spec = raw.split(/[?#]/)[0];
      if (!isPathSpec(spec)) return;
      if (computed) return refuse(node, 'a computed relative specifier hides its target');
      if (spec.startsWith('/') || spec.startsWith('file:')) return refuse(node, 'an absolute path specifier');
      const t = path.posix.normalize(path.posix.join(fileDir, spec)).replace(/\/$/, '');
      const segs = t.split('/');
      if (segs.includes('node_modules')) return refuse(node, 'the path reaches into node_modules');
      for (const [n, d] of others) {
        if (reaches(segs, d)) return refuse(node, `the path reaches into package '${n}' (${d})`);
      }
      const inside = within(t, dir);
      if (srcStaysInPackage({ isSrc, isTest, inside })) return refuse(node, `the path leaves this package (${dir})`);
      if (!inside && !outsideRoots.some((r) => within(t, r))) return refuse(node, `the path leaves this package (${dir})`);
      if (isSrc && !isTest && (TEST_FILE.test(t) || within(t, `${dir}/tests`))) return refuse(node, 'non-test source imports test code');
    };
    const check = (node, arg) => {
      if (!arg) return;
      const s = staticValue(arg);
      if (s !== null) return checkSpec(node, s, false);
      const p = computedPrefix(arg);
      if (p !== null && isPathSpec(p.split(/[?#]/)[0])) checkSpec(node, p, true);
    };
    return specVisitors(context, check);
  },
};

// Every form that names a module: static and dynamic imports, re-exports, require, import type, import =, import.meta.glob,
// new URL(.., import.meta.url) and triple-slash path references. check(node, argNode).
function specVisitors(context, check) {
  const checkSpec = (node, spec) => check(node, { type: 'Literal', value: spec });
    const isImportMeta = (n, prop) =>
      n?.type === 'MemberExpression' && !n.computed && n.object.type === 'MetaProperty' && n.object.meta.name === 'import' && n.property.name === prop;

  return {
      ImportDeclaration: (node) => check(node, node.source),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source),
      ExportAllDeclaration: (node) => check(node, node.source),
      ImportExpression: (node) => check(node, node.source),
      TSImportEqualsDeclaration(node) {
        if (node.moduleReference.type === 'TSExternalModuleReference') check(node, node.moduleReference.expression);
      },
      TSImportType(node) {
        const a = node.argument ?? node.source;
        check(node, a?.type === 'TSLiteralType' ? a.literal : a);
      },
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') return check(node, node.arguments[0]);
        if (isImportMeta(node.callee, 'glob') || isImportMeta(node.callee, 'globEager')) {
          const a = node.arguments[0];
          const list = a?.type === 'ArrayExpression' ? a.elements : [a];
          for (const e of list) {
            if (!e) continue;
            const s = staticValue(e);
            if (s !== null) checkSpec(e, s.replace(/^!/, ''));
            else check(e, e);
          }
        }
      },
      NewExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'URL' && isImportMeta(node.arguments[1], 'url')) check(node, node.arguments[0]);
      },
      Program() {
        for (const c of context.sourceCode.getAllComments()) {
          const m = c.type === 'Line' && c.value.match(/^\/\s*<reference\s+path\s*=\s*["']([^"']+)["']/);
          if (m) checkSpec(c, m[1]);
        }
      },
    };
}

// POLY-140 condition 15(a), (c): nothing mints a require function or reaches a builtin through a computed key.
const FACTORY = new Set(['createRequire', 'getBuiltinModule']);
const GLOBAL_OBJECTS = new Set(['process', 'globalThis', 'global']);
const noRequireFactory = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const report = (node, what) => context.report({ node, message: `${what}: a require factory hides an import from the layer lint (POLY-140).` });
    return {
      Identifier: (node) => FACTORY.has(node.name) && report(node, `'${node.name}' is refused`),
      Literal: (node) => typeof node.value === 'string' && FACTORY.has(node.value) && report(node, `'${node.value}' is refused`),
      TemplateLiteral(node) {
        const v = staticValue(node);
        if (v !== null && FACTORY.has(v)) report(node, `'${v}' is refused`);
      },
      MemberExpression(node) {
        let o = node.object;
        while (['TSAsExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSSatisfiesExpression'].includes(o.type)) o = o.expression;
        if (!node.computed || o.type !== 'Identifier' || !GLOBAL_OBJECTS.has(o.name)) return;
        if (node.property.type === 'Literal' || staticValue(node.property) !== null) return;
        report(node, `computed member access on '${o.name}'`);
      },
    };
  },
};


// ---- POLY-87: confinement (ruling R5) ------------------------------------------------------------------------------
// A confined module is imported by named files only; a reserved literal appears in one file only; a confined member is
// used as a property name in named files only. All three are driven by layers.json and sit under poly/*, so no inline
// directive silences them (noInlineConfig). Path arithmetic only, as in no-relative-cross-package.
const stem = (p) => p.replace(/\.[cm]?[jt]sx?$/, '');
const relOf = (context, root) => path.relative(root, context.filename).split(path.sep).join('/');

const confinedModule = {
  meta: {
    type: 'problem',
    schema: [{
      type: 'object',
      properties: { root: { type: 'string' }, confined: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } }, packages: { type: 'object', additionalProperties: { type: 'string' } } },
      required: ['root', 'confined', 'packages'],
      additionalProperties: false,
    }],
  },
  create(context) {
    const { root, confined, packages } = context.options[0];
    const rel = relOf(context, root);
    if (rel.startsWith('..')) return {};
    const fileDir = path.posix.dirname(rel);
    const targets = new Map(Object.entries(confined).map(([f, who]) => [stem(f), who]));
    const byName = Object.fromEntries(Object.entries(packages).map(([n, d]) => [`@poly/${n}`, d]));
    const resolve = (spec) => {
      if (isPathSpec(spec)) return path.posix.normalize(path.posix.join(fileDir, spec));
      const m = spec.match(/^(@poly\/[^/]+)\/(.+)$/);
      return m && byName[m[1]] ? `${byName[m[1]]}/src/${m[2]}` : null;
    };
    return specVisitors(context, (node, arg) => {
      if (!arg) return;
      const raw = staticValue(arg);
      if (raw === null) return;
      const t = resolve(raw.split(/[?#]/)[0]);
      if (t === null) return;
      const who = targets.get(stem(t));
      if (who && !who.includes(rel)) context.report({ node, message: `'${raw}' is a confined module: only ${who.join(', ')} may import it (POLY-87 R5; SECURITY C-84).` });
    });
  },
};

const textOf = (node) => (node.type === 'TemplateLiteral' ? node.quasis.map((q) => q.value.cooked ?? '').join('\u0000') : staticValue(node));
const reservedLiteral = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { root: { type: 'string' }, reserved: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } } }, required: ['root', 'reserved'], additionalProperties: false }],
  },
  create(context) {
    const { root, reserved } = context.options[0];
    const rel = relOf(context, root);
    if (rel.startsWith('..')) return {};
    const test = (node, text) => {
      if (text === null) return;
      for (const [name, files] of Object.entries(reserved)) {
        if (text.includes(name) && !files.includes(rel)) context.report({ node, message: `'${name}' is a reserved definer name: it may appear in ${files.join(', ')} only (POLY-87 R5).` });
      }
    };
    return {
      Literal: (node) => typeof node.value === 'string' && test(node, node.value),
      TemplateLiteral: (node) => test(node, textOf(node)),
    };
  },
};

const confinedMember = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { root: { type: 'string' }, members: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } } }, required: ['root', 'members'], additionalProperties: false }],
  },
  create(context) {
    const { root, members } = context.options[0];
    const rel = relOf(context, root);
    if (rel.startsWith('..')) return {};
    const report = (node, name) => {
      if (!members[name].includes(rel)) context.report({ node, message: `'${name}' may be used as a property only in ${members[name].join(', ')} (POLY-87 R5).` });
    };
    const named = (key, computed) => {
      const n = !computed && key.type === 'Identifier' ? key.name : staticValue(key);
      return n !== null && Object.hasOwn(members, n) ? n : null;
    };
    return {
      MemberExpression(node) {
        const n = named(node.property, node.computed);
        if (n) report(node.property, n);
      },
      ObjectPattern(node) {
        for (const p of node.properties) {
          if (p.type !== 'Property') continue;
          const n = named(p.key, p.computed);
          if (n) report(p.key, n);
        }
      },
    };
  },
};

// ---- POLY-131: HTML-injection sinks (SECURITY C-41, H-1 to H-7) ---------------------------------------------------------
// Refused in every product source file and every .svelte file; inline config is inert there (generate.mjs), so no disable comment lifts it.
// A sink NAME as a string anywhere, an object key, an assignment target, a call, `document.write` through any path, and an alias of
// `document`. A key built at run time, or a sink reached through a library, cannot be seen (H-8): C-07 stands in.
const SINK_NAMES = new Set(['innerHTML', 'outerHTML', 'srcdoc', 'insertAdjacentHTML', 'setHTMLUnsafe', 'createContextualFragment']);
const WRITE_ONLY_NAMES = new Set(['innerHTML', 'outerHTML', 'srcdoc']);
// a string made only of literals joined by + or .concat(); null when any part is not static
const fold = (node) => {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked ?? null;
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const l = fold(node.left);
    const r = l === null ? null : fold(node.right);
    return r === null ? null : l + r;
  }
  if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed && node.callee.property.name === 'concat') {
    let s = fold(node.callee.object);
    for (const a of node.arguments) s = s === null ? null : ((v) => (v === null ? null : s + v))(fold(a));
    return s;
  }
  return null;
};
const memberName = (m) => (m.computed ? fold(m.property) : m.property.type === 'Identifier' ? m.property.name : null);
const DOCUMENT_NAMES = new Set(['document', 'ownerDocument', 'contentDocument']);
// the document itself, a path ending in one of its names, or the result of document.open() (F4)
const isDocument = (n) =>
  n.type === 'Identifier' ? n.name === 'document'
    : n.type === 'MemberExpression' ? DOCUMENT_NAMES.has(memberName(n))
    : n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && memberName(n.callee) === 'open' && isDocument(n.callee.object);
const DESTRUCTURED = new Set([...SINK_NAMES, 'document', 'ownerDocument', 'contentDocument', 'write', 'writeln']);

const noHtmlSink = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const report = (node, what) => context.report({ node, message: `${what} writes or parses unsanitised HTML (SECURITY C-41); build the node with the DOM, or sanitise first.` });
    const check = (node, value) => {
      if (value !== null && SINK_NAMES.has(value)) report(node, `The name ${value}`);
    };
    return {
      Literal: (node) => typeof node.value === 'string' && check(node, node.value),
      TemplateLiteral: (node) => node.expressions.length === 0 && check(node, node.quasis[0].value.cooked ?? null),
      BinaryExpression(node) {
        if (node.operator === '+' && node.parent.type !== 'BinaryExpression') check(node, fold(node));
      },
      CallExpression(node) {
        const c = node.callee;
        if (c.type !== 'MemberExpression') return;
        if (c.property.name === 'concat' && !c.computed) check(node, fold(node));
        const n = memberName(c);
        if ((n === 'write' || n === 'writeln') && isDocument(c.object)) report(node, `document.${n}`);
      },
      MemberExpression(node) {
        const n = memberName(node);
        if (n === null) return;
        const p = node.parent;
        const assigned = p.type === 'AssignmentExpression' && p.left === node;
        if (SINK_NAMES.has(n) && (!WRITE_ONLY_NAMES.has(n) || assigned) && !node.computed) report(node, `The property ${n}`);
      },
      Property(node) {
        // F4: an object pattern may not pull out the document, write, writeln or a sink name
        if (node.parent.type === 'ObjectPattern' && !node.computed && node.key.type === 'Identifier' && DESTRUCTURED.has(node.key.name)) report(node.key, `Destructuring ${node.key.name}`);
        if (node.parent.type !== 'ObjectExpression' || node.computed) return;
        if (node.key.type === 'Identifier' && SINK_NAMES.has(node.key.name)) report(node.key, `The key ${node.key.name}`);
      },
      VariableDeclarator(node) {
        if (node.init && isDocument(node.init)) report(node, 'An alias of document');
      },
      AssignmentExpression(node) {
        if (isDocument(node.right)) report(node, 'An alias of document');
      },
    };
  },
};

export default {
  rules: {
    'no-html-sink': noHtmlSink,
    'confined-module': confinedModule,
    'reserved-literal': reservedLiteral,
    'confined-member': confinedMember,
    'no-relative-cross-package': noRelativeCrossPackage,
    'no-require-factory': noRequireFactory,
    'named-imports-only': namedImportsOnly,
    'no-banned-specifier': noBannedSpecifier,
    'no-computed-import': noComputedImport,
    'no-session-set': noSessionSet,
    'journal-sql-in-ledger': journalSql,
    'no-webcrypto-members': noWebcryptoMembers,
  },
};
