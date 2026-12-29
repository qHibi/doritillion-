#!/usr/bin/env python3
"""mq - question helper: MusicBrainz MBIDs + ListenBrainz popularity -> estimated listeners.

  mq.py find     "type:group AND country:JP AND tag:rock"   find artists (MBIDs) in MusicBrainz
  mq.py members  [--only-female]                            look up band members and their gender
  mq.py snapshot                                            record ListenBrainz listen/listener counts (run biweekly)
  mq.py import-dump DUMP.parquet ...                        backfill snapshots from a ListenBrainz Spark dump (needs duckdb)
  mq.py calibrate calibration.csv                           fit the scale factors against artists whose real numbers you know
  mq.py quick    [--min-monthly N --min-total N]            ONE-RUN shortcut: listeners / months the band has existed (risky, no history needed)
  mq.py estimate [--min-monthly 100000] [--min-total 10000000] [--csv out.csv]
Everything lives in one SQLite file (mq.sqlite, change with --db). Standard library only.
"""
import argparse, csv, datetime as dt, json, math, os, sqlite3, statistics, sys, time, urllib.error, urllib.parse, urllib.request

UA = os.environ.get("MQ_USER_AGENT", "doritillion-question-tools/1.0 ( set MQ_USER_AGENT to your contact email )")
MB = "https://musicbrainz.org/ws/2"
LB = "https://api.listenbrainz.org/1"
QUICK_MIN_MONTHS = 12   # very young bands would otherwise get absurdly high per-month numbers
LB_BATCH = 100          # the docs give no number ("MAX_ITEMS_PER_GET"); a failing batch is split in half automatically
_last_mb = 0.0

SCHEMA = """
create table if not exists artist(mbid text primary key, name text, country text, type text, begin text, ended int, tags text);
create table if not exists member(group_mbid text, member_mbid text, name text, gender text, primary key(group_mbid, member_mbid));
create table if not exists person(mbid text primary key, gender text);
create table if not exists snap(day text, mbid text, listens integer, listeners integer, primary key(day, mbid));
create table if not exists lifespan(mbid text primary key, end text);
create table if not exists calib(key text primary key, value real, n integer);
"""

def connect(path):
    db = sqlite3.connect(path)
    db.executescript(SCHEMA)
    return db

# ---------------------------------------------------------------- http
def get_json(url, data=None, wait=0.0, tries=4):
    global _last_mb
    for attempt in range(tries):
        if wait:
            pause = wait - (time.time() - _last_mb)
            if pause > 0: time.sleep(pause)
            _last_mb = time.time()
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json", **({"Content-Type": "application/json"} if data else {})},
                                     data=json.dumps(data).encode() if data is not None else None)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (429, 503) and attempt < tries - 1:
                time.sleep(int(e.headers.get("Retry-After", 5)) + attempt * 3); continue
            raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == tries - 1: raise
            time.sleep(2 + attempt * 2)

def mb(path, **params):
    return get_json(f"{MB}/{path}?" + urllib.parse.urlencode({"fmt": "json", **params}), wait=1.05)   # MusicBrainz asks for max 1 request/second

# ---------------------------------------------------------------- find
def cmd_find(a, db):
    got = 0
    while got < a.limit:
        page = mb("artist", query=a.query, limit=min(100, a.limit - got), offset=got)
        items = page.get("artists", [])
        if not items: break
        for x in items:
            db.execute("insert or replace into artist values(?,?,?,?,?,?,?)", (x["id"], x.get("name"), x.get("country"), x.get("type"),
                       (x.get("life-span") or {}).get("begin"), int(bool((x.get("life-span") or {}).get("ended"))),
                       ",".join(t["name"] for t in x.get("tags", []))))
            db.execute("insert or replace into lifespan values(?,?)", (x["id"], (x.get("life-span") or {}).get("end")))
            print(f'{x["id"]}\t{x.get("name")}\t{x.get("country", "")}\t{x.get("type", "")}\t{(x.get("life-span") or {}).get("begin", "")}')
        got += len(items)
        if got >= page.get("count", 0): break
    db.commit()
    print(f"# {got} artists stored (of {page.get('count', got)} matches)", file=sys.stderr)

