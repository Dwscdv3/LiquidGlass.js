"""Fit the light pool on the blue control and the dark ellipsis button.

Requires PyAV, NumPy and SciPy. Keep only coordinates and model statistics.
Use physical pixels relative to the moving face. Fit above and below the
glyphs, testing on separate columns. The finger itself is never visible.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path

import av
import numpy as np
from scipy.optimize import least_squares

hdr = import_module('phone-hdr')


def gaussian(x,y,observed,test,symbol=False):
    def error(q):
        base, lift, dx, dy, sigma = q
        return base + lift*np.exp(-.5*((x-dx)**2+(y-dy)**2)/sigma**2) - observed

    model = least_squares(lambda q: error(q)[~test], [1.,42.,-24.,0.,90.] if symbol else [2., 10., 0., 0., 100.],
                          loss='soft_l1', f_scale=.5, bounds=(
                              [0, 0, -500, -400, 1], [30,150,300,300,500] if symbol else [10, 100, 500, 400, 500]))
    if not model.success:
        raise ValueError('Fit failed')
    median, p95 = np.percentile(abs(error(model.x)[test]), [50, 95])
    return model, median, p95


def fit(p, cx, cy):
    yy, xx = np.mgrid[-53:54:2, -145:146:2]
    inside = (abs(yy) >= 36) & (np.hypot(np.maximum(0, abs(xx)-100), yy) < 66)
    x, y = xx[inside], yy[inside]
    observed = hdr.luminance(*hdr.pixels(p, x+cx, y+cy, True))
    # Hold out every third pair of columns. Subsample pairs together to
    # avoid splitting a 4:2:0 chroma cell between training and validation.
    test = (((x+cx)//4) % 3 == 1)

    model, median, p95 = gaussian(x,y,observed,test)
    # Preserve a few direct readings as a separate browser target, so
    # that the comparison need not assume the Gaussian is exact.
    bands = []
    for d in (-43, 43):
        for i in (-134, -99, -52, 0, 52, 99, 134):
            x0, y0 = cx+i, cy+d
            patch = hdr.cut(p, (x0-7, y0-2, x0+8, y0+3), True)
            bands.append(round(float(np.median(patch)), 3))
    return [*np.round(model.x, 3), round(float(median), 3), round(float(p95), 3), bands]


def sample(path, points):
    centers = {t: (x, y) for t, x, y in points}
    centers.update({t: p for t, p in hdr.contact_at['controls'].items() if 0 < t})
    for tick in (1946, 2006):
        centers[tick] = (1980, 138)
    centers = dict(sorted(centers.items()))
    with av.open(str(path)) as source:
        stream = source.streams.video[0]
        ctx = stream.codec_context
        if (stream.width, stream.height, stream.format.name, str(stream.time_base),
            ctx.color_trc, ctx.colorspace, ctx.color_primaries, ctx.color_range) != (
                1126, 2436, 'yuv420p10le', '1/600', 16, 9, 9, 1):
            raise ValueError('Expected the original landscape PQ recording of the controls')
        stream.thread_type = 'AUTO'
        source.seek(min(centers)-600, stream=stream)
        result = []
        for frame in source.decode(stream):
            if frame.pts not in centers:
                continue
            p = tuple(map(hdr.plane, frame.planes))
            result.append([frame.pts, *fit(p, *centers[frame.pts])])
            if frame.pts == max(centers):
                break
    if [r[0] for r in result] != list(centers):
        raise ValueError('Incomplete timestamp coverage')
    return result


def symbols(path):
    """Two contacts on the same button, each eight frames before expansion."""
    cx, cy = hdr.contact_at['menu'][0]
    y, x = np.mgrid[-100:100, -100:100]+.5
    r = np.hypot(x, y)
    sectors = np.floor((np.arctan2(x, -y)/(2*np.pi)+1)%1*104).astype(int)
    result = []
    with av.open(str(path)) as source:
        stream = source.streams.video[0]
        if (stream.width, stream.height, stream.format.name, str(stream.time_base)) != (
                1126, 2436, 'yuv420p10le', '1/600'):
            raise ValueError('Expected the original portrait recording of the menu')
        stream.thread_type = 'AUTO'
        ticks = []
        for start in [1204, 2940]:
            ticks.extend(range(start, start+80, 10))
            source.seek(start-120, stream=stream)
            for frame in source.decode(stream):
                if frame.pts < start:
                    continue
                if frame.pts >= start+80:
                    break
                p = tuple(map(hdr.plane, frame.planes))
                light = hdr.cut(p, (cx-100,cy-100,cx+100,cy+100),False).reshape(x.shape)
                outer = np.zeros(104)
                np.maximum.at(outer, sectors, np.where(light>.65, r, 0))
                radius = np.median(outer)
                # Exclude the glyph, the crest and a safety margin on both sides.
                use = (r < radius-7) & ((abs(y)>=14) | (abs(x)>=44))
                test = (np.floor((x[use]+100)/4) % 3 == 0)
                model, median, p95 = gaussian(x[use],y[use],light[use],test,True)
                patches = []
                # Sixteen positions around the interior, uppermost first.
                for angle in np.arange(16)*np.pi/8:
                    u = int(round(100+.76*radius*np.sin(angle)))
                    v = int(round(100-.76*radius*np.cos(angle)))
                    patches.append(round(float(np.median(light[v-2:v+2,u-2:u+2])),3))
                result.append([frame.pts,round(float(radius),2),*np.round(model.x,3),
                               round(float(median),3), round(float(p95),3),patches])
        if [r[0] for r in result] != ticks:
            raise ValueError('Missing menu contact frames')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('controls', type=Path)
    parser.add_argument('--menu', type=Path, help='Also sample both contacts of the ellipsis button')
    parser.add_argument('--cues', type=Path, default=Path('demo/phone-cues.json'))
    parser.add_argument('--out', type=Path, required=True, help='Updated numerical cues JSON')
    args = parser.parse_args()
    data = json.loads(args.cues.read_text(encoding='utf8'))
    rows = sample(args.controls, data['accent'])
    data['contactLight'] = rows
    print(len(rows), 'timestamps. Median holdout errors (P50/P95, cd/m^2):',
          np.median(np.array([r[6:8] for r in rows]), axis=0))
    if args.menu:
        data['symbolLight'] = symbols(args.menu)
        print('Symbol samples:', len(data['symbolLight']))
    with args.out.open('x', encoding='utf8', newline='\n') as out:
        out.write(json.dumps(data, separators=(',', ':'), allow_nan=False)+'\n')


if __name__ == '__main__':
    main()
