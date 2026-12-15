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
scratch_wait() { # up to 180 s for a connection that is not in recovery
  local _i
  for _i in $(seq 1 90); do
    if [ "$(docker exec "$SC" psql -U postgres -X -tA -c 'select pg_is_in_recovery()' 2> /dev/null || true)" = f ]; then return 0; fi
    sleep 2
  done
  err "the scratch Postgres did not become ready"; return 1
}
scratch_rm() { local c; for c in $SCRATCHES; do docker rm -f -v "$c" > /dev/null 2>&1 || true; done; }

# restore_dump: globals first, then the whole dump (never --data-only: app.session_handle comes with session). Both enter by stdin.
restore_dump() { # -> SC with the database `polycarpic`
  scratch_start || return 1
  docker exec "$SC" initdb -D /tmp/pgdata -U postgres --auth=trust > /dev/null || { err "initdb failed in the scratch container"; return 1; }
  docker exec -d "$SC" postgres -D /tmp/pgdata -c listen_addresses= || return 1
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
  docker exec -d "$SC" postgres -D /tmp/pgdata -c listen_addresses= || return 1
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
#   ledger_check <dump|base> <container> <T> [why]  one DR9 line; <T> is the drill start or the --before cutoff (UTC ISO), <why> its name in the L5 text
#   chain_check <dump|base> <container>             one DR12 line: the hash chain, recomputed by the verifier SQL of THIS checkout
#                                                   (verify.sql when the instance has the link table, verify-v1.sql when it predates it)

# ---- the ledger checks (POLY-107, security-conditions R15/R15a): DR9 on each restored instance as postgres (RLS does not hide rows), DR12 the hash chain.
LEDGER_TABLES='journal_entry journal_line ledger_account entity_journal_counter'
# every ENABLE ALWAYS trigger in the catalog (POLY-109 §7), <schema>.<table>:<trigger>; tests/db/drill-trigger-list.test.ts holds it equal to pg_trigger.
# A trigger added after these carries @<n>, the migration count that adds it (POLY-223 A2.2): DR9 requires it only of an instance whose migration
# record holds at least n migrations; an untagged entry is always required. A later loop that adds a ledger trigger tags it the same way.
LEDGER_TRIGGERS='public.journal_entry:journal_entry_05_refuse public.journal_entry:journal_entry_90_append_only public.journal_entry:journal_entry_91_no_truncate
public.journal_entry:journal_entry_10_stamp public.journal_entry:journal_entry_20_lines public.journal_entry:journal_entry_30_mirror
public.journal_entry:journal_entry_40_import public.journal_entry:journal_entry_50_chain
public.journal_line:journal_line_05_refuse public.journal_line:journal_line_90_append_only public.journal_line:journal_line_91_no_truncate
public.journal_line:journal_line_10_open_entry public.journal_line:journal_line_20_balanced public.journal_line:journal_line_15_chain_guard
public.entity_journal_counter:entity_journal_counter_05_refuse public.entity_journal_counter:entity_journal_counter_90_append_only
public.entity_journal_counter:entity_journal_counter_91_no_truncate
public.ledger_account:ledger_account_05_refuse public.ledger_account:ledger_account_90_append_only public.ledger_account:ledger_account_91_no_truncate
public.ledger_account:ledger_account_40_parent_lock
public.ledger_account:ledger_account_30_shape public.ledger_account:ledger_account_45_lifecycle public.ledger_account:ledger_account_50_audit_account_ins public.ledger_account:ledger_account_50_audit_account_upd public.ledger_account:ledger_account_50_audit_account_del
public.journal_line:journal_line_12_postable
public.journal_line:journal_line_13_manual public.journal_entry:journal_entry_45_manual public.journal_entry:journal_entry_47_import_opening
public.journal_entry:journal_entry_41_import_repoint public.journal_entry:journal_entry_49_reversed_drafts public.draft:draft_49_entry_live
public.tax_tag:tax_tag_91_no_truncate public.chart_template:chart_template_91_no_truncate
public.chart_template_account:chart_template_account_91_no_truncate public.chart_template_for_type:chart_template_for_type_91_no_truncate
public.provider_category_map:provider_category_map_10_stamp public.provider_category_map:provider_category_map_20_version public.provider_category_map:provider_category_map_50_audit
public.provider_category_map:provider_category_map_91_no_truncate public.provider_category_map:provider_category_map_95_write_seq_ins public.provider_category_map:provider_category_map_95_write_seq_upd
public.provider_category_map:provider_category_map_95_write_seq_del
public.entity:entity_90_journal_counter public.entity:entity_91_seed_chart
public.custodial_account:custodial_account_05_refuse public.custodial_account:custodial_account_90_append_only public.custodial_account:custodial_account_91_no_truncate
public.provider_connection:provider_connection_40_state public.provider_connection:provider_connection_50_audit public.provider_connection:provider_connection_51_audit_state
public.provider_connection:provider_connection_91_no_truncate
app.connection_request:connection_request_50_audit app.connection_request:connection_request_91_no_truncate
app.credential_public_key:credential_public_key_50_audit app.credential_public_key:credential_public_key_91_no_truncate
public.provider_account:provider_account_50_audit public.provider_account:provider_account_91_no_truncate
public.raw_transaction:raw_transaction_90_frozen public.raw_transaction:raw_transaction_91_no_truncate public.raw_transaction:raw_transaction_80_change
public.raw_transaction:raw_transaction_40_import
app.job_grant:job_grant_91_no_truncate
public.import_batch:import_batch_91_no_truncate
public.raw_transaction_payload:raw_transaction_payload_91_no_truncate
public.draft:draft_10_stamp public.draft:draft_20_own_entry public.draft:draft_40_import public.draft:draft_60_flip public.draft:draft_70_drop_lines
public.draft:draft_90_frozen public.draft:draft_91_no_truncate
public.draft_line:draft_line_50_bump_insert public.draft_line:draft_line_50_bump_update public.draft_line:draft_line_50_bump_delete public.draft_line:draft_line_90_frozen
public.draft_line:draft_line_91_no_truncate
public.rule:rule_10_stamp public.rule:rule_20_version public.rule:rule_50_audit public.rule:rule_91_no_truncate
public.journal_chain:journal_chain_05_refuse public.journal_chain:journal_chain_90_append_only public.journal_chain:journal_chain_91_no_truncate
public.entity:entity_89_write_seq app.entity_write_seq:entity_write_seq_91_no_truncate
public.journal_entry:journal_entry_95_write_seq_ins public.journal_entry:journal_entry_95_write_seq_upd public.journal_entry:journal_entry_95_write_seq_del
public.journal_line:journal_line_95_write_seq_ins public.journal_line:journal_line_95_write_seq_upd public.journal_line:journal_line_95_write_seq_del
public.journal_chain:journal_chain_95_write_seq_ins public.journal_chain:journal_chain_95_write_seq_upd public.journal_chain:journal_chain_95_write_seq_del
public.entity_journal_counter:entity_journal_counter_95_write_seq_ins public.entity_journal_counter:entity_journal_counter_95_write_seq_upd public.entity_journal_counter:entity_journal_counter_95_write_seq_del
public.ledger_account:ledger_account_95_write_seq_ins public.ledger_account:ledger_account_95_write_seq_upd public.ledger_account:ledger_account_95_write_seq_del
public.custodial_account:custodial_account_95_write_seq_ins public.custodial_account:custodial_account_95_write_seq_upd public.custodial_account:custodial_account_95_write_seq_del
public.raw_transaction:raw_transaction_95_write_seq_ins public.raw_transaction:raw_transaction_95_write_seq_upd public.raw_transaction:raw_transaction_95_write_seq_del
public.raw_transaction_payload:raw_transaction_payload_95_write_seq_ins public.raw_transaction_payload:raw_transaction_payload_95_write_seq_upd public.raw_transaction_payload:raw_transaction_payload_95_write_seq_del
public.import_batch:import_batch_95_write_seq_ins public.import_batch:import_batch_95_write_seq_upd public.import_batch:import_batch_95_write_seq_del
public.provider_account:provider_account_95_write_seq_ins public.provider_account:provider_account_95_write_seq_upd public.provider_account:provider_account_95_write_seq_del
public.provider_connection:provider_connection_95_write_seq_ins public.provider_connection:provider_connection_95_write_seq_upd public.provider_connection:provider_connection_95_write_seq_del
public.draft:draft_95_write_seq_ins public.draft:draft_95_write_seq_upd public.draft:draft_95_write_seq_del
public.custodial_feed_range:custodial_feed_range_10_guard public.custodial_feed_range:custodial_feed_range_50_audit public.custodial_feed_range:custodial_feed_range_91_no_truncate
public.custodial_feed_range:custodial_feed_range_95_write_seq_ins public.custodial_feed_range:custodial_feed_range_95_write_seq_upd public.custodial_feed_range:custodial_feed_range_95_write_seq_del
public.provider_connection:provider_connection_46_feed_end public.journal_entry:journal_entry_48_import_feed public.draft:draft_48_import_feed
public.draft_line:draft_line_95_write_seq_ins public.draft_line:draft_line_95_write_seq_upd public.draft_line:draft_line_95_write_seq_del
public.rule:rule_95_write_seq_ins public.rule:rule_95_write_seq_upd public.rule:rule_95_write_seq_del
public.journal_entry_original:journal_entry_original_05_refuse@59 public.journal_entry_original:journal_entry_original_15_check@59
public.journal_entry_original:journal_entry_original_49_count@59 public.journal_entry_original:journal_entry_original_90_append_only@59
public.journal_entry_original:journal_entry_original_91_no_truncate@59 public.journal_entry_original:journal_entry_original_95_write_seq_ins@59
public.journal_entry_original:journal_entry_original_95_write_seq_upd@59 public.journal_entry_original:journal_entry_original_95_write_seq_del@59
public.journal_chain:journal_chain_10_version@59
public.ledger_account:ledger_account_46_contra@60'
# ledger_exists <container>: 1 when any ledger table is in the catalog
ledger_exists() { # an unreadable catalog counts as "a ledger is there", so a broken instance never reads as an empty one
  local out
  out=$(docker exec -i "$1" psql -U postgres -X -tA -d "${LEDGER_DB:-polycarpic}" -c "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname in ('journal_entry','journal_line','ledger_account','entity_journal_counter')") || { echo 1; return; }
  case "$out" in 0) echo 0 ;; *) echo 1 ;; esac
}
# ledger_check <dump|base> <container>: one DR9 line for the instance; L0 to L4, and L5 on the base only (the dump is a nightly snapshot)
ledger_check() {
  local inst=$1 c=$2 LEDGER_T=$3 LEDGER_TWHY=${4:-drill start} mode bad='' P0='' P1='' P2='' P3='' P4='' P5='' U1=0 U2=0 U3=0 U4=0 U5=0 missing n e entries lines k tb want t m newest verdict mins
  # q never fails the shell: a psql or docker error is the text ?ERR, and each consumer turns it into its own "could not be read" part (a drill under set -e must still print its DR9 line)
  q() { docker exec -i "$c" psql -U postgres -X -tA -d "${LEDGER_DB:-polycarpic}" -c "$1" || echo '?ERR'; }
  # part <n> <text>: adds a part to sub-check n; unread <n>: sub-check n could not be read, which replaces all of its parts
  part() { case "$1" in 0) P0=${P0:+$P0; }$2 ;; 1) P1=${P1:+$P1; }$2 ;; 2) P2=${P2:+$P2; }$2 ;; 3) P3=${P3:+$P3; }$2 ;; 4) P4=${P4:+$P4; }$2 ;; 5) P5=${P5:+$P5; }$2 ;; esac; }
  unread() { case "$1" in 1) U1=1 ;; 2) U2=1 ;; 3) U3=1 ;; 4) U4=1 ;; 5) U5=1 ;; esac; }
  # chk <label> <sql> <format with %s for the count>: a count other than 0 adds the part; an unreadable one marks the sub-check unreadable
  chk() { local n; n=$(q "$2"); case "$n" in '' | *[!0-9]*) unread "${1#L}" ;; 0) ;; *) part "${1#L}" "${3//%s/$n}" ;; esac; }
  missing=$(q "select concat_ws(', ', $(for t in $LEDGER_TABLES; do printf "case when to_regclass('public.%s') is null then 'public.%s' end, " "$t" "$t"; done | sed 's/, $//'))")
  if [ "$missing" = '?ERR' ]; then res FAIL DR9 "$inst: L0 could not be read; newest entry unknown"; return; fi
  if [ -n "$missing" ]; then res FAIL DR9 "$inst: the restored database has no $missing, so there is nothing to check"; return; fi
  chk L1 "select count(*) from (select e.id from public.journal_entry e left join public.journal_line l on l.entry_id = e.id group by e.id having count(l.id) < 2 or sum(l.base_amount) <> 0) x" 'L1 %s entries do not balance or have fewer than two lines'
  if [ -n "$P1" ]; then
    q "select e.id from public.journal_entry e left join public.journal_line l on l.entry_id = e.id group by e.id having count(l.id) < 2 or sum(l.base_amount) <> 0" >&2
  fi
  chk L2 "select count(*) from (select entity_id from public.journal_line group by entity_id having sum(base_amount) <> 0) x" 'L2 %s entities have a non-zero trial balance'
  chk L3 "select count(*) from (select entity_id from public.journal_entry group by entity_id having min(journal_number) <> 1 or max(journal_number) <> count(*) or count(distinct journal_number) <> count(*)) x" 'L3 numbers are not 1..n without a gap in %s entities'
  chk L3 "select count(*) from public.entity en where en.purged_at is null and not exists (select 1 from public.entity_journal_counter k where k.entity_id = en.id)" 'L3 %s live entities have no counter row'
  chk L3 "select count(*) from public.entity_journal_counter k join public.entity en on en.id = k.entity_id where en.purged_at is null and k.last_number <> coalesce((select max(journal_number) from public.journal_entry j where j.entity_id = k.entity_id), 0)" 'L3 the counter is not in step with the newest number in %s entities'
  chk L3 "select count(*) from public.entity en where en.purged_at is not null and (exists (select 1 from public.entity_journal_counter k where k.entity_id = en.id) or exists (select 1 from public.journal_entry j where j.entity_id = en.id))" 'L3 %s tombstoned entities hold a counter row or journal rows'
  # L4: ONE query for the whole list (one `docker exec` a trigger cost seconds a check). to_regclass: a missing table reads `absent`, not an
  # unreadable L4. The answer must be exactly one `<schema.table:trigger>|<mode>` line a listed trigger, in the list's order, each mode a known one:
  # anything else, a line short or a line over, is "could not be read".
  # A2.2, A2.3: the instance's migration count picks the required entries, and it must agree with the schema of chain version 2 (migration 59).
  local migs linked req='' K=0
  migs=$(q "select count(*) from drizzle.__drizzle_migrations")
  linked=$(q "select to_regclass('public.journal_entry_original') is not null")
  k=0; missing=''; n=0; m=''
  case "$migs" in '' | *[!0-9]*) unread 4; linked='' ;; esac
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
      rows=$(q "select v.tb || ':' || v.tg || '|' || coalesce((select tgenabled::text from pg_trigger where tgrelid = to_regclass(v.tb) and tgname = v.tg and not tgisinternal), 'absent') from (values $m) v(i, tb, tg) order by v.i")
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
      ;;
    *) unread 4 ;;
  esac
  if [ -n "$missing" ]; then part 4 "L4 a ledger trigger is missing or not ENABLE ALWAYS: $missing"; fi
  # POLY-220 (seceng 7.3): no custodial account holds two current open feed ranges or two that overlap (a restore of a dump older than 0055 has none to read).
  local feeds ov
  feeds=$(q "select to_regclass('public.custodial_feed_current') is not null")
  case "$feeds" in
    t) ov=$(q "select count(distinct a.custodial_account_id) from public.custodial_feed_current a join public.custodial_feed_current b on b.entity_id = a.entity_id and b.custodial_account_id = a.custodial_account_id and b.id <> a.id where (a.ends_on is null and b.ends_on is null) or (a.ends_on is distinct from a.starts_on and b.ends_on is distinct from b.starts_on and a.starts_on < coalesce(b.ends_on, 'infinity'::date) and b.starts_on < coalesce(a.ends_on, 'infinity'::date))")
       case "$ov" in 0) ;; '' | *[!0-9]*) unread 4 ;; *) part 4 "L4 $ov custodial accounts hold overlapping or two open feed ranges" ;; esac ;;
    f) ;;
    *) unread 4 ;;
  esac
  e=$(q "select count(*) from public.entity where purged_at is null"); entries=$(q "select count(*) from public.journal_entry"); lines=$(q "select count(*) from public.journal_line")
  case "$e/$entries/$lines" in *[!0-9/]* | */ | *//* | /*) part 0 "L0 could not be read" ;; esac
  # L5 (R15a): the newest entry within [T - 20 min, T + 5 min]; the base only. min is minutes before T (negative: after).
  # the window edges are inclusive and compared on full timestamps; <m> is whole minutes, never negative: rounded down in a PASS, up in a FAIL
  IFS='|' read -r newest mfl mce dir verdict < <(q "select coalesce(to_char(max(created_at) at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), 'none'), coalesce(floor(abs(extract(epoch from (timestamptz '$LEDGER_T' - date_trunc('second', max(created_at))))) / 60)::text, ''), coalesce(ceil(abs(extract(epoch from (timestamptz '$LEDGER_T' - date_trunc('second', max(created_at))))) / 60)::text, ''), case when max(created_at) < timestamptz '$LEDGER_T' then 'before' else 'after' end, case when max(created_at) is null then 'none' when max(created_at) < timestamptz '$LEDGER_T' - interval '20 minutes' then 'old' when max(created_at) > timestamptz '$LEDGER_T' + interval '5 minutes' then 'future' else 'ok' end from public.journal_entry") || true
  m=''
  case "$verdict" in ok | old | future | none) ;; *) unread 5; newest=unknown ;; esac
  if [ "$inst" = base ] && [ "$U5" = 0 ]; then
    case "$verdict" in
      ok) m=" ($mfl min $dir $LEDGER_T, $LEDGER_TWHY)" ;;
      old) part 5 "L5 newest entry $newest is $mce min before $LEDGER_T ($LEDGER_TWHY), beyond the 20-minute window" ;;
      future) part 5 "L5 newest entry $newest is $mce min after $LEDGER_T ($LEDGER_TWHY)" ;;
      none) part 5 "L5 no journal entries, so the 20-minute window cannot be checked (newest entry none)" ;;
    esac
  fi
  # assemble in order L0 to L5; an unreadable sub-check shows once and replaces its parts
  for t in 0 1 2 3 4 5; do
    case "$t" in 0) n=$P0 ; mode=0 ;; 1) n=$P1; mode=$U1 ;; 2) n=$P2; mode=$U2 ;; 3) n=$P3; mode=$U3 ;; 4) n=$P4; mode=$U4 ;; 5) n=$P5; mode=$U5 ;; esac
    if [ "$mode" = 1 ]; then n="L$t could not be read"; fi
    if [ -n "$n" ]; then bad="${bad:+$bad; }$n"; fi
  done
  if [ -n "$bad" ]; then res FAIL DR9 "$inst: $bad; newest entry $newest"
  else res PASS DR9 "$inst: $e entities, $entries entries, $lines lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, $k of $K ledger triggers armed (migrations: $migs); newest entry $newest$m"; fi
}