# ---------------------------------------------------------------- members / gender
def cmd_members(a, db):
    groups = [r for r in db.execute("select mbid, name from artist where type = 'Group' or type is null")]
    kept = 0
    for gid, gname in groups:
        if db.execute("select 1 from member where group_mbid=?", (gid,)).fetchone():
            pass
        else:
            data = mb(f"artist/{gid}", inc="artist-rels")
            for rel in data.get("relations", []):
                if rel.get("type") == "member of band" and rel.get("direction") == "backward" and rel.get("artist"):
                    m = rel["artist"]
                    if rel.get("ended"):         # former members do not decide "all-female", current ones do
                        continue
                    gender = person_gender(db, m["id"])
                    db.execute("insert or replace into member values(?,?,?,?)", (gid, m["id"], m.get("name"), gender))
            db.commit()
        rows = db.execute("select gender from member where group_mbid=?", (gid,)).fetchall()
        genders = [g for (g,) in rows]
        known = [g for g in genders if g]
        status = ("no members listed" if not genders else "all female" if known and len(known) == len(genders) and all(g == "Female" for g in known)
                  else "unknown gender for some" if len(known) < len(genders) and all(g == "Female" for g in known) else "not all female")
        if a.only_female and status != "all female": continue
        kept += 1
        print(f"{gid}\t{gname}\t{status}\t{len(genders)} members")
    print(f"# {kept} bands listed", file=sys.stderr)

def person_gender(db, mbid):
    row = db.execute("select gender from person where mbid=?", (mbid,)).fetchone()
    if row: return row[0]
    gender = mb(f"artist/{mbid}").get("gender")
    db.execute("insert or replace into person values(?,?)", (mbid, gender))
    return gender

# ---------------------------------------------------------------- snapshot (ListenBrainz popularity)
def lb_popularity(mbids):
    try:
        return get_json(f"{LB}/popularity/artist", {"artist_mbids": mbids})
    except urllib.error.HTTPError as e:
        if e.code in (400, 413, 414) and len(mbids) > 1:       # batch too big: split it
            half = len(mbids) // 2
            return lb_popularity(mbids[:half]) + lb_popularity(mbids[half:])
        raise

def cmd_snapshot(a, db):
    mbids = [m for (m,) in db.execute("select mbid from artist")] if not a.mbids else a.mbids
    day = a.day or dt.date.today().isoformat()
    n = 0
    for i in range(0, len(mbids), LB_BATCH):
        chunk = mbids[i:i + LB_BATCH]
        for row in lb_popularity(chunk):
            if row.get("total_user_count") is None: continue         # ListenBrainz has no data for this artist
            db.execute("insert or replace into snap values(?,?,?,?)", (day, row["artist_mbid"], row["total_listen_count"], row["total_user_count"]))
            n += 1
        db.commit()
        time.sleep(.3)
    print(f"# {day}: stored counts for {n} of {len(mbids)} artists")

def cmd_import_dump(a, db):
    """Backfill from the ListenBrainz Spark dump (Parquet). Column names are not documented, so they can be given."""
    try: import duckdb
    except ImportError: sys.exit("pip install duckdb  (needed only for dump backfill)")
    con = duckdb.connect()
    files = ", ".join("'" + f.replace("'", "''") + "'" for f in a.files)
    cols = [r[0] for r in con.execute(f"describe select * from read_parquet([{files}])").fetchall()]
    print("# columns:", ", ".join(cols), file=sys.stderr)
    user, art = a.user_col, a.artist_col
    if user not in cols or art not in cols:
        sys.exit(f"columns {user!r} / {art!r} not found. Pass --user-col and --artist-col using one of: {cols}")
    wanted = {m for (m,) in db.execute("select mbid from artist")}
    con.execute("create temp table want(m varchar)"); con.executemany("insert into want values(?)", [(m,) for m in wanted])
    # artist column may be a list of mbids or a single one
    is_list = "[]" in str(con.execute(f"select typeof({art}) from read_parquet([{files}]) limit 1").fetchone()[0])
    src = f"select {user} u, unnest({art}) m from read_parquet([{files}])" if is_list else f"select {user} u, {art} m from read_parquet([{files}])"
    rows = con.execute(f"select m, count(*), count(distinct u) from ({src}) join want on want.m = m group by m").fetchall()
    for m, listens, users in rows:
        db.execute("insert or replace into snap values(?,?,?,?)", (a.day, str(m), listens, users))
    db.commit()
    print(f"# {a.day}: {len(rows)} artists (counts only cover the listens inside the files you gave)")

