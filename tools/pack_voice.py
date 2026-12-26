"""Joins voice/*.mp3 into voice.mp3 and writes voice.json: {name: [first byte, length]}. The app loads these two files."""
import os, json
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); at, idx = 0, {}
with open(os.path.join(R, 'voice.mp3'), 'wb') as o:
    for f in sorted(os.listdir(os.path.join(R, 'voice'))):
        b = open(os.path.join(R, 'voice', f), 'rb').read(); o.write(b); idx[f[:-4]] = [at, len(b)]; at += len(b)
json.dump(idx, open(os.path.join(R, 'voice.json'), 'w'), separators=(',', ':')); print(len(idx), 'clips', at, 'bytes')
