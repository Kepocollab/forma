# TRAIT — Burn The Chat development notes

This is a working project note, not a judge scorecard. TRAIT (formerly Forma) is entered in the Application track. For the current product, links, installation and review walkthrough, see the [README](README.md).

## Competition

- [Official rules](https://www.burnthechat.com/)
- Judges score usefulness, the fit of each generated interface, and finish, each from 1 to 5.
- Submission and edits close December 20, 2026 at 11:59 PM Pacific time (December 21 at 08:59 in Paris).
- A demo of about one minute, a repository or package link, and the qualifying public social post are part of the submission. A deployed app is optional for Application.

Only the organizers award official scores. Historic internal craft ratings and estimates of competitors' scores are not judge results.

## Final review priorities

1. Test the public app without a personal key. Check that live generation works and that local fallbacks are clearly identified.
2. Use a fresh English request, then change a control and verify the exact values, the recalculation and saving.
3. Test Trace geometry, captured data and the generated result separately. Use the actual native app to verify capture on the OS desktop; a browser simulation is not sufficient.
4. Test entry, cancel, reopen and error paths. Prefer robust, clear behavior over adding new features.

## Development reference

- [Design system](DESIGN.md) and [architecture notes](MEMORY.md)
- [QA scripts](scripts/) and [historical QA reports](docs/qa/)
- [Previous development journal](https://github.com/Kepocollab/forma/blob/64d0cf19172afbfb4a3879d356b1f0f456b97ea7/CARNET_DE_GUERRE_BURN_THE_CHAT.md), retained in Git history as a dated snapshot rather than current claims.

Keep test reports dated and tied to the build and environment tested. Distinguish passed, failed, blocked and not tested. Never treat a self-assessed score, simulated run, or old artifact path as fresh proof.
