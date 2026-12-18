"""시험지 폴더와 움직임 폴더에서 숫자만 뽑아 src/domain/fixtures 에 넣는다. 사진은 들어가지 않는다.
python export_fixtures.py <시험지 폴더> <움직임 폴더> <fixtures 폴더>"""
import glob
import json
import os
import sys


def rounded(value, digits=4):
    """좌표는 소수 넷째 자리, 신뢰도는 둘째 자리까지 남긴다."""
    if isinstance(value, float):
        return round(value, digits)
    if isinstance(value, dict):
        return {key: rounded(item, 2 if key == 'confidence' else 4) for key, item in value.items()}
    if isinstance(value, list):
        return [rounded(item) for item in value]
    return value


def read(path):
    return rounded(json.load(open(path, encoding='utf-8')))


def main(sheet, sequences, out):
    os.makedirs(out, exist_ok=True)
    cases = []
    for folder in sorted(glob.glob(os.path.join(sheet, '*'))):
        reference = os.path.join(folder, '레퍼런스.json')
        if not os.path.exists(reference):
            continue
        shots = [{'file': os.path.basename(path), 'observation': read(path)}
                 for path in sorted(glob.glob(os.path.join(folder, '*.json'))) if path != reference]
        cases.append({'name': os.path.basename(folder), 'reference': read(reference), 'shots': shots})
    json.dump({
        'note': 'Observations from public photos re-framed 14 ways and detected with MediaPipe Pose (stand-in for Apple Vision). '
                'Numbers only, no images. See scripts/cloud-eye/README.md.',
        'cases': cases,
    }, open(os.path.join(out, 'real-sheet.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    moves = []
    for path in sorted(glob.glob(os.path.join(sequences, '*.json'))):
        data = read(path)
        moves.append({'name': os.path.splitext(os.path.basename(path))[0], 'reference': data['reference'], 'frames': data['frames']})
    json.dump({
        'note': 'A simulated 12-second camera move over a real photo, re-detected at 10 fps. truth = how the picture was actually re-framed.',
        'sequences': moves,
    }, open(os.path.join(out, 'real-sequences.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('cases', len(cases), 'sequences', len(moves))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
