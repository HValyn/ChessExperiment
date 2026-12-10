# pipeline/

Python data scripts. Large/downloaded files go in `pipeline/data/` (git-ignored).

## Environment (Miniconda)
```bash
conda create -n chess python=3.12 numpy
conda activate chess
```

## Scripts
| Script | What it does |
|---|---|
| `maia_export.py` | Downloads Maia-1 weights (Leela Chess Zero `.pb.gz`) and converts them to the small fp16 `.bin` format the app runs (`app/public/maia/`), plus the lc0 policy map (`app/src/maia-policy.json`) and a test vector (`app/test/maia-vector.json`). Needs only numpy. `python pipeline/maia_export.py` (defaults 1100 1500 1900) or pass ratings, e.g. `python pipeline/maia_export.py 1100 1300 1500`. To ship another rating, also add a bot for it in `app/src/bots.ts`. |

Planned (Phase 3): mine your games + a Lichess database slice with Stockfish to rank the traps and
gambits that actually score at your rating level.
