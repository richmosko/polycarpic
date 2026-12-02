# POLY-183 security review (seceng-183)

Reviewed commit: `43146051` (fix). `8aea1064` only ticks a criterion.
Sources: the diff; `infra/caddy/Dockerfile`; `infra/compose/edge.yml`; devops-engineer-183's hand-off and red/green Trivy output; SECURITY §8; INFRA patch rule. The advisory text itself could not be reached (AVD and NVD pages returned nothing, a web search found no record); the only description read is Trivy's title: "BusyBox: Information disclosure via unconfigured HTTP daemon document root" (unmeasured beyond that title).

## 1. The change adds only the fixed packages: PASS

- One existing `RUN apk add --no-cache` line gains three floors: `busybox`, `busybox-binsh`, `ssl_client` `>=1.37.0-r32`. No repository (`-X`/`--repository`), no key, no `--allow-untrusted`, no `|| true`, no new `RUN`, `USER`, `COPY` or capability change. It is in the final stage.
- Side effects: Trivy's package count is 32 before and after, so nothing new was pulled in. `apk info -v` on the green image shows the three at r32 and libcrypto3/libssl3 at 3.5.10-r0, the same as they already were under the existing floor.
- A floor is acceptable for the same reason as the OpenSSL line: Alpine keeps one version per branch, so `=` stops resolving at the next release. A floor only admits a newer build from the same signed branch repository, and every build is scanned before it is signed. `apk` fails the build if a floor cannot be met, so a floor cannot quietly install an older version.
- Static test: it asserts the final stage's apk lines `toEqual([WANT])`, an exact string match. Lowering, removing, reordering or adding any floor turns it red, including busybox and busybox-binsh. The new red case only exercises the ssl_client floor, but the same equality covers the other two. The test would not pass on the fault it guards. It cannot see what apk actually resolves; that is the scan's job, and the scan is authoritative.

## 2. Evidence: ENOUGH TO MERGE

- The scanner is the pinned version (Trivy 0.76.2) with the build's flags. Red before: 3 HIGH, all CVE-2026-140044. Green after: 0 OS and 0 gobinary findings.
- A different database snapshot can only differ by advisories. The `build` run on `main` fails closed: nothing is attested or signed unless Trivy passes (SECURITY §8). So the worst case of the snapshot gap is another red build, never an unscanned image on staging.
- Not run by devops: the `.github` half of `check-pins` (the guard refused it). The diff touches no workflow, so CI's run is enough.

## 3. Exposure of the running edge: NONE REACHABLE; THE TAG CAN WAIT FOR THE MORNING

- The flaw is in BusyBox's `httpd` applet (per Trivy's title): a daemon started without a configured document root serves files it should not. `ssl_client` is the TLS helper for busybox `wget`.
- The edge never runs either. The container runs the base image's `caddy run` command. The compose healthcheck runs `caddy version`. Nothing in the Dockerfile or `edge.yml` runs a shell, `httpd` or `wget` at runtime.
- The container runs as 10010:10010 with a read-only root, `cap_drop: [ALL]` and `no-new-privileges`. Only 80→8080 and 443→8443 are published, and Caddy holds both ports.
- Who could reach it: no one from the internet or the LAN. Someone would first need code execution inside the Caddy container (a Caddy RCE) or host root/docker access. Such an attacker could start `httpd` on a high port, but it would serve only what uid 10010 can already read (`/data`, `/config`, the basic-auth secret). They could already read and exfiltrate all of that directly. So the flaw gives no one anything they don't already have.
- Verdict: the signed `edge-<n>` tag does not need to be cut tonight; the Principal can cut it in the morning. Under INFRA's patch rule (high with a fix: 7 days from 2026-12-02 08:25Z) the latest date is **2026-12-09**. That date holds even though exposure is nil, because the rule is by severity, not reachability.
- One fact from the box would confirm this (unmeasured here; not blocking): `docker top` on the edge Caddy container shows only the `caddy run` process, and `docker inspect` shows Cmd/Entrypoint `caddy run …` with no override.

## 4. SECURITY doc: ONE SENTENCE IS NOW STALE

§8 CI/CD Security, the bullet on base-image upgrades, says: "… with no added repository, no `--allow-untrusted` and no swallowed failure: today `libcrypto3` and `libssl3` at 3.5.9-r2 or later." That is now incomplete. Proposed wording: "today `libcrypto3` and `libssl3` at 3.5.9-r2 or later, and `busybox`, `busybox-binsh` and `ssl_client` at 1.37.0-r32 or later." Not edited: this waits for the lead's word. No control, threat entry or open risk changes.
