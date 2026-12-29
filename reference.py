"""Geometry oracle for valid jobs. Python standard library, assertions enabled."""
from copy import deepcopy
import json
from math import asin, atan, atan2, copysign, cos, dist, fsum, isfinite, radians, sin, sqrt, tan
from pathlib import Path
from random import Random
import subprocess

SEED = 129295
TOL = 1e-5
BANDS = ('nominal', 'possible', 'certain')


def direction(inc, bearing):
    i, a = radians(inc), radians(bearing)
    return sin(i)*sin(a), sin(i)*cos(a), cos(i)


def dot(v, w):
    return fsum(a*b for a, b in zip(v, w, strict=True))


# Positive abscissae and weights for 12-point Gauss-Legendre integration.
GAUSS = [
    (0.12523340851146892, 0.24914704581340279),
    (0.3678314989981802, 0.2334925365383548),
    (0.5873179542866175, 0.20316742672306592),
    (0.7699026741943047, 0.16007832854334622),
    (0.9041172563704749, 0.10693932599531843),
    (0.9815606342467192, 0.04717533638651183),
]


class Leg:
    def __init__(self, start, end, xyz, normal):
        self.md, self.length = start[0], end[0]-start[0]
        a, b = direction(*start[1:]), direction(*end[1:])
        theta = 2*asin(dist(a, b)/2)
        self.half = theta/2
        # The ratio factor corrects the arithmetic mean of endpoint directions.
        ratio = tan(self.half)/self.half if theta else 1
        self.xyz = [x+self.length*ratio*(u+v)/2 for x, u, v in zip(xyz, a, b)]
        self.origin = dot(xyz, normal)
        self.end = dot(self.xyz, normal)
        self.p, q = dot(normal, a), dot(normal, b)
        self.c = (q-self.p*cos(theta))*self.half/sin(theta) if theta else 0
        self.levels = [self.origin, self.end]
        if self.p*q < 0 and theta:
            angle = atan2(abs(self.p)*sin(theta), abs(q)+abs(self.p)*cos(theta))
            self.levels.append(self.at(angle/theta))

    def at(self, f):
        # f = fraction of measured depth. Substitute z = tan(f*theta/2)/(theta/2)
        # into the integral of the great-circle direction to get a rational function.
        z = tan(f*self.half)/self.half if self.half else f
        return self.origin+self.length*z*(self.p+self.c*z)/(1+(z*self.half)**2)

    def roots(self, face):
        d = (face-self.origin)/self.length
        a, b, c = self.c-d*self.half**2, self.p, -d
        if abs(self.length)*max(abs(a), abs(b)) < 1e-12:
            return
        disc = b*b-4*a*c
        if disc < 0:
            return
        q = -(b+copysign(sqrt(disc), b))/2
        roots = ([q/a] if a else [])+([c/q] if q else [])
        for z in roots:
            f = atan(z*self.half)/self.half if self.half else z
            if 0 < f < 1:
                yield f

    def clips(self, lo, hi):
        if lo > hi+1e-11:
            return
        cuts = sorted({0, 1, *self.roots(lo), *self.roots(hi)})

        def inside(f):
            return lo-1e-10 <= self.at(f) <= hi+1e-10

        for i, f in enumerate(cuts):
            md = self.md+f*self.length
            if inside(f):
                yield md, md
            if i+1 < len(cuts) and inside((f+cuts[i+1])/2):
                yield md, self.md+cuts[i+1]*self.length

    def average(self, lo, hi, uncertainty):
        # Integrate the pointwise overlap of the admissible shifts with [-u,u].
        u = uncertainty
        cuts = {0, 1}
        for y in (lo-u, hi-u, lo+u, hi+u):
            cuts.update(self.roots(y))
        cuts = sorted(cuts)
        for x, y in zip(cuts, cuts[1:]):
            half = (y-x)/2
            for abscissa, w in GAUSS:
                for sign in (-1, 1):
                    p = self.at(x+half*(1+sign*abscissa))
                    width = max(0, min(u, p-lo)-max(-u, p-hi))
                    yield self.length*half*w*width/(2*u)


