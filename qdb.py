#!/usr/bin/env python3
"""List, view, add, edit and append Doritillion questions (stored in questions.db).

Run `python3 qdb.py -h`, or `python3 qdb.py <command> -h` for one command.
An answer is written "Main name=other spelling=another"; the first name is shown in the game.
"""
import argparse, os, sqlite3, sys, unicodedata

DB = os.environ.get("QDB", os.path.join(os.path.dirname(os.path.abspath(__file__)), "questions.db"))
TIERS = ["bocchi", "ryo", "kita", "kikuri", "clever", "nijika"]
SCHEMA = """
CREATE TABLE IF NOT EXISTS questions(
  id INTEGER PRIMARY KEY, text TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'general' CHECK(type IN ('general','song')),
  exact INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS answers(
  id INTEGER PRIMARY KEY, question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  tier TEXT NOT NULL CHECK(tier IN ('bocchi','ryo','kita','kikuri','clever','nijika')));
CREATE TABLE IF NOT EXISTS names(
  answer_id INTEGER NOT NULL REFERENCES answers(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, name TEXT NOT NULL, PRIMARY KEY(answer_id, position));
"""

def connect():
    db = sqlite3.connect(DB)
    db.execute("PRAGMA foreign_keys = ON")
    db.executescript(SCHEMA)
    return db

def key(s):
    """Compares spellings roughly the way the game does: case, accents, spaces and punctuation ignored."""
    s = s.replace("#", " sharp ").replace("♯", " sharp ").replace("♭", " flat ")
    s = unicodedata.normalize("NFKD", s.lower())
    s = unicodedata.normalize("NFKC", "".join(c for c in s if not "̀" <= c <= "ͯ"))
    return "".join(c for c in s if unicodedata.category(c)[0] in "LMN")

def question(db, qid):
    row = db.execute("SELECT id, text, type, exact FROM questions WHERE id=?", (qid,)).fetchone()
    if not row:
        sys.exit(f"no question with id {qid} (see: qdb.py list)")
    return row

def answers(db, qid):
    out = []
    for aid, tier in db.execute("SELECT id, tier FROM answers WHERE question_id=? ORDER BY id", (qid,)):
        names = [r[0] for r in db.execute("SELECT name FROM names WHERE answer_id=? ORDER BY position", (aid,))]
        out.append((aid, tier, names))
    return out

def find_answer(db, qid, name):
    for a in answers(db, qid):
        if key(name) in map(key, a[2]):
            return a
    return None

def split(spec):
    names = [n.strip() for n in spec.split("=") if n.strip()]
    if not names or not all(map(key, names)):
        sys.exit(f"empty or unreadable answer: {spec!r}")
    return names

def set_names(db, aid, names):
    db.execute("DELETE FROM names WHERE answer_id=?", (aid,))
    db.executemany("INSERT INTO names VALUES(?,?,?)", [(aid, i, n) for i, n in enumerate(names)])

def add_answer(db, qid, tier, spec):
    names = split(spec)
    for n in names:
        clash = find_answer(db, qid, n)
        if clash:
            sys.exit(f"{n!r} is already an answer ({clash[2][0]}); nothing was saved")
    if tier == "nijika" and any(a[1] == "nijika" for a in answers(db, qid)):
        sys.exit("this question already has its one nijika answer; nothing was saved")
    aid = db.execute("INSERT INTO answers(question_id, tier) VALUES(?,?)", (qid, tier)).lastrowid
    set_names(db, aid, names)

def cmd_list(db, a):
    rows = db.execute("""SELECT q.id, q.type, COUNT(a.id), q.text FROM questions q
                         LEFT JOIN answers a ON a.question_id=q.id GROUP BY q.id ORDER BY q.id""")
    for qid, kind, count, text in rows:
        if not a.search or a.search.lower() in text.lower():
            print(f"{qid:>4}  {kind:<7} {count:>4} answers  {text}")

def cmd_view(db, a):
    qid, text, kind, exact = question(db, a.id)
    print(f"#{qid} {text}\ntype: {kind}   exact: {'yes' if exact else 'no'}")
    rows = answers(db, qid)
    for tier in TIERS:
        group = [r for r in rows if r[1] == tier]
        if group:
            print(f"\n{tier.upper()} ({len(group)})")
            for _, _, names in group:
                print("  " + names[0] + (f"   [{' | '.join(names[1:])}]" if names[1:] else ""))

