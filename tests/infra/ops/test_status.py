"""POLY-98 R7, R7a, K8, K9, K10: status. Every item has its OK, RED and WAIT case with the exact line (or the exact prefix plus the named facts).

Fixtures: the fake runner answers docker compose ps/inspect/logs and psql; ctx.statvfs, ctx.tls_probe and the state files are planted.
Pinned protocols (test-plan.md): psql prints `open:plpgsql`, `open:<sig>`, `missing:<sig>` lines for revokes, one slot name per line for slots.
POLY-109 (ruling §9, addendum 3(c)): the ledger query prints one line `<live>|<stale>|<broken>|<oldest>`; oldest is `never`, epoch seconds, or empty.
The query itself runs against a real database in tests/db/ledger-chain-verify.test.ts.
"""
import datetime as dt
import os
import re
import time
import unittest
from types import SimpleNamespace

from base import APP_REF, BUNDLE, NOW, OpsTest, PG_REF, Runner, stack
from deploy_base import bad_options

H = dt.timedelta


def ts(delta, frac=".123456789Z"):
    return (NOW + delta).strftime("%Y-%m-%dT%H:%M:%S") + frac


def hhmm(t):
    return t.strftime("%H:%MZ")


def line(state, item, project, detail):
    return "%-4s %-9s %-8s %s" % (state, item, project, detail)


DISK_OK = line("OK", "disk", "host", "/ 23%, /srv/polycarpic 4%, images 57GB reclaimable")
APP_OK = line("OK", "app", "prod", "sha256:1a2b3c4d5e6f, deployed 2026-11-22 18:21Z (19 m)")
CERT_OK = line("OK", "cert", "prod", "app.example.com, 84 days left")
BACKUP_OK = line("OK", "backup", "prod", "last upload 2026-11-22 02:31Z (16 h)")
BDB_OK = line("OK", "backupdb", "prod", "0 poly_backup connections in 24 h, all accounted")
SLOTS_OK = line("OK", "slots", "prod", "no non-temporary replication slot")
REVOKES_OK = line("OK", "revokes", "prod", "plpgsql and 17 built-ins closed to PUBLIC")
VERIFIED_AT = int((NOW - H(days=2)).timestamp())
LEDGER_DETAIL = "2 entities verified, oldest 2026-11-20 18:40Z (2 d)"
LEDGER_OK = line("OK", "ledger", "prod", LEDGER_DETAIL)
GREEN_PROD = [APP_OK, CERT_OK, BACKUP_OK, BDB_OK, SLOTS_OK, REVOKES_OK, LEDGER_OK]
GREEN_STAGING = [line("OK", "app", "staging", "sha256:1a2b3c4d5e6f, deployed 2026-11-22 18:21Z (19 m)"), line("OK", "cert", "staging", "staging.example.com, 84 days left"),
                 line("OK", "slots", "staging", "no non-temporary replication slot"), line("OK", "revokes", "staging", "plpgsql and 17 built-ins closed to PUBLIC"),
                 line("OK", "ledger", "staging", LEDGER_DETAIL)]
NEW = re.compile(r"^(OK|RED|WAIT|WARN) +(deploy|token) ")  # POLY-100's items (08_deploy, 09_token)
FIX = lambda p: "run: sudo polycarpic-ops provision --stage database --project " + p


# `docker system df --format '{{json .}}'` as Docker 29.5.2 prints it, with the staging box's image figures (POLY-268)
DF_ROW = '{"Active":"3","Reclaimable":"%s","Size":"58.69GB","TotalCount":"453","Type":"Images"}\n'
DF_REST = ('{"Active":"5","Reclaimable":"0B","Size":"1.1MB","TotalCount":"5","Type":"Containers"}\n{"Active":"1","Reclaimable":"6.372GB (100%)","Size":"6.372GB","TotalCount":"10","Type":"Local Volumes"}\n'
           '{"Active":"0","Reclaimable":"216.2MB","Size":"2.957GB","TotalCount":"56","Type":"Build Cache"}\n')


def vfs(used_pct):
    return SimpleNamespace(f_blocks=100, f_bfree=100 - used_pct, f_bavail=100 - used_pct, f_frsize=4096)


