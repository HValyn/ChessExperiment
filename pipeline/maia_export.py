"""Convert Maia-1 chess models (Leela Chess Zero .pb.gz weights) into the small binary format
the app runs in plain TypeScript (app/src/maia.ts). No onnxruntime needed.

Usage (Miniconda or any Python 3.10+ with numpy):
    python pipeline/maia_export.py                 # default models: 1100 1500 1900
    python pipeline/maia_export.py 1100 1300 1500  # pick ratings (1100..1900)

Downloads (cached in pipeline/data/, git-ignored):
  - Maia weights from github.com/CSSLab/maia-chess (GPL-3.0)
  - lc0's policy map + move list from github.com/LeelaChessZero/lc0 (GPL-3.0)
Writes:
  - app/public/maia/maia-<rating>.bin   header + fp16 weights (batch norm folded in)
  - app/src/maia-policy.json            [[convOutputIndex, "uci move"], ...] (1858 entries)
  - app/test/maia-vector.json           random input -> expected policy logits (for Vitest)

Network (Maia-1 = lc0 "SE" net): 112x8x8 input -> conv3x3(64)+BN+ReLU -> 6 residual blocks
(conv3x3+BN+ReLU, conv3x3+BN, squeeze-excitation 64->8->128, +skip, ReLU) -> policy head
conv3x3(64)+BN+ReLU -> conv3x3(80)+bias -> 73x64 entries mapped to 1858 moves. Value head unused.
"""
import gzip
import json
import re
import struct
import sys
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "pipeline" / "data"
MAIA_URL = "https://raw.githubusercontent.com/CSSLab/maia-chess/master/maia_weights/maia-{}.pb.gz"
LC0 = "https://raw.githubusercontent.com/LeelaChessZero/lc0/master/src/neural/"
EPS = 1e-5  # lc0's batch-norm epsilon


def download(url: str, dest: Path) -> Path:
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        print("downloading", url)
        with urllib.request.urlopen(url) as r:
            dest.write_bytes(r.read())
    return dest


# ---------- minimal protobuf wire-format reader ----------

def read_varint(buf: bytes, i: int):
    shift = result = 0
    while True:
        b = buf[i]
        i += 1
        result |= (b & 0x7F) << shift
        if b < 0x80:
            return result, i
        shift += 7


def parse(buf: bytes) -> dict:
    """Return {field_number: [values]}; length-delimited fields stay as bytes."""
    out, i = {}, 0
    while i < len(buf):
        key, i = read_varint(buf, i)
        field, wire = key >> 3, key & 7
        if wire == 0:
            val, i = read_varint(buf, i)
        elif wire == 1:
            val, i = buf[i:i + 8], i + 8
        elif wire == 2:
            n, i = read_varint(buf, i)
            val, i = buf[i:i + n], i + n
        elif wire == 5:
            val, i = struct.unpack("<f", buf[i:i + 4])[0], i + 4
        else:
            raise ValueError(f"unsupported wire type {wire}")
        out.setdefault(field, []).append(val)
    return out


def layer(raw: bytes) -> np.ndarray:
    """Weights.Layer: min_val=1, max_val=2, params=3 (LINEAR16 uint16 values)."""
    f = parse(raw)
    enc = f.get(4, [0])[0]
    if enc not in (0, 1):
        raise ValueError(f"only LINEAR16 layers supported, got encoding {enc}")
    lo, hi = f[1][0], f[2][0]
    u = np.frombuffer(f[3][0], dtype="<u2").astype(np.float64) / 65535.0
    return (lo * (1 - u) + hi * u).astype(np.float32)


def conv_block(raw: bytes) -> dict:
    """ConvBlock: weights=1 biases=2 bn_means=3 bn_stddivs(=variance)=4 bn_gammas=5 bn_betas=6."""
    f = parse(raw)
    names = {1: "w", 2: "b", 3: "mean", 4: "var", 5: "gamma", 6: "beta"}
    return {names[k]: layer(v[0]) for k, v in f.items() if k in names}


def fold(cb: dict):
    """Fold batch norm into conv weights/bias exactly like lc0's network_legacy.cc."""
    w = cb["w"].copy()
    out = (cb["b"] if "b" in cb else cb["mean"]).shape[0]
    b = cb.get("b", np.zeros(out, np.float32)).copy()
    if "mean" in cb:
        gamma = cb.get("gamma", np.ones(out, np.float32)) / np.sqrt(cb["var"] + EPS)
        beta = cb.get("beta", np.zeros(out, np.float32))
        w = (w.reshape(out, -1) * gamma[:, None]).reshape(-1)
        b = gamma * (b - cb["mean"]) + beta
    return w.astype(np.float32), b.astype(np.float32)


