# Pet compatibility demo

Proposed scoring policy for maintainer review: 30 points for meeting yard needs (a yard is not a penalty when not needed); 40/20/0 for identical/adjacent/opposite activity levels; 30 for child compatibility when children are present, or 30 when that criterion is irrelevant. Unknown or invalid required fields return `score: null`, never a fabricated match. Unmet needs remain visible regardless of score. The score is illustrative and does not decide adoption suitability.

`evaluatePetCompatibility(household, pet)` returns score, missing fields, errors, warnings and reasons. Booleans must be actual booleans and activity must be low/medium/high. The existing `matchPetCompatibility` export returns a number for complete profiles and now returns null for insufficient/invalid profiles. Child-free households no longer lose points for an irrelevant criterion. No user answers are stored or transmitted.

Run `node --test public/showcase/pet-adoption-haven/pet-matching.test.mjs public/showcase/pet-adoption-haven/pet.test.mjs`.

Manual check: start `npm run dev`, open `/showcase/pet-adoption-haven/index.html`, compare with blank fields (no scores), then select no yard/no children/low activity (Luna: 100). Select children and verify Scout's child warning and Milo's missing child compatibility. Use Tab and Enter to submit and reset; test narrow layouts and confirm results are cleared by reset. Do not interpret the sample results as an adoption application.
