# Viewport layout independent regression review

## Scope and routing
`scripts/viewport-layout-check.js` freezes source into its isolated test-output directory and uses a fresh MDDOC_TEST_DATA profile by default. It never loads real user data or touches the system clipboard. MDDOC_EXECUTABLE changes launch to the supplied executable with the fixture as its argument. Reports explicitly record app.isPackaged, app.getVersion, appPath and executable. A source-snapshot result is not packaged-EXE acceptance.

The synthetic fixture has 720 groups, duplicated headings, Chinese text, inline markup, links, lists, quotes, JavaScript fences, a long unbroken table value, and deterministic first/final markers. Its character count exceeds the 400000-character activation threshold. This is a correctness suite, not a performance benchmark; it deliberately performs expensive visible-layout comparisons and geometry reads.

## Regressions caught before fixes
- Plain content-visibility:auto caused native Ctrl+End to stop at offset 0 of the final END_SENTINEL paragraph, rather than its actual end. Full-layout control passed.
- Temporarily disabling containment for navigation fixed the endpoint, but restoring it without scroll correction left the final caret outside the editor viewport.
- Both gates remain in the harness, checking the logical trailing Range and settled viewport intersection. The finalized controller adds navigation suspension, scroll correction, cancellation and reset guards; the harness does not implement those product fixes.

## Test mechanics and strictness
- First, middle and final duplicate headings are targeted by outline index, not by ambiguous heading text.
- Paragraph Arrow/Home/End, Ctrl+End/Home and 25 real Shift+ArrowDown operations are tested. Cross-block/cross-screen Shift selection is compared exactly with a visible-layout control.
- Real Ctrl+A is checked through its actual DOM Range and the Vditor copy handler. Selection.toString is rendered text, whereas Range.toString includes raw hidden Markdown markers; the harness correctly compares Range with Range rather than those unlike representations. Copy output still must match the entire canonical Markdown exactly. Viewport delta is reported; observed final runs retained exactly the same scrollTop.
- Cross-screen Range, cloneContents HTML and copy output are compared byte-for-byte against a full-layout control. ClipboardEvent/DataTransfer exercises the actual Vditor copy handler without writing the OS clipboard.
- Vditor may insert U+200B into editing DOM after navigation. The caret helper maps logical fixture offsets around that marker. Whole-document Markdown SHA must remain identical; no output normalization is used to hide content changes.
- Tables must fit horizontally, preserve long values, avoid clipping, intersect the editor vertically after one scroll, and remain visible after geometry measurement plus two more frames. The harness never repeatedly scrolls until a failure disappears.
- Widths 1967/900, font sizes 26/14 and zoom factors 1.25/0.8/1 are covered. Source insertion uses real focus/Ctrl+End/insertText, then verifies the whole source text and undo/redo. Small/large tabs and browser-level composition commit/undo are covered.

## Pixel checks
A code-copy button is normally display:none until its preview pre is hovered. The actual preview is `pre.vditor-ir__preview`, not a pre nested inside that class. The harness first hovers the preview, then the copy span, without clicking or copying. Its tooltip screenshot is reviewed for actual visible pixels, not just computed style.

Early hidden-window captures showed an old middle-document frame even while the table's initial geometry was visible. They were not accepted as table pixel passes. Additional post-measurement frame settling and before/after capture geometry checks produced stable final-table screenshots in repeated runs without clearing selection or re-scrolling. The exact cause of the old capture discrepancy is not claimed as proven.

## Remaining limits and release advice
- CDP Input.imeSetComposition/Input.insertText is browser composition coverage, not real Windows Chinese/Japanese/Korean IME validation.
- System clipboard ownership, accessibility/screen readers, touch, drag/drop and all image/link/table popup variants are not certified by this suite. The code-copy hover tooltip is pixel checked. Vditor toolbar panels/hints are outside the contained blocks by source inspection, which is not an exhaustive UI proof.
- Keep containment limited to known blocks, and preserve unsupported-browser, active-hover/focus/expanded-node, navigation and document-replacement fallbacks. Do not remove DOM or apply these rules to exported trees.
- Startup figures mean full DOM plus visible layout readiness. Offscreen geometry remains deferred and must not be described as fully completed layout at the same cost.
- Run the same final harness against the actual packaged executable and retain app.isPackaged=true evidence before calling a portable build validated. Do not claim real OS IME coverage from this harness.

## Extended native navigation checks (next candidate)
Ctrl+Arrow and Ctrl+Shift+Arrow cover 12 horizontal or 32 vertical steps, crossing blocks and viewports, with the same logical starting location and caret screen coordinates. Each candidate/control iteration rebuilds the fixture via the normal editor setValue path: otherwise Vditor expands a code block during the candidate run and leaves a different DOM editing state for the control. Zero-width markers are excluded only from logical-position mapping, never from the whole Markdown equality gate. A single pre-key caret-screen alignment establishes the identical starting point; no post-key retry or repeated scroll is permitted. Full raw endpoints, focus-node text/offset and parent DOM are recorded for relative page diagnostics.