def load_net(path: Path) -> dict:
    net = parse(gzip.open(path).read())
    fmt = parse(parse(net[4][0])[2][0])  # Format.network_format
    if fmt.get(1, [0])[0] != 1 or fmt.get(3, [0])[0] not in (2, 4) or fmt.get(4, [0])[0] != 2:
        raise ValueError(f"not a classical-input SE net with conv policy: {fmt}")
    w = parse(net[10][0])  # Net.weights
    blocks = []
    for r in w[2]:  # Weights.residual
        rf = parse(r)
        se = parse(rf[3][0])
        blocks.append({"c1": conv_block(rf[1][0]), "c2": conv_block(rf[2][0]),
                       "w1": layer(se[1][0]), "b1": layer(se[2][0]),
                       "w2": layer(se[3][0]), "b2": layer(se[4][0])})
    return {"input": conv_block(w[1][0]), "blocks": blocks,
            "policy1": conv_block(w[11][0]), "policy": conv_block(w[3][0])}


# ---------- reference forward pass (unfolded BN, float32) used to make the test vector ----------

def conv3x3(x, w, cout):
    cin = x.shape[0]
    w = w.reshape(cout, cin, 3, 3)
    p = np.pad(x, ((0, 0), (1, 1), (1, 1)))
    out = np.zeros((cout, 8, 8), np.float32)
    for dy in range(3):
        for dx in range(3):
            out += np.einsum("oi,ihw->ohw", w[:, :, dy, dx], p[:, dy:dy + 8, dx:dx + 8])
    return out


def bn(x, cb):
    y = x + cb.get("b", 0)[:, None, None] if "b" in cb else x
    g = cb.get("gamma", np.ones(x.shape[0], np.float32))
    return (y - cb["mean"][:, None, None]) / np.sqrt(cb["var"][:, None, None] + EPS) * g[:, None, None] \
        + cb.get("beta", 0)[:, None, None]


def reference_policy(net, planes):
    relu = lambda t: np.maximum(t, 0)
    x = relu(bn(conv3x3(planes, net["input"]["w"], 64), net["input"]))
    for blk in net["blocks"]:
        y = relu(bn(conv3x3(x, blk["c1"]["w"], 64), blk["c1"]))
        y = bn(conv3x3(y, blk["c2"]["w"], 64), blk["c2"])
        s = relu(blk["w1"].reshape(-1, 64) @ y.mean(axis=(1, 2)) + blk["b1"])
        s = blk["w2"].reshape(128, -1) @ s + blk["b2"]
        gate = 1 / (1 + np.exp(-s[:64]))
        x = relu(gate[:, None, None] * y + s[64:, None, None] + x)
    y = relu(bn(conv3x3(x, net["policy1"]["w"], 64), net["policy1"]))
    return (conv3x3(y, net["policy"]["w"], 80) + net["policy"]["b"][:, None, None]).reshape(-1)


# ---------- export ----------

def export_bin(net, dest: Path, rating: int):
    parts = [*fold(net["input"])]
    for blk in net["blocks"]:
        parts += [*fold(blk["c1"]), *fold(blk["c2"]), blk["w1"], blk["b1"], blk["w2"], blk["b2"]]
    parts += [*fold(net["policy1"]), *fold(net["policy"])]
    data = np.concatenate(parts).astype("<f2")
    header = json.dumps({"format": "maia1-se-fp16", "rating": rating, "filters": 64,
                         "blocks": len(net["blocks"]), "se": 8, "floats": int(data.size)}).encode()
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(struct.pack("<I", len(header)) + header + data.tobytes())
    print(f"wrote {dest.relative_to(ROOT)} ({dest.stat().st_size / 1e6:.2f} MB)")


def export_policy_map():
    pm = download(LC0 + "tables/policy_map.h", DATA / "lc0_policy_map.h").read_text()
    enc = download(LC0 + "encoder.cc", DATA / "lc0_encoder.cc").read_text()
    conv_map = [int(v) for v in re.findall(r"-?\d+", pm.split("kConvPolicyMap[] = {")[1].split("};")[0])]
    moves = re.findall(r'"([a-h][1-8][a-h][1-8][qrb]?)"', enc.split("kMoveStrs")[1].split("};")[0])
    assert len(conv_map) == 73 * 64 and len(moves) == 1858, (len(conv_map), len(moves))
    pairs = sorted(([i, moves[j]] for i, j in enumerate(conv_map) if j >= 0), key=lambda p: p[1])
    assert len(pairs) == 1858
    dest = ROOT / "app" / "src" / "maia-policy.json"
    dest.write_text(json.dumps(pairs, separators=(",", ":")))
    print(f"wrote {dest.relative_to(ROOT)}")


def main():
    ratings = [int(a) for a in sys.argv[1:]] or [1100, 1500, 1900]
    export_policy_map()
    for r in ratings:
        net = load_net(download(MAIA_URL.format(r), DATA / f"maia-{r}.pb.gz"))
        export_bin(net, ROOT / "app" / "public" / "maia" / f"maia-{r}.bin", r)
        if r == ratings[0]:
            rng = np.random.default_rng(42)
            planes = (rng.random((112, 8, 8)) < 0.15).astype(np.float32)
            planes[109] = 7.0  # rule-50 plane carries a raw count
            planes[111] = 1.0
            logits = reference_policy(net, planes)
            vec = {"rating": r, "planes": planes.reshape(-1).tolist(),
                   "logits": [round(float(v), 4) for v in logits]}
            dest = ROOT / "app" / "test" / "maia-vector.json"
            dest.write_text(json.dumps(vec, separators=(",", ":")))
            print(f"wrote {dest.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
