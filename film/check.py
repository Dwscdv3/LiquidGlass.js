"""Decode both streams and validate motion, timing, levels and the demo link."""
from argparse import ArgumentParser
from fractions import Fraction
from hashlib import sha256
from pathlib import Path

import av
import cv2
import numpy as np

FPS = 60
SECONDS = 36
LINK = 'https://www2.dwscdv3.com/LiquidGlass.js/'
cv2.setNumThreads(2)


def check(path):
    with av.open(str(path)) as film:
        assert len(film.streams.video) == len(film.streams.audio) == 1
        video = film.streams.video[0]
        audio = film.streams.audio[0]
        video.thread_count = 2
        w, h = video.width, video.height
        short, long = sorted((w, h))
        assert short * 16 == long * 9, (w, h)
        assert video.codec_context.name == 'h264' and video.pix_fmt == 'yuv420p'
        assert video.profile == 'High'
        assert (video.codec_context.colorspace, video.codec_context.color_range) == (1, 1)
        assert audio.codec_context.name == 'aac' and audio.channels == 2
        assert video.average_rate == FPS and audio.rate == 48000
        assert video.start_time == 0 and audio.start_time == 0
        assert video.duration * video.time_base == SECONDS
        assert abs(audio.duration * audio.time_base - SECONDS) <= Fraction(1024, audio.rate)
        print(f'{path.name}  {w}x{h}  {FPS} fps  {SECONDS}s  {path.stat().st_size / 1e6:.1f} MB')
        detector = cv2.QRCodeDetector()
        soundtrack = sha256()
        count = samples = 0
        peak = rms = 0
        previous = None
        changes = []
        links = []
        for frame in film.decode(video=0, audio=0):
            if isinstance(frame, av.AudioFrame):
                assert frame.pts * frame.time_base == Fraction(samples, audio.rate)
                block = frame.to_ndarray()
                soundtrack.update(block.tobytes())
                x = block.astype(np.float64)
                assert np.isfinite(x).all()
                samples += frame.samples
                peak = max(peak, float(np.abs(x).max()))
                rms += float(np.square(x).sum())
                continue
            assert frame.pts * frame.time_base == Fraction(count, FPS), (frame.pts, count)
            plane = frame.planes[0]
            y = np.ndarray((h, plane.line_size), dtype=np.uint8, buffer=plane)[:, :w]
            sample = y[::6, ::6]
            if previous is not None:
                changes.append(cv2.mean(cv2.absdiff(sample, previous))[0])
            previous = sample.copy()
            if count in (33*FPS, 34*FPS, SECONDS*FPS - 1):
                # Decode the encoded pixels, including the full surrounding
                # text and background. Don't use the SVG as a shortcut.
                # Limit the detector's temporary image pyramid for UHD.
                if long > 1920:
                    y = cv2.resize(y, (round(w*1920/long), round(h*1920/long)),
                                   interpolation=cv2.INTER_AREA)
                link, _, _ = detector.detectAndDecode(y)
                links.append(link)
            count += 1
        assert count == FPS*SECONDS and abs(samples - SECONDS*audio.rate) <= 1024
        assert len(links) == 3 and all(link == LINK for link in links), links
        rms = np.sqrt(rms / (samples * audio.channels))
        assert .01 < rms < .4 and .1 < peak < 1, (rms, peak)
        # Allow the held end card. Within the action, every whole second
        # must contain motion. Report isolated repeats for visual review.
        movement = np.array(changes[:32*FPS]).reshape(-1, FPS)
        assert np.all(movement.max(axis=1) > .05), movement.max(axis=1)
        print(f'  {count} frames, {samples} samples, peak {20*np.log10(peak):.2f} dBFS, '
              f'RMS {20*np.log10(rms):.2f} dBFS')
        print(f'  QR x{len(links)} {links[0]}')
        print('  Identical luma samples before end card:', np.flatnonzero(movement == 0) + 1)
        return soundtrack.digest()


if __name__ == '__main__':
    args = ArgumentParser(description=__doc__)
    args.add_argument('paths', nargs='+', type=Path)
    tracks = [check(name) for name in args.parse_args().paths]
    assert len(set(tracks)) == 1, 'The renditions use different audio'