Relative PageDown exposed an upstream focus geometry issue: after entering an initially unexpanded code block, the caret could finish above the editor viewport even when the full-layout control had the same logical endpoint. The candidate now schedules focus-rectangle visibility correction after native PageUp/Down while preserving CV and logical selection. This is production behavior, not a harness post-key scroll. Candidate tests are still in progress; this note does not certify a release.

At narrow width/font14, one fresh native-navigation setup differed by 1.109375 CSS pixels after centering, while all logical endpoints remained exact. The setup geometry gate now explicitly allows two physical pixels (2/devicePixelRatio CSS pixels), rather than an undocumented fixed one-CSS-pixel bound. Logical block/offset, selected text, complete Markdown, and final visibility checks remain exact and unchanged. This only accounts for two independently rounded screen-start positions. The failed precondition report is retained at viewport-layout-1794114162320.

## View restoration regression and fix
Frozen pushed 0.3.1 passed the same tab/undo/redo pixel checks (viewport-layout-1794113737246). The first CV candidate misplaced the middle reading block and final undo caret offscreen (1794113676743). Fresh tab anchors fixed tab restoration but caret-visible-only history recovery shifted the final paragraph by about130px (1794113804162). The latest single active anchor cache, sampled asynchronously after scrolling/selection/input and copied as bounded metadata, passes the original ±2 CSS-pixel tab/undo/redo gate (1794114103984). No failure assertion was removed. Input snapshot unit tests still prove zero synchronous geometry reads. The cache is cleared on document replacement/disable/destroy; replaced node identities and mismatching restored-block signatures fall back to visible caret recovery. It does not certify pixel-identical restoration after every structural edit.

A later static review found a pending-frame threshold crossing hazard; disabling now cancels navigation, restore and anchor frames, clears suspension and releases the active cached node. New input/wheel/pointer actions cancel stale positioning work. Short signature edges are copied to avoid retaining a large original string backing store.


## Final boundary strategy and legacy code-end limitation
The final strategy keeps Ctrl+A full-layout fallback, but uses local context around both the selection anchor and destination for Ctrl+Home/End. Nine normal-tail boundary and selection cases passed in report1794115652299. Native Ctrl+A without fallback was tried once in an isolated snapshot: full Range and exact copied Markdown passed, viewport retention failed (1794116084309). The fallback is retained; no speed claim is made for that failed experiment.

The immutable dense 1MiB fixture ends in a Vditor code preview. Native Ctrl+End selects an absolutely positioned preview ZWSP. Pushed 0.3.1 and candidate both fail caret visibility. A preview-positioning CSS experiment made the caret visible but did not fix input, so it is rejected. The no-CSS identical real insertText/Enter/insertText sequence was compared separately: baseline1794116416746 and candidate1794116295926 both lost the first insertion and put the second in the code language marker. Their full edited Markdown SHA256 is identically 23267a46f73787432493095c460a081503cd57345f30ef38e6d6fff6ef285cec; all 1477 code bodies remain, and one undo restores canonical SHA969aa668ade399b59674dccc2bfbce9a85d756c9dad8c7751613a255c084bed6. This is a reproduced legacy defect, not a passing navigation test or evidence for equal-capability timing.

Final source suite on frozen0.3.2 passed 51 gates (viewport-layout-1794116478072, isPackaged=false). The final table and code-copy tooltip PNGs were inspected as actual pixels. Boundary, word and Page cases use fresh DOM on both sides and preserve exact endpoint/Markdown gates. This is source acceptance, not packaged EXE certification.

Final source view-restoration-only also passes unchanged strict tab/undo/redo logical and +/-2 CSS-pixel gates: viewport-layout-1794117300408, source0.3.2, isPackaged=false.


## Final packaged acceptance (0.3.2)
Earlier sections describe investigation stages, including rejected experiments and source-only checks. Final executable viewport51 and view restoration4 passed in reports1794119551855 and1794120262901. The final source-code LF fallback also passed a CV + tall-code + trailing-empty-line input/undo/redo regression; it only measures an existing LF and never changes Selection.

The first packaged tooltip image did not show the tooltip and was not accepted. The targeted follow-up1794120217867 produced an actually inspected complete tooltip; opacity changed from0.494458 to1 while geometry stayed unchanged. This is evidence of capture/animation timing, not a production-code fix.

A separate real copy-button click diagnostic did not reach the intercepted execCommand on either current0.3.2 or frozen0.3.1. No OS clipboard was touched. This remains a known functional gap; payload and hover tests do not certify button execution. Final standard benchmark and the single effective CtrlEnd timing are reported separately in PERFORMANCE.md.
