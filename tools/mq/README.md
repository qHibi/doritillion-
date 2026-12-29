# mq-tools: listener numbers for music questions

Python 3.9+, standard library only (`duckdb` is needed only for the optional dump backfill).
Set a contact in the User-Agent first (MusicBrainz asks for it): `export MQ_USER_AGENT="doritillion/1.0 (you@example.com)"`

## Workflow for "Name an all-female Japanese band (100K+ monthly / 10M total)"

```bash
# 1. candidate MBIDs from MusicBrainz (Lucene syntax; up to --limit results, 1 request/second)
python3 mq.py find 'type:group AND country:JP AND (tag:rock OR tag:j-rock OR tag:pop)' --limit 500

# 2. keep all-female lineups (looks up each current member's gender; cached, so reruns are cheap)
python3 mq.py members --only-female

# 3. record ListenBrainz counts. Run this every two weeks (cron/Task Scheduler): the slope needs history
python3 mq.py snapshot

# 4. calibrate once against artists whose real numbers you know (see below), then estimate
python3 mq.py calibrate calibration.csv
python3 mq.py estimate --min-monthly 100000 --min-total 10000000 --csv result.csv
```

Cron: `0 6 1,15 * * cd /path/mq-tools && python3 mq.py snapshot`

## Quick mode (one run, no waiting)

```bash
python3 mq.py find '...' && python3 mq.py members --only-female
python3 mq.py quick                       # fetches today's counts, no history needed
python3 mq.py calibrate calibration.csv   # once, with 3+ artists whose real numbers you know
python3 mq.py quick --no-fetch --min-monthly 100000 --min-total 10000000
```

`quick` estimates monthly listeners as `LB unique listeners / months the band has existed` (MusicBrainz begin date to end date or today,
at least 12 months), times a calibration factor. This is risky on purpose:
- Bands that formed long ago but got popular recently are underrated, and hiatus years count as active months.
- Bands with no begin date (or ended with no end date) in MusicBrainz are skipped.
- Listeners are skewed toward recent years, so old bands look weaker than they are, and anything near the threshold is a coin flip.
Use it to shortlist, then check Spotify for the candidates you actually put in a question. `snapshot` + `estimate` below is the more accurate route when you can wait.

## How the estimates work (and where they are weak)

- ListenBrainz `POST /1/popularity/artist` returns `total_listen_count` and `total_user_count` (unique listeners, all time) per artist MBID.
  `snapshot` stores both with the date.
- The slope of `total_user_count` over the last 8 snapshots (least squares) x 30.4 days = new listeners per month (`new/mo`).
- ListenBrainz is a small sample of all listeners, so both numbers are scaled by factors you fit with `calibrate`:
  `k_monthly` = median of (known monthly listeners / `new/mo`), `k_total` = median of (known total plays / LB listens).
  `calibration.csv` has the columns `mbid,monthly_listeners,total_plays` (the last is optional). Use at least 3, ideally 10+ artists,
  spread from small to big, taken from Spotify or the numbers you trust. The command prints how far apart the individual ratios are.
- Confidence: `none` (fewer than 2 snapshots), `low` (under 4 snapshots or under 6 weeks), `ok`.

Caveats you should keep in mind when writing the question:
1. New listeners per month is not monthly active listeners. It is a growth signal, so a huge old band with no growth looks small.
   Calibrate with artists of a similar kind, and treat anything within about 2x of the threshold as undecided: check Spotify by hand.
2. ListenBrainz skews toward Western, tech-savvy users, so Japanese artists are under-sampled and the scale factor is noisy.
3. The slope needs time: after the first snapshot there is no estimate. Backfill below can shorten the wait.
4. The API page gives no batch-size limit. `snapshot` sends 100 and splits a batch automatically if it is rejected. Artists ListenBrainz has no data for are skipped.
5. "All-female" comes from the gender field of current members in MusicBrainz. The status `unknown gender for some` means check those members by hand.

## Optional backfill from the dumps

The dumps are made on the 1st and 15th. The Spark dump (`listenbrainz-listens-dump-spark`) is Parquet. Its column names are not
documented on the docs page, so the importer prints the columns and lets you name them:

```bash
pip install duckdb
python3 mq.py import-dump --day 2026-12-15 dump/*.parquet                      # defaults: user_id, artist_credit_mbids
python3 mq.py import-dump --day 2026-12-15 dump/*.parquet --user-col X --artist-col Y
```

It counts unique users and listens per artist over only the files you pass in (a full dump is hundreds of GB). Using the same files
for every date keeps the slope consistent. Do not mix those backfilled rows with API snapshots for the same artist: the two count differently.
I could not check the Parquet schema, so test this command on one small file first.

## Tests

`python3 -I tests/test_mq.py`: covers slope math, confidence, calibration, batch splitting and the all-female filter. The network calls
(MusicBrainz, ListenBrainz) were not run from my sandbox, so try `find` on a handful of results first.
