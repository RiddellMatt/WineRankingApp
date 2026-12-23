# Menu list fixtures (#497)

One contiguous excerpt from each of 20 public wine lists, as text extracted from the PDF or web page, not read from a photo. OCR adds errors these don't have.

- `NN-name.txt`: the excerpt, exactly as in issue #497.
- `expected.txt`: the 328 wines, written out by hand from the excerpts, never from the parser's output. One wine a line: `vintage ; prices ; name`.
- `negatives.txt`: lines that must not become wines, grouped as separate menus by blank lines.

In `expected.txt`:

- The name is every printed word of the wine, including a country or a style word ("pet nat"), without the vintage, prices, leader dots, bin numbers or "N/A".
- Where a wine is spread over several lines, the name is all of its lines.
- A heading above several wines (list 14's producers, list 15's grapes) isn't part of the name.
- `MV` (multi-vintage) counts as `NV`. A blank vintage or price means none is printed in the excerpt.
- Misprints in the source stay ("hateau Reignac", "Sauvignon BlancThe Horologist").
