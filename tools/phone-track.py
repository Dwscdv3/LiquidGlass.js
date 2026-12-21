"""Recover vertical droplet spans on the original landscape timeline.

Pass the controls MP4 after running phone-curves.py. Only decoded ticks and
height estimates leave this script. The horizontal cue is used to choose
the unoccluded centre band, not to predict the measured height.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path

import av
import numpy as np

hdr = import_module('phone-hdr')


def height(kind, luma, cx):
    segment = kind == 'segment'
    cy, cushion, bottom = (128, 115, 165) if segment else (79, 26, 110)
    band = np.median(luma[:, cx-cushion:cx+cushion], axis=1)
    rows = band[bottom:bottom+(38 if segment else 42)]
    j = int(np.argmax(rows))
    depths = np.arange(max(0, j-2), min(len(rows), j+3))
    weights = np.maximum(rows[depths] - (240 if segment else 272), 0)
    z = bottom + (weights@depths/weights.sum() if weights.sum() > 0 else j)
    # The crests are just inside the physical silhouette. The slider's
    # upper edge sometimes crosses the text, so reflect its lower half.
    if segment:
        return z - (np.argmax(band[48:83])+48) + 2.5
    return (z-cy)*2 + 1.5


def measure(path, cues):
    samples = {kind: [] for kind in ('segment', 'slider')}
    by_time = {}
    for kind in samples:
        t, x = np.array(cues[kind]).T
        for row in cues['frames']:
            if t[0] <= row[0] <= t[-1]:
                by_time[row[0]] = (kind, int(round(np.interp(row[0], t, x))))
    with av.open(str(path)) as cont:
        stream = cont.streams.video[0]
        if stream.time_base * 600 != 1 or stream.codec_context.pix_fmt != 'yuv420p10le':
            raise ValueError('Expected the unconverted PQ landscape recording')
        stream.thread_type = 'AUTO'
        cont.seek(min(by_time)-550, stream=stream)
        for f in cont.decode(stream):
            if f.pts > max(by_time):
                break
            if f.pts not in by_time:
                continue
            kind, cx = by_time[f.pts]
            y = np.rot90(hdr.plane(f.planes[0]))
            roi = y[513:746] if kind == 'segment' else y[760:919]
            # There are duplicate video frames in the middle of a flick.
            # Interpolating the sparse centres can miss the slider entirely.
            if kind == 'slider':
                bright = np.flatnonzero(roi[110:153, :1300].max(axis=0) > 284)
                group = max(np.split(bright, np.flatnonzero(np.diff(bright) > 4)+1), key=len)
                if len(group) > 90:
                    cx = int(round((int(group[0])+int(group[-1]))*.5-1))
            samples[kind].append([f.pts, cx, round(float(height(kind, roi, cx)), 3)])
    for kind, rows in samples.items():
        if [r[0] for r in rows] != [t for t in by_time if by_time[t][0] == kind]:
            raise ValueError('Missing source frames: ' + kind)
        print(kind, len(rows))
    return samples


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('--out', type=Path, default=Path('test/phone-tracks.json'))
    args = parser.parse_args()
    cues = json.loads(Path('demo/phone-cues.json').read_text(encoding='utf8'))
    cues['frames'] = json.loads(Path('demo/phone-data.json').read_text(encoding='utf8'))['controls']['frames']
    numeric = measure(args.source, cues)
    args.out.write_text(json.dumps(numeric, separators=(',', ':')) + '\n', encoding='utf8', newline='\n')
