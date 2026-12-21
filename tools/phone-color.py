"""Glass popover over a blue segment and a green switch, measured locally.

Requires PyAV, NumPy, OpenCV and SciPy. Input remains in memory.
Output contains aggregate measurements only. All coordinates refer to
the oriented landscape video at its original resolution.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path

import av
import cv2
import numpy as np
from scipy.optimize import minimize

hdr = import_module('phone-hdr')
# Rec.2020 linear -> XYZ D65 -> linear sRGB. CSS Color 4, sample conversion code.
matrix = np.array([[1.660491002, -.587641139, -.072849864],
                   [-.124550474, 1.132899897, -.008349423],
                   [-.018150763, -.100578898, 1.118729661]])
rect = (120, 144, 1158, 696)
ticks = (10293, 10544, 10945, 11096)
# First two measurements are the left and bottom edge of the callout.
# Exclude the first ~1.5pt (highlight, codec ringing) from the regression.
depth = np.arange(5, 43, dtype=np.float64)
bands = ('leftBlue', 'bottomGreen')


def read(path, with_luminance=False):
    captures, nits = {}, {}
    with av.open(str(path)) as source:
        stream = source.streams.video[0]
        ctx = stream.codec_context
        if (stream.width, stream.height, stream.format.name, str(stream.time_base),
            ctx.color_trc, ctx.colorspace, ctx.color_primaries, ctx.color_range) != (
                1126, 2436, 'yuv420p10le', '1/600', 16, 9, 9, 1):
            raise ValueError('Expected the original landscape PQ recording of the controls')
        stream.thread_type = 'AUTO'
        source.seek(ticks[0]-600, stream=stream)
        xs, ys = hdr.region(rect)
        for frame in source.decode(stream):
            if frame.pts not in ticks:
                continue
            p = tuple(map(hdr.plane, frame.planes))
            rgb = np.stack(hdr.pixels(p, xs, ys, True), axis=1) / 100.
            if with_luminance:
                nits[frame.pts] = (100*hdr.luminance(*rgb.T)).reshape(rect[3]-rect[1], -1)
            v = rgb @ matrix.T
            a = abs(v)
            code = np.where(a <= .0031308, v*12.92, np.sign(v)*(1.055*a**(1/2.4)-.055))
            captures[frame.pts] = (255 * code).astype('float32').reshape(
                rect[3]-rect[1], rect[2]-rect[0], 3)
            if len(captures) == len(ticks):
                break
    if set(captures) != set(ticks):
        raise ValueError('Missing original timestamps for the callout')
    data = [captures[n] for n in ticks]
    if with_luminance:
        return data, [nits[n] for n in ticks]
    return data


def bands_at(image, sigma=0, fold=0):
    # Opponent colours discard neutral highlights. The left and bottom
    # strips are disjoint. The test fold interleaves 6px held-out blocks.
    r, g, b = np.moveaxis(image, -1, 0)
    blue, green = b-r, g-(r+b)/2
    out = []
    for field, x, y, bottom in [(blue, 309, 369, False), (green, 726, 546, True)]:
        xx, yy = x-rect[0], y-rect[1]
        if sigma:
            field = cv2.GaussianBlur(field, (0, 0), 3*sigma, borderType=cv2.BORDER_REPLICATE)
        strip = (field[yy:yy-255:-1, xx:xx+156].T if bottom else
                 field[yy:yy+90, xx:xx+255])
        if fold is not None:
            strip = strip[(np.arange(strip.shape[0])//6) % 2 == fold]
        out.append(strip.astype('float64'))
    return out


def samples(profiles, strength=0, reach=16.25):
    pos = depth + 3*strength*np.maximum(0, 1-depth/(3*reach))**2
    j = np.floor(pos).astype(int)
    return [p[:, j] + (pos-j)*(p[:, j+1]-p[:, j]) for p in profiles]


def predict(profiles, target, strength, reach, terms=None):
    errors = []
    fit = []
    for i, (x, y) in enumerate(zip(samples(profiles, strength, reach), target)):
        if terms is None:
            dx = x - x.mean()
            g = max(0, (dx * (y-y.mean())).sum()/max((dx*dx).sum(), 1e-8))
            b = y.mean() - x.mean()*g
        else:
            g, b = terms[i]
        fit.append((float(g), float(b)))
        errors.append(float(np.mean((y - x*g-b)**2)**.5))
    return dict(gains=fit, rmse=errors, score=float(np.linalg.norm(errors)))


def fit(before, after):
    target = samples(bands_at(after))
    best = {}
    for sigma in [0, 1, 2, 3, 4, 4.5, 5, 5.25, 5.5, 6, 6.5, 7, 7.5, 8, 9, 10, 12, 14, 16, 19]:
        source = bands_at(before, sigma)
        def loss(params):
            return predict(source, target, *params)['score']
        def save(mode, k=0., span=16.25):
            stats = predict(source, target, k, span)
            if mode not in best or stats['score'] < best[mode]['score']:
                best[mode] = dict(sigma=sigma, shift=float(k), span=float(span), **stats)
        if sigma == 0:
            save('local')
        if sigma == 5.25:
            save('menuCurve',45.)
        save('blur')
        if sigma:
            opt = minimize(loss, [45.,16.25], method='Nelder-Mead',
                           bounds=[(1,65),(6,27)], options={'xatol':.02})
            save('fitted', *opt.x)
    return best


def rounded(obj):
    if isinstance(obj, dict):
        return {key: rounded(value) for key,value in obj.items()}
    if isinstance(obj,(tuple,list)):
        return [rounded(x) for x in obj]
    return round(float(obj), 4)


def probes(image):
    values = {}
    for x, y in [(316,394),(352,394),(770,516),(770,540),(770,545),(824,540)]:
        xx, yy = x-rect[0], y-rect[1]
        values[str(x)+','+str(y)] = image[yy, xx:xx+10].mean(axis=0).tolist()
    return values


def crest(before, glass, nits):
    # y=382..409 crosses the blue/gray boundary, x=765..788 crosses
    # the green track. Stop at the last covered row to avoid exposed green.
    data = {}
    for bottom, name in [(False, 'left'), (True, 'bottom')]:
        start = np.arange(765, 789) if bottom else np.arange(382, 410)
        axis = np.arange(541, 546) if bottom else np.arange(309, 317)
        xx, yy = (start[:, None], axis) if bottom else (axis, start[:, None])
        j = nits[yy-rect[1], xx-rect[0]].argmax(axis=1)
        x,y = (start,axis[j]) if bottom else (axis[j],start)
        X, Y = x - rect[0], y - rect[1]
        peaks = nits[Y, X]
        rim = glass[Y, X]
        inside = glass[Y-5, X] if bottom else glass[Y, X+5]
        data[name] = dict(background=before[Y,X].mean(0).tolist(),
                          crest=rim.mean(0).tolist(), inside=inside.mean(0).tolist(),
                          p50=np.median(peaks), p95=np.percentile(peaks,95),
                          peak=peaks.max(), count=len(peaks))
    return data


def profiles(a, b):
    # Each cell is a mean over ten native pixels along an edge.
    # Only one-dimensional colour measurements, no video or still frame.
    def edge(image, bottom):
        row = (image[546-rect[1]:498-rect[1]:-1, 770-rect[0]:780-rect[0]].mean(1)
               if bottom else image[389-rect[1]:399-rect[1], 309-rect[0]:357-rect[0]].mean(0))
        return np.rint(row.clip(0,255)).astype(int).tolist()
    return [[edge(a, low), edge(b, low)] for low in (False,True)]


def fit_tone(before, first):
    # Linear fit in sRGB code space. Preserve the colour residual separate
    # from the gray contrast. Use two strips only. No text or specular crest.
    mono = [.2126, .7152, .0722]
    def strips(image, warped):
        if warped:
            image = cv2.GaussianBlur(image,(0,0),9)
        def strip(x,y,n,low):
            x,y=x-rect[0],y-rect[1]
            a = (image[y:y-255:-1,x:x+n].transpose(1,0,2) if low else
                 image[y:y+n,x:x+255])
            a = a[(np.arange(len(a))//6)%2 == 0]
            pos = depth+108*np.maximum(0,1-depth/(3*19.47))**2 if warped else depth
            j = pos.astype(int)
            return (a[:,j]+(a[:,j+1]-a[:,j])*(pos-j)[None,:,None]).reshape(-1,3)
        return np.concatenate([strip(309,369,90,False),strip(726,546,156,True)])
    src, dst = strips(before,True), strips(first,False)
    gray = (src @ mono)[:,None]
    a = np.stack((np.ones(src.size), np.repeat(gray,3), (src-gray).ravel())).T
    return dict(zip(('base','gray','color'),np.linalg.lstsq(a,dst.ravel(),rcond=None)[0]))


def run(path):
    (before, first, last, after), nits = read(path, True)
    models = fit(before, first)
    target = samples(bands_at(last, fold=1))
    for model in models.values():
        estimate = predict(bands_at(after, model['sigma'], 1), target,
                           model['shift'], model['span'], model['gains'])
        model['test'] = dict(zip(bands, estimate['rmse']))
    result = rounded(dict(probes=[probes(a) for a in [before, first, last, after]],
                          crests=[crest(before,first,nits[1]), crest(after,last,nits[2])],
                          tone=fit_tone(before,first), models=models))
    result.update(pts=ticks, profiles=profiles(before,last))
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    results = run(args.video)
    with args.output.open('x', encoding='utf8', newline='\n') as dest:
        json.dump(results, dest, separators=(',',':'))
        dest.write('\n')
    print(json.dumps(results['models'], indent=2))
