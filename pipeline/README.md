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
| `gambit_stats.py` | Counts how the gambits in `app/src/gambits.json` score in Lichess games in your rating band and writes `app/public/gambit-stats.json` (shown on the gambit cards). No packages needed; pipe a database file through `zstdcat`. Example (stops after 3 million games, a few minutes):<br>`curl -s https://database.lichess.org/standard/lichess_db_standard_rated_2025-10.pgn.zst \| zstdcat \| python3 pipeline/gambit_stats.py - --band 600 1100 --max-games 3000000 --source "lichess 2025-10"`<br>then `npm run build` in `app/`. |
