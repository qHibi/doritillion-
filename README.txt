Doritillion

Files
  index.html      page structure
  style.css       look
  game.js         gameplay, dive animation, tier points and timer (top of file)
  characters.js   every pickable character: name, band and hair colour
  match.js        answer checking and autocorrect
  questions.json  your questions
  krills/         character images, named first-last-band.png
                  nijika-ijichi-kessoku-band.png is also the Dorito scattered through the cave

questions.json format
{
  "questions": [
    {
      "q": "question text",
      "answers": [
        { "a": ["answer", "alias", "alias"], "tier": "bocchi" }
      ]
    }
  ]
}
Each game picks 7 questions at random (ROUNDS in game.js).
Add "type": "song" to a song question; at most 2 appear per game (MAX_SONGS).
tier is one of: bocchi, ryo, kita, kikuri, nijika. Unlisted answers score 0.
Add "exact": true to turn autocorrect off for a question (very short answers).

Going down
Bocchi 10, Ryo 35, Kita 60, Kikuri 85, Nijika 100 points. Each point takes
you down 10 m. 25 seconds per question; running out with nothing valid typed is the only way to miss.
A wrong guess just shakes. A typo is autocorrected: press STRUM again to
accept it.

Animations
Each question has a 3 second countdown (COUNTDOWN in game.js). Tap or press
Enter to skip a countdown or fall.

Running
questions.json is loaded with fetch(), which browsers block when you
double-click index.html. Serve the folder instead:
  python3 -m http.server
then open http://localhost:8000

Sound and effects
sound.js synthesises every sound in the browser (no audio files). fx.js draws the
confetti, rings, flashes and wipes. The speaker button turns sound off and is
remembered. Reduced-motion settings turn the effects off.

Characters
The CHARACTERS button on the menu lets you pick who stands for each of the five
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
