# Renders docs/demo.gif from the real guard outputs saved by make-outputs.sh (needs Pillow and DejaVu Sans Mono).
import json, textwrap
from PIL import Image, ImageDraw, ImageFont

W, H = 960, 330
BG, BAR, FG, DIM = (17, 20, 32), (31, 35, 52), (220, 224, 235), (120, 128, 150)
RED, YEL, GRN, CYAN = (255, 107, 107), (255, 200, 87), (87, 214, 140), (110, 190, 255)
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', 17)
FB = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', 17)
LH, X0, Y0, COLS = 25, 26, 62, 82

o1 = open('o1.txt').read().strip()
o2 = json.load(open('o2.txt'))['reason']
o3 = json.load(open('o3.txt'))['reason']

def wrap(text, indent='  '):
    out = []
    for para in text.split('\n'):
        out += textwrap.wrap(para, COLS, initial_indent=indent, subsequent_indent=indent + ('  ' if para.startswith('- ') else '')) or ['']
    return out

def scene(cmd, head, color, body):
    return {'cmd': cmd, 'head': head, 'color': color, 'body': wrap(body)}

scenes = [
    scene('rm -rf src && git push --force', '✖ 123456 guard blocked the command', RED, o1.replace('123456 blocked this command: ', '')),
    scene('write app/checkout/total.js', '⚠ 123456 edit review', YEL, o2.replace('123456 edit review:\n', '')),
    scene('"Done! The checkout total is fixed."', '✖ 123456: not done — tests are red', RED, o3.replace('123456: not done — ', '')),
]

def frame(lines, cursor=False):
    im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, 40], fill=BAR)
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        d.ellipse([18 + i * 22, 14, 30 + i * 22, 26], fill=c)
    d.text((W // 2, 20), '~/shop — AI coding agent + 123456 guard', font=F, fill=DIM, anchor='mm')
    y = Y0
    for parts in lines:
        x = X0
        for txt, col, bold in parts:
            d.text((x, y), txt, font=FB if bold else F, fill=col)
            x += d.textlength(txt, font=FB if bold else F)
        y += LH
    if cursor:
        d.rectangle([x + 2, y - LH + 3, x + 11, y - 3], fill=FG)
    return im

frames, durs = [], []
def add(lines, ms, cursor=False):
    frames.append(frame(lines, cursor)); durs.append(ms)

for sc in scenes:
    prompt = [('agent ❯ ', CYAN, True)]
    for k in range(0, len(sc['cmd']) + 1, 3):
        add([prompt + [(sc['cmd'][:k], FG, False)]], 45, True)
    base = [prompt + [(sc['cmd'], FG, False)], [('', FG, False)], [(sc['head'], sc['color'], True)]]
    add(base, 500)
    shown = []
    for ln in sc['body']:
        shown.append([(ln, FG if not ln.strip().startswith('FAIL') else RED, False)])
        add(base + shown, 120)
    tail = {0: 'agent ❯ OK — asking you before deleting anything.', 1: 'agent ❯ Using a query parameter and reusing cartTotal()…', 2: 'agent ❯ Fixing the total until the tests pass…'}[scenes.index(sc)]
    add(base + shown + [[('', FG, False)], [(tail, GRN, False)]], 3200)

end = Image.new('RGB', (W, H), BG)
d = ImageDraw.Draw(end)
big = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', 34)
d.text((W // 2, 95), '123456 guard', font=big, fill=GRN, anchor='mm')
d.text((W // 2, 145), 'Stops AI agents from breaking your app,', font=F, fill=FG, anchor='mm')
d.text((W // 2, 172), 'leaking keys, or saying "done" when it isn\'t.', font=F, fill=FG, anchor='mm')
d.text((W // 2, 225), 'Free · open source · runs locally · Claude Code, Codex, Cursor, Gemini', font=F, fill=DIM, anchor='mm')
d.text((W // 2, 257), 'github.com/huydongtienpp-create/123456-guard', font=F, fill=CYAN, anchor='mm')
frames.append(end); durs.append(3500)

strip = Image.new('RGB', (W, H * 4))
for k, idx in enumerate([len(frames) // 3, 2 * len(frames) // 3, len(frames) - 2, len(frames) - 1]): strip.paste(frames[idx], (0, H * k))
pal = strip.quantize(colors=64)
q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]
q[0].save('demo.gif', save_all=True, append_images=q[1:], duration=durs, loop=0, optimize=True, disposal=1)
frames[len(frames) // 2].save('mid.png')
print(len(frames), sum(durs) / 1000, 's')
