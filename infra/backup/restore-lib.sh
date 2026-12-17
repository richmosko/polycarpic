# shellcheck shell=bash
# restore-lib.sh: selection, download, verification, decryption and the throwaway Postgres, shared by restore.sh and drill.sh (POLY-99 R7, R8).
# Sourced, never run. Runs on the laptop: decryption is a local `age -d -i <identity>`; nothing plaintext goes to the box, and nothing is restored
# anywhere but a separate cluster in a container with no network, no capabilities, no bind mount and no secret.
# The caller has set (and `set -euo pipefail; ulimit -c 0; umask 077`): PROG HERE IDENTITY WORK; for the bucket: CRED BUCKET INSTANCE
# [BEFORE (epoch) SETTS]. Functions return a code (3 refused, 4 integrity or replay, 5 the box or bucket refused, 1 failed) and never exit.
# bash 3.2 compatible (macOS): no associative arrays, no mapfile.
# shellcheck disable=SC2034  # the variables below are read by restore.sh and drill.sh, which source this file
set -euo pipefail
umask 077
export LC_ALL=C

LIB=$HERE/backup
b2() { python3 -I "$LIB/b2read.py" "$@"; }
warn() { echo "WARN $*" >&2; }
err() { echo "$PROG: $*" >&2; }
# bytes outside 0x20-0x7E (newline kept) are replaced before anything from the box or the bucket is printed
clean() { tr -c '\040-\176\n' '?'; }
# plain_stream <file>: the file as a stream, gunzipped when it is gzip (the globals and the base are gzip'd before age)
plain_stream() { if [ "$(head -c 2 "$1" | od -An -tx1 | tr -d ' \n')" = 1f8b ]; then gzip -dc "$1"; else cat "$1"; fi; }
sha256f() { if command -v sha256sum > /dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

FAIL_ID=""
DR1_BAD=0 DR2_BAD=0 DR11_BAD=0
R2_DUMP='^(base|dump|globals)-[0-9]{2}-[0-9]{1,20}-[0-9]{8}T[0-9]{6}Z\.age$'
R2_PREM='^(dump|globals)-[0-9]{2}-[0-9]{1,20}-[0-9]{8}T[0-9]{6}Z\.age$'
TS_RE='^[0-9]{8}T[0-9]{6}Z$'
SHA_RE='^[0-9a-f]{64}$'

# ---------------------------------------------------------------- versions: a name with a second version or a hide marker is refused
# VERS holds `ver <label> <key> <fileId> <action> <uploadMs> <iso>` lines for every version of every chosen object.
# A version's `sibling yes|no`: its bytes against the name's sibling (the refused path only, so the cost is rare)
version_sibling() { # key fileId -> yes|no
  local skey=$1.sha256 sfid want got
  case "$1" in *.sha256) echo no; return ;; esac
  sfid=$(awk -v k="$skey" '$3 == k && $5 == "upload" { print $6 " " $4 }' "$VERS" | sort -n | tail -1 | cut -d' ' -f2)
  [ -n "$sfid" ] || { echo no; return; }
  b2 get --credential "$CRED" --bucket "$BUCKET" --file-id "$sfid" --out "$WORK/s-$sfid-$2" > /dev/null 2>&1 || { echo no; return; }
  b2 get --credential "$CRED" --bucket "$BUCKET" --file-id "$2" --out "$WORK/v-$2" > /dev/null 2>&1 || { echo no; return; }
  want=$(head -c 200 "$WORK/s-$sfid-$2" | awk '{ print $1; exit }')
  got=$(sha256f "$WORK/v-$2")
  rm -f "$WORK/s-$sfid-$2" "$WORK/v-$2"
  if [ "$got" = "$want" ]; then echo yes; else echo no; fi
}
list_versions() { # key
  local fid act ms iso
  awk -v k="$1" '$3 == k { print $4, $5, $6, $7 }' "$VERS" | while read -r fid act ms iso; do
    if [ "$act" = hide ]; then echo "version $fid $iso $1 sibling no hide marker"; else echo "version $fid $iso $1 sibling $(version_sibling "$1" "$fid")"; fi
  done | clean >&2
}
# accepted_version <key>: one of the --accept-version fileIds belongs to this key's versions -> ACCEPTED_FID
accepted_version() {
  local a
  for a in ${ACCEPT:-}; do
    if awk -v k="$1" -v f="$a" '$3 == k && $4 == f && $5 == "upload" { found = 1 } END { exit !found }' "$VERS"; then
      ACCEPTED_FID=$a
      echo "$a" >> "$WORK/accepted-used"
      warn "accepting version $a of $(basename "$1")"
      return 0
    fi
  done
  return 1
}
# one_version <key>: sets FID to the newest upload version, or returns 3 after listing every version
one_version() {
  local n act
  n=$(awk -v k="$1" '$3 == k { c++ } END { print c + 0 }' "$VERS")
  if [ "$n" = 0 ]; then err "$(basename "$1") is not in the bucket"; return 4; fi
  if [ "$n" -gt 1 ] && accepted_version "$1"; then FID=$ACCEPTED_FID; FAIL_ID=''; return 0; fi
  FAIL_ID=DR1
  [ "$n" -le 1 ] || { list_versions "$1"; err "$(basename "$1") has more than one version or a hide marker: pick the time with --before, or name one with --accept-version <fileId>"; DR1_BAD=1; [ "${NONFATAL:-0}" = 1 ] || return 3; } # T10
  act=$(awk -v k="$1" '$3 == k { a = $5 } END { print a }' "$VERS")
  if [ "$act" = hide ] && [ "$n" = 1 ]; then list_versions "$1"; err "$(basename "$1") is hidden"; DR1_BAD=1; return 3; fi
  FID=$(awk -v k="$1" '$3 == k && $5 == "upload" { print $6 " " $4 }' "$VERS" | sort -n | tail -1 | cut -d' ' -f2)
  [ -n "$FID" ] || { err "no upload version of $(basename "$1")"; return 3; }
  FAIL_ID=''
}

