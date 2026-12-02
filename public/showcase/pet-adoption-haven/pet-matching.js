const LEVELS = ['low', 'medium', 'high'];
function booleanField(object, key, missing, errors, label) {
  const value = object[key];
  if (value === undefined || value === null) { missing.push(label); return null; }
  if (typeof value !== 'boolean') { errors.push(`${label} must be yes or no.`); return null; }
  return value;
}
function activityField(object, key, missing, errors, label) {
  const value = object[key];
  if (value === undefined || value === null || value === '') { missing.push(label); return null; }
  if (!LEVELS.includes(value)) { errors.push(`${label} must be low, medium or high.`); return null; }
  return value;
}
// Proposed, documented demo model. Not an adoption eligibility decision.
export function evaluatePetCompatibility(household, pet) {
  const missing = [], errors = [], warnings = [], reasons = [];
  if (!household || typeof household !== 'object' || Array.isArray(household) ||
      !pet || typeof pet !== 'object' || Array.isArray(pet))
    return { score: null, missing, errors: ['Provide a household and a pet profile.'], warnings, reasons };
  const yard = booleanField(household, 'hasYard', missing, errors, 'Yard access');
  const kids = booleanField(household, 'hasKids', missing, errors, 'Children in household');
  const needsYard = booleanField(pet, 'needsYard', missing, errors, 'Pet yard requirement');
  const activity = activityField(household, 'activityLevel', missing, errors, 'Household activity');
  const energy = activityField(pet, 'energyLevel', missing, errors, 'Pet energy');
  // Child compatibility is irrelevant to households without children.
  const childSafe = kids === true ? booleanField(pet, 'goodWithKids', missing, errors, 'Pet child compatibility') : null;
  let score = 0;
  if (needsYard !== null && yard !== null) {
    if (!needsYard || yard) { score += 30; reasons.push('Yard needs met (+30).'); }
    else { warnings.push('This pet needs a yard, but the household has no yard access.'); reasons.push('Yard needs unmet (+0).'); }
  }
  if (activity !== null && energy !== null) {
    const gap = Math.abs(LEVELS.indexOf(activity) - LEVELS.indexOf(energy));
    const points = [40, 20, 0][gap]; score += points;
    reasons.push(`Activity fit: ${activity} household / ${energy} pet (+${points}).`);
    if (gap > 0) warnings.push('Activity preferences differ; discuss daily exercise needs with the shelter.');
  }
  if (kids === false) { score += 30; reasons.push('Child compatibility is not applicable (+30).'); }
  else if (kids === true && childSafe !== null) {
    if (childSafe) { score += 30; reasons.push('Pet profile indicates compatibility with children (+30).'); }
    else { warnings.push('Pet profile indicates this pet is not suitable for a household with children.'); reasons.push('Child compatibility needs unmet (+0).'); }
  }
  return { score: missing.length || errors.length ? null : score, missing, errors, warnings, reasons };
}
