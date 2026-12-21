"""Measure the material and individual menu glyphs on the original 600 Hz timeline."""
import argparse
from importlib import import_module
from pathlib import Path
import json

import av
import numpy as np
hdr = import_module('phone-hdr')

# CSS coordinates on the phone at 3x. The first five patches sit just
# below the divider and the remaining three are to the right of the text.
points = [(x,110) for x in (158,216,265,306,332)]+[(x,74) for x in (265,306,332)]
ticks = [5167,5297,5348,5418,5649,5829,6060,6241,6481,6722,6903,7083,
         7324,7535,7685,7926,8157,8257,8277,8317,8337,8357,8377,8397,8418,8448,8478]


def glyph_levels(planes):
    # Use row-specific bounds with room for elastic motion. Keep away
    # from the glow on the top left of the page when the menu shifts.
    x0,y0=390,206
    a=hdr.cut(planes,(x0,y0,773,605),False).reshape(605-y0,773-x0)
    levels=[]
    for start,stop in [(207,318),(370,481),(477,603)]:
        band=a[start-y0:stop-y0]
        yy,xx=np.where(band>46)
        if not len(xx): raise ValueError('Missing menu glyph')
        edge=xx.min()
        # There is a gap of about 40px between the icon and label.
        # An extra gap surrounds the split to reject shifted ink.
        for left,right in [(edge,edge+62),(edge+73,edge+308)]:
            keep=(xx>=left)&(xx<right)
            oy,ox=yy[keep],xx[keep]
            if len(oy)<200:raise ValueError('Not enough ink')
            lum=band[oy,ox]
            indices=np.argpartition(lum,-100)[-100:]
            hot=lum[indices]
            levels.append([round(float((ox[indices].mean()+x0+.5)/3),2),round(float((oy[indices].mean()+start+.5)/3),2),round(float(hot.mean()),3)])
    return levels


def measure(path):
    readings = {}
    glyphs = {}
    with av.open(str(path)) as clip:
        video = clip.streams.video[0]
        if video.time_base*600 != 1 or video.height != 2436:
            raise ValueError('Expected the original portrait menu clip')
        video.thread_type = 'AUTO'
        clip.seek(7800000)
        for frame in clip.decode(video=0):
            if frame.pts > max(ticks):
                break
            if frame.pts not in ticks:
                continue
            planes = [hdr.plane(p) for p in frame.planes]
            glyphs[frame.pts] = glyph_levels(planes)
            readings[frame.pts] = [round(float(np.median(hdr.cut(planes,
                (3*x-5, 3*y-5, 3*x+5, 3*y+5), False))),4) for x,y in points]
    if list(readings) != ticks:
        raise ValueError('Missing measured samples')
    return dict(points=points, values=readings, glyphs=glyphs)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video',type=Path)
    parser.add_argument('--out',type=Path,required=True)
    args = parser.parse_args()
    metrics = measure(args.video)
    with args.out.open('x', encoding='utf8',newline='\n') as output:
        json.dump(metrics,output,separators=(',',':'))
        output.write('\n')
    print(len(ticks), 'frames,', len(points),'patches of material and', len(ticks)*6, 'glyph samples')
