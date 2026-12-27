"""Compare local SDR recordings to capture-light.mjs. Requires PyAV, Pillow and NumPy.

See the light-mode comparison in RESULTS.md for source clips. No network access.
Coordinates refer to the decoded frame, not the thumbnail displayed by a player.
"""
import json
from pathlib import Path
import sys

import av
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache/light-review'
OUT = ROOT / '.test-output/light-review'


def frames(name, size, times, matrix='ITU709'):
    # The Notes clip has duplicated frames and irregular timestamps.
    pending = iter(times)
    with av.open(str(CACHE / (name + '.mp4'))) as clip:
        stream = clip.streams.video[0]
        assert (stream.width, stream.height) == size
        assert stream.codec_context.color_trc in (1, 13), 'Expected SDR video'
        t = next(pending)
        for frame in clip.decode(stream):
            if frame.time < t - .006:
                continue
            assert abs(frame.time - t) < .019, (name, frame.time, t)
            yield frame.to_ndarray(format='rgb24', src_colorspace=matrix)
            t = next(pending, None)
            if t is None:
                return
    raise ValueError('Missing frame in ' + name)


def image(path, size, frame=0):
    with Image.open(path) as im:
        assert im.size == size
        im.seek(frame)
        return np.asarray(im.convert('RGB'))


def level(a, x, y, w, h):
    # Encoded RGB, not linear luminance or panel nits.
    return round(float(np.median(a[y:y+h, x:x+w] @ [.2126, .7152, .0722])), 1)


def notes(a):
    return {
        'background': level(a, 315, 210, 80, 60),
        'above': level(a, 116, 178, 20, 6),
        'below': level(a, 116, 322, 20, 6),
        'far': level(a, 116, 343, 20, 6),
        'pairBelow': level(a, 772, 322, 20, 6),
    }


def share(a):
    # Same robust dark stroke statistic as test/contact-reference.mjs.
    return int(np.partition(a[203:303, 820:900, 0].ravel(), 155)[155])


def slider(a, cy, x, top):
    return {
        'upper': level(a, x-9, top+4, 18, 6),
        'lower': level(a, x-9, cy+20, 18, 6),
        'track': level(a, 960, cy-3, 32, 6),
    }


def recordings():
    idle, peak, second = frames('notes', (1320, 1800), [0, .866667, 3.6])
    mail, = frames('toolbar', (994, 2160), [5.9])
    phone = image(CACHE / 'phone-filter.gif', (496, 300))
    tabs = image(CACHE / 'voicemail.gif', (496, 150), 65)
    # Keep the browser comparison on the measured frame of the animated GIF.
    Image.fromarray(tabs).save(OUT / 'phone.png')
    # The filled track ends at the centre of the raised knob. Find the
    # upper crest independently on each frame to allow for deformation.
    sliders = []
    for a in frames('slider', (1320, 584), [2.75, 3, 3.25, 3.5, 3.75], 'ITU601'):
        x = int(np.flatnonzero(a[190, 229:1080, 0] < 150)[-1]) + 230
        line = a[125:146, x-9:x+9] @ [.2126, .7152, .0722]
        top = int(np.argmin(np.median(line, axis=1))) + 125
        sliders.append(dict(x=x, top=top, **slider(a, 190, x, top)))
    return {
        'notes': notes(idle),
        'shareRed': [share(f) for f in (idle, peak, second)],
        'mail': [level(mail, 310, 110, 40, 20), level(mail, 87, 242, 16, 4)],
        'phone': [level(phone, 438, 48, 18, 10), level(phone, 438, 132, 18, 3)],
        'tabs': {
            'plate': level(tabs, 150, 58, 20, 6),
            'selected': level(tabs, 319, 58, 20, 6),
            'below': level(tabs, 146, 126, 38, 3),
        },
        'slider': sliders,
    }


def browser(key):
    bounds = json.loads((OUT / (key + '.json')).read_text())

    def read(pose):
        return image(OUT / (key + '-' + pose + '.png'), (1320, 1440))

    idle = read('idle')
    def thumb(pose):
        x, y, w, h = bounds[pose]['knob']
        return slider(read(pose), y+h//2, x+w//2, y)
    return {
        'notes': notes(idle),
        'shareRed': {p: share(read(p)) for p in ['idle', 'early', 'press', 'late', 'end', 'replay']},
        'tabs': {
            'plate': level(idle, 540, 1090, 48, 15),
            'selected': level(idle, 860, 1090, 48, 15),
            'below': level(idle, 516, 1245, 96, 6),
        },
        'held': thumb('held'),
        'drag': thumb('drag'),
    }


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    results = {'recordings': recordings()}
    for key in sys.argv[1:] or ['chrome', 'edge']:
        results[key] = browser(key)
    text = json.dumps(results, indent=2)
    print(text)
    (OUT / 'levels.json').write_text(text + '\n')
