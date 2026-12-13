# Incremental serialization research (isolated, not production)

## Decision
Do not integrate this prototype into renderer, build, or serialization-cache. It always calls the original whole-document Lute serializer and returns that result. The candidate is only a shadow experiment. Removing the oracle would invalidate its current safety argument.

## Call-site evidence
- `node_modules/vditor/src/ts/markdown/getMarkdown.ts`: normal IR getMarkdown calls `VditorIRDOM2Md(vditor.ir.element.innerHTML)` then code160to32.
- `node_modules/vditor/src/ts/ir/index.ts`: copying passes temporary cloneContents HTML, not editor HTML.
- `src/ui/renderer.js`: canonicalText converts newly generated IR HTML directly.
A wrapper must verify the passed HTML exactly matches an existing DOM snapshot before reusing editor blocks. It must never replace foreign/clipboard input with editor content. evaluateDOM enumerates existing childNodes and checks exact reconstruction; it does not parse the full HTML. This path has not yet been validated in a real Electron editing run.

## Candidate
The naive block serializer caches exact HTML -> Lute Markdown. Universal blank-line joining is wrong. The second candidate also caches each exact adjacent pair. It only derives the bridge when the full pair output starts with the complete left singleton output and ends with the complete right singleton output without overlap. Otherwise it falls back. It does not repair output whitespace by guessing.

Footnotes, reference links/definitions, raw HTML, math, TOC, selection wbr markers, unknown top-level nodes, and non-decomposable boundaries fall back to full serialization. These syntaxes remain preserved by the oracle, not accelerated. Lists (nested/loose/tasks), blockquotes, tables, fences, headings, Chinese, inline formatting and ordinary links have positive corpus coverage but no general locality proof. Adjacent pairs cannot prove that three-or-more-block context or future Lute/configuration changes are safe. Arbitrary malformed editing DOM is not certified by a Markdown-generated corpus.

All Set/Put calls, document replacement, and serializer replacement must invalidate cache. Prototype callers must explicitly call invalidate; there is no production hook. No MutationObserver records are consumed. No hash keys or probabilistic equality are used. Cache is not persisted or shared across tabs.

## Equivalence results
- `node scripts/incremental-serialization-check.js`: 13 individual corpora, 169 pair combinations, foreign-input guard, and raw HTML counterexamples. Naive joining has 7 table-boundary mismatches. Empty p disappears while p/br preserves additional whitespace; bare pre neighbors can merge in full Lute.
- `node scripts/incremental-serialization-adjacent-check.js`: 169 combinations, 49 candidate results, 120 conservative fallbacks; candidate mismatches zero. 676 edit/insertion/deletion/reordering cases compare every returned result and every non-null candidate byte-for-byte against whole Lute.
- `node scripts/incremental-serialization-random-check.js`: seed 7123, 250 generated supported multi-block documents, 250 candidate results, zero mismatches.
- This is finite testing, not proof that all legal IR DOM/configurations are compositional. Assertions have not been weakened to normalize whitespace.

## Exclusive Node diagnostic
`node scripts/incremental-serialization-profile.js` uses the fixed SHA256 8d420c3f453fd66b7221fee798fa285cf0e8802d179780f847b3037d07f92536, 1,049,065 bytes, 1477 groups, 8863 top-level blocks, 10,512,759 HTML characters. It uses the existing pinned linear Lute patch. One run, no concurrent Electron/performance measurements.

| Case | Total with required oracle | Oracle | Candidate overhead | Actual fragment Lute calls |
| --- | ---: | ---: | ---: | --- |
| Cold cache | 7186 ms | 4044 ms | 3141 ms | 1483 singleton + 2958 pair misses |
| Identical warm | 3775 ms | 3690 ms | 85 ms | zero |
| First edit | 3806 ms | 3724 ms | 82 ms | 1 singleton + 2 pair misses, 4.17 ms |
| Second edit | 4001 ms | 3917 ms | 84 ms | 1 singleton + 2 pair misses, 3.84 ms |

Harness splitting took another 37-44 ms, excluded from these totals. The candidate-only numbers are not safe application speedups. Node VM timings must not be compared directly to Electron wall time. Existing exact single-result cache already handles identical input more cheaply than this experiment.

Cold cached character count was 11,499,708; changed-document count approximately 11,513,090. Configured limit 16,777,216 UTF-16 code units across exact inputs and outputs per cache generation. This is not a measured heap bound: V8 may use one-byte strings or retain backing stores; Map entries, arrays and object overhead are additional. During refresh old/new cache generations coexist, so peak retained content can approach two configured caps, plus current full HTML, Markdown, candidate and transient Lute allocations. Any low-resource integration needs measured retained heap and a smaller design, not just this character cap.

## Next step if resumed
Prefer a Lute-side incremental AST/renderer design with explicit global-state dependencies, or narrow independently proven IR sublanguage, before eliminating the oracle. A first-edit-only cache build would move the roughly 3 s cold cost onto the interaction; an eager build would worsen opening latency. Background priming would still compete for CPU/memory and cannot alone solve these costs. Do not ship on these tests alone.

Machine-readable reports are in test-output/incremental-serialization-{equivalence,adjacent,profile}.json. The serialization prototype is not imported by production code and is not shipped in the application. Its experiments use only synthetic fixtures; they do not modify user data or user processes. Separate viewport-layout work in the same development round must not be mistaken for integration of this prototype.