# DR12 (POLY-109 §7): the SQL comes from this checkout and runs as postgres, never the restored database's app.verify_chain, which a tampered dump
# would carry. search_path is empty, so nothing the restored database holds can stand in for a built-in. Counts and break codes only: no entity id,
# number or ledger content is printed. POLY-223 §6: the file is picked per instance by the link table of chain version 2. An instance without it
# predates version 2 and runs the frozen verify-v1.sql, which reports any version-2 row there as unknown_alg (A1.3); the PASS line names the file.
CHAIN_SQL_V2=$HERE/../packages/ledger/chain/verify.sql
CHAIN_SQL_V1=$HERE/../packages/ledger/chain/verify-v1.sql
chain_check() {
  local inst=$1 c=$2 sql='' ids id out n=0 rows=0 broken=0 entries=0 codes='' verdict count unread="$1: the chain could not be read" linked file chain_sql
  linked=$(docker exec -i "$c" psql -U postgres -X -tA -v ON_ERROR_STOP=1 -d "${LEDGER_DB:-polycarpic}" -c "select to_regclass('public.journal_entry_original') is not null") || { res FAIL DR12 "$unread"; return; }
  case $linked in
    t) chain_sql=$CHAIN_SQL_V2 ;;
    f) chain_sql=$CHAIN_SQL_V1 ;;
    *) res FAIL DR12 "$unread"; return ;;
  esac
  file=${chain_sql##*/}
  # before the chain is read, and never a shell error (R9)
  if [ -f "$chain_sql" ] && [ -r "$chain_sql" ]; then sql=$(cat "$chain_sql" 2> /dev/null) || sql=''; fi
  if [ -z "$sql" ]; then res FAIL DR12 "$unread (verifier file missing)"; return; fi
  ids=$(docker exec -i "$c" psql -U postgres -X -tA -v ON_ERROR_STOP=1 -d "${LEDGER_DB:-polycarpic}" -c "select id from public.entity where purged_at is null order by id") || { res FAIL DR12 "$unread"; return; }
  for id in $ids; do
    [[ $id =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || { res FAIL DR12 "$unread"; return; }
    n=$((n + 1))
  done
  out=$({
    printf '%s\n' "SET default_transaction_read_only = on;" "SET search_path = '';" "SET TimeZone = 'UTC';" "SET DateStyle = 'ISO, YMD';" "PREPARE dr12(uuid) AS"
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