# ---------------------------------------------------------------- estimation
def slope_per_day(points):
    """least-squares slope of listeners over days; points = [(date, listeners)]"""
    t0 = dt.date.fromisoformat(points[0][0])
    xs = [(dt.date.fromisoformat(d) - t0).days for d, _ in points]
    ys = [v for _, v in points]
    mx, my = statistics.fmean(xs), statistics.fmean(ys)
    den = sum((x - mx) ** 2 for x in xs)
    return 0.0 if den == 0 else sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den

def series(db, mbid, last):
    rows = db.execute("select day, listeners, listens from snap where mbid=? order by day desc limit ?", (mbid, last)).fetchall()
    return rows[::-1]

def raw_numbers(db, mbid, last=8):
    s = series(db, mbid, last)
    if not s: return None
    new_per_month = max(0.0, slope_per_day([(d, u) for d, u, _ in s]) * 30.4) if len(s) >= 2 else None
    span = (dt.date.fromisoformat(s[-1][0]) - dt.date.fromisoformat(s[0][0])).days
    conf = "none" if len(s) < 2 else "low" if len(s) < 4 or span < 42 else "ok"
    return {"listens": s[-1][2], "listeners": s[-1][1], "new_per_month": new_per_month, "snaps": len(s), "span_days": span, "confidence": conf}

def factors(db):
    g = lambda k, d: (db.execute("select value from calib where key=?", (k,)).fetchone() or (d,))[0]
    return g("k_monthly", None), g("k_total", None)

def months_active(db, mbid, today=None):
    """months between the artist's first year/month and its end (or today). None if MusicBrainz has no begin date."""
    row = db.execute("select begin, ended from artist where mbid=?", (mbid,)).fetchone()
    if not row or not row[0]: return None
    def parse(t, default_month):
        p = t.split("-"); return int(p[0]), int(p[1]) if len(p) > 1 else default_month
    by, bm = parse(row[0], 1)
    end = (db.execute("select end from lifespan where mbid=?", (mbid,)).fetchone() or (None,))[0]
    if row[1] and not end: return None                    # ended, but no end date to measure with
    t = today or dt.date.today()
    ey, em = parse(end, 12) if end else (t.year, t.month)
    return max(QUICK_MIN_MONTHS, (ey - by) * 12 + (em - bm) + 1)

def quick_numbers(db, mbid):
    s = series(db, mbid, 1)
    m = months_active(db, mbid)
    if not s or not m: return None
    return {"listens": s[-1][2], "listeners": s[-1][1], "months": m, "listeners_per_month": s[-1][1] / m, "listens_per_month": s[-1][2] / m}

