"""
Makes the Love All players from MakeHuman's CC0 base body, skeleton and skin weights.

  python3 scripts/build-athletes.py <makehuman checkout>/makehuman/data site/src/loveall/models

Each file is one skinned mesh: skin, kit, shoes and hair, with a part number per vertex so the
game can colour them. The kit is cut from the base mesh's own clothing helper.
Layout: uint32 header length, JSON header, then the arrays it lists, each 4-byte aligned; all of it gzipped.
"""
import gzip, json, re, struct, sys
from pathlib import Path
import numpy as np

DATA, OUT = Path(sys.argv[1]), Path(sys.argv[2])
SKIN, SHIRT, SHORTS, SHOE, SOLE, SOCK, HAIR, EYE, TRIM, LIPS = range(10)

# ---------- the base mesh ----------
verts, groups, name = [], {}, None
for line in open(DATA / '3dobjs/base.obj'):
    if line.startswith('v '):
        verts.append([float(x) for x in line.split()[1:4]])
    elif line.startswith('g '):
        name = line.split()[1]
    elif line.startswith('f '):
        groups.setdefault(name, []).append([int(t.split('/')[0]) - 1 for t in line.split()[1:]])
BASE = np.array(verts)
rig = json.load(open(DATA / 'rigs/default.mhskel'))
raw = json.load(open(DATA / 'rigs/default_weights.mhw'))['weights']

# ---------- a smaller skeleton: name, parent, joint, and which of MakeHuman's bones it takes over ----------
BONES = [
    ('hips', None, 'root____head', r'root|pelvis.*|spine05'),
    ('spine', 'hips', 'spine04____head', r'spine04|spine03'),
    ('chest', 'spine', 'spine02____head', r'spine02|spine01|breast.*'),
    ('neck', 'chest', 'neck01____head', r'neck.*'),
    ('head', 'neck', 'head____head', r'head|jaw|special.*|eye.*|tongue.*|oris.*|levator.*|risorius.*|temporalis.*|oculi.*|orbicularis.*'),
]
for s in 'LR':
    BONES += [
        (f'clavicle{s}', 'chest', f'clavicle.{s}____head', rf'(clavicle|shoulder01)\.{s}'),
        (f'arm{s}', f'clavicle{s}', f'upperarm01.{s}____head', rf'upperarm0[12]\.{s}'),
        (f'fore{s}', f'arm{s}', f'lowerarm01.{s}____head', rf'lowerarm01\.{s}'),
        (f'twist{s}', f'fore{s}', f'lowerarm02.{s}____head', rf'lowerarm02\.{s}'),
        (f'hand{s}', f'twist{s}', f'wrist.{s}____head', rf'(wrist|metacarpal\d|finger.*)\.{s}'),
        (f'thigh{s}', 'hips', f'upperleg01.{s}____head', rf'upperleg0[12]\.{s}'),
        (f'shin{s}', f'thigh{s}', f'lowerleg01.{s}____head', rf'lowerleg0[12]\.{s}'),
        (f'foot{s}', f'shin{s}', f'foot.{s}____head', rf'foot\.{s}'),
        (f'toe{s}', f'foot{s}', f'toe2-1.{s}____head', rf'toe.*\.{s}'),
    ]
INDEX = {b[0]: i for i, b in enumerate(BONES)}
W = np.zeros((len(BASE), len(BONES)))
for bone, pairs in raw.items():
    hit = [i for i, b in enumerate(BONES) if re.fullmatch(b[3], bone)]
    assert len(hit) == 1, (bone, hit)
    for v, w in pairs:
        W[v, hit[0]] += w
W /= np.maximum(W.sum(1, keepdims=True), 1e-9)


def target(rel, k, v):
    for line in open(DATA / 'targets' / rel):
        if line[0] in '#\n':
            continue
        i, x, y, z = line.split()
        v[int(i)] += k * np.array([float(x), float(y), float(z)])


def joint(v, key):
    return v[rig['joints'][key]].mean(0)


def turn(axis, a):
    axis = axis / np.linalg.norm(axis)
    x, y, z = axis
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(a) * k + (1 - np.cos(a)) * k @ k


