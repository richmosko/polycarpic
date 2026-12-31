#!/usr/bin/env python3
"""POLY-301: redraw the account pickers of five styled screens as the tree picker (account-picker.html, CategoryPicker.svelte).

Run once from the repository root on the files as they were at 8b0a71aec. Every change is counted and asserted; a second run fails its
asserts, since nothing of the earlier markup is left. Kept as the record of what was changed, not as a tool.
"""
import re, sys
D = 'docs/DESIGN/styled-screens/'
# file: (closed fields that showed a number, open pickers)
EXPECT = {'contra-accounts': (19, 2), 'correct-imported': (23, 2), 'custodial-feeds': (7, 1), 'journal-entry': (112, 3), 'linked-entries': (22, 5)}
SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">%s</svg>'
RIGHT, DOWN, CHECK = SVG % '<path d="m9 18 6-6-6-6"/>', SVG % '<path d="m6 9 6 6 6-6"/>', SVG % '<path d="M20 6 9 17l-5-5"/>'
KEYS = 'Type to search by name or number. Arrow keys move through the list; Right opens a group, Left closes it; Enter chooses an account.'

def block(s, i):
    d = 0
    for m in re.finditer(r'<div\b|</div>', s[i:]):
        d += 1 if m.group(0) != '</div>' else -1
        if d == 0: return s[i:i + m.end()]
    raise AssertionError('unbalanced')

def one(pat, text, what):
    m = re.findall(pat, text, re.S)
    assert len(m) == 1, (what, len(m))
    return m[0]

def mark(name, q):
    """The query's first match in the name's own text, never inside a tag."""
    if not q: return name
    m = re.search(re.escape(q), re.sub(r'<[^>]*>.*', '', name), re.I)
    return name if not m else name[:m.start()] + '<mark>' + name[m.start():m.end()] + '</mark>' + name[m.end():]

def hit(li, q, n):
    active = 'is-active' in li[:60]; chosen = 'aria-selected="true"' in li[:90]
    name = one(r'<span class="combo-opt-name">(.*?)</span>(?=<span class="combo-opt-path">)', li, 'name')
    badge_in_name = re.search(r' ?(<span class="badge.*</span>)$', name, re.S)
    if badge_in_name: name = name[:badge_in_name.start()]
    path = one(r'<span class="combo-opt-path">(.*?)</span>', li, 'path')
    note = re.search(r'<span class="combo-opt-note">(.*?)</span>', li)
    tag = re.search(r'<span class="combo-opt-tag">(.*)</span></li>$', li, re.S)
    plain = re.sub(r'<[^>]*>', '', name).replace('&amp;', '&')
    out = f'<li role="treeitem" id="{n}" aria-level="1" aria-selected="{"true" if chosen else "false"}" aria-describedby="{n}-path">'
    out += f'<div class="pk-hit{" is-active" if active else ""}" title="{plain} — {re.sub("<[^>]*>", "", path)}"><span class="pk-hit-main"><span>{mark(name, q)}</span>'
    taxtag = tag.group(1) if tag and '<' not in tag.group(1) else None
    out += f'<span class="pk-hit-path" id="{n}-path">{path}' + (f'<span class="pk-hit-ptag"> · {taxtag}</span>' if taxtag else '') + '</span>'
    if note: out += f'<span class="pk-hit-note">{note.group(1)}</span>'
    out += '</span>'
    if taxtag: out += f'<span class="pk-hit-tag">{taxtag}</span>'
    elif tag: out += f'<span class="combo-opt-tag">{tag.group(1)}</span>'
    elif badge_in_name: out += f'<span class="combo-opt-tag">{badge_in_name.group(1)}</span>'
    if chosen: out += f'<span class="pk-check">{CHECK}</span>'
    return out + '</div></li>'

def top(pid, num, name, count=None, opened=False):
    lab = f'{num} {name}' + (f', {count} accounts' if count else '')
    return (f'<li role="treeitem" id="{pid}-{num}" aria-level="1" aria-expanded="{"true" if opened else "false"}" aria-label="{lab}"><div class="pk-row is-top is-head" title="{name}">'
            f'<span class="pk-ind" style="--lvl:0"></span><span class="pk-chev" aria-hidden="true"><span class="icon icon-sm">{DOWN if opened else RIGHT}</span></span><span class="pk-name">{name}</span>'
            + (f'<span class="pk-count" aria-hidden="true">{count}</span>' if count else '') + '</div></li>')

def adjust_tree(pid):
    """Adjust balance, nothing typed: the tree, Equity open on the chosen account. Counts illustrate (account-picker.html's book)."""
    leaf = (f'<li role="treeitem" id="{pid}-3200" aria-level="2" aria-selected="true" aria-label="3200 Reconciliation adjustments"><div class="pk-row is-chosen is-active" title="Reconciliation adjustments">'
            f'<span class="pk-ind" style="--lvl:1"></span><span class="pk-spacer" aria-hidden="true"></span><span class="pk-name">Reconciliation adjustments</span><span class="pk-check">{CHECK}</span></div></li>')
    return top(pid, '1000', 'Assets', 6) + top(pid, '2000', 'Liabilities', 2) + top(pid, '3000', 'Equity', opened=True) + leaf + top(pid, '4000', 'Income', 13) + top(pid, '5000', 'Expenses', 58)

