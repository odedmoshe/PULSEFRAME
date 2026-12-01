# מנוע בדיקה — לא אמיתי
# Test engine — not real. The labelled stand-in of «מנועים» script mode (wave 8 engines W1; registered only when PF_ENGINES_TEST=1).
# Standard library only. Usage: python -I -X utf8 standin.py script.json   (run in the run folder; every path is relative to it)
# script.json is a JSON list of actions, done in order:
#   {"png": "out/x.png", "w": 16, "h": 16, "rgba": [r, g, b, a]}     write a one-colour PNG
#   {"wav": "out/x.wav", "seconds": 0.5, "freq": 440}                 write a 16-bit mono WAV (freq 0 = digital silence)
#   {"json": "out/x.json", "value": ...}                              write a JSON file
#   {"copy": ["in/a.mp4", "out/b.mp4"]}                               copy a file (a media output made from a staged input)
#   {"junk": "out/x.bin", "bytes": 100}                               write bytes that are no media file
#   {"overwrite": "in/a.mp4"}                                         overwrite a staged input copy
#   {"print": "text", "times": 1, "stream": "out" | "err"}            print lines
#   {"progress": [done, total]}                                       print PF-PROGRESS done total
#   {"env": true}                                                     print the environment, one NAME=value per line
#   {"grandchild": 30, "pidfile": "tmp/grandchild.pid"}               start a grandchild that sleeps (prints GRANDCHILD <pid>; pid written), and go on
#   {"sleep": 2}                                                      sleep
#   {"exit": 3}                                                       stop with this exit code
import json, os, struct, subprocess, sys, time, zlib, math, shutil


def png(path, w, h, rgba):
    raw = b''.join(b'\x00' + bytes(rgba) * w for _ in range(h))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(data)


def wav(path, seconds, freq):
    import wave
    rate = 48000
    n = int(rate * seconds)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b''.join(struct.pack('<h', int(12000 * math.sin(2 * math.pi * freq * i / rate)) if freq else 0) for i in range(n)))


def main():
    with open(sys.argv[1], encoding='utf-8') as f:
        actions = json.load(f)
    for a in actions:
        if 'png' in a: png(a['png'], a.get('w', 16), a.get('h', 16), a.get('rgba', [255, 255, 255, 255]))
        elif 'wav' in a: wav(a['wav'], a.get('seconds', 0.5), a.get('freq', 440))
        elif 'json' in a:
            with open(a['json'], 'w', encoding='utf-8') as f: json.dump(a.get('value'), f)
        elif 'copy' in a: shutil.copyfile(a['copy'][0], a['copy'][1])
        elif 'junk' in a:
            with open(a['junk'], 'wb') as f: f.write(b'not media ' * max(1, a.get('bytes', 10) // 10))
        elif 'overwrite' in a:
            with open(a['overwrite'], 'wb') as f: f.write(b'overwritten by the stand-in')
        elif 'print' in a:
            out = sys.stderr if a.get('stream') == 'err' else sys.stdout
            for _ in range(a.get('times', 1)): print(a['print'], file=out)
            out.flush()
        elif 'progress' in a: print('PF-PROGRESS %d %d' % tuple(a['progress']), flush=True)
        elif 'env' in a:
            for k in sorted(os.environ): print('%s=%s' % (k, os.environ[k]))
            sys.stdout.flush()
        elif 'grandchild' in a:
            p = subprocess.Popen([sys.executable, '-I', '-c', 'import time; time.sleep(%f)' % float(a['grandchild'])], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print('GRANDCHILD %d' % p.pid, flush=True)
            if a.get('pidfile'):
                with open(a['pidfile'], 'w') as f: f.write(str(p.pid))
        elif 'sleep' in a: time.sleep(float(a['sleep']))
        elif 'exit' in a: sys.exit(int(a['exit']))


if __name__ == '__main__':
    main()
