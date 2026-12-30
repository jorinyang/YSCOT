"""Run the complete isolated classroom suite. No site URL or live data required."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ENGINES = ['chromium', 'webkit']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engines', nargs='+', choices=ENGINES, default=ENGINES)
    parser.add_argument('--jobs', type=int, choices=(1, 2), default=1)
    parser.add_argument('--output', type=Path, help='New folder for logs and results.json')
    for engine in ENGINES:
        parser.add_argument('--' + engine + '-executable')
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=False)
    suites = sorted(p for p in HERE.glob('*.py')
                    if p.name != 'run_all.py' and '__main__' in p.read_text('utf-8'))
    unit = ['node', '--test', *(str(p) for p in sorted(HERE.glob('*.test.mjs')))]
    browsers = list(dict.fromkeys(args.engines))
    jobs = []
    for suite in suites:
        for engine in browsers:
            cmd = [sys.executable, str(suite), '--browser', engine]
            executable = getattr(args, engine + '_executable')
            if executable:
                cmd += ['--executable', executable]
            jobs.append((engine, suite.stem, cmd))
    env = dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8', PYTHONDONTWRITEBYTECODE='1')

    def run(job):
        engine, name, command = job
        start = time.monotonic()
        result = subprocess.run(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                encoding='utf-8', errors='replace')
        output = result.stdout
        elapsed = round(time.monotonic() - start, 2)
        # A failed HTTP fixture thread can leave its caller's process exit code at 0.
        ok = result.returncode == 0 and 'Traceback (most recent call last)' not in output
        if args.output:
            (args.output / f'{engine}-{name}.log').write_text(output, encoding='utf-8')
        label = 'PASS' if ok else 'FAIL'
        print(f'{label}  {engine:9s} {name:24s} {elapsed:6.2f} s', flush=True)
        if not ok or engine == 'node':
            print(output, flush=True)
        return dict(engine=engine, suite=name, ok=ok, exit=result.returncode, seconds=elapsed,
                    checks=sum(line.strip().startswith('PASS') for line in output.splitlines()))

    results = [run(('node', 'unit', unit))]
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results += list(pool.map(run, jobs))
    if args.output:
        (args.output / 'results.json').write_text(json.dumps(results, indent=2), encoding='utf-8')
    passed = sum(item['ok'] for item in results)
    print(f'{passed} / {len(results)} runs passed, including Node.js and {len(suites)} suites per browser.')
    return int(passed != len(results))


if __name__ == '__main__':
    sys.exit(main())
