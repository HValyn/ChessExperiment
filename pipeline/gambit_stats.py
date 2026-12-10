#!/usr/bin/env python3
"""How do the gambits in app/src/gambits.json score at YOUR level?

Streams a Lichess monthly game database (https://database.lichess.org, CC0), keeps rated games
where both players are in a rating band and the speed matches, and counts how often each gambit
line was played and how the gambit side scored. Writes app/public/gambit-stats.json, which the
app shows on each gambit card (Train -> Gambits). Rebuild the app afterwards (npm run build).

No third-party packages needed. The database files are .pgn.zst: decompress on the fly with
zstdcat (sudo apt install zstd). You do not need the whole month; a few million games is plenty:

  curl -s https://database.lichess.org/standard/lichess_db_standard_rated_2025-10.pgn.zst \
    | zstdcat | python3 pipeline/gambit_stats.py - --band 600 1100 --max-games 3000000

Or with a file you downloaded:  zstdcat file.pgn.zst | python3 pipeline/gambit_stats.py -
(stopping early is fine: curl just gets a "broken pipe").
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GAMBITS = ROOT / "app" / "src" / "gambits.json"
OUT = ROOT / "app" / "public" / "gambit-stats.json"

HEADER = re.compile(r'^\[(\w+) "(.*)"\]\s*$')
MOVE_NUM = re.compile(r"^\d+\.(\.\.)?")


def san_tokens(movetext: str, limit: int) -> list[str]:
    """First `limit` SAN moves of a movetext (comments, numbers, NAGs and results removed)."""
    movetext = re.sub(r"\{[^}]*\}", " ", movetext)
    movetext = re.sub(r"\([^()]*\)", " ", movetext)  # Lichess exports have no nested variations
    out = []
    for tok in movetext.split():
        tok = MOVE_NUM.sub("", tok).rstrip("!?")
        if not tok or tok.startswith("$") or tok in ("1-0", "0-1", "1/2-1/2", "*"):
            continue
        out.append(tok)
        if len(out) >= limit:
            break
    return out


def games(stream):
    """Yield (headers, movetext) for each game in a PGN stream."""
    headers, moves = {}, []
    for line in stream:
        m = HEADER.match(line)
        if m:
            if moves:
                yield headers, " ".join(moves)
                headers, moves = {}, []
            headers[m.group(1)] = m.group(2)
        elif line.strip():
            moves.append(line.strip())
    if moves:
        yield headers, " ".join(moves)


def speed_of(event: str) -> str:
    e = event.lower()
    for s in ("bullet", "blitz", "rapid", "classical", "correspondence"):
        if s in e:
            return s
    return "other"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pgn", help="PGN file, or - for standard input")
    ap.add_argument("--band", nargs=2, type=int, default=[600, 1100], metavar=("MIN", "MAX"), help="rating band for BOTH players (default 600 1100)")
    ap.add_argument("--speeds", default="blitz,rapid", help="comma-separated Lichess speeds (default blitz,rapid)")
    ap.add_argument("--max-games", type=int, default=0, help="stop after reading this many games (0 = all)")
    ap.add_argument("--source", default="", help='description stored in the output, e.g. "lichess 2025-10"')
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()

    gambits = json.loads(GAMBITS.read_text())
    lines = [(g["id"], g["moves"].split(), g["side"]) for g in gambits]
    depth = max(len(l) for _, l, _ in lines)
    speeds = set(args.speeds.split(","))
    lo, hi = args.band
    stats = {g["id"]: {"games": 0, "wins": 0, "draws": 0, "losses": 0} for g in gambits}

    stream = sys.stdin if args.pgn == "-" else open(args.pgn, encoding="utf-8", errors="replace")
    read = kept = 0
    try:
        for headers, movetext in games(stream):
            read += 1
            if args.max_games and read > args.max_games:
                break
            if read % 200000 == 0:
                print(f"  {read:,} games read, {kept:,} in band", file=sys.stderr)
            if speed_of(headers.get("Event", "")) not in speeds:
                continue
            try:
                we, be = int(headers.get("WhiteElo", "0")), int(headers.get("BlackElo", "0"))
            except ValueError:
                continue
            if not (lo <= we <= hi and lo <= be <= hi):
                continue
            result = headers.get("Result", "*")
            if result == "*":
                continue
            kept += 1
            sans = san_tokens(movetext, depth)
            for gid, line, side in lines:
                if sans[: len(line)] != line:
                    continue
                s = stats[gid]
                s["games"] += 1
                if result == "1/2-1/2":
                    s["draws"] += 1
                elif (result == "1-0") == (side == "white"):
                    s["wins"] += 1
                else:
                    s["losses"] += 1
    except BrokenPipeError:
        pass

    out = {
        "source": args.source or f"Lichess games ({min(read, args.max_games or read):,} read)",
        "band": [lo, hi],
        "speeds": sorted(speeds),
        "games": kept,
        "gambits": stats,
    }
    Path(args.out).write_text(json.dumps(out, indent=1) + "\n")
    print(f"{kept:,} games in band out of {read:,}. Wrote {args.out}", file=sys.stderr)
    for gid, s in sorted(stats.items(), key=lambda kv: -kv[1]["games"]):
        if s["games"]:
            pct = 100 * (s["wins"] + s["draws"] / 2) / s["games"]
            print(f"  {gid:18} {s['games']:7,} games  gambit side scores {pct:5.1f}%", file=sys.stderr)


if __name__ == "__main__":
    main()
