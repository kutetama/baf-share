"""Run the existing DB suite in a unique local project; never use installed app configuration."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import uuid

repo = Path(__file__).resolve().parents[2]
scratch = Path(os.environ.get('CI_SCRATCH', os.environ['TMPDIR'])).resolve()
work = Path(tempfile.mkdtemp(prefix='baf-db-', dir=scratch))
project = f'baf-ci-{uuid.uuid4().hex[:16]}'
stage = f'ITEM168-{project}'
env = os.environ.copy()
env.update(BAF_CI_STAGE=stage, PATH=f'{repo / "scripts/ci"}:{env["PATH"]}')
cli = str(repo / 'node_modules/.bin/supabase')
guard = '/data/actions-runner/guard/bin/docker'

def call(*args, **kwargs):
    return subprocess.run(args, env=env, check=True, **kwargs)

# Preserve the checked-in migrations/config and never overwrite a developer .env.local.
shutil.copytree(repo / 'supabase', work / 'supabase', ignore=shutil.ignore_patterns('.temp', '.branches'))
socks = []
ports = {}
for key in ['api', 'db', 'shadow']:
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    socks.append(sock)
    ports[key] = sock.getsockname()[1]
config = work / 'supabase/config.jsonc'
s = config.read_text()
# JSONC is accepted by the pinned Supabase CLI; replace only named existing scalar fields.
import re
s, count = re.subn(r'("project_id"\s*:\s*)"[^"]+"', lambda m: m[1] + json.dumps(project), s, count=1)
assert count == 1
for old, new in [(54321, ports['api']), (54322, ports['db']), (54320, ports['shadow'])]:
    s = re.sub(rf'("(?:port|shadow_port)"\s*:\s*){old}\b', lambda m: m[1] + str(new), s)
config.write_text(s)
print(f'Isolated Supabase project {project}; loopback ports {ports}', flush=True)
for sock in socks:
    sock.close()
try:
    # CLI 3.4 spawns docker through PATH. Our wrapper adds labels before creation and
    # chains to the existing guard; it does not change the shared guard or socket.
    # CLI output includes generated local keys, so retain it privately, never in Actions logs.
    with open(work / 'start.log', 'w', opener=lambda p, f: os.open(p, f, 0o600)) as log:
        call(cli, '--workdir', str(work), 'start', '-x',
             'studio,imgproxy,mailpit,postgres-meta,realtime,edge-runtime,logflare,vector,supavisor',
             stdout=log, stderr=subprocess.STDOUT, timeout=600)
    status = json.loads(subprocess.check_output([cli, '--workdir', str(work), 'status', '-o', 'json'], env=env, stderr=subprocess.DEVNULL))
    values = {'NEXT_PUBLIC_SUPABASE_URL': status['API_URL'],
              'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY': status.get('PUBLISHABLE_KEY') or status['ANON_KEY'],
              'SUPABASE_SECRET_KEY': status.get('SECRET_KEY') or status['SERVICE_ROLE_KEY']}
    if not all(values.values()):
        raise RuntimeError('Local Supabase status did not supply all three test settings')
    env.update(values)
    call('npm', 'run', 'test:db', cwd=repo, timeout=300)
finally:
    # The generated config selects only our unique project; no backups are retained.
    try:
        subprocess.run([cli, '--workdir', str(work), 'stop', '--no-backup'], env=env,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90)
    except subprocess.TimeoutExpired:
        print('Scoped stop timed out; applying exact ownership-stage cleanup', flush=True)
    # Each deletion is restricted to the exact unique ownership stage, including partial starts.
    for kind in ['container', 'volume', 'network']:
        ids = subprocess.check_output([guard, kind, 'ls', '-q', '--filter', f'label=toaster.stage={stage}',
                                       '--filter', 'label=toaster.owner=baf-share',
                                       *(['-a'] if kind == 'container' else [])], env=env, text=True).split()
        for resource in ids:
            call(guard, kind, 'rm', *(['-f'] if kind == 'container' else []), resource,
                 stdout=subprocess.DEVNULL)
    print(f'Cleaned only {stage}; scratch retained until runner temp cleanup: {work}', flush=True)