def reference(job):
    survey = job['survey']
    normal = direction(-job['dip'], job['azimuth'])
    xyz = [0, 0, 0]
    stations, legs = [[0, *xyz, 0]], []
    u, offset, h = job['uncertainty'], job['offset'], job['thickness']/2
    critical = [-u, u]
    for start, end in zip(survey, survey[1:]):
        leg = Leg(start, end, xyz, normal)
        legs.append(leg)
        xyz = leg.xyz
        stations.append([end[0], *xyz, leg.end])
        for y in leg.levels:
            for shift in (y-offset-h, y-offset+h):
                if -u < shift < u:
                    critical.append(shift)

    def clip(width):
        merged = []
        if width >= -1e-11:
            for leg in legs:
                for a, b in leg.clips(offset-width, offset+width):
                    if merged and a <= merged[-1][1]+1e-8:
                        merged[-1][1] = max(merged[-1][1], b)
                    else:
                        merged.append([a, b])
        return dict(intervals=merged, length=fsum(b-a for a, b in merged))

    shifts = []
    for x in sorted(critical):
        if not shifts or x-shifts[-1] > 1e-9:
            shifts.append(x)
    nominal = clip(h)
    mean = (fsum(v for leg in legs for v in leg.average(offset-h, offset+h, u))
            if u else nominal['length'])
    return dict(stations=stations, critical=shifts, nominal=nominal, mean=mean,
                possible=clip(h+u), certain=clip(h-u))


def audit(result):
    """Structural invariants for a solver report with a valid input."""
    if not __debug__:
        raise RuntimeError('Enable assertions')
    assert set(result) == {'job', 'stations', 'mean', 'critical', *BANDS}
    job = result['job']
    survey = job['survey']
    depth, u = survey[-1][0], job['uncertainty']

    def numeric(x):
        return type(x) in (float, int) and isfinite(x)

    for row, station in zip(survey, result['stations'], strict=True):
        assert len(station) == 5 and all(map(numeric, station))
        assert row[0] == station[0]
    crit = result['critical']
    assert crit and all(map(numeric, crit)) and sorted(set(crit)) == crit
    assert abs(crit[0]+u) < TOL and abs(crit[-1]-u) < TOL
    for name in BANDS:
        band = result[name]
        assert set(band) == {'intervals', 'length'}
        last = -1
        for a, b in band['intervals']:
            assert numeric(a) and numeric(b) and last < a <= b <= depth+1e-9
            last = b
        assert numeric(band['length'])
        assert abs(band['length']-fsum(b-a for a, b in band['intervals'])) < TOL
    lo, mid, hi = (result[k]['length'] for k in ('certain', 'nominal', 'possible'))
    assert numeric(result['mean']) and lo-TOL <= result['mean'] <= hi+TOL
    assert lo-TOL <= mid <= hi+TOL
    return True


def check(result, errors=None):
    """Recompute all geometry and fail on missing contacts or errors over 10 µm."""
    audit(result)
    expected = reference(result['job'])

    def compare(got, ref, key):
        if isinstance(ref, dict):
            for k, value in ref.items():
                compare(got[k], value, k)
        elif isinstance(ref, list):
            assert len(got) == len(ref), (key, got, ref)
            for a, b in zip(got, ref):
                compare(a, b, key)
        else:
            diff = abs(got-ref)
            assert diff <= TOL, (key, got, ref)
            if errors is not None:
                errors[key] = max(diff, errors.get(key, 0))

    compare(result, expected, 'report')
    return True


