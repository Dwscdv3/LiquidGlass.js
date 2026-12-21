"""Measure the two merges and two splits of the dark Folders toolbar."""
import argparse
import json
from importlib import import_module
from pathlib import Path

import av
import numpy as np

hdr = import_module('phone-hdr')
# Time in original 1/600 s ticks. Include the still frames on either side.
cycles = [
    ('merge', 2047, 2030, 2357, 0),
    ('pull', 2749, 2749, 2779, 0),
    ('split', 2789, 2789, 3165, .177),
    ('merge', 3564, 3550, 3870, 0),
    ('pull', 4083, 4083, 5397, 1),
    ('split', 5398, 5398, 5850, 1),
]
offsets = [-58, -40, -20, 0, 20, 40, 58]
box = (664, 118, 1118, 310)


def section(row, start):
    # Report half-open intervals and discard isolated compression flecks.
    change = np.diff(np.r_[0, row.astype('int8'), 0])
    runs = np.flatnonzero(change).reshape(-1, 2)
    return (runs[np.diff(runs, axis=1).ravel() >= 4]+start).ravel().tolist()


def sample(tick, light):
    active = light > .45
    profiles = [section(active[216+v-box[1]], box[0]) for v in offsets]
    endpoints = section(active.sum(axis=1) >= 5, box[1])
    if not all(profiles) or len(endpoints) != 2:
        raise ValueError('Expected a visible toolbar at tick %d' % tick)
    return [int(tick), *endpoints, *profiles]


def page_position(t, raw, mode, start):
    # Find the leading vertical step between scenes. Only count
    # high-contrast neighbours, never store content or text.
    if not (mode == 'merge' and start < t < start+234 or
            2749 <= t <= 2829 or 4083 <= t <= 5398):
        return None
    if t == 2749 or 4083 <= t < 4244:
        return 0
    strip = raw[480:1890:4].astype('int16')
    gradient = np.diff(strip, axis=1)
    weights = (gradient < -35).sum(axis=0)
    if mode == 'merge':
        return int(np.argmax(weights))+1 if weights.max() >= 250 else None
    # Once the front crosses the trailing margin, its dark boundary
    # meets the back list. Follow the light step 48 pixels farther in.
    if t >= 5217:
        rising = (gradient > 35).sum(axis=0)
        return int(max(np.flatnonzero(rising >= 180)))+1-48
    return int(np.argmax(weights))+1


def measure(path):
    records = [dict(mode=m, start=t, held=held, samples=[]) for m,t,a,b,held in cycles]
    pushes = [[], []]
    short, long = [], []
    with av.open(str(path)) as source:
        stream=source.streams.video[0]
        if (stream.width,stream.height,stream.format.name,str(stream.time_base)) != (
                1126,2436,'yuv420p10le','1/600'):
            raise ValueError('Expected the original portrait Folders recording')
        stream.thread_type='AUTO'
        for frame in source.decode(stream):
            for i,(_,_,first,last,_) in enumerate(cycles):
                if first<=frame.pts<=last:
                    p = tuple(map(hdr.plane,frame.planes))
                    x = page_position(frame.pts, p[0], cycles[i][0], cycles[i][1])
                    if x is not None:
                        seq = pushes[int(frame.pts>3500)] if cycles[i][0]=='merge' else (
                            short if frame.pts<3000 else long)
                        seq.append([frame.pts,x])
                    pix=hdr.cut(p,box,False)
                    light=pix.reshape(box[3]-box[1],box[2]-box[0])
                    records[i]['samples'].append(sample(frame.pts,light))
    if any(not x['samples'] for x in records):
        raise ValueError('Missing toolbar frames')
    return dict(offsets=offsets,records=records, pushes=pushes,swipes=[short,long])


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folders', type=Path)
    parser.add_argument('out', type=Path)
    args=parser.parse_args()
    result=measure(args.folders)
    with args.out.open('x',encoding='utf8',newline='\n') as out:
        out.write(json.dumps(result,separators=(',',':'),allow_nan=False)+'\n')
    print([len(s['samples']) for s in result['records']], 'frames')