class Status(OpsTest):
    def setUp(self):
        super().setUp()
        self.disk = {"/": 23, "/srv/polycarpic": 4}
        self.df = dict(out=DF_ROW % "57GB (97%)" + DF_REST)  # what `docker system df` answers: Runner.on's keywords
        self.tls = {"app.example.com": {"ok": True, "not_after": NOW + H(days=84, hours=3)}, "staging.example.com": {"ok": True, "not_after": NOW + H(days=84, hours=3)}}
        self.prod = None
        self.staging = None
        self.edge = {"caddy": ("running", "healthy")}
        self.refs = {}
        self.started = {}
        self.created = {}
        self.logs = None  # list of docker log lines; None = a healthy 24 h log with no poly_backup connection
        self.slots = {"prod": "", "staging": ""}
        self.revokes = {"prod": "", "staging": ""}
        self.ledger = {"prod": "2|0|0|%d\n" % VERIFIED_AT, "staging": "2|0|0|%d\n" % VERIFIED_AT}  # a (code, out) pair fakes a psql error
        self.host.write("/var/lib/polycarpic/state/last-upload", "2026-11-22T02:31:00Z\nobject-one\n")
        self.host.write("/var/lib/polycarpic/state/jobs.log", "")
        self.timeouts = set()
        self.inspect_fails = None
        self.psql_calls = []
        # POLY-170 R7: the app item reads auth's RestartCount and its cgroup's oom_kill; both projects start clean
        self.restarts = {"prod": {}, "staging": {}}
        self.pids = {"prod": {"auth": 4101}, "staging": {"auth": 4202}}
        for proj in ("prod", "staging"):
            self.cgroup(proj, oom_kill=0)
        # POLY-100 R10: a deployed, freshly polled box with a token that has weeks left (the new items are tested in test_deploy_status.py)
        for proj in ("prod", "staging"):
            self.host.write("/var/lib/polycarpic/state/deploy/%s/current" % proj, "sha256:%s %s %s %s 2026-11-22T18:21:00Z\n" % ("1a2b3c4d5e6f" + "0" * 52, "v1.0.0" if proj == "prod" else "-", "a" * 40, "0" * 64))  # F6: staging's tag is -
            self.host.write("/var/lib/polycarpic/state/deploy/%s/last-poll" % proj, "2026-11-22T18:35:00Z\n")
        self.host.mkdir("/etc/polycarpic/secrets/host", 0o700)
        self.host.write("/etc/polycarpic/secrets/host/github_read_token", "github_pat_" + "a" * 82 + "\n", 0o400)
        self.host.write("/var/lib/polycarpic/state/deploy/token-expiry", "2027-02-01T00:00:00Z\n")

    def cgroup(self, project, oom_kill=0, path=None, events=None):
        """The host's view of the auth container's cgroup (v2): /proc/<pid>/cgroup names it, memory.events holds its counters."""
        pid = self.pids[project]["auth"]
        path = path or "/system.slice/docker-%s.scope" % project
        self.host.write("/proc/%d/cgroup" % pid, "0::%s\n" % path)
        text = events if events is not None else "low 0\nhigh 0\nmax 12\noom %d\noom_kill %d\noom_group_kill 0\n" % (oom_kill, oom_kill)
        self.host.write("/sys/fs/cgroup/system.slice/docker-%s.scope/memory.events" % project, text)

    def go(self, **_):
        r = Runner(None)
        stack(r, "prod", self.prod, self.refs, created=self.created, started=self.started, restarts=self.restarts["prod"], pids=self.pids["prod"], parser_host=getattr(self, "parser_host", None))
        stack(r, "staging", self.staging if self.staging is not None else self.prod, self.refs, restarts=self.restarts["staging"], pids=self.pids["staging"])
        stack(r, "edge", self.edge)
        logs = self.logs if self.logs is not None else ["%s 2026-11-21 19:00:00.000 UTC [1] LOG:  database system is ready to accept connections" % ts(-H(hours=23, minutes=50))]
        r.on(("logs", "--timestamps", "--since", "24h", "polycarpic-prod-postgres-1"), out="\n".join(logs) + "\n")

        def psql(argv, stdin):
            project = "prod" if "polycarpic-prod" in argv else "staging"
            self.psql_calls.append((project, argv, stdin))
            if "pg_replication_slots" in stdin:
                return (0, self.slots[project], "")
            if "ledger.chain_verified" in stdin:
                v = self.ledger[project]
                return (v[0], v[1], "ERROR:  canary-psql-text") if isinstance(v, tuple) else (0, v, "")
            return (0, self.revokes[project], "")

        r.on(lambda a: "psql" in a, fn=psql)
        r.on(("docker", "system", "df"), **self.df)
        if self.inspect_fails:
            r.on(("inspect", self.inspect_fails), code=1, err="Error: No such object")
        for tokens in self.timeouts:
            r.on(tokens, raises=TimeoutError("timed out"))
        return self.host.go("status", runner=r, tls=lambda host, port: self._tls(host, port), statvfs=lambda p: self._vfs(p))

    def _tls(self, host, port):
        assert port == 443
        v = self.tls[host]
        if isinstance(v, Exception):
            raise v
        return v

    def _vfs(self, path):
        key = "/srv/polycarpic" if path.rstrip("/").endswith("srv/polycarpic") else "/"
        v = self.disk[key]
        if v is None:
            raise FileNotFoundError(path)
        return vfs(v)

    def find(self, r, item, project):
        hits = [l for l in r.out.splitlines() if re.match(r"^(OK|RED|WAIT|WARN) +%s +%s " % (item, project), l) or re.match(r"^(OK|RED|WAIT|WARN) +%s +%s$" % (item, project), l)]
        self.assertEqual(len(hits), 1, "want one %s %s line in:\n%s" % (item, project, r.out))
        return hits[0]

    # ---- POLY-160 R1.12: a mark with no alert is RED where nothing polls it (edge, or no `current`); with a `current` the poller recovers it
    INTERRUPTED = "interrupted or running; run the command again"

    def test_a_mark_with_no_alert_and_no_current_is_red_interrupted(self):
        """mutant: the no-`current` condition dropped"""
        import os
        os.unlink(str(self.host.p("/var/lib/polycarpic/state/deploy/staging/current")))
        self.host.write("/var/lib/polycarpic/state/deploy/staging/in-progress", "sha256:" + "ab" * 32 + "\n")
        self.assertEqual(self.find(self.go(), "deploy", "staging"), line("RED", "deploy", "staging", self.INTERRUPTED))

    def test_a_mark_with_no_alert_on_edge_is_red_interrupted(self):
        """mutant: the edge condition dropped"""
        self.host.write("/var/lib/polycarpic/state/deploy/edge/current", "sha256:%s %s %s %s 2026-11-22T18:21:00Z\n" % ("1a2b3c4d5e6f" + "0" * 52, "edge-1", "a" * 40, "0" * 64))
        self.host.write("/var/lib/polycarpic/state/deploy/edge/in-progress", "sha256:" + "ab" * 32 + "\n")
        os_unlink_prod = str(self.host.p("/var/lib/polycarpic/state/deploy/prod/current"))
        import os
        os.unlink(os_unlink_prod)
        self.assertEqual(self.find(self.go(), "deploy", "edge"), line("RED", "deploy", "edge", self.INTERRUPTED))

    def test_a_mark_with_a_current_and_no_alert_is_left_to_the_poller(self):
        """mutant: the condition widened to every mark"""
        self.host.write("/var/lib/polycarpic/state/deploy/staging/in-progress", "sha256:" + "ab" * 32 + "\n")
        self.assertEqual(self.find(self.go(), "deploy", "staging").split()[0], "OK")

    # ---- POLY-170 R7 (seceng H23): an auth that was restarted by Docker, or had a process OOM-killed, is RED; a read that fails is RED too
    def test_auth_restarted_by_docker_is_red_with_the_count_though_it_runs_and_is_healthy_again(self):
        """mutant: RestartCount not read"""
        self.restarts["staging"] = {"auth": 3}
        r = self.go()
        self.assertEqual(self.find(r, "app", "staging"), line("RED", "app", "staging", "auth restarted 3x"))
        self.assertEqual(self.find(r, "app", "prod"), APP_OK)
        self.assertEqual((r.rc, r.out.splitlines()[-1]), (1, "STATUS RED: 1: app staging"))

    def test_an_oom_kill_in_auths_cgroup_with_no_restart_is_red(self):
        """mutant: only RestartCount read; the kernel can kill the healthcheck's process and leave the service up"""
        self.cgroup("prod", oom_kill=1)
        r = self.go()
        self.assertEqual(self.find(r, "app", "prod"), line("RED", "app", "prod", "auth oom_kill 1"))
        self.assertEqual(self.find(r, "app", "staging").split()[0], "OK")

    def test_a_restart_and_an_oom_kill_are_both_named(self):
        self.restarts["prod"] = {"auth": 1}
        self.cgroup("prod", oom_kill=2)
        self.assertEqual(self.find(self.go(), "app", "prod"), line("RED", "app", "prod", "auth restarted 1x, auth oom_kill 2"))

    def test_only_auth_is_judged_by_its_restarts(self):
        """mutant: any service's RestartCount turns the line RED"""
        self.restarts["prod"] = {"web": 5, "worker": 2}
        self.assertEqual(self.find(self.go(), "app", "prod"), APP_OK)

    def test_every_failed_read_of_auths_restarts_or_cgroup_is_red_never_ok(self):
        """mutant: a missing or unreadable value counted as zero"""
        cases = [
            ("no RestartCount", lambda: self.restarts["prod"].update(auth=None), "auth restarts unread"),
            ("no process", lambda: self.pids["prod"].update(auth=0), "auth oom_kill unread"),
            ("no /proc entry", lambda: os.unlink(str(self.host.p("/proc/4101/cgroup"))), "auth oom_kill unread"),
            ("no memory.events", lambda: os.unlink(str(self.host.p("/sys/fs/cgroup/system.slice/docker-prod.scope/memory.events"))), "auth oom_kill unread"),
            ("no oom_kill row", lambda: self.cgroup("prod", events="low 0\noom 0\n"), "auth oom_kill unread"),
            ("a value that is not a number", lambda: self.cgroup("prod", events="oom_kill x\n"), "auth oom_kill unread"),
            ("a cgroup path that climbs out", lambda: self.cgroup("prod", path="/../../etc"), "auth oom_kill unread"),
            ("cgroup v1 only", lambda: self.host.write("/proc/4101/cgroup", "1:memory:/docker/x\n"), "auth oom_kill unread"),
        ]
        for name, plant, want in cases:
            with self.subTest(name):
                self.setUp()
                plant()
                r = self.go()
                self.assertEqual(self.find(r, "app", "prod"), line("RED", "app", "prod", want))
                self.assertEqual(r.rc, 1, r.out)

    def test_an_auth_that_cannot_be_inspected_is_red(self):
        """mutant: a failed `docker inspect` of auth skipped"""
        self.inspect_fails = "polycarpic-prod-auth-1"
        self.assertEqual(self.find(self.go(), "app", "prod"), line("RED", "app", "prod", "auth restarts unread, auth oom_kill unread"))

    # ---- whole-screen shape, summary, exit
    def test_all_green_exact_screen_summary_and_exit_0(self):
        r = self.go()
        self.assertEqual(r.rc, 0, r.out + r.err)
        lines = r.out.splitlines()
        self.assertRegex(lines[0], r"^polycarpic-ops status  box1  2026-11-22 18:40Z  ops git-aaaaaaaaaaaa$")
        self.assertEqual([l for l in lines[1:-1] if not NEW.match(l)], [DISK_OK] + GREEN_PROD + GREEN_STAGING)
        self.assertEqual(sorted(l.split()[:3] for l in lines if NEW.match(l)), [["OK", "deploy", "prod"], ["OK", "deploy", "staging"], ["OK", "token", "host"]])
        self.assertEqual(lines[-1], "STATUS GREEN")

    def test_waiting_items_make_a_green_with_waiting_summary_and_exit_3(self):
        self.staging = {}
        r = self.go()
        self.assertEqual(r.rc, 3, r.out)
        self.assertEqual(self.find(r, "app", "staging"), line("WAIT", "app", "staging", "not deployed"))
        self.assertEqual(r.out.splitlines()[-1], "STATUS GREEN; 4 WAITING: app staging, slots staging, revokes staging, ledger st…")

    def test_a_red_item_makes_the_summary_red_exit_1_and_the_count_and_names_exact(self):
        self.slots["prod"] = "leftover"
        r = self.go()
        self.assertEqual((r.rc, r.out.splitlines()[-1]), (1, "STATUS RED: 1: slots prod"))
        self.slots["staging"] = "other_slot"
        r = self.go()
        self.assertEqual(r.out.splitlines()[-1], "STATUS RED: 2: slots prod, slots staging")

    def test_red_beats_waiting_in_the_summary(self):
        self.staging = {}
        self.disk["/"] = 90
        r = self.go()
        self.assertEqual((r.rc, r.out.splitlines()[-1]), (1, "STATUS RED: 1: disk host"))

    def test_prod_lines_come_before_staging_lines_disk_first_backup_items_prod_only(self):
        r = self.go()
        items = [(l.split()[1], l.split()[2]) for l in r.out.splitlines()[1:-1] if not NEW.match(l)]
        self.assertEqual(items[0], ("disk", "host"))
        self.assertNotIn(("backup", "staging"), items)
        self.assertNotIn(("backupdb", "staging"), items)
        first_staging = min(i for i, x in enumerate(items) if x[1] == "staging")
        self.assertTrue(all(x[1] == "prod" for x in items[1:first_staging]))

    def test_at_most_24_lines_of_at_most_80_characters_even_with_hostile_long_details(self):
        self.slots["prod"] = "\n".join("slot_%02d_" % i + "x" * 40 for i in range(30))
        self.revokes["prod"] = "\n".join("open:fn%02d(%s)" % (i, "text," * 10) for i in range(30))
        self.tls["app.example.com"] = {"ok": False, "reason": "certificate verify failed: " + "very long reason " * 20}
        self.host.write("/var/lib/polycarpic/state/last-upload", "x" * 500 + "\n")
        self.ledger = {"prod": "x" * 500, "staging": "y|" * 300}
        self.disk["/"] = 95  # an all-RED screen: every item red, hostile widths
        self.prod = {"postgres": ("running", "healthy"), "web": ("running", "unhealthy"), "auth": ("running", "healthy"), "worker": ("running", "healthy")}
        self.tls["staging.example.com"] = {"ok": False, "reason": "y" * 300}
        self.logs = self.logs_with(*[self.at(h, 5) for h in (1, 2, 3, 4, 5)])
        r = self.go()
        lines = r.out.splitlines()
        self.assertEqual(sum(1 for l in lines if l.startswith("RED ")), 11, r.out)
        self.assertLessEqual(len(lines), 24)
        self.assertTrue(all(len(l) <= 80 for l in lines), [l for l in lines if len(l) > 80])
        self.assertTrue(any(l.endswith("\u2026") for l in lines), "a cut detail ends with an ellipsis")

    def test_read_only_every_call_is_a_bounded_docker_read_and_no_file_changes(self):
        before = self.host.tree()
        r = self.go()
        self.assertEqual(self.host.tree(), before)
        for c in r.runner.calls:
            self.assertEqual(c["argv"][0], "docker", c["argv"])
            self.assertIsNotNone(c["timeout"], c["argv"])
            self.assertLessEqual(c["timeout"], 10, c["argv"])
            self.assertFalse(set(c["argv"]) & {"restart", "up", "down", "rm", "kill", "stop", "start", "run", "pull"}, c["argv"])

    def test_completes_within_15_seconds_against_the_fakes(self):
        t = time.time()
        self.go()
        self.assertLess(time.time() - t, 15)

    # ---- disk
    def test_disk_ok_exact_and_79_is_warn_80_is_red(self):
        self.assertEqual(self.find(self.go(), "disk", "host"), DISK_OK)
        self.disk["/"] = 79
        self.assertTrue(self.find(self.go(), "disk", "host").startswith("WARN disk      host     / 79%"))
        self.disk["/"] = 80
        l = self.find(self.go(), "disk", "host")
        self.assertEqual(l, line("RED", "disk", "host", "/ 80%, /srv/polycarpic 4%, images 57GB reclaimable"))

    def test_disk_percent_is_dfs_not_blocks_over_total(self):  # architect Addendum 2: ceil(used*100/(used+bavail))
        v = lambda p: SimpleNamespace(f_blocks=100, f_bfree=30, f_bavail=20, f_frsize=4096)
        self.disk["/"] = 0
        self._vfs = lambda path: v(path) if not path.rstrip("/").endswith("srv/polycarpic") else vfs(4)
        self.assertEqual(self.find(self.go(), "disk", "host"), line("WARN", "disk", "host", "/ 78%, /srv/polycarpic 4%, images 57GB reclaimable"))

    def test_reserved_blocks_fixture_is_red_at_80_by_dfs_formula(self):  # architect G1: df says 76/95 = 80%, plain used/blocks says 76%
        self.disk["/"] = 0
        self._vfs = lambda path: SimpleNamespace(f_blocks=100, f_bfree=24, f_bavail=19, f_frsize=4096) if not path.rstrip("/").endswith("srv/polycarpic") else vfs(4)
        self.assertEqual(self.find(self.go(), "disk", "host"), line("RED", "disk", "host", "/ 80%, /srv/polycarpic 4%, images 57GB reclaimable"))

    def test_disk_srv_over_80_or_not_mounted_is_red(self):
        self.disk["/srv/polycarpic"] = 85
        self.assertEqual(self.find(self.go(), "disk", "host"), line("RED", "disk", "host", "/ 23%, /srv/polycarpic 85%, images 57GB reclaimable"))
        self.disk["/srv/polycarpic"] = None
        l = self.find(self.go(), "disk", "host")
        self.assertTrue(l.startswith("RED  disk      host     "), l)
        self.assertIn("/srv/polycarpic not mounted", l)

    def test_disk_warns_from_70_to_79_on_either_volume_and_the_screen_stays_green(self):  # POLY-268: before the line goes RED
        for root, srv, want in ((69, 4, "OK"), (70, 4, "WARN"), (79, 4, "WARN"), (80, 4, "RED"), (23, 69, "OK"), (23, 70, "WARN"), (23, 79, "WARN"), (70, 80, "RED")):
            with self.subTest(root=root, srv=srv):
                self.disk = {"/": root, "/srv/polycarpic": srv}
                r = self.go()
                self.assertEqual(self.find(r, "disk", "host"), line(want, "disk", "host", "/ %d%%, /srv/polycarpic %d%%, images 57GB reclaimable" % (root, srv)))
                self.assertEqual((r.rc, r.out.splitlines()[-1]), (1, "STATUS RED: 1: disk host") if want == "RED" else (0, "STATUS GREEN"))

    def test_disk_shows_the_images_row_alone_and_its_size_without_the_percent(self):
        for text, shown in (("57GB (97%)", "57GB"), ("3.093GB (39%)", "3.093GB"), ("216.2MB", "216.2MB"), ("0B", "0B"), ("12.5kB (1%)", "12.5kB")):
            for out in (DF_ROW % text + DF_REST, DF_REST + DF_ROW % text):
                with self.subTest(text):
                    self.df = dict(out=out)
                    self.assertEqual(self.find(self.go(), "disk", "host"), line("OK", "disk", "host", "/ 23%%, /srv/polycarpic 4%%, images %s reclaimable" % shown))

    def test_disk_image_space_that_cannot_be_read_says_so_and_the_percentages_still_decide(self):
        faults = {"docker fails": dict(code=1, err="Cannot connect to the Docker daemon"), "it takes too long": dict(raises=TimeoutError("df")), "no docker": dict(raises=OSError("exec")), "nothing": dict(out=""),
                  "not JSON": dict(out="TYPE  TOTAL\n"), "not an object": dict(out="[1]\n"), "no Images row": dict(out=DF_REST), "no figure": dict(out='{"Type":"Images"}\n'), "a number": dict(out='{"Type":"Images","Reclaimable":57}\n'),
                  "a figure that is not a size": dict(out=DF_ROW % "lots of it"), "a hostile figure": dict(out=DF_ROW % ("57GB" + "x" * 200)), "a full answer with a failing exit": dict(code=1, out=DF_ROW % "57GB (97%)")}
        for name, df in faults.items():
            for pct, want in ((23, "OK"), (75, "WARN"), (85, "RED")):
                with self.subTest(name, pct=pct):
                    self.df = df
                    self.disk["/"] = pct
                    self.assertEqual(self.find(self.go(), "disk", "host"), line(want, "disk", "host", "/ %d%%, /srv/polycarpic 4%%, images unread" % pct))

    HELD = "/var/lib/polycarpic/state/deploy/%s/held-images"

    def held_words(self, r):
        """[(item, project, words)] of every line that ends in the words, uncut: a line cut at 80 characters ends in an ellipsis."""
        return [(l.split()[1], l.split()[2], m.group(1)) for l in r.out.splitlines()[1:-1] for m in [re.search(r", (held( unreadable)?)$", l)] if m]

    def test_images_held_for_a_retry_are_shown_whole_on_that_projects_deploy_line_alone_and_no_word_without_a_record(self):  # POLY-268
        self.assertEqual(self.held_words(self.go()), [])
        good = "sha256:%s ghcr.io/richmosko/polycarpic@sha256:%s\n" % ("b" * 64, "b" * 64)
        for project in ("prod", "staging"):
            for text, words in ((good, "held"), (good + "damaged\n", "held unreadable")):
                for root, srv, size in ((23, 4, "57GB"), (79, 14, "58.69GB")):  # the second is the staging box's own width
                    with self.subTest(project, words=words, root=root):
                        self.setUp()
                        self.disk = {"/": root, "/srv/polycarpic": srv}
                        self.df = dict(out=DF_ROW % (size + " (97%)") + DF_REST)
                        self.host.write(self.HELD % project, text)
                        before = self.host.tree()
                        r = self.go()
                        self.assertEqual(self.held_words(r), [("deploy", project, words)], r.out)
                        self.assertEqual((r.rc, r.out.splitlines()[-1]), (0, "STATUS GREEN"))
                        self.assertEqual(self.host.tree(), before)

    def test_a_stopped_deploy_shows_the_held_word_too_and_its_help_lines_stay(self):
        """A refusal that is retried always leaves an alert, so this is the line an operator sees while images are held."""
        good = "sha256:%s ghcr.io/richmosko/polycarpic@sha256:%s\n" % ("b" * 64, "b" * 64)
        for text, words in ((good, "held"), (good + "damaged\n", "held unreadable")):
            for name in ("sibling-postgres", "render-path"):
                with self.subTest(words=words, name=name):
                    self.setUp()
                    self.host.write("/var/lib/polycarpic/state/deploy/staging/alert", "2026-11-22T18:35:00Z %s\nhelp line\n" % name)
                    self.host.write(self.HELD % "staging", text)
                    r = self.go()
                    self.assertEqual(self.find(r, "deploy", "staging"), line("RED", "deploy", "staging", "stopped: %s, %s" % (name, words)))
                    self.assertIn("help line", r.out.splitlines())
                    self.assertEqual(self.held_words(r), [("deploy", "staging", words)])

    def test_disk_asks_docker_once_with_real_options_and_only_reads(self):
        calls = [c for c in self.go().runner.calls if c["argv"][1:2] == ["system"]]
        self.assertEqual([c["argv"] for c in calls], [["docker", "system", "df", "--format", "{{json .}}"]])
        self.assertEqual(bad_options(calls[0]["argv"]), [])

    # ---- app
    def test_app_ok_exact_with_digest_deployed_time_and_age(self):
        self.assertEqual(self.find(self.go(), "app", "prod"), APP_OK)

    def test_app_age_is_in_minutes_below_an_hour_hours_below_48_h_days_after(self):
        for delta, shown in ((H(hours=5), "13:40Z (5 h)"), (H(days=3), "2026-11-19 18:40Z (3 d)")):
            self.created = {"web": ts(-delta, "Z")[:19] + "Z"}
            l = self.find(self.go(), "app", "prod")
            self.assertTrue(l.endswith(shown), l)

    def test_app_digest_falls_back_to_the_image_id_when_the_reference_has_no_digest(self):
        self.refs = {"web": "ghcr.io/x/y:v1", "auth": "ghcr.io/x/y:v1", "worker": "ghcr.io/x/y:v1", "parser": "ghcr.io/x/y:v1"}
        self.assertEqual(self.find(self.go(), "app", "prod"), line("OK", "app", "prod", "sha256:cdcdcdcdcdcd, deployed 2026-11-22 18:21Z (19 m)"))

    def test_app_red_for_each_unhealthy_stopped_or_missing_service(self):
        ok = {"postgres": ("running", "healthy"), "web": ("running", "healthy"), "auth": ("running", "healthy"), "worker": ("running", "healthy"), "parser": ("running", "healthy")}
        for svc, bad in (("web", ("running", "unhealthy")), ("postgres", ("running", "starting")), ("worker", ("exited", "")), ("auth", None), ("parser", ("running", "unhealthy"))):
            self.prod = dict(ok)
            if bad is None:
                del self.prod[svc]
            else:
                self.prod[svc] = bad
            l = self.find(self.go(), "app", "prod")
            self.assertTrue(l.startswith("RED  app       prod     "), l)
            self.assertIn(svc, l)

    def test_app_no_health_check_running_is_ok_and_differing_images_are_red(self):
        self.prod = {"postgres": ("running", "healthy"), "web": ("running", ""), "auth": ("running", "healthy"), "worker": ("running", "healthy"), "parser": ("running", "healthy")}
        self.assertTrue(self.find(self.go(), "app", "prod").startswith("OK   app       prod     "))
        self.prod = None
        self.refs = {"auth": "ghcr.io/richmosko/polycarpic@sha256:" + "ee" * 32}
        l = self.find(self.go(), "app", "prod")
        self.assertTrue(l.startswith("RED  app       prod     "), l)
        self.assertIn("image", l)

    def test_app_red_when_the_parsers_hardening_drifted(self):
        """POLY-196 SC13: one planted difference at a time in `docker inspect` of the parser; the line is RED and names it."""
        for key, value, word in (("NetworkMode", "bridge", "network"), ("ReadonlyRootfs", False, "writable"), ("CapDrop", [], "capabilities"), ("SecurityOpt", [], "privileges"),
                                 ("PidsLimit", 0, "task limit"), ("MemorySwap", 268435456, "swap"), ("IpcMode", "private", "shared memory")):
            self.parser_host = {key: value}
            l = self.find(self.go(), "app", "prod")
            self.assertTrue(l.startswith("RED  app       prod     "), "%s: %s" % (key, l))
            self.assertIn(word, l, key)
        self.parser_host = None
        self.assertTrue(self.find(self.go(), "app", "prod").startswith("OK   app       prod     "))

    def test_app_wait_when_the_project_has_no_containers(self):
        self.prod = {}
        self.staging = {}
        r = self.go()
        self.assertEqual(self.find(r, "app", "prod"), line("WAIT", "app", "prod", "not deployed"))

    # ---- cert
    def test_cert_ok_exact_red_under_14_days_and_13_days_is_red(self):
        self.assertEqual(self.find(self.go(), "cert", "prod"), CERT_OK)
        self.tls["app.example.com"] = {"ok": True, "not_after": NOW + H(days=14, hours=1)}
        self.assertEqual(self.find(self.go(), "cert", "prod"), line("OK", "cert", "prod", "app.example.com, 14 days left"))
        self.tls["app.example.com"] = {"ok": True, "not_after": NOW + H(days=13, hours=23)}
        self.assertEqual(self.find(self.go(), "cert", "prod"), line("RED", "cert", "prod", "app.example.com, 13 days left"))

    def test_cert_fails_to_verify_is_red_with_the_reason(self):
        self.tls["app.example.com"] = {"ok": False, "reason": "certificate verify failed: hostname mismatch"}
        l = self.find(self.go(), "cert", "prod")
        self.assertTrue(l.startswith("RED  cert      prod     "), l)
        self.assertIn("hostname mismatch", l)

    def test_cert_nothing_answers_is_wait_when_edge_has_no_containers_and_red_when_it_has(self):
        self.tls["app.example.com"] = ConnectionRefusedError("refused")
        self.edge = {}
        l = self.find(self.go(), "cert", "prod")
        self.assertTrue(l.startswith("WAIT cert      prod     "), l)
        self.edge = {"caddy": ("running", "healthy")}
        l = self.find(self.go(), "cert", "prod")
        self.assertTrue(l.startswith("RED  cert      prod     "), l)

    # ---- backup
    def test_backup_ok_exact_red_at_26_h_or_over_and_27_h_is_red(self):
        self.assertEqual(self.find(self.go(), "backup", "prod"), BACKUP_OK)
        self.host.write("/var/lib/polycarpic/state/last-upload", "2026-11-21T16:40:00Z\n")
        self.assertEqual(self.find(self.go(), "backup", "prod"), line("RED", "backup", "prod", "last upload 2026-11-21 16:40Z (26 h)"))
        self.host.write("/var/lib/polycarpic/state/last-upload", "2026-11-21T15:40:00Z\n")
        self.assertEqual(self.find(self.go(), "backup", "prod"), line("RED", "backup", "prod", "last upload 2026-11-21 15:40Z (27 h)"))
        self.host.write("/var/lib/polycarpic/state/last-upload", "2026-11-21T16:41:00Z\n")  # 25 h 59 m: still inside INFRA 6.5's window
        self.assertTrue(self.find(self.go(), "backup", "prod").startswith("OK   backup"))

    def test_backup_empty_or_absent_is_wait_and_an_unparseable_first_line_is_red(self):
        self.host.write("/var/lib/polycarpic/state/last-upload", "")
        self.assertTrue(self.find(self.go(), "backup", "prod").startswith("WAIT backup    prod     "))
        os.unlink(str(self.host.p("/var/lib/polycarpic/state/last-upload")))
        self.assertTrue(self.find(self.go(), "backup", "prod").startswith("WAIT backup    prod     "))
        self.host.write("/var/lib/polycarpic/state/last-upload", "yesterday-ish\n")
        self.assertTrue(self.find(self.go(), "backup", "prod").startswith("RED  backup    prod     "))

    def test_backup_hostile_file_content_is_never_printed(self):  # K8
        self.host.write("/var/lib/polycarpic/state/last-upload", "\x1b[31m2026-11-22T02:31:00Z\x1b]0;pwned\x07\nobject\x1b[0m\n")
        r = self.go()
        self.assertNotIn("\x1b", r.out + r.err)
        self.assertTrue(self.find(r, "backup", "prod").startswith("RED  backup    prod     "))

    def test_backup_timestamp_more_than_5_minutes_in_the_future_is_red_4_minutes_is_not(self):  # K8
        self.host.write("/var/lib/polycarpic/state/last-upload", ts(H(minutes=10), "Z")[:19] + "Z\n")
        l = self.find(self.go(), "backup", "prod")
        self.assertTrue(l.startswith("RED  backup    prod     "), l)
        self.assertIn("timestamp in the future", l)
        self.host.write("/var/lib/polycarpic/state/last-upload", ts(H(minutes=4), "Z")[:19] + "Z\n")
        self.assertTrue(self.find(self.go(), "backup", "prod").startswith("OK   backup"))

    # ---- backupdb
    def conn(self, delta):
        return "%s %s [9] LOG:  replication connection authorized: user=poly_backup application_name=pg_basebackup" % (ts(delta), (NOW + delta).strftime("%Y-%m-%d %H:%M:%S.000 UTC"))

    def at(self, hh, mm, ss=0):
        t = NOW.replace(hour=hh, minute=mm, second=ss)
        return t - NOW

    def window(self, a, b, job="provision-check-d3", result="ok"):
        f = "%Y-%m-%dT%H:%M:%SZ"
        return "%s %s %s %s\n" % ((NOW + a).strftime(f), (NOW + b).strftime(f), job, result)

    def logs_with(self, *conns):
        return ["%s 2026-11-21 19:00:00.000 UTC [1] LOG:  database system is ready" % ts(-H(hours=23, minutes=50))] + [self.conn(c) for c in conns]

    def test_backupdb_counts_connections_inside_a_widened_window_boundaries_included(self):
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(self.at(11, 59), self.at(12, 0, 30)))
        self.logs = self.logs_with(self.at(12, 0), self.at(12, 1, 20))
        self.assertEqual(self.find(self.go(), "backupdb", "prod"), line("OK", "backupdb", "prod", "2 poly_backup connections in 24 h, all accounted"))

    def test_backupdb_a_connection_outside_every_window_is_red_with_its_time(self):
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(self.at(11, 59), self.at(12, 0, 30)))
        self.logs = self.logs_with(self.at(12, 1, 40))
        l = self.find(self.go(), "backupdb", "prod")
        self.assertTrue(l.startswith("RED  backupdb  prod     "), l)
        self.assertIn("12:01Z", l)
        self.logs = self.logs_with(self.at(12, 0))  # the same connection inside the D3 window is accounted
        self.assertTrue(self.find(self.go(), "backupdb", "prod").startswith("OK   backupdb  prod     1 poly_backup connections"))

    def test_backupdb_names_at_most_three_times(self):
        self.logs = self.logs_with(*[self.at(h, 5) for h in (1, 2, 3, 4, 5)])
        l = self.find(self.go(), "backupdb", "prod")
        self.assertEqual(len(re.findall(r"\d\d:\d\dZ", l)), 3, l)

    def test_backupdb_unparseable_or_inconsistent_jobs_log_lines_are_red_with_the_line_number(self):  # K8
        good = self.window(self.at(1, 0), self.at(1, 5), "backup")
        for bad in ("garbage\n", "2026-11-22T01:00:00Z 2026-11-22T01:05:00Z Bad_Job ok\n", "2026-11-22T01:05:00Z 2026-11-22T01:00:00Z backup ok\n",
                    "2026-11-22T10:00:00Z 2026-11-22T23:00:00Z backup ok\n", "2026-11-22T01:00:00Z 2026-11-22T01:05:00Z backup maybe\n"):
            self.host.write("/var/lib/polycarpic/state/jobs.log", good + bad)
            l = self.find(self.go(), "backupdb", "prod")
            self.assertTrue(l.startswith("RED  backupdb  prod     "), (bad, l))
            self.assertIn("jobs.log line 2", l, bad)

    def test_backupdb_window_caps_d3_ten_minutes_other_jobs_six_hours(self):  # K9
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(hours=24), -H(minutes=1)))
        self.assertIn("jobs.log line 1", self.find(self.go(), "backupdb", "prod"))
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(hours=7), -H(minutes=1), "backup"))
        self.assertIn("jobs.log line 1", self.find(self.go(), "backupdb", "prod"))
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(hours=5, minutes=59), -H(minutes=1), "backup") + self.window(-H(minutes=19), -H(minutes=10)))
        self.assertTrue(self.find(self.go(), "backupdb", "prod").startswith("OK   backupdb"))

    # ---- POLY-99 R9, T12: the windows and last-upload are root-written; premigration has its own cap
    def test_T12_backupdb_is_red_when_jobs_log_has_group_or_other_write_and_ok_at_root_0644(self):
        for mode in (0o664, 0o646, 0o666, 0o620):
            self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(hours=5), -H(hours=4, minutes=50), "backup-nightly"), mode)
            self.assertEqual(self.find(self.go(), "backupdb", "prod"), line("RED", "backupdb", "prod", "jobs.log is not root-written"), oct(mode))
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(hours=5), -H(hours=4, minutes=50), "backup-nightly"), 0o644)
        self.assertTrue(self.find(self.go(), "backupdb", "prod").startswith("OK   backupdb"))

    def test_T12_a_jobs_log_that_is_a_symlink_is_not_root_written(self):
        p = self.host.p("/var/lib/polycarpic/state/jobs.log")
        os.unlink(str(p))
        target = self.host.write("/var/lib/polycarpic/elsewhere", self.window(-H(hours=5), -H(hours=4, minutes=50), "backup-nightly"))
        os.symlink(str(target), str(p))
        self.assertEqual(self.find(self.go(), "backupdb", "prod"), line("RED", "backupdb", "prod", "jobs.log is not root-written"))

    def test_T12_backup_is_red_when_last_upload_has_group_or_other_write_ok_at_0644(self):
        for mode in (0o664, 0o646, 0o666):
            self.host.write("/var/lib/polycarpic/state/last-upload", "2026-11-22T02:31:00Z\nobject-one\n", mode)
            self.assertEqual(self.find(self.go(), "backup", "prod"), line("RED", "backup", "prod", "last-upload is not root-written"), oct(mode))
        self.host.write("/var/lib/polycarpic/state/last-upload", "2026-11-22T02:31:00Z\nobject-one\n", 0o644)
        self.assertEqual(self.find(self.go(), "backup", "prod"), BACKUP_OK)

    def test_R9_a_premigration_window_is_capped_at_one_hour_a_nightly_window_keeps_six(self):
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(hours=3), -H(hours=1, minutes=59), "backup-premigration"))
        self.assertIn("jobs.log line 1", self.find(self.go(), "backupdb", "prod"))
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(hours=3), -H(hours=2, minutes=1), "backup-premigration"))
        self.assertTrue(self.find(self.go(), "backupdb", "prod").startswith("OK   backupdb"))
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(hours=5, minutes=59), -H(minutes=1), "backup-nightly"))
        self.assertTrue(self.find(self.go(), "backupdb", "prod").startswith("OK   backupdb"))

    def nightly(self, *spans):
        return "".join(self.window(a, b, "nightly") for a, b in spans)

    def test_backupdb_windows_covering_more_than_8_hours_of_24_are_red(self):  # B2: four 5 h lines, each under the 6 h cap
        h = lambda x, m=0: H(hours=x, minutes=m)
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.nightly((-h(23, 40), -h(18, 40)), (-h(17), -h(12)), (-h(11), -h(6)), (-h(5), -h(0, 1))))
        self.assertEqual(self.find(self.go(), "backupdb", "prod"), line("RED", "backupdb", "prod", "jobs.log windows cover 20 h of 24"))

    def test_backupdb_windows_covering_exactly_8_hours_are_ok(self):  # B2 boundary: 2 x (3 h 58 min + 2 min widening)
        h = lambda x, m=0: H(hours=x, minutes=m)
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.nightly((-h(20), -h(16, 2)), (-h(10), -h(6, 2))))
        self.assertTrue(self.find(self.go(), "backupdb", "prod").startswith("OK   backupdb  prod     "))

    def test_backupdb_a_window_nested_inside_another_adds_nothing_and_the_cap_still_bites(self):  # B2' (seceng): true union 9 h 2 min
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.nightly((self.at(0, 0), self.at(5, 59)), (self.at(0, 10), self.at(0, 15)), (self.at(7, 0), self.at(9, 59))))
        self.assertEqual(self.find(self.go(), "backupdb", "prod"), line("RED", "backupdb", "prod", "jobs.log windows cover 9 h of 24"))

    def test_backupdb_overlapping_windows_are_counted_once(self):  # B2: two identical 5 h lines are a union of 5 h 2 min
        h = lambda x, m=0: H(hours=x, minutes=m)
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.nightly((-h(10), -h(5)), (-h(10), -h(5))))
        self.assertTrue(self.find(self.go(), "backupdb", "prod").startswith("OK   backupdb  prod     "))

    def test_backupdb_a_log_that_covers_under_23_hours_is_red_unless_the_container_is_young(self):  # K9
        self.logs = ["%s 2026-11-22 16:30:00.000 UTC [1] LOG:  checkpoint complete" % ts(-H(hours=2, minutes=5))]
        self.assertEqual(self.find(self.go(), "backupdb", "prod"), line("RED", "backupdb", "prod", "postgres log covers only 2 h"))
        self.started = {"postgres": ts(-H(hours=3), "Z")}
        self.assertTrue(self.find(self.go(), "backupdb", "prod").startswith("OK   backupdb"))

    def test_backupdb_a_future_jobs_log_end_is_red(self):  # K8
        self.host.write("/var/lib/polycarpic/state/jobs.log", self.window(-H(minutes=1), H(minutes=30), "backup"))
        self.assertIn("jobs.log line 1", self.find(self.go(), "backupdb", "prod"))

    def test_backupdb_wait_when_postgres_is_not_running_and_red_on_timeout(self):
        self.prod = {"web": ("running", "healthy")}
        self.staging = {}
        l = self.find(self.go(), "backupdb", "prod")
        self.assertTrue(l.startswith("WAIT backupdb  prod     "), l)
        self.assertIn("not running", l)
        self.prod = None
        self.staging = None
        self.timeouts = {("logs", "--timestamps")}
        l = self.find(self.go(), "backupdb", "prod")
        self.assertTrue(l.startswith("RED  backupdb  prod     "), l)
        self.assertIn("timed out", l)

    # ---- slots
    def test_slots_ok_exact_red_names_the_slot_wait_when_postgres_is_down(self):
        self.assertEqual(self.find(self.go(), "slots", "prod"), SLOTS_OK)
        self.slots["prod"] = "leftover\nother\n"
        l = self.find(self.go(), "slots", "prod")
        self.assertTrue(l.startswith("RED  slots     prod     "), l)
        self.assertIn("leftover", l)
        self.assertIn("other", l)
        self.slots["prod"] = ""
        self.prod = {}
        self.staging = {}
        self.assertTrue(self.find(self.go(), "slots", "prod").startswith("WAIT slots     prod     "))

    def test_slots_names_are_pattern_checked_before_printing(self):  # K8
        self.slots["prod"] = "bad\x1b[31mname\n"
        r = self.go()
        self.assertNotIn("\x1b", r.out)
        self.assertIn("?", self.find(r, "slots", "prod"))

    # ---- revokes
    def test_revokes_ok_exact_and_the_status_session_is_read_only_with_literal_signatures(self):  # K10
        r = self.go()
        self.assertEqual(self.find(r, "revokes", "prod"), REVOKES_OK)
        roles = self.host.p(BUNDLE + "/packages/db/sql/roles.sql").read_text()
        sigs = re.findall(r"^REVOKE EXECUTE ON FUNCTION pg_catalog\.(\S+) FROM PUBLIC;$", roles, re.M)
        self.assertEqual(len(sigs), 17)
        calls = [c for c in r.runner.calls if "psql" in c["argv"]]
        self.assertTrue(calls)
        for c in calls:
            self.assertEqual(c["argv"][:14], ["docker", "compose", "-p", "polycarpic-" + ("prod" if "polycarpic-prod" in c["argv"] else "staging"), "exec", "-T", "postgres", "psql", "-U", "postgres", "-d", "polycarpic", "-XAtq", "-v"])
            self.assertEqual(c["argv"][14:], ["ON_ERROR_STOP=1"])
            self.assertTrue(c["stdin"].lstrip().startswith("SET default_transaction_read_only = on"), c["stdin"][:80])
        rev = [c["stdin"] for c in calls if "pg_replication_slots" not in c["stdin"]][0]
        for s in sigs:
            self.assertTrue(("'" + s + "'") in rev or ("'pg_catalog." + s + "'") in rev, "signature not passed as a quoted literal: " + s)

    def test_revokes_plpgsql_open_is_red_naming_it_and_the_fix_line_appears_once_before_the_summary(self):
        self.revokes["prod"] = "open:plpgsql\n"
        r = self.go()
        l = self.find(r, "revokes", "prod")
        self.assertTrue(l.startswith("RED  revokes   prod     "), l)
        self.assertIn("plpgsql", l)
        lines = r.out.splitlines()
        self.assertEqual(lines.count(FIX("prod")), 1)
        self.assertLess(lines.index(FIX("prod")), len(lines) - 1)
        self.assertTrue(lines[-1].startswith("STATUS RED"))

    def test_revokes_one_builtin_executable_by_public_is_red_naming_it(self):
        self.revokes["prod"] = "open:query_to_xml(text,boolean,boolean,text)\n"
        l = self.find(self.go(), "revokes", "prod")
        self.assertTrue(l.startswith("RED  revokes   prod     "), l)
        self.assertIn("query_to_xml", l)

    def test_revokes_a_signature_that_does_not_resolve_is_red_not_found(self):
        self.revokes["prod"] = "missing:query_to_xml(text,boolean,boolean,text)\n"
        l = self.find(self.go(), "revokes", "prod")
        self.assertTrue(l.startswith("RED  revokes   prod     "), l)
        self.assertIn("query_to_xml(text,boolean,boolean,text) not found", l)

    def test_revokes_roles_sql_with_16_revokes_is_red_exact(self):
        f = self.host.p(BUNDLE + "/packages/db/sql/roles.sql")
        text = f.read_text()
        i = text.index("REVOKE EXECUTE ON FUNCTION pg_catalog.")
        j = text.index("\n", i)
        f.write_text(text[:i] + text[j + 1:])
        self.assertEqual(self.find(self.go(), "revokes", "prod"), line("RED", "revokes", "prod", "roles.sql lists 16 built-ins, want 17"))

    def test_revokes_a_signature_with_a_quote_is_red_and_no_psql_runs_for_it(self):  # K10
        f = self.host.p(BUNDLE + "/packages/db/sql/roles.sql")
        f.write_text(f.read_text().replace("pg_catalog.query_to_xml(text,boolean,boolean,text)", "pg_catalog.query_to_xml(text,boolean,boolean,text'); DROP TABLE x; --", 1))
        r = self.go()
        self.assertTrue(self.find(r, "revokes", "prod").startswith("RED  revokes   prod     "))
        self.assertFalse([c for c in r.runner.calls if "psql" in c["argv"] and "DROP TABLE" in (c["stdin"] or "")])
        for c in r.runner.calls:
            if "psql" in c["argv"]:
                self.assertTrue("pg_replication_slots" in c["stdin"] or "ledger.chain_verified" in c["stdin"], "no revokes query may run when roles.sql is unusable")

    def test_revokes_wait_when_postgres_is_not_running(self):
        self.prod = {}
        self.staging = {}
        self.assertTrue(self.find(self.go(), "revokes", "prod").startswith("WAIT revokes   prod     "))

    # ---- POLY-109 ruling §9, addendum 3(c): one line per project; WAIT, unreadable, break, stale, OK in that order; counts and times only
    def ledger_line(self, out, project="prod"):
        self.ledger[project] = out
        return self.find(self.go(), "ledger", project)

    def test_ledger_ok_exact_and_it_reads_in_a_read_only_session(self):
        self.assertEqual(self.ledger_line("2|0|0|%d\n" % VERIFIED_AT), LEDGER_OK)
        asked = [(p, sql) for p, _, sql in self.psql_calls if "ledger.chain_verified" in sql]
        self.assertEqual(sorted(p for p, _ in asked), ["prod", "staging"])
        self.assertTrue(all(sql.startswith("SET default_transaction_read_only = on;") for _, sql in asked))

    def test_ledger_ok_when_no_entity_is_old_enough_to_have_been_checked(self):
        self.assertEqual(self.ledger_line("3|0|0|\n"), line("OK", "ledger", "prod", "3 live entities, none verified yet (all under 8d old)"))
        self.assertEqual(self.ledger_line("0|0|0|\n"), line("OK", "ledger", "prod", "no live entities"))

    def test_ledger_stale_is_red_with_the_counts_and_the_oldest_time(self):
        old = int((NOW - H(days=9)).timestamp())
        self.assertEqual(self.ledger_line("5|2|0|%d\n" % old), line("RED", "ledger", "prod", "2/5 not verified in 8d (oldest 2026-11-13 18:40Z)"))  # addendum 5
        self.assertEqual(self.ledger_line("5|2|0|never\n"), line("RED", "ledger", "prod", "2/5 not verified in 8d (oldest never)"))

    def test_ledger_a_break_is_red_and_wins_over_stale(self):
        self.assertEqual(self.ledger_line("5|2|1|never\n"), line("RED", "ledger", "prod", "1 live entities' last check found a break"))
        self.assertEqual(self.find(self.go(), "ledger", "staging"), line("OK", "ledger", "staging", LEDGER_DETAIL))
        self.assertEqual(self.go().rc, 1)

    def test_ledger_a_failed_or_unparseable_read_is_red_never_ok_and_prints_none_of_it(self):
        """mutant: a psql error or a short line read as zero breaks"""
        cases = [(1, "2|0|0|%d\n" % VERIFIED_AT), "", "\n", "2|0|0\n", "2|0|0|1|9\n", "a|0|0|\n", "2|-1|0|\n", "2|0|0|canary\n", "2|0|0|\n2|0|0|\n"]
        for out in cases:
            with self.subTest(out=out):
                self.ledger["prod"] = out
                r = self.go()
                self.assertEqual(self.find(r, "ledger", "prod"), line("RED", "ledger", "prod", "could not be read"))
                self.assertNotIn("canary", r.out)

    def test_ledger_wait_when_postgres_is_not_running_and_no_query_runs(self):
        self.prod = {}
        r = self.go()
        self.assertEqual(self.find(r, "ledger", "prod"), line("WAIT", "ledger", "prod", "postgres is not running"))
        self.assertFalse([1 for p, _, sql in self.psql_calls if p == "prod" and "ledger.chain_verified" in sql])

    def test_ledger_every_detail_fits_the_56_columns_with_the_widest_values(self):
        old = int((NOW - H(days=999)).timestamp())
        hours = int((NOW - H(hours=47)).timestamp())
        for out in ["999|0|999|%d" % old, "999|999|0|%d" % old, "999|999|0|never", "999|0|0|%d" % old, "999|0|0|%d" % hours, "999|0|0|"]:
            with self.subTest(out=out):
                detail = self.ledger_line(out + "\n")[len(line("OK", "ledger", "prod", "")):]
                self.assertNotIn("\u2026", detail, "the screen cut it")
                self.assertLessEqual(len(detail), 56, detail)


if __name__ == "__main__":
    unittest.main()
