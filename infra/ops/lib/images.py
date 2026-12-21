"""Image removal for releases no pointer names (POLY-268).

An image is named by the digest a release's `images.env` lists, never by tag, age or "dangling". Removal is `docker image rm <repo>@<digest>`
with no `-f`, so Docker's own refusal for an image a container uses is a second guard. A digest that a kept release also lists stays. A release
whose `images.env` cannot be read removes none of its images, and a kept release whose list cannot be read removes nothing at all.
"""
import os
import re

KEYS = ("POLY_APP_IMAGE", "POLY_POSTGRES_IMAGE", "POLY_TOOLS_IMAGE", "POLY_CADDY_IMAGE")
LINE = re.compile(r"(POLY_[A-Z]+_IMAGE)=(ghcr\.io/richmosko/polycarpic(?:-[a-z]+)?@(sha256:[0-9a-f]{64}))")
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
        if not m or m.group(1) in got or m.group(3) == ZERO:
            return None
        got[m.group(1)] = (m.group(2), m.group(3))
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
    """True when the image is gone or was never there; False on any other outcome. Never forced."""
    try:
        code, _, err = ctx.run(["docker", "image", "rm", ref], timeout=120)
    except (TimeoutError, OSError):
        return False
    return code == 0 or "no such image" in err.lower()


def remove_releases(ctx, root, keep, names):
    """Removes the images of each release in `names`. -> (names whose folder may go, count of images and lists that failed).
    A kept release's unreadable list keeps every folder; a doomed release's unreadable list names no image, so its folder may go."""
    if not names:
        return [], 0
    if not keep:  # no pointer names a release: nothing is known to be kept, so nothing is removed
        return [], len(names)
    refs, unread = removable(ctx, root, keep, names)
    if refs is None:
        return [], len(names)
    failed_names = set()
    failed = len(unread)
    for ref, name in sorted(refs.items()):
        if not remove(ctx, ref):
            failed += 1
            failed_names.add(name)
    return [n for n in names if n not in failed_names], failed
