"""Makes the cricketers' textures from Rocketbox ones (see build-players.mjs). Usage: build-player-textures.py <folder>. Needs Pillow and numpy."""
import glob, os, sys
import numpy as np
from PIL import Image, ImageFilter

src = sys.argv[1] + '/av/'
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../site/src/innings/models/')
one = lambda pat: (glob.glob(src + pat) or [None])[0]

def smooth(z, r):
    """A gaussian blur, one axis at a time."""
    n = int(r * 2.5)
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / r) ** 2)
    k /= k.sum()
    for axis in (0, 1):
        z = np.apply_along_axis(lambda line: np.convolve(line, k, 'same'), axis, z)
    return z


# The body: how light each bit of cloth or skin is against its surroundings, and which bit it is.
im = Image.open(one('Male_Adult_11__*body_color.tga')).convert('RGB').resize((1024, 1024), Image.LANCZOS)
a = np.asarray(im).astype(float)
h, w = a.shape[:2]
Y, X = np.mgrid[0:h, 0:w] / h
r, g, b = a[..., 0], a[..., 1], a[..., 2]
side = (X < 0.31) | (X > 0.69)
trousers = side & (Y < 0.44)
arm = side & (Y >= 0.44) & (r > 95) & (r > b * 1.18) & (r > g * 1.12)
arm = np.asarray(Image.fromarray((arm * 255).astype('uint8')).filter(ImageFilter.MedianFilter(9))) > 127
arm |= side & (Y > 0.7) & ((X < 0.23) | (X > 0.77))
shoe = ((Y > 0.68) & (((X > 0.225) & (X < 0.345)) | ((X > 0.655) & (X < 0.775))) & ~arm)
belt = (Y > 0.845) & (X >= 0.345) & (X <= 0.655)
sleeve = side & (Y >= 0.44) & ~arm & ~shoe
shirt = ~(trousers | arm | shoe | sleeve | belt)
light = a @ [0.3, 0.59, 0.11]
soft = np.zeros_like(light)
for zone, blur in ((trousers, 26), (shirt | sleeve, 40), (arm, 60), (shoe, 40), (belt, 40)):
    m = zone.astype(float)
    k = lambda z: smooth(z, blur)
    soft[zone] = (k(light * m) / np.maximum(k(m), 1e-3))[zone]
detail = np.clip(light / np.maximum(soft, 6), 0, 2)
# Denim is mottled; cricket whites are not. Folds stay, blotches and weave go.
calm = smooth(detail, 2.2)
detail = np.where(trousers, 1 + (calm - 1) * 0.42, np.where(shirt | sleeve, 1 + (detail - 1) * 0.55, np.where(shoe, 1 + (detail - 1) * 0.35, detail)))


def heal(z, x0, x1, y0, y1):
    """Wipes out a strip by blending across from the cloth on either side of it."""
    a, b, c, d = (int(n * h) for n in (x0, x1, y0, y1))
    left, right = z[c:d, a - 6:a].mean(1), z[c:d, b:b + 6].mean(1)
    t = np.linspace(0, 1, b - a)[None, :]
    if z.ndim == 3:
        t = t[..., None]
    new = left[:, None] * (1 - t) + right[:, None] * t
    # Fade in over the first few rows, so there is no edge.
    f = np.clip(np.minimum(np.arange(d - c), np.arange(d - c)[::-1]) / 10, 0, 1).reshape((-1, 1) + (1,) * (z.ndim - 2))
    z[c:d, a:b] = z[c:d, a:b] * (1 - f) + new * f


# A buttoned shirt becomes a jersey: no pocket, and buttons only at the collar.
JERSEY = [(0.468, 0.512, 0.56, 0.852), (0.515, 0.61, 0.545, 0.665), (0.345, 0.365, 0.03, 0.34)]
for box in JERSEY:
    heal(detail, *box)
Image.fromarray(np.clip(detail * 128, 0, 255).astype('uint8')).save(out + 'body-detail.webp', quality=82)
mask = np.zeros((h, w, 3), 'uint8')
mask[shirt | sleeve] = [255, 0, 0]
mask[sleeve] = [255, 0, 90]
mask[trousers | belt] = [0, 255, 0]
mask[arm] = [0, 0, 255]
mask[shoe] = [255, 255, 0]
Image.fromarray(mask).resize((512, 512), Image.NEAREST).save(out + 'body-mask.webp', lossless=True)
tone = a[arm].mean(0)
print('arm', tone.round().tolist())
bump = np.asarray(Image.open(one('Male_Adult_11__*body_normal.tga')).convert('RGB').resize((1024, 1024), Image.LANCZOS)).astype(float)
for box in JERSEY:
    heal(bump, *box)
Image.fromarray(np.clip(bump, 0, 255).astype('uint8')).save(out + 'body-normal.webp', quality=80)

for p in sorted(glob.glob(src + '*head_color.tga')):
    name = os.path.basename(p).split('__')[0]
    key = 'head-' + name.lower().replace('_', '')
    im = Image.open(p).convert('RGB')
    im.resize((1024, 1024), Image.LANCZOS).save(out + key + '.webp', quality=84)
    n = one(name + '__*head_normal.tga')
    Image.open(n).convert('RGB').resize((512, 512), Image.LANCZOS).save(out + key + '-n.webp', quality=78)
    o = one(name + '__*opacity_color.tga')
    if o:
        Image.open(o).convert('RGBA').resize((512, 512), Image.LANCZOS).save(out + key + '-h.webp', quality=80)
    # The neck's colour, so the arms can match.
    s = np.asarray(im.resize((256, 256)))[118:150, 100:156].reshape(-1, 3)
    print(key, np.median(s, 0).tolist(), bool(o))
