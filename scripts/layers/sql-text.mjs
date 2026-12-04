// The SQL lexer behind poly/no-session-set (POLY-131, SECURITY LX-1 to LX-9). A second copy lives in
// packages/db/src/migrations-check.ts; tests/layers/sql-lexer.test.ts feeds both from one case table and demands the same text.
// Safety property: it removes only text Postgres treats as a comment, never text Postgres executes. Where it is unsure it keeps text.
//
// Each comment becomes exactly one space (a line comment keeps its newline). Kept whole: '...' (a doubled quote is an escape),
// E'...' (a backslash also escapes; the E not preceded by an identifier character), "..." (a doubled quote is an escape), and a
// $tag$...$tag$ body, whose own comments are removed by this same lexer run on the body alone, so none can run past the closing tag.
// An unterminated literal or dollar body keeps the rest of the input; an unterminated block comment ends at the end of the input.
// Block comments nest. $1 is a parameter, not a dollar quote. The template slot U+0000 is an ordinary character.

const IDENT = /[A-Za-z0-9_$\u0080-\uffff]/;
const isIdent = (c) => c !== undefined && IDENT.test(c);
const TAG = /\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;
// The tag is matched in place (sticky), never in a window of the text: a tag of any length is one tag.
const matchTag = (text, i) => {
  TAG.lastIndex = i;
  return TAG.exec(text);
};

export function stripComments(sql) {
  let out = '';
  const n = sql.length;
  let i = 0;
  while (i < n) {
    const c = sql[i];
    if (c === "'" || c === '"') {
      const escapes = c === "'" && (sql[i - 1] === 'e' || sql[i - 1] === 'E') && !isIdent(sql[i - 2]);
      let j = i + 1;
      let closed = false;
      while (j < n) {
        if (escapes && sql[j] === '\\') j += 2;
        else if (sql[j] === c) {
          if (sql[j + 1] === c) j += 2;
          else {
            closed = true;
            break;
          }
        } else j++;
      }
      if (!closed) return out + sql.slice(i);
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === '-' && sql[i + 1] === '-') {
      const j = sql.slice(i).search(/[\r\n]/);
      out += ' ';
      i = j === -1 ? n : i + j;
    } else if (c === '/' && sql[i + 1] === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (sql[j] === '/' && sql[j + 1] === '*') {
          depth++;
          j += 2;
        } else if (sql[j] === '*' && sql[j + 1] === '/') {
          depth--;
          j += 2;
        } else j++;
      }
      out += ' ';
      i = j;
    } else if (c === '$' && !isIdent(sql[i - 1])) {
      const m = matchTag(sql, i);
      if (!m) {
        out += c;
        i++;
        continue;
      }
      const tag = m[0];
      const close = sql.indexOf(tag, i + tag.length);
      if (close === -1) return out + sql.slice(i);
      out += tag + stripComments(sql.slice(i + tag.length, close)) + tag;
      i = close + tag.length;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Splits the argument list of the call whose `(` is at text[open]. Quoted text, dollar bodies and nested parentheses are opaque.
 *  Returns the raw arguments, or null when the call is not closed. Expects comment-stripped text. */
export function callArguments(text, open) {
  const args = [];
  let depth = 0;
  let from = open + 1;
  const n = text.length;
  for (let i = open; i < n; ) {
    const c = text[i];
    if (c === "'" || c === '"') {
      const escapes = c === "'" && (text[i - 1] === 'e' || text[i - 1] === 'E') && !isIdent(text[i - 2]);
      let j = i + 1;
      while (j < n) {
        if (escapes && text[j] === '\\') j += 2;
        else if (text[j] === c) {
          if (text[j + 1] === c) j += 2;
          else break;
        } else j++;
      }
      if (j >= n) return null;
      i = j + 1;
    } else if (c === '$' && !isIdent(text[i - 1])) {
      const m = matchTag(text, i);
      if (!m) {
        i++;
        continue;
      }
      const close = text.indexOf(m[0], i + m[0].length);
      if (close === -1) return null;
      i = close + m[0].length;
    } else if (c === '(') {
      depth++;
      i++;
    } else if (c === ')') {
      depth--;
      if (depth === 0) {
        args.push(text.slice(from, i));
        return args;
      }
      i++;
    } else if (c === ',' && depth === 1) {
      args.push(text.slice(from, i));
      from = i + 1;
      i++;
    } else i++;
  }
  return null;
}
