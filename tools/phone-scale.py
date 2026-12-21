"""Measure the outline and the foreground independently on the original PQ recordings.

Use original samples, before mapping them to a display. Save only scalar
measurements. One tick is 1/600 s. No browser coordinates enter the fit.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path

import av
import numpy as np
from scipy.ndimage import map_coordinates
from scipy.optimize import least_squares

hdr = import_module('phone-hdr')


def samples(path, ticks):
    with av.open(str(path)) as video:
        stream = video.streams.video[0]
        ctx = stream.codec_context
        if (stream.width, stream.height, stream.format.name, str(stream.time_base),
            ctx.color_trc, ctx.colorspace, ctx.color_primaries, ctx.color_range) != (
                1126, 2436, 'yuv420p10le', '1/600', 16, 9, 9, 1):
            raise ValueError('Expected the original 1126x2436 10-bit PQ video')
        stream.thread_type = 'AUTO'
        pending = set(ticks)
        for frame in video.decode(stream):
            if frame.pts in pending:
                yield frame.pts, tuple(map(hdr.plane, frame.planes))
                pending.remove(frame.pts)
            if not pending:
                break
        if pending:
            raise ValueError(f'Missing original timestamps {sorted(pending)}')


def dots(path):
    cx, cy = hdr.contact_at['menu'][0]
    y, x = np.mgrid[-100:100, -100:100] + .5
    r = np.hypot(x, y)
    sector = np.floor(np.arctan2(x, -y)/(2*np.pi)*112).astype(int) % 112
    times = [0, *range(1204, 1284, 10), *range(2940, 3020, 10)]
    result = []
    for tick, planes in samples(path, times):
        light = hdr.cut(planes, (cx-100, cy-100, cx+100, cy+100), False).reshape(r.shape)
        edge = np.zeros(112)
        np.maximum.at(edge, sector, np.where(light > .65, r, 0.))
        # Include half a pixel beyond the outermost pixel centre.
        radius = np.median(edge)+.5
        if edge.min() < 62 or edge.max() > 95:
            raise ValueError('Menu outline not isolated')
        # Avoid a brightness-dependent diameter. Measure the distance
        # between the centres of the two outer dots. The centre dot and
        # the two valleys define the same disjoint windows on ALL frames.
        patch = light[80:120, 45:155]
        xp = x[80:120, 45:155]
        energy = np.maximum(0, patch-np.median(patch, axis=0))
        alpha = np.clip((energy/np.quantile(energy, .997)-.02)/.9, 0., 1.)
        centres = []
        for window in (xp < -11.5, xp > 11.5):
            weights = alpha*window
            if weights.sum() < 30:
                raise ValueError('Missing symbol')
            centres.append((weights*xp).sum()/weights.sum())
        result.append([tick, round(float(2*radius), 4), round(float(centres[1]-centres[0]), 4)])
    return result


def menu_hold(path):
    # Median luma along the straight runs, then the reflective peak
    # orthogonal to each edge. Store an independent illuminated patch
    # under the rim to confirm that the stationary contact actually began.
    ticks = [9641, 9652, 9662, 9682, 9692, 9702, 9712, 9722, 9742, 9772,
             9802, 9832, 9862, 9892, 9922, 9952, 9983, 9993, 10013, 10023]
    result = []
    for tick, (y, _, _) in samples(path, ticks):
        vertical = [int(np.median(y[310:425, x:x+157], axis=0).argmax()+x) for x in (266, 960)]
        horizontal = [int(np.median(y[j:j+143, 560:890], axis=1).argmax()+j) for j in (80, 531)]
        patch = int(np.median(y[221, 560:890]))
        result.append([tick, vertical[0], horizontal[0], vertical[1], horizontal[1], patch])
    return result


def outline(light, locate=False):
    # Neighbouring buttons can touch the moving capsule. Use only the flat
    # top/bottom and the two shoulders where a gap is still observable.
    inside = light > .65
    centre = inside[:, 166:278]
    top = np.median(centre.argmax(axis=0))-98
    bottom = 98-np.median(centre[::-1].argmax(axis=0))
    radius = (bottom-top)/2
    t = (np.arange(-97.5, 98)-.5*(bottom+top))/radius
    rows = (.60 < abs(t)) & (abs(t) < .87)
    left = (~inside[rows, 222::-1]).argmax(axis=1)
    right = (~inside[rows, 222:]).argmax(axis=1)
    usable = (left > 90) & (right > 90)
    if usable.sum() < 4:
        raise ValueError('Too few isolated shoulder samples')
    # Resting capsule 348 x 132, axial half-length 108, end radius 66.
    resting = 108+66*np.sqrt(1-t[rows]**2)
    width = 348*np.median((left[usable]-1+right[usable])/(2*resting[usable]))
    dimensions = np.array([width, 2*radius])
    if not locate:
        return dimensions
    centre_x = np.median(1+right[usable]-left[usable])/2
    return dimensions, np.array([centre_x, (top+bottom)/2])


def register(reference):
    # Fit the blue strokes independently. The luminance of the glass and
    # the exposure of the glyphs both change during contact.
    y, x = np.mgrid[-31:32, -138:139]

    def feature(blue):
        return np.tanh((blue/np.quantile(blue, .996))**.65*1.5)

    def transform(ink, q):
        sx, sy, u, v = q
        return map_coordinates(ink, [y*sy+v+97.5, x*sx+u+221.5], order=1)

    target = transform(feature(reference), [1, 1, 0, 0])

    def fit(blue, start=None):
        ink = feature(blue)

        def error(q):
            return (transform(ink, q)-target).ravel()

        tracking = start is not None
        if not tracking:
            seeds = ([sx, sy, 0, 0] for sx in np.arange(1, 1.2, .02) for sy in np.arange(1, 1.23, .03))
            start = min(seeds, key=lambda q: np.mean(np.sqrt(.01+error(q)**2)))
        model = least_squares(error, start, loss='soft_l1', f_scale=.08, ftol=1.e-5, x_scale='jac')
        residual = np.mean(abs(model.fun))
        # Four early frames with changing illumination exceed .08. Keep
        # their residuals for an explicit sensitivity check on the track.
        if not model.success or residual > (.10 if tracking else .08):
            raise ValueError('Glyphs did not register')
        return model.x, residual
    return fit


def text(path):
    # Keep every decoded frame from contact until the centre starts moving.
    # Capture gaps are real, so never insert missing 60 Hz samples.
    centre = hdr.contact_at['controls'][0]
    times = {t: centre for t in (
        1936, 1946, 1966, 1986, 2006, 2026, 2036, 2046, 2056, 2066, 2086, 2096,
        2106, 2116, 2126, 2147, 2237, 2247, 2257, 2267, 2277, 2287, 2297, 2307,
        2317, 2327, 2337, 2347, 2387)}
    times.update(hdr.contact_at['controls'])
    y, x = np.mgrid[-98:98, -222:222]
    result = []
    for tick, planes in samples(path, times):
        cx, cy = times[tick]
        r, g, b = hdr.pixels(planes, x+cx, y+cy, True)
        dimensions = outline(hdr.luminance(r, g, b))
        blue = np.maximum(0, b-r)
        if tick == 0:
            rest = dimensions
            fit = register(blue)
        (sx, sy, dx, dy), _ = fit(blue)
        # Width/height of glass, x/y scale of ink, offset of the ink
        # centre from rest in recording pixels (undo the moving crop).
        result.append([tick, *np.round(dimensions/rest, 5), *np.round((sx, sy), 5),
                       *np.round((dx+cx-centre[0], dy+cy-centre[1]), 4)])
    return result


def drag(path):
    # Use all original timestamps, keeping even rapid reversals. The crop
    # follows the previous label, never the size predicted by a model.
    import csv
    csv_path = Path(__file__).resolve().parent.parent / 'phone-luminance.csv'
    with csv_path.open(encoding='utf8') as f:
        ticks = {int(r['pts_600']) for r in csv.DictReader(f) if
                 r['clip'] == 'controls' and 1936 <= int(r['pts_600']) <= 6742}
    origin = np.array(hdr.contact_at['controls'][0])
    previous = np.array([1., 1., 0., 0.])
    y, x = np.mgrid[-98:98, -222:222]
    rows, release = [], []
    for tick, planes in samples(path, {0, *ticks}):
        offset = np.rint(previous[2:]).astype(int)
        cx, cy = origin+offset
        r, g, b = hdr.pixels(planes, x+cx, y+cy, True)
        # The reflective shoulder drops below threshold after release.
        if tick <= 6370:
            dims, centre = outline(hdr.luminance(r, g, b), locate=True)
        blue = np.maximum(0, b-r)
        if tick == 0:
            fit, rest, anchor = register(blue), dims, centre
        start = previous.copy()
        start[2:] -= offset
        previous, residual = fit(blue, start)
        previous[2:] += offset
        if tick < 2387:
            continue
        if tick > 6370:
            release.append([tick, *np.round(previous, 5)])
            continue
        rows.append([tick, *np.round(dims/rest, 5), *np.round(previous, 5),
                     *np.round(centre-anchor+offset, 4), round(float(residual), 5)])
    if len(rows) != 351 or len(release) != 33:
        raise ValueError('Incomplete drag timeline')
    return dict(columns=['tick', 'glassX', 'glassY', 'inkX', 'inkY', 'dx', 'dy',
                         'glassDx', 'glassDy', 'meanError'], rows=rows,
                releaseColumns=['tick', 'inkX', 'inkY', 'dx', 'dy'], release=release)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('menu', type=Path)
    parser.add_argument('controls', type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--pull', type=Path, help='Also write the 351-frame two-axis drag measurements')
    args = parser.parse_args()
    record = dict(dots=dots(args.menu), text=text(args.controls), menu=menu_hold(args.menu))
    with args.out.open('x', encoding='utf8', newline='\n') as out:
        json.dump(record, out, allow_nan=False, separators=(',', ':'))
        out.write('\n')
    print(len(record['dots'])-1, 'symbol frames and', len(record['text'])-1, 'label frames plus rest')
    if args.pull:
        track = drag(args.controls)
        with args.pull.open('x', encoding='utf8', newline='\n') as out:
            json.dump(track, out, allow_nan=False, separators=(',', ':'))
            out.write('\n')
        print(len(track['rows']), 'paired outline and glyph poses')
