#!/usr/bin/env python3
"""Full screen editor for questions.db.   pip install -r requirements-tools.txt && python3 qtui.py

Everything is saved the moment you press a button. The rules are the ones in qdb.py.
"""
import sqlite3, sys

try:
    from rich.text import Text
    from textual import on, work
    from textual.app import App, ComposeResult
    from textual.containers import Horizontal, Vertical, VerticalScroll
    from textual.screen import ModalScreen
    from textual.widgets import (Button, Checkbox, DataTable, Footer, Header, Input, Label, Select,
                                 SelectionList, Static, TabbedContent, TabPane)
except ImportError:
    sys.exit("textual is not installed: pip install -r requirements-tools.txt")

import qdb

TIER_COLOURS = {"bocchi": "#ff7fbd", "ryo": "#7f9cff", "kita": "#ff6b6b", "kikuri": "#c58cff",
                "clever": "#7be070", "nijika": "#ffd166"}
KINDS = [("general", "general"), ("song", "song")]
SOURCES = [("Search songs", "songs"), ("All tracks by an artist", "artist")]

def tier_text(tier):
    return Text(tier.title(), style=TIER_COLOURS[tier])

def tier_select(value="kikuri", id=None):
    return Select([(tier_text(t), t) for t in qdb.TIERS], value=value, allow_blank=False, id=id)

def aliases_of(text):
    return [a.strip() for a in text.split("=") if a.strip()]

class QuestionForm(ModalScreen):
    """Returns (text, type, exact), or None when cancelled."""
    BINDINGS = [("escape", "dismiss", "Cancel")]

    def __init__(self, title, text="", kind="general", exact=False):
        super().__init__()
        self.start = title, text, kind, exact

    def compose(self) -> ComposeResult:
        title, text, kind, exact = self.start
        with Vertical(classes="dialog"):
            yield Label(title)
            yield Input(text, placeholder="Name a ...", id="qtext")
            yield Select(KINDS, value=kind, allow_blank=False, id="qkind")
            yield Checkbox("Exact (turn autocorrect off, for very short answers)", exact, id="qexact")
            with Horizontal(classes="row"):
                yield Button("Save", variant="primary", id="ok")
                yield Button("Cancel", id="cancel")

    @on(Input.Submitted)
    @on(Button.Pressed, "#ok")
    def save(self):
        text = self.query_one("#qtext", Input).value.strip()
        if not text:
            self.notify("Type the question first", severity="error")
            return
        self.dismiss((text, self.query_one("#qkind", Select).value, self.query_one("#qexact", Checkbox).value))

    @on(Button.Pressed, "#cancel")
    def cancel(self):
        self.dismiss(None)

class Confirm(ModalScreen):
    BINDINGS = [("escape", "dismiss(False)", "Cancel")]

    def __init__(self, message):
        super().__init__()
        self.message = message

    def compose(self) -> ComposeResult:
        with Vertical(classes="dialog"):
            yield Static(self.message, markup=False)
            with Horizontal(classes="row"):
                yield Button("Cancel", id="no")
                yield Button("Delete", variant="error", id="yes")

    @on(Button.Pressed)
    def answer(self, event):
        self.dismiss(event.button.id == "yes")

