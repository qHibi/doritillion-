import csv, datetime as dt, io, os, sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import mq

class T(unittest.TestCase):
    def setUp(self):
        self.db = mq.connect(":memory:")
        self.db.execute("insert into artist values('a','Alpha','JP','Group',null,0,'')")
    def snaps(self, mbid, start, step, listeners, listens):
        d = dt.date(2026, 1, 1)
        for i, (u, l) in enumerate(zip(listeners, listens)):
            self.db.execute("insert into snap values(?,?,?,?)", ((d + dt.timedelta(days=step * i)).isoformat(), mbid, l, u))
    def test_slope(self):
        self.assertAlmostEqual(mq.slope_per_day([("2026-01-01", 100), ("2026-01-15", 128), ("2026-01-29", 156)]), 2.0)
    def test_raw_numbers_and_confidence(self):
        self.snaps("a", 0, 14, [1000, 1100, 1200, 1300, 1400], [5000, 5600, 6000, 6900, 7000])
        n = mq.raw_numbers(self.db, "a")
        self.assertAlmostEqual(n["new_per_month"], 100 / 14 * 30.4, places=3)
        self.assertEqual((n["listeners"], n["listens"], n["confidence"]), (1400, 7000, "ok"))
    def test_few_snapshots_is_low(self):
        self.snaps("a", 0, 14, [10, 20], [10, 20])
        self.assertEqual(mq.raw_numbers(self.db, "a")["confidence"], "low")
    def test_shrinking_count_never_negative(self):
        self.snaps("a", 0, 14, [100, 90, 80], [1, 1, 1])
        self.assertEqual(mq.raw_numbers(self.db, "a")["new_per_month"], 0.0)
    def test_calibration_median(self):
        for mbid, per_month in (("a", 100), ("b", 200), ("c", 50)):
            self.db.execute("insert or ignore into artist values(?,?,?,?,?,?,?)", (mbid, mbid, "JP", "Group", None, 0, ""))
            self.snaps(mbid, 0, 14, [1000, 1000 + per_month / 30.4 * 14, 1000 + per_month / 30.4 * 28], [10, 20, 30])
        with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, newline="") as f:
            w = csv.writer(f); w.writerow(["mbid", "monthly_listeners", "total_plays"])
            w.writerow(["a", 10000, 1000]); w.writerow(["b", 20000, 2000]); w.writerow(["c", 5000, 500])
        a = mock.Mock(csv=f.name); mq.cmd_calibrate(a, self.db)
        km, kt = mq.factors(self.db)
        self.assertAlmostEqual(km, 100, delta=1); self.assertAlmostEqual(kt, 33.3, delta=0.5)
    def test_lb_batch_splits_on_error(self):
        calls = []
        def fake(url, data=None, **k):
            calls.append(len(data["artist_mbids"]))
            if len(data["artist_mbids"]) > 2:
                import urllib.error; raise urllib.error.HTTPError(url, 400, "too many", {}, None)
            return [{"artist_mbid": m, "total_listen_count": 1, "total_user_count": 1} for m in data["artist_mbids"]]
        with mock.patch.object(mq, "get_json", fake):
            self.assertEqual(len(mq.lb_popularity(list("abcde"))), 5)
    def test_members_all_female(self):
        self.db.execute("insert into member values('a','m1','M1','Female')"); self.db.execute("insert into member values('a','m2','M2','Female')")
        out = io.StringIO()
        with mock.patch("sys.stdout", out): mq.cmd_members(mock.Mock(only_female=True), self.db)
        self.assertIn("all female", out.getvalue())
        self.db.execute("insert into member values('a','m3','M3','Male')")
        out = io.StringIO()
        with mock.patch("sys.stdout", out): mq.cmd_members(mock.Mock(only_female=True), self.db)
        self.assertEqual(out.getvalue(), "")

class Q(unittest.TestCase):
    def test_quick(self):
        db = mq.connect(":memory:")
        db.execute("insert into artist values('a','A','JP','Group','2016-04',0,'')")
        db.execute("insert into artist values('e','Old','JP','Group','2000',1,'')")
        db.execute("insert into lifespan values('e','2009-12')")
        db.execute("insert into artist values('n','NoDate','JP','Group',null,0,'')")
        self.assertEqual(mq.months_active(db, "a", dt.date(2026, 4, 1)), 121)
        self.assertEqual(mq.months_active(db, "e"), 120)
        self.assertIsNone(mq.months_active(db, "n"))
        db.execute("insert into snap values('2026-01-01','a',9000,1210)")
        n = mq.quick_numbers(db, "a")
        self.assertAlmostEqual(n["listeners_per_month"], 1210 / n["months"])
        self.assertEqual(mq.months_active(db, "x"), None)

if __name__ == "__main__": unittest.main()