def grip(v, s):
    """Curl the fingers round a handle, and leave them that way."""
    v = v.copy()
    src = v.copy()
    wrist = joint(src, f'wrist.{s}____head')
    ahead = joint(src, f'finger3-1.{s}____head') - wrist
    across = joint(src, f'finger5-1.{s}____head') - joint(src, f'finger2-1.{s}____head')
    palm = np.cross(ahead, across) * (1 if s == 'R' else -1)
    for f in range(1, 6):
        M, at = np.eye(3), np.zeros(3)
        for j in range(1, 4):
            b = f'finger{f}-{j}.{s}'
            head = joint(src, f'{b}____head')
            along = joint(src, f'{b}____tail') - head
            axis = np.cross(along, palm)
            a = {1: (0.15, 0.35, 0.5), 2: (0.85, 1.15, 0.7)}.get(f, (1.05, 1.2, 0.75))[j - 1]
            R = turn(axis, a)
            # compose: parent, then this joint about its own head
            M2 = M @ R
            at2 = M @ (head - R @ head) + at
            M, at = M2, at2
            for i, w in raw.get(b, []):
                v[i] += w * (M @ src[i] + at - src[i])
    return v


def tris(faces):
    out = []
    for f in faces:
        out.append((f[0], f[1], f[2]))
        if len(f) == 4 and f[3] != f[0]:
            out.append((f[0], f[2], f[3]))
    return np.array(out)


def normals(v, t):
    n = np.zeros_like(v)
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def compact(p, w, t, *extra):
    used, inv = np.unique(t, return_inverse=True)
    return (p[used], w[used], inv.reshape(-1, 3), *[e[used] for e in extra])


def clip(p, w, t, f, *extra):
    """Keep the side where f < 0, cutting triangles cleanly along f = 0."""
    p, w, f = list(p), list(w), list(f)
    extra = [list(e) for e in extra]
    cache, out = {}, []

    def cut(a, b):
        key = (min(a, b), max(a, b))
        if key not in cache:
            k = f[a] / (f[a] - f[b])
            p.append(p[a] + k * (p[b] - p[a]))
            w.append(w[a] + k * (w[b] - w[a]))
            for e in extra:
                e.append(e[a] + k * (e[b] - e[a]))
            f.append(0.0)
            cache[key] = len(p) - 1
        return cache[key]

    for tri in t:
        inside = [f[i] < 0 for i in tri]
        if all(inside):
            out.append(tuple(tri))
        elif any(inside):
            poly = []
            for k in range(3):
                a, b = tri[k], tri[(k + 1) % 3]
                if f[a] < 0:
                    poly.append(a)
                if (f[a] < 0) != (f[b] < 0):
                    poly.append(cut(a, b))
            out += [(poly[0], poly[k], poly[k + 1]) for k in range(1, len(poly) - 1)]
    return compact(np.array(p), np.array(w), np.array(out), *[np.array(e) for e in extra])


def smooth(p, t, rounds, k=0.5, keep=None):
    a = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    a = np.unique(np.concatenate([a, a[:, ::-1]]), axis=0)
    deg = np.bincount(a[:, 0], minlength=len(p))[:, None]
    for _ in range(rounds):
        s = np.zeros_like(p)
        np.add.at(s, a[:, 0], p[a[:, 1]])
        q = p + k * (s / np.maximum(deg, 1) - p)
        p = q if keep is None else np.where(keep[:, None], p, q)
    return p


def split(p, w, t, rounds=1):
    """Each triangle into four, for rounder cloth."""
    for _ in range(rounds):
        p, w, mid, out = list(p), list(w), {}, []

        def m(a, b):
            key = (min(a, b), max(a, b))
            if key not in mid:
                p.append((p[a] + p[b]) / 2)
                w.append((w[a] + w[b]) / 2)
                mid[key] = len(p) - 1
            return mid[key]

        for a, b, c in t:
            x, y, z = m(a, b), m(b, c), m(c, a)
            out += [(a, x, z), (x, b, y), (z, y, c), (x, y, z)]
        p, w, t = np.array(p), np.array(w), np.array(out)
    return p, w, t