# list_bucket: the records into RECS; a key the bucket holds that fails the grammar is counted (STRAY_N), never used
list_bucket() {
  local rc=0
  b2 list --credential "$CRED" --bucket "$BUCKET" --instance "$INSTANCE" > "$RECS" 2> "$WORK/list.err" || rc=$?
  grep -v '^stray ' "$WORK/list.err" >&2 || true
  STRAY_N=$(sed -n 's/^stray \([0-9][0-9]*\)$/\1/p' "$WORK/list.err" | tail -1)
  STRAY_N=${STRAY_N:-0}
  if [ "$STRAY_N" != 0 ]; then warn "$STRAY_N stray objects in the bucket"; fi
  return "$rc"
}

# ---------------------------------------------------------------- bucket selection
bucket_select() { # nightly set -> SET_TS SET_SYS SET_M; VERS; RECS
  local now out rc=0
  RECS=$WORK/records; VERS=$WORK/versions
  list_bucket || return $?
  now=$(date -u +%s)
  out=$(b2 choose --now "$now" ${BEFORE:+--before "$BEFORE"} ${SETTS:+--set "$SETTS"} < "$RECS") || rc=$?
  if [ "$rc" != 0 ]; then
    printf '%s\n' "$out" | clean >&2
    [ "$rc" != 3 ] || err "selection refused"
    return "$rc"
  fi
  : > "$VERS"
  printf '%s\n' "$out" | grep '^ver ' > "$VERS" || true
  read -r _ SET_TS SET_SYS SET_M _ <<< "$(printf '%s\n' "$out" | grep '^set ')"
  if ! { [[ $SET_TS =~ $TS_RE ]] && [[ $SET_SYS =~ ^[0-9]{1,20}$ ]] && [[ $SET_M =~ ^[0-9]{2}$ ]]; }; then err "bad set from the bucket"; return 5; fi
  return 0
}

# fetch_object <dir> <name>: the newest (only) version and its sibling, downloaded by fileId; the sibling must match. -> OBJ_FILE (ciphertext)
fetch_object() {
  local key="$INSTANCE/$SET_M/$1/$2" sfid fid want got
  one_version "$key" || return $?
  fid=$FID
  one_version "$key.sha256" || return $?
  sfid=$FID
  b2 get --credential "$CRED" --bucket "$BUCKET" --file-id "$fid" --out "$WORK/$fid" || return $?
  b2 get --credential "$CRED" --bucket "$BUCKET" --file-id "$sfid" --out "$WORK/$sfid" || return $?
  want=$(head -c 200 "$WORK/$sfid" | awk '{ print $1; exit }')
  got=$(sha256f "$WORK/$fid")
  if [ "$got" != "$want" ]; then
    FAIL_ID=DR2; DR2_BAD=1; err "$2 does not match its sha256 sibling"
    [ "${NONFATAL:-0}" = 1 ] || return 4
  fi
  OBJ_FILE=$WORK/$fid
  OBJ_FID=$fid
  echo "$2" | sed 's/-.*//' | tr -d '\n' >> "$WORK/report-objects"
  printf ' %s %s %s\n' "$SET_TS" "$(awk -v f="$fid" '$4 == f { print $7; exit }' "$VERS")" "$want" >> "$WORK/report-objects"
}

decrypt() { # in out: a local age process, the identity by path only
  age -d -i "$IDENTITY" -o "$2" "$1" || { FAIL_ID=DR11; err "cannot decrypt $(basename "$1")"; return 4; }
}

