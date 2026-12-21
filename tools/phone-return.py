"""Measure the two contractions of the ellipsis button in the portrait menu clip.

Decode the native limited-range PQ signal. Only retain statistics over the
fixed 44 pt button footprint. Compare with verify-pull-down.mjs and the
continuous Windows compositor probe in tools/window-menu.mjs.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path

import av
import numpy as np

hdr = import_module('phone-hdr')


def samples(path):
    x, y, width, height = hdr.idle['menu']['more']
    cx, cy = x + width / 2, y + height / 2
    yy, xx = np.mgrid[140:292, 936:1088]
    radius = np.hypot(xx+.5-cx, yy+.5-cy)/(height/2)
    runs = {2187: [], 3732: []}
    with av.open(str(path)) as video:
        stream = video.streams.video[0]
        if stream.time_base * 600 != 1 or stream.height != 2436:
            raise ValueError('Expected the 600 Hz portrait menu timeline')
        stream.thread_type = 'AUTO'
        for frame in video.decode(video=0):
            if frame.pts > max(runs)+340:
                break
            for anchor, track in runs.items():
                dt = frame.pts-anchor
                if not 0 <= dt <= 340:
                    continue
                p = tuple(hdr.plane(plane) for plane in frame.planes)
                light = hdr.luminance(*hdr.pixels(p, xx, yy, False))
                core = light[radius < .90]
                edge = light[(radius > .89) & (radius < 1.06)]
                # Effective projected white area and displacement in CSS px.
                spot = (xx>=968) & (xx<1056) & (yy>=166) & (yy<250)
                image = np.where(spot, np.maximum(light-6,0), 0)
                amount = image.sum()
                symbol = [] if dt<95 or amount<50 else [
                    round(float((image*(xx+.5-cx)).sum()/amount/3), 3),
                    round(float((image*(yy+.5-cy)).sum()/amount/3), 3),
                    round(float(amount/9/94),3), round(float(light[spot].max()),2)]
                track.append([dt, round(float((core > .45).mean()),4),
                              round(float(np.minimum(core,4).mean()),4),
                              round(float(edge.max()),4), int((core>15).sum()),symbol])
    if any(len(t) < 20 or t[0][0] for t in runs.values()):
        raise ValueError('Missing original retraction timestamps')
    return runs


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    results = samples(args.video)
    with args.out.open('x', encoding='utf8', newline='\n') as output:
        json.dump(results, output, ensure_ascii=False, separators=(',', ':'))
        output.write('\n')
    print({tick:len(data) for tick,data in results.items()})
