"""Independent cleanup for cancelled Supabase jobs; uses a receipt written before Docker starts."""
import json
from pathlib import Path
import re
import subprocess
import sys

GUARD = '/data/actions-runner/guard/bin/docker'


def cleanup(scratch):
    receipt = Path(scratch) / 'baf-db-state.json'
    if not receipt.exists():
        return
    state = json.loads(receipt.read_text())
    stage = state['stage']
    if not re.fullmatch(r'ITEM168-baf-ci-[0-9a-f]{16}', stage):
        raise ValueError('Unexpected cleanup ownership stage')
    failures = []
    for kind in ['container', 'volume', 'network']:
        ids = subprocess.check_output([
            GUARD, kind, 'ls', '-q', '--filter', f'label=toaster.stage={stage}',
            '--filter', 'label=toaster.owner=baf-share', '--filter', 'label=toaster.purpose=test',
            *(['-a'] if kind == 'container' else []),
        ], text=True).split()
        for resource in ids:
            rc = subprocess.run([GUARD, kind, 'rm', *(['-f'] if kind == 'container' else []), resource],
                                stdout=subprocess.DEVNULL).returncode
            if rc:
                failures.append(f'{kind}:{resource}')
    if failures:
        raise RuntimeError('Scoped cleanup failed for ' + ', '.join(failures))
    print(f'Cleaned only {stage}; receipt retained for idempotent final cleanup', flush=True)


if __name__ == '__main__':
    cleanup(sys.argv[1])
