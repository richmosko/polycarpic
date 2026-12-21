"""Image removal for releases no pointer names (POLY-268).

An image is named by the digest a release's `images.env` lists, never by tag, age or "dangling". Removal is `docker image rm <repo>@<digest>`
with no `-f`, so Docker's own refusal for an image a container uses is a second guard. A digest that a kept release also lists stays. A release
whose `images.env` cannot be read removes none of its images, and a kept release whose list cannot be read removes nothing at all.
"""
import os
import re

KEYS = ("POLY_APP_IMAGE", "POLY_POSTGRES_IMAGE", "POLY_TOOLS_IMAGE", "POLY_CADDY_IMAGE")
LINE = re.compile(r"(POLY_(?:APP|POSTGRES|TOOLS|CADDY)_IMAGE)=(ghcr\.io/richmosko/(polycarpic(?:-postgres|-tools|-caddy)?)@(sha256:[0-9a-f]{64}))")
REPO = {"POLY_APP_IMAGE": "polycarpic", "POLY_POSTGRES_IMAGE": "polycarpic-postgres", "POLY_TOOLS_IMAGE": "polycarpic-tools", "POLY_CADDY_IMAGE": "polycarpic-caddy"}
ZERO = "sha256:" + "0" * 64


def release_refs(ctx, rdir):
    """The four image refs a release's images.env lists, as {ref: digest}; None when the file is unreadable, damaged or not exactly the four keys."""
    try:
        with open(os.path.join(rdir, "images.env"), encoding="utf-8") as fh:
            text = fh.read(1 << 16)
    except (OSError, ValueError):
        return None
    got = {}
    for line in text.splitlines():
        if not line.strip():
            continue
        m = LINE.fullmatch(line)
        if not m or m.group(1) in got or m.group(4) == ZERO or REPO[m.group(1)] != m.group(3):
            return None
        got[m.group(1)] = (m.group(2), m.group(4))
    if sorted(got) != sorted(KEYS):
        return None
    return {ref: dig for ref, dig in got.values()}


def removable(ctx, root, keep, names):
    """({ref: release name} to remove, names whose list could not be read). (None, all names) when a kept release's list cannot be read."""
    kept = set()
    for name in keep:
        refs = release_refs(ctx, os.path.join(root, name))
        if refs is None:
            return None, list(names)
        kept.update(refs.values())
    out = {}
    unread = []
    for name in names:
        refs = release_refs(ctx, os.path.join(root, name))
        if refs is None:
            unread.append(name)
            continue
        for ref, dig in refs.items():
            if dig not in kept:
                out[ref] = name
    return out, unread


def remove(ctx, ref):
    """None when the image is gone or was never there; else the type of the failure: in-use, timeout or error. Never forced."""
    try:
        code, _, err = ctx.run(["docker", "image", "rm", ref], timeout=120)
    except TimeoutError:
        return "timeout"
    except OSError:
        return "error"
    low = err.lower()
    if code == 0 or "no such image" in low:
        return None
    return "in-use" if ("in use" in low or "being used" in low or "conflict" in low) else "error"


def remove_releases(ctx, root, keep, names, empty_ok=False):
    """Removes the images of each release in `names`. -> (names whose folder may go, count not removed, first failure type).
    A kept release's unreadable list, or a doomed release's, keeps the folder and removes nothing for that case."""
    if not names:
        return [], 0, None
    if not keep and not empty_ok:  # no pointer names a release: nothing is known to be kept, so nothing is removed
        return [], 0, None
    refs, unread = removable(ctx, root, keep, names)
    if refs is None:
        return [], len(names), "error"
    stay = set(unread)
    failed = len(unread)
    kind = "error" if unread else None
    for ref, name in sorted(refs.items()):
        why = remove(ctx, ref)
        if why:
            failed += 1
            stay.add(name)
            kind = kind or why
    return [n for n in names if n not in stay], failed, kind


def remove_pulled(ctx, root, keep, refs):
    """The refs of a candidate that never got a folder: removes each whose digest no kept release lists. -> (the refs not removed, first failure type).
    A kept release whose list cannot be read removes nothing."""
    kept = set()
    for name in keep:
        got = release_refs(ctx, os.path.join(root, name))
        if got is None:
            return list(refs), "error"
        kept.update(got.values())
    left, kind = [], None
    for ref in refs:
        if ref.rsplit("@", 1)[-1] in kept:
            continue
        why = remove(ctx, ref)
        if why:
            left.append(ref)
            kind = kind or why
    return left, kind
