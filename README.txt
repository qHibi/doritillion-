Doritillion

Files
  index.html      page structure
  style.css       look
  game.js         gameplay + tier points (TIERS object at the top)
  questions.json  your questions
  krills/         tier images (bocchi, ryo, kita, kikuri, nijika .png)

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
Each game picks 6 questions at random (ROUNDS in game.js).
Add "type": "song" to a song question; at most 2 appear per game (MAX_SONGS).
tier is one of: bocchi, ryo, kita, kikuri, nijika. Unlisted answers score 0.

Running
questions.json is loaded with fetch(), which browsers block when you
double-click index.html. Serve the folder instead:
  python3 -m http.server
then open http://localhost:8000