# check_time <kind base|dump> <decrypted file> <TS> <seconds after TS the archive may be taken>
check_time() {
  local out
  out=$(b2 check-time --kind "$1" --file "$2" --ts "$3" --before "$4" 2>&1) || {
    FAIL_ID=DR11; DR11_BAD=1; printf '%s\n' "$out" | clean >&2
    [ "${NONFATAL:-0}" = 1 ] && return 0
    return 4
  }
  CHECKED_WAL=${out##* }
}

# prepare_dump <nightly|premigration>-style inputs from the bucket: DUMP_PLAIN GLOBALS_PLAIN (decrypted), replay-checked
prepare_dump() {
  local d g
  d="dump-$SET_M-$SET_SYS-$SET_TS.age"; g="globals-$SET_M-$SET_SYS-$SET_TS.age"
  fetch_object dump "$d" || return $?
  OBJ_DUMP=$OBJ_FILE; FID_DUMP=$OBJ_FID
  fetch_object dump "$g" || return $?
  OBJ_GLOBALS=$OBJ_FILE
  decrypt "$OBJ_DUMP" "$OBJ_DUMP.dec" || return $?
  decrypt "$OBJ_GLOBALS" "$OBJ_GLOBALS.dec" || return $?
  check_time dump "$OBJ_DUMP.dec" "$SET_TS" 10800 || return 4 # T17
  DUMP_PLAIN=$OBJ_DUMP.dec; GLOBALS_PLAIN=$OBJ_GLOBALS.dec
}

# prepare_base: the base, then every WAL version of the same system id from the base's start on. BASE_PLAIN, WAL_LIST (file of "<segment name> <plain path>")
prepare_base() {
  local b start key name seg fid sibling
  b="base-$SET_M-$SET_SYS-$SET_TS.age"
  fetch_object dump "$b" || return $?
  decrypt "$OBJ_FILE" "$OBJ_FILE.dec" || return $?
  BASE_PLAIN=$OBJ_FILE.dec
  check_time base "$BASE_PLAIN" "$SET_TS" 600 || return 4 # T17b
  start=${CHECKED_WAL:-}
  # WAL records of this system id, in the same cutoff as the set
  awk -v p="$INSTANCE/$SET_M/wal/wal-$SET_M-$SET_SYS-" -v cut="${BEFORE:-0}" 'index($5, p) == 1 && (cut == 0 || $3 <= cut * 1000) { print "ver wal " $5 " " $1 " " $2 " " $3 " " $4 }' "$RECS" >> "$VERS"
  WAL_LIST=$WORK/wal-list; : > "$WAL_LIST"
  NEWEST_WAL=''
  awk '$3 ~ /\/wal\// && $3 !~ /\.sha256$/ { print $3 }' "$VERS" | sort -u > "$WORK/wal-keys"
  while read -r key; do
    name=${key##*/}; seg=${name#wal-"$SET_M-$SET_SYS-"}; seg=${seg%.age}
    if [[ ${seg:0:24} < $start ]] && [[ $seg != *.history ]]; then continue; fi
    one_version "$key" || return $?
    fid=$FID
    one_version "$key.sha256" || return $?
    sibling=$FID
    b2 get --credential "$CRED" --bucket "$BUCKET" --file-id "$fid" --out "$WORK/$fid" || return $?
    b2 get --credential "$CRED" --bucket "$BUCKET" --file-id "$sibling" --out "$WORK/$sibling" || return $?
    if [ "$(sha256f "$WORK/$fid")" != "$(head -c 200 "$WORK/$sibling" | awk '{ print $1; exit }')" ]; then
      FAIL_ID=DR2; DR2_BAD=1; err "$name does not match its sha256 sibling"
      [ "${NONFATAL:-0}" = 1 ] || return 4
    fi
    decrypt "$WORK/$fid" "$WORK/$fid.dec" || return $?
    echo "$seg $WORK/$fid.dec" >> "$WAL_LIST"
  done < "$WORK/wal-keys"
  sort -o "$WAL_LIST" "$WAL_LIST"
  NEWEST_WAL=$(awk '$1 !~ /\./ { print $1 }' "$WAL_LIST" | tail -1)
  return 0
}

# ---------------------------------------------------------------- the throwaway Postgres
scratch_image() {
  IMAGE=$(sed -n 's/^FROM \([^ ]*\).*/\1/p' "$HERE/postgres/Dockerfile" | head -1)
  [[ $IMAGE =~ ^postgres:[0-9A-Za-z.-]+@sha256:[0-9a-f]{64}$ ]] || { err "infra/postgres/Dockerfile has no digest-pinned FROM line"; return 1; }
}
HOURS=${HOURS:-8}
# scratch_warn_existing: a forgotten scratch holds a decrypted ledger, so every run says when one is still there
scratch_warn_existing() {
  local n
  n=$(docker ps -aq --filter label=polycarpic.restore=scratch 2> /dev/null | wc -l | tr -d ' ')
  if [ "${n:-0}" != 0 ]; then warn "$n scratch container(s) from earlier restores still exist; restore.sh --cleanup removes them"; fi
  return 0
}
scratch_cleanup() {
  local ids n
  ids=$(docker ps -aq --filter label=polycarpic.restore=scratch)
  n=$(printf '%s\n' "$ids" | grep -c . || true)
  if [ "$n" != 0 ]; then printf '%s\n' "$ids" | xargs docker rm -f -v > /dev/null; fi
  echo "removed $n scratch container(s)"
}
scratch_start() { # -> SC; the container removes itself, with its writable layer, when the sleep ends
  SC=polycarpic-restore-$$-$RANDOM
  docker run -d --rm --name "$SC" --label polycarpic.restore=scratch --network none --cap-drop ALL --security-opt no-new-privileges \
    --user 999:999 --pids-limit 512 --memory 2g --entrypoint sleep "$IMAGE" "$((HOURS * 3600))" > /dev/null || { err "cannot start the scratch container"; return 1; }
  SCRATCHES="${SCRATCHES:-} $SC"
}
# The server's output goes to a file in the scratch container, so that a failed start can be explained.
scratch_postgres() { docker exec -d "$SC" sh -c 'exec postgres -D /tmp/pgdata -c listen_addresses= > /tmp/postgres.log 2>&1'; }
scratch_wait() { # up to 180 s for a connection that is not in recovery
  local _i
  for _i in $(seq 1 90); do
    if [ "$(docker exec "$SC" psql -U postgres -X -tA -c 'select pg_is_in_recovery()' 2> /dev/null || true)" = f ]; then return 0; fi
    sleep 2
  done
  err "the scratch Postgres did not become ready"
  # the server's own messages only: a line that carries DETAIL, STATEMENT or CONTEXT, which can hold row data, is not printed
  docker exec "$SC" cat /tmp/postgres.log 2> /dev/null | { grep -E ' (LOG|WARNING|ERROR|FATAL|PANIC):  ' || true; } | tail -n 20 | clean >&2 || true
  return 1
}
scratch_rm() { local c; for c in $SCRATCHES; do docker rm -f -v "$c" > /dev/null 2>&1 || true; done; }

# restore_dump: globals first, then the whole dump (never --data-only: app.session_handle comes with session). Both enter by stdin.
restore_dump() { # -> SC with the database `polycarpic`
  scratch_start || return 1
  docker exec "$SC" initdb -D /tmp/pgdata -U postgres --auth=trust > /dev/null || { err "initdb failed in the scratch container"; return 1; }
  scratch_postgres || return 1
  scratch_wait || return 1
  plain_stream "$GLOBALS_PLAIN" | docker exec -i "$SC" psql -U postgres -X -q -f - > /dev/null 2>&1 || true # roles that exist already (postgres) are not an error
  docker exec -i "$SC" pg_restore -U postgres --create -d postgres < "$DUMP_PLAIN" || { err "pg_restore failed"; return 1; }
}

# restore_base: the base tar, the WAL by restore_command, recovery.signal; waits until the cluster has replayed and promoted.
restore_base() { # -> SC
  local seg path
  scratch_start || return 1
  docker exec "$SC" sh -c 'mkdir -m 0700 /tmp/pgdata /tmp/wal' || return 1
  gzip -dc "$BASE_PLAIN" | docker exec -i "$SC" tar -xf - -C /tmp/pgdata || { err "cannot unpack the base"; return 1; }
  while read -r seg path; do
    [[ $seg =~ ^[0-9A-F]{8}(\.history|[0-9A-F]{16}(\.[0-9A-F]{8}\.backup|\.partial)?)$ ]] || { err "bad WAL name"; return 1; }
    gzip -dc "$path" | docker exec -i "$SC" sh -c "cat > /tmp/wal/$seg" || return 1
  done < "$WAL_LIST"
  docker exec "$SC" sh -c "touch /tmp/pgdata/recovery.signal && echo \"restore_command = 'cp /tmp/wal/%f %p'\" >> /tmp/pgdata/postgresql.auto.conf" || return 1
  scratch_postgres || return 1
  scratch_wait || return 1
}

scratch_report() {
  local end
  end=$(date -u -d "+$HOURS hours" +%Y-%m-%dT%H:%M:%SZ 2> /dev/null || date -u -v+"${HOURS}"H +%Y-%m-%dT%H:%M:%SZ)
  echo "this scratch removes itself at $end (--hours $HOURS); remove it and any other now with: restore.sh --cleanup"
  echo "scratch container: $SC"
  echo "connect: docker exec -it $SC psql -U postgres"
}

# The drill's ledger checks (POLY-107, security-conditions R15/R15a), in restore-lib.sh so drill.sh and the tests can source it (which plant a database in a
# running Postgres container and call ledger_check on it; LEDGER_DB names the database, default polycarpic). No side effects on sourcing.
# The caller defines `res <PASS|FAIL|SKIP> <id> <text>`, which writes the result line.
#   ledger_exists <container>                       prints 1 when any of the four ledger tables is in public, else 0
#   ledger_check <dump|base> <container>            one DR9 line
#   restore_point <container> <T> <why>             the one DR4 line
#   chain_check <dump|base> <container>             one DR12 line: the hash chain, recomputed by the verifier SQL of THIS checkout
#                                                   (verify.sql when the instance has the link table, verify-v1.sql when it predates it)

# ---- the ledger checks (POLY-107, security-conditions R15/R15a): DR9 on each restored instance as postgres (RLS does not hide rows), DR12 the hash chain.
LEDGER_TABLES='journal_entry journal_line ledger_account entity_journal_counter'
# Query tags (POLY-190 C4): every query of ledger_check, chain_check, restore_point and replay_segment starts with a unique `/* <tag> */`, so
# that tests can pick one call out without matching its text. ledger_check: L0M missing tables, L1 balance, L1L its entry ids, L2 trial balance,
# L3N numbering, L3C no counter row, L3S counter out of step, L3T tombstoned, L3A tombstoned accounts, L4M migration count, L4V link table,
# L4T trigger modes, L4X unlisted triggers, L4F L4O feed ranges, L0E L0J L0I counts, L0N newest entry. chain_check: DR12L, DR12E, DR12V.
# restore_point: DR4R.
LEDGER_TABLES='journal_entry journal_line ledger_account entity_journal_counter'
# The drill's and the deploy gate's ONE trigger list (POLY-190 C10) is always-triggers.txt: every ENABLE ALWAYS trigger in the catalog
# (POLY-109 §7), one `<schema>.<table>:<trigger>` a line; tests/db/drill-trigger-list.test.ts holds it equal to pg_trigger. A trigger added after
# the untagged ones carries @<n>, the migration count that adds it (POLY-223 A2.2): DR9 requires it only of an instance whose migration record
# holds at least n migrations; an untagged entry is always required. A later loop that adds an ALWAYS trigger tags it the same way.
# read_trigger_list <file>: LEDGER_TRIGGERS, space-joined. An absent or empty file, or a blank, CR, comment, repeated or badly formed line, is 1.
read_trigger_list() {
  local file=$1 line all='' seen=' ' re='^(public|app)\.[a-z0-9_]+:[a-z0-9_]+(@[0-9]+)?$'
  LEDGER_TRIGGERS=''
  [ -f "$file" ] && [ -r "$file" ] || return 1
  while IFS= read -r line || [ -n "$line" ]; do
    [[ $line =~ $re ]] || return 1
    case "$seen" in *" ${line%@*} "*) return 1 ;; esac
    seen="$seen${line%@*} "; all="${all:+$all }$line"
  done < "$file"
  [ -n "$all" ] || return 1
  LEDGER_TRIGGERS=$all
}
read_trigger_list "$LIB/always-triggers.txt" || LEDGER_TRIGGERS='' # an unreadable list is `L4 could not be read`
# ledger_exists <container>: 1 when any ledger table is in the catalog
ledger_exists() { # an unreadable catalog counts as "a ledger is there", so a broken instance never reads as an empty one
  local out
  out=$(docker exec -i "$1" psql -U postgres -X -tA -d "${LEDGER_DB:-polycarpic}" -c "/* LEX */ select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname in ('journal_entry','journal_line','ledger_account','entity_journal_counter')") || { echo 1; return; }
  case "$out" in 0) echo 0 ;; *) echo 1 ;; esac
}
# ledger_check <dump|base> <container>: one DR9 line for the instance; L0 to L4. The restore point is DR4's (restore_point), not DR9's.
ledger_check() {
  local inst=$1 c=$2 mode bad='' P0='' P1='' P2='' P3='' P4='' U1=0 U2=0 U3=0 U4=0 missing n e entries lines k tb want t m newest note=''
  # q never fails the shell: a psql or docker error is the text ?ERR, and each consumer turns it into its own "could not be read" part (a drill under set -e must still print its DR9 line)
  q() { docker exec -i "$c" psql -U postgres -X -tA -d "${LEDGER_DB:-polycarpic}" -c "$1" || echo '?ERR'; }
  # part <n> <text>: adds a part to sub-check n; unread <n>: sub-check n could not be read, which replaces all of its parts
  part() { case "$1" in 0) P0=${P0:+$P0; }$2 ;; 1) P1=${P1:+$P1; }$2 ;; 2) P2=${P2:+$P2; }$2 ;; 3) P3=${P3:+$P3; }$2 ;; 4) P4=${P4:+$P4; }$2 ;; esac; }
  unread() { case "$1" in 1) U1=1 ;; 2) U2=1 ;; 3) U3=1 ;; 4) U4=1 ;; esac; }
  # chk <label> <sql> <format with %s for the count>: a count other than 0 adds the part; an unreadable one marks the sub-check unreadable
  chk() { local n; n=$(q "$2"); case "$n" in '' | *[!0-9]*) unread "${1#L}" ;; 0) ;; *) part "${1#L}" "${3//%s/$n}" ;; esac; }
  missing=$(q "/* L0M */ select concat_ws(', ', $(for t in $LEDGER_TABLES; do printf "case when to_regclass('public.%s') is null then 'public.%s' end, " "$t" "$t"; done | sed 's/, $//'))")
  if [ "$missing" = '?ERR' ]; then res FAIL DR9 "$inst: L0 could not be read; newest entry unknown"; return; fi
  if [ -n "$missing" ]; then res FAIL DR9 "$inst: the restored database has no $missing, so there is nothing to check"; return; fi
  chk L1 "/* L1 */ select count(*) from (select e.id from public.journal_entry e left join public.journal_line l on l.entry_id = e.id group by e.id having count(l.id) < 2 or sum(l.base_amount) <> 0) x" 'L1 %s entries do not balance or have fewer than two lines'
  if [ -n "$P1" ]; then
    q "/* L1L */ select e.id from public.journal_entry e left join public.journal_line l on l.entry_id = e.id group by e.id having count(l.id) < 2 or sum(l.base_amount) <> 0" >&2
  fi
  chk L2 "/* L2 */ select count(*) from (select entity_id from public.journal_line group by entity_id having sum(base_amount) <> 0) x" 'L2 %s entities have a non-zero trial balance'
  chk L3 "/* L3N */ select count(*) from (select entity_id from public.journal_entry group by entity_id having min(journal_number) <> 1 or max(journal_number) <> count(*) or count(distinct journal_number) <> count(*)) x" 'L3 numbers are not 1..n without a gap in %s entities'
  chk L3 "/* L3C */ select count(*) from public.entity en where en.purged_at is null and not exists (select 1 from public.entity_journal_counter k where k.entity_id = en.id)" 'L3 %s live entities have no counter row'
  chk L3 "/* L3S */ select count(*) from public.entity_journal_counter k join public.entity en on en.id = k.entity_id where en.purged_at is null and k.last_number <> coalesce((select max(journal_number) from public.journal_entry j where j.entity_id = k.entity_id), 0)" 'L3 the counter is not in step with the newest number in %s entities'
  chk L3 "/* L3T */ select count(*) from public.entity en where en.purged_at is not null and (exists (select 1 from public.entity_journal_counter k where k.entity_id = en.id) or exists (select 1 from public.journal_entry j where j.entity_id = en.id) or exists (select 1 from public.journal_line l where l.entity_id = en.id))" 'L3 %s tombstoned entities hold a counter row or journal rows'
  # D3 (POLY-190 C2): a tombstone's accounts are information, never a failure
  n=$(q "/* L3A */ select count(*) from public.ledger_account a join public.entity en on en.id = a.entity_id where en.purged_at is not null")
  case "$n" in '' | *[!0-9]*) unread 3 ;; 0) ;; *) note="; tombstoned entities hold $n accounts (information)" ;; esac
  # L4: ONE query for the whole list (one `docker exec` a trigger cost seconds a check). to_regclass: a missing table reads `absent`, not an
  # unreadable L4. The answer must be exactly one `<schema.table:trigger>|<mode>` line a listed trigger, in the list's order, each mode a known one:
  # anything else, a line short or a line over, is "could not be read".
  # A2.2, A2.3: the instance's migration count picks the required entries, and it must agree with the schema of chain version 2 (migration 59).
  local migs linked req='' K=0 files=0 unlisted='' skipped='' extra f
  migs=$(q "/* L4M */ select count(*) from drizzle.__drizzle_migrations")
  linked=$(q "/* L4V */ select to_regclass('public.journal_entry_original') is not null")
  k=0; missing=''; n=0; m=''
  case "$migs" in '' | *[!0-9]*) unread 4; linked='' ;; esac
  if [ -z "$LEDGER_TRIGGERS" ]; then unread 4; linked=''; fi
  case "$linked" in
    t | f)
      if [ "$linked" = t ] && [ "$migs" -lt 59 ]; then part 4 "L4 the migration record ($migs) and the schema disagree (journal_entry_original present)"; fi
      if [ "$linked" = f ] && [ "$migs" -ge 59 ]; then part 4 "L4 the migration record ($migs) and the schema disagree (journal_entry_original absent)"; fi
      for t in $LEDGER_TRIGGERS; do
        case "$t" in *@*) [ "${t##*@}" -le "$migs" ] || continue; t=${t%@*} ;; esac
        req="${req:+$req }$t"; K=$((K + 1))
      done
      for t in $req; do n=$((n + 1)); m="${m:+$m, }($n, '${t%%:*}', '${t#*:}')"; done
      local rows row
      rows=$(q "/* L4T */ select v.tb || ':' || v.tg || '|' || coalesce((select tgenabled::text from pg_trigger where tgrelid = to_regclass(v.tb) and tgname = v.tg and not tgisinternal), 'absent') from (values $m) v(i, tb, tg) order by v.i")
      {
        for t in $req; do
          want=${t#*:}; tb=${t%%:*}
          IFS= read -r row || row=''
          case "$row" in "$t|"*) mode=${row#"$t|"} ;; *) mode='' ;; esac
          case "$mode" in
            A) k=$((k + 1)) ;;
            D | O | R | absent) missing="${missing:+$missing, }${tb#public.}.$want (mode $mode)" ;;
            *) unread 4 ;;
          esac
        done
        if IFS= read -r row; then unread 4; fi
      } <<< "$rows"
      # D5 (POLY-190 C3): a trigger the list does not name, on a ledger table or ENABLE ALWAYS anywhere. Only an instance at the checkout's own
      # migration count is judged: an older restore still holds triggers that a later migration dropped. The list is pattern-checked above.
      for f in "$HERE"/../packages/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do [ ! -f "$f" ] || files=$((files + 1)); done
      if [ "$files" = 0 ]; then unread 4
      elif [ "$migs" != "$files" ]; then skipped="; unlisted-trigger check not run (migrations: $migs of $files)"
      else
        extra=''
        for t in $LEDGER_TRIGGERS; do extra="${extra:+$extra }${t%@*}"; done
        unlisted=$(q "/* L4X */ select coalesce(string_agg(x.tb || '.' || x.tg || ' (mode ' || x.mode || ')', ', ' order by x.tb, x.tg), '-') from (select case when n.nspname = 'public' then c.relname::text else n.nspname || '.' || c.relname end as tb, t.tgname::text as tg, t.tgenabled::text as mode from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname in ('public', 'app') and (t.tgenabled = 'A' or (n.nspname = 'public' and c.relname in ('journal_entry', 'journal_line', 'ledger_account', 'entity_journal_counter', 'journal_chain', 'journal_entry_original'))) and (n.nspname || '.' || c.relname || ':' || t.tgname) <> all (string_to_array('$extra', ' '))) x")
        case "$unlisted" in
          -) ;;
          *' (mode '?')') part 4 "L4 a trigger not on the list is on a ledger table: $unlisted" ;;
          *) unread 4 ;;
        esac
      fi
      ;;
    *) unread 4 ;;
  esac
  if [ -n "$missing" ]; then part 4 "L4 a ledger trigger is missing or not ENABLE ALWAYS: $missing"; fi
  # POLY-220 (seceng 7.3): no custodial account holds two current open feed ranges or two that overlap (a restore of a dump older than 0055 has none to read).
  local feeds ov
  feeds=$(q "/* L4F */ select to_regclass('public.custodial_feed_current') is not null")
  case "$feeds" in
    t) ov=$(q "/* L4O */ select count(distinct a.custodial_account_id) from public.custodial_feed_current a join public.custodial_feed_current b on b.entity_id = a.entity_id and b.custodial_account_id = a.custodial_account_id and b.id <> a.id where (a.ends_on is null and b.ends_on is null) or (a.ends_on is distinct from a.starts_on and b.ends_on is distinct from b.starts_on and a.starts_on < coalesce(b.ends_on, 'infinity'::date) and b.starts_on < coalesce(a.ends_on, 'infinity'::date))")
       case "$ov" in 0) ;; '' | *[!0-9]*) unread 4 ;; *) part 4 "L4 $ov custodial accounts hold overlapping or two open feed ranges" ;; esac ;;
    f) ;;
    *) unread 4 ;;
  esac
  e=$(q "/* L0E */ select count(*) from public.entity where purged_at is null"); entries=$(q "/* L0J */ select count(*) from public.journal_entry"); lines=$(q "/* L0I */ select count(*) from public.journal_line")
  local counts_bad=0
  case "$e/$entries/$lines" in *[!0-9/]* | */ | *//* | /*) counts_bad=1; part 0 "L0 could not be read" ;; esac
  # information only (POLY-190 C1): a quiet or empty ledger is not a fault
  newest=$(q "/* L0N */ select coalesce(to_char(max(created_at) at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), 'none') from public.journal_entry")
  case "$newest" in none | [0-9]*Z) ;; *) newest=unknown; [ "$counts_bad" = 1 ] || part 0 "L0 could not be read" ;; esac
  # assemble in order L0 to L4; an unreadable sub-check shows once and replaces its parts
  for t in 0 1 2 3 4; do
    case "$t" in 0) n=$P0 ; mode=0 ;; 1) n=$P1; mode=$U1 ;; 2) n=$P2; mode=$U2 ;; 3) n=$P3; mode=$U3 ;; 4) n=$P4; mode=$U4 ;; esac
    if [ "$mode" = 1 ]; then n="L$t could not be read"; fi
    if [ -n "$n" ]; then bad="${bad:+$bad; }$n"; fi
  done
  if [ -n "$bad" ]; then res FAIL DR9 "$inst: $bad; newest entry $newest$note"
  else res PASS DR9 "$inst: $e entities, $entries entries, $lines lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, $k of $K ledger triggers armed (migrations: $migs); newest entry $newest$skipped$note"; fi
}

