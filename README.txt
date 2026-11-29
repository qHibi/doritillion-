Doritillion

Files
  index.html      page structure
  style.css       look
  game.js         gameplay, dive animation, tier points and timer (top of file)
  match.js        answer checking and autocorrect
  questions.json  your questions
  krills/         tier images (bocchi, ryo, kita, kikuri, nijika .png)
                  nijika.png is also the Dorito scattered through the cave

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
you down 10 m. 25 seconds per question; running out is the only way to miss.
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
