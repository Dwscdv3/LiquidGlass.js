"""Numeric measurements from the fourth, portrait navigation recording.

Use the same limited-range PQ conversion and whole-frame maximum search as
phone-hdr.py. The per-frame fourth column measures the lower navigation
region only. The source recording is never copied into the distribution.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path

import av
import numpy as np

hdr = import_module('phone-hdr')
box = (26, 2160, 898, 2410)


def selector(band):
    # The lower reflective arc is below the stationary rail and crosses
    # no label. Ignore the search circle to the right. Neither this arc
    # nor the horizontal slot centres are estimates of finger coordinates.
    bright = np.flatnonzero(band[219:245].max(axis=0) > 265)
    group = max(np.split(bright, np.flatnonzero(np.diff(bright) > 8)+1), key=len)
    if len(group) < 65 or len(group) > 365:
        return None
    x = (int(group[0])+int(group[-1]))/2
    if not 105 <= x <= 795:
        return None
    cx = round(x)
    line = np.median(band[:, cx-40:cx+40], axis=1)
    top = int(np.argmax(line[:19]))
    bottom = int(np.argmax(line[219:242]))+219
    return [x, top, bottom]


def report(data, poses):
    frames = data['frames']
    # Hold 2 is the long, unobstructed pass. At the beginning and end
    # of the lift the bottom rim overlaps the rail and cannot be tracked.
    trace = [[int(t), float(x), int(top), int(bottom)] for t, x, top, bottom, *_ in poses
             if 3623 <= t <= 11422]
    return dict(duration=data['duration'], peak=data['peak'],
                frames=[[f[0], round(f[1], 2), round(f[2], 2), f[-1]] for f in frames],
                selector=trace)


def write(result, dest):
    dest.write_text(json.dumps(result, separators=(',', ':'), allow_nan=False)+'\n',
                    encoding='utf8', newline='\n')
    print('Frames, selector positions:', len(result['frames']), len(result['selector']))
    print('Full peak:', result['peak'])
    print('Navigation top 250:', max(result['frames'], key=lambda row: row[-1]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('--out', default=Path('demo/phone-tab.json'), type=Path)
    parser.add_argument('--detail', type=Path, help='Write the full PQ frame sweep to a new file')
    args = parser.parse_args()
    if args.detail and (args.detail.exists() or args.detail.resolve() == args.out.resolve()):
        parser.error('Specify a new, separate file for --detail')
    hdr.button_boxes['appbar'] = box
    measures = hdr.read_video(args.source, 'appbar')
    if args.detail:
        with args.detail.open('x', encoding='utf8', newline='\n') as stream:
            json.dump(measures, stream, separators=(',', ':'), allow_nan=False)
            stream.write('\n')
    tracking = []
    with av.open(str(args.source)) as recording:
        stream = recording.streams.video[0]
        stream.thread_type = 'AUTO'
        for frame in recording.decode(stream):
            if frame.pts < 3623:
                continue
            if frame.pts > 11422:
                break
            pose = selector(hdr.plane(frame.planes[0])[2160:2410, :900])
            if pose:
                tracking.append([frame.pts, *pose])
    write(report(measures, tracking), args.out)
