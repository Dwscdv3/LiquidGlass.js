"""Measure the three phone screen recordings locally, without transcoding.

Python 3.11+, PyAV 12, NumPy. Inputs stay outside the project. Outputs have
only numeric measurements in displayed pixel coordinates. No frame, audio,
source path, account information or video attachment is copied.
"""
import argparse
import json
from pathlib import Path

import av
import numpy as np


def eotf(pq):
    """ST 2084, D65, absolute luminance in cd/m² on the reference display."""
    p = np.clip(pq, 0.0, 1.0) ** (32 / 2523)
    return 10000 * (np.maximum(p - 3424/4096, 0) / (2413/128 - 2392/128*p)) ** (16384/2610)


def rgb(y, u, v):
    y = (y.astype(np.float64) - 64) / 876
    u = (u - 512.) / 896
    v = (v - 512.) / 896
    r = y + 1.4746 * v
    b = y + 1.8814 * u
    g = (y - .2627*r - .0593*b) / .6780
    return eotf(r), eotf(g), eotf(b)


def luminance(r, g, b):
    return .2627*r + .678*g + .0593*b


def plane(p):
    return np.frombuffer(p, '<u2').reshape(p.height, p.line_size // 2)[:, :p.width]


def chroma(c, x, y, sampling='left'):
    # Interpolate before applying the nonlinear transfer function. For left-
    # sited 4:2:0, samples are on the even columns, between adjacent rows.
    xx, yy = x // 2, y // 2
    if sampling == 'nearest':
        return c[yy, xx]
    yp = np.clip(yy + (y % 2)*2 - 1, 0, c.shape[0]-1)
    if sampling == 'left':
        xp = np.minimum(xx+1, c.shape[1]-1)
        t = (x % 2) * .5
    else:
        xp = np.clip(xx + (x % 2)*2 - 1, 0, c.shape[1]-1)
        t = .25

    def column(i):
        return (3*c[yy, i] + c[yp, i]) * .25

    lo = column(xx)
    return lo + (column(xp) - lo)*t


def pixels(planes, x, y, landscape, sampling='left'):
    Y, U, V = planes
    if landscape:
        x, y = Y.shape[1]-1-y, x
    return rgb(Y[y, x], chroma(U, x, y, sampling), chroma(V, x, y, sampling))


def brightest(values, count=250):
    return np.partition(values, -count)[-count:]


def sweep(planes, landscape):
    """Whole-frame peak, top-250 mean, count >203 and total-brightness peak location.

    Bound every excluded pixel by taking each channel's independent maximum
    over the entire available chroma range. These are conservative bounds
    because interpolation is convex, the matrix linear and PQ monotone.
    """
    Y, U, V = planes
    u = np.array([U.min(), U.max()], dtype=float)
    v = np.array([V.min(), V.max()], dtype=float)
    u, v = np.meshgrid(u, v)
    for threshold in (428, 380, 310, 230, -1):
        bound = luminance(*(p.max() for p in rgb(np.array(threshold), u, v)))
        ys, xs = np.where(Y > threshold)
        if xs.size < 250:
            continue
        r, g, b = rgb(Y[ys, xs], chroma(U, xs, ys), chroma(V, xs, ys))
        values = luminance(r, g, b)
        hot = brightest(values)
        if threshold >= 0 and (bound >= hot.min() or bound >= 203):
            continue
        i = values.argmax()
        x, y = int(xs[i]), int(ys[i])
        if landscape:
            x, y = y, Y.shape[1]-1-x
        return [round(float(values[i]), 4), round(float(hot.mean()), 3),
                int((values > 203).sum()), x, y, *[round(float(p[i]), 3) for p in (r, g, b)]]
    raise ValueError('No peak')


def region(bounds):
    x, y, right, bottom = bounds
    yy, xx = np.mgrid[y:bottom, x:right]
    return xx.ravel(), yy.ravel()


def cut(planes, bounds, landscape, sampling='left'):
    return luminance(*pixels(planes, *region(bounds), landscape, sampling))


# Fixed unoccluded areas. For the top-right menu press the central patch
# excludes the rim. The long toolbar label can translate under the finger,
# so use its surrounding area during that measurement.
white_boxes = {
    'folders': (47, 345, 415, 477),
    'menu': (355, 153, 760, 216),
    'controls': (1060, 87, 1380, 182),
}
button_boxes = {
    'folders': (715, 150, 1076, 282),
    'menu': (966, 194, 1058, 238),
    'controls': (1775, 42, 2188, 235),
}


def read_video(path, kind):
    landscape = kind == 'controls'
    frames = []
    with av.open(str(path)) as source:
        stream = source.streams.video[0]
        ctx = stream.codec_context
        if (stream.width, stream.height, stream.format.name,
            ctx.color_trc, ctx.colorspace, ctx.color_primaries, ctx.color_range) != (
                1126, 2436, 'yuv420p10le', 16, 9, 9, 1):
            raise ValueError('These coordinates require the original 1126×2436 10-bit BT.2020 PQ capture')
        if str(stream.time_base) != '1/600':
            raise ValueError('Expected the original 600-tick presentation clock')
        stream.thread_type = 'AUTO'
        duration = stream.duration
        for f in source.decode(stream):
            if f.pts < 0 or f.pts >= duration:
                continue
            planes = tuple(map(plane, f.planes))
            sample = sweep(planes, landscape)
            a = cut(planes, button_boxes[kind], landscape)
            frames.append([f.pts, *sample, round(float(brightest(a).mean()), 3)])
    peak = max(frames, key=lambda r: r[1])
    return {'duration': duration, 'frames': frames, 'peak': peak}



# x, y, width, height in native portrait or rotated landscape pixels.
# Do not mix the black surround with a measured rim, glyph or fill.
idle = {
    'folders': {
        'new': (711, 150, 133, 132),
        'edit': (879, 150, 199, 132),
    },
    'menu': {
        'return': (48, 150, 133, 132),
        'more': (945.5, 150, 132.5, 132),
    },
    'controls': {
        'sidebar': (114, 72, 132, 132),
        'secondary': (282, 72, 132, 132),
        'usb': (1572, 72, 198, 132),
        'add': (1806, 72, 348, 132),
        'help': (2190, 72, 132, 132),
    },
}
# Frame PTS, 600 units per second. The first landscape frame remains on
# screen for 3.227 seconds. Do not count those repeated displays as samples.
idle_at = {
    'folders': [0, 900, 1900, 3340, 6420],
    'menu': [0, 553, 1110, 2630, 4350, 12400],
    'controls': [0, 1936],
}


def measure_rim(p, bounds, landscape=False):
    x0, y0, w, h = bounds
    xx, yy = region((int(x0)-13, int(y0)-13, int(x0+w)+14, int(y0+h)+14))
    x = xx + .5 - x0 - w/2
    y = yy + .5 - y0 - h/2
    l = max(0, w-h)/2
    r = h/2
    d = r - np.hypot(np.maximum(0, abs(x)-l), y)
    # Arc length clockwise from the top of the left end cap.
    circumference = 4*l + 2*np.pi*r
    s = np.where(y < 0, x+l, 3*l+np.pi*r-x)
    s = np.where(x > l, 2*l+r*(np.arctan2(y,x-l)+np.pi/2), s)
    s = np.where(x < -l, 4*l+np.pi*r+r*(np.arctan2(-y,-x-l)+np.pi/2), s)
    L = luminance(*pixels(p, xx, yy, landscape))
    u, v = (p[0].shape[1]-1-yy, xx) if landscape else (xx, yy)
    magnitude = np.maximum(*(abs(chroma(c, u, v)-512.) for c in p[1:]))
    band = (d >= -1.5) & (d < 5)
    # Capture the crest, even where it falls between two pixel centers.
    peaks = np.zeros(round(circumference / 4))
    bins = np.floor((s[band] % circumference) * len(peaks)/circumference).astype(int)
    np.maximum.at(peaks, bins, L[band])
    assert np.min(peaks) > 0
    # Keep a reproducible source pixel for every crest. With equal
    # luminance choose the first pixel in oriented raster order.
    candidates = np.flatnonzero(band)
    hit = L[candidates] == peaks[bins]
    chosen = np.full(len(peaks), len(xx), dtype=np.int64)
    np.minimum.at(chosen, bins[hit], candidates[hit])
    assert np.array_equal(L[chosen], peaks)
    # The arc section profile uses 1 physical pixel bins through the edge.
    profile = [float(np.median(L[(d >= i) & (d < i+1)])) for i in range(-2, 10)]
    return {
        'background': float(np.median(L[(d >= -11) & (d < -7)])),
        'fill': float(np.median(L[(d >= 10) & (d < 17)])),
        'crest': np.percentile(peaks, [10, 50, 95, 100]).tolist(),
        'across': profile,
        'perimeter': peaks.round(3).tolist(),
        'box': bounds,
        'coordinates': np.stack([xx[chosen], yy[chosen]], axis=1).tolist(),
        'chromaMax': [float(magnitude[m].max()) for m in (band, d>20)],
    }


def menu_lines(p):
    # Straight runs exclude the corner shoulders. Keep the four backgrounds
    # separate because the bottom crosses a lighter page element.
    result = {}
    for name, rect, axis in (
        ('top', (562, 146, 889, 156), 0),
        ('left', (342, 325, 352, 425), 1),
        ('right', (1090, 325, 1101, 425), 1),
        ('bottom', (562, 595, 889, 605), 0),
    ):
        l, t, r, b = rect
        peak = cut(p, rect, False).reshape((b-t, r-l)).max(axis=axis)
        result[name] = np.percentile(peak,[50,95,100]).round(3).tolist()
    return result


# Centre of the face at each selected display timestamp. Keep the two
# horizontal strips inside the surface but away from text, icons and rim.
contact_at = {
    'folders': {},
    'menu': {t: (1012, 216) for t in (0, 1224, 1244, 1264, 1274, 3010)},
    'controls': {
        0: (1980, 138), 1966: (1980, 138), 1986: (1980, 138), 2036: (1980, 138),
        2126: (1980, 138), 2337: (1979, 138), 2498: (1982, 138), 2839: (1996, 139),
        3812: (1933, 150), 5909: (1960, 155), 6411: (1977, 139),
    },
}


def active_edge(p, center, landscape):
    """Separate the moving edge from the hot glyph. Use the unscaled pixels."""
    cx, cy = center
    margin = 104
    half = 55 if landscape else margin
    x, y = region((cx-half, cy-margin, cx+half, cy+margin))
    light = luminance(*pixels(p, x, y, landscape))
    if not landscape:
        # Follow a changing disc. Index by direction so that the same
        # section at rest and in the flash has the same outward normal.
        dx, dy = x+.5-cx, y+.5-cy
        radius = np.hypot(dx, dy)
        angle = np.floor((np.arctan2(dx, -dy)/(2*np.pi)+1) % 1*104).astype(int)
        outer = np.zeros(104)
        np.maximum.at(outer, angle, np.where(light > .65, radius, 0.))
        if outer.min() < 62 or outer.max() > 95:
            raise ValueError('Circle not isolated on black')
        depth = outer[angle] - radius
        bands = [('ring', angle, depth, 104)]
    else:
        # Flat centre of the long button. The ends may touch the
        # neighbouring buttons and are intentionally not included.
        side = x - (cx-half)
        distance = np.minimum(y-cy+margin, cy+margin-1-y)
        bands = []
        for name, region_mask in [('top', y < cy), ('bottom', y >= cy)]:
            start = np.full(2*half, margin)
            candidates = region_mask & (light > .65)
            np.minimum.at(start, side[candidates], distance[candidates])
            if start.min() < 16 or start.max() > 43:
                raise ValueError('Edge not isolated on black')
            depth = np.where(region_mask, distance-start[side], np.inf)
            bands.append((name, side, depth, 2*half))

    result = {}
    for name, section, depth, count in bands:
        # Pick source coordinates in raster order when peaks tie.
        valid = (depth >= 0) & (depth < 4)
        peak = np.zeros(count)
        np.maximum.at(peak, section[valid], light[valid])
        hits = np.flatnonzero(valid & (light == peak[section]))
        chosen = np.full(count, len(x))
        np.minimum.at(chosen, section[hits], hits)
        if np.any(chosen >= len(x)) or np.min(peak) < .65:
            raise ValueError('Incomplete edge')
        local = np.abs(depth-6) < (1.51 if landscape else 1)
        reference = np.array([np.median(light[local & (section == k)]) for k in range(count)])
        if not np.all(np.isfinite(reference) & (reference > 0)):
            raise ValueError('Missing adjacent interior')
        result[name] = dict(
            levels=np.percentile(peak, [50,95,100]).round(4).tolist(),
            above203=int((peak > 203).sum()),
            peaks=peak.round(4).tolist(), adjacent=reference.round(4).tolist(),
            pixels=np.stack((x[chosen],y[chosen]), axis=1).tolist())
    return result


def contact_regions(planes, kind, center):
    landscape = kind == 'controls'
    x, y = center
    half, near, far = (78, 36, 50) if landscape else (31, 20, 40)
    above = cut(planes, (x-half, y-far, x+half, y-near), landscape)
    below = cut(planes, (x-half, y+near, x+half, y+far), landscape)
    face = np.concatenate((above, below))
    background = (1430,108,1510,168) if landscape else (819,186,899,246)
    outside = cut(planes, background, landscape)
    bright = brightest(cut(planes, button_boxes[kind], landscape))
    return dict(center=center, edge=active_edge(planes, center, landscape),
                fill=np.percentile(face, [5, 50, 95]).round(3).tolist(),
                over203=int((face > 203).sum()), outside=round(float(np.median(outside)), 3),
                outside95=round(float(np.percentile(outside, 95)), 3),
                top250=round(float(bright.mean()), 3))


def sample_rims(path, kind, peak_tick=None):
    landscape = kind == 'controls'
    times = set(idle_at[kind]) | set(contact_at[kind])
    if kind == 'menu':
        times.update([1806, 6241, 10183])
    if landscape:
        times.update([9671, 12601, 19203])
    if peak_tick is not None:
        times.add(peak_tick)
    samples = {}
    with av.open(str(path)) as container:
        stream = container.streams.video[0]
        stream.thread_type = 'AUTO'
        # Seek to a keyframe before the requested instant. Match the actual
        # display timestamp rather than assuming a constant FPS.
        for tick in sorted(times):
            if tick:
                container.seek(max(0, tick-60), stream=stream)
            f = next(f for f in container.decode(stream) if f.pts >= tick)
            p = tuple(plane(plane_data) for plane_data in f.planes)
            item = {}
            if tick in contact_at[kind]:
                if f.pts != tick:
                    raise ValueError('Expected the original contact timestamp')
                item['contact'] = contact_regions(p, kind, contact_at[kind][tick])
            if tick in idle_at[kind]:
                patch = cut(p, white_boxes[kind], landscape)
                # Use the core of diffuse white title strokes. Avoid the
                # single-pixel ringing that can lift edges above 100 nits.
                item['reference'] = round(float(np.median(patch[patch > 65])), 3)
                item['buttons'] = {k: measure_rim(p,v,landscape) for k,v in idle[kind].items()}
            if tick == peak_tick:
                item['sampling'] = {}
                for sampling in ('left','nearest','center'):
                    # Compare chroma placement locally around the measured peak.
                    sample = cut(p, button_boxes[kind], landscape, sampling)
                    item['sampling'][sampling] = [round(float(sample.max()),3),
                                                  round(float(brightest(sample).mean()),3)]
            if landscape and tick >= 9671:
                measured = measure_rim(p, (114, 30, 132, 132), True)
                reference = samples["0"]['buttons']['sidebar']['perimeter']
                correlation = np.corrcoef(reference, measured['perimeter'])[0, 1]
                item['sidebarOnGray'] = {**measured, 'correlation': round(float(correlation), 4)}
            if kind == 'menu' and tick in (6241, 10183):
                # This area contains the panel interior but no status bar.
                a = cut(p, (366, 187, 1060, 584), False)
                item['heldPanel'] = [round(float(a.max()), 3), round(float(brightest(a).mean()), 3)]
            if kind == 'menu' and tick == 1806:
                item['menuLines'] = menu_lines(p)
            samples[str(f.pts)] = item
    return samples

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kind', choices=list(white_boxes))
    parser.add_argument('video', type=Path)
    parser.add_argument('output', type=Path, help='New JSON file')
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Specify a new output file')
    recordings = read_video(args.video, args.kind)
    recordings['samples'] = sample_rims(args.video, args.kind, recordings['peak'][0])
    print(args.kind, len(recordings['frames']), recordings['peak'], flush=True)
    with args.output.open('x', encoding='utf8') as output:
        json.dump(recordings, output, ensure_ascii=False, separators=(',', ':'))
        output.write('\n')
