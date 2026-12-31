# Captures

Commands for shots of a styled screen. Each was run on this Mac on 2026-12-31 unless it says otherwise. Write every capture to the scratchpad; only a thumbnail is committed.

`C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`

## The page

The docs server serves `docs/` at its root, so a styled screen is at `/DESIGN/styled-screens/<screen>.html`, and a state at `#<state>`. The server usually runs already on 8765 (`/serve`). To start one of your own, use a free port and stop it by that port only:

```
DOCS_PORT=8769 ./scripts/serve-docs.sh
kill $(lsof -ti tcp:8769 -sTCP:LISTEN)
```

Never stop a docs server by name: the Principal's own runs on 8765.

## Desktop shot and thumbnail

```
"$C" --headless=new --hide-scrollbars --force-device-scale-factor=1 --blink-settings=preferredColorScheme=1 --window-size=1280,800 --screenshot=<scratch>/<screen>.png http://localhost:8765/DESIGN/styled-screens/<screen>.html
sips -Z 640 <scratch>/<screen>.png --out docs/DESIGN/styled-screens/thumbs/<screen>.png
```

The thumbnail is 640 by 400 and feeds the gallery in `docs/DESIGN/index.html`. Regenerate it when the screen changes visibly.

## Dark

Add `?dark` to the address. A screen whose script does not read it gives the light page again: `cmp` the two files. For such a screen, copy it to a sibling file with `class="dark"` on `<html>`, capture, and delete the copy.

## Phone width (390) — from the designer's notes, not run on 2026-12-31

Headless Chrome does not lay out narrower than about 500 px. Put the page in a 390 px iframe centred in a 640 px window, then crop the centre: `sips -c <height> 390 <file>`. The docs server refuses to be framed, so the wrapper and the page are both opened as files: write the wrapper to the scratchpad, point it at `file://<checkout>/docs/DESIGN/styled-screens/<screen>.html#<state>`, and add `--allow-file-access-from-files --virtual-time-budget=5000`. Never put a wrapper under `docs/`.

## Tall pages — from the designer's notes, not run on 2026-12-31

A headless capture of a page taller than about 2,600 px can come out blank. Scroll inside an iframe and capture in parts.

## Console

```
"$C" --headless=new --enable-logging=stderr --v=0 --dump-dom <url> 2>&1 >/dev/null | grep CONSOLE
```

A styled screen renders with no console error. Lines about a password field in a dialog are advisories.