class Editor(App):
    TITLE = "Doritillion questions"
    CSS = """
    #left { width: 2fr; border-right: solid $panel; }
    #right { width: 3fr; padding: 0 1; }
    #heading { height: auto; max-height: 4; text-style: bold; }
    TabbedContent, TabbedContent ContentSwitcher, TabPane { height: 1fr; }
    TabPane { padding: 0; }
    DataTable { height: 1fr; }
    #ytromaji { border: none; padding: 0 1; }
    SelectionList { height: 1fr; min-height: 5; }
    .row { height: auto; }
    .row Button { margin-right: 1; min-width: 7; height: 1; border: none; }
    #left .row { margin-top: 1; }
    .row Input { width: 1fr; }
    .row Select { width: 20; }
    .row #source { width: 32; }
    .dialog { width: 72; max-width: 95%; height: auto; padding: 1 2; background: $surface; border: thick $primary; }
    ModalScreen { align: center middle; }
    .note { color: $text-muted; height: auto; }
    #out { height: auto; min-height: 3; border: round $panel; padding: 0 1; }
    """
    BINDINGS = [("ctrl+n", "new_question", "New question"), ("ctrl+f", "find", "Find"),
                ("ctrl+s", "save_answer", "Save answer"), ("ctrl+r", "check", "Check"),
                ("ctrl+q", "quit", "Quit")]

    def __init__(self):
        super().__init__()
        self.db = qdb.connect()
        self.qid = None      # the open question
        self.aid = None      # the answer loaded in the form
        self.found = []      # titles from the last YouTube Music search

    def compose(self) -> ComposeResult:
        yield Header()
        with Horizontal():
            with Vertical(id="left"):
                yield Input(placeholder="Find a question or an answer", id="find")
                yield DataTable(id="questions", cursor_type="row", zebra_stripes=True)
                with Horizontal(classes="row"):
                    yield Button("New", variant="primary", id="qnew")
                    yield Button("Edit", id="qedit")
                    yield Button("Delete", variant="error", id="qdel")
            with Vertical(id="right"):
                yield Static("", id="heading", markup=False)
                with TabbedContent():
                    with TabPane("Answers", id="tab-answers"):
                        yield DataTable(id="answers", cursor_type="row", zebra_stripes=True)
                        with Horizontal(classes="row"):
                            yield tier_select(id="tier")
                            yield Input(placeholder="Answer shown in the game", id="name")
                        with Horizontal(classes="row"):
                            yield Input(placeholder="Aliases, separated by =", id="alias")
                        with Horizontal(classes="row"):
                            yield Button("Add", variant="success", id="aadd")
                            yield Button("Save", id="asave")
                            yield Button("Delete", variant="error", id="adel")
                            yield Button("Clear", id="aclear")
                            yield Button("Romaji", id="aromaji")
                    with TabPane("YouTube Music", id="tab-yt"):
                        with Horizontal(classes="row"):
                            yield Select(SOURCES, value="songs", allow_blank=False, id="source")
                            yield Input(placeholder="Song or artist, then Enter", id="query")
                        yield SelectionList(id="results")
                        yield Static("Space ticks a title. Titles already in the question are left out.",
                                     classes="note", id="ytnote")
                        yield Checkbox("Add romaji as an alias for Japanese titles", True, id="ytromaji")
                        with Horizontal(classes="row"):
                            yield tier_select(id="yttier")
                            yield Button("Add ticked", variant="success", id="ytadd")
                            yield Button("Tick all", id="ytall")
                    with TabPane("Romaji", id="tab-romaji"):
                        with VerticalScroll():
                            yield Input(placeholder="Japanese text, e.g. 結束バンド", id="jp")
                            yield Static("", id="out", markup=False)
                            yield Static("A machine reading. Names written in kanji are often read wrongly, "
                                         "so check before saving.", classes="note")
                            with Horizontal(classes="row"):
                                yield Button("Add as alias", variant="success", id="jalias")
                                yield Button("Use as answer", id="jname")
                                yield Button("Copy", id="jcopy")
        yield Footer()

    def on_mount(self):
        self.query_one("#questions", DataTable).add_columns("ID", "N", "Question")
        self.query_one("#answers", DataTable).add_columns("Tier", "Answer", "Aliases")
        self.load_questions()
        self.query_one("#questions").focus()

    def say(self, message, severity="information"):
        self.notify(str(message), severity=severity, markup=False)

    def write(self, change):
        """Runs one change as a transaction. qdb reports a refusal by exiting, so that is caught here."""
        try:
            with self.db:
                change()
            return True
        except sqlite3.IntegrityError:
            self.say("That question already exists", "error")
        except (SystemExit, sqlite3.Error) as e:
            self.say(e, "error")
        return False

    # ----- questions -----
    def load_questions(self, select=None):
        needle = self.query_one("#find", Input).value.strip().lower()
        rows = self.db.execute("""
            SELECT q.id, q.type, (SELECT COUNT(*) FROM answers a WHERE a.question_id=q.id), q.text,
                   (SELECT group_concat(n.name, char(10)) FROM answers a JOIN names n ON n.answer_id=a.id
                    WHERE a.question_id=q.id)
            FROM questions q ORDER BY q.id""").fetchall()
        shown = [r for r in rows if not needle or needle in r[3].lower() or needle in (r[4] or "").lower()]
        table = self.query_one("#questions", DataTable)
        table.clear()
        for qid, kind, count, text, _ in shown:
            table.add_row(str(qid), str(count), Text(("♪ " if kind == "song" else "") + text), key=str(qid))
        self.sub_title = f"{len(shown)} of {len(rows)} questions"
        ids = [r[0] for r in shown]
        want = select if select in ids else self.qid if self.qid in ids else ids[0] if ids else None
        if want is not None:
            table.move_cursor(row=ids.index(want))
        self.open_question(want)

    def open_question(self, qid):
        if qid != self.qid:
            self.qid = qid
            self.clear_form()
            self.query_one("#results", SelectionList).clear_options()
            self.found = []
        self.load_answers()

    def load_answers(self):
        table = self.query_one("#answers", DataTable)
        table.clear()
        if self.qid is None:
            self.query_one("#heading", Static).update("No question selected")
            return
        _, text, kind, exact = qdb.question(self.db, self.qid)
        rows = qdb.answers(self.db, self.qid)
        top = sum(r[1] == "nijika" for r in rows)
        warn = "" if top == 1 else f"  (needs exactly 1 nijika, has {top})"
        self.query_one("#heading", Static).update(
            f"#{self.qid} {text}\n{kind}{', exact' if exact else ''}, {len(rows)} answers{warn}")
        rows.sort(key=lambda r: qdb.TIERS.index(r[1]))
        for aid, tier, names in rows:
            table.add_row(tier_text(tier), Text(names[0]), Text(" = ".join(names[1:])), key=str(aid))
        if self.aid is not None:
            keys = [r[0] for r in rows]
            if self.aid in keys:
                table.move_cursor(row=keys.index(self.aid))

    @on(Input.Changed, "#find")
    def find_changed(self):
        self.load_questions()

    @on(DataTable.RowHighlighted, "#questions")
    def question_highlighted(self, event):
        # a highlight from before the table was last refilled can arrive late
        table = event.data_table
        if event.row_key is not None and table.row_count and event.cursor_row == table.cursor_row:
            qid = int(event.row_key.value)
            if qid != self.qid:
                self.open_question(qid)

    @on(Button.Pressed, "#qnew")
    def action_new_question(self):
        def done(result):
            if not result:
                return
            text, kind, exact = result
            made = []
            if self.write(lambda: made.append(self.db.execute(
                    "INSERT INTO questions(text, type, exact) VALUES(?,?,?)", (text, kind, int(exact))).lastrowid)):
                self.query_one("#find", Input).value = ""
                self.load_questions(made[0])
                self.query_one(TabbedContent).active = "tab-answers"
                self.query_one("#name").focus()
                self.say(f"Added question #{made[0]}. Now add its answers.")
        self.push_screen(QuestionForm("New question"), done)

    @on(Button.Pressed, "#qedit")
    def edit_question(self):
        if self.qid is None:
            return
        qid = self.qid
        _, text, kind, exact = qdb.question(self.db, qid)
        def done(result):
            if result and self.write(lambda: self.db.execute(
                    "UPDATE questions SET text=?, type=?, exact=? WHERE id=?",
                    (result[0], result[1], int(result[2]), qid))):
                self.load_questions(qid)
        self.push_screen(QuestionForm(f"Edit question #{qid}", text, kind, bool(exact)), done)

    @on(Button.Pressed, "#qdel")
    def delete_question(self):
        if self.qid is None:
            return
        qid = self.qid
        text = qdb.question(self.db, qid)[1]
        def done(yes):
            if yes and self.write(lambda: self.db.execute("DELETE FROM questions WHERE id=?", (qid,))):
                self.qid = None
                self.load_questions()
        self.push_screen(Confirm(f"Delete question #{qid} and all its answers?\n\n{text}\n"), done)

    # ----- answers -----
    def clear_form(self):
        self.aid = None
        self.query_one("#name", Input).value = ""
        self.query_one("#alias", Input).value = ""

    def form(self):
        """(tier, spellings) from the form, or None if there is nothing to save."""
        name = self.query_one("#name", Input).value.strip()
        if self.qid is None or not name:
            self.say("Pick a question and type the answer", "error")
            return None
        return self.query_one("#tier", Select).value, [name, *aliases_of(self.query_one("#alias", Input).value)]

    @on(DataTable.RowSelected, "#answers")
    def answer_chosen(self, event):
        aid = int(event.row_key.value)
        for found, tier, names in qdb.answers(self.db, self.qid):
            if found == aid:
                self.aid = aid
                self.query_one("#tier", Select).value = tier
                self.query_one("#name", Input).value = names[0]
                self.query_one("#alias", Input).value = " = ".join(names[1:])

    @on(Button.Pressed, "#aadd")
    def add_answer(self):
        data = self.form()
        if not data:
            return
        tier, names = data
        if any("=" in n for n in names):
            self.say("The answer itself cannot contain =; put other spellings under aliases", "error")
            return
        if self.write(lambda: qdb.add_answer(self.db, self.qid, tier, "=".join(names))):
            self.clear_form()
            self.load_questions(self.qid)
            self.query_one("#name").focus()
            self.say(f"Added {names[0]}")

    @on(Button.Pressed, "#asave")
    def action_save_answer(self):
        if self.aid is None:
            self.say("Pick an answer in the list first (Enter or click), or press Add", "warning")
            return
        data = self.form()
        if not data:
            return
        tier, names = data
        qid, aid = self.qid, self.aid
        def change():
            if tier == "nijika" and any(r[1] == "nijika" and r[0] != aid for r in qdb.answers(self.db, qid)):
                sys.exit("another answer is already nijika; move that one first")
            clean = qdb.split("=".join(names))
            for n in clean:
                other = qdb.find_answer(self.db, qid, n)
                if other and other[0] != aid:
                    sys.exit(f"{n!r} belongs to another answer ({other[2][0]}); nothing was saved")
            self.db.execute("UPDATE answers SET tier=? WHERE id=?", (tier, aid))
            qdb.set_names(self.db, aid, clean)
        if self.write(change):
            self.load_questions(qid)
            self.say(f"Saved {names[0]}")

    @on(Button.Pressed, "#adel")
    def delete_answer(self):
        if self.aid is None:
            self.say("Pick an answer in the list first (Enter or click)", "warning")
            return
        aid = self.aid
        def done(yes):
            if yes and self.write(lambda: self.db.execute("DELETE FROM answers WHERE id=?", (aid,))):
                self.clear_form()
                self.load_questions(self.qid)
        self.push_screen(Confirm(f"Delete the answer {self.query_one('#name', Input).value}?\n"), done)

    @on(Button.Pressed, "#aclear")
    def clear_pressed(self):
        self.clear_form()
        self.query_one("#name").focus()

    @on(Input.Submitted, "#name")
    @on(Input.Submitted, "#alias")
    def answer_submitted(self):
        if self.aid is None:
            self.add_answer()
        else:
            self.action_save_answer()

    def add_alias(self, alias):
        box = self.query_one("#alias", Input)
        known = [self.query_one("#name", Input).value, *aliases_of(box.value)]
        if qdb.key(alias) and qdb.key(alias) not in map(qdb.key, known):
            box.value = " = ".join([*aliases_of(box.value), alias])
            return True
        return False

    def reading(self, text):
        try:
            return qdb.romaji(text)
        except SystemExit as e:
            self.say(e, "error")
            return None

    @on(Button.Pressed, "#aromaji")
    def romaji_alias(self):
        form = [self.query_one("#name", Input).value, *aliases_of(self.query_one("#alias", Input).value)]
        added = 0
        for text in filter(qdb.japanese, form):
            out = self.reading(text)
            if out is None:
                return
            added += self.add_alias(out)
        self.say(f"Added {added} romaji alias(es); press {'Save' if self.aid else 'Add'} to keep them" if added
                 else "Nothing Japanese here that still needs romaji")

    # ----- romaji tab -----
    @on(Input.Changed, "#jp")
    def translate(self, event):
        out = self.reading(event.value) if event.value.strip() else ""
        self.romaji_out = out or ""
        self.query_one("#out", Static).update(self.romaji_out)

    @on(Button.Pressed, "#jalias")
    @on(Button.Pressed, "#jname")
    def romaji_to_form(self, event):
        source, out = self.query_one("#jp", Input).value.strip(), getattr(self, "romaji_out", "")
        if not out:
            return
        name = self.query_one("#name", Input)
        if event.button.id == "jname":
            # the romaji is shown in the game, the Japanese spelling is accepted too
            name.value = out
            self.add_alias(source)
        elif not name.value.strip():
            self.say("Pick or type an answer first", "warning")
            return
        else:
            self.add_alias(out)
            self.add_alias(source)
        self.query_one(TabbedContent).active = "tab-answers"
        name.focus()

    @on(Button.Pressed, "#jcopy")
    def copy(self):
        if getattr(self, "romaji_out", ""):
            self.copy_to_clipboard(self.romaji_out)
            self.say("Copied (some terminals do not allow this)")

    # ----- YouTube Music -----
    @on(Input.Submitted, "#query")
    def search(self, event):
        if self.qid is None or not event.value.strip():
            return
        self.query_one("#results", SelectionList).clear_options()
        self.query_one("#ytnote", Static).update("Searching... an artist with many releases takes a while.")
        self.fetch(event.value.strip(), self.query_one("#source", Select).value, self.qid)

    @work(thread=True, exclusive=True, group="yt")
    def fetch(self, query, source, qid):
        try:
            yt = qdb.ytmusic()
            if source == "artist":
                found = [(t, "") for t in qdb.artist_titles(yt, query)]
            else:
                found = [(r["title"].strip(), ", ".join(a["name"] for a in r.get("artists") or []))
                         for r in yt.search(query, filter="songs", limit=30) if r.get("title")]
            error = None
        except SystemExit as e:
            found, error = [], str(e)
        except Exception as e:  # network and YouTube layout errors come in many types
            found, error = [], f"could not reach YouTube Music ({type(e).__name__}: {str(e)[:120]})"
        self.call_from_thread(self.show_results, qid, found, error)

    def show_results(self, qid, found, error):
        if qid != self.qid:
            return
        seen, self.found, labels = set(), [], []
        for title, by in found:
            k = qdb.key(title)
            if k and k not in seen and not qdb.find_answer(self.db, qid, title):
                seen.add(k)
                labels.append((Text(title + (f"  - {by}" if by else "")), len(self.found)))
                self.found.append(title)
        self.query_one("#results", SelectionList).add_options(labels)
        self.query_one("#ytnote", Static).update(
            Text(error) if error else
            f"{len(self.found)} new title(s) of {len(found)} found. Space ticks one; check for remixes and covers.")

    @on(Button.Pressed, "#ytall")
    def tick_all(self):
        self.query_one("#results", SelectionList).select_all()

    @on(Button.Pressed, "#ytadd")
    def add_ticked(self):
        picked = [self.found[i] for i in sorted(self.query_one("#results", SelectionList).selected)]
        tier = self.query_one("#yttier", Select).value
        if not picked:
            self.say("Tick at least one title", "warning")
            return
        if tier == "nijika" and len(picked) > 1:
            self.say("A question has only one nijika answer: tick a single title", "error")
            return
        with_romaji = self.query_one("#ytromaji", Checkbox).value
        added, refused = [], []
        for title in picked:
            names = [title.replace("=", "-")]
            if with_romaji and qdb.japanese(title):
                out = self.reading(title)
                # romaji first so the game shows something everyone can type
                if out and not qdb.find_answer(self.db, self.qid, out):
                    names.insert(0, out.replace("=", "-"))
            try:
                with self.db:
                    qdb.add_answer(self.db, self.qid, tier, "=".join(names))
                added.append(title)
            except (SystemExit, sqlite3.Error) as e:
                refused.append(str(e))
        self.show_results(self.qid, [(t, "") for t in self.found if t not in added], None)
        self.load_questions(self.qid)
        self.say(f"Added {len(added)} answer(s) as {tier}")
        if refused:
            self.say(f"{len(refused)} refused, first: {refused[0]}", "warning")

    # ----- misc -----
    def action_find(self):
        self.query_one("#find").focus()

    def action_check(self):
        bad = []
        for (qid,) in self.db.execute("SELECT id FROM questions ORDER BY id").fetchall():
            count = sum(r[1] == "nijika" for r in qdb.answers(self.db, qid))
            if count != 1:
                bad.append(f"#{qid} has {count}")
        self.say("Every question has exactly one nijika answer" if not bad
                 else "Nijika count wrong: " + ", ".join(bad[:12]), "information" if not bad else "warning")

    def on_unmount(self):
        self.db.close()

if __name__ == "__main__":
    Editor().run()
