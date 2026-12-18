#!/usr/bin/env bash
# POLY-97 R5: provision the box. Run as root on the box, from a verified checkout copied to /tmp (INFRA §7.1 step 11).
#   provision.sh --stage host --target hetzner --domain <d> [--mail-from <addr>] [--alert-email <addr>]
#   provision.sh --stage database --project prod|staging
# Idempotent: a second run changes nothing and says so. No secret is printed, logged, or put in argv or the environment (R10).
set -euo pipefail

ETC=/etc/polycarpic
DATA=/srv/polycarpic
STATE=/var/lib/polycarpic/state
MAPPER=polycarpic-data
DOCKER_KEY_FPR=9DC858229FC7DD38854AE2D88D81803C0EBFCD88
VOL_DEVICE_GLOB='/dev/disk/by-id/scsi-0HC_Volume_*'

stage='' target='' domain='' mail_from='' project='' b2_endpoint='' b2_endpoint_set=0 bind_addr='' staging_allow='' acme_email='' alert_email='' alert_email_set=0
changes=0

die() { echo "provision.sh: $*" >&2; exit "${2:-1}"; }
usage() { echo "usage: provision.sh --stage host --target hetzner --domain <d> [--mail-from <addr>] [--alert-email <addr>] [--b2-endpoint <url>] [--bind-addr <ip> --staging-allow <cidr,...> --acme-email <addr>] | --stage database --project prod|staging" >&2; exit 2; }
change() { echo "change: $*"; changes=$((changes + 1)); }

while [ $# -gt 0 ]; do
  case "$1" in
    --stage) stage=${2:-}; shift 2 ;;
    --target) target=${2:-}; shift 2 ;;
    --domain) domain=${2:-}; shift 2 ;;
    --mail-from) mail_from=${2:-}; shift 2 ;;
    --alert-email) alert_email=${2:-}; alert_email_set=1; shift 2 ;;
    --b2-endpoint) b2_endpoint=${2:-}; b2_endpoint_set=1; shift 2 ;;
    --bind-addr) bind_addr=${2:-}; shift 2 ;;
    --staging-allow) staging_allow=${2:-}; shift 2 ;;
    --acme-email) acme_email=${2:-}; shift 2 ;;
    --project) project=${2:-}; shift 2 ;;
    *) usage ;;
  esac
done
[ "$(id -u)" = 0 ] || die "run as root (sudo bash provision.sh ...)" 2
# with CDPATH set, `cd` can resolve a relative path elsewhere, and this runs as root
unset CDPATH
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P) || die "cannot resolve the directory of this script; nothing changed" 2
cd / # G11: the caller's directory decides nothing

# Service gids (F6, POLY-146). The same set the compose files mount secrets for: each is the gid of the service's `user:` in that project's compose
# file. A file secret keeps its host owner, so a wrong group means the service cannot read it. Staging runs its own range, 100 above prod's;
# postgres is 999 in both (POLY-104 F11).
gid_of() { # service [secrets root]
  local g
  case "$1" in
    postgres) g=999 ;; web) g=10001 ;; worker) g=10002 ;; migrate) g=10003 ;; backup) g=10004 ;;
    uploader) g=10005 ;; operator) g=10006 ;; auth) g=10007 ;; parser) g=10008 ;; caddy) g=10010 ;;
    *) die "unknown service $1" ;;
  esac
  local root=${2:-}
  while [[ "$root" == */ ]]; do root=${root%/}; done # a trailing slash must not read as prod (POLY-104 S4)
  if [[ "$root" == */staging-secrets && "$g" != 999 ]]; then g=$((g + 100)); fi
  echo "$g"
}
# the gids no host account but root may hold
service_gid() { [ "$1" = 999 ] || { [ "$1" -ge 10001 ] && [ "$1" -le 10010 ]; } || { [ "$1" -ge 10101 ] && [ "$1" -le 10110 ]; }; }
PROD_SERVICES="postgres web worker migrate backup uploader operator auth caddy"
STAGING_SERVICES="postgres web worker migrate operator auth"
# service/file pairs generated here (32 random bytes, base64, written once, never overwritten).
PROD_GENERATED="postgres/db_superuser_password web/db_password_app auth/db_password_auth auth/auth_secret worker/db_password_worker migrate/db_password_migrator operator/db_password_operator backup/db_password_backup"
STAGING_GENERATED="postgres/db_superuser_password web/db_password_app auth/db_password_auth auth/auth_secret worker/db_password_worker migrate/db_password_migrator operator/db_password_operator"
# The sign-in providers' files (POLY-88 R9) and the two halves of the credential key pair (POLY-205), in both trees: each holds `none` (off) until
# set-secret (a provider's value) or init-keyring (the pair) writes the real one.
# Compose mounts them, so they must exist before a release that names them runs. An existing file is never overwritten.
PROVIDER_OFF_FILES="auth/oauth_google_client_id auth/oauth_google_secret auth/oauth_github_client_id auth/oauth_github_secret web/oauth_google_client_id web/oauth_github_client_id web/credential_public_key worker/credential_keyring"

# ---------------------------------------------------------------- file helpers

