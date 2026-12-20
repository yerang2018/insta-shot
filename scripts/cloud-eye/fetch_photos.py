"""photos.txt에 적힌 공개 사진을 받는다.  python fetch_photos.py <받을 폴더>"""
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))


def main(out):
    os.makedirs(out, exist_ok=True)
    for line in open(os.path.join(HERE, 'photos.txt'), encoding='utf-8'):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        name, photo = line.split()
        target = os.path.join(out, name + '.jpg')
        if os.path.exists(target):
            continue
        url = f'https://images.unsplash.com/photo-{photo}?w=1000&q=80&fm=jpg'
        request = urllib.request.Request(url, headers={'User-Agent': 'pose-check-script/0.1 (generic test client)'})
        try:
            with urllib.request.urlopen(request, timeout=30) as response, open(target, 'wb') as file:
                file.write(response.read())
            print(name, 'ok', flush=True)
        except Exception as error:   # 내려간 사진은 건너뛴다.
            print(name, 'failed', str(error)[:80], flush=True)
        time.sleep(1)


if __name__ == '__main__':
    main(sys.argv[1])