def build(name, sex, weights, height, female_kit, hair_len):
    v = BASE.copy()
    for rel, k in weights:
        target('macrodetails/' + rel, k, v)
    v = grip(grip(v, 'R'), 'L')
    J = np.array([joint(v, b[2]) for b in BONES])
    # stand on the ground, in metres
    body = tris(groups['body'])
    floor = v[np.unique(body)][:, 1].min()
    top = v[np.unique(body)][:, 1].max()
    k = height / (top - floor)
    v = (v - [0, floor, 0]) * k
    J = (J - [0, floor, 0]) * k
    at = {b[0]: J[i] for i, b in enumerate(BONES)}
    parts = []

    armw = lambda w, s: w[:, [INDEX[f'{b}{s}'] for b in ('arm', 'fore', 'twist', 'hand')]].sum(1)

    def along(p, a, b):
        d = at[b] - at[a]
        return (p - at[a]) @ d / (d @ d)

    def sleeve(p, w, t):
        f = np.full(len(p), -1.0)
        for s in 'LR':
            m = armw(w, s) > 0.35
            f[m] = along(p[m], f'arm{s}', f'fore{s}') - t
        return f

    legw = lambda w: w[:, [INDEX[f'{b}{s}'] for s in 'LR' for b in ('thigh', 'shin', 'foot', 'toe')]].sum(1)
    arms = lambda w: armw(w, 'L') + armw(w, 'R')
    hip_y = at['thighL'][1]
    knee_y = at['shinL'][1]
    ankle_y = at['footL'][1]
    neck_y = at['neck'][1]

    # ---------- cloth, from the clothing helper ----------
    tights = tris(groups['helper-tights'])
    hp, hw, ht = compact(v, W, tights)
    hp, hw, ht = split(hp, hw, ht)
    hn = normals(hp, ht)

    def drape(p, on, hang):
        """Cloth bridges hollows instead of following them: push each level out to its convex outline."""
        STEP, TURNS = 0.02, 72
        levels = np.arange(p[on][:, 1].min(), p[on][:, 1].max() + STEP, STEP)
        middle = np.array([0.0, np.median(p[on][:, 2])])
        rays = np.linspace(-np.pi, np.pi, TURNS, endpoint=False)
        away = np.stack([np.sin(rays), np.cos(rays)], 1)
        outline = np.full((len(levels), TURNS), np.nan)
        for i, y in enumerate(levels):
            near = on & (np.abs(p[:, 1] - y) < STEP * 1.2)
            if near.sum() < 8:
                continue
            flat = p[near][:, [0, 2]] - middle
            support = (flat @ away.T).max(0)
            # the outline along a ray is the nearest tangent line it meets
            facing = away @ away.T
            outline[i] = np.where(facing > 0.05, support[None, :] / np.maximum(facing, 0.05), np.inf).min(1)
        for i in range(len(levels)):
            if np.isnan(outline[i]).any():
                good = [j for j in range(len(levels)) if not np.isnan(outline[j]).any()]
                outline[i] = outline[min(good, key=lambda j: abs(j - i))]
        # and it hangs from the widest place above
        for i in range(len(levels) - 2, -1, -1):
            outline[i] = np.maximum(outline[i], outline[i + 1] * 0.985)
        flat = p[:, [0, 2]] - middle
        far = np.linalg.norm(flat, axis=1)
        turn = (np.arctan2(flat[:, 0], flat[:, 1]) + np.pi) / (2 * np.pi) * TURNS
        a = np.floor(turn).astype(int) % TURNS
        k = turn - np.floor(turn)
        l = np.clip((p[:, 1] - levels[0]) / STEP, 0, len(levels) - 1.001)
        i = l.astype(int)
        m = l - i
        at_ = lambda ii: outline[ii, a] * (1 - k) + outline[ii, (a + 1) % TURNS] * k
        want = at_(i) * (1 - m) + at_(np.minimum(i + 1, len(levels) - 1)) * m
        grow = 1 + hang * np.where(on, np.maximum(0, want / np.maximum(far, 1e-4) - 1), 0)
        q = p.copy()
        q[:, [0, 2]] = middle + flat * grow[:, None]
        return q

    def cloth(p, w, t, out, part, folds=0.0, trims=(), hang=None):
        n = normals(p, t)
        p = p + n * out[:, None]
        if hang is not None:
            p = drape(p, *hang(p, w))
        p = smooth(p, t, 4, 0.45)
        if folds:
            a = np.arctan2(p[:, 0], p[:, 2])
            drop = np.clip((at['chest'][1] - p[:, 1]) / 0.4, 0, 1)
            p = p + n * (folds * drop * (np.sin(a * 9 + p[:, 1] * 14) + 0.6 * np.sin(a * 17 - p[:, 1] * 9)))[:, None]
        for f in trims:
            p, w, t = clip(p, w, t, f(p, w))
        parts.append((p, w, t, np.full(len(p), part)))
        return p

    def torso_only(p, w):
        return arms(w) < 0.35

    sleeve_at = 0.12 if female_kit else 0.62
    hem = hip_y + (0.05 if female_kit else -0.01)
    neck = lambda p: p[:, 1] - (neck_y + 0.012) - 0.55 * np.minimum(0, at['neck'][2] + 0.02 - p[:, 2])
    shirt_hem = lambda p, w: np.where(torso_only(p, w), hem - p[:, 1], -1.0)
    p, w, t = clip(hp, hw, ht, sleeve(hp, hw, sleeve_at + 0.12))
    p, w, t = clip(p, w, t, shirt_hem(p, w) - 0.05)
    p, w, t = clip(p, w, t, neck(p) - 0.03)
    low = np.clip((at['chest'][1] - p[:, 1]) / (at['chest'][1] - hem), 0, 1)
    cuff = np.clip(sleeve(p, w, 0) / max(sleeve_at, 0.01), 0, 1)
    trims = (lambda p, w: sleeve(p, w, sleeve_at), shirt_hem, lambda p, w: neck(p))
    cloth(p, w, t, (0.007 + 0.03 * low**2) if female_kit else (0.011 + 0.03 * low + 0.013 * cuff), SHIRT, 0.0012 if female_kit else 0.0034, trims,
          lambda p, w: (torso_only(p, w) & (p[:, 1] < at['chest'][1] + 0.05), (0.75 if female_kit else 0.92) * np.clip((at['chest'][1] + 0.05 - p[:, 1]) / 0.12, 0, 1)))

    leg_t = 0.38 if female_kit else 0.8
    cut_y = hip_y + (knee_y - hip_y) * leg_t
    waist = at['spine'][1] + 0.05
    if not female_kit:
        p, w, t = clip(hp, hw, ht, np.where(torso_only(hp, hw), cut_y - 0.05 - hp[:, 1], 1.0))
        p, w, t = clip(p, w, t, p[:, 1] - waist)
        low = np.clip((hip_y + 0.05 - p[:, 1]) / (hip_y - cut_y), 0, 1)
        cloth(p, w, t, 0.009 + 0.026 * low, SHORTS, 0, (lambda p, w: cut_y - p[:, 1],),
              lambda p, w: (torso_only(p, w) & (p[:, 1] > hip_y - 0.1), 0.85 * np.clip((p[:, 1] - hip_y + 0.1) / 0.08, 0, 1)))
    else:
        p, w, t = compact(v, W, tris(groups['helper-skirt']))
        p, w, t = split(p, w, t)
        p, w, t = clip(p, w, t, cut_y - p[:, 1])
        p, w, t = clip(p, w, t, p[:, 1] - waist)
        # hang from the hips, following each leg a little
        hang = np.clip((hip_y + 0.06 - p[:, 1]) / 0.2, 0, 1)
        side = np.clip(0.5 + p[:, 0] / 0.16, 0, 1)
        w = np.zeros_like(w)
        w[:, INDEX['hips']] = 1 - 0.62 * hang
        w[:, INDEX['thighL']] = 0.62 * hang * side
        w[:, INDEX['thighR']] = 0.62 * hang * (1 - side)
        c = np.array([0, 0, at['hips'][2]])
        a = np.arctan2(p[:, 0], p[:, 2] - c[2])
        out = p - c
        out[:, 1] = 0
        r = np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)
        p = p + out / r * ((0.004 + 0.036 * hang + 0.011 * hang * np.sin(a * 16))[:, None])
        parts.append((p, w, t, np.full(len(p), SHORTS)))
        # shorts underneath
        q, u, s = clip(hp, hw, ht, np.where(torso_only(hp, hw), hip_y + (knee_y - hip_y) * 0.3 - hp[:, 1], 1.0))
        q, u, s = clip(q, u, s, q[:, 1] - waist)
        cloth(q, u, s, np.full(len(q), 0.004), SHORTS)

    sock_top = ankle_y + (knee_y - ankle_y) * (0.2 if female_kit else 0.34)
    p, w, t = clip(hp, hw, ht, np.where(torso_only(hp, hw), hp[:, 1] - sock_top, 1.0))
    parts.append((p + normals(p, t) * 0.004, w, t, np.full(len(p), SOCK)))

    # Shoes: the foot, rounded off, on a flat sole.
    shoe_top = ankle_y - 0.004
    p, w, t = clip(hp, hw, ht, np.where(torso_only(hp, hw), hp[:, 1] - shoe_top, 1.0))
    p = p + normals(p, t) * 0.011
    p = smooth(p, t, 5, 0.5, keep=p[:, 1] > shoe_top - 0.008)
    p = p + normals(p, t) * 0.005
    for sign in (1, -1):
        m = p[:, 0] * sign > 0
        q = p[m]
        z0, z1 = q[:, 2].min(), q[:, 2].max()
        q[:, 2] = z0 + (q[:, 2] - z0) * 1.05
        p[m] = q
    lift = 0.016
    p[:, 1] = np.where(p[:, 1] < 0.03, -0.008 + np.clip(p[:, 1] + 0.012, 0, 1) * 0.6, p[:, 1])
    part = np.where(p[:, 1] < lift, SOLE, SHOE)
    part = np.where((part == SHOE) & (p[:, 2] < at['footL'][2] - 0.012), TRIM, part)
    parts.append((p, w, t, part))

    # ---------- skin that shows ----------
    p, w, t = compact(v, W, body)
    trunk = torso_only(p, w)
    covered = trunk & (p[:, 1] < neck_y - (0.13 if female_kit else 0.09)) & (p[:, 1] > cut_y + 0.05)
    feet = trunk & (p[:, 1] < sock_top - 0.02)
    hidden = covered | feet
    if not female_kit:
        s = sleeve(p, w, sleeve_at - 0.2)
        hidden |= (s < 0) & (s > -1)
    t = t[~hidden[t].all(1)]
    p, w, t = compact(p, w, t)
    parts.append((p, w, t, np.full(len(p), SKIN)))

    for s in 'lr':
        p, w, t = compact(v, W, tris(groups[f'helper-{s}-eye']))
        w = np.zeros_like(w)
        w[:, INDEX['head']] = 1
        front = p[:, 2].max()
        c = p[p[:, 2] > front - 0.0015].mean(0)
        d = np.hypot(p[:, 0] - c[0], p[:, 1] - c[1])
        parts.append((p, w, t, np.where((d < 0.0062) & (p[:, 2] > front - 0.006), EYE, SOCK)))

    # ---------- hair: the scalp, raised, with a hairline ----------
    p, w, t = compact(v, W, body)
    head = at['head']
    crown = p[:, 1].max()
    size = crown - head[1]
    skull = np.array([0, head[1] + size * 0.52, head[2] + 0.012])
    # above a line that is high at the brow and low at the nape
    def hairline(p, w):
        zz = (p[:, 2] - skull[2]) / 0.1
        line = head[1] + size * np.interp(zz, [-1.0, -0.45, -0.1, 0.1, 0.3, 0.45, 0.7, 1.0], [0.06, 0.16, 0.42, 0.5, 0.36, 0.62, 0.8, 0.83])
        return np.where(w[:, INDEX['head']] + w[:, INDEX['neck']] > 0.5, line - p[:, 1], 1.0)

    near = p[t].mean(1)[:, 1] > head[1] - 0.02
    p, w, t = compact(p, w, t[near])
    p, w, t = split(p, w, t)
    p, w, t, f = clip(p, w, t, (f := hairline(p, w)), f)
    n = p - skull
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    rise = np.clip(-f / 0.05, 0, 1)
    p = smooth(p, t, 6, 0.5, keep=(rise < 0.02))
    a = np.arctan2(p[:, 0], p[:, 2] - skull[2])
    up = np.clip((p[:, 1] - skull[1]) / 0.1, 0, 1)
    lock = np.sin(a * 11 + p[:, 1] * 70 + 2 * np.sin(p[:, 2] * 45)) + 0.6 * np.sin(a * 23 - p[:, 1] * 90)
    p = p + n * (rise * (0.007 + (0.006 if female_kit else 0.017) * up + (0.0012 if female_kit else 0.0032) * lock))[:, None] + n * 0.0045
    parts.append((p, w, t, np.full(len(p), HAIR)))
    if hair_len:
        # a tied-back tail
        rings, seg = 9, 10
        P, T = [], []
        base = np.array([0, head[1] + size * 0.72, p[:, 2].min() - 0.004])
        for i in range(rings):
            u = i / (rings - 1)
            c = base + np.array([0, 0.02 + 0.015 * np.sin(u * 3) - hair_len * u ** 1.25, -0.05 * np.sin(min(1, u * 1.6) * np.pi / 2) + 0.015 * u])
            r = 0.027 * np.sin(np.pi * min(1, 0.22 + u * 0.78)) ** 0.7 + 0.002
            for j in range(seg):
                b = 2 * np.pi * j / seg
                P.append(c + np.array([np.cos(b) * r, 0.35 * np.sin(b) * r, np.sin(b) * r]))
        for i in range(rings - 1):
            for j in range(seg):
                x, y = i * seg + j, i * seg + (j + 1) % seg
                T += [(x, y, x + seg), (y, y + seg, x + seg)]
        w = np.zeros((len(P), len(BONES)))
        w[:, INDEX['head']] = 1
        parts.append((np.array(P), w, np.array(T), np.full(len(P), HAIR)))

    # ---------- pack ----------
    P = np.concatenate([q[0] for q in parts])
    WW = np.concatenate([q[1] for q in parts])
    PART = np.concatenate([q[3] for q in parts]).astype(np.uint8)
    T, N, o = [], [], 0
    for p, w, t, _ in parts:
        T.append(t + o)
        N.append(normals(p, t))
        o += len(p)
    T, N = np.concatenate(T).astype(np.uint16), np.concatenate(N)
    order = np.argsort(-WW, axis=1)[:, :4]
    ww = np.take_along_axis(WW, order, 1)
    ww /= ww.sum(1, keepdims=True)
    q = np.floor(ww * 255 + 0.5).astype(int)
    q[:, 0] += 255 - q.sum(1)
    scale = np.abs(P).max() / 32767
    arrays = {
        'index': (T.ravel(), 'Uint16', 1),
        'position': (np.round(P / scale).astype(np.int16), 'Int16', 3),
        'normal': (np.round(N * 127).astype(np.int8), 'Int8', 3),
        'part': (PART, 'Uint8', 1),
        'joints': (order.astype(np.uint8), 'Uint8', 4),
        'weights': (q.astype(np.uint8), 'Uint8', 4),
    }
    head_json = {'scale': scale, 'count': len(P), 'bones': [{'name': b[0], 'parent': INDEX.get(b[1], -1), 'at': [round(float(x), 5) for x in J[i]]} for i, b in enumerate(BONES)], 'arrays': {}}
    blob = b''
    for key, (a, kind, size_) in arrays.items():
        blob += b'\0' * (-len(blob) % 4)
        head_json['arrays'][key] = {'type': kind, 'size': size_, 'offset': len(blob), 'length': int(a.size)}
        blob += a.tobytes()
    h = json.dumps(head_json, separators=(',', ':')).encode()
    h += b' ' * (-len(h) % 4)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f'{name}.bin').write_bytes(gzip.compress(struct.pack('<I', len(h)) + h + blob, 9, mtime=0))
    print(name, len(P), 'verts', len(T), 'tris', len(h) + len(blob), 'bytes')


def mix(sex, muscle, weight):
    """Everyone is an even blend of the three base faces."""
    out = [(f'{e}-{sex}-young.target', 1 / 3) for e in ('african', 'asian', 'caucasian')]
    for m, a in muscle.items():
        for w, b in weight.items():
            out.append((f'universal-{sex}-young-{m}muscle-{w}weight.target', a * b))
            out.append((f'proportions/{sex}-young-{m}muscle-{w}weight-idealproportions.target', 0.6 * a * b))
    return [(f, k) for f, k in out if k]


build('man', 'male', mix('male', {'average': 0.45, 'max': 0.55}, {'average': 1}), 1.85, False, 0)
build('woman', 'female', mix('female', {'average': 0.6, 'max': 0.4}, {'average': 0.75, 'min': 0.25}), 1.75, True, 0.24)
build('stout', 'male', mix('male', {'average': 0.8, 'max': 0.2}, {'average': 0.3, 'max': 0.7}), 1.74, False, 0)
