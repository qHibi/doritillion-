Doritillion

Files
  index.html      page structure
  style.css       look
  game.js         gameplay, dive animation, tier points and timer (top of file)
  characters.js   every pickable character: name, band and hair colour
  party/          the multiplayer page (served at /party): party/index.html, plus party.css, party.js, party-config.js
  party.html      only forwards old links to /party/
  match.js        answer checking and autocorrect
  questions.txt   your questions
  parse.js        reads questions.txt
  krills/         character images, named first-last-band.png
                  nijika-ijichi-kessoku-band.png is also the Dorito scattered through the cave

Editing questions (questions.txt, any text editor)

  [Name a stringed instrument] (general)

  [Bocchi]
  Guitar [Electric Guitar, Acoustic Guitar]
  Violin

  [Nijika]
  Erhu

  [Name a song by Kessoku Band] (song)
  ...

A heading with a question in it starts a new question. The type in ( ) is
general or song, and general if left out. Add exact, as in (general, exact), to
turn autocorrect off for very short answers. Then one heading per rarity and one
answer per line; the first name is shown in the game and the aliases in [ ] are
also accepted, separated by commas. For a comma inside an alias write \, and for
a square bracket inside a name write \[ or \]. Blank lines do not matter.
The party server reads this file from the live site every 5 minutes, so pushing
it is all party mode needs.

Each game picks 7 questions at random (ROUNDS in game.js).
A question of type song counts as a song question; at most 2 appear per game (MAX_SONGS).
tier is one of: bocchi, ryo, kita, kikuri, clever, nijika. Unlisted answers score 0.

Question rules
Not too general (add a constraint) and not too specific (more than a handful of answers).
No real-world time or place knowledge. Every valid answer must be listed, so no questions
with open-ended answer lists. No episode titles from lesser-known shows.
Themes: all-girl anime bands and their shows, songs and cast; J-Rock; music and music theory;
instruments and instrument brands (only if the list can be completed).
Rarity: bocchi = first thing people think of, ryo = second thought, kita = rare,
kikuri = deep cut, nijika = rarest (exactly one per question), clever = outside the box
(hidden, only 15 points: see below).
How well known a show is: Bocchi the Rock!, K-On!, Girls Band Cry; then MyGO!!!!! and
Ave Mujica; then BanG Dream! seasons 1-3; then Jellyfish Can't Swim in the Night.

Going down
Bocchi 10, Ryo 35, Kita 60, Kikuri 85, Nijika 100 points. Clever is a hidden
tier: it sinks exactly like a Nijika answer, then gets hooked and reeled back up
to 15 points. Each point takes
you down 10 m. 25 seconds per question; running out with nothing valid typed is the only way to miss.
A wrong guess just shakes. A typo is autocorrected: press STRUM again to
accept it.

Animations
Each question has a 3 second countdown (COUNTDOWN in game.js). Tap or press
Enter to skip a countdown or fall.

Running
questions.txt is loaded with fetch(), which browsers block when you
double-click index.html. Serve the folder instead:
  python3 -m http.server
then open http://localhost:8000

Sound and effects
sound.js synthesises every sound in the browser (no audio files). fx.js draws the
confetti, rings, flashes and wipes. The speaker button turns sound off and is
remembered. Reduced-motion settings turn the effects off.

Party (multiplayer)
Answering works as in single player: a wrong guess shakes, a near miss is
autocorrected (STRUM again), and only the clock running out costs a life, unless
the box holds a valid answer, which is then played. Change character with the
CHANGE button on the party screen, or CHANGE CHARACTER in a lobby.
The PARTY button on the menu opens /party/. It needs the server from
github.com/qHibi/Doritillion-Server. The page tries ws://localhost:3000/ws first;
if nothing answers within 2.5 seconds it uses the Render address in
party-config.js (change it if Render gave your service a different one; the
https:// address works as it is).
The light on the party page shows PINGING, STARTING UP (a sleeping Render
service, about a minute), ONLINE or UNAVAILABLE (nothing after 90 seconds; it
keeps trying, or press RETRY).
To test: run "npm start" in the server folder, run "python3 -m http.server" here,
open http://localhost:8000 and press PARTY. Chrome may ask a visitor to allow
access to apps on their device when an online copy of the site looks for the
local server; if they say no, the page carries on to Render.

Characters
The CHARACTERS button on the menu lets you pick who stands for each of the six
tiers (the same character for every tier is fine) and what you look like in a
run: BEST TIER (you become the character of the best tier hit so far) or ALWAYS
THE SAME (one character you choose). The choice is saved in the browser.
The character's name and band are shown next to you and on every result, in a
colour taken from their hair (for dark or white hair, the accent colour, e.g. red
for Ran Mitake).
To add a character: put a png in krills/ and add a line to characters.js.
Only the bands in BANDS_ON (bottom of characters.js) can be picked.

When time runs out
Whatever is typed in the box is played if it matches an answer or autocorrects to
exactly one. If it matches nothing, it counts as a miss.