# DR12 (POLY-109 §7): the SQL comes from this checkout and runs as postgres, never the restored database's app.verify_chain, which a tampered dump
# would carry. search_path is empty, so nothing the restored database holds can stand in for a built-in. Counts and break codes only: no entity id,
# number or ledger content is printed. POLY-223 §6: the file is picked per instance by the link table of chain version 2. An instance without it
# predates version 2 and runs the frozen verify-v1.sql, which reports any version-2 row there as unknown_alg (A1.3); the PASS line names the file.
CHAIN_SQL_V2=$HERE/../packages/ledger/chain/verify.sql
CHAIN_SQL_V1=$HERE/../packages/ledger/chain/verify-v1.sql
chain_check() {
  local inst=$1 c=$2 sql='' ids id out n=0 rows=0 broken=0 entries=0 codes='' verdict count unread="$1: the chain could not be read" linked file chain_sql
  linked=$(docker exec -i "$c" psql -U postgres -X -tA -v ON_ERROR_STOP=1 -d "${LEDGER_DB:-polycarpic}" -c "/* DR12L */ select to_regclass('public.journal_entry_original') is not null") || { res FAIL DR12 "$unread"; return; }
  case $linked in
    t) chain_sql=$CHAIN_SQL_V2 ;;
    f) chain_sql=$CHAIN_SQL_V1 ;;
    *) res FAIL DR12 "$unread"; return ;;
  esac
  file=${chain_sql##*/}
  # before the chain is read, and never a shell error (R9)
  if [ -f "$chain_sql" ] && [ -r "$chain_sql" ]; then sql=$(cat "$chain_sql" 2> /dev/null) || sql=''; fi
  if [ -z "$sql" ]; then res FAIL DR12 "$unread (verifier file missing)"; return; fi
  ids=$(docker exec -i "$c" psql -U postgres -X -tA -v ON_ERROR_STOP=1 -d "${LEDGER_DB:-polycarpic}" -c "/* DR12E */ select id from public.entity where purged_at is null order by id") || { res FAIL DR12 "$unread"; return; }
  for id in $ids; do
    [[ $id =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || { res FAIL DR12 "$unread"; return; }
    n=$((n + 1))
  done
  out=$({
    printf '%s\n' "/* DR12V */" "SET default_transaction_read_only = on;" "SET search_path = '';" "SET TimeZone = 'UTC';" "SET DateStyle = 'ISO, YMD';" "PREPARE dr12(uuid) AS"
    printf '%s\n;\n' "$sql" # the file has no semicolon; the newline keeps a closing comment from swallowing this one
    for id in $ids; do printf "EXECUTE dr12('%s');\n" "$id"; done
  } | docker exec -i "$c" psql -U postgres -X -tAq -v ON_ERROR_STOP=1 -d "${LEDGER_DB:-polycarpic}" -f -) || { res FAIL DR12 "$unread"; return; }
  # one row per live entity: <entity_id>|<verdict>|<journal_number>|<entries>; anything else is unreadable, never a pass
  while IFS='|' read -r id verdict _ count; do
    [ -n "$id" ] || continue
    [[ $verdict =~ ^[a-z_]+$ && $count =~ ^[0-9]+$ ]] || { res FAIL DR12 "$unread"; return; }
    rows=$((rows + 1)); entries=$((entries + count))
    if [ "$verdict" != ok ]; then broken=$((broken + 1)); codes="$codes$verdict"$'\n'; fi
  done <<< "$out"
  if [ "$rows" != "$n" ]; then res FAIL DR12 "$unread"; return; fi
  if [ "$broken" = 0 ]; then res PASS DR12 "$inst: $n entities, $entries entries chained and verified ($file)"; return; fi
  codes=$(printf '%s' "$codes" | sort | uniq -c | awk '{ printf "%s%s x%d", sep, $2, $1; sep = ", " }')
  res FAIL DR12 "$inst: $broken of $n entities break ($codes)"
}

# ---------------------------------------------------------------- DR4 (POLY-190 C1, seceng S1 to S3)
# The evidence of the restore point is taken from inside the WAL the base replayed, on the promoted instance: never from object names or upload
# times. A systemd timer commits an empty transaction each minute (backup/systemd/polycarpic-walbeat), so an idle box still carries a recent
# commit time.
# restore_point <container, empty when the base did not recover> <T UTC ISO> <why>: writes the one DR4 line with `res`, its FAIL parts in order.
# It reads NEWEST_WAL (the newest segment chosen), LISTED_WAL (the newest listed) and postgres/postgresql.prod.conf, and nothing else.
#   - where replay ended: the last replayed record's segment (log and segment number; the timeline changes at promotion) is the newest listed.
#     A segment missing from the middle of the set ends recovery early and the base still promotes; this needs no clock.
#   - when it ended: T - W <= R <= T + 5 min, both edges inclusive, R the last replayed commit and W archive_timeout + 5 min.
restore_point() {
  local c=$1 t=$2 why=$3 conf=$HERE/postgres/postgresql.prod.conf line='' v='' w=0 row state='' r='' mfl='' mce='' dir='' seg='' parts='' tail=''
  local unreadable='the restore point could not be read' re='^archive_timeout = ([0-9]{1,4})$'
  if [ -z "$c" ]; then res FAIL DR4 "the base did not recover through the WAL"; return 0; fi
  # dp <text>: one more part, each said once
  dp() { case "; $parts; " in *"; $1; "*) ;; *) parts="${parts:+$parts; }$1" ;; esac; }
  [ "${NEWEST_WAL:-}" = "${LISTED_WAL:-}" ] || dp "the newest WAL chosen (${NEWEST_WAL:-none}) is not the newest listed (${LISTED_WAL:-none})"
  # exactly one line that sets it, in plain seconds, in 60..600 (so W is at most 15 min, the RPO)
  line=$(grep -E '^[[:space:]]*archive_timeout' "$conf" 2> /dev/null || true)
  if [[ $line =~ $re ]]; then v=$((10#${BASH_REMATCH[1]})); fi
  if [ -n "$v" ] && [ "$v" -ge 60 ] && [ "$v" -le 600 ]; then w=$((v + 300)); fi
  row=$(docker exec "$c" psql -U postgres -X -tA -d postgres -c "/* DR4R */ select case when r is null then 'none' when r < t - interval '$w seconds' then 'old' when r > t + interval '5 minutes' then 'future' else 'ok' end || '|' || coalesce(to_char(r at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), '') || '|' || coalesce(floor(abs(extract(epoch from (t - r))) / 60)::text, '') || '|' || coalesce(ceil(abs(extract(epoch from (t - r))) / 60)::text, '') || '|' || case when r < t then 'before' else 'after' end || '|' || coalesce(pg_catalog.pg_walfile_name(l - 1), '') from (select pg_catalog.pg_last_xact_replay_timestamp() as r, pg_catalog.pg_last_wal_replay_lsn() as l, timestamptz '$t' as t) x") || row=''
  IFS='|' read -r state r mfl mce dir seg <<< "$row" || true
  if ! [[ $seg =~ ^[0-9A-F]{24}$ ]]; then dp "$unreadable"
  elif [ "${seg:8}" != "${LISTED_WAL:8}" ]; then dp "it stopped replaying in $seg, before the newest listed (${LISTED_WAL:-none}): WAL is missing from the set"; fi
  if [ "$w" = 0 ]; then dp 'the archive timeout could not be read from infra/postgres/postgresql.prod.conf'
  elif [ "$state" = none ]; then dp 'it replayed no transaction, so the restore point cannot be read'
  elif ! [[ $state =~ ^(ok|old|future)$ && $r =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ && $mfl =~ ^[0-9]+$ && $mce =~ ^[0-9]+$ && $dir =~ ^(before|after)$ ]]; then dp "$unreadable"
  else
    case "$state" in
      ok) tail="it replayed to $r ($mfl min $dir $t, $why; limit $(((w + 59) / 60)) min)" ;;
      old) dp "it replayed to $r, $mce min before $t ($why), beyond the $(((w + 59) / 60))-minute limit: recent WAL is missing, or the box committed nothing (heartbeat stopped)" ;;
      future) dp "it replayed to $r, $mce min after $t ($why)" ;;
    esac
  fi
  if [ -z "$parts" ]; then res PASS DR4 "the base recovered through the WAL and promoted; the newest WAL chosen (${NEWEST_WAL:-none}) is the newest listed; $tail"
  else res FAIL DR4 "$parts"; fi
}
