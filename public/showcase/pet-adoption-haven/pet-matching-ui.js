import { evaluatePetCompatibility } from './pet-matching.js';
const pets = [
  {name:'Luna',needsYard:false,energyLevel:'low',goodWithKids:true},
  {name:'Scout',needsYard:true,energyLevel:'high',goodWithKids:false},
  {name:'Milo',needsYard:false,energyLevel:'medium'}
];
const form=document.getElementById('pet-match-form');
const results=document.getElementById('match-results');
const status=document.getElementById('match-status');
function add(parent,tag,text) { const node=document.createElement(tag); node.textContent=text; parent.append(node); return node; }
const answer = id => { const value=document.getElementById(id).value; return value==='' ? null : value==='yes'; };
form.addEventListener('submit',event=>{
  event.preventDefault(); results.replaceChildren();
  const household={hasYard:answer('match-yard'),hasKids:answer('match-kids'),activityLevel:document.getElementById('match-activity').value};
  for(const pet of pets) {
    const evaluation=evaluatePetCompatibility(household,pet);
    const card=document.createElement('article'); card.className='pet-match-result';
    add(card,'h3',pet.name);
    add(card,'p',evaluation.score===null ? 'Insufficient data — no score.' : `Demo fit: ${evaluation.score}/100`);
    if(evaluation.warnings.length) {
      const warning=add(card,'div','Needs to discuss with the shelter'); warning.className='pet-match-warning';
      const list=add(warning,'ul',''); evaluation.warnings.forEach(text=>add(list,'li',text));
    }
    if(evaluation.missing.length) add(card,'p',`Missing: ${evaluation.missing.join(', ')}.`);
    evaluation.errors.forEach(text=>add(card,'p',text));
    const reasons=add(card,'ul',''); evaluation.reasons.forEach(text=>add(reasons,'li',text));
    results.append(card);
  }
  status.textContent='Compared three sample profiles. Review unmet needs alongside every score.';
});
form.addEventListener('reset',()=>{results.replaceChildren(); status.textContent='Answers and results cleared.';});