def pop(old, pid):
    search = one(r'(<div class="provider-search combo-search">.*?</div>)', old, 'search')
    q = one(r'<input[^>]* value="([^"]*)"', search, 'query')
    search = search.replace('<input class="input" type="search"', f'<input class="input" type="search" aria-controls="{pid}-list" aria-describedby="{pid}-keys"', 1)
    assert f'aria-controls="{pid}-list"' in search
    ul = one(r'<ul class="combo-list" role="listbox"[^>]*>(.*?)</ul>', old, 'list')
    opts = re.findall(r'<li class="combo-opt.*?</li>', ul, re.S)
    assert ''.join(opts) == ul, 'the list holds only options'
    empty = re.findall(r'<p class="combo-empty" role="status">(.*?)</p>', old, re.S)
    foot = re.findall(r'<p class="combo-foot">(.*?)</p>', old, re.S)
    assert len(empty) <= 1 and len(foot) <= 1 and bool(opts) != bool(empty)
    rest = old[len('<div class="combo-pop" role="presentation">'):-len('</div>')].replace(one(r'(<div class="provider-search combo-search">.*?</div>)', old, 's'), '', 1)
    rest = re.sub(r'<ul class="combo-list".*?</ul>|<p class="combo-empty".*?</p>|<p class="combo-foot">.*?</p>', '', rest, flags=re.S)
    assert rest == '', ('left over', rest[:120])
    if empty: rows = f'<li class="pk-empty" role="presentation">{empty[0]}</li>'
    elif q == '': rows = adjust_tree(pid); assert len(opts) == 5 and 'Reconciliation adjustments' in opts[0]
    else: rows = ''.join(hit(li, q, f'{pid}-{i + 1}') for i, li in enumerate(opts))
    out = (f'<div class="combo-pop pk-pop" role="presentation">{search}<span class="sr-only" id="{pid}-keys">{KEYS}</span>'
           f'<ul class="pk-list{" combo-list--grouped" if q == "" and not empty else ""}" role="tree" aria-label="Categories and accounts" id="{pid}-list">{rows}</ul>')
    if foot and 'Not listed:' in foot[0]:
        out += f'<details class="pk-why"><summary>Why some accounts aren’t listed<span class="icon icon-sm">{DOWN}</span></summary><p>{foot[0]}</p></details>'
    elif foot: out += f'<p class="combo-foot">{foot[0]}</p>'
    return out + '</div>'

total = [0, 0]
for name, (want_closed, want_open) in EXPECT.items():
    s = open(D + name + '.html', encoding='utf-8').read()
    lines_before = s.count('\n')
    # 1. open pickers, last first so earlier offsets hold
    starts = [m.start() for m in re.finditer(r'<div class="combo-pop" role="presentation">', s)]
    assert len(starts) == want_open, (name, 'open pickers', len(starts))
    for k, i in reversed(list(enumerate(starts))):
        state = re.findall(r'data-in="([^"]+)"', s[:i])[-1]
        pid = 'pk-' + state
        old = block(s, i)
        b = s.rfind('<button', 0, i)
        btn = s[b:i]
        assert btn.count('<button') == 1 and btn.endswith('</button>'), (name, state)
        if 'role="combobox"' in btn:
            assert 'aria-expanded="true"' in btn, (name, state)
            new_btn = btn.replace('aria-haspopup="listbox"', f'aria-haspopup="tree" aria-controls="{pid}-list"', 1)
            assert new_btn != btn
        else:  # the row's own category cell opens it (Transactions, Change category)
            new_btn = btn.replace('aria-haspopup="listbox"', 'aria-haspopup="tree"')
        s = s[:b] + new_btn + pop(old, pid) + s[i + len(old):]
    # 2. closed fields: the name without the number
    s, n = re.subn(r'(<span class="combo-value">)<span class="combo-num mono">[^<]*</span> ?', r'\1', s)
    assert n == want_closed, (name, 'closed fields', n)
    # 3. every account field is the picker's field
    s, n2 = re.subn(r'<button class="select combo( [^"]*)?"((?: id="[^"]*")? type="button" role="combobox" aria-haspopup=")(?:listbox|tree)"', lambda m: f'<button class="select combo{m.group(1) or ""} pk-field"{m.group(2)}tree"', s)
    s, n3 = re.subn(r'(<button class="ci-cat" type="button" aria-haspopup=")listbox"', r'\1tree"', s)
    assert 'aria-haspopup="listbox"' not in s, (name, 'a field still says listbox', s.count('aria-haspopup="listbox"'))
    assert 'class="combo-pop" role' not in s and 'class="combo-opt' not in s.replace('class="combo-opt-tag', '').replace('class="combo-opt-nb', '').replace('class="combo-opt-path', '') and 'class="combo-list"' not in s and '<span class="combo-value"><span class="combo-num' not in s, (name, 'old markup left')  # combo-num stays on posted entry lines, which are not pickers
    assert s.count('\n') == lines_before
    open(D + name + '.html', 'w', encoding='utf-8').write(s)
    total[0] += want_closed; total[1] += want_open
    print(f'{name}: {want_open} open pickers redrawn, {want_closed} closed fields without the number, {n2} fields marked as the picker\'s')
print(f'total: {total[1]} open pickers, {total[0]} closed fields')
