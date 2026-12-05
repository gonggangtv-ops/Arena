"""Render the MuzCruor metal and ice cues into the preloaded SFX bank (numpy, scipy, ffmpeg)."""
import base64
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy import signal

RATE = 32000
BANK = Path(__file__).resolve().parents[2] / 'app/src/main/assets/sfx.js'


def burst(t, noise, low, high, decay):
    band = signal.butter(2, (low, high), btype='bandpass', fs=RATE, output='sos')
    return signal.sosfilt(band, noise) * np.exp(-t / decay)


def resonance(t, modes, pitch):
    return sum(gain * np.sin(2*np.pi*hz*pitch*t) * np.exp(-t/tail)
               for hz, gain, tail in modes)


def cue(name, variant):
    rng = np.random.default_rng(527 + variant)
    t = np.arange(int(RATE * {'crit': .53, 'shield': .96, 'freeze': .72}[name])) / RATE
    pitch = rng.uniform(.91, 1.10)
    noise = rng.normal(size=len(t))
    if name == 'crit':
        # Blade contact, body of the impact, then a short singing edge.
        y = burst(t, noise, 1600, 8900, .024) + .55*burst(t, noise, 260, 1800, .068)
        y += .88*np.sin(2*np.pi*(89*t+2.9*(1-np.exp(-t/.021))))*np.exp(-t/.082)
        y += resonance(t, [(741,.22,.081),(1368,.14,.12),(2281,.11,.065)], pitch)
    elif name == 'shield':
        # Broad struck plate with two close modes that beat against one another.
        y = .95*burst(t, noise, 480, 4600, .038)
        y += resonance(t, [(167,.64,.13),(278,.36,.19),(508,.24,.27),
                           (514,.16,.21),(911,.14,.34),(1601,.09,.15)], pitch)
    else:
        # First crack reads at impact. Fragments spread out and become smaller.
        y = .9*burst(t, noise, 1200, 9800, .033) + .6*burst(t,noise,130,1100,.058)
        when = 0
        for chip in range(9):
            when += rng.uniform(.005,.017)*(1+chip*.38)
            start = round(when*RATE)
            tail = t[:len(t)-start]
            hz = rng.uniform(900,2150)
            shard = resonance(tail, [(hz,.40,.052),(hz*1.67,.19,.08),(hz*2.42,.12,.035)], pitch)
            y[start:] += shard * (.91**chip)
    y *= np.minimum(t/.0015,1)*np.minimum((t[-1]-t)/.018,1)
    rms = np.sqrt(np.mean(y*y))
    target = {'crit': -21.8,'shield': -20.5,'freeze': -23.0}[name]
    y *= min(.85/np.max(np.abs(y)),10**(target/20)/rms)
    pcm = np.asarray(y*32767, dtype='<i2').tobytes()
    cmd = ['ffmpeg','-loglevel','error','-f','s16le','-ar',str(RATE),'-ac','1','-i','pipe:0',
           '-c:a','libmp3lame','-b:a','80k','-f','mp3','pipe:1']
    return base64.b64encode(subprocess.run(cmd,input=pcm,stdout=subprocess.PIPE,check=True).stdout).decode()


if __name__ == '__main__':
    prefix, data = BANK.read_text().split('=',1)
    payload, hook = data.split(';',1)
    bank = json.loads(payload)
    for name in ('crit','shield','freeze'):
        bank[name] = [cue(name,i) for i in range(len(bank[name]))]
    BANK.write_text(prefix+'='+json.dumps(bank,separators=(',',':'))+';'+hook)
