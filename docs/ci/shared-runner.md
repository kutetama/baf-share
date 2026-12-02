# ITEM168: shared A5000-31 runner preparation

This pull request remains a draft. **러너 등록 전에는 대기 상태로 남음.** Do not merge or register as part of this preparation.

## Execution contract

- Runs on `[self-hosted, a5000-31]`, with a 120-minute job timeout including the installed global job-hook wait; the lock's existing stale threshold is 180 minutes.
- The existing `/data/actions-runner/hooks/job-started.sh` and `job-completed.sh` own `/data/actions-runner/.joblock` and call the existing guard snapshot. Workflows must never acquire or remove that lock themselves.
- Every job first verifies `/data/actions-runner/guard/bin/docker`. Concurrency cancels superseded runs for the same PR/ref. Token permissions are contents:read; checkout does not persist credentials; fork PR jobs are excluded.
- This is a trusted private-repository runner sharing an operational host, not a security sandbox. The Docker CLI guard does not isolate arbitrary socket access. Keep private-repo fork workflow execution disabled and restrict write access to trusted collaborators. Do not expose secrets to PR code.
- Workspaces are under `/data/actions-runner/baf-share/_work/baf-share/baf-share`. Scratch, npm/pnpm/pip caches and TMPDIR use the runner's /data temp area. Final cleanup removes only untracked/generated files inside this exact repository checkout. Git-tracked source remains; the runner cleans RUNNER_TEMP after the job.

Node 24.19.0. The existing app and DB jobs remain separate. Type generation precedes the clean-checkout type check. DB tests copy config.jsonc/migrations into scratch, replace project_id and allocate free ports per run. The pinned Supabase 3.4 CLI invokes docker via PATH; the repository wrapper adds ownership labels and json-file 10m x3 limits before forwarding every command through the existing shared Docker guard. Published ports are loopback-only. Generated local test credentials stay in the test process/private scratch log and are never printed to Actions logs. The scoped supabase stop --no-backup and exact ownership-stage fallback clean up partial starts.

## Registration: prepared, not executed

1. The coordinator chooses a registration window after ITEM149 Docker migration and verifies the shared guard/hooks still apply to the selected daemon. Check disk capacity and the private/fork trust policy before use.
2. Inspect `scripts/ci/register-runner.sh`; running it without arguments only prints the plan. Its pinned runner 2.338.2 archive SHA-256 comes from the official actions/runner release asset. Host/user/capacity/existing-path checks each fail explicitly before any write or token request.
3. Only after approval, run `bash scripts/ci/register-runner.sh --apply-after-item149` as minds on test2. This creates only the new `baf-share` runner directory, requests a short-lived repository registration token without logging it, registers `a5000-31-baf-share`, connects the existing hooks/guard and enables `gh-runner-baf-share.service` under user systemd. It refuses any existing runner directory or unit and never uses --replace or sudo.
4. Check the runner is online, verify a single queued run including guard resolution/hooks, review both bots, then let the coordinator decide whether to merge. Runner registration does not authorize deployment or PR merging.

The service matches the existing four: sg docker, Nice=10, CPUQuota=600%, MemoryMax=12G, KillMode=mixed, TimeoutStopSec=30. No existing runner files, hooks, global lock, guard or operational containers are changed by this PR.

Cancellation cleanup uses a receipt written to job scratch before Docker creation and an independent `always()` workflow step before checkout cleanup. Ordinary process cleanup remains in place; the separate step reclaims exact owned resources after SIGTERM, and repeated cleanup is harmless.