def cases():
    def job(survey, offset=0, thickness=4, uncertainty=1):
        return dict(survey=survey, dip=0, azimuth=0, offset=offset,
                    thickness=thickness, uncertainty=uncertainty)
    # Entry, plateau on the face, isolated collar touch and a hidden double pass.
    yield job([[0, 0, 0], [70, 0, 0]], 25)
    yield job([[0, 90, 0], [20, 90, 90], [60, 90, 100]], 2)
    yield job([[0, 90, 0], [20, 110, 0]], 2)
    yield job([[0, 45, 0], [100, 135, 0]], 12)
    yield job([[0, 45, 0], [100, 135, 0]], 12, 2, 1)
    yield job([[0, 90, 0], [70, 90.000001, 0]], 0, .001, 0)
    yield job([[0, 15, 175], [650, 165, 175]], 70, .001, 110)
    yield job([[0, 0, 0], [10, 0, 180], [40, 0, 0]], 8, 4, 0)
    rng = Random(SEED)

    def draw(a, b):
        return round(rng.uniform(a, b), 6)

    for i in range(600):
        dip, azimuth = draw(0, 90), draw(0, 359.9)
        survey = [[0, draw(0, 180), draw(0, 359.9)]]
        for _ in range(rng.randint(1, 12)):
            md, inc, azi = survey[-1]
            while True:
                j, k = draw(0, 180), draw(0, 359.9)
                if dot(direction(inc, azi), direction(j, k)) > -0.84:
                    break
            survey.append([md+rng.randint(1, 250), j, k])
        h = rng.choice([.001, draw(.1, 5), draw(2, 90)])
        u = rng.choice([0, .001, draw(.1, 30), draw(.1, 90)])
        item = job(survey, 0, h, u)
        item.update(dip=dip, azimuth=azimuth)
        ref = reference(item)
        # Deliberately center some layers at an interior projected point.
        k = rng.randrange(len(survey)-1)
        if i % 3 == 0:
            offset = draw(-250, 350)
        elif i % 3 == 1:
            offset = ref['stations'][k][4]+draw(-10, 10)
        else:
            leg = Leg(survey[k], survey[k+1], ref['stations'][k][1:4],
                      direction(-dip, azimuth))
            offset = leg.at(rng.random())
        item['offset'] = round(offset, 6)
        yield item


def corrupt(answers):
    # Keep reports structurally valid wherever possible.
    damaged = []
    for name in BANDS:
        item = deepcopy(answers[0])
        item[name]['intervals'][0][0] += .001
        item[name]['intervals'][0][1] += .001
        damaged.append(item)
    for i in range(1, 5):
        item = deepcopy(answers[0])
        item['stations'][1][i] += .01
        damaged.append(item)
    for name in BANDS:
        item = deepcopy(answers[2 if name == "nominal" else 0])
        item[name] = dict(intervals=[], length=0)
        damaged.append(item)
    item = deepcopy(answers[0])
    item['mean'] += .01
    damaged.append(item)
    item = deepcopy(answers[3])
    item['critical'].insert(1, 0)
    damaged.append(item)
    item = deepcopy(answers[3])
    item['nominal']['intervals'].pop()
    damaged.append(item)
    for bad in damaged:
        try:
            check(bad)
        except AssertionError:
            continue
        raise AssertionError('Corrupt report accepted')
    return len(damaged)


def main():
    jobs = list(cases())
    program = """
      import {solve} from './core.mjs'
      import {readFileSync} from 'node:fs'
      const jobs=JSON.parse(readFileSync(0,'utf8'))
      console.log(JSON.stringify(jobs.map(job=>solve(job))))
    """
    answers = json.loads(subprocess.check_output(
        ['node', '--input-type=module', '-e', program], input=json.dumps(jobs),
        cwd=Path(__file__).resolve().parent, text=True))
    errors = {}
    for i, (job, result) in enumerate(zip(jobs, answers, strict=True)):
        assert result['job'] == job
        try:
            check(result, errors)
        except AssertionError as e:
            raise AssertionError((i, job, e)) from e
    counts = [len(r['nominal']['intervals']) for r in answers]
    print(f'PASS seed {SEED}, {len(jobs)} jobs, {counts.count(0)} no nominal hit, '
          f'{sum(c > 1 for c in counts)} multiple nominal spans, '
          f'{corrupt(answers)} corruptions caught')
    print('Max absolute differences in metres',
          ', '.join(f'{key} {v:.3g}' for key, v in sorted(errors.items())))


if __name__ == '__main__':
    main()