def cmd_add(db, a):
    try:
        qid = db.execute("INSERT INTO questions(text, type, exact) VALUES(?,?,?)",
                         (a.text.strip(), a.type, int(a.exact))).lastrowid
    except sqlite3.IntegrityError:
        sys.exit("that question already exists")
    print(f"added question #{qid}. Now: qdb.py append {qid} bocchi \"Answer=alias\"")

def cmd_append(db, a):
    question(db, a.id)
    for spec in a.answer:
        add_answer(db, a.id, a.tier, spec)
    print(f"appended {len(a.answer)} answer(s) to #{a.id}")

def cmd_edit(db, a):
    question(db, a.id)
    if a.text:
        db.execute("UPDATE questions SET text=? WHERE id=?", (a.text.strip(), a.id))
    if a.type:
        db.execute("UPDATE questions SET type=? WHERE id=?", (a.type, a.id))
    if a.exact:
        db.execute("UPDATE questions SET exact=? WHERE id=?", (int(a.exact == "yes"), a.id))
    print("saved")

def cmd_edit_answer(db, a):
    question(db, a.id)
    found = find_answer(db, a.id, a.answer)
    if not found:
        sys.exit(f"no answer {a.answer!r} in #{a.id}")
    aid = found[0]
    if a.tier:
        if a.tier == "nijika" and any(r[1] == "nijika" and r[0] != aid for r in answers(db, a.id)):
            sys.exit("another answer is already nijika; move that one first")
        db.execute("UPDATE answers SET tier=? WHERE id=?", (a.tier, aid))
    if a.names:
        names = split(a.names)
        for n in names:
            other = find_answer(db, a.id, n)
            if other and other[0] != aid:
                sys.exit(f"{n!r} belongs to another answer ({other[2][0]}); nothing was saved")
        set_names(db, aid, names)
    print("saved")

def cmd_remove(db, a):
    question(db, a.id)
    if a.answer:
        found = find_answer(db, a.id, a.answer)
        if not found:
            sys.exit(f"no answer {a.answer!r} in #{a.id}")
        db.execute("DELETE FROM answers WHERE id=?", (found[0],))
        print(f"removed answer {found[2][0]}")
    else:
        if not a.yes:
            sys.exit("add --yes to delete the whole question")
        db.execute("DELETE FROM questions WHERE id=?", (a.id,))
        print(f"deleted question #{a.id}")

def cmd_check(db, a):
    problems = 0
    for qid, text in db.execute("SELECT id, text FROM questions ORDER BY id").fetchall():
        rows, seen, found = answers(db, qid), {}, []
        count = sum(r[1] == "nijika" for r in rows)
        if count != 1:
            found.append(f"has {count} nijika answers (needs exactly 1)")
        for aid, _, names in rows:
            for n in names:
                if seen.setdefault(key(n), aid) != aid:
                    found.append(f"{n!r} is used by two answers")
        for f in found:
            print(f"#{qid} {text}: {f}")
        problems += len(found)
    print("all good" if not problems else f"{problems} problem(s)")
    return 1 if problems else 0

# ----- Japanese to romaji (needs: pip install pykakasi) -----
def japanese(s):
    """True if the text holds any kana or kanji."""
    return any("\u3040" <= c <= "\u30ff" or "\u3400" <= c <= "\u9fff" or "\uff66" <= c <= "\uff9f" for c in s)

def romaji(text):
    """Hepburn romaji, a capital on each word. A machine reading: check kanji names by eye."""
    try:
        import pykakasi
    except ImportError:
        sys.exit("pykakasi is not installed: pip install pykakasi")
    words = []
    for part in pykakasi.kakasi().convert(unicodedata.normalize("NFKC", text)):
        word = part["hepburn"].strip()
        if japanese(part["orig"]):
            word = word[:1].upper() + word[1:]
        if word:
            words.append(word)
    out = " ".join(words)
    for mark in "!?.,:;)]":
        out = out.replace(" " + mark, mark)
    return out.replace("( ", "(").replace("[ ", "[")

def cmd_romaji(db, a):
    print(romaji(" ".join(a.text)))

# ----- YouTube Music (needs: pip install ytmusicapi, and internet access) -----
def ytmusic():
    try:
        from ytmusicapi import YTMusic
    except ImportError:
        sys.exit("ytmusicapi is not installed: pip install ytmusicapi")
    return YTMusic()

