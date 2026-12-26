# Darts scorer

Scores a real dartboard through your phone's camera. 501 or 301, double out, up to four players.

**Play:** https://ottoserjeant.github.io/darts-scorer/ (open it in Safari or Chrome and allow the camera)

- Spots each dart as it lands, calls the score and switches player when the darts come out
- Closest to the bull decides who throws first
- First to any number of legs, with a leg score and averages
- Shows a checkout route when a player is on a finish
- **Enter score** and **Undo** for when the camera gets it wrong
- The caller can say every dart or just the three-dart total

The camera picture stays on the phone. Nothing is recorded or sent.

## Setting up the camera

1. Fix the phone to a stand or shelf, 60 to 100 cm from the board and off to one side, at roughly a 30 to 45 degree angle.
2. Light the board evenly and take the darts out.
3. Check that the lines sit on the wires with 20 at the top, then tap **Start scoring**.

## How it is made

Plain HTML and JavaScript with no build step.

- `vision.js` finds the board, spots darts and works out where each point landed
- `game.js` holds the rules, legs, checkouts and averages
- `app.js` and `index.html` are the screen
- `voice.mp3` and `voice.json` are the caller's clips, joined from `voice/` by `tools/pack_voice.py`

## Checks

    node --test test/game.test.js     # rules
    node test/accuracy.js 10          # detector on simulated darts, from 7 viewpoints
    node test/tap.js out              # scoring by hand (needs playwright)
    node test/browser.js out          # whole app with a simulated camera film (needs playwright)

The simulated darts are drawn by `test/render.js`. They are not a substitute for real throws.

## Credits

The caller was made with the [Piper](https://github.com/rhasspy/piper) `en_GB-vctk-medium` voice, altered. Voice data: [CSTR VCTK Corpus](https://datashare.ed.ac.uk/handle/10283/3443), University of Edinburgh, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
