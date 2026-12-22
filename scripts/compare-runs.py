#!/usr/bin/env python3
"""Compare two gna runs (build/runs/NAME): pass/fail sets and per-test times."""
import re, sys, pathlib

def load(name):
    d = pathlib.Path(__file__).resolve().parent.parent / 'build/runs' / name / 'testsuite/gna'
    res = {}
    for f in d.glob('*.testresult'):
        txt = f.read_text(errors='replace')
        m = re.search(r'time="([0-9.]+)"', txt)
        res[f.stem] = ('fail' if '<failure' in txt or '<error' in txt else 'pass',
                       float(m.group(1)) if m else 0.0)
    return res

a, b = sys.argv[1], sys.argv[2]
A, B = load(a), load(b)
pa = {t for t, (r, _) in A.items() if r == 'pass'}
pb = {t for t, (r, _) in B.items() if r == 'pass'}
print(f'{a}: {len(pa)} of {len(A)} pass;  {b}: {len(pb)} of {len(B)} pass')
print(f'pass in {a} only:', ' '.join(sorted(pa - pb)) or '-')
print(f'pass in {b} only:', ' '.join(sorted(pb - pa)) or '-')
ta = sum(t for _, t in A.values()); tb = sum(t for _, t in B.values())
print(f'total test time: {a} {ta:.0f} s, {b} {tb:.0f} s (ratio {tb / ta:.2f})')
slow = sorted(((B[t][1], t, A.get(t, ('', 0))[1]) for t in B if B[t][1] > 25), reverse=True)
print(f'{b} tests over 25 s:', ', '.join(f'{t} {s:.0f} s ({a} {n:.0f} s)' for s, t, n in slow) or '-')
