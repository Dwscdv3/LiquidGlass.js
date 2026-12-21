"""Read Apple's two 614 x 384 liquid-glass-morph-views MP4 examples.

Pass the light and dark clips in order. No network access. Only scalar
measurements are saved, with the original time base (1/600 second).
See DENSITY.md for URLs, calibration and limitations.
"""
import argparse
import json
from pathlib import Path

import av
import cv2
import numpy as np
from scipy.ndimage import map_coordinates
from scipy.optimize import least_squares


def outline(frame, cx, cy, width, height=None):
    # Estimate both circles and the button independently of the glyphs.
    theta = np.deg2rad(np.arange(0, 360, 2))
    u, v = np.cos(theta), np.sin(theta)
    radius = (height or width) / 2
    side = width / 2 - radius
    x = cx + side * np.sign(u) + radius * u
    y = cy + radius * v
    if height:
        flat = np.linspace(cx - side + 2, cx + side - 2, 60)
        x = np.r_[x, flat, flat]
        v = np.r_[v, -np.ones(60), np.ones(60)]
        u = np.r_[u, np.zeros(120)]
        y = np.r_[y, cy + radius * v[-120:]]

    # Peak RGB contrast across a 2.5-pixel chord of each contour normal.
    t = np.arange(-6, 6.1, 0.25)[:, None]
    coords = [y + v * t, x + u * t]
    data = frame.astype(float)
    rgb = np.stack([map_coordinates(plane, coords, order=1)
                    for plane in data.transpose(2, 0, 1)], -1)
    contrast = np.linalg.norm(rgb[10:] - rgb[:-10], axis=2)
    peak = contrast.argmax(axis=0)
    good = (contrast.max(axis=0) >= 15) & (peak > 0) & (peak < len(contrast) - 1)
    if good.sum() < 0.8 * len(x):
        raise ValueError('Insufficient edge contrast in calibration frame')
    offset = t[peak + 5, 0]
    px, py = (x + offset * u)[good], (y + offset * v)[good]

    def residual(p):
        x0, y0, r = p[:3]
        dx = np.maximum(0, np.abs(px - x0) - (p[3] if height else 0))
        return np.hypot(dx, py - y0) - r

    guess = [cx, cy, radius] + ([side] if height else [])
    shape = least_squares(residual, guess, loss='soft_l1', f_scale=0.55)
    a, b, c = shape.x[:3]
    d = shape.x[3] if height else 0
    return a, b, 2 * (c + d), 2 * c, np.median(abs(shape.fun))


def calibration(frame):
    left = outline(frame, 181, 115, 164)
    right = outline(frame, 427, 115, 164)
    button = outline(frame, 304.5, 301.5, 154.5, 71.5)
    return [right[0] - left[0], left[2], right[2], *button[2:]]


def caption(frame, dark):
    # The foreground is dark in the light clip. In the dark clip, take
    # the darkest channel to distinguish white ink over saturated colours.
    crop = frame[258:348, 200:410]
    values = (crop.min(axis=2) if dark else 255 - crop[:, :, 1]).astype(float)
    edges = values - cv2.GaussianBlur(values, (0, 0), 3)
    level = np.quantile(edges[23:67, 45:161], 0.93)
    return np.clip(edges / level, -0.8, 1.3)


def measure(video, dark):
    track = video.streams.video[0]
    if (track.width, track.height, str(track.time_base)) != (614, 384, '1/600'):
        raise ValueError('Expected original MP4 and timestamps. See DENSITY.md.')
    y, x = np.mgrid[-20:21, -57:58]
    pose = np.array([1., 1., 0., 0.])
    reference, rows = [], []
    for i, sample in enumerate(video.decode(track)):
        t = sample.pts
        frame = sample.to_ndarray(format='bgr24')
        if 840 <= t <= 1056:  # Both top circles are fully separated.
            reference.append(calibration(frame))
        image = caption(frame, dark)

        def warp(q):
            sx, sy, dx, dy = q
            return map_coordinates(image, [y * sy + dy + 43.5, x * sx + dx + 104.5], order=1)

        if not i:
            target = warp(pose)

        def error(q):
            return (warp(q) - target).ravel()

        def fit(q):
            return least_squares(error, q, loss='soft_l1', f_scale=0.1, x_scale='jac',
                                 ftol=1e-6, max_nfev=24)

        model = fit(pose)
        if np.mean(abs(model.fun)) > 0.12:
            seeds = ([s, s, 0, 0] for s in np.arange(0.94, 1.28, 0.016))
            model = fit(min(seeds, key=lambda q: np.mean(abs(error(q)))))
        pose = model.x
        rows.append([t, round(float(pose[0]), 6)])

    # Preserve every presentation timestamp through the first peak. The
    # following damped oscillation is part of this tap, not a second one.
    groups = []
    for t, sx in rows:
        if sx <= 1.003:
            continue
        if not groups or t - groups[-1][-1] > 160:
            groups.append([])
        groups[-1].append(t)
    if len(groups) != 4 or len(reference) < 8:
        raise ValueError('Expected four complete taps and a calibration interval')
    taps = []
    for group in groups:
        onset = group[0]
        peak = max((r for r in rows if onset <= r[0] <= group[-1]), key=lambda r: r[1])
        taps.append([r for r in rows if onset - 10 <= r[0] <= peak[0]])
    return dict(samples=len(rows), referenceFrames=len(reference),
                calibration=np.round(np.median(reference, axis=0), 4).tolist(), taps=taps)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('light', type=Path)
    parser.add_argument('dark', type=Path)
    parser.add_argument('-o', '--output', type=Path, default=Path('test/apple-press.json'))
    args = parser.parse_args()
    result = {}
    for theme in ('light', 'dark'):
        with av.open(str(getattr(args, theme))) as video:
            result[theme] = measure(video, theme == 'dark')
    args.output.write_text(json.dumps(result, separators=(',', ':')) + '\n', encoding='utf8')