def cmd_quick(a, db):
    """One snapshot, no history: listeners / months the artist has existed, scaled by a calibration factor."""
    if not a.no_fetch:
        mbids = [m for (m,) in db.execute("select mbid from artist")]
        cmd_snapshot(argparse.Namespace(mbids=mbids, day=None), db)
    k = (db.execute("select value from calib where key='k_quick'").fetchone() or (None,))[0]
    kt = factors(db)[1]
    out = []
    for mbid, name in db.execute("select mbid, coalesce(name, mbid) from artist"):
        n = quick_numbers(db, mbid)
        if not n: continue
        out.append({"mbid": mbid, "name": name, **n, "est_monthly_listeners": n["listeners_per_month"] * k if k else None,
                    "est_total_plays": n["listens"] * kt if kt else None})
    out.sort(key=lambda r: -(r["est_monthly_listeners"] or r["listeners_per_month"]))
    if a.min_monthly and k: out = [r for r in out if (r["est_monthly_listeners"] or 0) >= a.min_monthly]
    if a.min_total and kt: out = [r for r in out if (r["est_total_plays"] or 0) >= a.min_total]
    f = lambda v: "-" if v is None else f"{v:,.0f}"
    print(f'{"artist":32} {"LB listeners":>12} {"months":>6} {"per month":>9} {"est monthly":>12} {"est total":>12}')
    for r in out:
        print(f'{r["name"][:32]:32} {f(r["listeners"]):>12} {r["months"]:>6} {f(r["listeners_per_month"]):>9} {f(r["est_monthly_listeners"]):>12} {f(r["est_total_plays"]):>12}')
    if not k: print("# no quick calibration yet: run `calibrate calibration.csv` after a quick run", file=sys.stderr)
    if a.csv and out:
        with open(a.csv, "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=list(out[0])); w.writeheader(); w.writerows(out)

def cmd_calibrate(a, db):
    """CSV columns: mbid, monthly_listeners (e.g. Spotify), total_plays (optional, e.g. total streams). Fits scale factors as the median ratio."""
    km, kt, kq = [], [], []
    for row in csv.DictReader(open(a.csv, encoding="utf-8")):
        q = quick_numbers(db, row["mbid"].strip())
        if q and row.get("monthly_listeners") and q["listeners_per_month"]: kq.append(float(row["monthly_listeners"]) / q["listeners_per_month"])
        n = raw_numbers(db, row["mbid"].strip())
        if not n and not q: print(f"# no snapshots for {row['mbid']}", file=sys.stderr); continue
        if not n: continue
        if row.get("monthly_listeners") and n["new_per_month"]: km.append(float(row["monthly_listeners"]) / n["new_per_month"])
        if row.get("total_plays") and n["listens"]: kt.append(float(row["total_plays"]) / n["listens"])
    for key, vals in (("k_monthly", km), ("k_total", kt), ("k_quick", kq)):
        if len(vals) >= 3:
            v = math.exp(statistics.median(math.log(x) for x in vals if x > 0))
            db.execute("insert or replace into calib values(?,?,?)", (key, v, len(vals)))
            spread = max(vals) / min(vals)
            print(f"# {key} = {v:,.1f} from {len(vals)} artists (their ratios differ by up to x{spread:.1f})")
        else:
            print(f"# {key}: need at least 3 artists with known numbers and snapshots, got {len(vals)}")
    db.commit()

def cmd_estimate(a, db):
    km, kt = factors(db)
    out = []
    for mbid, name in db.execute("select mbid, coalesce(name, mbid) from artist"):
        n = raw_numbers(db, mbid)
        if not n: continue
        est_m = n["new_per_month"] * km if km and n["new_per_month"] is not None else None
        est_t = n["listens"] * kt if kt else None
        out.append({"mbid": mbid, "name": name, **n, "est_monthly_listeners": est_m, "est_total_plays": est_t})
    out.sort(key=lambda r: -(r["est_monthly_listeners"] or r["new_per_month"] or 0))
    if a.min_monthly and km: out = [r for r in out if (r["est_monthly_listeners"] or 0) >= a.min_monthly]
    if a.min_total and kt: out = [r for r in out if (r["est_total_plays"] or 0) >= a.min_total]
    fmt = lambda v: "-" if v is None else f"{v:,.0f}"
    print(f'{"artist":32} {"LB listeners":>12} {"LB listens":>11} {"new/mo":>8} {"est monthly":>12} {"est total":>12}  conf  snaps')
    for r in out:
        print(f'{r["name"][:32]:32} {fmt(r["listeners"]):>12} {fmt(r["listens"]):>11} {fmt(r["new_per_month"]):>8} {fmt(r["est_monthly_listeners"]):>12} {fmt(r["est_total_plays"]):>12}  {r["confidence"]:5} {r["snaps"]}')
    if not km: print("# no calibration yet: 'est' columns stay empty. Run `calibrate` first (see README).", file=sys.stderr)
    if a.csv:
        with open(a.csv, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(out[0]) if out else ["mbid"]); w.writeheader(); w.writerows(out)

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--db", default="mq.sqlite")
    s = p.add_subparsers(dest="cmd", required=True)
    f = s.add_parser("find"); f.add_argument("query"); f.add_argument("--limit", type=int, default=100)
    m = s.add_parser("members"); m.add_argument("--only-female", action="store_true")
    sn = s.add_parser("snapshot"); sn.add_argument("mbids", nargs="*"); sn.add_argument("--day")
    d = s.add_parser("import-dump"); d.add_argument("files", nargs="+"); d.add_argument("--day", required=True, help="date of the dump, YYYY-MM-DD")
    d.add_argument("--user-col", default="user_id"); d.add_argument("--artist-col", default="artist_credit_mbids")
    c = s.add_parser("calibrate"); c.add_argument("csv")
    q = s.add_parser("quick"); q.add_argument("--min-monthly", type=float); q.add_argument("--min-total", type=float); q.add_argument("--csv"); q.add_argument("--no-fetch", action="store_true")
    e = s.add_parser("estimate"); e.add_argument("--min-monthly", type=float); e.add_argument("--min-total", type=float); e.add_argument("--csv")
    a = p.parse_args()
    db = connect(a.db)
    {"find": cmd_find, "members": cmd_members, "snapshot": cmd_snapshot, "import-dump": cmd_import_dump, "calibrate": cmd_calibrate, "estimate": cmd_estimate, "quick": cmd_quick}[a.cmd](a, db)

if __name__ == "__main__":
    main()
