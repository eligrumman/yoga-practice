#!/usr/bin/env python3
"""Remove the full-scale noise burst that the TTS model leaves after the speech of every clip, add a short fade-out / fade-in.

Measured 2026-12-06: all 182 sampled he clips (and the ru/en ones) end with a ~170 ms burst clipped at +-32768 (RMS ~14000, body speech ~3000,
speech peaks <= 29000), starting right after the speech, followed by the 0.7 s of digital silence. On the phone this is the click / "ריצוד" at the end of each sentence.
Deterministic, no API call. The clip format is kept (mono, 24 kHz, mp3 64 kbps, same duration: the burst becomes silence).

  python3 tools/tts/tailfix.py audio/he/x.mp3 [...]      rewrite in place (a clip without a burst is left untouched)
  python3 tools/tts/tailfix.py --all [--dry-run] [--lang he]
  clean_pcm(array('h'), rate) -> (array('h'), info)      used by generate.py before encoding
"""
import array, subprocess, sys, tempfile, math
from pathlib import Path

CLIP = 32000            # speech peaks stay <= ~29000 (measured); the burst is clipped at +-32768
MAX_BURST_S = 0.45      # a longer loud stretch is not the burst: leave the clip alone and report it
CHAIN_S = 0.15          # gap that ends the burst when walking backwards
PRE_S = 0.020           # also cut the 20 ms ramp-in before the first clipped sample
FADE_OUT_S, FADE_IN_S = 0.060, 0.010

def clean_pcm(a, rate):
    n = len(a)
    clipped = [i for i in range(n) if abs(a[i]) >= CLIP]
    if not clipped: return a, {'burst': False}
    first = clipped[-1]                      # walk back over the burst: its clipped samples are never > CHAIN_S apart
    for i in reversed(clipped[:-1]):
        if first - i > CHAIN_S * rate: break
        first = i
    last = clipped[-1]
    if (last - first) / rate > MAX_BURST_S: return a, {'burst': False, 'skipped': 'loud stretch %.2fs' % ((last - first) / rate)}
    if (n - last) / rate < 0.2: return a, {'burst': False, 'skipped': 'clipping at the very end'}
    cut = max(0, first - int(PRE_S * rate))
    out = array.array('h', a[:cut]) + array.array('h', [0] * (n - cut))
    fo = min(cut, int(FADE_OUT_S * rate))
    for k in range(fo):
        j = cut - fo + k; out[j] = int(out[j] * (1 - (k + 1) / fo))
    fi = min(cut, int(FADE_IN_S * rate))
    for k in range(fi): out[k] = int(out[k] * (k / fi))
    return out, {'burst': True, 'cut_s': cut / rate, 'burst_s': (last - first) / rate}

def decode(path, rate=24000):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-i', str(path), '-f', 's16le', '-ac', '1', '-ar', str(rate), '-'], capture_output=True, check=True)
    a = array.array('h'); a.frombytes(r.stdout[: len(r.stdout) // 2 * 2]); return a

def encode(a, rate, out):
    out = Path(out); tmp = out.with_suffix('.tmp.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-y', '-f', 's16le', '-ar', str(rate), '-ac', '1', '-i', '-', '-ac', '1', '-ar', '24000', '-codec:a', 'libmp3lame', '-b:a', '64k', str(tmp)],
                   input=a.tobytes(), check=True)
    tmp.replace(out)

def fix_file(path, dry=False):
    a = decode(path); b, info = clean_pcm(a, 24000)
    if info['burst'] and not dry: encode(b, 24000, path)
    return info

def main(argv):
    dry = '--dry-run' in argv; args = [x for x in argv if not x.startswith('--') ]
    if '--all' in argv:
        langs = argv[argv.index('--lang') + 1].split(',') if '--lang' in argv else ['he', 'ru', 'en']
        args = [str(p) for l in langs for p in sorted((Path(__file__).resolve().parents[2] / 'audio' / l).glob('*.mp3'))]
        args = [x for x in args if x not in langs]
    done = skipped = 0
    for p in args:
        info = fix_file(p, dry)
        if info['burst']: done += 1
        else: skipped += 1; print('untouched', p, info.get('skipped', 'no burst'))
    print(f'{"would fix" if dry else "fixed"} {done}, untouched {skipped}')

if __name__ == '__main__': main(sys.argv[1:])
