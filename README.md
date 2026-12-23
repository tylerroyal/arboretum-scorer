# Arboretum Camera Scorer — v0.4.5 (beta)

An unofficial, independently developed scoring companion for the physical Arboretum card game. It is not affiliated with its designer or publisher, and does not reproduce the game or its card artwork.

## Use
1. Open the GitHub Pages site over HTTPS. Wait for **Offline ready** if you plan to play offline.
2. Take or choose a photo of a complete, aligned board.
3. Review detected cards in the board view or original photo. Tap a card to open a compact editor beside that card; choose a tree and number with buttons. Move selects a destination on the actual board, without entering row/column coordinates. Tap an empty space or **Add card** to add missing cards. Use Undo or Retake as needed, then continue to scoring.
4. Select the species this player has the right to score after comparing hands. The app calculates the highest-scoring valid path for each selected species. Tap **Path** beside a species to highlight its path in place.
5. Record that player's score from the fixed bottom bar, then scan the next board. Scores and species-count tie-breakers are shown for the current session.
6. On iPhone, use Safari's Add to Home Screen to install. Open it online once and verify it works offline before playing.

Camera recognition and score calculations run locally in the browser. The app does not send photos or scores to a server or persist game data. The service worker caches only the app assets. Human confirmation is required: incomplete or ambiguous photos may not always be flagged.

## Deployment
Use GitHub Pages, **Deploy from a branch**, main, / (root). No backend or build step is needed. All runtime dependencies and assets are bundled. For changes, update the version and cache manifest together.

## Technical notes
- v0.4.5 recovers conflicting grids with mixed 180° card directions using a common camera-plane alignment. The recovery requires a connected, uniquely assigned consensus; displaced cards stay unplaced, and overlaps still require correction or retake before scoring. Tap Place and then an empty grid cell to commit a recognized card’s position directly; Edit / remove handles wrong identities or false detections. Duplicate identities are rechecked against the original photo even when the scan requires retaking. Run `python tests/mixed_orientation_test.py /path/to/private-fixtures` for the rotated/overlapping board and injected duplicate-number regression.
- v0.4.4 rechecks uncertain digits against the original-resolution photo in a local worker, using padded card crops and multiple corner votes. A corrected number remains flagged until reviewed. Run `python tests/source_number_test.py /path/to/private-fixtures` for the distant-photo and simulated low-confidence Maple misread regression.
- v0.4.3 prioritizes candidate regions associated with identified cards, so unrelated blue objects do not dominate board recovery. In perspective recovery, weak digits on slightly rotated cards are rechecked using local artwork geometry. Online update checks use an uncached release manifest; update.html explicitly installs and verifies the current offline bundle without clearing unrelated site data. Always update VERSION, release.json, index.html marker, and the service worker together. Test an installed older release with `python tests/update_test.py /path/to/v0.4.0`.
- v0.4.2 retries incomplete scans by cropping and enlarging the likely board before the more expensive perspective recovery. The crop result must improve the count, agree with confident detections, form a connected board, and cover the likely card region. Weak corner-number reads are checked with the multi-threshold numeric matcher. All recovered boards still require review.
- v0.4.1 anchors the editor at the tapped card, collapses the species picker until needed, and uses the actual displayed board for moves. Accessible row/column labels are one-based relative to the visible grid; internal coordinates remain unchanged.
- v0.4.0 reorganizes the mobile workflow into capture, review/edit, scoring, and results. Recognition and the scoring engine are unchanged from v0.3.2.
- v0.3.2 checks whether the detected polygons account for the likely card area. A very small or visibly incomplete scan triggers the on-device perspective-recovery pass, even when some cards were recognized. If recovery remains incomplete, the app requests a retake or matching physical card count before scoring. The coverage estimate is a heuristic, not a guarantee that all cards were found. Recovered boards always require review. The recovery pass is slower than a normal scan; overhead photos remain recommended.
- The recognition bank contains numerical local-feature descriptors, coordinates, labels, and isolated numeric glyph masks; it contains no card illustrations or source photographs.
- OpenCV.js 4.12.0 is included under Apache-2.0; see OPENCV-LICENSE.txt.
- Scoring rules follow the physical game: strictly increasing orthogonal paths with same-species endpoints; base points, starting-1 and ending-8 bonuses, and the pure-species bonus for qualifying paths. Only one maximum-scoring path per eligible species counts; cards can contribute to multiple species.
- Scoring tests: run `node tests/scoring_test.cjs`. This includes rule-specific cases and 300 seeded, randomized board comparisons against an independent scorer.
- Browser usability tests: run `python tests/usability_test.py` with Playwright and Chromium installed. Set `CHROMIUM_EXECUTABLE` to use a custom Chromium binary, and optionally `ARBORETUM_TEST_PHOTO` to a private aligned-clear regression photo for real camera recognition and offline scan tests. Without a photo, the test injects a synthetic board.
- Optional recognition regression: run `python tests/recognition_regression.py /path/to/private-fixtures` with Playwright and Chromium installed. The script specifies expected labels, grid positions, input filenames and retake behavior; private test photographs are not included in this repository. It also tests the incomplete-scan manual correction guard.
- Recognition has been exercised in desktop browsers and an iPhone. The installed iPhone PWA still needs independent airplane-mode testing; real-world accuracy depends on board layout, lighting, and edition.
- Rules references: [Z-Man rules](https://images-cdn.zmangames.com/us-east-1/filer_public/09/29/09290f24-d01b-4da1-bd55-761940330214/zm1203_arboretum_rules.pdf), [Board Game Arena](https://boardgamearena.com/gamepanel?game=arboretum).
