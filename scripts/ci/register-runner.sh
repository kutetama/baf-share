#!/usr/bin/env bash
# Preparation only: no token request or host mutation without the explicit apply argument.
set -euo pipefail
repo=baf-share
version=2.338.2
checksum=baebf204307bac6193480852732f0aba2ae97b6c5597c244f4d5558390147c40
if [ "${1:-}" != --apply-after-item149 ]; then
  printf '%s\n' "PREPARED ONLY: $repo, a5000-31-$repo, labels self-hosted/a5000-31" \
    'Coordinator must approve registration timing after ITEM149 Docker migration.' \
    'Then run this script with --apply-after-item149 on A5000-31 as minds.' \
    'Apply downloads a verified runner archive, requests a short-lived GitHub token,' \
    'registers a NEW repository runner, connects EXISTING hooks/guard, and installs a user service.'
  exit 0
fi
[ "$(hostname)" = test2 ] || { echo "Wrong host" >&2; exit 1; }
[ "$(id -un)" = minds ] || { echo "Wrong user" >&2; exit 1; }
root_pct=$(df --output=pcent / | tail -1 | tr -dc '0-9')
data_free=$(df -B1 --output=avail /data | tail -1 | tr -d ' ')
[[ "$root_pct" =~ ^[0-9]+$ && "$data_free" =~ ^[0-9]+$ ]] || { echo "Invalid disk measurement" >&2; exit 1; }
[ "$root_pct" -lt 85 ] || { echo "Root disk stop threshold" >&2; exit 1; }
[ "$data_free" -ge 21474836480 ] || { echo "/data disk stop threshold" >&2; exit 1; }
base=/data/actions-runner
runner="$base/$repo"
unit="$HOME/.config/systemd/user/gh-runner-$repo.service"
# No --replace, overwrites, updates to other runners, or changes to the global lock.
[ ! -e "$runner" ] || { echo "Runner already exists" >&2; exit 1; }
[ ! -e "$unit" ] || { echo "Service already exists" >&2; exit 1; }
for path in "$base/hooks/job-started.sh" "$base/hooks/job-completed.sh" "$base/guard/bin/docker" "$base/guard/snapshot.sh"; do
  test -x "$path"
done
archive_dir=/data/item168-runner-prep/bulk/runner-download
mkdir -p "$archive_dir"
export TMPDIR=/data/item168-runner-prep/tmp
mkdir -p "$TMPDIR"
archive="$archive_dir/actions-runner-linux-x64-$version.tar.gz"
curl -fL --retry 2 "https://github.com/actions/runner/releases/download/v$version/actions-runner-linux-x64-$version.tar.gz" -o "$archive"
echo "$checksum  $archive" | sha256sum -c -
mkdir "$runner"
tar -xzf "$archive" -C "$runner"
cd "$runner"
# Never print or persist the registration token; do not run this script with shell tracing.
set +x
token=$(gh api --method POST "repos/kutetama/$repo/actions/runners/registration-token" --jq .token)
ACTIONS_RUNNER_INPUT_TOKEN="$token" ./config.sh --unattended --url "https://github.com/kutetama/$repo" \
  --name "a5000-31-$repo" --labels a5000-31 --work _work
unset token
cat >> .env <<'ENV'
ACTIONS_RUNNER_HOOK_JOB_STARTED=/data/actions-runner/hooks/job-started.sh
ACTIONS_RUNNER_HOOK_JOB_COMPLETED=/data/actions-runner/hooks/job-completed.sh
PATH=/data/actions-runner/guard/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ENV
mkdir -p "$HOME/.config/systemd/user"
cat > "$unit" <<UNIT
[Unit]
Description=GitHub Actions self-hosted runner (kutetama/$repo)
After=network-online.target

[Service]
WorkingDirectory=$runner
ExecStart=/usr/bin/sg docker -c $runner/run.sh
Restart=always
RestartSec=10
KillMode=mixed
TimeoutStopSec=30
Nice=10
CPUQuota=600%
MemoryMax=12G

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now "gh-runner-$repo.service"
systemctl --user is-active "gh-runner-$repo.service"
# Registration is distinct from merging. Keep the workflow PR draft until reviewed.
