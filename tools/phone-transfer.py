"""Fit the neutral contrast and displacement of a stationary Notes menu.

Uses the same PyAV + NumPy environment as phone-hdr.py. No image or local
path in the result. Rectangle coordinates below are in thirds of a CSS px.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path

import av
import numpy as np

hdr = import_module('phone-hdr')
pairs = [(0, 1605), (2839, 3471), (4344, 5157), (12471, 13394)]


def read(path):
    wanted = {pts for pair in pairs for pts in pair}
    captures = {}
    with av.open(str(path)) as source:
        stream = source.streams.video[0]
        if (stream.width, stream.height, str(stream.time_base), stream.format.name,
            stream.codec_context.color_trc) != (1126, 2436, '1/600', 'yuv420p10le', 16):
            raise ValueError('Expected the portrait PQ pull-down menu recording')
        stream.thread_type = 'AUTO'
        for f in source.decode(stream):
            if f.pts not in wanted:
                continue
            p = tuple(map(hdr.plane, f.planes))
            light = hdr.cut(p, (0, 0, 1125, 702), False).reshape(702, 1125) / 100.
            # Fit in an sRGB-like code space for a CSS renderer. Retain
            # headroom (no 1.0 clipping) in bright strokes of the source.
            value = 255 * np.where(light <= .0031308, 12.92*light, 1.055*light**(1/2.4) - .055)
            captures[f.pts] = value
            if len(captures) == len(wanted):
                break
    if set(captures) != wanted:
        raise ValueError('Expected all specified frame timestamps')
    return captures


def blurred(image, sigma):
    # Separable Gaussian. Smooth in displayed coordinates at three pixels
    # per point. Native pixels near the rim remain individually addressable.
    radius = int(np.ceil(sigma * 3 * 3.5))
    axis = np.arange(-radius, radius+1)
    k = np.exp(-.5 * (axis / (sigma*3))**2)
    k /= k.sum()
    def smooth(row):
        return np.convolve(np.pad(row, radius, mode='edge'), k, 'valid')
    return np.apply_along_axis(smooth, 0, np.apply_along_axis(smooth, 1, image))


def regression(x, y):
    dx, dy = x - x.mean(), y - y.mean()
    gain = (dx*dy).mean() / (dx*dx).mean()
    base = y.mean() - gain*x.mean()
    residual = y - (base + gain*x)
    mse = (residual**2).mean()
    return [float(np.sqrt(mse)), float(gain), float(base), float(1-mse/(dy**2).mean())]


def fit(before, after):
    # Right of the menu commands. Contains the card boundary, masked
    # note text and a flat near-black patch. No separator, cursor or rim.
    crop = np.s_[339:555, 744:999]
    candidates = []
    for sigma in np.arange(2, 10.01, .25):
        smoothed = blurred(before[201:693, 606:1125], sigma)
        values = regression(smoothed[138:354, 138:393], after[crop])
        candidates.append([*values, float(sigma)])
    rmse, gain, base, r2, sigma = min(candidates)
    return dict(sigma=sigma, gain=gain, base=base, r2=r2, rmse=rmse)


def comparison(before, after, model):
    # Freeze the calibration from the first pair. The two test strips
    # contain the shoulder, not the bright outermost specular line.
    src = blurred(before, model['sigma'])
    x = model['base'] + model['gain'] * src
    region = np.s_[339:555, 744:999]
    out = dict(interiorRMSE=float(np.sqrt(np.mean((x[region]-after[region])**2))))
    for name, edge, sign, cols in [('top', 150, 1, slice(501, 888)),
                                    ('bottom', 600, -1, slice(450, 978))]:
        depth = np.arange(5, 31)
        y = edge + sign * depth
        observed = after[y, cols]
        delta = 45 * (1 - depth/(3*16.25))**2
        sample = np.rint(y+sign*delta*3).astype(int)
        def error(a):
            return float(np.sqrt(np.mean((a-observed)**2)))
        out[name] = dict(stationary=error(x[y, cols]), displaced=error(x[sample, cols]))
    return out


def rounded(obj):
    if isinstance(obj, dict):
        return {key: rounded(value) for key,value in obj.items()}
    return round(obj, 5)


def run(path):
    images = read(path)
    output = []
    for a, b in pairs:
        fit_now = fit(images[a], images[b])
        if not output:
            initial = fit_now
        test = comparison(images[a], images[b], initial)
        output.append(rounded(dict(before=a, after=b, fit=fit_now, prediction=test)))
    return output


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    results = run(args.video)
    with args.output.open('x', encoding='utf8', newline='\n') as dest:
        json.dump(results, dest, indent=2)
        dest.write('\n')
    print(json.dumps(results, indent=2))