# put_file <path> <mode> <content>: write only when the content differs.
put_file() {
  local path=$1 mode=$2 content=$3
  if [ -f "$path" ] && [ "$(cat "$path")" = "$content" ]; then
    [ "$(stat -c %a "$path")" = "$(printf '%o' "0$mode")" ] || chmod "$mode" "$path"
    return 0
  fi
  mkdir -p "$(dirname "$path")"
  printf '%s\n' "$content" > "$path.new"
  chmod "$mode" "$path.new"
  mv "$path.new" "$path"
  change "wrote $path"
}

# ensure_dir <path> <mode> <uid:gid>: create when missing; fix owner and mode when they differ.
ensure_dir() {
  local path=$1 mode=$2 owner=$3
  if [ ! -d "$path" ]; then
    install -d -m "$mode" -o "${owner%%:*}" -g "${owner##*:}" "$path"
    change "created $path"
    return 0
  fi
  [ "$(stat -c %u:%g "$path")" = "$owner" ] || { chown "$owner" "$path"; change "owner of $path set to $owner"; }
}

ensure_line() { # file fixed-string line
  grep -qxF "$2" "$1" 2>/dev/null && return 0
  printf '%s\n' "$2" >> "$1"
  change "added a line to $1"
}

# ---------------------------------------------------------------- host stage

