"""Fit the dark idle specular band after aligning subpixel crest positions.

Run phone-curves.py first. Dimensions and widths below are decoded pixels.
Use the optional --web with verify-phone-rim.mjs's 3x black control PNG.
PNG intensities are only relative to the page white, not HDR readings.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path

import av
import numpy as np
from scipy.optimize import least_squares

hdr = import_module('phone-hdr')


def half_height(levels, distances, baseline):
    # Nearest crossing to the crest, even if noise creates a second one.
    target = (levels[0] + baseline) / 2
    j = np.flatnonzero(levels <= target)[0]
    f = (target - levels[j-1]) / (levels[j] - levels[j-1])
    return distances[j-1] + f * (distances[j] - distances[j-1])


def widths(box, coords, xx, yy, light, outer, inner):
    x, y, w, h = box
    u, v = np.asarray(coords, dtype=float).T + .5

    def distance(p, a=u, b=v):
        cx, cy, r, *length = p
        return r - np.hypot(np.maximum(abs(a - cx) - sum(length), 0), b - cy)

    initial = [x+w/2, y+h/2, h/2-1]
    # An axis-aligned integer crop may be one pixel wider than the
    # measured diameter. Fit a horizontal span only for actual capsules.
    if w - h > 1:
        initial.append((w-h)/2)
    fit = least_squares(distance, initial, loss='soft_l1', f_scale=.35)
    if not fit.success:
        raise ValueError('No convergence in crest fit')
    cx, cy, r, *length = fit.x
    a, b = xx+.5-cx, yy+.5-cy
    nx = np.sign(a) * np.maximum(abs(a) - sum(length), 0)
    d = distance(fit.x, xx+.5, yy+.5)
    # Same upper-left and lower-right bright arcs for all controls.
    facing = abs(nx+b) / np.maximum(1, np.hypot(nx,b)) / np.sqrt(2)
    ds = np.arange(-2.5, 2.51, .25)
    vals = np.array([np.median(light[(facing >= .78) & (abs(d-t) < .17)]) for t in ds])
    if not np.all(np.isfinite(vals)):
        raise ValueError('Undersampled rim')
    p = vals.argmax()
    left = -half_height(vals[p::-1], ds[p::-1], outer)
    right = half_height(vals[p:], ds[p:], inner)
    return [float(z) for z in (r, left, right, left+right, vals[p])]


def source(path, clip, landscape):
    result = {}
    groups = {}
    for name, rows in clip['profiles'].items():
        for row in rows:
            if not row['gray']:
                groups.setdefault(row['pts'], []).append((name, row))
    with av.open(str(path)) as media:
        stream = media.streams.video[0]
        if (stream.width, stream.height, str(stream.time_base)) != (1126, 2436, '1/600'):
            raise ValueError('Wrong video size or clock')
        stream.thread_type = 'AUTO'
        for tick, rows in sorted(groups.items()):
            if tick:
                media.seek(max(0, tick-60), stream=stream)
            frame = next(f for f in media.decode(stream) if f.pts >= tick)
            if frame.pts != tick:
                raise ValueError('Wrong frame time')
            planes = tuple(map(hdr.plane, frame.planes))
            for name, row in rows:
                x, y, w, h = row['box']
                rect = (int(x)-8, int(y)-8, int(x+w)+8, int(y+h)+8)
                xx, yy = hdr.region(rect)
                light = hdr.cut(planes, rect, landscape)
                u, v = np.array(row['pixels']).T
                peaks = hdr.luminance(*hdr.pixels(planes, u, v, landscape))
                if not np.allclose(peaks, row['peaks'], rtol=0, atol=.000501):
                    raise ValueError('This source does not match the measured border data')
                result.setdefault(name, []).append(widths(
                    row['box'], row['pixels'], xx, yy, light, row['outside'], row['fill']))
    return result


def browser(path):
    import cv2
    frame = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if frame is None or frame.shape != (666, 840, 3):
        raise ValueError('Use the 3x fixture PNG from verify-phone-rim.mjs')
    x, y = hdr.region((40, 37, 188, 185))
    rgb = frame[y, x, ::-1] / 255
    light = 100 * (np.where(rgb < .04045, rgb/12.92, ((rgb+.055)/1.055)**2.4)
                   @ [.2126, .7152, .0722])
    u, v = x+.5-114, y+.5-111
    d = 66 - np.hypot(u, v)
    inside = (d >= -1.5) & (d < 5)
    angle = np.floor((np.arctan2(u, -v)/(2*np.pi)+1) % 1 * 104)
    ids = []
    for section in range(104):
        candidates = np.flatnonzero(inside & (angle == section))
        ids.append(candidates[np.argmax(light[candidates])])
    return widths((48, 45, 132, 132), np.stack([x[ids], y[ids]], axis=1),
                  x, y, light, np.median(light[(d >= -8) & (d < -5)]),
                  np.median(light[(d >= 10) & (d < 17)]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    keys = ('folders', 'menu', 'controls')
    for name in keys:
        parser.add_argument(name, type=Path)
    parser.add_argument('plot', type=Path, help='phone-curves.py JSON')
    parser.add_argument('--web', type=Path, nargs='+')
    args = parser.parse_args()
    data = json.loads(args.plot.read_text(encoding='utf8'))
    print(' '.join(['control', 'samples', 'crest_radius', 'outside', 'inside', 'total', 'level']))
    controls = []
    for key in keys:
        measurements = source(getattr(args, key), data[key], key == 'controls')
        for name, rows in measurements.items():
            middle = np.median(rows, axis=0)
            controls.append(middle)
            print(name, len(rows), *middle.round(3))
    print('median', len(controls), *np.median(controls, axis=0).round(3))
    for i, web in enumerate(args.web or [], start=1):
        print('web-' + str(i), 1, *np.round(browser(web), 3))


if __name__ == '__main__':
    main()
