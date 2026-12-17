# Curated English word data (the shared vocabulary standard)

`english-common.txt` is the curated common-English word list used to build
`public/words-cbo.json` (Change by One's dictionary) and as the shared fairness
bar + answer pool source for Clear the String, 7 Letters and Word Pool (see
`docs/vocab-audit/00-vocabulary-standard.md`).

## Sources (both reputable, open licence)

1. **wordfreq** (code: see the licence note under "Easy answer words" below) — English frequency ranking from multiple corpora
   (Wikipedia, news, subtitles, web). We take the top 20,000 tokens.
   <https://github.com/rspeer/wordfreq>
2. **dwyl/english-words `words_alpha.txt`** (Unlicense) — a large standard
   English dictionary, used as a membership filter to drop non-words and
   frequency-list noise. <https://github.com/dwyl/english-words>

## Build rule

```
curated = wordfreq_en_top_20000
            ∩ words_alpha                 (must be a real, dictionary word)
            − safety-blocklist.txt        (profanity/slurs)
            − prune-blocklist.txt         (abbreviations, foreign function
                                           words, proper nouns — audit 2026-10-08)
            running length filter 3..8
```

**2026-10-08 vocabulary audit pass:** 421 junk-class entries removed
(abbreviations/units like `mph`/`mrs`, foreign function words like `der`/`una`,
proper nouns like `zurich`/`yemen`, contractions like `youre`); the list went
17,705 → 17,284. The prune set is frozen in `prune-blocklist.txt` (435 policy
entries, applied by `scripts/build-cbo-words.mjs` on every rebuild). Real
English words that merely LOOK foreign (ale, bra, hat, tan, met, van, pour,
per, dank, payer, fare, ivory — matched by the raw cross-language scan) were
deliberately kept. Full method: `docs/vocab-audit/00-vocabulary-standard.md`.

Names (e.g. `ming`, `john`) are intentionally **kept** in the dictionary so that
players can still type legitimate words that double as names (`mark`, `rose`),
but they are **excluded from being puzzle start/end tokens / answers** via
`scripts/data/answer-blocklist.txt` — see `scripts/gen-cbo-pairs.mjs` and the
games' `loadPools`.

`answer-blocklist.txt` (2026-12-12) is checked by hand: first names, surnames,
places, brands, nationalities, abbreviations and adult words. It replaced an
automatic list of 21,978 first names that also refused thousands of ordinary
words (red, rose, coffee, lion, mars). When a player reports a good word that is
refused, delete it from this file and run
`node scripts/generate-seven-boards.mjs --rescore`.
`scripts/test-answer-words.mjs` guards the ordinary words.

The exhaustive Scrabble-style dump that previously filled `public/words-cbo.json`
(and produced the junk words `wran`, `aani`, `aaru`, `adad`, `acar`) is no longer
used.

To rebuild from scratch (network required, not run at build time):

```bash
uv run --with wordfreq python - <<'PY'
from wordfreq import top_n_list
words=[w for w in top_n_list('en',20000) if w.isalpha() and w.islower() and 3<=len(w)<=8]
open('wordfreq-top.txt','w').write('\n'.join(words))
PY
```
then intersect with `words_alpha.txt` minus the two blocklists. The verbatim
committed list is the source of truth — the build/regeneration never touches
the network.

## Easy answer words (`answer-easy.txt`, 2026-12-17)

Goal agreed with the owner on 15 December: every word a player must find is a
word an ordinary adult knows, also one whose first language is not English.
Rare words are still accepted when typed; they are just never required.

`answer-easy.txt` has one word and its wordfreq Zipf score per line (Zipf 3.6 =
about 4 uses per million words, 4.6 = about 40). It is used for every answer
from 2026-12-29 on (`EASY_FROM` in `scripts/lib/easy-words.mjs`):

- Clear the String: Easy takes words with Zipf >= 4.2, Medium >= 3.9, Hard >= 3.6
  (`CONFIG` in `scripts/generateLetterMixPuzzles.js`). Days up to 2026-12-28 kept.
- Change by One: start and end words from the list, and at least one shortest
  ladder of list words only (`scripts/gen-cbo-pairs.mjs`); other pairs are retired.
- 7 Letters: ranks (maxScore, tiers) count only list words; the others are in
  each board's `rare` list as a bonus (`scripts/generate-seven-boards.mjs`).
- Word Pool: hand-written; the keeper lists new answers that are not on the list.

### How it was made

```
uv run --with wordfreq python - <<'PY' > scores.txt
from wordfreq import zipf_frequency
for w in open('scripts/data/english-common.txt', encoding='utf-8'):
    w = w.strip()
    if w: print(w, zipf_frequency(w, 'en'))
PY
node scripts/build-answer-easy.mjs scores.txt
```

wordfreq 3.1.1, 2026-12-17. The build keeps the words of `english-common.txt`
with Zipf >= 3.6, minus the three blocklists, minus `answer-easy-removed.txt`.

**Threshold.** Samples near the line were read as a player would. Just below 3.6
about half the words are fine (kettle, calmly, sneakers) and half are not (cis,
anterior, semitic, residual); just above 3.6 most are fine (donkey, pudding,
freshly) with a few that are not (bloc, caste, refs, wickets). So 3.6.

**By hand.** Every word from 3.6 to 4.0 (3,103 words) and every word above 4.0
(4,884) was read once. 363 were taken out: slang (gonna, yup, bro), abbreviations
(info, prof, demo), names, brands and peoples (java, harper, twitter, italians),
crude or adult words, jargon (enzyme, theorem, receptor, dividend) and odd forms (thee,
whereby, labelled). They are in `answer-easy-removed.txt`, so a rebuild leaves
them out again.

**Counts.** english-common.txt 17,284 words; 9,049 at Zipf >= 3.6; 1,062 of those
are on a blocklist; 363 taken out by hand; **7,624 easy words** (by length:
3:306, 4:1049, 5:1451, 6:1672, 7:1684, 8:1462).

### Licence of wordfreq (checked 2026-12-17 in the package's own metadata)

- wordfreq **code**: Apache-2.0 in version 3.1.1 (this file used to say MIT).
- wordfreq **data** (the frequencies these lists come from): may be redistributed
  under **Creative Commons Attribution-ShareAlike 4.0**
  (<https://creativecommons.org/licenses/by-sa/4.0/>). It also contains data from
  OPUS OpenSubtitles 2018, used with attribution to OpenSubtitles
  (<http://www.opensubtitles.org/>).

Because `answer-easy.txt` (words with their scores) and `english-common.txt` (a
frequency ranking) come from that data, treat these two files as CC BY-SA 4.0:
keep this attribution with them ("word frequencies from wordfreq by Robyn Speer,
CC BY-SA 4.0, including data from OpenSubtitles") and share changed versions of
these files under the same licence. This does not apply to the app's own code.