def artist_titles(yt, name):
    """Every track title on an artist's albums and singles."""
    hits = yt.search(name, filter="artists", limit=5)
    if not hits:
        sys.exit(f"no artist found for {name!r}")
    hit = next((h for h in hits if key(h.get("artist", "")) == key(name)), hits[0])
    artist = yt.get_artist(hit["browseId"])
    print(f"artist: {artist.get('name')}", file=sys.stderr)
    titles = {}
    for section in ("albums", "singles"):
        block = artist.get(section) or {}
        releases = block.get("results", [])
        if block.get("params"):
            releases = yt.get_artist_albums(block["browseId"], block["params"], limit=None)
        for release in releases:
            for track in yt.get_album(release["browseId"])["tracks"]:
                title = track["title"].strip()
                if key(title) and "instrumental" not in title.lower() and "off vocal" not in title.lower():
                    titles.setdefault(key(title), title)
    return sorted(titles.values(), key=str.lower)

def cmd_search(db, a):
    for r in ytmusic().search(a.query, filter=a.filter, limit=a.limit)[:a.limit]:
        title = r.get("title") or r.get("artist") or r.get("name") or "?"
        by = ", ".join(x["name"] for x in r.get("artists") or [])
        print(f"{r.get('resultType', ''):<9} {title}" + (f"  - {by}" if by else ""))

def cmd_songs(db, a):
    if a.append is not None:
        question(db, a.append)
    titles = artist_titles(ytmusic(), a.artist)
    if a.append is None:
        print("\n".join(titles))
        print(f"{len(titles)} titles", file=sys.stderr)
        return
    new = [t for t in titles if not find_answer(db, a.append, t)]
    for t in new:
        print(("add     " if a.yes else "missing ") + t)
        if a.yes:
            aid = db.execute("INSERT INTO answers(question_id, tier) VALUES(?,?)", (a.append, a.tier)).lastrowid
            set_names(db, aid, [t])
    print(f"{len(new)} not in #{a.append}" + ("" if a.yes else "; add --yes to append them"))

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="command", required=True)
    def cmd(name, fn, help):
        s = sub.add_parser(name, help=help, description=help)
        s.set_defaults(fn=fn)
        return s
    cmd("list", cmd_list, "list questions").add_argument("search", nargs="?")
    cmd("view", cmd_view, "show one question and its answers").add_argument("id", type=int)
    s = cmd("add", cmd_add, "add a new question")
    s.add_argument("text"); s.add_argument("--type", choices=["general", "song"], default="general")
    s.add_argument("--exact", action="store_true", help="turn autocorrect off")
    s = cmd("append", cmd_append, "append answers to a question")
    s.add_argument("id", type=int); s.add_argument("tier", choices=TIERS); s.add_argument("answer", nargs="+")
    s = cmd("edit", cmd_edit, "change a question")
    s.add_argument("id", type=int); s.add_argument("--text"); s.add_argument("--type", choices=["general", "song"])
    s.add_argument("--exact", choices=["yes", "no"])
    s = cmd("edit-answer", cmd_edit_answer, "change an answer's tier or spellings")
    s.add_argument("id", type=int); s.add_argument("answer"); s.add_argument("--tier", choices=TIERS)
    s.add_argument("--names", help='replaces all spellings: "Main=alias"')
    s = cmd("remove", cmd_remove, "remove an answer, or a whole question with --yes")
    s.add_argument("id", type=int); s.add_argument("answer", nargs="?"); s.add_argument("--yes", action="store_true")
    cmd("check", cmd_check, "find duplicate spellings and wrong nijika counts")
    cmd("romaji", cmd_romaji, "turn Japanese text into romaji").add_argument("text", nargs="+")
    s = cmd("search", cmd_search, "search YouTube Music")
    s.add_argument("query"); s.add_argument("--filter", choices=["songs", "artists", "albums", "videos"], default="songs")
    s.add_argument("--limit", type=int, default=20)
    s = cmd("songs", cmd_songs, "list an artist's tracks from YouTube Music, and append the missing ones")
    s.add_argument("artist"); s.add_argument("--append", type=int, metavar="ID")
    s.add_argument("--tier", choices=[t for t in TIERS if t != "nijika"], default="kikuri")
    s.add_argument("--yes", action="store_true", help="really save (otherwise only shows what is missing)")
    a = p.parse_args()
    db = connect()
    try:
        with db:  # all or nothing
            return a.fn(db, a)
    except OSError as e:  # requests' network errors are OSErrors
        if a.command not in ("search", "songs"):
            raise
        sys.exit(f"could not reach YouTube Music, check your connection ({type(e).__name__})")
    finally:
        db.close()

if __name__ == "__main__":
    sys.exit(main())