validate_host_args() {
  [ "$target" = hetzner ] || die "--target hetzner is required (the home box is POLY-120)" 2
  [[ $domain =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$ ]] || die "--domain must be a domain name, e.g. example.com" 2
  if [ "$b2_endpoint_set" = 1 ]; then
    [[ $b2_endpoint =~ ^https://s3\.[a-z0-9-]+\.backblazeb2\.com$ ]] || die "--b2-endpoint must be https://s3.<region>.backblazeb2.com" 2
  fi
  if [ -n "$mail_from" ]; then
    check_mail_from "$mail_from" || die "--mail-from must be an address under mail.$domain (the domain Resend verified; DMARC aligns there)" 2
  fi
  if [ "$alert_email_set" = 1 ]; then
    # narrower than check-config's rule, so a value accepted here is never refused at deploy; no quote, `$` or space can reach the env file
    [[ $alert_email =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] || die "--alert-email must be one email address, e.g. you@example.com" 2
  fi
}

check_mail_from() {
  local addr=$1
  addr=${addr##*<}; addr=${addr%%>*}
  [[ $addr =~ ^[A-Za-z0-9._+-]+@mail\.${domain//./\\.}$ ]]
}

find_volume_device() {
  local matches=()
  shopt -s nullglob
  # shellcheck disable=SC2206
  matches=( $VOL_DEVICE_GLOB )
  shopt -u nullglob
  if [ ${#matches[@]} -ne 1 ]; then
    echo "provision.sh: expected exactly one device matching $VOL_DEVICE_GLOB, found ${#matches[@]}: ${matches[*]:-none}" >&2
    exit 1
  fi
  DEVICE=${matches[0]}
}

# volume_state: luks | empty | foreign. Read only: wipefs runs with --no-act.
volume_state() {
  if cryptsetup isLuks "$DEVICE" 2> /dev/null; then echo luks; return; fi
  local sig
  sig=$(wipefs --no-act "$DEVICE" 2> /dev/null || true)
  if [ -z "$sig" ] && ! blkid "$DEVICE" > /dev/null 2>&1; then echo empty; else echo foreign; fi
}

install_packages() {
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y > /dev/null
  apt-get install -y --no-install-recommends ca-certificates curl gnupg jq acl age cryptsetup unattended-upgrades python3 > /dev/null
}

install_docker() {
  local keyring=/etc/apt/keyrings/docker.gpg list=/etc/apt/sources.list.d/docker.list codename arch
  codename=$(. /etc/os-release && echo "$VERSION_CODENAME")
  arch=$(dpkg --print-architecture)
  if [ ! -f "$keyring" ] || [ ! -f "$list" ]; then
    local tmp fpr
    tmp=$(mktemp)
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "$tmp"
    # no pipeline here may stop reading early: under pipefail the producer dies of SIGPIPE and the script ends with 141 (POLY-104 F3)
    fpr=$(gpg --show-keys --with-colons "$tmp" | awk -F: '$1 == "fpr" && !n++ { print $10 }')
    if [ "$fpr" != "$DOCKER_KEY_FPR" ]; then
      rm -f "$tmp"
      die "Docker's apt key fingerprint is $fpr, expected $DOCKER_KEY_FPR; nothing installed"
    fi
    install -d -m 0755 /etc/apt/keyrings
    gpg --dearmor < "$tmp" > "$keyring"
    chmod 0644 "$keyring"
    rm -f "$tmp"
    echo "deb [arch=$arch signed-by=$keyring] https://download.docker.com/linux/ubuntu $codename stable" > "$list"
    change "added Docker's apt repository (key fingerprint verified)"
  fi
  apt-get update -y > /dev/null
  apt-get install -y --no-install-recommends docker-ce docker-ce-cli containerd.io docker-buildx-plugin > /dev/null
  install_compose
}

# The one Compose version every render, judge and start uses (POLY-100 G10, S40): the exact `N.N.N` in infra/deploy/compose-version, from Docker's
# repository, that package alone held so engine, containerd and runc stay free to take fixes. A newer or held plugin is brought to the version with
# the downgrade and held flags for that one package; a version the repository does not list stops, and a newer one is never taken instead.
install_compose() {
  local file want have cand
  file="$here/deploy/compose-version"
  want=$(tr -d '[:space:]' < "$file" 2> /dev/null || true)
  [[ "$want" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "$file does not hold one version N.N.N; nothing installed"
  have=$(dpkg-query -W -f='${Version}' docker-compose-plugin 2> /dev/null || true)
  if [[ "$have" == "$want"-* || "$have" == "$want" ]]; then
    apt-mark hold docker-compose-plugin > /dev/null
    return 0
  fi
  cand=$(apt-cache madison docker-compose-plugin | awk -F'|' -v w="$want" '{ gsub(/ /, "", $2) } index($2, w "-") == 1 && !n++ { print $2 }') \
    || die "apt-cache madison docker-compose-plugin failed; nothing installed"
  [ -n "$cand" ] || die "Docker's repository does not list docker-compose-plugin $want; nothing installed"
  apt-mark unhold docker-compose-plugin > /dev/null 2>&1 || true
  apt-get install -y --no-install-recommends --allow-downgrades --allow-change-held-packages "docker-compose-plugin=$cand" > /dev/null
  apt-mark hold docker-compose-plugin > /dev/null
  change "docker-compose-plugin $cand installed and held (infra/deploy/compose-version)"
}

# gh decides whether an image is ours (`attestation verify`) and holds the GitHub token, so the host stage installs exactly the bytes two pins name
# (POLY-104 F15): the release tarball, checked before it is unpacked, and its bin/gh, checked before it is run or put in place. No apt repository:
# it would trust any version GitHub's key signs and run maintainer scripts as root.
# Bumping the pin: change gh-version and both lines of gh-sha256; compare the tarball's line with the release's checksums.txt, run
# `gh attestation verify <tarball> --repo cli/cli` with a gh you already trust, and write both results in the PR. Never go under 2.102.0.
install_gh() {
  local pins=$here/deploy/gh-sha256 bin=/usr/local/bin/gh want name tarsum binsum arch
  want=$(tr -d '[:space:]' < "$here/deploy/gh-version" 2> /dev/null || true)
  [[ "$want" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "$here/deploy/gh-version does not hold one version N.N.N; nothing installed"
  name=gh_${want}_linux_amd64
  tarsum=$(awk -v n="$name.tar.gz" '$2 == n { print $1 }' "$pins")
  binsum=$(awk -v n="$name/bin/gh" '$2 == n { print $1 }' "$pins")
  [[ "$tarsum" =~ ^[0-9a-f]{64}$ && "$binsum" =~ ^[0-9a-f]{64}$ ]] || die "$pins does not pin the sha256 of $name.tar.gz and of its bin/gh; nothing installed"
  if [ -f "$bin" ] && [ ! -L "$bin" ] && [ "$(sha256sum < "$bin" | cut -d' ' -f1)" = "$binsum" ]; then
    [ "$(stat -c %u:%g "$bin")" = 0:0 ] || { chown 0:0 "$bin"; change "owner of $bin set to 0:0"; }
    [ "$(stat -c %a "$bin")" = 755 ] || { chmod 0755 "$bin"; change "mode of $bin set to 755"; }
    return 0
  fi
  arch=$(dpkg --print-architecture)
  [ "$arch" = amd64 ] || die "gh is pinned for amd64 only and this box is $arch; nothing installed"
  [ ! -d "$bin" ] || die "$bin is a directory; nothing installed"
  (
    work=$(mktemp -d)
    staged=$(dirname "$bin")/.gh.new
    trap 'rm -rf "$work"; rm -f "$staged"' EXIT
    curl -fsSL --proto =https --proto-redir =https --retry 3 -o "$work/$name.tar.gz" "https://github.com/cli/cli/releases/download/v$want/$name.tar.gz" \
      || die "could not download gh $want; nothing installed"
    got=$(sha256sum < "$work/$name.tar.gz" | cut -d' ' -f1)
    [ "$got" = "$tarsum" ] || die "the gh tarball has sha256 $got, expected $tarsum; nothing installed"
    # that one member's bytes and nothing else: no other entry, no path, owner or link from the archive reaches the disk
    tar -xzOf "$work/$name.tar.gz" --no-same-owner -- "$name/bin/gh" > "$work/gh" || die "$name/bin/gh is not in the tarball; nothing installed"
    got=$(sha256sum < "$work/gh" | cut -d' ' -f1)
    [ "$got" = "$binsum" ] || die "gh's binary has sha256 $got, expected $binsum; nothing installed"
    rm -f "$staged"
    install -m 0755 -o 0 -g 0 "$work/gh" "$staged"
    said=$(GH_CONFIG_DIR="$work" GH_NO_UPDATE_NOTIFIER=1 GH_PROMPT_DISABLED=1 "$staged" --version)
    [[ "$said" == "gh version $want "* ]] || die "the pinned gh binary does not report version $want; nothing installed"
    mv -T "$staged" "$bin"
  )
  change "gh $want installed at $bin (infra/deploy/gh-sha256)"
}

write_daemon_json() {
  install -d -m 0755 /etc/docker
  local want='{
  "live-restore": true,
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "5" },
  "default-address-pools": [ { "base": "10.200.0.0/16", "size": 24 } ],
  "userland-proxy": false
}'
  if [ -f /etc/docker/daemon.json ] && [ "$(cat /etc/docker/daemon.json)" = "$want" ]; then return 0; fi
  printf '%s\n' "$want" > /etc/docker/daemon.json
  chmod 0644 /etc/docker/daemon.json
  change "wrote /etc/docker/daemon.json"
  DAEMON_CHANGED=1
}

unattended_upgrades() {
  put_file /etc/apt/apt.conf.d/20auto-upgrades 0644 'APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";'
  put_file /etc/apt/apt.conf.d/52polycarpic-unattended 0644 'Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";'
}

no_swap() {
  if [ -n "$(swapon --show 2> /dev/null | grep -v '^NAME' || true)" ]; then
    swapoff -a
    change "swap turned off"
  fi
  if grep -qE '^[^#]*[[:space:]]swap[[:space:]]' /etc/fstab 2> /dev/null; then
    sed -i -E '/^[^#]*[[:space:]]swap[[:space:]]/d' /etc/fstab
    change "swap removed from /etc/fstab"
  fi
}

# No core dump leaves a crashing process (POLY-104, seceng's ruling). Ubuntu pipes core_pattern to apport, a root process on the host, and the
# kernel does not apply a core limit of 0 to a pipe, so the containers' limits stop nothing there. apport goes first: its stop rewrites
# core_pattern, and its service would take it back at every boot.
no_core_dumps() {
  local conf=/etc/sysctl.d/50-polycarpic-core.conf pattern='|/bin/false' status got
  status=$(dpkg-query -W -f='${Status}' apport 2> /dev/null || true)
  if [ -n "$status" ] && [[ "$status" != *not-installed ]]; then
    apt-get purge -y apport > /dev/null
    change "apport purged"
  fi
  put_file "$conf" 0644 "kernel.core_pattern=$pattern
fs.suid_dumpable=0"
  if [ "$(sysctl -n kernel.core_pattern)" != "$pattern" ] || [ "$(sysctl -n fs.suid_dumpable)" != 0 ]; then
    sysctl -q -p "$conf"
    got=$(sysctl -n kernel.core_pattern)
    [ "$got" = "$pattern" ] || die "kernel.core_pattern is '$got' after applying $conf (want '$pattern')"
    got=$(sysctl -n fs.suid_dumpable)
    [ "$got" = 0 ] || die "fs.suid_dumpable is '$got' after applying $conf (want 0)"
    change "core dump settings applied (sysctl)"
  fi
}

# The parser sandbox (POLY-196 SC5 d): a child process must not read its server's memory through ptrace. Ubuntu's default is already 1; it is written
# down so a later change shows here, and checked live by provision-check H28.
parser_host() {
  local conf=/etc/sysctl.d/51-polycarpic-parser.conf got
  put_file "$conf" 0644 "kernel.yama.ptrace_scope=1"
  if [ "$(sysctl -n kernel.yama.ptrace_scope)" != 1 ]; then
    sysctl -q -p "$conf"
    got=$(sysctl -n kernel.yama.ptrace_scope)
    [ "$got" = 1 ] || die "kernel.yama.ptrace_scope is '$got' after applying $conf (want 1)"
    change "ptrace_scope set to 1 (sysctl)"
  fi
}

data_volume() {
  local state=$1 key=$ETC/luks.key
  install -d -m 0755 "$ETC"
  mkdir -p "$DATA"
  local mounted
  mounted=$(findmnt -n -o SOURCE "$DATA" 2> /dev/null || true)
  if [ "$mounted" = "/dev/mapper/$MAPPER" ]; then
    :
  else
    local formatted=0
    if [ "$state" = empty ]; then
      if [ ! -e "$key" ]; then
        (umask 0377; head -c 64 /dev/urandom > "$key")
        chmod 0400 "$key"
        change "created $key (root 0400): the only way to open the volume; it lives on the root disk"
      fi
      cryptsetup luksFormat --type luks2 --batch-mode --key-file "$key" "$DEVICE"
      change "formatted $DEVICE as LUKS2"
      formatted=1
    fi
    if [ ! -e "/dev/mapper/$MAPPER" ]; then
      cryptsetup open --type luks2 --key-file "$key" "$DEVICE" "$MAPPER"
      change "opened $DEVICE as $MAPPER"
    fi
    if [ "$formatted" = 1 ]; then
      mkfs.ext4 -q -L "$MAPPER" "/dev/mapper/$MAPPER"
      change "made an ext4 filesystem on /dev/mapper/$MAPPER"
    fi
    mount "/dev/mapper/$MAPPER" "$DATA"
    change "mounted /dev/mapper/$MAPPER at $DATA"
  fi
  [ -e /etc/crypttab ] || : > /etc/crypttab
  ensure_line /etc/crypttab "$MAPPER $DEVICE $key luks"
  ensure_line /etc/fstab "/dev/mapper/$MAPPER $DATA ext4 defaults,nofail 0 2"
}

# acl_dir <path> <uid:gid>: 0700 for the owner; uid 10005 lists and reads through access and default ACLs (r-x), and only root
# deletes (POLY-99 C3). Each directory has an .inflight/ with the same owner: files are born there with a default `u:10005:r--`
# and no access entry for 10005, so the uploader cannot enter it.
# Never chmod a spool file after creating it: a chmod rewrites the ACL mask and takes away the uploader's read.
acl_dir() {
  local path=$1 owner=$2 before after
  ensure_dir "$path" 0700 "$owner"
  ensure_dir "$path/.inflight" 0700 "$owner"
  before=$(getfacl -cp "$path"; getfacl -cp "$path/.inflight")
  setfacl -m u:10005:r-x "$path"
  setfacl -d -m u::rwx,g::---,o::---,u:10005:r-x "$path"
  setfacl -x u:10005 "$path/.inflight"
  setfacl -d -m u::rwx,g::---,o::---,u:10005:r-- "$path/.inflight"
  after=$(getfacl -cp "$path"; getfacl -cp "$path/.inflight")
  [ "$before" = "$after" ] || change "ACL of $path set (10005 r-x, .inflight default r--)"
}

data_dirs() {
  [ "$(stat -c %a "$DATA")" = 755 ] || chmod 0755 "$DATA"
  local d
  for d in pg-prod pg-staging; do
    ensure_dir "$DATA/$d" 0700 999:999
    [ "$(stat -c %a "$DATA/$d")" = 700 ] || chmod 0700 "$DATA/$d"
  done
  # Caddy's certificate store and config (edge.yml), for uid 10010. A missing bind source would be made by Docker as root:root 0755, which Caddy
  # cannot write while its health check still passes; one made that way is repaired, its contents kept (POLY-104 F6).
  for d in caddy caddy-config; do
    ensure_dir "$DATA/$d" 0700 10010:10010
    [ "$(stat -c %a "$DATA/$d")" = 700 ] || { chmod 0700 "$DATA/$d"; change "mode of $DATA/$d set to 700"; }
  done
  # The parser sandbox's socket directory (POLY-196, infra/compose/*.yml): owned by the parser's uid, group the worker's, setgid so the socket the parser
  # makes belongs to the worker's group. 2750: the worker's group traverses and connects, creates nothing; no other uid enters. Compose would otherwise
  # make a missing source as root:root 0755.
  ensure_dir "$DATA/parser-prod" 2750 10008:10002
  ensure_dir "$DATA/parser-staging" 2750 10108:10102
  for d in parser-prod parser-staging; do
    [ "$(stat -c %a "$DATA/$d")" = 2750 ] || { chmod 2750 "$DATA/$d"; change "mode of $DATA/$d set to 2750"; }
  done
  ensure_dir "$DATA/spool" 0755 0:0
  acl_dir "$DATA/spool/wal" 999:999
  acl_dir "$DATA/spool/dump" 10004:10004
  acl_dir "$DATA/spool/premigration" 10004:10004
}

state_files() {
  ensure_dir /var/lib/polycarpic 0755 0:0
  ensure_dir "$STATE" 0755 0:0
  local f
  # Root writes every record the status and the restore read; no container mounts any of them (POLY-99 R9).
  for f in last-upload jobs.log spool.sha256; do
    if [ ! -e "$STATE/$f" ]; then : > "$STATE/$f"; change "created $STATE/$f"; fi
    [ "$(stat -c %u:%g "$STATE/$f")" = "0:0" ] || { chown 0:0 "$STATE/$f"; change "owner of $STATE/$f set to root"; }
    [ "$(stat -c %a "$STATE/$f")" = 644 ] || chmod 0644 "$STATE/$f"
  done
  if [ -f "$STATE/last-dump" ] && [ ! -s "$STATE/last-dump" ]; then rm -f "$STATE/last-dump"; change "removed the unused $STATE/last-dump"; fi
}

# The directories every deploy run shares (POLY-100 G1): root, 0755, so the unprivileged render user can reach what it must read. A directory that is
# too tight is repaired; a link, a non-directory, another owner or any bit beyond 0755 stops the run and is left as found.
deploy_dirs() {
  local d m
  for d in /opt/polycarpic /opt/polycarpic/releases "$STATE/deploy"; do
    if [ ! -e "$d" ] && [ ! -L "$d" ]; then
      install -d -m 0755 -o 0 -g 0 "$d"
      change "created $d"
      continue
    fi
    { [ ! -L "$d" ] && [ -d "$d" ] && [ "$(stat -c %u "$d")" = 0 ]; } || die "$d is a link, not a directory or not root-owned; not changing it"
    m=$(stat -c %a "$d")
    [ $((8#$m & ~8#755)) = 0 ] || die "$d is mode $m, looser than 0755; not changing it"
    [ "$m" = 755 ] || { chmod 0755 "$d"; change "mode of $d set to 0755"; }
  done
}

# ops.conf: root:root 0644. The endpoint line is ours; polycarpic-ops writes the bucket line and keeps this one.
ops_endpoint() {
  local conf=$ETC/ops.conf other want current=''
  [ -f "$conf" ] && current=$(cat "$conf")
  other=$(printf '%s\n' "$current" | grep -v '^B2_S3_ENDPOINT=' | grep -v '^$' || true)
  want=$(printf '%s\n%s\n' "$other" "B2_S3_ENDPOINT=$b2_endpoint" | grep -v '^$')
  if [ ! -f "$conf" ] || [ "$current" != "$want" ]; then
    printf '%s\n' "$want" > "$conf.new"
    chmod 0644 "$conf.new"
    chown 0:0 "$conf.new"
    mv "$conf.new" "$conf"
    change "ops.conf B2_S3_ENDPOINT set"
  fi
  [ "$(stat -c %a "$conf")" = 644 ] || chmod 0644 "$conf"
}

# The backup and uploader units are installed, not enabled: the first deploy enables the timers once images.env exists.
install_units() {
  local src u reload=0
  src=$here/backup/systemd
  for u in polycarpic-backup.service polycarpic-backup.timer polycarpic-uploader.service polycarpic-uploader.timer polycarpic-walbeat.service polycarpic-walbeat.timer; do
    [ -f "$src/$u" ] || die "$src/$u not found"
    if ! cmp -s "$src/$u" "/etc/systemd/system/$u"; then
      install -m 0644 -o 0 -g 0 "$src/$u" "/etc/systemd/system/$u"
      change "installed /etc/systemd/system/$u"
      reload=1
    fi
  done
  # the deploy units (POLY-100): installed, not enabled; first-deploy enables the project's timer
  src=$here/deploy/systemd
  for u in polycarpic-deploy@.service polycarpic-deploy@.timer; do
    [ -f "$src/$u" ] || die "$src/$u not found"
    if ! cmp -s "$src/$u" "/etc/systemd/system/$u"; then
      install -m 0644 -o 0 -g 0 "$src/$u" "/etc/systemd/system/$u"
      change "installed /etc/systemd/system/$u"
      reload=1
    fi
  done
  if [ "$reload" = 1 ]; then systemctl daemon-reload; fi
}

# chown and chmod follow a link: one in a secrets tree could hand another tree's secrets to this one's gid, so it stops the run and is left as
# found (POLY-104 S1).
refuse_link() { [ ! -L "$1" ] || die "$1 is a link; not changing it"; }

secrets_for() { # root services generated
  local root=$1 services=$2 generated=$3 svc pair f gid
  refuse_link "$root"
  ensure_dir "$root" 0700 0:0
  [ "$(stat -c %a "$root")" = 700 ] || chmod 0700 "$root"
  for svc in $services; do
    gid=$(gid_of "$svc" "$root")
    refuse_link "$root/$svc"
    ensure_dir "$root/$svc" 0750 "0:$gid"
    [ "$(stat -c %a "$root/$svc")" = 750 ] || chmod 0750 "$root/$svc"
    # every file already there, set-secret's included: owner only, the value is never opened
    for f in "$root/$svc"/*; do
      if [ ! -f "$f" ] || [ -L "$f" ]; then continue; fi
      [ "$(stat -c %u:%g "$f")" = "0:$gid" ] || { chown "0:$gid" "$f"; change "owner of ${f#"$ETC"/} set to 0:$gid"; }
    done
  done
  for pair in $generated; do
    svc=${pair%%/*}; f=$root/$pair; gid=$(gid_of "$svc" "$root")
    refuse_link "$f" # a dangling one too: generating would write through it
    if [ ! -e "$f" ]; then
      (umask 0377; head -c 32 /dev/urandom | base64 > "$f")
      change "generated ${f#"$ETC"/}"
    fi
    [ "$(stat -c %u:%g "$f")" = "0:$gid" ] || chown "root:$gid" "$f"
    [ "$(stat -c %a "$f")" = 440 ] || chmod 0440 "$f"
  done
  for pair in $PROVIDER_OFF_FILES; do
    svc=${pair%%/*}; f=$root/$pair; gid=$(gid_of "$svc" "$root")
    refuse_link "$f"
    if [ ! -e "$f" ]; then
      (umask 0377; echo none > "$f")
      change "wrote ${f#"$ETC"/} (provider off)"
    fi
    [ "$(stat -c %u:%g "$f")" = "0:$gid" ] || chown "root:$gid" "$f"
    [ "$(stat -c %a "$f")" = 440 ] || chmod 0440 "$f"
  done
}

host_secrets() { # secrets root reads and no service mounts (heartbeat_url): root:root 0700 directory, root:root 0400 files
  local root=$ETC/secrets old=$ETC/secrets/uploader/heartbeat_url new=$ETC/secrets/host/heartbeat_url
  refuse_link "$root/host"
  refuse_link "$new"
  ensure_dir "$root/host" 0700 0:0
  [ "$(stat -c %a "$root/host")" = 700 ] || chmod 0700 "$root/host"
  if [ -f "$old" ] && [ ! -e "$new" ]; then
    mv "$old" "$new"
    change "moved secrets/uploader/heartbeat_url to secrets/host/heartbeat_url"
  fi
  if [ -f "$new" ]; then
    [ "$(stat -c %u:%g "$new")" = "0:0" ] || chown 0:0 "$new"
    [ "$(stat -c %a "$new")" = 400 ] || chmod 0400 "$new"
  fi
}

host_env() { # file instance origin
  local file=$1 instance=$2 origin=$3
  put_file "$file" 0644 "TLS_MODE=real-domain
PUBLIC_ORIGIN=$origin
POLY_INSTANCE=$instance"
}

# MAIL_FROM is not a host-wide setting (POLY-100 R11): only auth and worker, the two services that hold the Resend key, list this file.
mail_env() { # file from
  put_file "$1" 0644 "MAIL_FROM=\"$2\""
}

# The operator's alert address (POLY-109): the worker's alone, never in the database, so no login role can redirect it. Without --alert-email an
# existing file is left as it is and none is invented: a missing file stops the next deploy's render, which a later run of this stage repairs.
alert_env() { # file
  put_file "$1" 0644 "OPERATOR_ALERT_EMAIL=\"$alert_email\""
}

# The two edge networks (POLY-100 R9): fixed names and subnets, created here because all three compose files declare them external.
# Present and equal changes nothing; present and different stops; nothing is ever replaced.
edge_networks() {
  local pair name subnet got
  for pair in polycarpic-edge-prod=10.201.30.0/28 polycarpic-edge-staging=10.202.30.0/28; do
    name=${pair%%=*}
    subnet=${pair#*=}
    if got=$(docker network inspect -f '{{.Driver}} {{range .IPAM.Config}}{{.Subnet}} {{end}}' "$name" 2> /dev/null); then
      [ "$got" = "bridge $subnet " ] || die "network $name exists as '${got% }' (want 'bridge $subnet'); not replacing it"
    else
      docker network create --driver bridge --subnet "$subnet" "$name" > /dev/null
      change "created network $name ($subnet)"
    fi
  done
}

# The render user (POLY-100 A18): uid and gid 10020, no shell, no home, in no other group, used by nothing but the isolated compose render.
# Present and equal changes nothing; present and different stops; nothing is ever modified.
render_user() {
  local name=polycarpic-render row want
  want="$name:x:10020:10020::/nonexistent:/usr/sbin/nologin"
  if row=$(getent passwd "$name"); then
    [ "$row" = "$want" ] || die "user $name exists as '$row' (want '$want'); not modifying it"
  else
    getent group "$name" > /dev/null 2>&1 || groupadd --system --gid 10020 "$name"
    useradd --system --uid 10020 --gid 10020 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$name"
    change "created user $name (10020)"
  fi
}

# edge.env (POLY-100 R9): what the shared Caddy needs, read by the deploy's compose calls. Written only when all three flags are given.
edge_env() {
  local allow=${staging_allow//,/ }
  # S20: Caddy substitutes {$NAME} before it parses the Caddyfile, so a value with a brace, a newline or stray whitespace could add a directive
  [[ "$domain" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || die "--domain must be a plain host name" 2
  [[ "$bind_addr" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die "--bind-addr must be an IPv4 address" 2
  [[ "$acme_email" =~ ^[^[:space:]@{}\"\'\\]+@[^[:space:]@{}\"\'\\]+$ ]] || die "--acme-email must be an address with no brace or quote" 2
  [[ "$allow" =~ ^[0-9a-fA-F:./]+( [0-9a-fA-F:./]+)*$ ]] || die "--staging-allow must be a comma-separated list of addresses or CIDRs" 2
  put_file "$ETC/edge.env" 0644 "POLY_DOMAIN=$domain
POLY_BIND_ADDR=$bind_addr
POLY_STAGING_ALLOW=\"$allow\"
POLY_TLS=$acme_email"
}

effective_mail_from() {
  if [ -n "$mail_from" ]; then echo "$mail_from"; return; fi
  local cur='' f
  for f in "$ETC/mail.env" "$ETC/host.env"; do # an old host.env still carries the key until the rerun drops it
    if [ -f "$f" ]; then
      cur=$(sed -n 's/^MAIL_FROM=//p' "$f" | sed -n -e '1{s/^"//' -e 's/"$//' -e 'p' -e '}')
      [ -z "$cur" ] || break
    fi
  done
  if [ -n "$cur" ] && check_mail_from "$cur"; then echo "$cur"; else echo "Polycarpic <no-reply@mail.$domain>"; fi
}

check_accounts() {
  local bad='' line user gid
  while IFS=: read -r user _ _ gid _; do
    [ "$user" = root ] && continue
    if service_gid "$gid"; then bad="$bad $user(primary gid $gid)"; fi
  done < <(getent passwd)
  while IFS= read -r line; do
    local name=${line%%:*} g rest
    rest=${line#*:*:}; g=${rest%%:*}; rest=${rest#*:}
    if service_gid "$g" || [ "$name" = docker ]; then
      for user in ${rest//,/ }; do [ "$user" = root ] || bad="$bad $user(in group $name, gid $g)"; done
    fi
  done < <(getent group)
  [ -z "$bad" ] || die "host accounts hold a service gid or the docker group:$bad"
}

stage_host() {
  validate_host_args
  find_volume_device
  local state
  state=$(volume_state)
  [ "$state" != foreign ] || die "$DEVICE holds data but no LUKS header; refusing to touch it. Detach it or wipe it by hand if it is meant to be reused"
  local mf
  mf=$(effective_mail_from)

  DAEMON_CHANGED=0
  write_daemon_json
  install_packages
  install_docker
  install_gh
  systemctl enable --now docker > /dev/null 2>&1 || true
  [ "$DAEMON_CHANGED" = 0 ] || systemctl restart docker
  edge_networks
  render_user
  unattended_upgrades
  systemctl enable --now unattended-upgrades > /dev/null 2>&1 || true
  no_swap
  no_core_dumps
  parser_host
  data_volume "$state"
  data_dirs
  state_files
  deploy_dirs
  secrets_for "$ETC/secrets" "$PROD_SERVICES" "$PROD_GENERATED"
  host_secrets
  if [ "$b2_endpoint_set" = 1 ]; then ops_endpoint; fi
  install_units
  secrets_for "$ETC/staging-secrets" "$STAGING_SERVICES" "$STAGING_GENERATED"
  host_env "$ETC/host.env" polycarpic-prod "https://app.$domain"
  host_env "$ETC/staging-host.env" polycarpic-staging "https://staging.$domain"
  mail_env "$ETC/mail.env" "$mf"
  mail_env "$ETC/staging-mail.env" "$mf"
  if [ "$alert_email_set" = 1 ]; then
    alert_env "$ETC/prod-alert.env"
    alert_env "$ETC/staging-alert.env"
  fi
  if [ -n "$bind_addr$staging_allow$acme_email" ]; then edge_env; fi
  check_accounts
  if [ "$changes" = 0 ]; then echo "host stage: no changes"; else echo "host stage: $changes changes"; fi
}

# ---------------------------------------------------------------- database stage

# The SCRAM-SHA-256 verifier is computed here, so Postgres never sees a plaintext password (R5).
emit_alters() { # root pair...
  python3 - "$@" <<'PY'
import base64, hashlib, hmac, os, sys
root = sys.argv[1]
for pair in sys.argv[2:]:
    role, rel = pair.split(":", 1)
    with open(os.path.join(root, rel), "rb") as fh:
        pw = fh.read().rstrip(b"\n")
    salt = os.urandom(16)
    it = 4096
    salted = hashlib.pbkdf2_hmac("sha256", pw, salt, it)
    ck = hmac.new(salted, b"Client Key", "sha256").digest()
    sk = hmac.new(salted, b"Server Key", "sha256").digest()
    b = lambda x: base64.b64encode(x).decode()
    print("ALTER ROLE %s PASSWORD 'SCRAM-SHA-256$%d:%s$%s:%s';" % (role, it, b(salt), b(hashlib.sha256(ck).digest()), b(sk)))
PY
}

# The project directory of every compose call of the database stage (POLY-160 R7). No render home yet: `/`, as the ops tool does; one that exists is used
# only as a real directory (no link), owned by root, mode 0755 and empty; anything else is not used, and the stage stops with nothing changed.
render_home() {
  local d=$STATE/deploy/render-home
  rh=/
  if [ ! -e "$d" ] && [ ! -L "$d" ]; then
    return 0
  fi
  if [ -L "$d" ] || [ ! -d "$d" ] || [ "$(stat -c '%u %a' "$d")" != "0 755" ] || [ -n "$(ls -A "$d")" ]; then
    return 1
  fi
  rh=$d
}

stage_database() {
  case "$project" in prod | staging) ;; *) usage ;; esac
  local root=$ETC/secrets pairs=() roles_sql
  [ "$project" = staging ] && root=$ETC/staging-secrets
  roles_sql=$here/roles.sql
  [ -f "$roles_sql" ] || roles_sql=$here/../packages/db/sql/roles.sql
  [ -f "$roles_sql" ] || die "roles.sql not found next to this script"
  pairs=(poly_app:web/db_password_app poly_auth:auth/db_password_auth poly_worker:worker/db_password_worker
    poly_migrator:migrate/db_password_migrator poly_operator:operator/db_password_operator)
  # poly_backup has a password only where the backup service exists (prod).
  [ "$project" = prod ] && pairs+=(poly_backup:backup/db_password_backup)

  render_home || die "render-path: $STATE/deploy/render-home is not a real directory owned by root, mode 0755 and empty; nothing changed"
  local dc=(docker compose -p "polycarpic-$project" --project-directory "$rh" --env-file /dev/null)
  local running
  running=$("${dc[@]}" ps --status running --services < /dev/null) || running=''
  grep -qx postgres <<< "$running" \
    || die "Postgres of $project is not running; start it first (the first deploy does)"

  # G13: the database itself, before roles.sql (POSTGRES_DB acts only on an empty data directory, never on one already initialised). Both statements are
  # fixed text on stdin to the local socket on the `postgres` database; a failed read stops, an existing database is left alone.
  local have
  have=$(printf '%s\n' "SELECT 1 FROM pg_database WHERE datname = 'polycarpic';" \
    | "${dc[@]}" exec -T postgres psql -X -tA -v ON_ERROR_STOP=1 -U postgres -d postgres) || die "could not read the database list of $project; nothing created"
  if [ -z "$have" ]; then
    printf '%s\n' "CREATE DATABASE polycarpic TEMPLATE template0;" | "${dc[@]}" exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres > /dev/null \
      || die "CREATE DATABASE polycarpic failed on $project"
    change "created database polycarpic on $project"
  elif [ "$have" != 1 ]; then
    die "unexpected answer reading the database list of $project; nothing created"
  fi

  "${dc[@]}" exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres -d polycarpic < "$roles_sql" > /dev/null \
    || die "roles.sql failed on $project"
  echo "roles.sql applied on $project"

  local errf rc=0
  errf=$(mktemp /dev/shm/provision-err.XXXXXX)
  {
    echo "SET log_statement = 'none';"
    echo "SET log_min_error_statement = 'panic';"
    emit_alters "$root" "${pairs[@]}"
  } | "${dc[@]}" exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres -d polycarpic > /dev/null 2> "$errf" || rc=$?
  sed -E 's/SCRAM-SHA-256\$[^ '"'"']*/[verifier]/g' "$errf" >&2
  rm -f "$errf"
  [ "$rc" = 0 ] || die "setting the login passwords failed on $project (exit $rc)"
  echo "database stage ($project): ${#pairs[@]} login passwords set"
}

case "$stage" in
  host) stage_host ;;
  database) stage_database ;;
  *) usage ;;
esac
