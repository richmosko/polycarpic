"""status item ledger: every live entity's chain verified within 8 days, and no entity's last check found a break (POLY-109 §9; SECURITY C-24).

The record is the newest `ledger.chain_verified` or `ledger.chain_break` audit_event per entity; only app.verify_chain writes either.
The query answers one line, `<live>|<stale>|<broken>|<oldest>`: oldest is the oldest last-verified time of a live entity in epoch seconds, `never`
when a stale one has no record at all, empty when none has a record yet. Counts and times only: no entity id or name leaves the database.
"""
from lib import compose, ts
from lib.out import Line, stamp

PROJECTS = ("prod", "staging")
DAYS = 8

SQL = """SET default_transaction_read_only = on;
WITH live AS (SELECT id, created_at FROM public.entity WHERE purged_at IS NULL),
checked AS (
  SELECT l.id, l.created_at,
         (SELECT max(a.created_at) FROM public.audit_event a WHERE a.entity_id = l.id AND a.kind = 'ledger.chain_verified') AS verified,
         (SELECT a.kind FROM public.audit_event a WHERE a.entity_id = l.id AND a.kind IN ('ledger.chain_verified', 'ledger.chain_break')
           ORDER BY a.created_at DESC, (a.kind = 'ledger.chain_break') DESC LIMIT 1) AS newest
  FROM live l),
judged AS (
  SELECT verified, newest,
         created_at < now() - interval '%(days)d days' AND (verified IS NULL OR verified < now() - interval '%(days)d days') AS stale
  FROM checked)
SELECT count(*), count(*) FILTER (WHERE stale), count(*) FILTER (WHERE newest = 'ledger.chain_break'),
       CASE WHEN coalesce(bool_or(stale AND verified IS NULL), false) THEN 'never'
            ELSE coalesce(floor(extract(epoch FROM min(verified)))::bigint::text, '') END
FROM judged;
""" % {"days": DAYS}


def _parse(text):
    """-> (live, stale, broken, oldest: epoch, "never" or ""), or None for anything but that one line."""
    parts = text.strip().split("|")
    if len(parts) != 4 or not all(p.isascii() and p.isdigit() for p in parts[:3]):
        return None
    live, stale, broken = (int(p) for p in parts[:3])
    oldest = parts[3]
    if oldest not in ("never", ""):
        if not (oldest.isascii() and oldest.isdigit() and len(oldest) <= 11):
            return None
        oldest = int(oldest)
    if stale > live or broken > live:
        return None
    return live, stale, broken, oldest


def _one(ctx, project):
    if not compose.running(compose.ps(ctx, "polycarpic-" + project), "postgres"):
        return Line("WAIT", "ledger", project, "postgres is not running")
    code, text = ts.psql(ctx, project, SQL)
    row = _parse(text) if code == 0 else None
    if row is None:
        return Line("RED", "ledger", project, "could not be read")
    live, stale, broken, oldest = row
    if broken:  # a break outranks staleness: it is the SEV1
        return Line("RED", "ledger", project, "%d live entities' last check found a break" % broken)
    when = oldest if isinstance(oldest, str) else stamp(oldest)
    if stale:
        return Line("RED", "ledger", project, "%d/%d not verified in %dd (oldest %s)" % (stale, live, DAYS, when))
    if live == 0:
        return Line("OK", "ledger", project, "no live entities")
    if oldest == "":  # none stale, so each is younger than the limit
        return Line("OK", "ledger", project, "%d live entities, none verified yet (all under %dd old)" % (live, DAYS))
    return Line("OK", "ledger", project, "%d entities verified, oldest %s (%s)" % (live, when, ts.age(ctx.epoch() - oldest)))


def run(ctx):
    return [_one(ctx, p) for p in PROJECTS]
