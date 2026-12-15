# bac-math-trainer

Static study app for the Romanian Bac, **Matematică M_mate-info**: every item of 100 official papers (2009–2027), question by question, with the barem's answers, worked solutions and traps.

- Formulas rendered with KaTeX (vendored in `vendor/katex`, works offline).
- Short answers are typed and checked math-aware (`1/2` = `0.5`, `sqrt(3)`, order-free value lists, intervals like `(3,inf)`); proofs are self-graded against the barem.
- Progress is stored in the browser (`localStorage` key `bacmath.progress`); export/import on the Me tab.

Data: `data/official/*.json` (one file per paper) → `python -I -X utf8 tools/build_math.py` → `data/questions.json`, `data/categories.json`.
Checks: `node tools/test_math.js`.
