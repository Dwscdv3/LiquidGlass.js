"""Build the shareable numeric plot from three local phone-hdr.py runs."""
import argparse
import csv
import json
from pathlib import Path
from statistics import median


def rounded(row):
    return [round(v, 3) for v in row]


def chart(path, kind):
    src = json.loads(path.read_text(encoding='utf8'))
    frames = src['frames']
    samples = src['samples']
    starts = [s[0] for s in frames]
    stops = [*starts[1:], src['duration']]
    hot = sum(b-a for a, b, row in zip(starts, stops, frames) if row[1] > 203)
    idle = [s for s in samples.values() if s.get('buttons')]
    rim = {}
    for name in idle[0]['buttons']:
        records = [entry['buttons'][name] for entry in idle]
        # Frame-to-frame medians. A maximum still represents a single pixel.
        rim[name] = {
            'fill': round(median(v['fill'] for v in records), 3),
            'p50': round(median(v['crest'][1] for v in records), 3),
            'p95': round(median(v['crest'][2] for v in records), 3),
            'max': round(max(v['crest'][3] for v in records), 3),
        }
    profiles = {k: [] for k in rim}
    for pts, items in samples.items():
        for name, row in [*items.get('buttons', {}).items(),
                          ('sidebar', items.get('sidebarOnGray'))]:
            if row is not None:
                profiles[name].append({
                    'pts': int(pts), 'gray': 'sidebarOnGray' in items,
                    'box': row['box'], 'outside': round(row['background'], 3),
                    'fill': round(row['fill'], 3), 'crest': rounded(row['crest']),
                    'across': rounded(row['across']), 'peaks': row['perimeter'],
                    'pixels': row['coordinates'],
                })
    data = {
        'clock': 600, 'duration': src['duration'], 'hot': hot,
        'white': round(median(v['reference'] for v in idle), 3),
        'rim': rim, 'profiles': profiles,
        # Only the recorded clock, peak, robust peak and contact ROI travel
        # to the demo. No file location, title, frame or metadata.
        'frames': [[r[0], round(r[1], 2), round(r[2], 2), round(r[9], 2)] for r in frames],
    }
    if kind == 'controls':
        for entry in samples.values():
            if 'sidebarOnGray' in entry:
                gray = entry['sidebarOnGray']
                data['gray'] = {'profile':gray['perimeter'],'correlation':gray['correlation'],
                                'crest': rounded(gray['crest'])}
                break
        data['black'] = samples['0']['buttons']['sidebar']['perimeter']
    if kind == 'menu':
        data['lines'] = next(v['menuLines'] for v in samples.values() if 'menuLines' in v)
        data['across'] = rounded(samples['0']['buttons']['more']['across'])
    if kind != 'folders':
        data['contact'] = {pts:s['contact'] for pts,s in samples.items() if 'contact' in s}
    return data


def write_table(path, recordings):
    """Preserve per-frame signal measurements, without any names or image data."""
    with path.open('x', encoding='utf8', newline='') as dest:
        writer = csv.writer(dest, lineterminator='\n')
        writer.writerow(['clip', 'pts_600', 'duration_600', 'start_s', 'peak_nit',
                         'mean_top_250_nit', 'pixels_over_203', 'peak_x', 'peak_y',
                         'peak_R2020', 'peak_G2020', 'peak_B2020', 'button_mean_top_250_nit'])
        for name, source in recordings.items():
            data = json.loads(source.read_text(encoding='utf8'))
            frames = data['frames']
            if not frames or frames[0][0] != 0 or any(len(row) != 10 for row in frames):
                raise ValueError('Expected the full PQ frame sweep, not a compact plot')
            for index, (pts, *values) in enumerate(frames):
                end = frames[index+1][0] if index+1 < len(frames) else data['duration']
                if end <= pts:
                    raise ValueError('Presentation timestamps must be strictly increasing')
                writer.writerow([name, pts, end-pts, f'{pts/600:.6f}', *values])


def write_rims(path, result):
    """One row per 4 px section, clockwise from the top of the left cap."""
    with path.open('x', encoding='utf8', newline='') as dest:
        writer = csv.writer(dest, lineterminator='\n')
        writer.writerow(['clip', 'control', 'pts_600', 'time_s', 'backdrop',
                         'section_1', 'sections', 'peak_x', 'peak_y', 'peak_nit',
                         'surround_median_nit', 'interior_median_nit',
                         'rim_p10_nit', 'rim_p50_nit', 'rim_p95_nit', 'rim_max_nit'])
        for name, clip in result.items():
            for control, profiles in clip['profiles'].items():
                for row in profiles:
                    pts = row['pts']
                    gray = 'gray' if row['gray'] else 'black'
                    cells = zip(row['pixels'], row['peaks'], strict=True)
                    for i, ((x, y), value) in enumerate(cells, start=1):
                        writer.writerow([name, control, pts, f'{pts/600:.6f}', gray,
                                         i, len(row['peaks']), x, y, value,
                                         row['outside'], row['fill'], *row['crest']])


def write_active(path, result):
    """Include the moving rim, with its own sampling rules and reference."""
    with path.open('x', encoding='utf8', newline='') as dest:
        writer = csv.writer(dest, lineterminator='\n')
        writer.writerow(['clip','pts_600','time_s','side','section_1','sections',
                         'peak_x','peak_y','peak_nit','interior_6px_nit'])
        for name, clip in result.items():
            for pts, sample in clip.get('contact',{}).items():
                for side, group in sample['edge'].items():
                    points = zip(group['pixels'],group['peaks'],group['adjacent'],strict=True)
                    for i, ((x,y), value, inside) in enumerate(points, start=1):
                        writer.writerow([name,pts,f'{int(pts)/600:.6f}',side,i,len(group['peaks']),
                                         x,y,value,inside])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    keys = ['folders','menu','controls']
    for key in keys:
        parser.add_argument(key, type=Path)
    parser.add_argument('plot', type=Path)
    parser.add_argument('--csv', type=Path, help='Optional new frame table')
    parser.add_argument('--tabs', type=Path, help='Also include phone-tab.py --detail in the frame table')
    parser.add_argument('--rims', type=Path, help='Optional per-section idle highlight table')
    parser.add_argument('--active',type=Path, help='Optional moving highlight table')
    args=parser.parse_args()
    result = {k:chart(getattr(args,k),k) for k in keys}
    with args.plot.open('x',encoding='utf8',newline='\n') as dest:
        json.dump(result,dest,separators=(',',':'))
        dest.write('\n')
    if args.rims:
        write_rims(args.rims, result)
    if args.active:
        write_active(args.active, result)
    if args.csv:
        recordings = {k: getattr(args, k) for k in keys}
        if args.tabs:
            recordings['tabs'] = args.tabs
        write_table(args.csv, recordings)
