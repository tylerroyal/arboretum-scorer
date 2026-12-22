# Arboretum Camera Scorer — v0.3.1 (beta)

An unofficial, independently developed scoring companion for the physical Arboretum card game. It is not affiliated with its designer or publisher, and does not reproduce the game or its card artwork.

## Use
1. Open the GitHub Pages site over HTTPS. Wait for **Offline ready** if you plan to play offline.
2. Take or choose a photo of a complete, aligned board.
3. Review detected cards. Correct missing, extra, incorrect or misplaced cards, then confirm the board.
4. Select the species this player has the right to score after comparing hands. The app calculates the highest-scoring valid path for each selected species. Tap a path to highlight it.
5. Record that player's score, then scan the next board. Scores and species-count tie-breakers are shown for the current session.
6. On iPhone, use Safari's Add to Home Screen to install. Open it online once and verify it works offline before playing.

Camera recognition and score calculations run locally in the browser. The app does not send photos or scores to a server or persist game data. The service worker caches only the app assets. Human confirmation is required: incomplete or ambiguous photos may not always be flagged.

## Deployment
Use GitHub Pages, **Deploy from a branch**, main, / (root). No backend or build step is needed. All runtime dependencies and assets are bundled. For changes, update the version and cache manifest together.

## Technical notes
- v0.3.1 adds an on-device perspective-recovery pass when the ordinary detector finds no cards. It estimates the board plane, verifies candidate cells, and reads the corner numbers. Recovered boards always require review; a direct overhead photo remains the recommended capture method. The recovery pass is slower than a normal scan.
- The recognition bank contains numerical local-feature descriptors, coordinates, labels, and isolated numeric glyph masks; it contains no card illustrations or source photographs.
- OpenCV.js 4.12.0 is included under Apache-2.0; see OPENCV-LICENSE.txt.
- Scoring rules follow the physical game: strictly increasing orthogonal paths with same-species endpoints; base points, starting-1 and ending-8 bonuses, and the pure-species bonus for qualifying paths. Only one maximum-scoring path per eligible species counts; cards can contribute to multiple species.
- Scoring tests: run `node tests/scoring_test.cjs`. This includes rule-specific cases and 300 seeded, randomized board comparisons against an independent scorer.
- Recognition has been exercised in desktop browsers and an iPhone. The installed iPhone PWA still needs independent airplane-mode testing; real-world accuracy depends on board layout, lighting, and edition.
- Rules references: [Z-Man rules](https://images-cdn.zmangames.com/us-east-1/filer_public/09/29/09290f24-d01b-4da1-bd55-761940330214/zm1203_arboretum_rules.pdf), [Board Game Arena](https://boardgamearena.com/gamepanel?game=arboretum).
